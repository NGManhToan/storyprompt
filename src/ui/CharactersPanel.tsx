import { useEffect, useRef, useState } from "react";
import { AlertTriangle, ImagePlus, Trash2, UserPlus, Users, X } from "lucide-react";
import type { FlowHook } from "./useFlow.js";
import type { ProjectsHook } from "./useProjects.js";
import type { useStudio } from "./useStudio.js";

type Studio = ReturnType<typeof useStudio>;

const same = (a: string, b: string) => a.localeCompare(b, "vi", { sensitivity: "accent" }) === 0;

/** Một nhân vật: tên (= thẻ @Tên trong prompt), ghi chú vai trò, ảnh tham chiếu cho Flow. */
function CharacterRow({ name, note, hasRef, refVersion, onRename, onNote, onRemove, onUpload }: {
  name: string; note: string; hasRef: boolean; refVersion: number;
  onRename: (next: string) => void; onNote: (note: string) => void; onRemove: () => void; onUpload: (file: File) => void;
}) {
  const [draft, setDraft] = useState(name);
  const [noteDraft, setNoteDraft] = useState(note);
  const file = useRef<HTMLInputElement>(null);
  return (
    <li className={`chr${hasRef ? "" : " noref"}`} data-testid="character-row">
      <button type="button" className="chr-ref" title={hasRef ? `Đổi ảnh tham chiếu của @${name}` : `Tải ảnh tham chiếu cho @${name}`} aria-label={`Ảnh tham chiếu ${name}`} onClick={() => file.current?.click()}>
        {hasRef ? <img src={`/api/flow/refs/${encodeURIComponent(name)}?v=${refVersion}`} alt="" loading="lazy" /> : <ImagePlus size={18} />}
      </button>
      <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" hidden aria-label={`Chọn ảnh ${name}`} onChange={(event) => {
        const picked = event.target.files?.[0];
        if (picked) onUpload(picked);
        event.target.value = "";
      }} />
      <div className="chr-main">
        <label className="chr-name">
          <span>@</span>
          <input value={draft} aria-label={`Tên nhân vật ${name}`} onChange={(event) => setDraft(event.target.value)}
            onBlur={() => { if (draft.trim() && draft.trim() !== name) onRename(draft.trim()); else setDraft(name); }}
            onKeyDown={(event) => { if (event.key === "Enter") (event.target as HTMLInputElement).blur(); }} />
        </label>
        <input className="chr-note" value={noteDraft} placeholder="Vai trò (tuỳ chọn, chỉ để bạn nhớ)" aria-label={`Ghi chú ${name}`} onChange={(event) => setNoteDraft(event.target.value)} onBlur={() => { if (noteDraft !== note) onNote(noteDraft); }} />
        {hasRef ? null : <small className="chr-warn" data-testid="character-noref"><AlertTriangle size={12} /> Chưa có ảnh tham chiếu: Flow sẽ không gắn ảnh cho @{name}, nhân vật có thể khác mặt giữa các cảnh.</small>}
      </div>
      <button type="button" className="ib sm" aria-label={`Xoá ${name}`} title={`Xoá @${name}`} onClick={onRemove}><Trash2 size={15} /></button>
    </li>
  );
}

/** Bảng nhân vật của dự án: thêm, đổi tên, xoá, ghi chú, ảnh tham chiếu Flow. */
export function CharactersPanel({ studio, flow, projects, onClose, onRename }: { studio: Studio; flow: FlowHook; projects: ProjectsHook; onClose: () => void; onRename?: (from: string, to: string) => void }) {
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  // Danh sách ảnh tham chiếu trên máy chạy server: tải khi mở bảng (chưa tải xong thì chưa cảnh báo).
  const [refsLoaded, setRefsLoaded] = useState(false);
  useEffect(() => {
    let alive = true;
    void flow.refreshRefs().finally(() => { if (alive) setRefsLoaded(true); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const names = studio.knownNames;
  const notes = projects.current?.characters ?? [];
  const hasRef = (item: string) => !refsLoaded || flow.refs.some((ref) => same(ref.name, item));
  const missing = names.filter((item) => !hasRef(item));

  return (
    <dialog open className="chars-panel" aria-label="Nhân vật của dự án" data-testid="characters-panel">
      <div className="flow-head">
        <b><Users size={16} /> Nhân vật · {projects.current?.name ?? studio.fileName ?? "dự án"}</b>
        <button type="button" className="ib sm" aria-label="Đóng" onClick={onClose}><X size={16} /></button>
      </div>
      <p className="chars-help">Mỗi nhân vật là một thẻ <b>@Tên</b> trong prompt. Ảnh tham chiếu đặt theo tên, Flow tự gắn vào cảnh có @Tên đó. Ghi chú vai trò chỉ để bạn nhớ, không gửi vào prompt (prompt không tả ngoại hình để Flow lấy mặt từ ảnh).</p>
      {missing.length ? <p className="chars-missing" role="status"><AlertTriangle size={14} /> {missing.length} nhân vật chưa có ảnh tham chiếu: {missing.map((item) => `@${item}`).join(", ")}</p> : null}
      <ul className="chars-list">
        {names.map((item) => (
          <CharacterRow
            key={item}
            name={item}
            note={notes.find((row) => same(row.name, item))?.note ?? ""}
            hasRef={hasRef(item)}
            refVersion={flow.refsRev}
            onRename={(next) => (onRename ? onRename(item, next) : studio.renameName(item, next))}
            onNote={(value) => projects.setNote(item, value)}
            onRemove={() => studio.removeName(item)}
            onUpload={(file) => void flow.uploadRef(item, file)}
          />
        ))}
        {!names.length ? <li className="proj-empty">Chưa có nhân vật nào.</li> : null}
      </ul>
      <form className="chars-add" onSubmit={(event) => {
        event.preventDefault();
        const next = name.trim().replace(/^@+/, "");
        if (!next) return;
        studio.addName(next);
        if (note.trim()) window.setTimeout(() => projects.setNote(next, note.trim()), 450);
        setName("");
        setNote("");
      }}>
        <input value={name} placeholder="Tên nhân vật mới (VD: Mia)" aria-label="Tên nhân vật mới" onChange={(event) => setName(event.target.value)} />
        <input value={note} placeholder="Vai trò (tuỳ chọn)" aria-label="Vai trò nhân vật mới" onChange={(event) => setNote(event.target.value)} />
        <button type="submit" className="ai sm" disabled={!name.trim()}><UserPlus size={14} /> Thêm</button>
      </form>
      <p className="chars-foot">Ảnh tham chiếu dùng chung cho mọi dự án có cùng tên nhân vật. Sau khi thêm hoặc đổi tên, bấm “Tạo lại tất cả prompt” ở bước 2 để prompt dùng tên mới cho những cảnh chưa có.</p>
    </dialog>
  );
}
