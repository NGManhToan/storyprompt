import { eqName } from "./cast.js";
import { softenBannedLight, stripHandSkin, tagCast } from "./flow.js";
import { pickAnchor } from "./providers/mock.js";
import type { Rejection, Scene, SceneResult } from "./types.js";
import { PROMPT_MAX_WORDS, PROMPT_MIN_WORDS } from "./types.js";
import { repairEnding, validateDraft, visualKey } from "./validators.js";

/**
 * Rà lỗi prompt (không gọi AI, không tốn lượt): dùng lại validator của pipeline
 * + vài kiểm tra riêng cho quy ước "Prompt Ảnh @You" (không tả ngoại hình, @Tên, địa điểm liền mạch).
 */

export type QaCode =
  | Rejection["code"]
  | "appearanceWords"
  | "untaggedName"
  | "locationJump"
  | "samePrompt"
  | "emptyPrompt";

export type QaIssue = {
  sceneId: string;
  code: QaCode;
  severity: "error" | "warn";
  detail: string;
};

export type QaSceneReport = {
  sceneId: string;
  issues: QaIssue[];
  /** Bản sửa nhanh không cần AI (gắn @, bỏ ánh sáng kịch tính, sửa câu cụt). Chỉ có khi khác bản gốc. */
  quickFix?: string;
};

export type QaReport = { checked: number; scenes: QaSceneReport[]; issueCount: number; byCode: Record<string, number> };

/** Tả ngoại hình / quần áo: ảnh tham chiếu của Flow quyết định, prompt không được tả. */
export const APPEARANCE_WORDS =
  /\b(?:hair(?:ed|cut|style)?|blonde?|brunette|redhead|bald|beard(?:ed)?|mustache|moustache|freckles?|skin\s+tone|(?:blue|green|brown|hazel|grey|gray)\s+eyes|wearing|wears|worn|dressed|dress(?:es)?|outfit|shirt|t-shirt|jacket|blazer|hoodie|sweater|skirt|jeans|trousers|suit|uniform|necklace|earrings|makeup|lipstick)\b/i;

export const QA_LABEL: Record<string, string> = {
  wordCount: `Sai độ dài (${PROMPT_MIN_WORDS}–${PROMPT_MAX_WORDS} từ)`,
  incompleteEnding: "Câu cụt",
  overlayText: "Có chữ trên hình",
  appearanceOverride: "Sai tên @ / mã màu",
  appearanceWords: "Tả ngoại hình / quần áo",
  styleClash: "Từ cảm xúc / ánh sáng kịch tính",
  unnamedCharacter: "Người không tên",
  castAbsent: "Nhân vật không có trong cảnh",
  castMissing: "Thiếu nhân vật",
  observerShot: "@You đứng nhìn người khác",
  castInconsistent: "Nhân vật không khớp",
  untaggedName: "Tên chưa gắn @",
  borrowedAction: "Mượn hành động cảnh bên",
  duplicateVisualKey: "Trùng hình cảnh khác",
  samePrompt: "Prompt giống hệt cảnh khác",
  locationJump: "Địa điểm nhảy qua lại",
  wrongLanguage: "Không phải tiếng Anh",
  emptyPrompt: "Chưa có prompt",
};

const ERROR_CODES = new Set<QaCode>(["wordCount", "incompleteEnding", "overlayText", "appearanceOverride", "wrongLanguage", "castAbsent", "castMissing", "castInconsistent", "unnamedCharacter", "emptyPrompt", "samePrompt"]);

function sev(code: QaCode): "error" | "warn" {
  return ERROR_CODES.has(code) ? "error" : "warn";
}

