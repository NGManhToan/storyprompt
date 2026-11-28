import { eqName } from "../../core/cast.js";
import { flowScenes } from "../../core/export.js";
import type { FlowImageManager } from "../flow/imageJobs.js";
import type { JobManager, JobSpec } from "../jobs.js";

/**
 * Lệnh trợ lý tốn lượt ảnh Flow (chỉ chạy sau khi bạn bấm Xác nhận trong thẻ).
 * Đi qua /api/flow/... nên chỉ nhận lệnh từ chính máy chạy server (như nút Tạo ảnh).
 * Không bao giờ chạy tiếp job ảnh đang tạm dừng: luôn tạo job ảnh mới.
 */

export type RunRecord = {
  id: string;
  createdAt: number;
  status: "prompts" | "images" | "error";
  promptJobId?: string;
  flowJobId?: string;
  error?: string;
  imageCount?: number;
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

export function isAssistantRunPath(path: string): boolean {
  return path === "/api/flow/assistant" || path.startsWith("/api/flow/assistant/");
}

type SceneIn = { sceneId: string; prompt: string; references: string[] };

function cleanScenes(raw: unknown): SceneIn[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 2_000)
    .map((item) => (item ?? {}) as Record<string, unknown>)
    .filter((item) => typeof item.sceneId === "string" && typeof item.prompt === "string" && item.prompt.trim())
    .map((item) => ({
      sceneId: item.sceneId as string,
      prompt: item.prompt as string,
      references: Array.isArray(item.references) ? item.references.filter((name): name is string => typeof name === "string") : [],
    }));
}

/** Chỉ gắn ảnh mẫu của các nhân vật đã chọn. Danh sách rỗng = giữ nguyên. */
export function limitReferences(scenes: SceneIn[], characters: string[]): SceneIn[] {
  if (!characters.length) return scenes;
  return scenes.map((scene) => ({ ...scene, references: scene.references.filter((name) => characters.some((item) => eqName(item, name))) }));
}

export class AssistantRuns {
  private runs = new Map<string, RunRecord>();
  constructor(
    private readonly jobs: JobManager,
    private readonly flow: FlowImageManager,
    private readonly options: { forceMockPrompts?: boolean; now?: () => number } = {},
  ) {}

  private now() {
    return this.options.now?.() ?? Date.now();
  }

  get(id: string) {
    return this.runs.get(id);
  }

  /** Một lệnh chạy hết: (nếu cần) tạo prompt ở server → tạo job ảnh Flow mới với nhân vật đã chọn. */
  start(input: { job?: JobSpec; scenes?: unknown; characters?: unknown; label?: unknown; model?: unknown }): { ok: true; run: RunRecord } | { ok: false; error: string } {
    const characters = Array.isArray(input.characters) ? input.characters.filter((name): name is string => typeof name === "string").slice(0, 12) : [];
    const label = typeof input.label === "string" ? input.label.slice(0, 100) : "Trợ lý AI";
    const id = `run-${this.now().toString(36)}-${Math.floor(Math.random() * 1e5).toString(36)}`;
    const direct = cleanScenes(input.scenes);
    if (direct.length) {
      const made = this.flow.create({ label, model: input.model, scenes: limitReferences(direct, characters) });
      if (!made.ok) return made;
      const run: RunRecord = { id, createdAt: this.now(), status: "images", flowJobId: made.id, imageCount: direct.length };
      this.runs.set(id, run);
      return { ok: true, run };
    }
    if (!input.job || typeof input.job !== "object") return { ok: false, error: "Thiếu dữ liệu để chạy." };
    const spec: JobSpec = { ...input.job, mode: this.options.forceMockPrompts ? "mock" : input.job.mode === "mock" ? "mock" : "live" };
    const made = this.jobs.create(spec);
    if (!made.ok) return made;
    const run: RunRecord = { id, createdAt: this.now(), status: "prompts", promptJobId: made.id };
    this.runs.set(id, run);
    void this.continueRun(run, characters, label, input.model);
    return { ok: true, run };
  }

  private async continueRun(run: RunRecord, characters: string[], label: string, model: unknown) {
    try {
      await this.jobs.wait(run.promptJobId!);
      const job = this.jobs.get(run.promptJobId!);
      if (!job) throw new Error("Job prompt đã bị xoá.");
      if (job.status !== "done") throw new Error(job.error || `Tạo prompt chưa xong (${job.status}). Không tạo ảnh.`);
      const scenes = flowScenes(job.scenes, job.results, {
        prefix: job.settings.prefix,
        footer: job.settings.footer,
        roster: job.knownNames,
        aspectRatio: job.settings.aspectRatio,
        arSuffix: false,
      }).map((scene) => ({ sceneId: scene.id, prompt: scene.prompt, references: scene.references }));
      if (!scenes.length) throw new Error("Không có cảnh nào đạt để tạo ảnh.");
      const made = this.flow.create({ label, model, scenes: limitReferences(scenes, characters) });
      if (!made.ok) throw new Error(made.error);
      run.flowJobId = made.id;
      run.imageCount = scenes.length;
      run.status = "images";
    } catch (error) {
      run.status = "error";
      run.error = error instanceof Error ? error.message : String(error);
    }
  }

  /** Làm lại ảnh MỘT cảnh: luôn là job ảnh mới chỉ có cảnh đó (không đụng job đang tạm dừng). */
  redo(input: { sceneId?: unknown; prompt?: unknown; references?: unknown; label?: unknown; model?: unknown }): { ok: true; flowJobId: string } | { ok: false; error: string } {
    const scenes = cleanScenes([{ sceneId: input.sceneId, prompt: input.prompt, references: input.references }]);
    if (!scenes.length) return { ok: false, error: "Thiếu cảnh hoặc prompt." };
    const made = this.flow.create({ label: typeof input.label === "string" ? input.label.slice(0, 100) : `Làm lại cảnh ${scenes[0].sceneId}`, model: input.model, scenes });
    return made.ok ? { ok: true, flowJobId: made.id } : made;
  }
}

function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    const host = request.headers.get("host") ?? new URL(request.url).host;
    const from = new URL(origin);
    return from.host === host || ["localhost", "127.0.0.1", "[::1]"].includes(from.hostname);
  } catch {
    return false;
  }
}

export async function handleAssistantRuns(request: Request, runs: AssistantRuns): Promise<Response> {
  if (!sameOrigin(request)) return json({ error: "Origin không được phép." }, 403);
  const url = new URL(request.url);
  const parts = url.pathname.replace(/\/+$/, "").split("/").filter(Boolean); // api flow assistant ...
  const body = async () => ((await request.json().catch(() => ({}))) ?? {}) as Record<string, unknown>;
  if (parts[3] === "run" && request.method === "POST") {
    const result = runs.start((await body()) as never);
    return result.ok ? json({ ok: true, run: result.run }, 202) : json({ error: result.error }, 400);
  }
  if (parts[3] === "redo" && request.method === "POST") {
    const result = runs.redo(await body());
    return result.ok ? json({ ok: true, flowJobId: result.flowJobId }, 202) : json({ error: result.error }, 400);
  }
  if (parts[3] === "runs" && parts[4] && request.method === "GET") {
    const run = runs.get(parts[4]);
    return run ? json({ run }) : json({ error: "Không tìm thấy." }, 404);
  }
  return json({ error: "Không có route." }, 404);
}
