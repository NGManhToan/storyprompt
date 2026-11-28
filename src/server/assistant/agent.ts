import type { AssistantReply, AssistantSnapshot, ChatTurn, EditItem, Proposal } from "../../core/assistantTypes.js";
import { eqName } from "../../core/cast.js";
import { DEFAULT_CHARACTERS } from "../../core/flow.js";
import { SYSTEM_SCENES } from "../../core/prompts.js";
import { autoShotCount } from "../../core/script/shots.js";
import { checkPrompt, inRange, scanPrompts } from "../../core/qa.js";
import type { Scene, SceneResult } from "../../core/types.js";
import { emptyResult } from "../../core/types.js";
import { canonSceneId } from "../../core/validators.js";
import type { Content, FunctionDecl, ModelFn, Part } from "./model.js";

/** Lượt gọi model tối đa cho một câu lệnh (mỗi lượt = 1 request Gemini, tính vào RPD free). */
export const MAX_MODEL_CALLS = 4;
const MAX_EDITS = 220;
const SOURCE_CHARS = 700;

export const TOOLS: FunctionDecl[] = [
  {
    name: "find_scenes",
    description:
      "Read scenes with their current prompt, environment, on-camera cast and source subtitle text. Use before editing or redoing so you rewrite from the real current prompt. Filters combine (AND).",
    parameters: {
      type: "object",
      properties: {
        from: { type: "string", description: "First scene id of the range, e.g. '040' or '40'." },
        to: { type: "string", description: "Last scene id of the range (inclusive)." },
        character: { type: "string", description: "Only scenes whose on-camera cast includes this roster name." },
        contains: { type: "string", description: "Only scenes whose prompt, environment or source contains this text (case-insensitive), e.g. 'night', 'office', 'điện thoại'." },
        status: { type: "string", enum: ["all", "ok", "problem", "empty"], description: "ok = prompt passes checks, problem = has rule issues, empty = no prompt yet." },
        limit: { type: "integer", description: "Max scenes to return (default 60, max 220)." },
      },
    },
  },
  {
    name: "qa_scan",
    description:
      "Run the rule checker on prompts (free, no AI): wrong length (must be 28-42 words), missing/unknown @names, face/hair/clothes descriptions, emotion or dramatic-light words, readable text, duplicates, location continuity. Returns issues per scene. The result is also shown to the user as a report.",
    parameters: { type: "object", properties: { from: { type: "string" }, to: { type: "string" } } },
  },
  {
    name: "propose_prompt_edits",
    description:
      "Show the user a diff preview of rewritten prompts. Nothing is saved until the user presses Apply. Each prompt must be the full new scene sentence (28-42 English words) following PROMPT RULES, not a fragment.",
    parameters: {
      type: "object",
      properties: {
        summary: { type: "string", description: "One short Vietnamese sentence describing the change." },
        edits: {
          type: "array",
          items: {
            type: "object",
            properties: {
              scene_id: { type: "string" },
              prompt: { type: "string", description: "Full new prompt sentence." },
              visible_cast: { type: "array", items: { type: "string" }, description: "Roster names on camera after the edit (omit to keep)." },
            },
            required: ["scene_id", "prompt"],
          },
        },
      },
      required: ["summary", "edits"],
    },
  },
  {
    name: "propose_full_run",
    description:
      "Propose the one-command full run: write prompts for every scene that has none yet (free Gemini), then generate one Google Flow image per scene with the chosen character reference images. Consumes Flow daily image quota, so the user must confirm in a card.",
    parameters: {
      type: "object",
      properties: {
        characters: { type: "array", items: { type: "string" }, description: "Roster names whose reference images are attached. Empty = all roster characters." },
        note: { type: "string", description: "Short Vietnamese note for the confirm card." },
      },
      required: ["characters"],
    },
  },
  {
    name: "propose_redo_image",
    description:
      "Propose regenerating the Flow image of ONE scene with an edited prompt (call find_scenes first to read the current prompt). Costs 1 Flow image, so the user must confirm in a card. Never resumes any paused image job.",
    parameters: {
      type: "object",
      properties: {
        scene_id: { type: "string" },
        prompt: { type: "string", description: "Full new prompt sentence with the user's change applied (28-42 English words)." },
        instruction: { type: "string", description: "The user's change, in Vietnamese." },
      },
      required: ["scene_id", "prompt", "instruction"],
    },
  },
  {
    name: "propose_shot_breakdown",
    description:
      "Propose splitting scenes into 2-4 consecutive still shots each (storyboard 'Phân cảnh 2-4 Shots'). Each shot becomes its own Flow image, so this ADDS Flow images; the user sees the count and confirms. The shots are written after the user presses the button in the card, not by you.",
    parameters: {
      type: "object",
      properties: {
        from: { type: "string", description: "First scene id." },
        to: { type: "string", description: "Last scene id (inclusive). Max 40 scenes." },
        count: { type: "integer", description: "Shots per scene: 2, 3 or 4. Omit for automatic (by source length)." },
      },
      required: ["from"],
    },
  },
  {
    name: "open_script_writer",
    description:
      "Open the 'Kịch bản' workspace (English long-form POV Finance narration script, 3,000-4,000 words in 2 parts) with Topic and Content_Focus filled in, and run one action there after the user confirms: write = generate both parts, expand = Critical Expansion of the current script, phonetics = fix TTS pronunciation (free, no AI).",
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["write", "expand", "phonetics"] },
        topic: { type: "string", description: "English topic line (for write)." },
        content_focus: { type: "string", description: "Story content focus (for write), may be Vietnamese." },
        note: { type: "string", description: "Short Vietnamese note for the card." },
      },
      required: ["action"],
    },
  },
];

