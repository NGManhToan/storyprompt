import { useEffect, useMemo, useRef, useState } from "react";
import { Download, Send, ShieldCheck, Sparkles, Wand2, X } from "lucide-react";
import type { AssistantReply, AssistantSnapshot, AssistantStats, EditItem, EditProposal, Proposal, QaProposal, RedoProposal, RunProposal, ScriptProposal } from "../core/assistantTypes.js";
import { ShotsEditor } from "./ShotsEditor.js";
import { eqName } from "../core/cast.js";
import { sceneNumber } from "../core/flowNames.js";
import { composeFlowPrompt, DEFAULT_CHARACTERS, referencesFor } from "../core/flow.js";
import { diffWords, QA_LABEL, scanPrompts } from "../core/qa.js";
import { imageUrl, type FlowHook } from "./useFlow.js";
import type { useStudio } from "./useStudio.js";

type Studio = ReturnType<typeof useStudio>;
type FlowInput = { sceneId: string; prompt: string; references: string[] };

type Message = { id: string; role: "user" | "assistant"; text: string; proposals?: Proposal[]; stats?: AssistantStats; error?: boolean };
type CardState = { state: "open" | "applied" | "dismissed" | "running" | "done" | "error"; note?: string; runId?: string; flowJobId?: string; image?: string };

const EXAMPLES = [
  "Rà lỗi prompt cả tập",
  "Cảnh 40 đến 60 đổi sang ánh đèn bàn ấm",
  "Làm lại ảnh cảnh 12 cho góc rộng hơn",
  "Tạo prompt rồi tạo ảnh luôn, nhân vật You và Derek",
  "Phân cảnh 10 đến 12 thành 3 shot",
  "Viết kịch bản mới về hàng xóm khoe thuyền mua trả góp",
];

const storeKey = (project: string) => `storyprompt.assistant.${project || "none"}`;

function newId() {
  return `m${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`;
}

function Diff({ before, after }: { before: string; after: string }) {
  const parts = useMemo(() => diffWords(before, after), [before, after]);
  return (
    <p className="diff">
      {parts.map((part, index) => (part.kind === "same" ? <span key={index}>{part.text}</span> : part.kind === "add" ? <ins key={index}>{part.text}</ins> : <del key={index}>{part.text}</del>))}
    </p>
  );
}

function Issues({ issues }: { issues: EditItem["issues"] }) {
  if (!issues.length) return <span className="qa-ok">Đạt quy tắc</span>;
  return (
    <ul className="qa-issues">
      {issues.map((issue, index) => (
        <li key={index} className={issue.severity}>{issue.detail}</li>
      ))}
    </ul>
  );
}

