import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { ProviderError } from "../../core/errors.js";
import { resolveGeminiModels } from "../../core/providers/gemini.js";
import { DEFAULT_SYSTEM_INSTRUCTION, DEFAULT_USER_PROMPT_TEMPLATE } from "../../core/script/defaults.js";
import type { ReplaceRule } from "../../core/script/findReplace.js";
import { buildExpandPrompt, buildScriptPrompt } from "../../core/script/prompts.js";
import { DEFAULT_REPLACE_RULES } from "../../core/script/replaceRules.js";
import { buildShotPrompt, parseShots, SHOT_SYSTEM, type ShotCount, type ShotTask } from "../../core/script/shots.js";
import { autoSplitContentFocus } from "../../core/script/textSplitter.js";
import { countWords } from "../../core/script/textAnalysis.js";
import { browserGeminiKey } from "../assistant/api.js";
import { buildDialoguePrompt, DIALOGUE_SYSTEM, mockDialogue, parseDialogue, type DialogueAction, type DialogueLine } from "../../core/dialogueAi.js";
import { sharedLimiter } from "../geminiLimiter.js";
import type { UsageStore } from "../jobLanes.js";
import { generateJson, SCRIPT_MODELS, streamText, synthesize, TTS_MODEL, TTS_VOICES, type StreamEvent } from "./gemini.js";
import { mockScriptStream, mockShots } from "./mock.js";

type Fetch = (input: string, init: RequestInit) => Promise<Response>;

export type ScriptOptions = {
  env: NodeJS.ProcessEnv;
  usage: UsageStore;
  /** Nơi lưu cài đặt lời nhắc + quy tắc Tìm & Thay (mặc định thư mục jobs/, đã gitignore). */
  dataDir: string;
  fetchImpl?: Fetch;
};

export type PromptSettings = { systemInstruction: string; customPrompt: string; updatedAt: string | null };

/** Giới hạn free của giọng đọc gemini-3.8-flash-lite-tts theo tài liệu Google: 3 lượt/phút, 10 lượt/ngày. */
export const TTS_LIMITS = { rpm: 3, tpm: 10_000, rpd: 10 };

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

export function isScriptPath(path: string): boolean {
  return path === "/api/script" || path.startsWith("/api/script/");
}

function readJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as T;
  } catch {
    return fallback;
  }
}

function writeJson(file: string, value: unknown) {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(value, null, 2));
  renameSync(tmp, file);
}

export function readPromptSettings(dataDir: string): PromptSettings {
  const saved = readJson<Partial<PromptSettings>>(join(dataDir, "script-settings.json"), {});
  return {
    systemInstruction: typeof saved.systemInstruction === "string" && saved.systemInstruction.trim() ? saved.systemInstruction : DEFAULT_SYSTEM_INSTRUCTION,
    customPrompt: typeof saved.customPrompt === "string" && saved.customPrompt.trim() ? saved.customPrompt : DEFAULT_USER_PROMPT_TEMPLATE,
    updatedAt: typeof saved.updatedAt === "string" ? saved.updatedAt : null,
  };
}

export function sanitizeRules(raw: unknown): ReplaceRule[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 500)
    .map((item) => (item ?? {}) as Record<string, unknown>)
    .filter((item) => typeof item.find === "string" && item.find.length > 0)
    .map((item, index) => ({
      id: typeof item.id === "string" && item.id ? item.id.slice(0, 60) : `rule_${Date.now().toString(36)}_${index}`,
      find: (item.find as string).slice(0, 200),
      replace: typeof item.replace === "string" ? item.replace.slice(0, 400) : "",
      enabled: item.enabled !== false,
      caseSensitive: item.caseSensitive === true,
      wholeWord: item.wholeWord === true,
    }));
}

export function readRules(dataDir: string): ReplaceRule[] {
  const saved = readJson<unknown>(join(dataDir, "replace-rules.json"), null);
  return saved === null ? DEFAULT_REPLACE_RULES : sanitizeRules(saved);
}

const str = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");

function isMock(env: NodeJS.ProcessEnv): boolean {
  return env.STORYPROMPT_ASSISTANT_MOCK === "1" || env.STORYPROMPT_SCRIPT_MOCK === "1";
}

/** Khóa: .env của server trước, rồi khóa Gemini gửi kèm từ trình duyệt (chỉ dùng trong lượt này). */
function pickKey(options: ScriptOptions, body: Record<string, unknown>): { key: string; usageKey: string } | null {
  const settings = (body.settings ?? {}) as Record<string, unknown>;
  const off = Array.isArray(settings.serverOff) && settings.serverOff.includes("gemini");
  if (options.env.GEMINI_API_KEY && !off) return { key: options.env.GEMINI_API_KEY, usageKey: "gemini:server" };
  const key = browserGeminiKey(body.keys);
  return key ? { key, usageKey: "gemini:script-browser" } : null;
}