export function systemPrompt(snapshot: AssistantSnapshot): string {
  const ids = snapshot.scenes.map((scene) => scene.sceneId);
  const withPrompt = snapshot.results.filter((row) => row.prompt.trim()).length;
  return `Bạn là trợ lý AI trong ứng dụng StoryPrompt (biến phụ đề SRT thành prompt ảnh cho Google Flow). Người dùng ra lệnh bằng tiếng Việt; luôn trả lời bằng tiếng Việt, ngắn gọn (tối đa 3 câu).

Bạn chỉ hành động qua các hàm. Quy tắc:
- Sửa prompt: gọi find_scenes để đọc prompt hiện tại, rồi propose_prompt_edits với câu mới hoàn chỉnh. Không bao giờ nói đã lưu: người dùng phải bấm Áp dụng.
- Rà lỗi: gọi qa_scan. Nếu người dùng muốn sửa lỗi, đọc cảnh lỗi bằng find_scenes rồi propose_prompt_edits.
- "Tạo prompt rồi tạo ảnh", "chạy hết", "làm từ đầu đến cuối": gọi propose_full_run với nhân vật được nhắc.
- "Làm lại ảnh cảnh N ...": find_scenes cho cảnh đó, rồi propose_redo_image với prompt đã sửa.
- "Phân cảnh", "tách cảnh thành 2-4 shot/góc máy": gọi propose_shot_breakdown (from/to, count nếu người dùng nói số shot).
- Viết kịch bản lời đọc mới, mở rộng kịch bản, sửa phát âm cho máy đọc: gọi open_script_writer.
- Không có hàm nào để chạy tiếp job ảnh đang tạm dừng: nếu được hỏi, bảo người dùng tự bấm "Chạy tiếp" trong bảng Tạo ảnh khi Flow hết cảnh báo.
- Yêu cầu đổi quần áo/ngoại hình: theo quy ước Prompt Ảnh @You, trang phục do ảnh mẫu quyết định. Vẫn đề xuất nếu người dùng muốn, nhưng nói rõ là lệch quy ước (app sẽ cảnh báo) và gợi ý dùng ảnh mẫu khác.
- Không bịa số cảnh. Số cảnh hợp lệ: ${ids[0] ?? "(chưa có)"} đến ${ids[ids.length - 1] ?? "(chưa có)"} (${ids.length} cảnh, ${withPrompt} cảnh đã có prompt).

PROMPT RULES (bắt buộc cho mọi prompt bạn viết):
${SYSTEM_SCENES}

Dự án hiện tại: tệp "${snapshot.fileName || "(chưa đặt tên)"}". Roster: ${snapshot.knownNames.join(", ") || "(trống)"}. Ảnh mẫu nhân vật có trên máy: ${snapshot.refs.join(", ") || "(chưa có)"}.${snapshot.flow?.quotaLeft !== undefined ? ` Flow còn khoảng ${snapshot.flow.quotaLeft} lượt ảnh hôm nay.` : ""}${snapshot.flow?.jobStatus === "paused" ? " Có một job ảnh đang tạm dừng: KHÔNG được tự chạy tiếp." : ""}`;
}

