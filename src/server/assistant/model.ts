import { ProviderError } from "../../core/errors.js";

/** Một lượt hỏi Gemini có function calling (REST generateContent, khóa đi qua header, không nằm trong URL). */

export type Part = {
  text?: string;
  functionCall?: { name: string; args?: Record<string, unknown>; id?: string };
  functionResponse?: { name: string; response: Record<string, unknown>; id?: string };
  thoughtSignature?: string;
  thought?: boolean;
};
export type Content = { role: "user" | "model"; parts: Part[] };
export type FunctionDecl = { name: string; description: string; parameters: Record<string, unknown> };

export type ModelTurn = { parts: Part[]; model: string; inputTokens: number; outputTokens: number };
export type ModelFn = (args: { system: string; contents: Content[]; tools: FunctionDecl[]; signal?: AbortSignal }) => Promise<ModelTurn>;

type Fetch = (input: string, init: RequestInit) => Promise<Response>;

const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";

/** Che khóa trong mọi thông báo lỗi (kể cả khi server trả lại nguyên khóa). */
function redact(text: string, key: string): string {
  let out = text.replace(/key=[^&\s"]+/gi, "key=***").replace(/AIza[0-9A-Za-z_-]{10,}/g, "***");
  if (key) out = out.split(key).join("***");
  return out;
}

export function geminiModelFn(options: { apiKey: string; models: string[]; fetchImpl?: Fetch; timeoutMs?: number }): ModelFn {
  const fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
  return async ({ system, contents, tools, signal }) => {
    let last: ProviderError | null = null;
    for (const model of options.models) {
      const controller = new AbortController();
      const onAbort = () => controller.abort();
      signal?.addEventListener("abort", onAbort, { once: true });
      const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 90_000);
      try {
        const response = await fetchImpl(`${ENDPOINT}/${encodeURIComponent(model)}:generateContent`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-goog-api-key": options.apiKey },
          signal: controller.signal,
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: system }] },
            contents,
            tools: [{ functionDeclarations: tools }],
            toolConfig: { functionCallingConfig: { mode: "AUTO" } },
          }),
        });
        const raw = await response.text();
        if (!response.ok) {
          // Không đưa nguyên văn phản hồi ra ngoài nếu có dính khóa.
          const message = redact(raw, options.apiKey).slice(0, 300);
          last = new ProviderError(`Gemini ${model} HTTP ${response.status}: ${message}`, { status: response.status, lane: "gemini" });
          if (response.status === 401 || response.status === 403 || response.status === 400) throw last;
          continue; // 429/404/5xx: thử model kế tiếp
        }
        const data = JSON.parse(raw) as {
          candidates?: { content?: { parts?: Part[] }; finishReason?: string }[];
          usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
        };
        const parts = data.candidates?.[0]?.content?.parts ?? [];
        return {
          parts,
          model,
          inputTokens: data.usageMetadata?.promptTokenCount ?? 0,
          outputTokens: (data.usageMetadata?.candidatesTokenCount ?? 0) + (data.usageMetadata?.thoughtsTokenCount ?? 0),
        };
      } catch (error) {
        if (error instanceof ProviderError && (error.status === 401 || error.status === 403 || error.status === 400)) throw error;
        if (signal?.aborted) throw new ProviderError("Đã huỷ.", { status: 499, lane: "gemini" });
        last = error instanceof ProviderError ? error : new ProviderError(error instanceof Error ? redact(error.message, options.apiKey) : "Gemini lỗi.", { status: 502, lane: "gemini" });
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
      }
    }
    throw last ?? new ProviderError("Không có model Gemini nào phản hồi.", { status: 503, lane: "gemini" });
  };
}
