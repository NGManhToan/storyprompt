import { useState } from "react";
import { Layers } from "lucide-react";
import type { ShotCount, ShotResult } from "../core/script/shots.js";
import type { useStudio } from "./useStudio.js";

type Studio = ReturnType<typeof useStudio>;
const BATCH = 8;

/**
 * Phân cảnh 2–4 shot: tạo shot bằng Gemini (miễn phí), cho xem trước + cảnh báo theo quy tắc Prompt Ảnh @You,
 * chỉ lưu khi bấm Áp dụng; luôn hiện số ảnh Flow sẽ tăng thêm và hỏi xác nhận.
 */
export function ShotsEditor({ studio, sceneIds, initialCount = "auto", onApplied }: { studio: Studio; sceneIds: string[]; initialCount?: ShotCount; onApplied?: (note: string) => void }) {
  const [count, setCount] = useState<ShotCount>(initialCount);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [results, setResults] = useState<ShotResult[]>([]);
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [confirming, setConfirming] = useState(false);
  const [done, setDone] = useState("");
  const [stats, setStats] = useState<{ ms: number; model: string } | null>(null);

  const usable = sceneIds.filter((id) => studio.scenes.some((scene) => scene.sceneId === id));

  async function generate() {
    setBusy(true);
    setError("");
    setResults([]);
    setDone("");
    const started = Date.now();
    const all: ShotResult[] = [];
    let model = "";
    try {
      for (let index = 0; index < usable.length; index += BATCH) {
        const ids = usable.slice(index, index + BATCH);
        setProgress(`Đang phân cảnh ${Math.min(index + BATCH, usable.length)}/${usable.length} cảnh…`);
        const tasks = ids.map((id) => {
          const scene = studio.scenes.find((item) => item.sceneId === id)!;
          const row = studio.results.find((item) => item.sceneId === id);
          return { scene: { sceneId: scene.sceneId, title: scene.title, source: scene.source }, prompt: row?.prompt ?? "", visibleCast: row?.visibleCast ?? [], environment: row?.environment ?? "" };
        });
        const response = await fetch("/api/script/shots", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ tasks, count, knownNames: studio.knownNames, protagonist: studio.settings.protagonist || "You", keys: studio.jobKeys(), settings: studio.jobSettings() }),
        });
        const body = (await response.json().catch(() => ({}))) as { results?: ShotResult[]; stats?: { model: string }; error?: string };
        if (!response.ok || !body.results) throw new Error(body.error || `Lỗi ${response.status}`);
        model = body.stats?.model ?? model;
        all.push(...body.results);
        setResults([...all]);
      }
      setPicked(Object.fromEntries(all.map((row) => [row.sceneId, row.shots.length >= 2])));
      setStats({ ms: Date.now() - started, model });
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setBusy(false);
      setProgress("");
    }
  }

  const chosen = results.filter((row) => picked[row.sceneId] && row.shots.length >= 2);
  const currentImages = chosen.reduce((sum, row) => sum + (studio.results.find((item) => item.sceneId === row.sceneId)?.shots?.length || 1), 0);
  const nextImages = chosen.reduce((sum, row) => sum + row.shots.length, 0);

  async function apply() {
    const map = Object.fromEntries(chosen.map((row) => [row.sceneId, row.shots.map((shot) => ({ prompt: shot.prompt, visibleCast: shot.visibleCast, cameraAngle: shot.cameraAngle }))]));
    const ok = await studio.applyShots(map);
    setConfirming(false);
    const note = ok ? `Đã lưu phân cảnh ${chosen.length} cảnh: khi tạo ảnh sẽ ra ${nextImages} ảnh thay vì ${currentImages}.` : "Không lưu được.";
    setDone(note);
    onApplied?.(note);
  }

  return (
    <div className="shots-editor" data-testid="shots-editor">
      <div className="card-actions">
        <label className="shots-count">
          Số shot mỗi cảnh
          <select value={String(count)} disabled={busy} onChange={(event) => setCount(event.target.value === "auto" ? "auto" : (Number(event.target.value) as 2 | 3 | 4))} aria-label="Số shot mỗi cảnh">
            <option value="auto">Tự chọn (2–4 theo độ dài)</option>
            <option value="2">2 shot</option>
            <option value="3">3 shot</option>
            <option value="4">4 shot</option>
          </select>
        </label>
        <button type="button" className="primary" disabled={busy || !usable.length} onClick={() => void generate()}>
          <Layers size={14} /> {busy ? progress || "Đang phân cảnh…" : `Phân cảnh (2–4 Shots) · ${usable.length} cảnh`}
        </button>
      </div>
      <p className="card-cost">Tạo shot dùng Gemini miễn phí ({Math.ceil(usable.length / BATCH)} lượt gọi). Chưa tốn lượt Flow; chỉ khi tạo ảnh mỗi shot mới thành một ảnh.</p>
      {error ? <p className="card-note error">{error}</p> : null}
      {results.length ? (
        <div className="edit-rows">
          {results.map((row) => (
            <label key={row.sceneId} className="edit-row">
              <input type="checkbox" checked={Boolean(picked[row.sceneId])} disabled={row.shots.length < 2 || Boolean(done)} onChange={(event) => setPicked((all) => ({ ...all, [row.sceneId]: event.target.checked }))} />
              <span>
                <b>Cảnh {row.sceneId}</b>
                {row.error ? <span className="card-note error"> {row.error}</span> : null}
                <ol className="shot-list">
                  {row.shots.map((shot, index) => (
                    <li key={index}>
                      <small>Shot {index + 1}/{row.shots.length}{shot.cameraAngle ? ` · ${shot.cameraAngle}` : ""} · {shot.prompt.split(/\s+/).length} từ</small>
                      <p>{shot.prompt}</p>
                      {shot.issues.length ? <ul className="qa-issues">{shot.issues.map((issue, key) => <li key={key} className={issue.severity}>{issue.detail}</li>)}</ul> : <span className="qa-ok">Đạt quy tắc</span>}
                    </li>
                  ))}
                </ol>
              </span>
            </label>
          ))}
        </div>
      ) : null}
      {stats ? <small className="stats">{stats.model} · {(stats.ms / 1000).toFixed(1)} s</small> : null}
      {done ? <p className="card-note done">{done}</p> : null}
      {results.length && !done ? (
        confirming ? (
          <div className="card-actions confirm" role="group" aria-label="Xác nhận phân cảnh">
            <span>Khi tạo ảnh: {nextImages} ảnh Flow thay vì {currentImages} (thêm {nextImages - currentImages}). Lưu?</span>
            <button className="primary" type="button" onClick={() => void apply()}>Xác nhận lưu phân cảnh</button>
            <button type="button" onClick={() => setConfirming(false)}>Huỷ</button>
          </div>
        ) : (
          <div className="card-actions">
            <button className="primary" type="button" disabled={!chosen.length} onClick={() => setConfirming(true)}>Áp dụng {chosen.length} cảnh (+{nextImages - currentImages} ảnh Flow)</button>
          </div>
        )
      ) : null}
    </div>
  );
}
