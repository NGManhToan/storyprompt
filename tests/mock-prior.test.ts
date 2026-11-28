import { describe, expect, it } from "vitest";
import { createMockProvider } from "../src/core/providers/mock.js";
import { isMockResult, runPipeline } from "../src/core/pipeline.js";
import { createScheduler } from "../src/core/scheduler.js";
import type { GenerateRequest, Scene, SceneResult } from "../src/core/types.js";
import { JobManager } from "../src/server/jobs.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const settings = { batchSize: 4, concurrency: 1, maxAttempts: 3, maxOutputTokens: 8192, bible: false, prefix: "", footer: "" };
const scheduler = () => createScheduler({ rpm: 1_000, tpm: 5_000_000, rpd: 10_000, sleep: async () => undefined, now: () => Date.now() });
const scene = (id: string, source: string): Scene => ({ sceneId: id, title: `T${id}`, heading: "", source, start: "", end: "", cueIndexes: [1] });

const LIVE_TEXT: Record<string, string> = {
  "001": "Wide shot of the quiet kitchen early on a gray winter Monday, a round wall clock above the old oak table showing eight oh three while soft daylight falls across the empty chairs and the counter.",
  "002": "Medium shot of @You sitting at the scratched old oak kitchen table, typing a configuration file line by line on a laptop beside a ceramic mug in soft morning daylight from the window.",
  "003": "Medium shot of @Derek inside his car at the parking garage boom barrier, holding his badge to the sensor while the barrier arm stays down under plain overhead light in the concrete garage.",
};

/** Lane "thật" giả lập: trả JSON hợp lệ nhưng gắn nhãn gemini, ghi lại cảnh được yêu cầu. */
function liveLane() {
  const base = createMockProvider();
  const asked: string[] = [];
  return {
    asked,
    provider: {
      ...base,
      lane: "gemini" as const,
      model: "gemini-test",
      async generate(request: GenerateRequest, signal?: AbortSignal) {
        asked.push(...request.tasks.map((task) => task.sceneId));
        const response = await base.generate(request, signal);
        const body = JSON.parse(response.text) as { scenes: Array<{ scene_id: string; prompt: string }> };
        for (const row of body.scenes) row.prompt = LIVE_TEXT[row.scene_id] ?? row.prompt;
        return { ...response, text: JSON.stringify(body), lane: "gemini" as const, model: "gemini-test" };
      },
    },
  };
}

const MOCK_TEXT = "The quiet room showing lowering the iron teapot onto the scarred wooden table as rain threads the dark kitchen glass, point of view at eye level with shallow focus and a practical lamp.";
function priorRow(sceneId: string, lane: SceneResult["lane"], status: SceneResult["status"], prompt: string): SceneResult {
  return { sceneId, status, prompt, lane, model: lane === "mock" ? "mock-storyprompt" : "gemini-test", attempts: 1, rejections: [], visibleCast: [] } as unknown as SceneResult;
}

describe("prompt mô phỏng không lọt vào lượt chạy thật", () => {
  const scenes = [
    scene("001", "the 8:03 morning revocation It is 8:03 in the morning on a gray Monday at the end of winter,"),
    scene("002", "You are sitting at the scratched surface of an old oak kitchen table, typing a configuration file."),
    scene("003", "Derek holds his badge to the parking gate sensor."),
  ];

  it("isMockResult: chỉ prompt mock chưa sửa", () => {
    expect(isMockResult(priorRow("001", "mock", "accepted", MOCK_TEXT))).toBe(true);
    expect(isMockResult(priorRow("001", "mock", "edited", "my own words"))).toBe(false);
    expect(isMockResult(priorRow("001", "gemini" as SceneResult["lane"], "accepted", "x"))).toBe(false);
    expect(isMockResult(undefined)).toBe(false);
  });

  it("lượt chạy thật viết lại cảnh mock, giữ cảnh người dùng đã sửa và cảnh thật đã xong", async () => {
    const lane = liveLane();
    const prior = [
      priorRow("001", "mock", "accepted", MOCK_TEXT),
      priorRow("002", "mock", "edited", "Medium shot of @You typing at the old oak kitchen table in soft morning daylight, my own edited words kept exactly as they are here today."),
      priorRow("003", "gemini" as SceneResult["lane"], "accepted", "Medium shot of @Derek holding his badge to the parking gate sensor inside a concrete garage under plain overhead light, the boom barrier staying down in front of his car."),
    ];
    const output = await runPipeline({ scenes, knownNames: ["You", "Derek"], settings, lanes: [lane.provider], scheduler: scheduler(), prior });
    expect(lane.asked).toEqual(["001"]);
    const first = output.results.find((row) => row.sceneId === "001")!;
    expect(first.lane).toBe("gemini");
    expect(first.prompt).not.toBe(MOCK_TEXT);
    expect(output.results.find((row) => row.sceneId === "002")?.prompt).toContain("my own edited words");
    expect(output.results.find((row) => row.sceneId === "003")?.lane).toBe("gemini");
  });

  it("lượt mô phỏng vẫn giữ prompt mô phỏng cũ (không gọi lại)", async () => {
    const mock = createMockProvider();
    const prior = scenes.map((item) => priorRow(item.sceneId, "mock", "accepted", MOCK_TEXT));
    const output = await runPipeline({ scenes, knownNames: [], settings, lanes: [mock], scheduler: scheduler(), prior });
    expect(mock.calls.filter((call) => call.kind === "scenes")).toHaveLength(0);
    expect(output.results.every((row) => row.prompt === MOCK_TEXT)).toBe(true);
  });

  it("job server chế độ thật bỏ prompt mock khỏi phần 'đã xong' gửi lên", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sp-mockprior-"));
    const lane = liveLane();
    try {
      const jobs = new JobManager({
        dir,
        env: {},
        buildLanes: () => ({ slots: [{ provider: lane.provider, scheduler: scheduler() }], labels: ["gemini:test"], keySource: "server" }),
      } as unknown as ConstructorParameters<typeof JobManager>[0]);
      const created = jobs.create({
        fileName: "voice.srt",
        mode: "live",
        scenes,
        knownNames: ["You", "Derek"],
        settings: { batchSize: 4, concurrency: 1 },
        prior: [priorRow("001", "mock", "accepted", MOCK_TEXT), priorRow("002", "mock", "accepted", MOCK_TEXT)],
      } as unknown as Parameters<JobManager["create"]>[0]);
      expect(created.ok).toBe(true);
      const id = (created as { id: string }).id;
      const deadline = Date.now() + 10_000;
      let job = jobs.get(id);
      while (job && job.status !== "done" && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 20));
        job = jobs.get(id);
      }
      expect(job?.status).toBe("done");
      expect(job!.results.every((row) => row.lane === "gemini" && row.prompt !== MOCK_TEXT)).toBe(true);
      expect([...lane.asked].sort()).toEqual(["001", "002", "003"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