export function AssistantPanel({ studio, flow, flowInputs, onClose, onOpenScript }: { studio: Studio; flow: FlowHook; flowInputs: FlowInput[]; onClose: () => void; onOpenScript?: (proposal: ScriptProposal) => void }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [cards, setCards] = useState<Record<string, CardState>>({});
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState<{ ready: boolean; mock: boolean; model: string | null } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const loaded = useRef("");

  useEffect(() => {
    void fetch("/api/assistant/status", { cache: "no-store" })
      .then((response) => response.json())
      .then((body) => setReady(body as { ready: boolean; mock: boolean; model: string | null }))
      .catch(() => setReady(null));
    void flow.refreshRefs();
    void flow.refreshStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Lịch sử chat theo dự án (chỉ trên máy này).
  useEffect(() => {
    loaded.current = studio.project;
    try {
      const saved = JSON.parse(localStorage.getItem(storeKey(studio.project)) ?? "null") as { messages: Message[]; cards: Record<string, CardState> } | null;
      setMessages(saved?.messages ?? []);
      setCards(saved?.cards ?? {});
    } catch {
      setMessages([]);
      setCards({});
    }
  }, [studio.project]);
  useEffect(() => {
    if (loaded.current !== studio.project) return;
    try {
      localStorage.setItem(storeKey(studio.project), JSON.stringify({ messages: messages.slice(-30), cards }));
    } catch {
      /* đầy bộ nhớ: bỏ qua */
    }
  }, [messages, cards, studio.project]);
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [messages, busy]);

  const setCard = (id: string, patch: Partial<CardState>) => setCards((all) => ({ ...all, [id]: { ...(all[id] ?? { state: "open" }), ...patch } }));
  const push = (message: Omit<Message, "id">) => setMessages((all) => [...all, { ...message, id: newId() }]);

  function snapshot(): AssistantSnapshot {
    return {
      fileName: studio.fileName,
      scenes: studio.scenes.map((scene) => ({ sceneId: scene.sceneId, title: scene.title, source: scene.source.slice(0, 900) })),
      results: studio.results.map((row) => ({ sceneId: row.sceneId, status: row.status, title: row.title, environment: row.environment, prompt: row.prompt, visibleCast: row.visibleCast, sourceAnchor: row.sourceAnchor })),
      knownNames: studio.knownNames,
      refs: flow.refs.map((ref) => ref.name),
      flow: { quotaLeft: flow.status?.quota?.nb2?.left, jobId: flow.jobId || undefined, jobStatus: flow.summary?.status, pending: flow.summary?.pending },
    };
  }

  async function send(text: string) {
    const command = text.trim();
    if (!command || busy) return;
    const history = [...messages.filter((item) => !item.error).map((item) => ({ role: item.role, text: item.text })), { role: "user" as const, text: command }];
    push({ role: "user", text: command });
    setInput("");
    setBusy(true);
    try {
      const response = await fetch("/api/assistant/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ history, snapshot: snapshot(), keys: studio.jobKeys(), settings: studio.jobSettings() }),
      });
      const body = (await response.json().catch(() => ({}))) as AssistantReply & { error?: string };
      if (!response.ok) push({ role: "assistant", text: body.error || `Lỗi ${response.status}`, error: true });
      else push({ role: "assistant", text: body.reply, proposals: body.proposals, stats: body.stats });
    } catch (problem) {
      push({ role: "assistant", text: `Không gọi được server: ${problem instanceof Error ? problem.message : String(problem)}`, error: true });
    } finally {
      setBusy(false);
    }
  }

  /** Rà lỗi tại máy (không gọi AI, không tốn lượt). */
  function localQa() {
    if (!studio.scenes.length) return;
    const report = scanPrompts({ scenes: studio.scenes, results: studio.results, knownNames: studio.knownNames });
    push({
      role: "assistant",
      text: report.issueCount ? `Rà ${report.checked} cảnh (không tốn lượt AI): ${report.scenes.length} cảnh cần xem lại.` : `Rà ${report.checked} cảnh: không thấy lỗi.`,
      proposals: [{ kind: "qa", id: newId(), report }],
    });
  }

  async function applyEdit(card: EditProposal, chosen: EditItem[]) {
    setCard(card.id, { state: "running" });
    const ok = await studio.applyEdits(chosen.map((edit) => ({ sceneId: edit.sceneId, prompt: edit.after, visibleCast: edit.castAfter })));
    setCard(card.id, ok ? { state: "applied", note: `Đã áp dụng ${chosen.length} cảnh.` } : { state: "error", note: "Không lưu được." });
  }

  function quickFixCard(card: QaProposal) {
    const edits: EditItem[] = card.report.scenes
      .filter((item) => item.quickFix)
      .map((item) => {
        const row = studio.results.find((result) => result.sceneId === item.sceneId);
        return { sceneId: item.sceneId, before: row?.prompt ?? "", after: item.quickFix!, castBefore: row?.visibleCast ?? [], castAfter: row?.visibleCast ?? [], issues: [] };
      });
    if (!edits.length) {
      push({ role: "assistant", text: "Không có lỗi nào sửa nhanh được (cần AI viết lại)." });
      return;
    }
    push({ role: "assistant", text: `Sửa nhanh ${edits.length} cảnh không cần AI (gắn @, bỏ ánh sáng kịch tính, sửa câu cụt). Xem rồi bấm Áp dụng.`, proposals: [{ kind: "edits", id: newId(), summary: "Sửa nhanh không cần AI", edits, dropped: [] }] });
  }

  async function poll<T>(url: string, until: (body: T) => boolean, onTick: (body: T) => void, maxMs = 6 * 60 * 60_000) {
    const end = Date.now() + maxMs;
    while (Date.now() < end) {
      const response = await fetch(url, { cache: "no-store" });
      const body = (await response.json().catch(() => ({}))) as T;
      if (!response.ok) throw new Error((body as { error?: string }).error || `Lỗi ${response.status}`);
      onTick(body);
      if (until(body)) return body;
      await new Promise((resolve) => setTimeout(resolve, 2500));
    }
    throw new Error("Hết thời gian chờ.");
  }

  async function confirmRun(card: RunProposal, characters: string[]) {
    setCard(card.id, { state: "running", note: "Đang gửi lên server…" });
    try {
      const allReady = studio.scenes.length > 0 && studio.scenes.every((scene) => studio.results.some((row) => row.sceneId === scene.sceneId && row.prompt.trim() && (row.status === "accepted" || row.status === "edited")));
      const payload = allReady ? { scenes: flowInputs, characters, label: `${studio.fileName || "StoryPrompt"} · trợ lý AI`, model: flow.status?.config.model } : { job: studio.jobSpec(), characters, label: `${studio.fileName || "StoryPrompt"} · trợ lý AI`, model: flow.status?.config.model };
      const response = await fetch("/api/flow/assistant/run", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
      const body = (await response.json().catch(() => ({}))) as { run?: { id: string; promptJobId?: string; flowJobId?: string }; error?: string };
      if (!response.ok || !body.run) throw new Error(body.error || `Lỗi ${response.status}`);
      setCard(card.id, { runId: body.run.id, note: allReady ? "Prompt đã đủ: đang tạo ảnh trên Flow (chạy nền)." : "Đang viết prompt ở server (chạy nền, đóng tab cũng được)…" });
      let attachedPrompt = "";
      const done = await poll<{ run: { status: string; promptJobId?: string; flowJobId?: string; error?: string; imageCount?: number } }>(
        `/api/flow/assistant/runs/${body.run.id}`,
        (item) => item.run.status !== "prompts",
        (item) => {
          if (item.run.promptJobId && attachedPrompt !== item.run.promptJobId) {
            attachedPrompt = item.run.promptJobId;
            void studio.attachJob(item.run.promptJobId);
          }
        },
      );
      if (done.run.status === "error") throw new Error(done.run.error || "Lỗi");
      if (done.run.flowJobId) flow.attach(done.run.flowJobId);
      setCard(card.id, { state: "done", flowJobId: done.run.flowJobId, note: `Đã giao ${done.run.imageCount ?? ""} cảnh cho Flow (chạy nền). Theo dõi ở nút "Ảnh x/y".` });
    } catch (problem) {
      setCard(card.id, { state: "error", note: problem instanceof Error ? problem.message : String(problem) });
    }
  }

  async function confirmRedo(card: RedoProposal) {
    setCard(card.id, { state: "running", note: "Đang lưu prompt mới…" });
    try {
      await studio.applyEdits([{ sceneId: card.sceneId, prompt: card.after, visibleCast: card.visibleCast }]);
      const prompt = composeFlowPrompt(card.after, card.visibleCast, studio.settings.prefix, studio.settings.footer, studio.settings.arSuffix ? studio.settings.aspectRatio : undefined);
      const references = referencesFor(card.visibleCast, studio.knownNames);
      const response = await fetch("/api/flow/assistant/redo", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sceneId: card.sceneId, prompt, references, label: `Làm lại cảnh ${card.sceneId}`, model: flow.status?.config.model }) });
      const body = (await response.json().catch(() => ({}))) as { flowJobId?: string; error?: string };
      if (!response.ok || !body.flowJobId) throw new Error(body.error || `Lỗi ${response.status}`);
      const jobId = body.flowJobId;
      setCard(card.id, { flowJobId: jobId, note: "Đang tạo ảnh trên Flow (1 lượt)…" });
      const done = await poll<{ summary: { status: string; pauseReason?: string }; job?: { scenes: { images: { file: string }[]; error?: string }[] } }>(
        `/api/flow/jobs/${jobId}`,
        (item) => !["queued", "running", "waiting"].includes(item.summary.status),
        () => undefined,
      );
      const file = done.job?.scenes[0]?.images.at(-1)?.file;
      if (!file) throw new Error(done.summary.pauseReason || done.job?.scenes[0]?.error || "Flow chưa trả ảnh.");
      setCard(card.id, { state: "done", image: file, note: "Xong ảnh mới." });
    } catch (problem) {
      setCard(card.id, { state: "error", note: problem instanceof Error ? problem.message : String(problem) });
    }
  }

  return (
    <dialog open className="assistant-panel" aria-label="Trợ lý AI">
      <div className="flow-head">
        <b><Sparkles size={16} /> Trợ lý AI</b>
        <button type="button" aria-label="Đóng" onClick={onClose}><X size={16} /></button>
      </div>
      <p className="assistant-note">
        Gõ lệnh bằng tiếng Việt. Mọi thay đổi đều cho xem trước; việc tốn lượt Flow hoặc ghi đè nhiều cảnh luôn hỏi lại. {ready?.mock ? "(Chế độ thử: AI giả)" : ready && !ready.ready ? "Chưa có khóa Gemini: thêm trong Cài đặt." : ready?.model ? `Dùng ${ready.model} (miễn phí).` : ""}
      </p>
      <div className="assistant-list" ref={listRef} data-testid="assistant-list">
        {!messages.length ? (
          <div className="assistant-empty">
            <p>Thử một lệnh:</p>
            {EXAMPLES.map((example) => (
              <button key={example} type="button" className="chip" onClick={() => setInput(example)}>{example}</button>
            ))}
          </div>
        ) : null}
        {messages.map((message) => (
          <div key={message.id} className={`msg ${message.role}${message.error ? " error" : ""}`}>
            <div className="bubble">{message.text}</div>
            {message.stats && message.stats.calls ? <small className="stats">{message.stats.calls} lượt AI · {(message.stats.ms / 1000).toFixed(1)} s</small> : null}
            {message.proposals?.map((proposal) => (
              <ProposalCard key={proposal.id} proposal={proposal} card={cards[proposal.id] ?? { state: "open" }} studio={studio} flow={flow}
                onDismiss={() => setCard(proposal.id, { state: "dismissed" })}
                onApply={(chosen) => void applyEdit(proposal as EditProposal, chosen)}
                onRun={(characters) => void confirmRun(proposal as RunProposal, characters)}
                onRedo={() => void confirmRedo(proposal as RedoProposal)}
                onQuickFix={() => quickFixCard(proposal as QaProposal)}
                onAskFix={(ids) => void send(`Sửa các cảnh lỗi sau theo đúng quy tắc prompt: ${ids.join(", ")}`)}
                onOpenScript={(item) => {
                  setCard(item.id, { state: "done", note: "Đã mở xưởng Kịch bản." });
                  onOpenScript?.(item);
                }}
              />
            ))}
          </div>
        ))}
        {busy ? <div className="msg assistant"><div className="bubble typing">Đang nghĩ…</div></div> : null}
      </div>
      <div className="assistant-tools">
        <button type="button" onClick={localQa} disabled={!studio.scenes.length} title="Không gọi AI, không tốn lượt"><ShieldCheck size={14} /> Rà lỗi (miễn phí)</button>
      </div>
      <form className="assistant-input" onSubmit={(event) => { event.preventDefault(); void send(input); }}>
        <textarea value={input} rows={2} placeholder="Ví dụ: cảnh 40–60 cho trời mưa" aria-label="Lệnh cho trợ lý" onChange={(event) => setInput(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void send(input); } }} />
        <button className="primary" type="submit" disabled={busy || !input.trim()} aria-label="Gửi"><Send size={14} /></button>
      </form>
    </dialog>
  );
}

