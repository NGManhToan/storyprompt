import { describe, expect, it } from "vitest";
import { lineTimes, mergeLine, nudgeScene, parseLines, sceneProgress, serializeLines, setSpeaker, splitLine, stagesOf, toSeconds } from "../src/ui/r2/dialogue.js";
import { emptyResult, type Scene } from "../src/core/types.js";

const scene: Scene = {
  sceneId: "002",
  title: "INT. CỬA BẾP - ĐÊM",
  heading: "CẢNH 2. INT. CỬA BẾP - ĐÊM",
  source: "CẢNH 2. INT. CỬA BẾP - ĐÊM\nMinh đứng ở ngưỡng cửa.\nMINH: Em đợi anh lâu chưa?\nLAN: Mới đặt ấm xuống thôi.",
  start: "00:00:10,000",
  end: "00:00:18,000",
  cueIndexes: [3, 4],
};

describe("dialogue lines", () => {
  it("parses headings, actions and speakers and round-trips", () => {
    const lines = parseLines(scene.source);
    expect(lines.map((line) => line.kind)).toEqual(["heading", "action", "speech", "speech"]);
    expect(lines[2]).toMatchObject({ speaker: "MINH", text: "Em đợi anh lâu chưa?" });
    expect(serializeLines(lines)).toBe(scene.source);
  });

  it("splits at the caret and merges back", () => {
    const lines = parseLines(scene.source);
    const split = splitLine(lines, 2, "Em đợi".length);
    expect(split).toHaveLength(5);
    expect(split[2]).toMatchObject({ speaker: "MINH", text: "Em đợi" });
    expect(split[3]).toMatchObject({ speaker: "MINH", text: "anh lâu chưa?" });
    expect(serializeLines(mergeLine(split, 2))).toBe(scene.source);
    expect(splitLine(lines, 2, 0)).toBe(lines);
  });

  it("changes the speaker or turns a line into narration", () => {
    const lines = parseLines(scene.source);
    expect(serializeLines(setSpeaker(lines, 1, "LAN")).split("\n")[1]).toBe("LAN: Minh đứng ở ngưỡng cửa.");
    expect(serializeLines(setSpeaker(lines, 3, null)).split("\n")[3]).toBe("Mới đặt ấm xuống thôi.");
  });
});

describe("timecodes", () => {
  it("reads both SRT and chunk clocks", () => {
    expect(toSeconds("00:01:02,500")).toBeCloseTo(62.5);
    expect(toSeconds("01:04")).toBe(64);
  });

  it("nudges a boundary without crossing the other", () => {
    expect(nudgeScene(scene, "start", 0.1)).toMatchObject({ start: "00:00:10,100", end: "00:00:18,000", durationSeconds: 7.9 });
    expect(nudgeScene(scene, "end", -100).end).toBe("00:00:10,100");
    expect(nudgeScene(scene, "start", -100).start).toBe("00:00:00,000");
  });

  it("spreads line times across the scene", () => {
    const times = lineTimes(parseLines(scene.source), 10, 8);
    expect(times[0]).toBe(10);
    expect(times.every((value, i) => i === 0 || value > times[i - 1])).toBe(true);
    expect(times[times.length - 1]).toBeLessThan(18);
  });
});

describe("status", () => {
  it("maps real results to the three stages", () => {
    const pending = emptyResult(scene);
    expect(stagesOf(scene, pending, 0)).toEqual(["done", "wait", "wait"]);
    expect(stagesOf(scene, { ...pending, status: "accepted" }, 2)).toEqual(["done", "done", "done"]);
    expect(stagesOf(scene, { ...pending, status: "running" }, 0)[1]).toBe("run");
    expect(stagesOf(scene, { ...pending, status: "failed" }, 0)[1]).toBe("warn");
  });

  it("reports per-scene progress", () => {
    expect(sceneProgress("pending", 0)).toBe(0);
    expect(sceneProgress("accepted", 0)).toBe(100);
    const early = sceneProgress("running", 500);
    const late = sceneProgress("running", 20_000);
    expect(early).toBeGreaterThan(0);
    expect(late).toBeGreaterThan(early);
    expect(late).toBeLessThan(100);
  });
});