type Ctx = {
  snapshot: AssistantSnapshot;
  scenes: Scene[];
  results: SceneResult[];
  ids: string[];
  proposals: Proposal[];
  newId: () => string;
};

function toScenes(snapshot: AssistantSnapshot): { scenes: Scene[]; results: SceneResult[] } {
  const scenes: Scene[] = snapshot.scenes.map((scene) => ({ sceneId: scene.sceneId, title: scene.title, heading: "", source: scene.source, start: "", end: "", cueIndexes: [] }));
  const results = scenes.map((scene) => {
    const row = snapshot.results.find((item) => item.sceneId === scene.sceneId);
    return row ? { ...emptyResult(scene), ...row, status: (row.status as SceneResult["status"]) ?? "pending", rejections: [], attempts: 0 } : emptyResult(scene);
  });
  return { scenes, results };
}

function canon(ctx: Ctx, raw: unknown): string | null {
  return typeof raw === "string" || typeof raw === "number" ? canonSceneId(String(raw), ctx.ids) : null;
}

function rosterName(ctx: Ctx, raw: string): string | null {
  const pool = [...ctx.snapshot.knownNames, ...DEFAULT_CHARACTERS];
  return pool.find((name) => eqName(name, raw.replace(/^@/, "").trim())) ?? null;
}

function findScenes(ctx: Ctx, args: Record<string, unknown>) {
  const from = canon(ctx, args.from) ?? undefined;
  const to = canon(ctx, args.to) ?? undefined;
  const character = typeof args.character === "string" ? rosterName(ctx, args.character) : null;
  const contains = typeof args.contains === "string" ? args.contains.toLowerCase().trim() : "";
  const status = typeof args.status === "string" ? args.status : "all";
  const limit = Math.max(1, Math.min(MAX_EDITS, Number(args.limit) || 60));
  const report = status === "ok" || status === "problem" ? scanPrompts({ scenes: ctx.scenes, results: ctx.results, knownNames: ctx.snapshot.knownNames }) : null;
  const bad = new Set(report?.scenes.map((item) => item.sceneId));
  const rows = ctx.scenes.filter((scene) => {
    if (!inRange(ctx.scenes, scene.sceneId, from, to)) return false;
    const row = ctx.results.find((item) => item.sceneId === scene.sceneId)!;
    if (character && !row.visibleCast.some((name) => eqName(name, character))) return false;
    if (contains && !`${row.prompt} ${row.environment} ${scene.source}`.toLowerCase().includes(contains)) return false;
    if (status === "empty" && row.prompt.trim()) return false;
    if (status === "ok" && (bad.has(scene.sceneId) || !row.prompt.trim())) return false;
    if (status === "problem" && !bad.has(scene.sceneId)) return false;
    return true;
  });
  return {
    total: rows.length,
    returned: Math.min(rows.length, limit),
    scenes: rows.slice(0, limit).map((scene) => {
      const row = ctx.results.find((item) => item.sceneId === scene.sceneId)!;
      return { scene_id: scene.sceneId, environment: row.environment, visible_cast: row.visibleCast, prompt: row.prompt, source: scene.source.slice(0, SOURCE_CHARS) };
    }),
  };
}

function qaScan(ctx: Ctx, args: Record<string, unknown>) {
  const from = canon(ctx, args.from) ?? undefined;
  const to = canon(ctx, args.to) ?? undefined;
  const report = scanPrompts({ scenes: ctx.scenes, results: ctx.results, knownNames: ctx.snapshot.knownNames, from, to });
  ctx.proposals.push({ kind: "qa", id: ctx.newId(), report, from, to });
  return {
    checked: report.checked,
    scenes_with_issues: report.scenes.length,
    by_code: report.byCode,
    // Đủ cho model đề xuất sửa; báo cáo đầy đủ đã hiện cho người dùng.
    issues: report.scenes.slice(0, 40).map((item) => ({ scene_id: item.sceneId, problems: item.issues.map((issue) => issue.detail) })),
  };
}