function ProposalCard(props: {
  proposal: Proposal;
  card: CardState;
  studio: Studio;
  flow: FlowHook;
  onDismiss: () => void;
  onApply: (chosen: EditItem[]) => void;
  onRun: (characters: string[]) => void;
  onRedo: () => void;
  onQuickFix: () => void;
  onAskFix: (ids: string[]) => void;
  onOpenScript: (proposal: ScriptProposal) => void;
}) {
  const { proposal, card } = props;
  const closed = card.state !== "open";
  const status = card.note ? <p className={`card-note ${card.state}`}>{card.note}</p> : card.state === "dismissed" ? <p className="card-note">Đã bỏ qua.</p> : null;
  if (proposal.kind === "edits") return <EditCard {...props} proposal={proposal} closed={closed} status={status} />;
  if (proposal.kind === "qa") {
    const report = proposal.report;
    const fixable = report.scenes.filter((item) => item.quickFix).length;
    return (
      <div className="card qa" data-testid="qa-card">
        <b>Rà lỗi: {report.checked} cảnh · {report.scenes.length} cảnh có lỗi</b>
        {report.issueCount ? (
          <>
            <div className="qa-codes">{Object.entries(report.byCode).map(([code, count]) => <span key={code} className="chip">{QA_LABEL[code] ?? code}: {count}</span>)}</div>
            <ul className="qa-scenes">
              {report.scenes.slice(0, 12).map((item) => (
                <li key={item.sceneId}><b>Cảnh {item.sceneId}</b>: {item.issues.map((issue) => issue.detail).join(" · ")}</li>
              ))}
              {report.scenes.length > 12 ? <li>… và {report.scenes.length - 12} cảnh khác</li> : null}
            </ul>
            <div className="card-actions">
              {fixable ? <button type="button" onClick={props.onQuickFix}><Wand2 size={14} /> Sửa nhanh {fixable} cảnh (không cần AI)</button> : null}
              <button type="button" onClick={() => props.onAskFix(report.scenes.slice(0, 30).map((item) => item.sceneId))}><Sparkles size={14} /> Nhờ AI sửa</button>
            </div>
          </>
        ) : <p className="qa-ok">Không thấy lỗi.</p>}
      </div>
    );
  }
  if (proposal.kind === "fullRun") return <RunCard {...props} proposal={proposal} closed={closed} status={status} />;
  if (proposal.kind === "shots") {
    return (
      <div className="card shots" data-testid="shots-card">
        <b>Phân cảnh 2–4 shot: {proposal.sceneIds.length} cảnh ({proposal.sceneIds[0]}{proposal.sceneIds.length > 1 ? `–${proposal.sceneIds[proposal.sceneIds.length - 1]}` : ""})</b>
        <p className="card-sub">Ước tính {proposal.estimatedImages} shot → khi tạo ảnh sẽ thêm khoảng {proposal.estimatedImages - proposal.currentImages} ảnh Flow.</p>
        {card.state === "dismissed" ? status : <ShotsEditor studio={props.studio} sceneIds={proposal.sceneIds} initialCount={proposal.count} />}
        {card.state === "open" ? <div className="card-actions"><button type="button" onClick={props.onDismiss}>Bỏ qua</button></div> : null}
      </div>
    );
  }
  if (proposal.kind === "script") {
    const label = proposal.action === "write" ? "Mở và viết kịch bản (2 phần)" : proposal.action === "expand" ? "Mở và mở rộng lên 3.000–4.000 từ" : "Mở và sửa phát âm (miễn phí)";
    return (
      <div className="card script" data-testid="script-card">
        <b>Xưởng Kịch bản</b>
        {proposal.topic ? <p className="card-sub">Topic: {proposal.topic}</p> : null}
        {proposal.contentFocus ? <p className="card-sub">Content_Focus: {proposal.contentFocus.slice(0, 240)}{proposal.contentFocus.length > 240 ? "…" : ""}</p> : null}
        {proposal.note ? <p className="card-sub">{proposal.note}</p> : null}
        {proposal.action !== "phonetics" ? <p className="card-cost">Dùng Gemini miễn phí (khoảng 2 lượt gọi), không tốn lượt Flow.</p> : null}
        {status}
        {!closed ? (
          <div className="card-actions">
            <button className="primary" type="button" onClick={() => props.onOpenScript(proposal)}>{label}</button>
            <button type="button" onClick={props.onDismiss}>Bỏ qua</button>
          </div>
        ) : null}
      </div>
    );
  }
  return (
    <div className="card redo" data-testid="redo-card">
      <b>Làm lại ảnh cảnh {proposal.sceneId}</b>
      <p className="card-sub">{proposal.instruction}</p>
      <Diff before={proposal.before} after={proposal.after} />
      <Issues issues={proposal.issues} />
      <p className="card-cost">Tốn 1 lượt ảnh Flow. Tạo thành job ảnh mới chỉ có cảnh này (không chạy tiếp job nào đang tạm dừng).</p>
      {card.image && card.flowJobId ? (
        <div className="redo-image">
          <img src={imageUrl(card.flowJobId, card.image)} alt={`Ảnh mới cảnh ${proposal.sceneId}`} />
          <a href={imageUrl(card.flowJobId, card.image, true)} download={`${sceneNumber(proposal.sceneId)}${/\.[a-z0-9]+$/i.exec(card.image)?.[0] ?? ".png"}`}><Download size={12} /> Tải ảnh</a>
        </div>
      ) : null}
      {status}
      {!closed ? (
        <div className="card-actions">
          <button className="primary" type="button" onClick={props.onRedo}>Xác nhận: làm lại ảnh (1 lượt Flow)</button>
          <button type="button" onClick={props.onDismiss}>Bỏ qua</button>
        </div>
      ) : null}
    </div>
  );
}

