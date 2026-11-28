import type { AssistantSnapshot, ChatTurn } from "../../core/assistantTypes.js";
import { ProviderError } from "../../core/errors.js";
import { DEFAULT_LIMITS } from "../../core/laneLimits.js";
import { resolveGeminiModels } from "../../core/providers/gemini.js";
import { createScheduler } from "../../core/scheduler.js";
import type { UsageStore } from "../jobLanes.js";
import { runAssistant, type Limiter } from "./agent.js";
import { geminiModelFn, type ModelFn } from "./model.js";
import { mockModel } from "./mockModel.js";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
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

export function isAssistantPath(path: string): boolean {
  return path === "/api/assistant" || path.startsWith("/api/assistant/");
}

const str = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");
const names = (value: unknown, max = 60) => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string").map((item) => item.slice(0, 60)).slice(0, max) : []);

export function sanitizeSnapshot(raw: unknown): AssistantSnapshot | null {
  if (!raw || typeof raw !== "object") return null;
  const data = raw as Record<string, unknown>;
  const scenes = Array.isArray(data.scenes) ? data.scenes.slice(0, 2_000) : [];
  const results = Array.isArray(data.results) ? data.results.slice(0, 2_000) : [];
  const flow = data.flow && typeof data.flow === "object" ? (data.flow as Record<string, unknown>) : {};
  return {
    fileName: str(data.fileName, 200),
    scenes: scenes
      .map((item) => (item ?? {}) as Record<string, unknown>)
      .filter((item) => typeof item.sceneId === "string" && item.sceneId)
      .map((item) => ({ sceneId: str(item.sceneId, 16), title: str(item.title, 200), source: str(item.source, 2_000) })),
    results: results
      .map((item) => (item ?? {}) as Record<string, unknown>)
      .filter((item) => typeof item.sceneId === "string")
      .map((item) => ({
        sceneId: str(item.sceneId, 16),
        status: str(item.status, 20) || "pending",
        title: str(item.title, 200),
        environment: str(item.environment, 200),
        prompt: str(item.prompt, 2_000),
        visibleCast: names(item.visibleCast, 12),
        sourceAnchor: str(item.sourceAnchor, 400),
      })),
    knownNames: names(data.knownNames),
    refs: names(data.refs, 40),
    flow: {
      quotaLeft: typeof flow.quotaLeft === "number" ? flow.quotaLeft : undefined,
      jobId: str(flow.jobId, 60) || undefined,
      jobStatus: str(flow.jobStatus, 20) || undefined,
      pending: typeof flow.pending === "number" ? flow.pending : undefined,
    },
  };
}

function sanitizeHistory(raw: unknown): ChatTurn[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(-20)
    .map((item) => (item ?? {}) as Record<string, unknown>)
    .filter((item) => (item.role === "user" || item.role === "assistant") && typeof item.text === "string")
    .map((item) => ({ role: item.role as ChatTurn["role"], text: (item.text as string).slice(0, 4_000) }));
}

export type AssistantOptions = {
  env: NodeJS.ProcessEnv;
  usage: UsageStore;
  /** Cho test: thay model. */
  model?: ModelFn;
};

function browserGeminiKey(raw: unknown): string {
  if (!Array.isArray(raw)) return "";
  for (const item of raw.slice(0, 40)) {
    const row = (item ?? {}) as Record<string, unknown>;
    if (row.provider === "gemini" && row.enabled !== false && typeof row.key === "string" && row.key.trim()) return row.key.trim().slice(0, 400);
  }
  return "";
}

