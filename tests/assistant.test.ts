import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AssistantSnapshot, EditProposal, QaProposal, RedoProposal, RunProposal } from "../src/core/assistantTypes.js";
import { diffWords, quickFix, scanPrompts } from "../src/core/qa.js";
import type { Scene, SceneResult } from "../src/core/types.js";
import { runAssistant, TOOLS } from "../src/server/assistant/agent.js";
import { handleAssistantApi, sanitizeSnapshot } from "../src/server/assistant/api.js";
import { mockModel } from "../src/server/assistant/mockModel.js";
import { geminiModelFn, type ModelFn } from "../src/server/assistant/model.js";
import { AssistantRuns, handleAssistantRuns, limitReferences } from "../src/server/assistant/runs.js";
import { FlowImageManager } from "../src/server/flow/imageJobs.js";
import { MockFlowDriver } from "../src/server/flow/mockDriver.js";
import { memoryUsage } from "../src/server/jobLanes.js";
import type { JobManager } from "../src/server/jobs.js";

const GOOD = (n: number) => `@Derek sets cup number ${n} down on a worn oak kitchen table, steam curling upward, morning daylight from a side window, medium shot, quiet focused mood, plates stacked nearby.`;

function snapshot(count = 6, patch: (row: AssistantSnapshot["results"][number], i: number) => void = () => undefined): AssistantSnapshot {
  const scenes = Array.from({ length: count }, (_, i) => ({ sceneId: String(i + 1), title: `Cảnh ${i + 1}`, source: `Derek đặt chén số ${i + 1} xuống bàn gỗ.` }));
  const results = scenes.map((scene, i) => {
    const row = { sceneId: scene.sceneId, status: "accepted", title: scene.title, environment: "kitchen", prompt: GOOD(i + 1), visibleCast: ["Derek"], sourceAnchor: "Derek đặt chén" };
    patch(row, i);
    return row;
  });
  return { fileName: "t.srt", scenes, results, knownNames: ["You", "Derek", "Chloe", "Julian", "Arthur"], refs: ["Derek"], flow: { quotaLeft: 400 } };
}

describe("rà lỗi prompt (không gọi AI)", () => {
  it("bắt mô tả ngoại hình, thiếu @, trùng prompt, và có bản sửa nhanh", () => {
    const snap = snapshot(4, (row, i) => {
      if (i === 1) row.prompt = "Derek with short brown hair and a blue jacket sets a cup on a worn oak kitchen table, morning daylight from the window, medium shot, calm quiet mood, steam rising.";
      if (i === 3) row.prompt = GOOD(3).replace("number 3", "number 3");
      if (i === 2) row.prompt = GOOD(3);
    });
    const report = scanPrompts({ scenes: snap.scenes as Scene[], results: snap.results as unknown as SceneResult[], knownNames: snap.knownNames });
    const codes = (id: string) => report.scenes.find((item) => item.sceneId === id)?.issues.map((issue) => issue.code) ?? [];
    expect(codes("2")).toEqual(expect.arrayContaining(["appearanceWords"]));
    expect(codes("4").length).toBeGreaterThan(0); // trùng cảnh 3
    expect(codes("3")).not.toContain("samePrompt"); // chỉ báo ở cảnh sau
    expect(report.issueCount).toBeGreaterThan(0);
    expect(quickFix("Derek sets a cup down on the table under dramatic lighting.", ["Derek"])).toContain("@Derek");
  });
  it("diff theo từ", () => {
    const parts = diffWords("a b c", "a x c");
    expect(parts.filter((part) => part.kind === "add").map((part) => part.text.trim())).toEqual(["x"]);
    expect(parts.filter((part) => part.kind === "del").map((part) => part.text.trim())).toEqual(["b"]);
  });
});