function EditCard({ proposal, closed, status, onApply, onDismiss }: { proposal: EditProposal; closed: boolean; status: React.ReactNode; onApply: (chosen: EditItem[]) => void; onDismiss: () => void }) {
  const [picked, setPicked] = useState<Record<string, boolean>>(() => Object.fromEntries(proposal.edits.map((edit) => [edit.sceneId, true])));
  const [confirming, setConfirming] = useState(false);
  const chosen = proposal.edits.filter((edit) => picked[edit.sceneId]);
  const warned = proposal.edits.filter((edit) => edit.issues.length).length;
  return (
    <div className="card edits" data-testid="edit-card">
      <b>{proposal.summary} · {proposal.edits.length} cảnh</b>
      {warned ? <p className="card-warn">{warned} cảnh còn cảnh báo theo quy tắc prompt (xem dưới mỗi cảnh).</p> : null}
      <div className="edit-rows">
        {proposal.edits.map((edit) => (
          <label key={edit.sceneId} className="edit-row">
            <input type="checkbox" checked={Boolean(picked[edit.sceneId])} disabled={closed} onChange={(event) => setPicked((all) => ({ ...all, [edit.sceneId]: event.target.checked }))} />
            <span>
              <b>Cảnh {edit.sceneId}</b>
              {edit.castBefore.join() !== edit.castAfter.join() ? <small> · nhân vật: {edit.castBefore.join(", ") || "—"} → {edit.castAfter.join(", ") || "—"}</small> : null}
              <Diff before={edit.before} after={edit.after} />
              <Issues issues={edit.issues} />
            </span>
          </label>
        ))}
      </div>
      {proposal.dropped.length ? <p className="card-sub">Bỏ qua (số cảnh không hợp lệ): {proposal.dropped.join(", ")}</p> : null}
      {status}
      {!closed ? (
        confirming ? (
          <div className="card-actions confirm" role="group" aria-label="Xác nhận ghi đè">
            <span>Ghi đè prompt của {chosen.length} cảnh?</span>
            <button className="primary" type="button" onClick={() => onApply(chosen)}>Xác nhận ghi đè</button>
            <button type="button" onClick={() => setConfirming(false)}>Huỷ</button>
          </div>
        ) : (
          <div className="card-actions">
            <button className="primary" type="button" disabled={!chosen.length} onClick={() => (chosen.length > 1 ? setConfirming(true) : onApply(chosen))}>Áp dụng {chosen.length} cảnh</button>
            <button type="button" onClick={onDismiss}>Bỏ qua</button>
          </div>
        )
      ) : null}
    </div>
  );
}

