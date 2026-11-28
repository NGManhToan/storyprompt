import { memo, useEffect, useRef, useState } from "react";
import { ChevronDown, FlaskConical, PenLine, ScrollText, Sparkles, X } from "lucide-react";
import type { ChunkMode } from "../../core/chunk.js";
import type { useStudio } from "../useStudio.js";
import { Dropdown } from "./Menu.js";
import { displayName, parseLines, sceneSpan, shortTime } from "./dialogue.js";

type Studio = ReturnType<typeof useStudio>;

const MODES: { id: ChunkMode; label: string }[] = [
  { id: "headings", label: "Theo tiêu đề cảnh" },
  { id: "sense", label: "Cụm nghĩa" },
  { id: "fixed", label: "Cố định" },
];

/** Một cảnh trong kịch bản gốc. memo: đổi cảnh đang chọn chỉ vẽ lại 2 cảnh, không phải cả 176. */
const ScriptScene = memo(function ScriptScene({ scene, on, onSelect }: { scene: Studio["scenes"][number]; on: boolean; onSelect: (id: string) => void }) {
  const span = sceneSpan(scene);
  return (
    <section className={`sc${on ? " on" : ""}`} onClick={() => onSelect(scene.sceneId)}>
      <div className="sc-h mono"><b>{scene.sceneId}</b><span>{shortTime(span.start)} – {shortTime(span.end)}</span></div>
      {parseLines(scene.source).map((line, i) => (
        <p key={i} className={line.kind}>{line.kind === "speech" ? <><b>{displayName(line.speaker)}</b>{line.text}</> : line.text}</p>
      ))}
    </section>
  );
});