function proposeEdits(ctx: Ctx, args: Record<string, unknown>) {
  const raw = Array.isArray(args.edits) ? args.edits.slice(0, MAX_EDITS) : [];
  const edits: EditItem[] = [];
  const dropped: string[] = [];
  const updated = ctx.results.map((row) => ({ ...row }));
  const seen = new Set<string>();
  for (const item of raw) {
    const row = (item ?? {}) as Record<string, unknown>;
    const sceneId = canon(ctx, row.scene_id);
    const prompt = typeof row.prompt === "string" ? row.prompt.replace(/\s+/g, " ").trim() : "";
    if (!sceneId || !prompt || seen.has(sceneId)) {
      dropped.push(String(row.scene_id ?? "?"));
      continue;
    }
    seen.add(sceneId);
    const current = updated.find((result) => result.sceneId === sceneId)!;
    const cast = Array.isArray(row.visible_cast)
      ? [...new Set((row.visible_cast as unknown[]).map((name) => (typeof name === "string" ? rosterName(ctx, name) : null)).filter((name): name is string => Boolean(name)))]
      : current.visibleCast;
    if (prompt === current.prompt.trim() && cast.join() === current.visibleCast.join()) continue;
    edits.push({ sceneId, before: current.prompt, after: prompt, castBefore: current.visibleCast, castAfter: cast, issues: [] });
    current.prompt = prompt;
    current.visibleCast = cast;
  }
  // Kiểm sau khi áp toàn bộ (trùng lặp giữa các cảnh mới cũng bị bắt).
  for (const edit of edits) {
    const scene = ctx.scenes.find((item) => item.sceneId === edit.sceneId)!;
    const row = updated.find((item) => item.sceneId === edit.sceneId)!;
    edit.issues = checkPrompt({ scene, row, scenes: ctx.scenes, results: updated, knownNames: ctx.snapshot.knownNames }).filter((issue) => issue.code !== "borrowedAction" || !/source_anchor/.test(issue.detail));
  }
  const summary = typeof args.summary === "string" ? args.summary.slice(0, 300) : "Sửa prompt";
  if (edits.length) ctx.proposals.push({ kind: "edits", id: ctx.newId(), summary, edits, dropped });
  return { shown_to_user: edits.length, dropped, with_warnings: edits.filter((edit) => edit.issues.length).length, waiting_for: "user presses Apply" };
}

function proposeFullRun(ctx: Ctx, args: Record<string, unknown>) {
  const asked = Array.isArray(args.characters) ? (args.characters as unknown[]).filter((name): name is string => typeof name === "string") : [];
  const roster = ctx.snapshot.knownNames.length ? ctx.snapshot.knownNames : DEFAULT_CHARACTERS;
  const characters = asked.length ? [...new Set(asked.map((name) => rosterName(ctx, name)).filter((name): name is string => Boolean(name)))] : roster;
  const withPrompt = ctx.results.filter((row) => row.prompt.trim()).length;
  const proposal = {
    kind: "fullRun" as const,
    id: ctx.newId(),
    characters,
    totalScenes: ctx.scenes.length,
    withPrompt,
    needPrompts: ctx.scenes.length - withPrompt,
    imageCount: ctx.scenes.length,
    missingRefs: characters.filter((name) => !ctx.snapshot.refs.some((ref) => eqName(ref, name))),
    quotaLeft: ctx.snapshot.flow?.quotaLeft,
    note: typeof args.note === "string" ? args.note.slice(0, 300) : "",
  };
  if (!ctx.scenes.length) return { error: "Chưa có tệp SRT nào được mở." };
  ctx.proposals.push(proposal);
  return { shown_to_user: true, images: proposal.imageCount, prompts_to_write: proposal.needPrompts, missing_reference_images: proposal.missingRefs, waiting_for: "user confirms" };
}

