import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_SYSTEM_INSTRUCTION, DEFAULT_USER_PROMPT_TEMPLATE, PRESETS } from "../src/core/script/defaults.js";
import { buildExpandPrompt, buildScriptPrompt } from "../src/core/script/prompts.js";
import { autoSplitContentFocus } from "../src/core/script/textSplitter.js";
import { analyzeArchetypes, applyAutoPhoneticFixes, auditPhoneticTTS, countWords, estimateSpokenDuration, parseLevels } from "../src/core/script/textAnalysis.js";
import { applyRulesToText, countDelayTagsInText, countMatchesInText, stripAllDelayTags } from "../src/core/script/findReplace.js";
import { DEFAULT_REPLACE_RULES } from "../src/core/script/replaceRules.js";
import { scriptSentences, scriptToSrt } from "../src/core/script/bridge.js";
import { autoShotCount, buildShotPrompt, extraImages, parseShots, type ShotTask } from "../src/core/script/shots.js";
import { flowScenes } from "../src/core/export.js";
import { parseSrt } from "../src/core/srt.js";
import type { Scene, SceneResult } from "../src/core/types.js";
import { emptyResult } from "../src/core/types.js";
import { handleScriptApi } from "../src/server/script/api.js";
import { pcmToWav, redact, streamText } from "../src/server/script/gemini.js";
import { createModelBreaker } from "../src/core/providers/gemini.js";
import { mockScriptText } from "../src/server/script/mock.js";
import { memoryUsage } from "../src/server/jobLanes.js";
import { resetSharedLimiters } from "../src/server/geminiLimiter.js";
import { runAssistant } from "../src/server/assistant/agent.js";
import { mockModel } from "../src/server/assistant/mockModel.js";
import type { AssistantSnapshot, ScriptProposal, ShotsProposal } from "../src/core/assistantTypes.js";

const KEY = "TESTKEY-SCRIPT-123";
const kb = (file: string) => readFileSync(join("/workspace/kb", file), "utf8");
const hasKb = (() => {
  try {
    readFileSync("/workspace/kb/server.ts");
    return true;
  } catch {
    return false;
  }
})();

function scene(id: string, source: string): Scene {
  return { sceneId: id, title: `Cảnh ${id}`, heading: "", source, start: "00:00:00,000", end: "00:00:08,000", cueIndexes: [] } as unknown as Scene;
}

function sseBody(chunks: string[], usage = { promptTokenCount: 100, candidatesTokenCount: 50 }): Response {
  const lines = chunks.map((text) => `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] })}\n\n`);
  lines.push(`data: ${JSON.stringify({ candidates: [], usageMetadata: usage })}\n\n`);
  return new Response(lines.join(""), { status: 200, headers: { "content-type": "text/event-stream" } });
}

async function readSse(response: Response): Promise<Array<Record<string, unknown>>> {
  const text = await response.text();
  return text
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => JSON.parse(line.slice(5).trim()) as Record<string, unknown>);
}