function untagged(prompt: string, cast: string[]): string[] {
  const out: string[] = [];
  for (const name of cast) {
    if (eqName(name, "You")) {
      if (!/@You\b/.test(prompt)) out.push(name);
      continue;
    }
    if (!new RegExp(`@${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "iu").test(prompt)) out.push(name);
  }
  return out;
}

/** Kiểm một prompt (mới hoặc đang có) của một cảnh, trong bối cảnh cả tập. */
export function checkPrompt(args: {
  scene: Scene;
  row: Pick<SceneResult, "sceneId" | "prompt" | "visibleCast" | "environment" | "sourceAnchor" | "title">;
  scenes: Scene[];
  results: Pick<SceneResult, "sceneId" | "prompt" | "environment">[];
  knownNames: string[];
}): QaIssue[] {
  const { scene, row, scenes, results, knownNames } = args;
  const prompt = (row.prompt ?? "").trim();
  if (!prompt) return [{ sceneId: scene.sceneId, code: "emptyPrompt", severity: "error", detail: "Cảnh chưa có prompt." }];
  const index = scenes.findIndex((item) => item.sceneId === scene.sceneId);
  const neighbors = [scenes[index - 1], scenes[index + 1]].filter((item): item is Scene => Boolean(item));
  const keys = new Map<string, string>();
  // Trùng hình chỉ báo ở cảnh sau (cảnh đầu tiên giữ nguyên).
  for (const other of results) {
    if (other.sceneId === scene.sceneId || !other.prompt) continue;
    const otherIndex = scenes.findIndex((item) => item.sceneId === other.sceneId);
    if (otherIndex > index) continue;
    const key = visualKey(other.environment, other.prompt);
    if (key && !keys.has(key)) keys.set(key, other.sceneId);
  }
  const verdict = validateDraft(
    {
      scene_id: scene.sceneId,
      title: row.title || scene.title,
      environment: row.environment ?? "",
      prompt,
      visible_cast: row.visibleCast ?? [],
      source_anchor: row.sourceAnchor || pickAnchor(scene.source),
    },
    {
      sceneId: scene.sceneId,
      title: scene.title,
      source: scene.source,
      likelyPresent: [],
      neighbors: neighbors.map((item) => ({ sceneId: item.sceneId, title: item.title, source: item.source })),
    },
    knownNames,
    neighbors
      .map((item) => results.find((other) => other.sceneId === item.sceneId))
      .filter((other): other is SceneResult => Boolean(other?.prompt))
      .map((other) => ({ sceneId: other.sceneId, prompt: other.prompt })),
    keys,
  );
  const issues: QaIssue[] = verdict.rejections.map((item) => ({ sceneId: scene.sceneId, code: item.code, severity: sev(item.code), detail: item.detail }));
  const look = APPEARANCE_WORDS.exec(stripHandSkin(prompt))?.[0];
  if (look) {
    issues.push({ sceneId: scene.sceneId, code: "appearanceWords", severity: "warn", detail: `Tả ngoại hình/quần áo ("${look}"): theo quy ước Prompt Ảnh @You, ngoại hình và trang phục lấy từ ảnh mẫu nhân vật.` });
  }
  const loose = untagged(prompt, row.visibleCast ?? []);
  if (loose.length) {
    issues.push({ sceneId: scene.sceneId, code: "untaggedName", severity: "warn", detail: `Chưa gắn @ cho ${loose.join(", ")}: Flow chỉ gắn ảnh mẫu khi có @Tên.` });
  }
  const same = results.find((other) => other.sceneId !== scene.sceneId && other.prompt && other.prompt.trim().toLowerCase() === prompt.toLowerCase());
  if (same && scenes.findIndex((item) => item.sceneId === same.sceneId) < index) {
    issues.push({ sceneId: scene.sceneId, code: "samePrompt", severity: "error", detail: `Giống hệt prompt cảnh ${same.sceneId}.` });
  }
  return issues;
}

function envKey(value: string): string {
  return value.toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, " ").replace(/\s+/g, " ").trim();
}

/** Sửa nhanh không cần AI. Trả về undefined nếu không đổi gì. */
export function quickFix(prompt: string, cast: string[]): string | undefined {
  let next = softenBannedLight(prompt.trim());
  next = tagCast(next, cast);
  next = repairEnding(next).prompt;
  return next !== prompt.trim() ? next : undefined;
}

export function inRange(scenes: Scene[], sceneId: string, from?: string, to?: string): boolean {
  const index = scenes.findIndex((item) => item.sceneId === sceneId);
  const start = from ? scenes.findIndex((item) => item.sceneId === from) : 0;
  const end = to ? scenes.findIndex((item) => item.sceneId === to) : scenes.length - 1;
  return index >= Math.max(0, start) && index <= (end < 0 ? scenes.length - 1 : end);
}

/** Rà cả tập (hoặc một khoảng cảnh). */
export function scanPrompts(args: { scenes: Scene[]; results: SceneResult[]; knownNames: string[]; from?: string; to?: string }): QaReport {
  const { scenes, results, knownNames } = args;
  const out: QaSceneReport[] = [];
  let checked = 0;
  const byCode: Record<string, number> = {};
  const envs = scenes.map((scene) => envKey(results.find((row) => row.sceneId === scene.sceneId)?.environment ?? ""));
  scenes.forEach((scene, index) => {
    if (!inRange(scenes, scene.sceneId, args.from, args.to)) return;
    const row = results.find((item) => item.sceneId === scene.sceneId);
    checked += 1;
    const issues = checkPrompt({
      scene,
      row: row ?? { sceneId: scene.sceneId, prompt: "", visibleCast: [], environment: "", sourceAnchor: "", title: scene.title },
      scenes,
      results,
      knownNames,
    });
    // A → B → A trong 3 cảnh liền: địa điểm nhảy qua lại (thường là lỗi liền mạch).
    if (index > 0 && index < scenes.length - 1 && envs[index] && envs[index - 1] && envs[index - 1] === envs[index + 1] && envs[index] !== envs[index - 1]) {
      issues.push({ sceneId: scene.sceneId, code: "locationJump", severity: "warn", detail: `Địa điểm "${row?.environment}" chen giữa hai cảnh ở "${results.find((item) => item.sceneId === scenes[index - 1].sceneId)?.environment}". Kiểm tra lời thoại có thật sự chuyển cảnh không.` });
    }
    if (!issues.length) return;
    for (const issue of issues) byCode[issue.code] = (byCode[issue.code] ?? 0) + 1;
    const fix = row?.prompt ? quickFix(row.prompt, row.visibleCast ?? []) : undefined;
    out.push({ sceneId: scene.sceneId, issues, quickFix: fix });
  });
  return { checked, scenes: out, issueCount: out.reduce((sum, item) => sum + item.issues.length, 0), byCode };
}

/** Diff theo từ (LCS) để xem trước thay đổi. */
export type DiffPart = { kind: "same" | "add" | "del"; text: string };
export function diffWords(before: string, after: string): DiffPart[] {
  const a = before.split(/(\s+)/).filter(Boolean);
  const b = after.split(/(\s+)/).filter(Boolean);
  if (a.length * b.length > 250_000) return [{ kind: "del", text: before }, { kind: "add", text: after }];
  const dp: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i -= 1) for (let j = b.length - 1; j >= 0; j -= 1) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out: DiffPart[] = [];
  const push = (kind: DiffPart["kind"], text: string) => {
    const last = out[out.length - 1];
    if (last && last.kind === kind) last.text += text;
    else out.push({ kind, text });
  };
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      push("same", a[i]);
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) push("del", a[i++]);
    else push("add", b[j++]);
  }
  while (i < a.length) push("del", a[i++]);
  while (j < b.length) push("add", b[j++]);
  return out;
}
