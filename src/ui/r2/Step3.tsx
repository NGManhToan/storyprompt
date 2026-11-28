import { CheckCheck, Copy, Download, Ellipsis, Film, ImagePlus, Image as ImageIcon, Sparkles, Square } from "lucide-react";
import { isMockResult } from "../../core/pipeline.js";
import type { Scene, SceneResult } from "../../core/types.js";
import { Dropdown } from "./Menu.js";
import { ProgressRing } from "./Ring.js";
import { sceneProgress } from "./dialogue.js";

/** Ảnh Flow thật của một cảnh (ảnh đầu tiên + trạng thái job). */
export type FlowTile = { url?: string; download?: string; status?: string; count: number; error?: string };

const FLOW_STATE: Record<string, string> = { pending: "Chờ Flow", running: "Flow đang vẽ", done: "Ảnh Flow", failed: "Flow lỗi", skipped: "Bỏ qua" };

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
        {scenes.map((scene, i) => {
          const row = byId.get(scene.sceneId);
          const flow = flowFor?.(scene.sceneId) ?? null;
          const img = flow?.url ?? stills[scene.sceneId]?.[0];
          const pct = sceneProgress(row?.status, runningSince[scene.sceneId] ? now - runningSince[scene.sceneId] : 0);
          const bad = row?.status === "failed" || row?.status === "rejected" || row?.status === "missing";
          const state = row?.status === "running" ? "run" : pct === 100 ? "done" : bad ? "bad" : "wait";
          return (
            <div key={scene.sceneId} className={`tile ${state}${scene.sceneId === selectedId ? " sel" : ""}`} style={{ ["--i" as string]: Math.min(i, 24) }}>
              <button type="button" className="tile-hit" aria-label={`Mở cảnh ${scene.sceneId}`} onClick={() => onOpen(scene.sceneId)}>
                <div className="tw">
                  {img ? <img src={img} alt="" loading="lazy" /> : (
                    <div className="tph">
                      {row?.prompt ? <p>{row.prompt}</p> : <ImageIcon strokeWidth={1.4} />}
                    </div>
                  )}
                  {state === "run" || flow?.status === "running" ? <div className="tshim" /> : null}
                  {isMockResult(row) && row?.prompt ? <span className="mbadge" data-testid="tile-mock" title="Prompt mô phỏng: câu mẫu, không đọc lời thoại">Mô phỏng</span> : null}
                  {flow?.status ? <span className={`fbadge ${flow.status}`} data-testid="tile-flow" title={flow.error || undefined}>{FLOW_STATE[flow.status] ?? flow.status}{flow.count > 1 ? ` · ${flow.count}` : ""}</span> : null}
                </div>
              </button>
              <span className="no mono">{String(i + 1).padStart(2, "0")}</span>
              <div className="pp" title={state === "done" ? "Prompt xong" : state === "run" ? "Đang viết prompt" : bad ? "Cần kiểm tra" : "Chưa có prompt"}>
                {state === "done" ? <CheckCheck size={14} /> : <ProgressRing pct={pct} size={26} stroke={2.6} className={state} />}
                {state === "run" ? <span className="mono">{pct}%</span> : null}
              </div>
              <div className="tb">
                <b>{scene.cutReason || scene.title}</b>
                <span className="tacts">
                  <button type="button" title="Sao chép prompt" aria-label="Sao chép prompt" disabled={!row?.prompt} onClick={() => onCopyPrompt(scene.sceneId)}><Copy size={13} /></button>
                  {flow?.download ? <a href={flow.download} download title="Tải ảnh Flow" aria-label="Tải ảnh Flow"><Download size={13} /></a> : null}
                  <button type="button" title="Thêm ảnh" aria-label="Thêm ảnh" onClick={() => onAddImage(scene.sceneId)}><ImagePlus size={13} /></button>
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