describe("prompt kịch bản sao nguyên văn", () => {
  it("giữ đúng các khối quy tắc của app gốc", () => {
    expect(DEFAULT_SYSTEM_INSTRUCTION).toContain("THE 2-SENTENCE COLD OPEN");
    expect(DEFAULT_SYSTEM_INSTRUCTION).toContain("{{Content_Focus}}");
    expect(DEFAULT_USER_PROMPT_TEMPLATE).toContain("{{Topic}}");
    expect(PRESETS.map((preset) => preset.id).length).toBe(4);
    if (hasKb) {
      const source = kb("src/constants/defaults.ts");
      // Lấy một đoạn dài làm mốc: phải có nguyên văn trong file gốc.
      expect(source).toContain(DEFAULT_SYSTEM_INSTRUCTION.slice(0, 2000));
      expect(source).toContain(DEFAULT_USER_PROMPT_TEMPLATE.slice(0, 1200));
      expect(JSON.parse(kb("data/replace_rules.json")).length).toBe(DEFAULT_REPLACE_RULES.length);
    }
  });

  it("dựng prompt phần 1, phần 2 (nối tiếp) và mở rộng", () => {
    const input = { topic: "Loan", contentFocus: "A B C", contentFocusPart1: "first half", contentFocusPart2: "second half", previousScript: "", part: 1 as const, isReattempt: false };
    const p1 = buildScriptPrompt(input, DEFAULT_USER_PROMPT_TEMPLATE, "first half", "second half");
    expect(p1).toContain("first half");
    expect(p1).not.toContain("{{Topic}}");
    const p2 = buildScriptPrompt({ ...input, part: 2, previousScript: "PART ONE TEXT" }, DEFAULT_USER_PROMPT_TEMPLATE, "first half", "second half");
    expect(p2).toContain("second half");
    expect(p2).toContain("PART ONE TEXT");
    const expand = buildExpandPrompt({ script: "SHORT SCRIPT", topic: "Loan", instruction: "thêm phép tính" });
    expect(expand).toContain("SHORT SCRIPT");
    expect(expand).toContain("thêm phép tính");
    if (hasKb) expect(kb("server.ts")).toContain("Movement 3");
  });
});

describe("công cụ soạn thảo", () => {
  it("chia Content_Focus thành 2 phần", () => {
    const split = autoSplitContentFocus("Part 1: the dinner and the truck.\n\nPart 2: the audit years later.");
    expect(split.part1).toMatch(/dinner/);
    expect(split.part2).toMatch(/audit/);
  });

  it("đếm từ, thời lượng, movement, archetype", () => {
    const text = mockScriptText(1) + "\n\n" + mockScriptText(2);
    const words = countWords(text);
    expect(words).toBeGreaterThan(300);
    expect(estimateSpokenDuration(3840).formatted).toMatch(/30/);
    expect(parseLevels(text).length).toBeGreaterThanOrEqual(4);
    expect(typeof analyzeArchetypes(text).protagonist).toBe("boolean");
    expect(countDelayTagsInText(text)).toBe(4);
  });

  it("phát âm: tìm và sửa từ viết tắt", () => {
    const text = "The SUV APR was 9.2 percent.";
    const issues = auditPhoneticTTS(text);
    expect(issues.map((issue) => issue.original)).toEqual(expect.arrayContaining(["SUV"]));
    const fixed = applyAutoPhoneticFixes(text);
    expect(fixed).not.toMatch(/\bSUV\b/);
  });

  it("tìm & thay không bao giờ đụng vào thẻ delay", () => {
    const text = "delay the delay.[delay=0.8s] Delay again";
    expect(countMatchesInText(text, "delay", false, true)).toBe(3);
    const out = applyRulesToText(text, [{ id: "1", find: "delay", replace: "pause", enabled: true, wholeWord: true }]);
    expect(out.count).toBe(3);
    expect(out.text).toContain("[delay=0.8s]");
    expect(out.text).not.toMatch(/\bdelay\b(?!=)/i);
    expect(stripAllDelayTags(text).cleanText).not.toContain("[delay");
    const rules = applyRulesToText("Your 401(k) and IRA", DEFAULT_REPLACE_RULES);
    expect(rules.count).toBeGreaterThan(0);
  });
});

describe("chuyển kịch bản thành cảnh", () => {
  it("bỏ tiêu đề, thẻ delay, outro; SRT đọc lại được", () => {
    const script = mockScriptText(1) + "\n\n" + mockScriptText(2);
    const sentences = scriptSentences(script);
    expect(sentences.some((line) => /movement one/i.test(line))).toBe(false);
    expect(sentences.some((line) => /delay/.test(line))).toBe(false);
    expect(sentences.some((line) => /math behind autonomy/i.test(line))).toBe(false);
    const out = scriptToSrt(script);
    expect(out.cues).toBe(sentences.length);
    const cues = parseSrt(out.srt);
    expect(cues.cues.length).toBe(out.cues);
    expect(out.seconds).toBeGreaterThan(30);
  });
});

