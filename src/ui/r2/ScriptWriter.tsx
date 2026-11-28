import { useEffect, useMemo, useRef, useState } from "react";
import { PenLine, Scissors, Sparkles, X } from "lucide-react";
import { buildScenes } from "../../core/chunk.js";
import { scriptSentences, scriptToSrt } from "../../core/script/bridge.js";

export type SplitHow = "seconds" | "sentence" | "paragraph";

const HOWS: { id: SplitHow; label: string; hint: string }[] = [
  { id: "seconds", label: "Theo thời lượng", hint: "Gom câu thành cảnh khoảng 8 giây theo tốc độ đọc, giống file SRT" },
  { id: "sentence", label: "Mỗi câu một cảnh", hint: "Mỗi câu (kết thúc bằng . ! ?) thành một cảnh" },
  { id: "paragraph", label: "Mỗi đoạn một cảnh", hint: "Các đoạn cách nhau một dòng trống, mỗi đoạn thành một cảnh" },
];

const paragraphs = (text: string) => text.split(/\r?\n\s*\r?\n/).map((part) => part.replace(/\s+/g, " ").trim()).filter(Boolean);

/** Danh sách cảnh sẽ tạo (chỉ để xem trước; cắt thật nằm ở useStudio.ingestTyped với cùng quy tắc). */
export function previewScenes(text: string, how: SplitHow, seconds = 8): string[] {
  if (!text.trim()) return [];
  if (how === "sentence") return scriptSentences(text);
  if (how === "paragraph") return paragraphs(text);
  return buildScenes(scriptToSrt(text).srt, { mode: "fixed", duration: seconds, kind: "srt" }).scenes.map((scene) => scene.source.replace(/\s+/g, " ").trim());
}

/**
 * Bước 1 "Tự viết kịch bản": ô soạn lớn để gõ/dán kịch bản, tự lưu vào dự án, rồi "Chia thành cảnh".
 * Kịch bản AI viết ("Viết kịch bản bằng AI") cũng mở lại được ở đây để sửa và chia lại.
 */
export function ScriptWriter({ initial, projectName, sceneCount, seconds = 8, onSave, onSplit, onClose, onAI }: {
  initial: string;
  projectName: string;
  sceneCount: number;
  seconds?: number;
  onSave: (text: string) => Promise<unknown> | void;
  onSplit: (text: string, how: SplitHow) => Promise<unknown> | void;
  onClose?: () => void;
  onAI?: () => void;
}) {
  const [text, setText] = useState(initial);
  const [how, setHow] = useState<SplitHow>("seconds");
  const [saved, setSaved] = useState<"idle" | "saving" | "saved">("idle");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const last = useRef(initial);

  useEffect(() => {
    // Bản đã lưu tải xong sau khi mở: chỉ thay khi người dùng chưa gõ gì.
    if (initial && !text) {
      setText(initial);
      last.current = initial;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial]);

  useEffect(() => {
    if (text === last.current) return;
    setSaved("saving");
    const timer = window.setTimeout(() => {
      last.current = text;
      void Promise.resolve(onSave(text)).then(() => setSaved("saved"));
    }, 800);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  const words = useMemo(() => (text.trim() ? text.trim().split(/\s+/).length : 0), [text]);
  const scenes = useMemo(() => previewScenes(text, how, seconds), [text, how, seconds]);
  const minutes = Math.max(0, Math.round((scriptToSrt(text).seconds / 60) * 10) / 10);

  async function split() {
    if (!scenes.length) return;
    if (sceneCount && !confirm) return setConfirm(true);
    setConfirm(false);
    setBusy(true);
    try {
      last.current = text;
      await onSave(text);
      await onSplit(text, how);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card writer" data-testid="script-writer">
      <div className="h">
        <span><PenLine size={15} /> Tự viết kịch bản
          <small className="h-sub">Gõ hoặc dán lời đọc / câu chuyện của bạn, rồi bấm “Chia thành cảnh” để tạo cảnh cho bước 2 và 3</small>
        </span>
        <span className="h-r">
          <small className="w-saved" data-testid="script-writer-saved">{saved === "saving" ? "Đang lưu…" : saved === "saved" ? `Đã lưu vào dự án “${projectName}”` : projectName ? `Dự án “${projectName}”` : ""}</small>
          {onClose ? <button className="ib" type="button" onClick={onClose} aria-label="Đóng soạn kịch bản" title="Quay lại các cảnh"><X size={16} /></button> : null}
        </span>
      </div>
      <textarea
        className="w-text"
        data-testid="script-writer-text"
        aria-label="Nội dung kịch bản"
        placeholder={"Ví dụ:\nIt is 8:03 in the morning on a gray Monday at the end of winter.\nYou sit at the kitchen table with the loan papers in front of you.\n\nDerek walks in, still in his work jacket..."}
        value={text}
        onChange={(event) => { setText(event.target.value); setConfirm(false); }}
        spellCheck={false}
      />
      <div className="w-bar">
        <span className="w-stats mono" data-testid="script-writer-stats">{words} từ · {scriptSentences(text).length} câu · ~{minutes} phút đọc</span>
        <div className="seg w-how" role="radiogroup" aria-label="Cách chia cảnh">
          {HOWS.map((item) => (
            <button key={item.id} type="button" role="radio" aria-checked={how === item.id} className={how === item.id ? "on" : ""} title={item.hint} onClick={() => { setHow(item.id); setConfirm(false); }}>{item.label}</button>
          ))}
        </div>
      </div>
      {scenes.length ? (
        <ol className="w-preview" data-testid="script-writer-preview" aria-label="Xem trước cảnh">
          {scenes.slice(0, 4).map((line, index) => <li key={index}><b className="mono">{String(index + 1).padStart(3, "0")}</b> {line.length > 160 ? `${line.slice(0, 160)}…` : line}</li>)}
          {scenes.length > 4 ? <li className="more">… và {scenes.length - 4} cảnh nữa</li> : null}
        </ol>
      ) : null}
      <div className="w-act">
        {confirm ? (
          <div className="card-actions confirm" role="group" aria-label="Xác nhận chia lại cảnh">
            <span>Thay {sceneCount} cảnh hiện tại (và prompt đã viết) bằng {scenes.length} cảnh mới? Lượt chạy cũ vẫn còn trong Lịch sử chạy.</span>
            <button className="primary" type="button" onClick={() => void split()}>Chia lại</button>
            <button type="button" onClick={() => setConfirm(false)}>Giữ cảnh cũ</button>
          </div>
        ) : (
          <>
            {onAI ? <button className="linkish" type="button" onClick={onAI} data-testid="script-writer-ai"><Sparkles size={13} /> Nhờ AI viết giúp</button> : null}
            <button className="ai" type="button" disabled={!scenes.length || busy} onClick={() => void split()} data-testid="script-writer-split">
              <Scissors size={15} /> {busy ? "Đang chia…" : scenes.length ? `Chia thành ${scenes.length} cảnh` : "Chia thành cảnh"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
