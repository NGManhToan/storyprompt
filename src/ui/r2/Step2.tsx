import { useEffect, useMemo, useRef, useState } from "react";
import { isMockResult } from "../../core/pipeline.js";
import {
  Check, ChevronDown, ChevronLeft, ChevronRight, Clock, Copy, Ellipsis, Image as ImageIcon, ImagePlus, Languages,
  Maximize2, MessageSquareText, Plus, Scissors, Combine, Sparkles, Trash2, WandSparkles, ArrowRight, Download,
} from "lucide-react";
import type { Scene, SceneResult } from "../../core/types.js";
import type { DialogueAction } from "../../core/dialogueAi.js";
import { FLOW_STYLE_FOOTER } from "../../core/flow.js";
import { sceneNumber } from "../../core/flowNames.js";

/** Tên khi lưu ảnh ở bước 2: cảnh 1 → 1.png (đuôi thật), không hậu tố. */
export function stillName(sceneId: string, src: string | undefined): string {
  const ext = /^data:image\/(\w+)/.exec(src ?? "")?.[1]?.replace("jpeg", "jpg") ?? /\.(png|jpe?g|webp|gif)(?:[?#]|$)/i.exec(decodeURIComponent(src ?? ""))?.[1]?.toLowerCase().replace("jpeg", "jpg") ?? "jpg";
  return `${sceneNumber(sceneId)}.${ext}`;
}
import { Dropdown, useDismiss } from "./Menu.js";
import {
  displayName, lineTimes, mergeLine, nudgeScene, parseLines, sceneSpan, serializeLines, setSpeaker, shortTime, speakerColor, splitLine, type Line,
} from "./dialogue.js";

export const STYLES = [
  { id: "flat", label: "2D phẳng (theo ảnh nhân vật)", prefix: "", footer: FLOW_STYLE_FOOTER },
  { id: "cinematic", label: "Điện ảnh", prefix: "", footer: "cinematic still, natural light, 16:9, no rendered text" },
  { id: "webtoon", label: "Webtoon", prefix: "", footer: "modern 2D webtoon comic style, crisp ink line art, cel-shaded, warm daylight, clean frame, no text, 16:9" },
  { id: "realistic", label: "Chân thực", prefix: "", footer: "realistic live-action still, natural light, 16:9, no rendered text" },
] as const;

/* ------------------------------ hero ------------------------------ */

export function Hero({
  scene, index, total, images, photo, setPhoto, onPrev, onNext, onAddImages, onRemoveImage, onZoom,
}: {
  scene: Scene;
  index: number;
  total: number;
  images: string[];
  photo: number;
  setPhoto: (value: number) => void;
  onPrev: () => void;
  onNext: () => void;
  onAddImages: () => void;
  onRemoveImage: (index: number) => void;
  onZoom: () => void;
}) {
  const src = images[Math.min(photo, Math.max(0, images.length - 1))];
  const span = sceneSpan(scene);
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div
      className={`hero${src ? "" : " noimg"}`}
      ref={ref}
      onPointerMove={(event) => {
        const box = ref.current?.getBoundingClientRect();
        if (!box) return;
        ref.current!.style.setProperty("--px", `${((event.clientX - box.left) / box.width - 0.5) * -10}px`);
        ref.current!.style.setProperty("--py", `${((event.clientY - box.top) / box.height - 0.5) * -8}px`);
      }}
    >
      {src ? <img key={src.slice(-40)} className="cur" id="photo" src={src} alt="Ảnh minh họa cảnh" decoding="async" /> : (
        <div className="ph">
          <span className="ph-ic"><ImageIcon strokeWidth={1.5} /></span>
          <p>Cảnh này chưa có ảnh</p>
          <button type="button" className="gb" onClick={onAddImages}><ImagePlus size={15} /> Thêm ảnh từ Google Flow</button>
        </div>
      )}
      <div className="ov tl">
        <div className="chip mono">
          <button id="prev" type="button" aria-label="Cảnh trước" title="Cảnh trước" onClick={onPrev} disabled={index <= 0}><ChevronLeft size={14} /></button>
          <span id="page"><span className="roll"><span key={scene.sceneId}>#{scene.sceneId}</span></span> · {index + 1}/{total}</span>
          <button id="next" type="button" aria-label="Cảnh sau" title="Cảnh sau" onClick={onNext} disabled={index >= total - 1}><ChevronRight size={14} /></button>
        </div>
      </div>
      <div className="ov tr">
        <Dropdown
          label="Tuỳ chọn ảnh"
          className="mp"
          trigger={({ open, toggle }) => (
            <button className="mp-tg gb" type="button" aria-haspopup="menu" aria-expanded={open} title="Tuỳ chọn ảnh" onClick={toggle}>
              <ImageIcon size={15} /> <span>Ảnh{images.length ? ` · ${images.length}` : ""}</span> <ChevronDown size={13} />
            </button>
          )}
        >
          {(close) => (
            <>
              <button className="it" type="button" role="menuitem" onClick={() => { onAddImages(); close(); }}><ImagePlus /><span>Thêm ảnh</span></button>
              <button className="it" id="expand" type="button" role="menuitem" disabled={!src} onClick={() => { onZoom(); close(); }}><Maximize2 /><span>Phóng to</span></button>
              <a className={`it${src ? "" : " off"}`} role="menuitem" href={src || undefined} download={stillName(scene.sceneId, src)} onClick={close}><Download /><span>Lưu ảnh</span></a>
              <div className="dd-sep" />
              <button className="it danger remove-still" type="button" role="menuitem" disabled={!src} title="Xóa ảnh này" aria-label="Xóa ảnh này" onClick={() => { onRemoveImage(photo); close(); }}><Trash2 /><span>Xoá ảnh này</span></button>
            </>
          )}
        </Dropdown>
      </div>
      <div className="ov bl">
        <div className="cap" key={scene.sceneId}>
          <h1 id="title">#{scene.sceneId} {scene.cutReason || scene.title}</h1>
          <small id="time" className="mono">{shortTime(span.start)} – {shortTime(span.end)}{span.length ? ` · ${span.length.toFixed(1)}s` : ""}</small>
        </div>
      </div>
      {images.length > 1 ? (
        <div className="ov br gallery">
          <button id="imagePrev" type="button" aria-label="Ảnh trước" onClick={() => setPhoto((photo + images.length - 1) % images.length)}><ChevronLeft size={14} /></button>
          <div id="thumbList">
            {images.map((item, thumb) => (
              <button key={`${thumb}-${item.slice(-24)}`} type="button" className={thumb === photo ? "active" : undefined} aria-label={`Xem ảnh ${thumb + 1}`} aria-current={thumb === photo ? "true" : undefined} onClick={() => setPhoto(thumb)}>
                <img src={item} alt="" />
              </button>
            ))}
          </div>
          <button id="imageNext" type="button" aria-label="Ảnh sau" title="Ảnh sau" onClick={() => setPhoto((photo + 1) % images.length)}><ChevronRight size={14} /></button>
        </div>
      ) : null}
    </div>
  );
}

/* --------------------------- dialogue editor --------------------------- */

export function DialogueCard({
  scene, names, onChange, onNotice, onAi,
}: {
  scene: Scene;
  names: string[];
  onChange: (patch: Partial<Pick<Scene, "source" | "start" | "end" | "timeRange" | "durationSeconds">>) => void;
  onNotice: (text: string) => void;
  /** Gọi Gemini qua server (/api/script/dialogue); trả đúng số dòng đã gửi. */
  onAi?: (action: DialogueAction, lines: { speaker: string; text: string }[]) => Promise<string[]>;
}) {
  const lines = useMemo(() => parseLines(scene.source), [scene.source]);
  const span = sceneSpan(scene);
  const times = lineTimes(lines, span.start, span.length);
  const [focus, setFocus] = useState(0);
  const caret = useRef(0);
  const [spk, setSpk] = useState<number | null>(null);
  const [tcOpen, setTcOpen] = useState(false);
  const spkRef = useDismiss<HTMLDivElement>(spk !== null, () => setSpk(null));
  const tcRef = useDismiss<HTMLDivElement>(tcOpen, () => setTcOpen(false));

  const [ai, setAi] = useState<{ action: DialogueAction; busy: boolean; next?: string[]; error?: string } | null>(null);

  useEffect(() => {
    setFocus(0);
    setSpk(null);
    setTcOpen(false);
    setAi(null);
  }, [scene.sceneId]);

  const runAi = async (action: DialogueAction) => {
    if (!onAi) return;
    const targets = lines.map((line, index) => ({ line, index })).filter(({ line }) => line.kind !== "heading");
    if (!targets.length) return onNotice("Cảnh chưa có lời thoại");
    setAi({ action, busy: true });
    try {
      const out = await onAi(action, targets.map(({ line }) => ({ speaker: line.speaker, text: line.text })));
      const next = lines.map((line) => line.text);
      targets.forEach(({ index }, i) => { next[index] = out[i] ?? next[index]; });
      setAi({ action, busy: false, next });
    } catch (error) {
      setAi({ action, busy: false, error: error instanceof Error ? error.message : String(error) });
    }
  };

  const commit = (next: Line[], message?: string) => {
    const source = serializeLines(next);
    if (source !== scene.source) onChange({ source });
    if (message) onNotice(message);
  };

  const speakers = useMemo(() => {
    const set = new Map<string, string>();
    for (const name of names) set.set(name.toLocaleUpperCase("vi"), name);
    for (const line of lines) if (line.speaker) set.set(line.speaker.toLocaleUpperCase("vi"), displayName(line.speaker));
    return [...set.entries()];
  }, [names, lines]);

  const act = {
    split: () => commit(splitLine(lines, focus, caret.current), "Đã tách dòng"),
    merge: () => commit(mergeLine(lines, focus), "Đã gộp với dòng dưới"),
    add: () => {
      const next = [...lines];
      next.splice(focus + 1, 0, { kind: "action", speaker: "", text: "…" });
      commit(next, "Đã thêm dòng");
    },
    del: () => {
      if (lines.length <= 1) return onNotice("Cảnh cần ít nhất một dòng");
      commit(lines.filter((_, i) => i !== focus), "Đã xoá dòng");
    },
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return;
      const inCue = (event.target as HTMLElement)?.closest?.(".cue");
      if (!inCue) return;
      if (event.shiftKey && event.key.toLowerCase() === "s") { event.preventDefault(); act.split(); }
      if (!event.shiftKey && event.key.toLowerCase() === "j") { event.preventDefault(); act.merge(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const trackCaret = () => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount) caret.current = sel.getRangeAt(0).startOffset;
  };

  return (
    <article className="card dlgc">
      <div className="h">
        <span><MessageSquareText size={15} /> Lời thoại</span>
        <div className="h-r">
          <div className="tcw" ref={tcRef}>
            <button type="button" className="tc-btn mono" title="Chỉnh mốc thời gian" aria-expanded={tcOpen} onClick={() => setTcOpen((v) => !v)}><Clock size={13} /> {shortTime(span.start)} – {shortTime(span.end)}</button>
            {tcOpen ? (
              <div className="tcp open" role="dialog" aria-label="Mốc thời gian cảnh">
                <div className="tcp-w"><span className="tcp-r" style={{ left: "8%", right: "8%" }} /></div>
                {(["start", "end"] as const).map((edge) => (
                  <div className="tcp-row" key={edge}>
                    <span>{edge === "start" ? "Bắt đầu" : "Kết thúc"}</span>
                    <button type="button" aria-label="Lùi" onClick={(event) => onChange(nudgeScene(scene, edge, event.shiftKey ? -1 : -0.1))}>−</button>
                    <b className="mono">{shortTime(edge === "start" ? span.start : span.end)}</b>
                    <button type="button" aria-label="Tới" onClick={(event) => onChange(nudgeScene(scene, edge, event.shiftKey ? 1 : 0.1))}>+</button>
                  </div>
                ))}
                <div className="tcp-f"><span>±0,1 giây · Shift ±1 giây</span><button type="button" onClick={() => setTcOpen(false)}>Xong</button></div>
              </div>
            ) : null}
          </div>
          <Dropdown
            label="Công cụ lời thoại"
            trigger={({ open, toggle }) => <button className="ib sm" type="button" aria-label="Công cụ lời thoại" title="Công cụ lời thoại" aria-expanded={open} onClick={toggle}><Ellipsis size={17} /></button>}
          >
            {(close) => (
              <>
                <button className="it" id="DSP" type="button" role="menuitem" onClick={() => { act.split(); close(); }}><Scissors /><span>Tách dòng tại con trỏ</span><kbd>⌘⇧S</kbd></button>
                <button className="it" id="DMG" type="button" role="menuitem" disabled={focus >= lines.length - 1} onClick={() => { act.merge(); close(); }}><Combine /><span>Gộp với dòng dưới</span><kbd>⌘J</kbd></button>
                <button className="it" id="DAD" type="button" role="menuitem" onClick={() => { act.add(); close(); }}><Plus /><span>Thêm dòng</span></button>
                <div className="dd-sep" />
                <button className="it aiop" id="DPOL" type="button" role="menuitem" disabled={!onAi || Boolean(ai?.busy)} title="Gemini viết lại cho tự nhiên (miễn phí), xem trước rồi mới áp dụng" onClick={() => { void runAi("polish"); close(); }}><WandSparkles /><span>Viết lại tự nhiên hơn</span></button>
                <button className="it aiop" id="DTRN" type="button" role="menuitem" disabled={!onAi || Boolean(ai?.busy)} title="Gemini dịch sang tiếng Anh (miễn phí), xem trước rồi mới áp dụng" onClick={() => { void runAi("translate"); close(); }}><Languages /><span>Dịch sang tiếng Anh</span></button>
                <div className="dd-sep" />
                <button className="it danger" id="DDL" type="button" role="menuitem" onClick={() => { act.del(); close(); }}><Trash2 /><span>Xoá dòng</span></button>
              </>
            )}
          </Dropdown>
        </div>
      </div>
      <div className="dlg" id="speech">
        {lines.map((line, i) => (
          <div key={`${scene.sceneId}-${i}-${line.speaker}-${line.text}`} className={`cue ${line.kind}${i === focus ? " on" : ""}`} style={{ ["--i" as string]: i }}>
            <div className="cue-h">
              {line.kind === "heading" ? (
                <span className="kind">Tiêu đề cảnh</span>
              ) : (
                <div className="spkw" ref={spk === i ? spkRef : undefined}>
                  <button type="button" className="spk" title="Đổi người nói" onClick={() => { setFocus(i); setSpk(spk === i ? null : i); }}>
                    <span className="av" style={{ ["--c" as string]: line.speaker ? speakerColor(line.speaker) : "var(--ink3)" }}>{line.speaker ? displayName(line.speaker)[0] : "•"}</span>
                    <span>{line.speaker ? displayName(line.speaker) : "Mô tả"}</span>
                  </button>
                  {spk === i ? (
                    <div className="dd open fl" role="menu" aria-label="Người nói">
                      <div className="dd-cap">Người nói</div>
                      {speakers.map(([key, name]) => (
                        <button key={key} className="it" type="button" role="menuitem" onClick={() => { commit(setSpeaker(lines, i, key)); setSpk(null); }}>
                          <span className="av" style={{ ["--c" as string]: speakerColor(key) }}>{name[0]}</span><span>{name}</span>{line.speaker.toLocaleUpperCase("vi") === key ? <Check className="ok" /> : null}
                        </button>
                      ))}
                      <div className="dd-sep" />
                      <button className="it" type="button" role="menuitem" onClick={() => { commit(setSpeaker(lines, i, null)); setSpk(null); }}><span className="av" style={{ ["--c" as string]: "var(--ink3)" }}>•</span><span>Mô tả / hành động</span></button>
                    </div>
                  ) : null}
                </div>
              )}
              <span className="t mono">{shortTime(times[i] ?? span.start)}</span>
            </div>
            <p
              contentEditable
              suppressContentEditableWarning
              spellCheck={false}
              role="textbox"
              aria-label={`Dòng ${i + 1}`}
              onFocus={() => setFocus(i)}
              onKeyUp={trackCaret}
              onMouseUp={trackCaret}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  (event.target as HTMLElement).blur();
                }
                if (event.key === "Escape") {
                  (event.target as HTMLElement).textContent = line.text;
                  (event.target as HTMLElement).blur();
                }
              }}
              onBlur={(event) => {
                const text = (event.currentTarget.textContent || "").replace(/\s+/g, " ").trim();
                if (text === line.text) return;
                commit(lines.map((row, j) => (j === i ? { ...row, text } : row)), text ? "Đã sửa lời thoại" : "Đã xoá dòng trống");
              }}
            >
              {line.text}
            </p>
          </div>
        ))}
      </div>
      {ai ? (
        <div className="dlg-ai" role="group" aria-label="Xem trước lời thoại AI" data-testid="dialogue-ai">
          <b>{ai.action === "polish" ? "Viết lại tự nhiên hơn" : "Dịch sang tiếng Anh"}</b>
          {ai.busy ? <span className="muted">Gemini đang viết…</span> : null}
          {ai.error ? <span className="err">{ai.error}</span> : null}
          {ai.next ? (
            <ol>
              {ai.next.map((text, i) => (lines[i]?.kind === "heading" ? null : (
                <li key={i}><s>{lines[i]?.text}</s><span>{text}</span></li>
              )))}
            </ol>
          ) : null}
          <div className="row-b">
            {ai.next ? <button type="button" className="ai sm" onClick={() => { commit(lines.map((line, i) => ({ ...line, text: ai.next![i] ?? line.text })), "Đã áp dụng lời thoại mới"); setAi(null); }}>Áp dụng</button> : null}
            <button type="button" className="gbtn" disabled={ai.busy} onClick={() => setAi(null)}>Huỷ</button>
          </div>
        </div>
      ) : null}
      <span className="hint">Bấm để sửa · Enter lưu · ⋯ để tách / gộp / AI viết lại · dịch</span>
    </article>
  );
}