function modelsFrom(body: Record<string, unknown>): string[] {
  const settings = (body.settings ?? {}) as Record<string, unknown>;
  const first = typeof settings.geminiModel === "string" && settings.geminiModel.trim() ? settings.geminiModel.trim() : SCRIPT_MODELS[0];
  const fallbacks = typeof settings.geminiFallbacks === "string" && settings.geminiFallbacks.trim() ? settings.geminiFallbacks : SCRIPT_MODELS.slice(1).join(",");
  return resolveGeminiModels([first, ...fallbacks.split(",")].map((item) => item.trim()).filter(Boolean));
}

let busy = false;

function sse(events: AsyncIterable<StreamEvent>, signal: AbortSignal | undefined, started: number, onEnd: () => void): Response {
  const encoder = new TextEncoder();
  let keepAlive: ReturnType<typeof setInterval> | undefined;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (value: unknown) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(value)}\n\n`));
        } catch {
          /* trình duyệt đã đóng */
        }
      };
      controller.enqueue(encoder.encode(": connected\n\n"));
      keepAlive = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(": keepalive\n\n"));
        } catch {
          /* bỏ qua */
        }
      }, 8_000);
      let text = "";
      let model = "";
      let inputTokens = 0;
      let outputTokens = 0;
      try {
        for await (const event of events) {
          if (signal?.aborted) break;
          if (event.model) {
            model = event.model;
            send({ model });
          }
          if (event.text) {
            text += event.text;
            send({ text: event.text });
          }
          if (event.inputTokens !== undefined) inputTokens = event.inputTokens;
          if (event.outputTokens !== undefined) outputTokens = event.outputTokens;
        }
        send({ done: true, stats: { model, ms: Date.now() - started, words: countWords(text), inputTokens, outputTokens } });
      } catch (error) {
        const message = error instanceof Error ? error.message : "Lỗi không rõ";
        const status = error instanceof ProviderError ? error.status : 500;
        send({ error: status === 429 ? `Gemini đang giới hạn lượt (free). Đợi vài phút rồi thử lại. ${message}` : message });
      } finally {
        if (keepAlive) clearInterval(keepAlive);
        onEnd();
        try {
          controller.close();
        } catch {
          /* đã đóng */
        }
      }
    },
    cancel() {
      if (keepAlive) clearInterval(keepAlive);
    },
  });
  return new Response(stream, { status: 200, headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache, no-transform", "x-accel-buffering": "no" } });
}

export async function handleScriptApi(request: Request, options: ScriptOptions): Promise<Response> {
  if (!sameOrigin(request)) return json({ error: "Origin không được phép." }, 403);
  const path = new URL(request.url).pathname.replace(/\/+$/, "");
  const method = request.method;
  const ttsUsage = () => options.usage.load("gemini-tts:server").count;

  if (path === "/api/script/status" && method === "GET") {
    const mock = isMock(options.env);
    return json({
      ready: mock || Boolean(options.env.GEMINI_API_KEY),
      mock,
      serverKey: Boolean(options.env.GEMINI_API_KEY),
      models: SCRIPT_MODELS,
      tts: { model: TTS_MODEL, available: !mock && Boolean(options.env.GEMINI_API_KEY), free: true, limits: TTS_LIMITS, usedToday: ttsUsage(), voices: TTS_VOICES, defaultVoice: "Charon" },
    });
  }

  if (path === "/api/script/settings") {
    if (method === "GET") {
      const settings = readPromptSettings(options.dataDir);
      return json({ ...settings, isDefault: settings.systemInstruction === DEFAULT_SYSTEM_INSTRUCTION && settings.customPrompt === DEFAULT_USER_PROMPT_TEMPLATE });
    }
    if (method === "POST") {
      const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
      const file = join(options.dataDir, "script-settings.json");
      if (body.reset === true) {
        writeJson(file, {});
        return json({ ...readPromptSettings(options.dataDir), isDefault: true });
      }
      const current = readPromptSettings(options.dataDir);
      const next = {
        systemInstruction: typeof body.systemInstruction === "string" && body.systemInstruction.trim() ? body.systemInstruction.slice(0, 60_000) : current.systemInstruction,
        customPrompt: typeof body.customPrompt === "string" && body.customPrompt.trim() ? body.customPrompt.slice(0, 30_000) : current.customPrompt,
        updatedAt: new Date().toISOString(),
      };
      if (!next.customPrompt.includes("{{Topic}}") || !next.customPrompt.includes("{{Content_Focus}}")) return json({ error: "Mẫu userPrompt phải còn {{Topic}} và {{Content_Focus}}." }, 400);
      writeJson(file, next);
      return json({ ...next, isDefault: next.systemInstruction === DEFAULT_SYSTEM_INSTRUCTION && next.customPrompt === DEFAULT_USER_PROMPT_TEMPLATE });
    }
  }

  if (path === "/api/script/rules") {
    if (method === "GET") return json({ rules: readRules(options.dataDir) });
    if (method === "POST") {
      const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
      if (body.reset === true) {
        writeJson(join(options.dataDir, "replace-rules.json"), DEFAULT_REPLACE_RULES);
        return json({ rules: DEFAULT_REPLACE_RULES });
      }
      const rules = sanitizeRules(body.rules);
      writeJson(join(options.dataDir, "replace-rules.json"), rules);
      return json({ rules });
    }
  }

  if ((path === "/api/script/generate" || path === "/api/script/expand") && method === "POST") {
    const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    const settings = readPromptSettings(options.dataDir);
    const started = Date.now();
    let prompt = "";
    let system: string | undefined;
    let part = 0;
    if (path === "/api/script/generate") {
      const topic = str(body.topic, 2_000).trim();
      const contentFocus = str(body.contentFocus, 20_000);
      const p1 = str(body.contentFocusPart1, 20_000);
      const p2 = str(body.contentFocusPart2, 20_000);
      if (!topic || (!contentFocus.trim() && !p1.trim() && !p2.trim())) return json({ error: "Cần nhập Topic và Content_Focus." }, 400);
      part = body.part === 1 || body.part === 2 ? body.part : 0;
      const split = autoSplitContentFocus(contentFocus);
      const effectivePart1 = p1.trim() || split.part1 || contentFocus;
      const effectivePart2 = p2.trim() || split.part2 || contentFocus;
      prompt = buildScriptPrompt(
        { topic, contentFocus, contentFocusPart1: p1, contentFocusPart2: p2, previousScript: str(body.previousScript, 60_000), part, isReattempt: body.isReattempt === true },
        settings.customPrompt,
        effectivePart1,
        effectivePart2,
      );
      system = settings.systemInstruction;
    } else {
      const script = str(body.script, 80_000);
      if (!script.trim()) return json({ error: "Chưa có kịch bản để mở rộng." }, 400);
      prompt = buildExpandPrompt({ script, topic: str(body.topic, 2_000), contentFocus: str(body.contentFocus, 20_000), instruction: str(body.instruction, 4_000) || undefined });
    }
    if (isMock(options.env)) return sse(mockScriptStream(part, path.endsWith("expand") ? str(body.script, 80_000) : ""), request.signal, started, () => undefined);
    const picked = pickKey(options, body);
    if (!picked) return json({ error: "Chưa có khóa Gemini: đặt GEMINI_API_KEY trong .env hoặc thêm khóa trong Cài đặt." }, 400);
    if (busy) return json({ error: "Đang viết một kịch bản khác, đợi xong rồi thử lại nhé." }, 429);
    busy = true;
    const limiter = sharedLimiter(options.usage, picked.usageKey);
    const events = streamText({ apiKey: picked.key, models: modelsFrom(body), system, prompt, signal: request.signal, fetchImpl: options.fetchImpl, limiter });
    return sse(events, request.signal, started, () => {
      busy = false;
    });
  }

  if (path === "/api/script/tts" && method === "POST") {
    const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    const text = str(body.text, 20_000).trim();
    const voice = TTS_VOICES.includes(str(body.voice, 40)) ? str(body.voice, 40) : "Charon";
    if (!text) return json({ error: "Chưa có chữ để đọc." }, 400);
    if (isMock(options.env)) return json({ error: "Chế độ thử: không gọi giọng đọc thật." }, 400);
    if (!options.env.GEMINI_API_KEY) return json({ error: "Nghe thử giọng cần GEMINI_API_KEY trong .env của server." }, 400);
    if (ttsUsage() >= TTS_LIMITS.rpd) return json({ error: `Hôm nay đã dùng hết ${TTS_LIMITS.rpd} lượt nghe thử miễn phí (Google giới hạn 10 lượt/ngày). Mai thử lại.` }, 429);
    const limiter = sharedLimiter(options.usage, "gemini-tts:server", TTS_LIMITS);
    const lease = await limiter.acquire(Math.ceil(Math.min(text.length, 600) / 3.6), 0);
    try {
      const out = await synthesize({ apiKey: options.env.GEMINI_API_KEY, text, voice, signal: request.signal, fetchImpl: options.fetchImpl });
      lease.reconcile(0, 0);
      return new Response(new Uint8Array(out.wav).buffer as ArrayBuffer, { status: 200, headers: { "content-type": "audio/wav", "cache-control": "no-store", "x-sample-chars": String(out.sampleText.length), "x-tts-used": String(ttsUsage()) } });
    } catch (error) {
      lease.reconcile(0, 0);
      const status = error instanceof ProviderError && error.status === 429 ? 429 : 502;
      return json({ error: error instanceof Error ? error.message : "Giọng đọc lỗi." }, status);
    }
  }

  if (path === "/api/script/shots" && method === "POST") {
    const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    const knownNames = Array.isArray(body.knownNames) ? body.knownNames.filter((item): item is string => typeof item === "string").map((item) => item.slice(0, 60)).slice(0, 40) : [];
    const tasks: ShotTask[] = (Array.isArray(body.tasks) ? body.tasks : [])
      .slice(0, 12)
      .map((item) => (item ?? {}) as Record<string, unknown>)
      .map((item) => {
        const scene = (item.scene ?? {}) as Record<string, unknown>;
        return {
          scene: { sceneId: str(scene.sceneId, 16), title: str(scene.title, 200), heading: "", source: str(scene.source, 3_000), start: "", end: "", cueIndexes: [] },
          prompt: str(item.prompt, 2_000) || undefined,
          visibleCast: Array.isArray(item.visibleCast) ? item.visibleCast.filter((name): name is string => typeof name === "string").slice(0, 12) : [],
          environment: str(item.environment, 200) || undefined,
        };
      })
      .filter((task) => task.scene.sceneId && task.scene.source.trim());
    if (!tasks.length) return json({ error: "Chưa chọn cảnh nào (tối đa 12 cảnh mỗi lượt)." }, 400);
    const count: ShotCount = body.count === 2 || body.count === 3 || body.count === 4 ? body.count : "auto";
    const started = Date.now();
    const userPrompt = buildShotPrompt(tasks, count, knownNames, str(body.protagonist, 60) || "You");
    try {
      if (isMock(options.env)) return json({ results: parseShots(mockShots(tasks, count), tasks, knownNames), stats: { model: "mock", ms: Date.now() - started, inputTokens: 0, outputTokens: 0 } });
      const picked = pickKey(options, body);
      if (!picked) return json({ error: "Chưa có khóa Gemini." }, 400);
      const out = await generateJson({ apiKey: picked.key, models: modelsFrom(body), system: SHOT_SYSTEM, prompt: userPrompt, signal: request.signal, fetchImpl: options.fetchImpl, limiter: sharedLimiter(options.usage, picked.usageKey) });
      return json({ results: parseShots(out.text, tasks, knownNames), stats: { model: out.model, ms: Date.now() - started, inputTokens: out.inputTokens, outputTokens: out.outputTokens } });
    } catch (error) {
      const status = error instanceof ProviderError && error.status === 429 ? 429 : 502;
      return json({ error: error instanceof Error ? error.message : "Phân cảnh lỗi." }, status);
    }
  }

  if (path === "/api/script/dialogue" && method === "POST") {
    const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    const action: DialogueAction | null = body.action === "polish" || body.action === "translate" ? body.action : null;
    const lines: DialogueLine[] = (Array.isArray(body.lines) ? body.lines : [])
      .slice(0, 60)
      .map((item) => (item ?? {}) as Record<string, unknown>)
      .map((item) => ({ speaker: str(item.speaker, 40), text: str(item.text, 600).trim() }))
      .filter((line) => line.text);
    if (!action) return json({ error: "Thiếu action (polish hoặc translate)." }, 400);
    if (!lines.length) return json({ error: "Cảnh chưa có lời thoại." }, 400);
    const started = Date.now();
    try {
      if (isMock(options.env)) return json({ lines: parseDialogue(mockDialogue(action, lines), lines), stats: { model: "mock", ms: Date.now() - started, inputTokens: 0, outputTokens: 0 } });
      const picked = pickKey(options, body);
      if (!picked) return json({ error: "Chưa có khóa Gemini: đặt GEMINI_API_KEY trong .env hoặc thêm khóa trong Cài đặt." }, 400);
      const out = await generateJson({ apiKey: picked.key, models: modelsFrom(body), system: DIALOGUE_SYSTEM, prompt: buildDialoguePrompt(action, lines), signal: request.signal, fetchImpl: options.fetchImpl, limiter: sharedLimiter(options.usage, picked.usageKey) });
      return json({ lines: parseDialogue(out.text, lines), stats: { model: out.model, ms: Date.now() - started, inputTokens: out.inputTokens, outputTokens: out.outputTokens } });
    } catch (error) {
      const status = error instanceof ProviderError && error.status === 429 ? 429 : 502;
      return json({ error: error instanceof Error ? error.message : "Gemini lỗi." }, status);
    }
  }

  return json({ error: "Không có route." }, 404);
}
