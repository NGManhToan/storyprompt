import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildDialoguePrompt, mockDialogue, parseDialogue } from "../src/core/dialogueAi.js";
import { handleScriptApi } from "../src/server/script/api.js";
import { resetSharedLimiters } from "../src/server/geminiLimiter.js";
import { memoryUsage } from "../src/server/jobLanes.js";

const KEY = "TESTKEY-DIALOGUE-1";
const LINES = [
  { speaker: "DEREK", text: "You must to sign the paper now." },
  { speaker: "", text: "He push the folder across the table." },
];

const call = (body: unknown, options: Parameters<typeof handleScriptApi>[1]) =>
  handleScriptApi(new Request("http://localhost/api/script/dialogue", { method: "POST", body: JSON.stringify(body) }), options);

describe("Lời thoại AI: viết lại tự nhiên / dịch tiếng Anh", () => {
  let dir = "";
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "sp-dlg-"));
    resetSharedLimiters();
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("prompt nêu rõ tác vụ, số dòng và người nói", () => {
    const polish = buildDialoguePrompt("polish", LINES);
    expect(polish).toContain("SAME language");
    expect(polish).toContain("INPUT (2 lines)");
    expect(polish).toContain("DEREK");
    expect(polish).toContain("(narration / action)");
    expect(buildDialoguePrompt("translate", LINES)).toContain("American English");
  });

  it("đọc JSON: bỏ tiền tố TÊN:, gộp khoảng trắng, dòng rỗng giữ bản cũ, sai số dòng thì báo lỗi", () => {
    const out = parseDialogue('```json\n{"lines": ["Derek: Sign it now.", "  He pushes   the folder over. "]}\n```', LINES);
    expect(out).toEqual(["Sign it now.", "He pushes the folder over."]);
    expect(parseDialogue('{"lines": ["", "ok"]}', LINES)[0]).toBe(LINES[0].text);
    expect(() => parseDialogue('{"lines": ["chỉ một"]}', LINES)).toThrow(/1 dòng thay vì 2/);
    expect(() => parseDialogue("không phải json", LINES)).toThrow(/không trả JSON/);
    expect(JSON.parse(mockDialogue("translate", LINES)).lines[0]).toBe(`[EN] ${LINES[0].text}`);
  });

  it("API mock trả đúng số dòng; thiếu action/lời thoại → 400", async () => {
    const mock = { env: { STORYPROMPT_SCRIPT_MOCK: "1" } as NodeJS.ProcessEnv, usage: memoryUsage(), dataDir: dir };
    const ok = await call({ action: "translate", lines: LINES }, mock);
    expect(ok.status).toBe(200);
    const body = await ok.json();
    expect(body.lines).toEqual(LINES.map((line) => `[EN] ${line.text}`));
    expect(body.stats.model).toBe("mock");
    expect((await call({ action: "x", lines: LINES }, mock)).status).toBe(400);
    expect((await call({ action: "polish", lines: [] }, mock)).status).toBe(400);
  });

  it("gọi Gemini bằng khóa server qua bộ giới hạn chung; không có khóa → 400; Gemini trả sai → 502", async () => {
    let sentKey = "";
    let sentBody = "";
    const fetchImpl = async (_input: string, init: RequestInit) => {
      sentKey = new Headers(init.headers).get("x-goog-api-key") ?? "";
      sentBody = String(init.body);
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"lines":["Sign it now.","He pushes the folder over."]}' }] } }], usageMetadata: { promptTokenCount: 40, candidatesTokenCount: 12 } }), { status: 200, headers: { "content-type": "application/json" } });
    };
    const usage = memoryUsage();
    const live = { env: { GEMINI_API_KEY: KEY } as NodeJS.ProcessEnv, usage, dataDir: dir, fetchImpl };
    const response = await call({ action: "polish", lines: LINES }, live);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.lines).toEqual(["Sign it now.", "He pushes the folder over."]);
    expect(body.stats.outputTokens).toBe(12);
    expect(sentKey).toBe(KEY);
    expect(sentBody).toContain("SAME language");

    const nokey = await call({ action: "polish", lines: LINES }, { env: {} as NodeJS.ProcessEnv, usage: memoryUsage(), dataDir: dir, fetchImpl });
    expect(nokey.status).toBe(400);

    const browser = await call({ action: "translate", lines: LINES, keys: [{ provider: "gemini", key: "BROWSER-KEY-1" }] }, { env: {} as NodeJS.ProcessEnv, usage: memoryUsage(), dataDir: dir, fetchImpl });
    expect(browser.status).toBe(200);
    expect(sentKey).toBe("BROWSER-KEY-1");

    const badFetch = async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"lines":["one"]}' }] } }] }), { status: 200 });
    const bad = await call({ action: "polish", lines: LINES }, { env: { GEMINI_API_KEY: KEY } as NodeJS.ProcessEnv, usage: memoryUsage(), dataDir: dir, fetchImpl: badFetch });
    expect(bad.status).toBe(502);
    expect((await bad.json()).error).toMatch(/1 dòng thay vì 2/);
  });
});
