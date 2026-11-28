import { useEffect, useMemo, useRef, useState } from "react";
import { FileText, Image as ImageIcon, PenLine, Sparkles } from "lucide-react";
import { ProgressRing } from "./Ring.js";

export type ImportJob = {
  id: number;
  name: string;
  lines: { tc: string; text: string }[];
};

export const reducedMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

function FileGlyph({ ext = "SRT" }: { ext?: string }) {
  return (
    <div className="dz-ic" aria-hidden="true">
      <FileText strokeWidth={1.6} />
      <span className="ext">{ext}</span>
      <Sparkles className="spk1" strokeWidth={2} />
      <Sparkles className="spk2" strokeWidth={2} />
    </div>
  );
}

/**
 * Dự án trống: đúng 2 lựa chọn ngang nhau, "Nhập file SRT" và "Viết kịch bản" (tự gõ/dán, có "AI viết giúp" bên trong).
 * Vẫn thả file .srt/.txt vào cả cửa sổ được.
 */
export function DropZone({ errorKey, onPick, onWrite, hint }: { errorKey: number; onPick: () => void; onWrite: () => void; hint?: string }) {
  const [shake, setShake] = useState(false);
  useEffect(() => {
    if (!errorKey) return;
    setShake(true);
    const timer = window.setTimeout(() => setShake(false), 900);
    return () => window.clearTimeout(timer);
  }, [errorKey]);
  return (
    <div className={`drop dz dz2${shake ? " err" : ""}`} data-testid="dropzone">
      <div className="dz-glow" aria-hidden="true" />
      <h2>Bắt đầu dự án</h2>
      <p className="dz-sub">Nhập phụ đề có sẵn hoặc tự viết kịch bản. Mỗi cảnh sẽ có một prompt tiếng Anh cho Google Flow.</p>
      <div className="dz-choices">
        <button className="dz-choice" type="button" onClick={onPick} data-testid="dz-import">
          <FileText strokeWidth={1.6} aria-hidden="true" />
          <b>Nhập file SRT</b>
          <small>Chọn file .srt hoặc .txt, hay thả file vào đây</small>
        </button>
        <button className="dz-choice" type="button" onClick={onWrite} data-testid="dz-write">
          <PenLine strokeWidth={1.6} aria-hidden="true" />
          <b>Viết kịch bản</b>
          <small>Gõ hoặc dán kịch bản, có AI viết giúp</small>
        </button>
      </div>
      {hint ? <p className="dz-hint">{hint}</p> : null}
    </div>
  );
}

/** Full-window drag overlay with a magnetic centre and spinning border. */
export function DragOverlay({ kind, x, y }: { kind: "srt" | "image" | "bad" | null; x: number; y: number }) {
  const w = typeof window !== "undefined" ? window.innerWidth : 1;
  const h = typeof window !== "undefined" ? window.innerHeight : 1;
  const mx = kind ? (x - w / 2) * 0.06 : 0;
  const my = kind ? (y - h / 2) * 0.06 : 0;
  return (
    <>
      <div className={`dov${kind ? " on" : ""}${kind === "bad" ? " bad" : ""}`} aria-hidden={!kind}>
        <div className="dov-f" />
        <span className="dov-ring" />
        <span className="dov-ring r2" />
        <span className="dov-ring r3" />
        <div className="dov-c" style={{ transform: `translate(${mx}px, ${my}px)` }}>
          {kind === "image" ? <div className="dz-ic" aria-hidden="true"><ImageIcon strokeWidth={1.6} /></div> : <FileGlyph />}
          <p>{kind === "image" ? "Thả để thêm ảnh cho cảnh này" : kind === "bad" ? "File này không nhận được" : "Thả để nhập phụ đề"}</p>
          <small>Nhận .srt, .txt{kind === "image" ? " hoặc ảnh" : ""}</small>
        </div>
      </div>
      <div className={`gh${kind ? " on" : ""}`} style={{ transform: `translate(${x + 16}px, ${y + 18}px)` }} aria-hidden="true">
        <i>{kind === "image" ? "IMG" : "FILE"}</i>1 tệp
      </div>
    </>
  );
}

/**
 * Parse animation: chip shrinks + dissolves (349), lines stream in with
 * timecodes like a self-typing terminal (229), ring (082) + rolling count (098).
 * The real parse already ran; this only reveals it.
 */
export function ParsePanel({ job, sceneCount, onDone }: { job: ImportJob; sceneCount: number; onDone: () => void }) {
  const n = job.lines.length;
  const total = useMemo(() => Math.min(2300, Math.max(1100, n * 55)), [n]);
  const [stage, setStage] = useState<"chip" | "stream" | "out">("chip");
  const [k, setK] = useState(0);
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    if (reducedMotion()) {
      done.current();
      return;
    }
    const timers: number[] = [];
    timers.push(window.setTimeout(() => setStage("stream"), 750));
    const start = performance.now() + 750;
    let raf = 0;
    const step = (now: number) => {
      const t = Math.max(0, Math.min(1, (now - start) / total));
      setK(Math.round(n * (1 - Math.pow(1 - t, 1.6))));
      if (t < 1) raf = requestAnimationFrame(step);
      else {
        timers.push(window.setTimeout(() => setStage("out"), 280));
        timers.push(window.setTimeout(() => done.current(), 620));
      }
    };
    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      timers.forEach((timer) => window.clearTimeout(timer));
    };
  }, [job.id, n, total]);

  const pct = n ? Math.round((k / n) * 100) : 100;
  const count = Math.round((sceneCount || 0) * (n ? k / n : 1));
  const shown = job.lines.slice(Math.max(0, k - 9), k);
  const particles = useMemo(
    () => Array.from({ length: 22 }, (_, i) => ({ dx: Math.cos(i * 2.4) * (60 + (i * 37) % 90), dy: Math.sin(i * 2.4) * (40 + (i * 53) % 70), d: (i % 7) * 30 })),
    [],
  );

  return (
    <div className="imp" role="status" aria-live="polite">
      <div className={`fchip${stage !== "chip" ? " gone" : ""}`}>
        <i>{/\.txt$/i.test(job.name) ? "TXT" : "SRT"}</i>
        <span>{job.name}</span>
        <span className="pfx" aria-hidden="true">
          {particles.map((p, i) => <b key={i} style={{ ["--dx" as string]: `${p.dx}px`, ["--dy" as string]: `${p.dy}px`, animationDelay: `${p.d}ms` }} />)}
        </span>
      </div>
      <div className={`ppn${stage === "stream" ? " on" : ""}${stage === "out" ? " out" : ""}`}>
        <div className="pp-h">
          <div className="pp-ring"><ProgressRing pct={pct} size={44} stroke={3.5} /></div>
          <div className="pp-cnt"><span className="mono">{count}</span><em>cảnh</em></div>
          <div className="pp-fn"><b className="mono">{job.name}</b><small>{k} / {n} dòng</small></div>
        </div>
        <div className="log">
          {shown.map((line, i) => (
            <div className="ln" key={`${k - shown.length + i}`}>
              <span className="no mono">{k - shown.length + i + 1}</span>
              <span className="tc mono">{line.tc}</span>
              <span className="tx">{line.text}</span>
            </div>
          ))}
        </div>
        <div className="pp-st"><span>{pct < 100 ? "Đang đọc phụ đề…" : "Đang dựng cảnh…"}</span><span className="mono">UTF-8 · {/\.txt$/i.test(job.name) ? "TXT" : "SRT"}</span></div>
      </div>
    </div>
  );
}