export function Step1({ studio, selectedId, onSelect, onRunAll, usable, onCharacters, onWriteScript }: { studio: Studio; selectedId?: string; onSelect: (id: string) => void; onRunAll: (mode: "live" | "mock") => void; usable: boolean; onCharacters?: () => void; onWriteScript?: () => void }) {
  const [confirm, setConfirm] = useState<{ mode: ChunkMode; seconds: number } | null>(null);
  const [newName, setNewName] = useState("");
  const page = useRef<HTMLDivElement>(null);
  const running = studio.phase === "running";
  const hasPrompts = studio.results.some((row) => row.prompt.trim());
  const index = studio.scenes.findIndex((scene) => scene.sceneId === selectedId);

  useEffect(() => {
    page.current?.querySelector(".sc.on")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [selectedId]);

  const recut = (mode: ChunkMode, seconds: number) => {
    if (hasPrompts && !confirm) return setConfirm({ mode, seconds });
    setConfirm(null);
    studio.recut(mode, seconds);
  };

  const summary = `${studio.scenes.length} cảnh · ${studio.fileKind === "txt" ? "TXT" : MODES.find((m) => m.id === studio.chunkMode)?.label}${studio.chunkMode !== "headings" ? ` ${studio.duration}s` : ""}`;

  return (
    <>
      <div className="card gbx">
        <div className="gbx-in">
          <i className="orb" aria-hidden="true" />
          <textarea
            rows={2}
            spellCheck={false}
            aria-label="Tóm tắt câu chuyện"
            placeholder="Tóm tắt câu chuyện, bối cảnh chung (tuỳ chọn). AI dùng để giữ mạch truyện và nhân vật giống nhau ở mọi cảnh."
            value={studio.masterScript}
            onChange={(event) => studio.setMasterScript(event.target.value)}
          />
          <div className="gbx-r">
            <Dropdown
              label="Tuỳ chọn kịch bản"
              className="opts"
              trigger={({ open, toggle }) => <button className="opt" type="button" aria-expanded={open} onClick={toggle}><span>{summary}</span><ChevronDown size={14} /></button>}
            >
              {() => (
                <div className="optp">
                  <div className="dd-cap">Cắt cảnh</div>
                  <div className="chips">
                    {MODES.map((mode) => (
                      <button key={mode.id} type="button" disabled={running || (studio.fileKind === "txt" && mode.id === "headings")} className={studio.chunkMode === mode.id ? "on" : undefined} onClick={() => recut(mode.id, studio.duration)}>{mode.label}</button>
                    ))}
                  </div>
                  <div className="dd-cap">Độ dài mỗi cảnh</div>
                  <div className="chips">
                    {[4, 6, 8, 10].map((seconds) => (
                      <button key={seconds} type="button" disabled={running || studio.chunkMode === "headings"} className={studio.duration === seconds ? "on" : undefined} onClick={() => recut(studio.chunkMode, seconds)}>{seconds}s</button>
                    ))}
                  </div>
                  {confirm ? (
                    <div className="confirm">
                      <p>Cắt lại sẽ xoá prompt hiện có.</p>
                      <button type="button" className="danger" onClick={() => recut(confirm.mode, confirm.seconds)}>Cắt lại</button>
                      <button type="button" onClick={() => setConfirm(null)}>Giữ</button>
                    </div>
                  ) : null}
                  <div className="dd-cap">Chủ đề</div>
                  <input value={studio.settings.topic || ""} placeholder="VD: gia đình, hoài niệm" onChange={(event) => studio.setSettings({ ...studio.settings, topic: event.target.value })} />
                  <div className="dd-cap">Nhân vật chính</div>
                  <input value={studio.settings.protagonist || ""} placeholder="VD: Lan" onChange={(event) => studio.setSettings({ ...studio.settings, protagonist: event.target.value })} />
                  <div className="dd-cap">Nhân vật ({studio.knownNames.length}){onCharacters ? <button type="button" className="linkish" onClick={onCharacters}>Quản lý nhân vật…</button> : null}</div>
                  <div className="chips names">
                    {studio.knownNames.map((name) => (
                      <span key={name} className="nm">{name}<button type="button" aria-label={`Bỏ ${name}`} onClick={() => studio.removeName(name)}><X size={11} /></button></span>
                    ))}
                    <form onSubmit={(event) => { event.preventDefault(); studio.addName(newName); setNewName(""); }}>
                      <input value={newName} placeholder="+ Thêm" aria-label="Thêm nhân vật" onChange={(event) => setNewName(event.target.value)} />
                    </form>
                  </div>
                </div>
              )}
            </Dropdown>
            <div className="gbx-btns">
              {studio.mockAllowed ? <button className="ib" type="button" title="Mô phỏng (thử giao diện): câu mẫu cố định, không đọc lời thoại" aria-label="Mô phỏng" disabled={running || !studio.scenes.length} onClick={() => onRunAll("mock")}><FlaskConical size={17} /></button> : null}
              <button className="ai" id="GO" type="button" disabled={running || !studio.scenes.length} onClick={() => onRunAll("live")}><Sparkles size={15} />{usable ? "Viết tiếp prompt" : "Viết prompt cho tất cả"}</button>
            </div>
          </div>
        </div>
      </div>
      <div className="card scr">
        <div className="h">
          <span><ScrollText size={15} /> Kịch bản gốc
            <small className="h-sub" data-testid="script-source-sub">{studio.typedScript ? "Cảnh chia từ kịch bản bạn viết, dùng để tạo prompt và ảnh" : "Lời thoại từ file SRT, dùng để tạo prompt và ảnh"}</small>
            <em className={`st${running ? " think" : ""}`}><b className="sa">Cảnh {String(index + 1).padStart(2, "0")} / {studio.scenes.length}</b><b className="sb">{studio.label}</b></em>
          </span>
          <span className="h-r">
            <span className="h-note">{studio.fileName}</span>
            {onWriteScript ? <button className="mini" type="button" onClick={onWriteScript} data-testid="script-edit" title="Mở kịch bản dạng văn bản để gõ, dán hoặc sửa rồi chia lại cảnh"><PenLine size={13} /> Sửa kịch bản</button> : null}
          </span>
        </div>
        {studio.warnings.length ? <div className="warns">{studio.warnings.slice(0, 3).map((item) => <span key={item}>{item}</span>)}</div> : null}
        <div className="page" ref={page}>
          {studio.scenes.map((scene) => (
            <ScriptScene key={scene.sceneId} scene={scene} on={scene.sceneId === selectedId} onSelect={onSelect} />
          ))}
        </div>
      </div>
    </>
  );
}
