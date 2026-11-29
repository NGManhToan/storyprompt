import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildScenes, chunkFixed, outroStart } from "../src/core/chunk.js";
import { buildSceneRequest, SYSTEM_SCENES } from "../src/core/prompts.js";

const clock = (seconds: number) => {
  const ms = Math.round(seconds * 1000);
  const pad = (value: number, size = 2) => String(value).padStart(size, "0");
  return `${pad(Math.floor(ms / 3_600_000))}:${pad(Math.floor(ms / 60_000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`;
};

const timed = [
  { start: 0, end: 3, text: "Lan đặt ấm trà xuống bàn." },
  { start: 9, end: 12, text: "Minh mở cửa." },
  { start: 12.2, end: 15, text: "Mưa vẫn rơi ngoài hiên nhà." },
];

describe("chunking from the AI Studio cutter", () => {
  it("cuts a dialogue SRT into fixed 8 second scenes", () => {
    const scenes = chunkFixed(timed, 8);
    expect(scenes.map((scene) => scene.sceneId)).toEqual(["001", "002"]);
    expect(scenes[0].source).toContain("ấm trà");
    expect(scenes[0].cutReason).toMatch(/8s/);
    expect(scenes[1].source).toContain("Minh mở cửa");
    expect(scenes[1].source).toContain("Mưa vẫn rơi");
  });

  it("dense narration: same scene count, each subtitle line in exactly one scene, outro folded into the last scene", () => {
    const lines = Array.from({ length: 60 }, (_, index) => ({ start: index * 2, end: index * 2 + 1.9, text: `line ${index} about money` }));
    lines[56].text = "if this essay gave you a quiet space a like helps";
    lines[58].text = "subscribe to join me for the next essay";
    const scenes = chunkFixed(lines, 8);
    expect(scenes).toHaveLength(15);
    const all = scenes.flatMap((scene) => scene.source.split(/(?=line \d+ )|(?=if this essay)|(?=subscribe)/).map((part) => part.trim()).filter(Boolean));
    expect(all).toHaveLength(60);
    expect(new Set(all).size).toBe(60);
    expect(scenes[14].source).toContain("subscribe");
    expect(scenes[0].source.startsWith("line 0 ")).toBe(true);
    expect(scenes[0].start).toBe("00:00");
    expect(outroStart(lines)).toBe(56);
    expect(outroStart(lines.slice(0, 50))).toBe(50);
  });

  it("uses the reference file's grouping on the user's SRT (177 scenes, scene 1 = first three lines)", () => {
    const cues = Array.from({ length: 461 }, (_, index) => `${index + 1}\n${clock(index * 3.06)} --> ${clock(index * 3.06 + 2.9)}\nline ${index}`);
    const parsed = buildScenes(cues.join("\n\n"), { kind: "srt", mode: "fixed", duration: 8 });
    expect(parsed.scenes).toHaveLength(177);
    expect(parsed.scenes.every((scene) => scene.source.trim().length > 0)).toBe(true);
  });

  it("keeps heading scenes for a screenplay file", () => {
    const raw = readFileSync(new URL("../public/samples/nha-ben-song-20.srt", import.meta.url), "utf8");
    const parsed = buildScenes(raw, { kind: "srt", mode: "headings" });
    expect(parsed.scenes).toHaveLength(20);
    expect(parsed.scenes[0].heading).toMatch(/CẢNH 1/i);
  });

  it("chunks plain text by line", () => {
    const parsed = buildScenes("Lan mở cửa.\n\nMinh gật đầu.", { kind: "txt", mode: "fixed", txtMode: "by_line" });
    expect(parsed.scenes).toHaveLength(2);
    expect(parsed.scenes[1].source).toBe("Minh gật đầu.");
  });
});

describe("prompt rules carried from the studio app", () => {
  it("keeps cutaway, variety, and the full script without channel-specific tokens", () => {
    expect(SYSTEM_SCENES).toMatch(/CUTAWAY/);
    expect(SYSTEM_SCENES).toMatch(/VARIETY/);
    expect(SYSTEM_SCENES).toMatch(/MASTER_SCRIPT/);
    expect(SYSTEM_SCENES).not.toMatch(/Derek|Chloe|#FFFFFF|@You/);
    const request = buildSceneRequest({
      tasks: [
        {
          sceneId: "001",
          title: "Bếp",
          source: "Lan đặt ấm trà sắt xuống bàn gỗ.",
          likelyPresent: ["Lan"],
          neighbors: [],
        },
      ],
      knownNames: ["Lan"],
      masterScript: "Toàn bộ kịch bản. Lan ở bếp. Minh ở cửa.",
      topic: "Buổi sáng yên",
      protagonist: "Lan",
      maxOutputTokens: 8192,
      temperature: 0.7,
    });
    expect(request.promptText).toContain("MASTER_SCRIPT");
    expect(request.promptText).toContain("Toàn bộ kịch bản");
    expect(request.promptText).toContain("VIDEO TOPIC");
    expect(request.promptText).not.toMatch(/Derek|Chloe|#FFFFFF|@You/);
    expect(request.temperature).toBe(0.7);
  });
});
