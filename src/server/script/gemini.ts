import { ProviderError } from "../../core/errors.js";
import { createModelBreaker, type ModelBreaker } from "../../core/providers/gemini.js";
import type { Limiter } from "../geminiLimiter.js";

/**
 * Gọi Gemini REST cho phần Kịch bản: stream chữ (SSE), một lượt JSON, và giọng đọc (TTS).
 * Khóa đi qua header x-goog-api-key, không nằm trong URL, không bao giờ in ra lỗi.
 * Chuỗi model và thời gian nghỉ khi lỗi giống app "Kịch bản fin": 429 → nghỉ 5 phút, 404 → 1 giờ, 503/treo → 2 phút.
 */
type Fetch = (input: string, init: RequestInit) => Promise<Response>;
const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";

export const SCRIPT_MODELS = ["gemini-3.1-flash-lite", "gemini-4-hydrogen"];
export const TTS_MODEL = "gemini-3.8-flash-lite-tts";
/** Danh sách giọng có sẵn của Gemini TTS theo tài liệu chính thức (API không có lệnh liệt kê giọng). */
export const TTS_VOICES = [
  "Charon",
  "Kore",
  "Puck",
  "Zephyr",
  "Fenrir",
  "Leda",
  "Orus",
  "Aoede",
  "Callirrhoe",
  "Autonoe",
  "Enceladus",
  "Iapetus",
  "Umbriel",
  "Algieba",
  "Despina",
  "Erinome",
  "Algenib",
  "Rasalgethi",
  "Laomedeia",
  "Achernar",
  "Alnilam",
  "Schedar",
  "Gacrux",
  "Pulcherrima",
  "Achird",
  "Zubenelgenubi",
  "Vindemiatrix",
  "Sadachbia",
  "Sadaltager",
  "Sulafat",
];

export const sharedBreaker: ModelBreaker = createModelBreaker();

