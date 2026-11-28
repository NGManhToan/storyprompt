import { normalizeVisibleCast } from "../cast.js";
import { SYSTEM_SCENES } from "../prompts.js";
import { checkPrompt, quickFix, type QaIssue } from "../qa.js";
import type { Scene, SceneShot } from "../types.js";

/**
 * Phân cảnh 2–4 shot (chế độ "Phân cảnh (2-4 Shots Breakdown)" của app AI Studio, ở app gốc nút này chưa có phần chạy).
 * Mỗi shot là một prompt riêng, giữ đủ quy tắc Prompt Ảnh @You: @Tên, 28–42 từ, không tả mặt/tóc/quần áo,
 * bàn tay @You thì code tự thêm "(pure flat white skin #FFFFFF)", khung 16:9 do Flow đặt.
 */
export const SHOT_SYSTEM = `${SYSTEM_SCENES}

SHOT BREAKDOWN MODE:
You split ONE scene into several consecutive still shots (a storyboard), instead of one image.
The shots follow the scene's own source in order and together cover it. Do not add events that are not in the source.
Keep the same location and the same light for every shot of a scene (reuse the current prompt's place and light when given).
Vary the framing between shots: for example a wide shot of the place, a medium shot of the action, a point-of-view or detail close-up of the object being handled, an over-the-shoulder shot. Never repeat the same framing and subject twice in a row.
Every shot prompt obeys every rule above: one English sentence of 28 to 42 words, camera framing first, roster characters tagged with @Name, no appearance, no emotion words, plain even light, no readable text, ends with a period.
Return JSON only: {"scenes":[{"scene_id":"...","shots":[{"camera_angle":"...","visible_cast":["Name"],"prompt":"..."}]}]}`;

export type ShotTask = { scene: Scene; prompt?: string; visibleCast?: string[]; environment?: string };
export type ShotCount = 2 | 3 | 4 | "auto";
export type ShotDraft = SceneShot & { issues: QaIssue[] };
export type ShotResult = { sceneId: string; shots: ShotDraft[]; error?: string };

export function autoShotCount(source: string): 2 | 3 | 4 {
  const words = source.trim().split(/\s+/).filter(Boolean).length;
  return words >= 45 ? 4 : words >= 22 ? 3 : 2;
}

export function buildShotPrompt(tasks: ShotTask[], count: ShotCount, knownNames: string[], protagonist = "You"): string {
  const lines = [
    `ROSTER (tag exactly): ${knownNames.join(", ") || "(none)"}`,
    `PROTAGONIST (the narrator "you"/"tôi" is this roster name): ${protagonist}`,
    "",
  ];
  for (const task of tasks) {
    const n = count === "auto" ? autoShotCount(task.scene.source) : count;
    lines.push(`scene_id: ${task.scene.sceneId}`);
    lines.push(`shots_required: ${n}`);
    if (task.environment) lines.push(`location: ${task.environment}`);
    if (task.prompt) lines.push(`current single-image prompt (keep its place and light): ${task.prompt}`);
    if (task.visibleCast?.length) lines.push(`current visible_cast: ${task.visibleCast.join(", ")}`);
    lines.push(`SOURCE: ${task.scene.source.replace(/\s+/g, " ").trim()}`);
    lines.push("");
  }
  lines.push("Write exactly shots_required shots for every scene_id above.");
  return lines.join("\n");
}

function extractJson(text: string): unknown {
  const clean = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  try {
    return JSON.parse(clean);
  } catch {
    const start = clean.indexOf("{");
    const end = clean.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(clean.slice(start, end + 1));
    throw new Error("Gemini trả JSON hỏng.");
  }
}

/** Đọc JSON của model, sửa nhanh (gắn @, bỏ ánh sáng kịch tính, sửa câu cụt) rồi kiểm từng shot. */
export function parseShots(text: string, tasks: ShotTask[], knownNames: string[]): ShotResult[] {
  const data = extractJson(text) as { scenes?: { scene_id?: unknown; shots?: unknown }[] };
  const rows = Array.isArray(data?.scenes) ? data.scenes : [];
  return tasks.map((task) => {
    const row = rows.find((item) => String(item?.scene_id ?? "").replace(/^0+/, "") === task.scene.sceneId.replace(/^0+/, ""));
    const raw = Array.isArray(row?.shots) ? (row!.shots as Record<string, unknown>[]) : [];
    if (raw.length < 2) return { sceneId: task.scene.sceneId, shots: [], error: "Gemini không trả đủ 2 shot cho cảnh này." };
    const shots: ShotDraft[] = raw.slice(0, 4).map((item) => {
      const visibleCast = normalizeVisibleCast(Array.isArray(item.visible_cast) ? (item.visible_cast as string[]) : [], knownNames);
      const original = typeof item.prompt === "string" ? item.prompt.trim() : "";
      const prompt = quickFix(original, visibleCast) ?? original;
      const issues = checkPrompt({
        scene: task.scene,
        row: { sceneId: task.scene.sceneId, prompt, visibleCast, environment: task.environment ?? "", sourceAnchor: "", title: task.scene.title },
        scenes: [task.scene],
        results: [],
        knownNames,
      }).filter((issue) => issue.code !== "castMissing"); // một shot có thể chỉ quay đồ vật / một người
      return { prompt, visibleCast, cameraAngle: typeof item.camera_angle === "string" ? item.camera_angle.slice(0, 60) : undefined, issues };
    });
    const seen = new Set<string>();
    for (const shot of shots) {
      const key = shot.prompt.toLowerCase();
      if (seen.has(key)) shot.issues.push({ sceneId: task.scene.sceneId, code: "samePrompt", severity: "error", detail: "Hai shot giống hệt nhau." });
      seen.add(key);
    }
    return { sceneId: task.scene.sceneId, shots };
  });
}

/** Số ảnh Flow tăng thêm nếu áp dụng phân cảnh (mỗi cảnh vốn 1 ảnh). */
export function extraImages(results: ShotResult[], current: Record<string, number> = {}): number {
  return results.reduce((sum, row) => sum + (row.shots.length ? row.shots.length - (current[row.sceneId] ?? 1) : 0), 0);
}
