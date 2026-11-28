import { useEffect, useMemo, useRef, useState } from "react";
import { FileText, Image as ImageIcon, Sparkles } from "lucide-react";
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

/** Empty state drop zone (lucianlabs 032 dash march + 432 file upload + 090 error jig). */
export function DropZone({ errorKey, onPick, onSample, hint, onScript }: { errorKey: number; onPick: () => void; onSample: () => void; hint?: string; onScript?: () => void }) {
  const [shake, setShake] = useState(false);
  useEffect(() => {
    if (!errorKey) return;
    setShake(true);
    const timer = window.setTimeout(() => setShake(false), 900);
    return () => window.clearTimeout(timer);
  }, [errorKey]);
  return (
    <div className={`drop dz${shake ? " err" : ""}`} data-testid="dropzone">
      <div className="dz-glow" aria-hidden="true" />
      <div className="dz-card" aria-hidden="true" />
      <svg className="dz-dash" aria-hidden="true" preserveAspectRatio="none">
        <defs>
          <linearGradient id="dzg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#8A6CFF" />
            <stop offset=".5" stopColor="#3DA2FF" />
            <stop offset="1" stopColor="#3FE0B5" />
          </linearGradient>
        </defs>
        <rect x="1" y="1" rx="22" ry="22" />
      </svg>
      <FileGlyph />
      <h2>Thả file .srt vào đây</h2>
      <p className="dz-sub">Mỗi cảnh sẽ có một prompt tiếng Anh cho Google Flow. Nhận cả .txt.</p>
      <div className="dz-act">
        <button className="dz-pick" type="button" onClick={onPick}>hoặc chọn file</button>
        <kbd>⌘O</kbd>
      </div>
      <button className="dz-sample" type="button" onClick={onSample}><Sparkles size={14} /> Thử với file mẫu</button>
      {onScript ? <button className="dz-script linkish" type="button" data-testid="dz-script" onClick={onScript}>Chưa có SRT? Viết kịch bản bằng AI</button> : null}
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
