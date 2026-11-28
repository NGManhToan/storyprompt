import { memo, useEffect, useRef, useState } from "react";
import { CheckCheck, Copy, Download, Ellipsis, Film, ImagePlus, Image as ImageIcon, Sparkles, Square } from "lucide-react";
import { isMockResult } from "../../core/pipeline.js";
import type { Scene, SceneResult } from "../../core/types.js";
import { Dropdown } from "./Menu.js";
import { ProgressRing } from "./Ring.js";
import { sceneProgress } from "./dialogue.js";

/** Ảnh Flow thật của một cảnh (ảnh đầu tiên + trạng thái job). */
export type FlowTile = { url?: string; download?: string; downloadName?: string; status?: string; count: number; error?: string };

const FLOW_STATE: Record<string, string> = { pending: "Chờ Flow", running: "Flow đang vẽ", done: "Ảnh Flow", failed: "Flow lỗi", skipped: "Bỏ qua" };

const FIRST_TILES = 48;
const MORE_TILES = 48;

type TileHandlers = { onOpen: (id: string) => void; onAddImage: (id: string) => void; onCopyPrompt: (id: string) => void };

type TileProps = {
  index: number;
  sceneId: string;
  title: string;
  status?: string;
  prompt: string;
  mock: boolean;
  pct: number;
  img?: string;
  flowStatus?: string;
  flowCount: number;
  flowError?: string;
  flowDownload?: string;
  flowDownloadName?: string;
  selected: boolean;
  handlers: { current: TileHandlers };
};

/** Một ô ảnh. Chỉ vẽ lại khi dữ liệu của chính ô đổi (server trả lại cả danh sách mỗi lần hỏi trạng thái). */
const Tile = memo(function Tile({ index: i, sceneId, title, status, prompt, mock, pct, img, flowStatus, flowCount, flowError, flowDownload, flowDownloadName, selected, handlers }: TileProps) {
  const bad = status === "failed" || status === "rejected" || status === "missing";
  const state = status === "running" ? "run" : pct === 100 ? "done" : bad ? "bad" : "wait";
  return (
    <div className={`tile ${state}${selected ? " sel" : ""}`} style={{ ["--i" as string]: Math.min(i, 24) }}>
      <button type="button" className="tile-hit" aria-label={`Mở cảnh ${sceneId}`} onClick={() => handlers.current.onOpen(sceneId)}>
        <div className="tw">
          {img ? <img src={img} alt="" loading="lazy" decoding="async" /> : (
            <div className="tph">
              {prompt ? <p>{prompt}</p> : <ImageIcon strokeWidth={1.4} />}
            </div>
          )}
          {state === "run" || flowStatus === "running" ? <div className="tshim" /> : null}
          {mock ? <span className="mbadge" data-testid="tile-mock" title="Prompt mô phỏng: câu mẫu, không đọc lời thoại">Mô phỏng</span> : null}
          {flowStatus ? <span className={`fbadge ${flowStatus}`} data-testid="tile-flow" title={flowError || undefined}>{FLOW_STATE[flowStatus] ?? flowStatus}{flowCount > 1 ? ` · ${flowCount}` : ""}</span> : null}
        </div>
      </button>
      <span className="no mono">{String(i + 1).padStart(2, "0")}</span>
      <div className="pp" title={state === "done" ? "Prompt xong" : state === "run" ? "Đang viết prompt" : bad ? "Cần kiểm tra" : "Chưa có prompt"}>
        {state === "done" ? <CheckCheck size={14} /> : <ProgressRing pct={pct} size={26} stroke={2.6} className={state} />}
        {state === "run" ? <span className="mono">{pct}%</span> : null}
      </div>
      <div className="tb">
        <b>{title}</b>
        <span className="tacts">
          <button type="button" title="Sao chép prompt" aria-label="Sao chép prompt" disabled={!prompt} onClick={() => handlers.current.onCopyPrompt(sceneId)}><Copy size={13} /></button>
          {flowDownload ? <a href={flowDownload} download={flowDownloadName || true} title={`Tải ảnh Flow${flowDownloadName ? ` (${flowDownloadName})` : ""}`} aria-label="Tải ảnh Flow"><Download size={13} /></a> : null}
          <button type="button" title="Thêm ảnh" aria-label="Thêm ảnh" onClick={() => handlers.current.onAddImage(sceneId)}><ImagePlus size={13} /></button>
        </span>
      </div>
    </div>
  );
});

