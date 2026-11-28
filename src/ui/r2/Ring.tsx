import type { Stage } from "./dialogue.js";

const STAGE_TITLE = ["Kịch bản", "Prompt", "Ảnh"];
const STAGE_LABEL: Record<Stage, string> = { done: "xong", wait: "chưa có", warn: "cần kiểm tra", run: "đang viết" };

/** Three-arc status ring: script, prompt, image. */
export function StageRing({ stages, size = 22 }: { stages: Stage[]; size?: number }) {
  const r = 8;
  const c = 2 * Math.PI * r;
  const seg = c / 3;
  const gap = 3.2;
  const title = stages.map((stage, i) => `${STAGE_TITLE[i]}: ${STAGE_LABEL[stage]}`).join(" · ");
  return (
    <svg className="sring" width={size} height={size} viewBox="0 0 22 22" role="img" aria-label={title}>
      <title>{title}</title>
      {stages.map((stage, i) => (
        <circle
          key={i}
          className={`arc ${stage}`}
          cx="11"
          cy="11"
          r={r}
          fill="none"
          strokeWidth="2.6"
          strokeDasharray={`${seg - gap} ${c - seg + gap}`}
          strokeDashoffset={-(i * seg) + c / 4}
          style={{ ["--i" as string]: i }}
        />
      ))}
    </svg>
  );
}

/** Circular progress (lucianlabs 082). */
export function ProgressRing({ pct, size = 40, stroke = 3, className = "" }: { pct: number; size?: number; stroke?: number; className?: string }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <svg className={`pring ${className}`} width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className="bg" />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        strokeWidth={stroke}
        className="fg"
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - Math.max(0, Math.min(100, pct)) / 100)}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
    </svg>
  );
}