describe("vòng gọi hàm của trợ lý", () => {
  it("sửa hàng loạt theo dải cảnh: chỉ tạo đề xuất, không đổi dữ liệu", async () => {
    const snap = snapshot(6);
    const before = JSON.stringify(snap);
    const reply = await runAssistant({ model: mockModel, history: [{ role: "user", text: "Cảnh 2 đến 4 cho góc rộng" }], snapshot: snap });
    const edit = reply.proposals.find((item) => item.kind === "edits") as EditProposal;
    expect(edit.edits.map((item) => item.sceneId)).toEqual(["2", "3", "4"]);
    expect(edit.edits[0].after).not.toBe(edit.edits[0].before);
    expect(JSON.stringify(snap)).toBe(before);
    expect(reply.stats.calls).toBeLessThanOrEqual(2);
  });
  it("rà lỗi, chạy hết, làm lại ảnh", async () => {
    const snap = snapshot(5, (row, i) => {
      if (i === 4) row.prompt = "";
    });
    const qa = await runAssistant({ model: mockModel, history: [{ role: "user", text: "rà lỗi giúp mình" }], snapshot: snap });
    expect(qa.proposals[0].kind).toBe("qa");
    expect((qa.proposals[0] as QaProposal).report.checked).toBe(5);
    const run = await runAssistant({ model: mockModel, history: [{ role: "user", text: "Tạo ảnh từ đầu đến cuối với You và Derek" }], snapshot: snap });
    const proposal = run.proposals[0] as RunProposal;
    expect(proposal.kind).toBe("fullRun");
    expect(proposal.characters).toEqual(["You", "Derek"]);
    expect(proposal.needPrompts).toBe(1);
    expect(proposal.missingRefs).toEqual(["You"]);
    const redo = await runAssistant({ model: mockModel, history: [{ role: "user", text: "Làm lại ảnh cảnh 3 rộng hơn" }], snapshot: snap });
    const card = redo.proposals.find((item) => item.kind === "redo") as RedoProposal;
    expect(card.sceneId).toBe("3");
    expect(card.after).not.toBe(card.before);
  });
  it("giới hạn số lượt gọi model và báo khi model vòng lặp", async () => {
    let calls = 0;
    const loop: ModelFn = async () => {
      calls += 1;
      return { parts: [{ functionCall: { name: "find_scenes", args: { from: "1", to: "1" } } }], model: "x", inputTokens: 10, outputTokens: 5 };
    };
    const reply = await runAssistant({ model: loop, history: [{ role: "user", text: "?" }], snapshot: snapshot(2) });
    expect(calls).toBeLessThanOrEqual(4);
    expect(reply.reply.length).toBeGreaterThan(0);
    expect(reply.stats.inputTokens).toBe(calls * 10);
  });
  it("gọi Gemini REST đúng định dạng function calling, không lộ khóa trong lỗi", async () => {
    const seen: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] = [];
    const answers = [
      { candidates: [{ content: { role: "model", parts: [{ functionCall: { name: "qa_scan", args: {} }, thoughtSignature: "sig" }] } }], usageMetadata: { promptTokenCount: 900, candidatesTokenCount: 20 } },
      { candidates: [{ content: { role: "model", parts: [{ text: "Không có lỗi." }] } }], usageMetadata: { promptTokenCount: 1200, candidatesTokenCount: 10 } },
    ];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      seen.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) });
      return new Response(JSON.stringify(answers[seen.length - 1]), { status: 200 });
    }) as unknown as typeof fetch;
    const model = geminiModelFn({ apiKey: "TESTKEY123", models: ["gemini-3.1-flash-lite"], fetchImpl });
    const reply = await runAssistant({ model, history: [{ role: "user", text: "rà lỗi" }], snapshot: snapshot(3) });
    expect(seen[0].url).toContain("gemini-3.1-flash-lite:generateContent");
    expect(seen[0].url).not.toContain("TESTKEY123");
    expect(seen[0].headers["x-goog-api-key"]).toBe("TESTKEY123");
    expect((seen[0].body.tools as { functionDeclarations: unknown[] }[])[0].functionDeclarations).toHaveLength(TOOLS.length);
    const second = seen[1].body.contents as { role: string; parts: Record<string, unknown>[] }[];
    expect(second.some((turn) => turn.role === "model" && turn.parts.some((part) => part.thoughtSignature === "sig"))).toBe(true);
    expect(second.at(-1)!.parts[0].functionResponse).toBeTruthy();
    expect(reply.proposals[0].kind).toBe("qa");
    expect(reply.stats).toMatchObject({ calls: 2, inputTokens: 2100, outputTokens: 30 });

    const failing = geminiModelFn({ apiKey: "TESTKEY123", models: ["m"], fetchImpl: (async () => new Response("bad key TESTKEY123", { status: 403 })) as unknown as typeof fetch });
    await expect(runAssistant({ model: failing, history: [{ role: "user", text: "rà lỗi" }], snapshot: snapshot(1) })).rejects.toThrow(/^(?!.*TESTKEY123)/s);
  });
});