function RunCard({ proposal, closed, status, studio, flow, onRun, onDismiss }: { proposal: RunProposal; closed: boolean; status: React.ReactNode; studio: Studio; flow: FlowHook; onRun: (characters: string[]) => void; onDismiss: () => void }) {
  const roster = studio.knownNames.length ? studio.knownNames : DEFAULT_CHARACTERS;
  const [characters, setCharacters] = useState<string[]>(proposal.characters);
  const quota = flow.status?.quota?.nb2?.left ?? proposal.quotaLeft;
  const missing = characters.filter((name) => !flow.refs.some((ref) => eqName(ref.name, name)));
  const paused = flow.summary && ["paused", "interrupted"].includes(flow.summary.status);
  return (
    <div className="card run" data-testid="run-card">
      <b>Chạy hết: {proposal.totalScenes} cảnh → {proposal.imageCount} ảnh Flow</b>
      <ul className="card-sub">
        <li>{proposal.needPrompts ? `Viết prompt cho ${proposal.needPrompts} cảnh còn thiếu (Gemini miễn phí), rồi tạo ảnh.` : "Prompt đã đủ, tạo ảnh luôn."}</li>
        <li>Tốn khoảng {proposal.imageCount} lượt ảnh{quota !== undefined ? ` (hôm nay còn khoảng ${quota}/400)` : ""}.{quota !== undefined && proposal.imageCount > quota ? " Không đủ lượt hôm nay: Flow sẽ tự dừng khi hết, mai bấm Chạy tiếp." : ""}</li>
        {paused ? <li>Job ảnh đang tạm dừng sẽ KHÔNG được chạy tiếp; job mới xếp hàng riêng.</li> : null}
        {proposal.note ? <li>{proposal.note}</li> : null}
      </ul>
      <div className="qa-codes" role="group" aria-label="Nhân vật gắn ảnh mẫu">
        {roster.map((name) => (
          <label key={name} className="chip">
            <input type="checkbox" checked={characters.some((item) => eqName(item, name))} disabled={closed} onChange={(event) => setCharacters((all) => (event.target.checked ? [...all, name] : all.filter((item) => !eqName(item, name))))} /> {name}
          </label>
        ))}
      </div>
      {missing.length ? <p className="card-warn">Chưa có ảnh mẫu trên máy: {missing.join(", ")}. Thêm ở bảng Tạo ảnh (nút +) nếu project Flow chưa có.</p> : null}
      {status}
      {!closed ? (
        <div className="card-actions">
          <button className="primary" type="button" disabled={!characters.length} onClick={() => onRun(characters)}>Xác nhận: tạo {proposal.imageCount} ảnh</button>
          <button type="button" onClick={onDismiss}>Bỏ qua</button>
        </div>
      ) : null}
    </div>
  );
}