/** Chọn model: mock (test) → khóa .env của server → khóa gửi kèm từ trình duyệt (chỉ trong bộ nhớ). */
function pickModel(options: AssistantOptions, body: Record<string, unknown>): { model: ModelFn; usageKey: string; label: string } | null {
  if (options.model) return { model: options.model, usageKey: "gemini:assistant-test", label: "test" };
  if (options.env.STORYPROMPT_ASSISTANT_MOCK === "1") return { model: mockModel, usageKey: "gemini:assistant-mock", label: "mock" };
  const settings = (body.settings ?? {}) as Record<string, unknown>;
  const off = Array.isArray(settings.serverOff) && settings.serverOff.includes("gemini");
  const first = typeof settings.geminiModel === "string" && settings.geminiModel.trim() ? settings.geminiModel.trim() : "gemini-3.1-flash-lite";
  const fallbacks = typeof settings.geminiFallbacks === "string" ? settings.geminiFallbacks : "gemini-4-hydrogen";
  const models = resolveGeminiModels([first, ...fallbacks.split(",")].map((item) => item.trim()).filter(Boolean));
  if (options.env.GEMINI_API_KEY && !off) return { model: geminiModelFn({ apiKey: options.env.GEMINI_API_KEY, models }), usageKey: "gemini:server", label: models[0] };
  const key = browserGeminiKey(body.keys);
  if (key) return { model: geminiModelFn({ apiKey: key, models }), usageKey: "gemini:assistant-browser", label: models[0] };
  return null;
}

/** Dùng chung hạn mức Gemini của app (RPM/TPM/RPD free, bộ đếm ngày ghi đĩa cùng các lượt chạy nền). */
function limiterFor(options: AssistantOptions, usageKey: string, settings: Record<string, unknown>): Limiter {
  const day = options.usage.load(usageKey);
  const n = (key: string, fallback: number) => (typeof settings[key] === "number" && (settings[key] as number) > 0 ? (settings[key] as number) : fallback);
  const scheduler = createScheduler({
    rpm: n("rpm", DEFAULT_LIMITS.gemini.rpm),
    tpm: n("tpm", DEFAULT_LIMITS.gemini.tpm),
    rpd: n("rpd", DEFAULT_LIMITS.gemini.rpd),
    tpmInputOnly: true,
    dayKey: day.dayKey,
    dayCount: day.count,
    onUsage: (next) => options.usage.save(usageKey, next),
  });
  return {
    acquire: async (input) => {
      const lease = await scheduler.acquire({ input, output: 2_000 });
      return { reconcile: (actualInput, output) => lease.reconcile(actualInput + output, output) };
    },
  };
}

// Một lệnh chạy một lúc là đủ (tránh dồn request Gemini free).
let busy = false;

export async function handleAssistantApi(request: Request, options: AssistantOptions): Promise<Response> {
  if (!sameOrigin(request)) return json({ error: "Origin không được phép." }, 403);
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "");
  if (path === "/api/assistant/status" && request.method === "GET") {
    const picked = pickModel(options, {});
    return json({ ready: Boolean(picked), mock: options.env.STORYPROMPT_ASSISTANT_MOCK === "1", model: picked?.label ?? null, serverKey: Boolean(options.env.GEMINI_API_KEY) });
  }
  if (path !== "/api/assistant/chat" || request.method !== "POST") return json({ error: "Không có route." }, 404);
  const body = ((await request.json().catch(() => null)) ?? null) as Record<string, unknown> | null;
  if (!body) return json({ error: "Body JSON không hợp lệ." }, 400);
  const snapshot = sanitizeSnapshot(body.snapshot);
  const history = sanitizeHistory(body.history);
  if (!snapshot) return json({ error: "Thiếu dữ liệu dự án." }, 400);
  if (!history.length || history[history.length - 1].role !== "user") return json({ error: "Thiếu câu lệnh." }, 400);
  const picked = pickModel(options, body);
  if (!picked) return json({ error: "Chưa có khóa Gemini: thêm khóa trong Cài đặt hoặc đặt GEMINI_API_KEY trong .env." }, 400);
  if (busy) return json({ error: "Trợ lý đang xử lý lệnh trước, đợi chút nhé." }, 429);
  busy = true;
  try {
    const result = await runAssistant({ model: picked.model, history, snapshot, limiter: limiterFor(options, picked.usageKey, (body.settings ?? {}) as Record<string, unknown>), signal: request.signal });
    return json(result);
  } catch (error) {
    const status = error instanceof ProviderError ? (error.status === 429 ? 429 : 502) : 500;
    const message = (error instanceof Error ? error.message : "Lỗi không rõ").replace(/key=[^&\s"]+/gi, "key=***").slice(0, 400);
    return json({ error: status === 429 ? `Gemini đang giới hạn lượt (free). Thử lại sau ít phút. ${message}` : message }, status);
  } finally {
    busy = false;
  }
}