describe("API trợ lý", () => {
  it("làm sạch snapshot và trả lời qua model giả", async () => {
    expect(sanitizeSnapshot(null)).toBeNull();
    const env = { STORYPROMPT_ASSISTANT_MOCK: "1" } as NodeJS.ProcessEnv;
    const status = await handleAssistantApi(new Request("http://localhost/api/assistant/status"), { env, usage: memoryUsage() });
    expect(await status.json()).toMatchObject({ ready: true, mock: true });
    const res = await handleAssistantApi(
      new Request("http://localhost/api/assistant/chat", { method: "POST", body: JSON.stringify({ history: [{ role: "user", text: "rà lỗi" }], snapshot: snapshot(3) }) }),
      { env, usage: memoryUsage() },
    );
    expect(res.status).toBe(200);
    expect(((await res.json()) as { proposals: { kind: string }[] }).proposals[0].kind).toBe("qa");
    const none = await handleAssistantApi(
      new Request("http://localhost/api/assistant/chat", { method: "POST", body: JSON.stringify({ history: [{ role: "user", text: "x" }], snapshot: snapshot(1) }) }),
      { env: {} as NodeJS.ProcessEnv, usage: memoryUsage() },
    );
    expect(none.status).toBe(400);
  });
});

describe("chạy hết / làm lại ảnh (Flow giả)", () => {
  let dir = "";
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "sp-asst-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("chỉ gắn ảnh mẫu của nhân vật đã chọn", () => {
    expect(limitReferences([{ sceneId: "1", prompt: "p", references: ["You", "Derek"] }], ["derek"])[0].references).toEqual(["Derek"]);
    expect(limitReferences([{ sceneId: "1", prompt: "p", references: ["You"] }], [])[0].references).toEqual(["You"]);
  });

  it("làm lại ảnh tạo job MỚI một cảnh, không chạy tiếp job đang tạm dừng", async () => {
    const driver = new MockFlowDriver();
    const flow = new FlowImageManager({ dir, driver, sleep: async () => undefined });
    const paused = flow.create({ label: "cũ", scenes: [{ sceneId: "1", prompt: "a", references: [] }, { sceneId: "2", prompt: "b", references: [] }] });
    expect(paused.ok).toBe(true);
    if (!paused.ok) return;
    flow.cancel(paused.id);
    const runs = new AssistantRuns({} as JobManager, flow);
    const res = await handleAssistantRuns(new Request("http://localhost/api/flow/assistant/redo", { method: "POST", body: JSON.stringify({ sceneId: "2", prompt: "@Derek new", references: ["Derek"] }) }), runs);
    const body = (await res.json()) as { flowJobId: string };
    expect(res.status).toBe(202);
    expect(body.flowJobId).not.toBe(paused.id);
    const job = flow.get(body.flowJobId)!;
    expect(job.scenes.map((scene) => scene.sceneId)).toEqual(["2"]);
    expect(flow.get(paused.id)!.status).not.toMatch(/running|queued/);
  });

  it("chạy hết khi prompt đã đủ: tạo job ảnh với nhân vật đã chọn", async () => {
    const flow = new FlowImageManager({ dir, driver: new MockFlowDriver(), sleep: async () => undefined });
    const runs = new AssistantRuns({} as JobManager, flow);
    const res = await handleAssistantRuns(
      new Request("http://localhost/api/flow/assistant/run", { method: "POST", body: JSON.stringify({ scenes: [{ sceneId: "1", prompt: "@You and @Derek", references: ["You", "Derek"] }], characters: ["Derek"], label: "x" }) }),
      runs,
    );
    const body = (await res.json()) as { run: { id: string; flowJobId: string; status: string } };
    expect(body.run.status).toBe("images");
    expect(flow.get(body.run.flowJobId)!.scenes[0].references).toEqual(["Derek"]);
    const got = await handleAssistantRuns(new Request(`http://localhost/api/flow/assistant/runs/${body.run.id}`), runs);
    expect(((await got.json()) as { run: { flowJobId: string } }).run.flowJobId).toBe(body.run.flowJobId);
  });
});
