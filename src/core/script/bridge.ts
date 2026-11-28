import { stripAllDelayTags } from "./findReplace.js";

/**
 * "Chuyển kịch bản thành cảnh": biến kịch bản đã viết thành SRT giả (mỗi câu một dòng phụ đề, thời gian theo tốc độ đọc 128 từ/phút)
 * để đi tiếp đúng đường SRT → cắt cảnh 8 giây → prompt ảnh → Flow như file SRT thật.
 * Bỏ thẻ [delay], dòng tiêu đề Movement và đoạn outro kêu gọi đăng ký (không có hình).
 */
const WPM = 128;

function stamp(seconds: number): string {
  const ms = Math.round(seconds * 1000);
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  const rest = ms % 1000;
  const pad = (value: number, size = 2) => String(value).padStart(size, "0");
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(rest, 3)}`;
}

export function isTitleLine(line: string): boolean {
  const trimmed = line.trim();
  return /^(?:movement|level)\s+(?:one|two|three|four|five|six|seven|\d)\b/i.test(trimmed) || /^[a-z0-9\s,'"-]+\.\s*\[delay=0\.8s\]$/.test(trimmed) || /^prologue\b/i.test(trimmed);
}

export function scriptSentences(script: string): string[] {
  const lines = script.split(/\r?\n/).filter((line) => line.trim() && !isTitleLine(line));
  let text = stripAllDelayTags(lines.join("\n")).cleanText;
  // Outro cố định của app gốc không có cảnh để vẽ.
  const outro = text.search(/The math behind autonomy is never about accumulating numbers/i);
  if (outro > 0) text = text.slice(0, outro);
  return text
    .replace(/\s+/g, " ")
    .replace(/([.!?…]+["”’)]?)\s+/g, "$1\n")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /[\p{L}\p{N}]/u.test(line));
}

export function scriptToSrt(script: string): { srt: string; cues: number; seconds: number } {
  const sentences = scriptSentences(script);
  let at = 0;
  const blocks = sentences.map((sentence, index) => {
    const words = sentence.split(/\s+/).length;
    const length = Math.max(1.2, (words / WPM) * 60);
    const block = `${index + 1}\n${stamp(at)} --> ${stamp(at + length)}\n${sentence}\n`;
    at += length;
    return block;
  });
  return { srt: blocks.join("\n"), cues: sentences.length, seconds: Math.round(at) };
}
