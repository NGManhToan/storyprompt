import { KeyManager } from "../KeyManager.js";
import { formatElapsed, type useStudio } from "../useStudio.js";

/* Hộp thoại dùng chung của giao diện R2: báo cáo, cài đặt (khóa API, lane, model), lịch sử job chạy nền. */

const STATUS_TEXT: Record<string, string> = {
  queued: "Đang xếp hàng",
  running: "Đang chạy",
  done: "Xong",
  error: "Dừng vì lỗi",
  cancelled: "Đã dừng",
  interrupted: "Bị ngắt (server khởi động lại)",
};

export function HistoryDialog({ studio }: { studio: ReturnType<typeof useStudio> }) {
  return (
    <div className="scrim" onClick={studio.closeHistory} role="presentation">
      <dialog className="report history" open aria-label="Lịch sử chạy" onClick={(event) => event.stopPropagation()}>
        <button type="button" onClick={studio.closeHistory}>Đóng ×</button>
        <h2>Lịch sử chạy</h2>
        <p>Các lượt chạy nền được lưu trên máy (thư mục jobs/ của server), mở lại bất cứ lúc nào.</p>
        {studio.jobs.length === 0 ? <p>Chưa có lượt chạy nào.</p> : (
          <ul className="job-list">
            {studio.jobs.map((row) => (
              <li key={row.id} data-testid="job-row">
                <div>
                  <b>{row.fileName}</b> <small>{new Date(row.createdAt).toLocaleString("vi-VN")}</small>
                  <div>
                    {STATUS_TEXT[row.status] ?? row.status} · {row.accepted}/{row.sceneCount} cảnh đạt{row.failed ? ` · ${row.failed} chưa đạt` : ""} · {formatElapsed(row.elapsedMs)}
                    {row.requests ? ` · ${row.requests} request` : ""}{row.rateLimited ? ` · ${row.rateLimited} lần 429` : ""}
                  </div>
                </div>
                <span className="job-actions">
                  <button type="button" className="primary" onClick={() => void studio.attachJob(row.id)}>Mở</button>
                  <a href={`/api/jobs/${row.id}/export?kind=flowsheet`} download>Flow .flow.txt</a>
                  <a href={`/api/jobs/${row.id}/export?kind=json`} download>JSON</a>
                  {row.status !== "running" && row.status !== "queued" && (row.status !== "done" || row.failed > 0) ? <button type="button" onClick={() => void studio.resumeJob(row.id)}>Chạy tiếp</button> : null}
                  {row.status !== "running" && row.status !== "queued" ? <button type="button" onClick={() => void studio.deleteJob(row.id)}>Xoá</button> : null}
                </span>
              </li>
            ))}
          </ul>
        )}
      </dialog>
    </div>
  );
}

export function ReportDialog({ studio, counts, onClose }: { studio: ReturnType<typeof useStudio>; counts: { done: number; review: number; waiting: number; pct: number }; onClose: () => void }) {
  const report = studio.report;
  return (
    <div className="scrim" onClick={onClose} role="presentation">
      <dialog className="report" open onClick={(event) => event.stopPropagation()}>
        <button type="button" onClick={onClose}>Đóng ×</button>
        <h2>Báo cáo</h2>
        {!report ? <p>Chưa có lượt chạy. Mô phỏng không gọi API.</p> : (
          <>
            <p>{studio.lastMode === "mock" ? "Báo cáo mô phỏng." : "Báo cáo lượt chạy."}</p>
            <p>Đạt {counts.pct}% · {report.requests} request · {report.rejectionEvents} lần loại</p>
            <p>{report.tokens.total.toLocaleString("vi-VN")} token · {Math.round(report.wallTimeMs / 1000)} giây</p>
            {report.telemetry ? (
              <>
                <p>Hàng model trả: {report.telemetry.rowsReturned} · nhận {report.telemetry.rowsAccepted} ({report.telemetry.rowAcceptancePct}%) · cắt cụt {report.telemetry.truncatedResponses} · trùng {report.telemetry.duplicateRows} · tự thêm dấu chấm {report.telemetry.autoFixedEndings}</p>
                <p>{report.telemetry.outputTokensPerAccepted} token output / cảnh đạt{report.telemetry.neurons ? ` · ${report.telemetry.neurons} neuron Cloudflare` : ""}</p>
                <ul>
                  {Object.entries(report.telemetry.byLane).map(([lane, row]) => (
                    <li key={lane}>{lane}: {row.ok}/{row.requests} request ổn · {row.rateLimited} lần 429 · nhận {row.rowsAccepted}/{row.rowsReturned} hàng</li>
                  ))}
                </ul>
                {Object.keys(report.rejectionsByReason).length ? (
                  <p>Lý do loại: {Object.entries(report.rejectionsByReason).map(([code, n]) => `${code} ${n}`).join(" · ")}</p>
                ) : null}
              </>
            ) : null}
          </>
        )}
      </dialog>
    </div>
  );
}

