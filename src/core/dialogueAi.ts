/**
 * "Viết lại tự nhiên hơn" / "Dịch sang tiếng Anh" cho lời thoại một cảnh (bước 2 giao diện R2).
 * Gửi từng dòng kèm người nói; Gemini trả đúng số dòng, giữ thứ tự. Người nói và tiêu đề cảnh không đổi.
 */
export type DialogueAction = "polish" | "translate";
export type DialogueLine = { speaker: string; text: string };

export const DIALOGUE_SYSTEM = `You edit subtitle dialogue lines for a video script.
Rules:
- Return ONLY JSON: {"lines": ["...", "..."]} with EXACTLY the same number of items, in the same order, as the input.
- Each output item is the new text for that line only. Never include the speaker name or a "NAME:" prefix.
- Keep every proper name, number, amount of money, date and time exactly as written.
- Do not merge, split, add or drop lines. Do not add stage directions, quotes or emojis.
- Keep each line short enough to be read as one subtitle (no more than about 1.5x the original length).`;

const TASK: Record<DialogueAction, string> = {
  polish: "Rewrite each line so it sounds like natural, everyday spoken language in the SAME language as the input (Vietnamese stays Vietnamese, English stays English). Keep the meaning, tone and speaker intent. Fix awkward word order and stiff phrasing.",
  translate: "Translate each line into natural, spoken American English suitable for a voice-over. Keep names unchanged. If a line is already English, lightly polish it instead.",
};

export function buildDialoguePrompt(action: DialogueAction, lines: DialogueLine[]): string {
  const payload = lines.map((line, index) => ({ n: index + 1, speaker: line.speaker || "(narration / action)", text: line.text }));
  return `${TASK[action]}\n\nINPUT (${lines.length} lines):\n${JSON.stringify(payload, null, 1)}\n\nReturn {"lines": [${lines.length} strings]}.`;
}

/** Đọc JSON trả về; sai số dòng hoặc rỗng thì báo lỗi, không áp dụng nửa vời. */
export function parseDialogue(text: string, lines: DialogueLine[]): string[] {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("Gemini không trả JSON.");
  const data = JSON.parse(text.slice(start, end + 1)) as { lines?: unknown };
  const out = Array.isArray(data.lines) ? data.lines.map((item) => (typeof item === "string" ? item : "")) : [];
  if (out.length !== lines.length) throw new Error(`Gemini trả ${out.length} dòng thay vì ${lines.length}.`);
  return out.map((item, index) => {
    const clean = item.replace(/\s+/g, " ").trim();
    // Bỏ tiền tố "TÊN:" nếu model lỡ thêm.
    const speaker = lines[index].speaker.trim();
    const stripped = speaker && clean.toLocaleUpperCase("vi").startsWith(`${speaker.toLocaleUpperCase("vi")}:`) ? clean.slice(speaker.length + 1).trim() : clean;
    return stripped || lines[index].text;
  });
}

export function mockDialogue(action: DialogueAction, lines: DialogueLine[]): string {
  return JSON.stringify({ lines: lines.map((line) => (action === "translate" ? `[EN] ${line.text}` : `${line.text.replace(/\s+/g, " ").trim()} (tự nhiên hơn)`)) });
}
