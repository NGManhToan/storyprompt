import { describe, expect, it } from "vitest";
import { balancePlan, buildPlanRequest, fitPlan, parsePlan, planLine, planQuotas } from "../src/core/plan.js";
import { createMockProvider } from "../src/core/providers/mock.js";
import { runPipeline } from "../src/core/pipeline.js";
import { createScheduler } from "../src/core/scheduler.js";
import type { GenerateRequest, Scene } from "../src/core/types.js";
import { untagForeign } from "../src/core/validators.js";

const scene = (index: number, source: string): Scene => ({ sceneId: String(index).padStart(3, "0"), title: "t", heading: "", source, start: "", end: "", cueIndexes: [] });
const ROSTER = ["You", "Derek", "Chloe", "Julian", "Arthur"];

describe("lượt lập kế hoạch khung hình", () => {
  it("scales the reference mix and lists every scene in the request", () => {
    expect(planQuotas(177)).toMatchObject({ broll: 100, wide: 15, flashback: 21, narrator: 36, otherPeople: 22 });
    expect(planQuotas(44).flashback).toBe(5);
    const scenes = Array.from({ length: 10 }, (_, index) => scene(index + 1, `line ${index}  about   money`));
    const request = buildPlanRequest({ scenes, knownNames: ROSTER, maxOutputTokens: 16384 });
    expect(request.kind).toBe("plan");
    expect(request.promptText).toContain("010: line 9 about money");
    expect(request.promptText).toContain("flashback true on 1 scenes");
    expect(request.maxOutputTokens).toBe(2048);
  });

  it("parses rows, pads ids, ignores junk and duplicates", () => {
    const plan = parsePlan(
      '```json\n{"scenes":[{"id":"1","shot":"medium","subject":"Garrett","flashback":true},{"id":"001","shot":"wide","subject":"x","flashback":false},{"id":"002","shot":"zoom","subject":"","flashback":"yes"},{"id":"999","shot":"wide"}]}\n```',
      ["001", "002"],
    );
    expect(plan.size).toBe(2);
    expect(plan.get("001")).toEqual({ sceneId: "001", shot: "medium", subject: "Garrett", flashback: true });
    expect(plan.get("002")).toEqual({ sceneId: "002", shot: "broll", subject: "object", flashback: false });
    expect(parsePlan("not json", ["001"]).size).toBe(0);
    expect(parsePlan('[{"id":"001","shot":"pov","subject":"you","flashback":false}]', ["001"]).get("001")?.shot).toBe("pov");
    expect(parsePlan('{"x":1}', ["001"]).size).toBe(0);
  });

  it("balances flashback on B-Roll and strips people from object shots", () => {
    const plan = new Map(
      Array.from({ length: 10 }, (_, index) => {
        const id = String(index + 1).padStart(3, "0");
        return [id, { sceneId: id, shot: "broll" as const, subject: index === 0 ? "you" : "object", flashback: true }];
      }),
    );
    balancePlan(plan, 177);
    expect([...plan.values()].filter((row) => row.flashback)).toHaveLength(4);
    expect(plan.get("001")?.subject).toBe("object");
  });

  it("writes plan lines and drops roster characters the line does not show", () => {
    expect(planLine({ sceneId: "001", shot: "medium", subject: "Garrett", flashback: true }, ROSTER)).toBe(
      'PLAN (follow it): "Flashback " + "Medium shot of ..."; subject: Garrett alone on camera (plain name, no at-sign, not in visible_cast).',
    );
    expect(planLine({ sceneId: "001", shot: "pov", subject: "you", flashback: false }, ROSTER)).toContain("@You's hand");
    expect(planLine({ sceneId: "001", shot: "pov", subject: "you", flashback: false }, ["Lan"])).toContain("the narrator's hand");
    expect(planLine({ sceneId: "001", shot: "medium", subject: "Derek", flashback: false }, ROSTER)).toContain("@Derek alone");
    expect(planLine({ sceneId: "001", shot: "broll", subject: "object", flashback: false }, ROSTER)).toContain("no person");
    expect(planLine(undefined, ROSTER)).toBe("");
    expect(fitPlan({ sceneId: "001", shot: "medium", subject: "Julian", flashback: true }, [], ROSTER)).toMatchObject({ shot: "broll", subject: "object" });
    expect(fitPlan({ sceneId: "001", shot: "medium", subject: "Julian", flashback: true }, ["Julian"], ROSTER)?.shot).toBe("medium");
    expect(fitPlan(undefined, [], ROSTER)).toBeUndefined();
  });

  it("removes the at-sign from people who are not on the roster", () => {
    expect(untagForeign("Medium shot of @Garrett beside @You and @Derek's car", ROSTER)).toBe("Medium shot of Garrett beside @You and @Derek's car");
  });

  it("runs one plan request before writing and passes each scene its plan line", async () => {
    const provider = createMockProvider();
    const scenes = Array.from({ length: 12 }, (_, index) => scene(index + 1, `Lan places cup number ${index} on the wooden table by the window.`));
    const output = await runPipeline({
      scenes,
      knownNames: ["Lan"],
      settings: { batchSize: 12, concurrency: 1, maxAttempts: 2, maxOutputTokens: 8192, bible: false, prefix: "", footer: "", plan: true },
      lanes: [provider],
      scheduler: createScheduler({ rpm: 1_000, tpm: 5_000_000, rpd: 10_000, sleep: async () => undefined }),
    });
    const calls = (provider as unknown as { calls: GenerateRequest[] }).calls;
    expect(calls[0].kind).toBe("plan");
    expect(calls[1].promptText).toContain("PLAN (follow it)");
    expect(calls[1].promptText).toContain("storyboard planner");
    expect(output.logs.some((log) => log.kind === "plan")).toBe(true);
    expect(output.results.every((row) => row.status === "accepted")).toBe(true);
  });
});