export function SettingsDrawer({ studio, onClose }: { studio: ReturnType<typeof useStudio>; onClose: () => void }) {
  const settings = studio.settings;
  const set = studio.setSettings;
  return (
    <div className="scrim" onClick={onClose} role="presentation">
      <aside className="drawer" role="dialog" aria-labelledby="settings-title" onClick={(event) => event.stopPropagation()}>
        <div className="drawer-h"><h2 id="settings-title">Cài đặt</h2><button type="button" className="gbtn" onClick={onClose}>Đóng</button></div>
        
        <label>Lane ưu tiên<select value={settings.lane} onChange={(event) => set({ ...settings, lane: event.target.value as typeof settings.lane })}><option value="gemini">Gemini</option><option value="groq">Groq</option><option value="cloudflare">Cloudflare</option></select></label>
        <p>Hàng đợi chung: lô nào gặp lane đang rảnh thì chạy lane đó. Lane hết hạn mức hoặc lỗi sẽ tự nghỉ.</p>
        <div className="split">
          <label className="switch"><input type="checkbox" checked={settings.useGemini} onChange={(event) => set({ ...settings, useGemini: event.target.checked })} /><span>Gemini</span></label>
          <label className="switch"><input type="checkbox" checked={settings.useGroq} onChange={(event) => set({ ...settings, useGroq: event.target.checked })} /><span>Groq</span></label>
          <label className="switch"><input type="checkbox" checked={settings.useCloudflare} onChange={(event) => set({ ...settings, useCloudflare: event.target.checked })} /><span>Cloudflare</span></label>
        </div>
        <label className="switch"><input type="checkbox" checked={settings.directBrowser} onChange={(event) => set({ ...settings, directBrowser: event.target.checked })} /><span>Gọi Gemini trực tiếp</span></label>
        <label className="switch"><input type="checkbox" checked={settings.plan !== false} onChange={(event) => set({ ...settings, plan: event.target.checked })} /><span>Lập kế hoạch khung hình cả kịch bản trước (theo file mẫu)</span></label>
        <label className="switch"><input type="checkbox" checked={settings.fullScript !== false} onChange={(event) => set({ ...settings, fullScript: event.target.checked })} /><span>Gửi ngữ cảnh lân cận (±{settings.contextScenes ?? 4} cảnh)</span></label>
        <label className="switch"><input type="checkbox" checked={settings.bible} onChange={(event) => set({ ...settings, bible: event.target.checked })} /><span>Story bible</span></label>
        <KeyManager settings={settings} set={set} health={studio.health} />
        <label>Model Gemini<input value={settings.geminiModel} onChange={(event) => set({ ...settings, geminiModel: event.target.value })} /></label>
        <label>Model dự phòng<input value={settings.geminiFallbacks} onChange={(event) => set({ ...settings, geminiFallbacks: event.target.value })} /></label>
        <div className="split">
          <label>Gemini RPM<input type="number" min={1} value={settings.rpm} onChange={(event) => set({ ...settings, rpm: Number(event.target.value) })} /></label>
          <label>TPM (input)<input type="number" min={1} value={settings.tpm} onChange={(event) => set({ ...settings, tpm: Number(event.target.value) })} /></label>
          <label>RPD<input type="number" min={1} value={settings.rpd} onChange={(event) => set({ ...settings, rpd: Number(event.target.value) })} /></label>
        </div>
        <p>Google không công bố số free tier; xem AI Studio → Rate limits và chỉnh cho khớp.</p>
        <label>Model Groq<input value={settings.groqModel} onChange={(event) => set({ ...settings, groqModel: event.target.value })} /></label>
        <div className="split">
          <label>Groq RPM<input type="number" min={1} value={settings.groqRpm} onChange={(event) => set({ ...settings, groqRpm: Number(event.target.value) })} /></label>
          <label>TPM<input type="number" min={1} value={settings.groqTpm} onChange={(event) => set({ ...settings, groqTpm: Number(event.target.value) })} /></label>
          <label>OTPM<input type="number" min={1} value={settings.groqOtpm} onChange={(event) => set({ ...settings, groqOtpm: Number(event.target.value) })} /></label>
          <label>RPD<input type="number" min={1} value={settings.groqRpd} onChange={(event) => set({ ...settings, groqRpd: Number(event.target.value) })} /></label>
        </div>
        <label>Model Cloudflare<input value={settings.cfModel} onChange={(event) => set({ ...settings, cfModel: event.target.value })} /></label>
        <div className="split">
          <label>Cloudflare RPM<input type="number" min={1} value={settings.cfRpm} onChange={(event) => set({ ...settings, cfRpm: Number(event.target.value) })} /></label>
          <label>Dừng ở neuron/ngày<input type="number" min={100} max={10000} value={settings.cfNeuronStop} onChange={(event) => set({ ...settings, cfNeuronStop: Number(event.target.value) })} /></label>
        </div>
        <div className="split">
          <label>Lô {settings.batchSize}<input type="range" min={4} max={48} step={4} value={settings.batchSize} onChange={(event) => set({ ...settings, batchSize: Number(event.target.value) })} /></label>
          <label>Luồng {settings.concurrency}<input type="range" min={1} max={12} value={settings.concurrency} onChange={(event) => set({ ...settings, concurrency: Number(event.target.value) })} /></label>
        </div>
        <label>Hậu tố<textarea rows={2} value={settings.footer} onChange={(event) => set({ ...settings, footer: event.target.value })} /></label>
        <label>Nhân vật (trùng tên ảnh tham chiếu trong Flow)<input value={settings.extraNames} onChange={(event) => set({ ...settings, extraNames: event.target.value })} /></label>
        <label>Tỷ lệ khung Flow<select value={settings.aspectRatio} onChange={(event) => set({ ...settings, aspectRatio: event.target.value })}>
          {["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"].map((ratio) => <option key={ratio} value={ratio}>{ratio}</option>)}
        </select></label>
        <label className="switch"><input type="checkbox" checked={settings.arSuffix} onChange={(event) => set({ ...settings, arSuffix: event.target.checked })} /><span>Thêm "--ar {settings.aspectRatio}" cuối prompt (kiểu AI Studio)</span></label>
      </aside>
    </div>
  );
}

