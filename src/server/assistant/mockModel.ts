import type { ModelFn, Part } from "./model.js";

/**
 * Model giả cho test/e2e (STORYPROMPT_ASSISTANT_MOCK=1): không gọi mạng, gọi hàm theo luật cố định.
 * Đủ để kiểm toàn bộ đường đi: hàm đọc → đề xuất → thẻ xác nhận trong giao diện.
 */
export const mockModel: ModelFn = async ({ contents }) => {
  const last = contents[contents.length - 1];
  const reply = (parts: Part[]) => ({ parts, model: "mock-assistant", inputTokens: 0, outputTokens: 0 });
  const answered = last.parts.find((part) => part.functionResponse)?.functionResponse;
  const userText = [...contents].reverse().find((item) => item.role === "user" && item.parts.some((part) => part.text))?.parts.map((part) => part.text ?? "").join(" ") ?? "";
  const text = userText.toLowerCase();

  if (answered?.name === "qa_scan") {
    const count = Number((answered.response as { scenes_with_issues?: number }).scenes_with_issues ?? 0);
    return reply([{ text: count ? `Có ${count} cảnh cần xem lại.` : "Không thấy lỗi nào." }]);
  }
  if (answered?.name === "find_scenes") {
    const rows = ((answered.response as { scenes?: { scene_id: string; prompt: string }[] }).scenes ?? []).filter((row) => row.prompt);
    const redo = /làm lại ảnh cảnh\s*(\d+)/.exec(text);
    if (redo && rows[0]) {
      return reply([{ functionCall: { name: "propose_redo_image", args: { scene_id: rows[0].scene_id, prompt: retouch(rows[0].prompt), instruction: userText } } }]);
    }
    return reply([
      { text: "Đây là đề xuất sửa." },
      { functionCall: { name: "propose_prompt_edits", args: { summary: "Đổi khung hình sang cảnh rộng", edits: rows.map((row) => ({ scene_id: row.scene_id, prompt: retouch(row.prompt) })) } } },
    ]);
  }
  if (answered?.name === "propose_shot_breakdown" || answered?.name === "open_script_writer") return reply([{ text: "Xem thẻ bên dưới nhé." }]);
  if (answered) return reply([{ text: "Xong." }]);

  const shots = /phân cảnh\s*(\d+)(?:\s*(?:-|–|đến|tới)\s*(\d+))?(?:.*?(\d)\s*shot)?/.exec(text);
  if (shots) return reply([{ functionCall: { name: "propose_shot_breakdown", args: { from: shots[1], to: shots[2] ?? shots[1], ...(shots[3] ? { count: Number(shots[3]) } : {}) } } }]);
  if (/viết kịch bản|kịch bản mới/.test(text)) return reply([{ functionCall: { name: "open_script_writer", args: { action: "write", topic: "The Thanksgiving Living Room and The Eighty-Four-Month Luxury Loan", content_focus: userText } } }]);
  if (/sửa phát âm/.test(text)) return reply([{ functionCall: { name: "open_script_writer", args: { action: "phonetics" } } }]);
  const redo = /làm lại ảnh cảnh\s*(\d+)/.exec(text);
  if (redo) return reply([{ functionCall: { name: "find_scenes", args: { from: redo[1], to: redo[1] } } }]);
  if (/rà|kiểm tra|lỗi/.test(text)) return reply([{ functionCall: { name: "qa_scan", args: {} } }]);
  if (/tạo ảnh|chạy hết|từ đầu đến cuối/.test(text)) {
    const characters = ["You", "Derek", "Chloe", "Julian", "Arthur"].filter((name) => text.includes(name.toLowerCase()));
    return reply([{ functionCall: { name: "propose_full_run", args: { characters } } }]);
  }
  const range = /cảnh\s*(\d+)\s*(?:-|–|đến|tới)\s*(\d+)/.exec(text);
  if (range) return reply([{ functionCall: { name: "find_scenes", args: { from: range[1], to: range[2] } } }]);
  return reply([{ text: "Mình chưa hiểu lệnh này." }]);
};

/** Đổi khung hình đầu câu, giữ số từ. */
function retouch(prompt: string): string {
  if (/^wide shot\b/i.test(prompt)) return prompt.replace(/^wide shot/i, "Medium shot");
  const next = prompt.replace(/^(?:[\w-]+\s+){0,2}shot\b/i, "Wide shot");
  return next !== prompt ? next : prompt.replace(/^(\S+)/, "Wide");
}
