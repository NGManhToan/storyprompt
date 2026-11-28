import { useState } from "react";
import { Check, ChevronDown, Copy, FilePlus2, FileUp, FolderOpen, Pencil, Trash2 } from "lucide-react";
import { Dropdown } from "./Menu.js";
import type { ProjectsHook } from "../useProjects.js";

/** Chọn dự án trên thanh đầu: tên dự án đang mở; tạo, đổi tên, nhân bản, xoá. */
export function ProjectSwitcher({ projects, fileName, onImport }: { projects: ProjectsHook; fileName: string; onImport: () => void }) {
  const [mode, setMode] = useState<"" | "new" | "rename" | "delete">("");
  const [text, setText] = useState("");
  const current = projects.current;
  const title = current?.name || (fileName ? fileName.replace(/\.(srt|txt)$/i, "") : "Chưa có dự án");
  const reset = () => { setMode(""); setText(""); };

  return (
    <Dropdown
      label="Dự án"
      align="left"
      className="proj"
      trigger={({ open, toggle }) => (
        <button className="file proj-tg" type="button" data-testid="project-switcher" aria-haspopup="menu" aria-expanded={open} title="Dự án: chuyển, tạo mới, đổi tên, nhân bản, xoá" onClick={() => { reset(); toggle(); }}>
          <FolderOpen size={14} /><span className="file-name">{title}</span><ChevronDown size={13} />
        </button>
      )}
    >
      {(close) => (
        <div className="proj-menu">
          <div className="dd-cap">Dự án ({projects.projects.length})</div>
          <div className="proj-list">
            {projects.projects.map((item) => (
              <button key={item.id} className="it" type="button" role="menuitem" aria-current={item.id === current?.id ? "true" : undefined} onClick={() => { void projects.open(item.id); close(); }}>
                {item.id === current?.id ? <Check /> : <FolderOpen />}
                <span>{item.name}<small>{item.fileName ? ` · ${item.fileName}` : " · trống"}</small></span>
              </button>
            ))}
            {!projects.projects.length ? <p className="proj-empty">Chưa có dự án. Nhập file SRT là app tự tạo dự án.</p> : null}
          </div>
          <div className="dd-sep" />
          {mode === "new" || mode === "rename" ? (
            <form className="proj-form" onSubmit={(event) => {
              event.preventDefault();
              if (mode === "new") void projects.create(text).then(() => close());
              else if (current && text.trim()) void projects.rename(current.id, text).then(() => close());
              reset();
            }}>
              <input autoFocus value={text} aria-label={mode === "new" ? "Tên dự án mới" : "Tên dự án"} placeholder={mode === "new" ? "Tên dự án mới (VD: Tập 2)" : "Tên mới"} onChange={(event) => setText(event.target.value)} />
              <button type="submit" className="ai sm">{mode === "new" ? "Tạo" : "Lưu"}</button>
            </form>
          ) : mode === "delete" && current ? (
            <div className="proj-form">
              <span>Xoá “{current.name}” khỏi danh sách? Lượt chạy và ảnh vẫn còn trong Lịch sử.</span>
              <button type="button" className="gbtn danger" onClick={() => { void projects.remove(current.id); reset(); close(); }}>Xoá</button>
              <button type="button" className="gbtn" onClick={reset}>Giữ</button>
            </div>
          ) : (
            <>
              <button className="it" type="button" role="menuitem" data-testid="project-new" onClick={() => { setMode("new"); setText(""); }}><FilePlus2 /><span>Dự án mới</span></button>
              <button className="it" type="button" role="menuitem" onClick={() => { onImport(); close(); }}><FileUp /><span>Nhập file SRT vào dự án này</span></button>
              <button className="it" type="button" role="menuitem" disabled={!current} onClick={() => { setMode("rename"); setText(current?.name ?? ""); }}><Pencil /><span>Đổi tên dự án</span></button>
              <button className="it" type="button" role="menuitem" disabled={!current} onClick={() => { if (current) void projects.duplicate(current.id); close(); }}><Copy /><span>Nhân bản dự án</span></button>
              <button className="it danger" type="button" role="menuitem" disabled={!current} onClick={() => setMode("delete")}><Trash2 /><span>Xoá dự án</span></button>
            </>
          )}
        </div>
      )}
    </Dropdown>
  );
}