describe("phân cảnh 2–4 shot", () => {
  const tasks: ShotTask[] = [{ scene: scene("004", "You put the folder on the table and Derek reads the loan papers slowly."), prompt: "@You hand slides a folder across a table toward @Derek.", visibleCast: ["You", "Derek"], environment: "kitchen" }];
  const names = ["You", "Derek", "Chloe"];

  it("chọn số shot theo độ dài và dựng prompt có quy tắc @You", () => {
    expect(autoShotCount("a ".repeat(10))).toBe(2);
    expect(autoShotCount("a ".repeat(30))).toBe(3);
    expect(autoShotCount("a ".repeat(60))).toBe(4);
    const prompt = buildShotPrompt(tasks, 3, names, "You");
    expect(prompt).toContain("004");
    expect(prompt).toMatch(/3/);
  });

  it("đọc JSON, sửa nhanh, báo lỗi shot trùng", () => {
    const good = "Medium shot of @Derek reading a thick stack of loan papers at a worn kitchen table, overhead pendant light, a calculator and pen beside him, quiet focused mood, plain cream walls.";
    const json = JSON.stringify({ scenes: [{ scene_id: "4", shots: [{ camera_angle: "medium", visible_cast: ["Derek"], prompt: good }, { camera_angle: "medium", visible_cast: ["Derek"], prompt: good }] }] });
    const [row] = parseShots(json, tasks, names);
    expect(row.shots).toHaveLength(2);
    expect(row.shots[1].issues.some((issue) => issue.code === "samePrompt")).toBe(true);
    expect(extraImages([row])).toBe(1);
    const [bad] = parseShots('{"scenes":[]}', tasks, names);
    expect(bad.error).toBeTruthy();
  });

  it("Flow nhận từng shot thành một ảnh riêng", () => {
    const scenes = [scene("001", "x"), scene("002", "y")];
    const results: SceneResult[] = scenes.map((item) => ({ ...emptyResult(item), status: "accepted", prompt: "@Derek sits at a table.", visibleCast: ["Derek"] }));
    results[1].shots = [
      { prompt: "Wide shot of @Derek at the table.", visibleCast: ["Derek"] },
      { prompt: "Close detail of a loan contract on the table.", visibleCast: [] },
      { prompt: "Medium shot of @Chloe by the door.", visibleCast: ["Chloe"] },
    ];
    const flow = flowScenes(scenes, results, { prefix: "", footer: "", roster: names });
    expect(flow.map((item) => item.id)).toEqual(["001", "002-s1", "002-s2", "002-s3"]);
    expect(flow[3].references).toEqual(["Chloe"]);
    expect(flow[2].references).toEqual([]);
  });
});