function proposeRedo(ctx: Ctx, args: Record<string, unknown>) {
  const sceneId = canon(ctx, args.scene_id);
  const prompt = typeof args.prompt === "string" ? args.prompt.replace(/\s+/g, " ").trim() : "";
  if (!sceneId || !prompt) return { error: "Thiếu scene_id hoặc prompt hợp lệ." };
  const scene = ctx.scenes.find((item) => item.sceneId === sceneId)!;
  const current = ctx.results.find((item) => item.sceneId === sceneId)!;
  const row = { ...current, prompt };
  const issues = checkPrompt({ scene, row, scenes: ctx.scenes, results: ctx.results.map((item) => (item.sceneId === sceneId ? row : item)), knownNames: ctx.snapshot.knownNames });
  ctx.proposals.push({ kind: "redo", id: ctx.newId(), sceneId, before: current.prompt, after: prompt, visibleCast: current.visibleCast, instruction: typeof args.instruction === "string" ? args.instruction.slice(0, 300) : "", issues });
  return { shown_to_user: true, flow_images: 1, waiting_for: "user confirms" };
}

function proposeShots(ctx: Ctx, args: Record<string, unknown>) {
  const from = canon(ctx, args.from);
  const to = canon(ctx, args.to ?? args.from) ?? from;
  if (!from || !to) return { error: "Số cảnh không hợp lệ." };
  const start = ctx.ids.indexOf(from);
  const end = ctx.ids.indexOf(to);
  const ids = ctx.ids.slice(Math.min(start, end), Math.max(start, end) + 1);
  const sceneIds = ids.slice(0, 40);
  const count = args.count === 2 || args.count === 3 || args.count === 4 ? (args.count as 2 | 3 | 4) : "auto";
  const estimatedImages = sceneIds.reduce((sum, id) => sum + (count === "auto" ? autoShotCount(ctx.scenes.find((scene) => scene.sceneId === id)?.source ?? "") : count), 0);
  ctx.proposals.push({ kind: "shots", id: ctx.newId(), sceneIds, count, estimatedImages, currentImages: sceneIds.length });
  return { shown_to_user: true, scenes: sceneIds.length, flow_images_after: estimatedImages, dropped_over_limit: Math.max(0, ids.length - sceneIds.length), waiting_for: "user confirms" };
}

function openScript(ctx: Ctx, args: Record<string, unknown>) {
  const action = args.action === "expand" || args.action === "phonetics" ? args.action : "write";
  ctx.proposals.push({
    kind: "script",
    id: ctx.newId(),
    action,
    topic: typeof args.topic === "string" ? args.topic.slice(0, 500) : "",
    contentFocus: typeof args.content_focus === "string" ? args.content_focus.slice(0, 6_000) : "",
    note: typeof args.note === "string" ? args.note.slice(0, 300) : "",
  });
  return { shown_to_user: true, waiting_for: "user confirms" };
}

const ACTIONS = new Set(["propose_prompt_edits", "propose_full_run", "propose_redo_image", "propose_shot_breakdown", "open_script_writer"]);

function execute(ctx: Ctx, name: string, args: Record<string, unknown>): Record<string, unknown> {
  switch (name) {
    case "find_scenes":
      return findScenes(ctx, args);
    case "qa_scan":
      return qaScan(ctx, args);
    case "propose_prompt_edits":
      return proposeEdits(ctx, args);
    case "propose_full_run":
      return proposeFullRun(ctx, args);
    case "propose_redo_image":
      return proposeRedo(ctx, args);
    case "propose_shot_breakdown":
      return proposeShots(ctx, args);
    case "open_script_writer":
      return openScript(ctx, args);
    default:
      return { error: `Không có hàm ${name}.` };
  }
}

