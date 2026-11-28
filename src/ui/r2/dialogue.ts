import type { Scene, SceneResult } from "../../core/types.js";

/* ---------- dialogue lines (scene.source <-> editable rows) ---------- */

export type LineKind = "heading" | "speech" | "action";
export type Line = { kind: LineKind; speaker: string; text: string };

const HEADING = /^(?:cảnh|canh|scene|sc)\s*[:.#-]?\s*\d+\b|^(?:int\.?|ext\.?|i\/e\.?|int\/ext\.?|nội\.?|ngoại\.?)\s/i;
const SPEAKER = /^([\p{Lu}][\p{Lu}\p{M}0-9 .'-]{0,28}):\s*(.*)$/u;

export function parseLines(source: string): Line[] {
  return source
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((raw) => raw.trim())
    .filter(Boolean)
    .map((raw): Line => {
      if (HEADING.test(raw)) return { kind: "heading", speaker: "", text: raw };
      const match = raw.match(SPEAKER);
      if (match && match[1].trim().length > 1) return { kind: "speech", speaker: match[1].trim(), text: match[2].trim() };
      return { kind: "action", speaker: "", text: raw };
    });
}

export function serializeLines(lines: Line[]): string {
  return lines
    .filter((line) => line.text.trim() || line.kind === "speech")
    .map((line) => (line.kind === "speech" && line.speaker ? `${line.speaker.toUpperCase()}: ${line.text.trim()}` : line.text.trim()))
    .join("\n");
}

export function splitLine(lines: Line[], index: number, offset: number): Line[] {
  const line = lines[index];
  if (!line) return lines;
  const at = Math.max(0, Math.min(line.text.length, offset));
  const head = line.text.slice(0, at).trim();
  const tail = line.text.slice(at).trim();
  if (!head || !tail) return lines;
  const next = [...lines];
  next.splice(index, 1, { ...line, text: head }, { ...line, kind: line.kind === "heading" ? "action" : line.kind, text: tail });
  return next;
}

export function mergeLine(lines: Line[], index: number): Line[] {
  const line = lines[index];
  const below = lines[index + 1];
  if (!line || !below) return lines;
  const next = [...lines];
  next.splice(index, 2, { ...line, text: `${line.text} ${below.text}`.replace(/\s+/g, " ").trim() });
  return next;
}

export function setSpeaker(lines: Line[], index: number, speaker: string | null): Line[] {
  return lines.map((line, i) => {
    if (i !== index) return line;
    if (!speaker) return { kind: "action", speaker: "", text: line.text };
    return { kind: "speech", speaker, text: line.text };
  });
}

export function displayName(speaker: string): string {
  const lower = speaker.toLocaleLowerCase("vi");
  return lower.replace(/(^|\s)\p{L}/gu, (char) => char.toLocaleUpperCase("vi"));
}

const HUES = ["#B9A6FF", "#6FE3BE", "#FFC98A", "#7CC4FF", "#FF9FCB", "#C8E37A"];
export function speakerColor(speaker: string): string {
  let h = 0;
  for (const char of speaker.toLocaleLowerCase("vi")) h = (h * 31 + char.charCodeAt(0)) >>> 0;
  return HUES[h % HUES.length];
}

/* ---------- timecodes ---------- */

export function toSeconds(value?: string): number {
  if (!value) return 0;
  const parts = value.trim().replace(",", ".").split(":").map((part) => Number.parseFloat(part) || 0);
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] || 0;
}

export function srtTime(total: number): string {
  const ms = Math.max(0, Math.round(total * 1000));
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${pad(Math.floor(ms / 3600000))}:${pad(Math.floor((ms % 3600000) / 60000))}:${pad(Math.floor((ms % 60000) / 1000))},${pad(ms % 1000, 3)}`;
}

export function shortTime(total: number): string {
  const safe = Math.max(0, total);
  const m = Math.floor(safe / 60);
  const s = safe - m * 60;
  return `${String(m).padStart(2, "0")}:${s.toFixed(1).padStart(4, "0")}`;
}

export function sceneSpan(scene: Pick<Scene, "start" | "end" | "durationSeconds">): { start: number; end: number; length: number } {
  const start = toSeconds(scene.start);
  let end = toSeconds(scene.end);
  if (end <= start && scene.durationSeconds) end = start + scene.durationSeconds;
  return { start, end, length: Math.max(0, end - start) };
}

/** Nudge a scene boundary; keeps start < end with a 0.1s minimum gap. */
export function nudgeScene(scene: Scene, edge: "start" | "end", delta: number): Pick<Scene, "start" | "end" | "timeRange" | "durationSeconds"> {
  const span = sceneSpan(scene);
  let start = span.start;
  let end = span.end;
  if (edge === "start") start = Math.min(Math.max(0, Math.round((start + delta) * 10) / 10), end - 0.1);
  else end = Math.max(Math.round((end + delta) * 10) / 10, start + 0.1);
  return {
    start: srtTime(start),
    end: srtTime(end),
    timeRange: `${shortTime(start)} - ${shortTime(end)}`,
    durationSeconds: Math.round((end - start) * 10) / 10,
  };
}

/** Spread a scene's span over its lines by text length (estimate, for display). */
export function lineTimes(lines: Line[], start: number, length: number): number[] {
  const weights = lines.map((line) => Math.max(4, line.text.length));
  const sum = weights.reduce((a, b) => a + b, 0) || 1;
  let cursor = start;
  return weights.map((w) => {
    const at = cursor;
    cursor += (w / sum) * length;
    return at;
  });
}

/* ---------- 3-stage status ---------- */

export type Stage = "done" | "wait" | "warn" | "run";

export function stagesOf(scene: Scene, result: SceneResult | undefined, imageCount: number): [Stage, Stage, Stage] {
  const script: Stage = scene.source.trim() ? "done" : "wait";
  const status = result?.status;
  const prompt: Stage =
    status === "accepted" || status === "edited"
      ? "done"
      : status === "running"
        ? "run"
        : status === "failed" || status === "rejected" || status === "missing"
          ? "warn"
          : "wait";
  const image: Stage = imageCount > 0 ? "done" : "wait";
  return [script, prompt, image];
}

/** Per-scene prompt generation progress (0-100) from the real result status. */
export function sceneProgress(status: string | undefined, runningForMs: number): number {
  if (status === "accepted" || status === "edited") return 100;
  if (status === "running") return Math.min(92, Math.round(100 * (1 - Math.exp(-runningForMs / 7000))) + 4);
  return 0;
}
