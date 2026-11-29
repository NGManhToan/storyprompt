import type { GenerateRequest, Scene } from "./types.js";

/**
 * Lượt lập kế hoạch: AI đọc cả kịch bản một lần, gắn cho mỗi cảnh loại khung, chủ thể và cờ Flashback
 * theo đúng tỷ lệ của file prompt mẫu, rồi lượt viết prompt làm theo.
 */
export type PlanShot = "broll" | "medium" | "wide" | "ots" | "pov" | "overhead" | "map";
export type ScenePlan = { sceneId: string; shot: PlanShot; subject: string; flashback: boolean };

const SHOTS: PlanShot[] = ["broll", "medium", "wide", "ots", "pov", "overhead", "map"];

/** Tỷ lệ đo từ file mẫu của bạn (177 cảnh). */
export const REFERENCE_MIX = { scenes: 177, broll: 100, medium: 29, wide: 15, ots: 7, pov: 4, flashback: 21, narrator: 36, otherPeople: 22 };

export function planQuotas(count: number) {
  const share = (part: number) => Math.max(0, Math.round((count * part) / REFERENCE_MIX.scenes));
  return {
    broll: share(REFERENCE_MIX.broll),
    medium: share(REFERENCE_MIX.medium),
    wide: share(REFERENCE_MIX.wide),
    ots: share(REFERENCE_MIX.ots),
    pov: share(REFERENCE_MIX.pov),
    flashback: share(REFERENCE_MIX.flashback),
    narrator: share(REFERENCE_MIX.narrator),
    otherPeople: share(REFERENCE_MIX.otherPeople),
  };
}

export const SYSTEM_PLAN = `You are the storyboard planner for a long-form 2D webtoon video essay narrated in the second person.
Read the WHOLE script first, then plan one shot for every scene. Return JSON only, matching the schema.
For each scene give:
- shot: broll (close-up of the object, document, screen, chart or receipt the line talks about), medium (a person doing something), wide (establishing interior/exterior shot of the current place, also used as a breather on short abstract lines and when the story reaches a new place), ots (over-the-shoulder from behind the narrator looking at a document or screen), pov (the narrator's own hand handling an object), overhead (flat-lay of several objects), map (geography cutaway).
- subject: "you" when the narrator is on camera, the plain first name of another person when that person is on camera alone (never the narrator watching them), or "object" / "place".
- flashback: true when the scene pictures an earlier part of someone's history (years prior, at age 26, back then, when he first got promoted, he had purchased). Backstory runs usually come in stretches of a few scenes; present-day explanation is not a flashback. Flashback is mostly medium and wide shots; documents inside a backstory usually stay plain broll.
Rules: hit the target counts given in the request as closely as you can (count before answering). Spread wide shots through the whole video. Lines about another person doing something show that person alone. Channel outro lines (like, subscribe, comment) are a wide shot of the current place.`;

export function buildPlanRequest(args: { scenes: Scene[]; knownNames: string[]; maxOutputTokens: number }): GenerateRequest {
  const quotas = planQuotas(args.scenes.length);
  const sceneIds = args.scenes.map((scene) => scene.sceneId);
  const promptText = [
    `ROSTER (characters with reference images): ${args.knownNames.join(", ") || "(none)"}. "You" is the narrator.`,
    `TARGET COUNTS for these ${args.scenes.length} scenes (from the user's approved file): broll ${quotas.broll}, medium ${quotas.medium}, wide ${quotas.wide}, ots ${quotas.ots}, pov ${quotas.pov}; flashback true on ${quotas.flashback} scenes; subject "you" on ${quotas.narrator} scenes; another named person alone on about ${quotas.otherPeople} scenes when the script has such a person.`,
    `Plan exactly ${args.scenes.length} scenes, ids ${sceneIds[0]} to ${sceneIds[sceneIds.length - 1]}, in order.`,
    "SCRIPT (scene id: narration):",
    args.scenes.map((scene) => `${scene.sceneId}: ${scene.source.replace(/\s+/g, " ").trim()}`).join("\n"),
  ].join("\n\n");
  const responseSchema = {
    type: "object",
    properties: {
      scenes: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: { type: "string" },
            shot: { type: "string", enum: SHOTS },
            subject: { type: "string" },
            flashback: { type: "boolean" },
          },
          required: ["id", "shot", "subject", "flashback"],
        },
      },
    },
    required: ["scenes"],
  };
  const inputTokens = Math.ceil((SYSTEM_PLAN.length + promptText.length) / 4);
  const outputTokens = 22 * args.scenes.length;
  return {
    kind: "plan",
    systemText: SYSTEM_PLAN,
    promptText,
    responseSchema,
    maxOutputTokens: Math.max(2048, Math.min(args.maxOutputTokens, 30 * args.scenes.length + 1024)),
    temperature: 0.3,
    sceneIds: [],
    tasks: [],
    estimatedTokens: inputTokens + outputTokens,
    estimatedInputTokens: inputTokens,
    estimatedOutputTokens: outputTokens,
  };
}