export function Step3({
  scenes, results, stills, runningSince, now, running, selectedId, onOpen, onAddImage, onCopyPrompt, onRun, onStop, onExport,
  flowFor, flowLabel, flowBusy, onFlow, zipUrl,
}: {
  scenes: Scene[];
  results: SceneResult[];
  stills: Record<string, string[]>;
  runningSince: Record<string, number>;
  now: number;
  running: boolean;
  selectedId?: string;
  onOpen: (id: string) => void;
  onAddImage: (id: string) => void;
  onCopyPrompt: (id: string) => void;
  onRun: () => void;
  onStop: () => void;
  onExport: (kind: "copy" | "flow" | "numbered" | "csv" | "json") => void;
  flowFor?: (sceneId: string) => FlowTile | null;
  flowLabel?: string;
  flowBusy?: boolean;
  onFlow?: () => void;
  zipUrl?: string;
}) {
  const byId = new Map(results.map((row) => [row.sceneId, row]));
  // Hàm bấm đổi mỗi lần App vẽ lại; giữ trong ref để ô ảnh (memo) không vẽ lại cả 176 ô khi chỉ một ô đổi.
  const handlers = useRef<TileHandlers>({ onOpen, onAddImage, onCopyPrompt });
  handlers.current = { onOpen, onAddImage, onCopyPrompt };
  // Mở bước 3 với 176 cảnh: vẽ 48 ô đầu ngay, phần còn lại thêm dần từng nhóm để cú bấm không bị khựng.
  const [limit, setLimit] = useState(() => Math.min(scenes.length, FIRST_TILES));
  useEffect(() => {
    if (limit >= scenes.length) return;
    const timer = window.setTimeout(() => setLimit((value) => Math.min(scenes.length, value + MORE_TILES)), 16);
    return () => window.clearTimeout(timer);
  }, [limit, scenes.length]);
  const ready = results.filter((row) => row.status === "accepted" || row.status === "edited").length;
  const withImg = scenes.filter((scene) => stills[scene.sceneId]?.length || flowFor?.(scene.sceneId)?.url).length;
  return (
    <div className="card g3">
      <div className="h">
        <span><Film size={15} /> Google Flow
          <em className={`st${running ? " think" : ""}`}><b className="sa">{ready}/{scenes.length} prompt · {withImg} ảnh</b><b className="sb">Đang viết prompt… {ready}/{scenes.length}</b></em>
        </span>
        <div className="h-r">
          {running ? (
            <button className="gbtn danger" type="button" onClick={onStop}><Square size={13} /> Dừng</button>
          ) : (
            <button className="ai sm" type="button" disabled={ready === scenes.length} onClick={onRun}><Sparkles size={14} /> {ready ? "Viết prompt còn thiếu" : "Viết prompt cho tất cả"}</button>
          )}
          {onFlow ? (
            <button className={`gbtn${flowBusy ? " live" : ""}`} type="button" data-testid="g3-flow" title="Tạo ảnh một chạm bằng Google Flow (chạy nền, có ảnh nhân vật)" onClick={onFlow}><ImagePlus size={13} /> {flowLabel || "Tạo ảnh"}</button>
          ) : null}
          {zipUrl ? <a className="gbtn" href={zipUrl} download data-testid="g3-zip" title="Tải tất cả ảnh Flow (zip)"><Download size={13} /> Zip</a> : null}
          <Dropdown
            label="Tuỳ chọn Flow"
            trigger={({ open, toggle }) => <button className="ib sm" type="button" aria-label="Tuỳ chọn Flow" title="Tuỳ chọn Flow" aria-expanded={open} onClick={toggle}><Ellipsis size={17} /></button>}
          >
            {(close) => (
              <>
                <button className="it" type="button" role="menuitem" disabled={!ready} onClick={() => { onExport("flow"); close(); }}><Download /><span>Tải gói Flow (.json)</span></button>
                <button className="it" type="button" role="menuitem" disabled={!ready} onClick={() => { onExport("copy"); close(); }}><Copy /><span>Sao chép tất cả prompt</span></button>
                <button className="it" type="button" role="menuitem" disabled={!ready} onClick={() => { onExport("numbered"); close(); }}><Download /><span>TXT đánh số</span></button>
                <button className="it" type="button" role="menuitem" disabled={!ready} onClick={() => { onExport("csv"); close(); }}><Download /><span>CSV</span></button>
              </>
            )}
          </Dropdown>
        </div>
      </div>
      <div className="grid">
        {scenes.slice(0, limit).map((scene, i) => {
          const row = byId.get(scene.sceneId);
          const flow = flowFor?.(scene.sceneId) ?? null;
          const pct = sceneProgress(row?.status, runningSince[scene.sceneId] ? now - runningSince[scene.sceneId] : 0);
          return (
            <Tile
              key={scene.sceneId}
              index={i}
              sceneId={scene.sceneId}
              title={scene.cutReason || scene.title}
              status={row?.status}
              prompt={row?.prompt ?? ""}
              mock={isMockResult(row) && Boolean(row?.prompt)}
              pct={pct}
              img={flow?.url ?? stills[scene.sceneId]?.[0]}
              flowStatus={flow?.status}
              flowCount={flow?.count ?? 0}
              flowError={flow?.error}
              flowDownload={flow?.download}
              flowDownloadName={flow?.downloadName}
              selected={scene.sceneId === selectedId}
              handlers={handlers}
            />
          );
        })}
      </div>
    </div>
  );
}