export function redact(text: string, key: string): string {
  let out = text.replace(/key=[^&\s"]+/gi, "key=***").replace(/AIza[0-9A-Za-z_-]{10,}/g, "***");
  if (key) out = out.split(key).join("***");
  return out;
}

export function estimateInput(...texts: string[]): number {
  return Math.ceil(texts.reduce((sum, text) => sum + text.length, 0) / 3.6);
}

function modelConfig(model: string): Record<string, unknown> {
  // Như app gốc: model gemini-4-* bật suy nghĩ mức thấp, model khác để mặc định.
  return model.startsWith("gemini-4-") ? { thinkingConfig: { thinkingLevel: "LOW" } } : {};
}

function order(models: string[], breaker: ModelBreaker, now: number): string[] {
  const healthy = models.filter((model) => breaker.coolUntil(model) <= now);
  const cooling = models.filter((model) => breaker.coolUntil(model) > now);
  return healthy.length ? [...healthy, ...cooling] : models;
}

function classify(status: number, model: string, breaker: ModelBreaker, now: number): "fatal" | "next" {
  if (status === 400 || status === 401 || status === 403) return "fatal";
  if (status === 404) breaker.mark(model, 60 * 60_000);
  else if (status === 429) breaker.mark(model, 5 * 60_000);
  else breaker.mark(model, 2 * 60_000);
  void now;
  return "next";
}

/** Như app gốc: thử lại nhiều vòng khi Gemini quá tải (503) hoặc treo; 404/429 thì bỏ model đó trong lượt này. */
const ROUNDS = 3;
function pause(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}

export type StreamEvent = { text?: string; model?: string; inputTokens?: number; outputTokens?: number };

/** Stream chữ: thử từng model; chỉ đổi model khi chưa nhận chữ nào (đã nhận rồi mà đứt thì báo lỗi, tránh lặp đoạn). */
export async function* streamText(options: {
  apiKey: string;
  models?: string[];
  system?: string;
  prompt: string;
  signal?: AbortSignal;
  fetchImpl?: Fetch;
  breaker?: ModelBreaker;
  limiter?: Limiter;
  firstTokenMs?: number;
  rounds?: number;
  now?: () => number;
}): AsyncGenerator<StreamEvent> {
  const fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
  const breaker = options.breaker ?? sharedBreaker;
  const now = options.now ?? Date.now;
  const list = options.models?.length ? options.models : SCRIPT_MODELS;
  let last: ProviderError | null = null;
  const skip = new Set<string>();
  for (let round = 1; round <= (options.rounds ?? ROUNDS); round++) {
    const models = order(list, breaker, now()).filter((model) => !skip.has(model));
    if (!models.length) break;
    if (round > 1) await pause(2_000 * (round - 1), options.signal);
    const firstTokenMs = (options.firstTokenMs ?? 25_000) + (round - 1) * 10_000;
    for (const model of models) {
      if (options.signal?.aborted) throw new ProviderError("Đã huỷ.", { status: 499, lane: "gemini" });
      const lease = await options.limiter?.acquire(estimateInput(options.system ?? "", options.prompt), 6_000);
      const controller = new AbortController();
      const onAbort = () => controller.abort();
      options.signal?.addEventListener("abort", onAbort, { once: true });
      let firstTimer: ReturnType<typeof setTimeout> | undefined = setTimeout(() => controller.abort(), firstTokenMs);
      let gotText = false;
      let inputTokens = 0;
      let outputTokens = 0;
      try {
        const response = await fetchImpl(`${ENDPOINT}/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-goog-api-key": options.apiKey },
          signal: controller.signal,
          body: JSON.stringify({
            ...(options.system ? { systemInstruction: { parts: [{ text: options.system }] } } : {}),
            contents: [{ role: "user", parts: [{ text: options.prompt }] }],
            generationConfig: modelConfig(model),
          }),
        });
        if (!response.ok || !response.body) {
          const raw = redact(await response.text().catch(() => ""), options.apiKey).slice(0, 300);
          last = new ProviderError(`Gemini ${model} HTTP ${response.status}: ${raw}`, { status: response.status, lane: "gemini" });
          lease?.reconcile(0, 0);
          if (classify(response.status, model, breaker, now()) === "fatal") throw last;
          if (response.status === 404 || response.status === 429) skip.add(model);
          continue;
        }
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed.startsWith("data:")) continue;
            const payload = trimmed.slice(5).trim();
            if (!payload || payload === "[DONE]") continue;
            let data: {
              candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[];
              usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
            };
            try {
              data = JSON.parse(payload);
            } catch {
              continue;
            }
            if (data.usageMetadata) {
              inputTokens = data.usageMetadata.promptTokenCount ?? inputTokens;
              outputTokens = (data.usageMetadata.candidatesTokenCount ?? 0) + (data.usageMetadata.thoughtsTokenCount ?? 0);
            }
            const text = (data.candidates?.[0]?.content?.parts ?? [])
              .filter((part) => !part.thought && part.text)
              .map((part) => part.text)
              .join("");
            if (text) {
              if (!gotText) {
                gotText = true;
                if (firstTimer) clearTimeout(firstTimer);
                firstTimer = undefined;
                yield { model };
              }
              yield { text };
            }
          }
        }
        lease?.reconcile(inputTokens, outputTokens);
        if (!gotText) {
          last = new ProviderError(`Gemini ${model} không trả chữ nào.`, { status: 502, lane: "gemini" });
          breaker.mark(model, 2 * 60_000);
          continue;
        }
        breaker.clear(model);
        yield { inputTokens, outputTokens };
        return;
      } catch (error) {
        if (error instanceof ProviderError && (error.status === 400 || error.status === 401 || error.status === 403)) throw error;
        if (options.signal?.aborted) throw new ProviderError("Đã huỷ.", { status: 499, lane: "gemini" });
        const message = error instanceof Error ? redact(error.message, options.apiKey) : "Gemini lỗi.";
        if (gotText) throw new ProviderError(`Kết nối Gemini bị đứt giữa chừng (${model}): ${message}`, { status: 502, lane: "gemini" });
        breaker.mark(model, 2 * 60_000);
        last = new ProviderError(controller.signal.aborted ? `Gemini ${model} không trả lời trong ${Math.round(firstTokenMs / 1000)} giây.` : `Gemini ${model}: ${message}`, {
          status: 504,
          lane: "gemini",
        });
      } finally {
        if (firstTimer) clearTimeout(firstTimer);
        options.signal?.removeEventListener("abort", onAbort);
      }
    }
  }
  throw last ?? new ProviderError("Không có model Gemini nào phản hồi.", { status: 503, lane: "gemini" });
}

/** Một lượt trả JSON (dùng cho phân cảnh 2–4 shot). */
export async function generateJson(options: {
  apiKey: string;
  models?: string[];
  system: string;
  prompt: string;
  signal?: AbortSignal;
  fetchImpl?: Fetch;
  breaker?: ModelBreaker;
  limiter?: Limiter;
  timeoutMs?: number;
  rounds?: number;
  now?: () => number;
}): Promise<{ text: string; model: string; inputTokens: number; outputTokens: number }> {
  const fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
  const breaker = options.breaker ?? sharedBreaker;
  const now = options.now ?? Date.now;
  let last: ProviderError | null = null;
  const skip = new Set<string>();
  for (let round = 1; round <= (options.rounds ?? ROUNDS); round++) {
    const models = order(options.models?.length ? options.models : SCRIPT_MODELS, breaker, now()).filter((model) => !skip.has(model));
    if (!models.length) break;
    if (round > 1) await pause(2_000 * (round - 1), options.signal);
    for (const model of models) {
      const lease = await options.limiter?.acquire(estimateInput(options.system, options.prompt), 3_000);
      const controller = new AbortController();
      const onAbort = () => controller.abort();
      options.signal?.addEventListener("abort", onAbort, { once: true });
      const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 90_000);
      try {
        const response = await fetchImpl(`${ENDPOINT}/${encodeURIComponent(model)}:generateContent`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-goog-api-key": options.apiKey },
          signal: controller.signal,
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: options.system }] },
            contents: [{ role: "user", parts: [{ text: options.prompt }] }],
            generationConfig: { responseMimeType: "application/json", ...modelConfig(model) },
          }),
        });
        const raw = await response.text();
        if (!response.ok) {
          last = new ProviderError(`Gemini ${model} HTTP ${response.status}: ${redact(raw, options.apiKey).slice(0, 300)}`, { status: response.status, lane: "gemini" });
          lease?.reconcile(0, 0);
          if (classify(response.status, model, breaker, now()) === "fatal") throw last;
          if (response.status === 404 || response.status === 429) skip.add(model);
          continue;
        }
        const data = JSON.parse(raw) as {
          candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[];
          usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
        };
        const text = (data.candidates?.[0]?.content?.parts ?? [])
          .filter((part) => !part.thought)
          .map((part) => part.text ?? "")
          .join("");
        const inputTokens = data.usageMetadata?.promptTokenCount ?? 0;
        const outputTokens = (data.usageMetadata?.candidatesTokenCount ?? 0) + (data.usageMetadata?.thoughtsTokenCount ?? 0);
        lease?.reconcile(inputTokens, outputTokens);
        return { text, model, inputTokens, outputTokens };
      } catch (error) {
        if (error instanceof ProviderError && (error.status === 400 || error.status === 401 || error.status === 403)) throw error;
        if (options.signal?.aborted) throw new ProviderError("Đã huỷ.", { status: 499, lane: "gemini" });
        breaker.mark(model, 2 * 60_000);
        last =
          error instanceof ProviderError ? error : new ProviderError(`Gemini ${model}: ${error instanceof Error ? redact(error.message, options.apiKey) : "lỗi"}`, { status: 502, lane: "gemini" });
      } finally {
        clearTimeout(timer);
        options.signal?.removeEventListener("abort", onAbort);
      }
    }
  }
  throw last ?? new ProviderError("Không có model Gemini nào phản hồi.", { status: 503, lane: "gemini" });
}

/** PCM 16-bit mono → WAV để trình duyệt phát được. */
export function pcmToWav(pcm: Uint8Array, sampleRate = 24_000): Uint8Array {
  const header = new ArrayBuffer(44);
  const view = new DataView(header);
  const write = (offset: number, text: string) => [...text].forEach((char, index) => view.setUint8(offset + index, char.charCodeAt(0)));
  write(0, "RIFF");
  view.setUint32(4, 36 + pcm.length, true);
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, pcm.length, true);
  const out = new Uint8Array(44 + pcm.length);
  out.set(new Uint8Array(header), 0);
  out.set(pcm, 44);
  return out;
}

/** Nghe thử giọng đọc (như app gốc: 600 ký tự đầu, giọng Charon, phong cách người kể ngôi thứ hai điềm tĩnh). */
export async function synthesize(options: { apiKey: string; text: string; voice: string; signal?: AbortSignal; fetchImpl?: Fetch }): Promise<{ wav: Uint8Array; sampleText: string }> {
  const fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
  const sampleText = options.text.slice(0, 600);
  const response = await fetchImpl(`${ENDPOINT}/${TTS_MODEL}:generateContent`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": options.apiKey },
    signal: options.signal,
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: `Say in a contemplative, stoic, grounded, emotionally detached, realistic second-person narrator voice: ${sampleText}` }] }],
      generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: options.voice } } } },
    }),
  });
  const raw = await response.text();
  if (!response.ok) throw new ProviderError(`Giọng đọc Gemini HTTP ${response.status}: ${redact(raw, options.apiKey).slice(0, 300)}`, { status: response.status, lane: "gemini" });
  const data = JSON.parse(raw) as { candidates?: { content?: { parts?: { inlineData?: { data?: string; mimeType?: string } }[] } }[] };
  const inline = data.candidates?.[0]?.content?.parts?.find((part) => part.inlineData?.data)?.inlineData;
  if (!inline?.data) throw new ProviderError("Gemini không trả âm thanh.", { status: 502, lane: "gemini" });
  const bytes = Uint8Array.from(Buffer.from(inline.data, "base64"));
  if (/wav/i.test(inline.mimeType ?? "")) return { wav: bytes, sampleText };
  const rate = Number(/rate=(\d+)/.exec(inline.mimeType ?? "")?.[1]) || 24_000;
  return { wav: pcmToWav(bytes, rate), sampleText };
}