describe("Gemini stream + API kịch bản", () => {
  let dir = "";
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "sp-script-"));
    resetSharedLimiters();
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("stream chữ, chuyển model khi model đầu lỗi 503, không lộ khóa", async () => {
    const calls: string[] = [];
    const fetchImpl = async (input: string | URL | Request) => {
      const url = String(input);
      calls.push(url);
      if (url.includes("model-a")) return new Response(`bad ${KEY}`, { status: 503 });
      return sseBody(["Hello ", "world."]);
    };
    const events = [];
    for await (const event of streamText({ apiKey: KEY, models: ["model-a", "model-b"], prompt: "x", fetchImpl, breaker: createModelBreaker() })) events.push(event);
    expect(events.filter((event) => event.text).map((event) => event.text).join("")).toBe("Hello world.");
    expect(events.find((event) => event.model)?.model).toBe("model-b");
    expect(calls.every((url) => !url.includes(KEY))).toBe(true);
    expect(redact(`x ${KEY} y`, KEY)).not.toContain(KEY);
  });

  it("Gemini quá tải (503) thì thử lại vòng sau, 429 thì bỏ model đó", async () => {
    let calls = 0;
    const flaky = async () => (++calls === 1 ? new Response("busy", { status: 503 }) : sseBody(["ok."]));
    const events = [];
    for await (const event of streamText({ apiKey: KEY, models: ["only-model"], prompt: "x", fetchImpl: flaky, breaker: createModelBreaker() })) events.push(event);
    expect(calls).toBe(2);
    expect(events.some((event) => event.text === "ok.")).toBe(true);

    let limited = 0;
    const always429 = async () => {
      limited++;
      return new Response("quota", { status: 429 });
    };
    const run = async () => {
      for await (const _ of streamText({ apiKey: KEY, models: ["m1"], prompt: "x", fetchImpl: always429, breaker: createModelBreaker() })) void _;
    };
    await expect(run()).rejects.toThrow(/429/);
    expect(limited).toBe(1);
  });

  it("status, cài đặt và quy tắc lưu ở server", async () => {
    const options = { env: { GEMINI_API_KEY: KEY } as NodeJS.ProcessEnv, usage: memoryUsage(), dataDir: dir };
    const status = await (await handleScriptApi(new Request("http://localhost/api/script/status"), options)).json();
    expect(status.serverKey).toBe(true);
    expect(status.tts.free).toBe(true);
    expect(status.tts.limits.rpd).toBe(10);
    expect(JSON.stringify(status)).not.toContain(KEY);

    const bad = await handleScriptApi(new Request("http://localhost/api/script/settings", { method: "POST", body: JSON.stringify({ customPrompt: "no vars" }) }), options);
    expect(bad.status).toBe(400);
    const saved = await (await handleScriptApi(new Request("http://localhost/api/script/settings", { method: "POST", body: JSON.stringify({ systemInstruction: "SYS EDITED", customPrompt: "T {{Topic}} F {{Content_Focus}}" }) }), options)).json();
    expect(saved.isDefault).toBe(false);
    const again = await (await handleScriptApi(new Request("http://localhost/api/script/settings"), options)).json();
    expect(again.systemInstruction).toBe("SYS EDITED");
    const reset = await (await handleScriptApi(new Request("http://localhost/api/script/settings", { method: "POST", body: JSON.stringify({ reset: true }) }), options)).json();
    expect(reset.isDefault).toBe(true);

    const rules = await (await handleScriptApi(new Request("http://localhost/api/script/rules"), options)).json();
    expect(rules.rules.length).toBe(DEFAULT_REPLACE_RULES.length);
    await handleScriptApi(new Request("http://localhost/api/script/rules", { method: "POST", body: JSON.stringify({ rules: [{ id: "x", find: "SUV", replace: "S U V", enabled: false }] }) }), options);
    const after = await (await handleScriptApi(new Request("http://localhost/api/script/rules"), options)).json();
    expect(after.rules).toEqual([expect.objectContaining({ find: "SUV", enabled: false })]);
  });

  it("generate stream SSE với prompt đã lưu, trả thống kê", async () => {
    let sentBody = "";
    let sentKey = "";
    const fetchImpl = async (_input: string | URL | Request, init?: RequestInit) => {
      sentBody = String(init?.body);
      sentKey = new Headers(init?.headers).get("x-goog-api-key") ?? "";
      return sseBody(["one two ", "three four."]);
    };
    const options = { env: { GEMINI_API_KEY: KEY } as NodeJS.ProcessEnv, usage: memoryUsage(), dataDir: dir, fetchImpl };
    const response = await handleScriptApi(new Request("http://localhost/api/script/generate", { method: "POST", body: JSON.stringify({ topic: "Loan", contentFocus: "dinner then audit", part: 1 }) }), options);
    expect(response.headers.get("content-type")).toMatch(/event-stream/);
    const events = await readSse(response);
    expect(events.filter((event) => event.text).map((event) => event.text).join("")).toBe("one two three four.");
    const done = events.find((event) => event.done) as { stats: { words: number; outputTokens: number } };
    expect(done.stats.words).toBe(4);
    expect(done.stats.outputTokens).toBe(50);
    expect(sentKey).toBe(KEY);
    expect(sentBody).toContain("THE 2-SENTENCE COLD OPEN");
    expect(sentBody).toContain("Loan");

    const missing = await handleScriptApi(new Request("http://localhost/api/script/generate", { method: "POST", body: JSON.stringify({ topic: "" }) }), options);
    expect(missing.status).toBe(400);
  });

  it("phân cảnh qua API (mock) và giọng đọc giới hạn 10 lượt/ngày", async () => {
    const mock = { env: { STORYPROMPT_SCRIPT_MOCK: "1" } as NodeJS.ProcessEnv, usage: memoryUsage(), dataDir: dir };
    const shots = await handleScriptApi(new Request("http://localhost/api/script/shots", { method: "POST", body: JSON.stringify({ tasks: [{ scene: { sceneId: "001", title: "a", source: "You read the loan papers while Derek waits at the table quietly." }, prompt: "@Derek waits.", visibleCast: ["Derek"] }], count: 3, knownNames: ["You", "Derek"] }) }), mock);
    const body = await shots.json();
    expect(body.results[0].shots).toHaveLength(3);

    const wavHeader = pcmToWav(new Uint8Array(480));
    expect(String.fromCharCode(...wavHeader.slice(0, 4))).toBe("RIFF");
    expect(wavHeader.length).toBe(44 + 480);

    const pcm = Buffer.from(new Uint8Array(48)).toString("base64");
    const fetchImpl = async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/L16;rate=24000", data: pcm } }] } }] }), { status: 200 });
    const real = { env: { GEMINI_API_KEY: KEY } as NodeJS.ProcessEnv, usage: memoryUsage(), dataDir: dir, fetchImpl };
    const ok = await handleScriptApi(new Request("http://localhost/api/script/tts", { method: "POST", body: JSON.stringify({ text: "Hello there.", voice: "Charon" }) }), real);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toMatch(/audio\/wav/);
  });
});