/** Đọc kế hoạch; bỏ hàng lạ. Trả Map theo sceneId. */
export function parsePlan(text: string, sceneIds: string[]): Map<string, ScenePlan> {
  const plan = new Map<string, ScenePlan>();
  let payload: unknown;
  try {
    payload = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ""));
  } catch {
    return plan;
  }
  const rows = Array.isArray(payload) ? payload : (payload as { scenes?: unknown })?.scenes;
  if (!Array.isArray(rows)) return plan;
  const known = new Set(sceneIds);
  for (const row of rows as Array<Record<string, unknown>>) {
    const raw = String(row?.id ?? "").trim();
    const id = known.has(raw) ? raw : /^\d+$/.test(raw) && known.has(raw.padStart(3, "0")) ? raw.padStart(3, "0") : "";
    if (!id || plan.has(id)) continue;
    const shot = SHOTS.includes(row.shot as PlanShot) ? (row.shot as PlanShot) : "broll";
    const subject = String(row.subject ?? "object").trim().slice(0, 40) || "object";
    plan.set(id, { sceneId: id, shot, subject, flashback: row.flashback === true });
  }
  return plan;
}

/**
 * Sửa lệch tỷ lệ một cách tất định (giảm dao động giữa các lần chạy):
 * Flashback trên B-Roll tối đa ~1/5 số Flashback; "you" trên B-Roll/wide-không-người đổi thành object.
 */
export function balancePlan(plan: Map<string, ScenePlan>, count: number): Map<string, ScenePlan> {
  const quotas = planQuotas(count);
  const rows = [...plan.values()];
  const brollFlash = rows.filter((row) => row.flashback && row.shot === "broll");
  const allowed = Math.max(1, Math.round(quotas.flashback / 5));
  for (const row of brollFlash.slice(allowed)) row.flashback = false;
  for (const row of rows) {
    if (row.shot === "broll" || row.shot === "overhead" || row.shot === "map") {
      if (row.subject.toLowerCase() !== "object") row.subject = "object";
    }
  }
  return plan;
}

/**
 * Kế hoạch cho một nhân vật roster khác You (có ảnh mẫu) mà câu kể không cho họ đứng trong khung → đổi sang B-Roll,
 * vì validator sẽ loại (file mẫu cũng không bao giờ đưa Derek/Julian/Arthur lên hình).
 */
export function fitPlan(row: ScenePlan | undefined, present: string[], knownNames: string[]): ScenePlan | undefined {
  if (!row) return row;
  const subject = row.subject.toLowerCase();
  const roster = knownNames.find((name) => name.toLowerCase() === subject && subject !== "you");
  if (roster && !present.some((name) => name.toLowerCase() === subject)) {
    return { ...row, shot: "broll", subject: "object" };
  }
  return row;
}

const SHOT_TEXT: Record<PlanShot, string> = {
  broll: "Close-up B-Roll shot of",
  medium: "Medium shot of",
  wide: "Wide interior/exterior shot of",
  ots: "Over-the-shoulder shot from behind @You",
  pov: "First-person POV of @You's hand",
  overhead: "Overhead flat-lay B-Roll shot of",
  map: "Wide map cutaway of",
};

/** Dòng kế hoạch gửi kèm từng cảnh cho lượt viết prompt. */
export function planLine(row: ScenePlan | undefined, knownNames: string[]): string {
  if (!row) return "";
  const you = knownNames.some((name) => name.toLowerCase() === "you");
  let opener = SHOT_TEXT[row.shot];
  if (!you) opener = opener.replace(/@You's/g, "the narrator's").replace(/@You/g, "the narrator");
  const subject = row.subject.toLowerCase();
  const who =
    subject === "you"
      ? you
        ? "@You on camera"
        : "the narrator on camera"
      : subject === "object" || subject === "place"
        ? "no person, only the object or place"
        : knownNames.some((name) => name.toLowerCase() === subject)
          ? `@${row.subject} alone on camera`
          : `${row.subject} alone on camera (plain name, no at-sign, not in visible_cast)`;
  const flash = row.flashback ? `"Flashback " + ` : "";
  return `PLAN (follow it): ${flash}"${opener} ..."; subject: ${who}.`;
}