function fallbackReply(proposals: Proposal[]): string {
  if (!proposals.length) return "Mình chưa làm được gì với lệnh này. Bạn thử nói rõ số cảnh hoặc việc cần làm nhé.";
  return proposals
    .map((item) => {
      if (item.kind === "edits") return `Mình đề xuất sửa ${item.edits.length} cảnh. Xem thay đổi rồi bấm "Áp dụng" nếu ổn.`;
      if (item.kind === "fullRun") return `Mình đã chuẩn bị chạy hết ${item.totalScenes} cảnh (tạo ${item.imageCount} ảnh). Bấm "Xác nhận" để bắt đầu.`;
      if (item.kind === "shots") return `Mình chuẩn bị phân cảnh ${item.sceneIds.length} cảnh thành khoảng ${item.estimatedImages} shot (thêm khoảng ${item.estimatedImages - item.currentImages} ảnh Flow khi tạo ảnh). Bấm nút trong thẻ để tạo shot.`;
      if (item.kind === "script") return item.action === "write" ? "Mình mở xưởng Kịch bản với chủ đề điền sẵn. Bấm \"Mở và viết\" để bắt đầu." : item.action === "expand" ? "Bấm nút trong thẻ để mở rộng kịch bản lên 3.000–4.000 từ." : "Bấm nút trong thẻ để sửa phát âm cho máy đọc (miễn phí).";
      if (item.kind === "redo") return `Mình đề xuất làm lại ảnh cảnh ${item.sceneId} (tốn 1 lượt Flow). Bấm "Xác nhận" nếu ổn.`;
      return item.report.issueCount ? `Rà ${item.report.checked} cảnh: ${item.report.scenes.length} cảnh có lỗi (${item.report.issueCount} lỗi).` : `Rà ${item.report.checked} cảnh: không thấy lỗi.`;
    })
    .join(" ");
}

export type Limiter = { acquire: (inputTokens: number) => Promise<{ reconcile: (input: number, output: number) => void }> };

/** Chạy một câu lệnh: hỏi model, chạy hàm đọc, dừng ngay khi có đề xuất (tiết kiệm request Gemini). */
export async function runAssistant(args: {
  model: ModelFn;
  history: ChatTurn[];
  snapshot: AssistantSnapshot;
  limiter?: Limiter;
  signal?: AbortSignal;
  now?: () => number;
}): Promise<AssistantReply> {
  const now = args.now ?? Date.now;
  const started = now();
  const { scenes, results } = toScenes(args.snapshot);
  let counter = 0;
  const ctx: Ctx = { snapshot: args.snapshot, scenes, results, ids: scenes.map((scene) => scene.sceneId), proposals: [], newId: () => `p${started.toString(36)}${(counter += 1)}` };
  const system = systemPrompt(args.snapshot);
  const contents: Content[] = args.history
    .filter((turn) => turn.text.trim())
    .slice(-12)
    .map((turn) => ({ role: turn.role === "assistant" ? "model" : "user", parts: [{ text: turn.text.slice(0, 4_000) }] }));
  if (!contents.length || contents[contents.length - 1].role !== "user") throw new Error("Thiếu câu lệnh.");
  const stats = { calls: 0, ms: 0, inputTokens: 0, outputTokens: 0, model: "", tools: [] as string[] };
  let reply = "";
  for (let round = 0; round < MAX_MODEL_CALLS; round += 1) {
    const estimate = Math.ceil((system.length + JSON.stringify(contents).length) / 3.6);
    const lease = await args.limiter?.acquire(estimate);
    const turn = await args.model({ system, contents, tools: TOOLS, signal: args.signal });
    lease?.reconcile(turn.inputTokens || estimate, turn.outputTokens);
    stats.calls += 1;
    stats.inputTokens += turn.inputTokens;
    stats.outputTokens += turn.outputTokens;
    stats.model = turn.model;
    const calls = turn.parts.filter((part) => part.functionCall);
    const text = turn.parts.filter((part) => part.text && !part.thought).map((part) => part.text).join("").trim();
    if (!calls.length) {
      reply = text;
      break;
    }
    // Giữ nguyên lượt của model (kể cả thoughtSignature) để Gemini 3 nối mạch được.
    contents.push({ role: "model", parts: turn.parts });
    const responses: Part[] = [];
    let acted = false;
    for (const part of calls) {
      const call = part.functionCall!;
      stats.tools.push(call.name);
      const response = execute(ctx, call.name, call.args ?? {});
      if (ACTIONS.has(call.name) && !("error" in response)) acted = true;
      responses.push({ functionResponse: { name: call.name, response, ...(call.id ? { id: call.id } : {}) } });
    }
    contents.push({ role: "user", parts: responses });
    if (acted) {
      reply = text;
      break;
    }
  }
  stats.ms = now() - started;
  return { reply: reply || fallbackReply(ctx.proposals), proposals: ctx.proposals, stats };
}