describe("trợ lý AI: phân cảnh và mở xưởng kịch bản", () => {
  function snap(count = 6): AssistantSnapshot {
    return {
      fileName: "a.srt",
      knownNames: ["You", "Derek"],
      refs: ["Derek"],
      scenes: Array.from({ length: count }, (_, index) => ({ sceneId: String(index + 1).padStart(3, "0"), title: `S${index + 1}`, source: "You sign the loan papers while Derek watches from across the kitchen table." })),
      results: Array.from({ length: count }, (_, index) => ({ sceneId: String(index + 1).padStart(3, "0"), status: "accepted", prompt: `@Derek sits at table ${index}.`, visibleCast: ["Derek"], environment: "kitchen" })),
      flow: { quotaLeft: 400 },
    } as unknown as AssistantSnapshot;
  }

  it("“phân cảnh 2 đến 4 thành 3 shot” → thẻ phân cảnh có số ảnh", async () => {
    const reply = await runAssistant({ model: mockModel, history: [{ role: "user", text: "Phân cảnh 2 đến 4 thành 3 shot" }], snapshot: snap() });
    const card = reply.proposals.find((item) => item.kind === "shots") as ShotsProposal;
    expect(card.sceneIds).toEqual(["002", "003", "004"]);
    expect(card.count).toBe(3);
    expect(card.estimatedImages).toBe(9);
    expect(card.currentImages).toBe(3);
  });

  it("“viết kịch bản …” → thẻ mở xưởng, không cần SRT", async () => {
    const reply = await runAssistant({ model: mockModel, history: [{ role: "user", text: "Viết kịch bản mới về hàng xóm khoe thuyền" }], snapshot: snap(0) });
    const card = reply.proposals.find((item) => item.kind === "script") as ScriptProposal;
    expect(card.action).toBe("write");
  });
});