/* ------------------------------ prompt ------------------------------ */

export function PromptCard({
  sceneId, prompt, result, running, busyAll, saveState, savedLabel, styleId, onStyle, onPrompt, onRewrite, onCopy, onSave, onSaveNext, onClear, canNext,
}: {
  sceneId: string;
  prompt: string;
  result?: SceneResult;
  running: boolean;
  busyAll: boolean;
  saveState: string;
  savedLabel: string;
  styleId: string;
  onStyle: (id: string) => void;
  onPrompt: (value: string) => void;
  onRewrite: () => void;
  onCopy: () => void;
  onSave: () => void;
  onSaveNext: () => void;
  onClear: () => void;
  canNext: boolean;
}) {
  const [flash, setFlash] = useState(false);
  const was = useRef(running);
  useEffect(() => {
    if (was.current && !running) {
      setFlash(true);
      const timer = window.setTimeout(() => setFlash(false), 1600);
      was.current = running;
      return () => window.clearTimeout(timer);
    }
    was.current = running;
  }, [running]);
  const state = running ? "busy" : flash ? "done" : "idle";
  const warn = result?.rejections?.length ? result.rejections : [];
  return (
    <article className={`card pc${running ? " think" : ""}`}>
      <div className="h">
        <span>
          <i className="orb" aria-hidden="true" />Prompt hình ảnh
          <em className={`st${running ? " think" : ""}`}>
            <b className="sa saved" data-state={saveState} role="status">{savedLabel}</b>
            <b className="sb">AI đang viết…</b>
          </em>
        </span>
        <div className="h-r">
          <label className="stsel" title="Phong cách">
            <select id="style" aria-label="Phong cách" value={styleId} onChange={(event) => onStyle(event.target.value)}>
              {STYLES.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
            <ChevronDown size={13} />
          </label>
          <div className="split" data-state={state}>
            <button className="sp-main" id="rewrite" type="button" title="Viết lại prompt cảnh này" disabled={busyAll} onClick={onRewrite}>
              <span className="sp-ic">{state === "done" ? <Check size={15} /> : <Sparkles size={15} />}</span>
              <span className="sp-labs"><span>AI viết lại</span><span>Đang viết…</span><span>Đã viết lại</span></span>
              <i className="sp-bar" />
            </button>
            <Dropdown
              label="Thao tác prompt"
              trigger={({ open, toggle }) => <button className="sp-car" type="button" aria-label="Thêm thao tác" title="Thêm thao tác" aria-haspopup="menu" aria-expanded={open} onClick={toggle}><ChevronDown size={15} /></button>}
            >
              {(close) => (
                <>
                  <button className="it" id="copy" type="button" role="menuitem" onClick={() => { onCopy(); close(); }}><Copy /><span>Sao chép prompt</span></button>
                  <button className="it" id="save" type="button" role="menuitem" title="Lưu (Ctrl+S)" onClick={() => { onSave(); close(); }}><Check /><span>Lưu</span><kbd>⌘S</kbd></button>
                  <button className="it" type="button" role="menuitem" disabled={!canNext} onClick={() => { onSaveNext(); close(); }}><ArrowRight /><span>Lưu &amp; cảnh tiếp</span><kbd>⌘↵</kbd></button>
                  <div className="dd-sep" />
                  <button className="it danger" id="clear" type="button" role="menuitem" title="Xóa nội dung prompt" onClick={() => { onClear(); close(); }}><Trash2 /><span>Xoá nội dung</span></button>
                </>
              )}
            </Dropdown>
          </div>
        </div>
      </div>
      <div className="pbody">
        <textarea
          id="prompt"
          spellCheck={false}
          placeholder="Cảnh này chưa có prompt. Bấm “AI viết lại” để tạo từ lời thoại."
          value={prompt}
          onChange={(event) => onPrompt(event.target.value)}
          onKeyDown={(event) => {
            if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
              event.preventDefault();
              onSaveNext();
            }
          }}
        />
        <div className="shim" aria-hidden="true"><i /><i /><i /></div>
      </div>
      {isMockResult(result) && prompt.trim() ? (
        <p className="mock-note" role="note" data-testid="mock-note">
          Đây là prompt <b>mô phỏng</b>: câu mẫu cố định để thử giao diện, không đọc lời thoại. Bấm “AI viết lại” (hoặc “Viết prompt cho tất cả”) để tạo prompt thật. Không dùng để tạo ảnh.
        </p>
      ) : null}
      <div className="pfoot">
        <span className="mono">{prompt.length.toLocaleString("vi-VN")} ký tự</span>
        {isMockResult(result) ? <span className="mono mock-tag" data-testid="mock-badge">MÔ PHỎNG · không phải prompt thật</span> : result?.model ? <span className="mono">{result.lane} · {result.model}</span> : <span className="mono">#{sceneId}</span>}
        {warn.length ? <span className="warn" title={warn.map((item) => item.detail).join("\n")}>{warn.length} cảnh báo</span> : null}
      </div>
    </article>
  );
}
