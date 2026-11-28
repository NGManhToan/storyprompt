import { useEffect, useMemo, useRef, useState } from "react";
import { ClipboardCopy, ClipboardPaste, Download, FileUp, Film, Play, Plus, Settings2, Square, Trash2, Undo2, Volume2, Wand2, X } from "lucide-react";
import { PRESETS, DEFAULT_SYSTEM_INSTRUCTION, DEFAULT_USER_PROMPT_TEMPLATE } from "../core/script/defaults.js";
import type { Project } from "../core/script/types.js";
import { analyzeArchetypes, applyAutoPhoneticFixes, auditPhoneticTTS, countCharacters, countWords, estimateSpokenDuration, parseLevels } from "../core/script/textAnalysis.js";
import { applyRulesToText, countDelayTagsInText, countMatchesInText, stripAllDelayTags, type ReplaceRule } from "../core/script/findReplace.js";
import { autoSplitContentFocus } from "../core/script/textSplitter.js";
import { scriptToSrt } from "../core/script/bridge.js";
import type { useStudio } from "./useStudio.js";

type Studio = ReturnType<typeof useStudio>;
type RunKind = "p1" | "p2" | "oneclick" | "critical" | "expand";
type Stats = { model: string; ms: number; words: number; inputTokens?: number; outputTokens?: number };
type Status = {
  ready: boolean;
  mock: boolean;
  serverKey: boolean;
  models: string[];
  tts: { model: string; available: boolean; free: boolean; limits: { rpm: number; tpm: number; rpd: number }; usedToday: number; voices: string[]; defaultVoice: string; reason?: string };
};
export type ScriptLaunch = { action: "write" | "expand" | "phonetics"; topic?: string; contentFocus?: string; note?: string; nonce: number };

const STORE = "storyprompt.scripts.v1";
const TARGET_MIN = 3000;
const TARGET_MAX = 4000;

function newProject(title = "Kịch bản mới"): Project {
  const now = new Date().toISOString();
  return { id: `sc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, title, topic: "", contentFocus: "", contentFocusPart1: "", contentFocusPart2: "", script: "", wordCount: 0, targetMin: TARGET_MIN, targetMax: TARGET_MAX, createdAt: now, updatedAt: now, syncStatus: "local-only", isSaved: true };
}

function loadProjects(): Project[] {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE) || "[]") as unknown;
    if (Array.isArray(raw)) return raw.filter((item): item is Project => Boolean(item && typeof item === "object" && typeof (item as Project).id === "string"));
  } catch {
    /* bỏ qua dữ liệu hỏng */
  }
  return [];
}

function sanitizeProject(raw: unknown): Project | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const text = (key: string, max = 200_000) => (typeof row[key] === "string" ? (row[key] as string).slice(0, max) : "");
  if (!text("script") && !text("topic") && !text("contentFocus")) return null;
  const base = newProject(text("title", 300) || "Kịch bản nhập");
  const script = text("script");
  return { ...base, id: text("id", 80) || base.id, topic: text("topic", 2000), contentFocus: text("contentFocus", 20_000), contentFocusPart1: text("contentFocusPart1", 20_000), contentFocusPart2: text("contentFocusPart2", 20_000), script, wordCount: countWords(script), notes: text("notes", 5000) || undefined, createdAt: text("createdAt", 40) || base.createdAt };
}

function download(name: string, body: string, type: string) {
  const url = URL.createObjectURL(new Blob([body], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function safeName(title: string) {
  return (title || "kich-ban").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 60) || "kich-ban";
}

/** Đọc luồng SSE của /api/script/generate|expand. */
async function streamScript(path: string, body: unknown, signal: AbortSignal, onText: (chunk: string) => void, onModel: (model: string) => void): Promise<Stats> {
  const response = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal });
  if (!response.ok || !response.body) {
    const data = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || `Lỗi ${response.status}`);
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let stats: Stats | null = null;
  const handle = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) return;
    const payload = trimmed.slice(5).trim();
    if (!payload || payload === "[DONE]") return;
    let event: { text?: string; model?: string; done?: boolean; stats?: Stats; error?: string };
    try {
      event = JSON.parse(payload);
    } catch {
      return;
    }
    if (event.error) throw new Error(event.error);
    if (event.model) onModel(event.model);
    if (event.text) onText(event.text);
    if (event.done && event.stats) stats = event.stats;
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) handle(line);
  }
  if (buffer) handle(buffer);
  if (!stats) throw new Error("Luồng bị ngắt giữa chừng (chưa nhận tín hiệu xong).");
  return stats;
}

export function ScriptStudio({ studio, launch, onClose }: { studio: Studio; launch?: ScriptLaunch | null; onClose: () => void }) {
  const [projects, setProjects] = useState<Project[]>(() => {
    const list = loadProjects();
    return list.length ? list : [newProject()];
  });
  const [currentId, setCurrentId] = useState(() => projects[0].id);
  const current = projects.find((item) => item.id === currentId) ?? projects[0];
  const [running, setRunning] = useState<RunKind | null>(null);
  const [phase, setPhase] = useState("");
  const [streamed, setStreamed] = useState("");
  const [liveModel, setLiveModel] = useState("");
  const [error, setError] = useState("");
  const [runStats, setRunStats] = useState<Array<Stats & { label: string }>>([]);
  const [instruction, setInstruction] = useState("");
  const [status, setStatus] = useState<Status | null>(null);
  const [undo, setUndo] = useState<string[]>([]);
  const [toast, setToast] = useState("");
  const [confirm, setConfirm] = useState<null | { text: string; action: () => void; label: string }>(null);
  const [panel, setPanel] = useState<"none" | "settings" | "projects">("none");
  const abortRef = useRef<AbortController | null>(null);
  const importRef = useRef<HTMLInputElement | null>(null);

  // Tìm & thay
  const [find, setFind] = useState("");
  const [replace, setReplace] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [wholeWord, setWholeWord] = useState(true);
  const [rules, setRules] = useState<ReplaceRule[]>([]);

  // Cài đặt prompt
  const [systemInstruction, setSystemInstruction] = useState("");
  const [customPrompt, setCustomPrompt] = useState("");
  const [settingsDefault, setSettingsDefault] = useState(true);

  // Giọng đọc
  const [voice, setVoice] = useState("Charon");
  const [audioUrl, setAudioUrl] = useState("");
  const [ttsBusy, setTtsBusy] = useState(false);

  useEffect(() => {
    localStorage.setItem(STORE, JSON.stringify(projects.slice(0, 50)));
  }, [projects]);

  useEffect(() => {
    void refreshStatus();
    void fetch("/api/script/rules").then((res) => res.json()).then((body: { rules?: ReplaceRule[] }) => setRules(body.rules ?? [])).catch(() => undefined);
    void fetch("/api/script/settings").then((res) => res.json()).then((body: { systemInstruction?: string; customPrompt?: string; isDefault?: boolean }) => {
      setSystemInstruction(body.systemInstruction ?? DEFAULT_SYSTEM_INSTRUCTION);
      setCustomPrompt(body.customPrompt ?? DEFAULT_USER_PROMPT_TEMPLATE);
      setSettingsDefault(body.isDefault !== false);
    }).catch(() => undefined);
    return () => abortRef.current?.abort();
  }, []);

  useEffect(() => () => {
    if (audioUrl) URL.revokeObjectURL(audioUrl);
  }, [audioUrl]);

  // Mở từ trợ lý AI: điền sẵn rồi chạy đúng thao tác.
  const launchedRef = useRef(0);
  useEffect(() => {
    if (!launch || launchedRef.current === launch.nonce) return;
    launchedRef.current = launch.nonce;
    if (launch.action === "write") {
      const fresh = { ...newProject(launch.topic?.slice(0, 80) || "Kịch bản mới"), topic: launch.topic ?? "", contentFocus: launch.contentFocus ?? "" };
      setProjects((list) => [fresh, ...list]);
      setCurrentId(fresh.id);
      setToast("Đã điền Topic/Content_Focus từ trợ lý. Kiểm tra rồi bấm 1-Click.");
    } else if (launch.action === "phonetics") {
      setToast("Xem mục Phát âm bên phải rồi bấm Sửa tự động.");
    } else if (launch.action === "expand") {
      if (launch.note) setInstruction(launch.note);
      setToast("Kiểm tra yêu cầu mở rộng rồi bấm Mở rộng.");
    }
  }, [launch]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 3500);
    return () => clearTimeout(timer);
  }, [toast]);

  async function refreshStatus() {
    try {
      const response = await fetch("/api/script/status");
      if (response.ok) {
        const body = (await response.json()) as Status;
        setStatus(body);
        setVoice((value) => (body.tts.voices.includes(value) ? value : body.tts.defaultVoice));
      }
    } catch {
      /* server cũ chưa có route */
    }
  }

  function update(patch: Partial<Project>) {
    setProjects((list) => list.map((item) => (item.id === current.id ? { ...item, ...patch, wordCount: countWords(patch.script ?? item.script), updatedAt: new Date().toISOString() } : item)));
  }

  function setScript(next: string, remember = true) {
    if (remember && next !== current.script) setUndo((stack) => [...stack.slice(-19), current.script]);
    update({ script: next });
  }

  const split = useMemo(() => autoSplitContentFocus(current.contentFocus), [current.contentFocus]);
  const part1 = current.contentFocusPart1?.trim() ? current.contentFocusPart1 : split.part1;
  const part2 = current.contentFocusPart2?.trim() ? current.contentFocusPart2 : split.part2;

  const shown = running === "p2" ? `${current.script}${current.script && streamed ? "\n\n" : ""}${streamed}` : running ? streamed : current.script;
  const words = countWords(shown);
  const chars = countCharacters(shown);
  const duration = estimateSpokenDuration(words);
  const levels = useMemo(() => parseLevels(current.script), [current.script]);
  const archetypes = useMemo(() => analyzeArchetypes(current.script), [current.script]);
  const delayTags = useMemo(() => countDelayTagsInText(current.script), [current.script]);
  const phonetic = useMemo(() => auditPhoneticTTS(current.script), [current.script]);
  const matches = useMemo(() => countMatchesInText(current.script, find, caseSensitive, wholeWord), [current.script, find, caseSensitive, wholeWord]);
  const percent = Math.min(100, Math.round((words / TARGET_MIN) * 100));
  const band = words === 0 ? "" : words < TARGET_MIN ? "low" : words > TARGET_MAX ? "high" : "ok";

  async function runPart(kind: "p1" | "p2" | "critical" | "expand", base: string, signal: AbortSignal): Promise<string> {
    let text = "";
    setStreamed("");
    setLiveModel("");
    const body =
      kind === "expand"
        ? { script: base, topic: current.topic, contentFocus: current.contentFocus, instruction }
        : { topic: current.topic, contentFocus: current.contentFocus, contentFocusPart1: part1, contentFocusPart2: part2, previousScript: kind === "p2" ? base : kind === "critical" ? base : "", part: kind === "p1" ? 1 : kind === "p2" ? 2 : 0, isReattempt: kind === "critical" };
    const stats = await streamScript(kind === "expand" ? "/api/script/expand" : "/api/script/generate", body, signal, (chunk) => {
      text += chunk;
      setStreamed(text);
    }, setLiveModel);
    const label = kind === "p1" ? "Phần 1" : kind === "p2" ? "Phần 2" : kind === "critical" ? "Critical Expansion" : "Mở rộng";
    setRunStats((list) => [...list.slice(-5), { ...stats, label }]);
    return text.trim();
  }

  async function run(kind: RunKind) {
    if (running) return;
    if (kind !== "expand" && (!current.topic.trim() || !current.contentFocus.trim())) {
      setError("Cần nhập Topic và Content_Focus trước.");
      return;
    }
    if ((kind === "p2" || kind === "expand") && !current.script.trim()) {
      setError(kind === "p2" ? "Chưa có Phần 1 để nối tiếp." : "Chưa có kịch bản để mở rộng.");
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    setError("");
    setRunning(kind);
    const before = current.script;
    try {
      if (kind === "oneclick") {
        setPhase("Phần 1/2: cold open + Movement 1 & 2");
        setRunning("p1");
        const p1 = await runPart("p1", "", controller.signal);
        setScript(p1);
        setPhase("Phần 2/2: Movement 3 & 4 + outro");
        setRunning("p2");
        const p2 = await runPart("p2", p1, controller.signal);
        setUndo((stack) => [...stack.slice(-19), before]);
        update({ script: `${p1}\n\n${p2}` });
        setToast(`Xong 2 phần: ${countWords(`${p1}\n\n${p2}`).toLocaleString("vi-VN")} từ`);
      } else if (kind === "p2") {
        setPhase("Phần 2: Movement 3 & 4 + outro");
        const p2 = await runPart("p2", before, controller.signal);
        setScript(`${before}\n\n${p2}`);
      } else {
        setPhase(kind === "p1" ? "Phần 1: cold open + Movement 1 & 2" : kind === "critical" ? "Critical Expansion: viết lại đủ 3.000+ từ" : "Mở rộng kịch bản");
        const text = await runPart(kind, before, controller.signal);
        if (text) setScript(text);
      }
    } catch (problem) {
      if (controller.signal.aborted) setError("Đã dừng. Phần đã viết dở không được lưu.");
      else setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setRunning(null);
      setPhase("");
      setStreamed("");
      abortRef.current = null;
      void refreshStatus();
    }
  }

  function ask(text: string, label: string, action: () => void) {
    setConfirm({ text, label, action });
  }

  async function copy(text: string, note: string) {
    try {
      await navigator.clipboard.writeText(text);
      setToast(note);
    } catch {
      setToast("Trình duyệt chặn sao chép.");
    }
  }

  async function paste() {
    try {
      const text = await navigator.clipboard.readText();
      if (text) setScript(text);
    } catch {
      setToast("Trình duyệt chặn dán. Dùng Ctrl+V trong ô kịch bản.");
    }
  }

  function replaceAll() {
    if (!find) return;
    const out = applyRulesToText(current.script, [{ id: "once", find, replace, enabled: true, caseSensitive, wholeWord }]);
    if (!out.count) return setToast("Không thấy cụm cần thay (ngoài thẻ delay).");
    setScript(out.text);
    setToast(`Đã thay ${out.count} chỗ (giữ nguyên thẻ delay).`);
  }

  async function saveRules(next: ReplaceRule[] | null) {
    const response = await fetch("/api/script/rules", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(next ? { rules: next } : { reset: true }) });
    const body = (await response.json().catch(() => ({}))) as { rules?: ReplaceRule[]; error?: string };
    if (body.rules) setRules(body.rules);
    else setToast(body.error || "Không lưu được quy tắc.");
  }

  function applyRules() {
    const out = applyRulesToText(current.script, rules);
    if (!out.count) return setToast("Không có chỗ nào khớp quy tắc đang bật.");
    setScript(out.text);
    setToast(`Đã áp ${rules.filter((rule) => rule.enabled).length} quy tắc: ${out.count} chỗ.`);
  }

  async function saveSettings(reset: boolean) {
    const response = await fetch("/api/script/settings", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(reset ? { reset: true } : { systemInstruction, customPrompt }) });
    const body = (await response.json().catch(() => ({}))) as { systemInstruction?: string; customPrompt?: string; isDefault?: boolean; error?: string };
    if (!response.ok) return setToast(body.error || "Không lưu được.");
    setSystemInstruction(body.systemInstruction ?? "");
    setCustomPrompt(body.customPrompt ?? "");
    setSettingsDefault(Boolean(body.isDefault));
    setToast(reset ? "Đã khôi phục prompt mặc định." : "Đã lưu prompt.");
  }

  async function speak() {
    setTtsBusy(true);
    try {
      const response = await fetch("/api/script/tts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: stripAllDelayTags(current.script).cleanText, voice }) });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || `Lỗi ${response.status}`);
      }
      const blob = await response.blob();
      if (audioUrl) URL.revokeObjectURL(audioUrl);
      setAudioUrl(URL.createObjectURL(blob));
    } catch (problem) {
      setToast(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setTtsBusy(false);
      void refreshStatus();
    }
  }

  function importJson(file: File) {
    void file.text().then((text) => {
      try {
        const raw = JSON.parse(text) as unknown;
        const list = (Array.isArray(raw) ? raw : [raw]).map(sanitizeProject).filter((item): item is Project => Boolean(item));
        if (!list.length) throw new Error("Tệp JSON không có kịch bản hợp lệ.");
        setProjects((all) => [...list, ...all.filter((item) => !list.some((row) => row.id === item.id))]);
        setCurrentId(list[0].id);
        setToast(`Đã nhập ${list.length} kịch bản.`);
      } catch (problem) {
        setToast(problem instanceof Error ? problem.message : "JSON lỗi.");
      }
    });
  }

  function toScenes() {
    const { srt, cues, seconds } = scriptToSrt(current.script);
    if (!cues) return setToast("Kịch bản chưa có câu nào để chuyển.");
    ask(`Chuyển ${cues} câu (~${Math.round(seconds / 60)} phút đọc) thành SRT rồi mở như một dự án ảnh mới (chia cảnh 8 giây). Dự án đang mở vẫn còn trong lịch sử. Chưa tốn lượt Flow nào.`, "Chuyển thành cảnh", () => {
      void studio.ingestScript(safeName(current.title || current.topic), srt, stripAllDelayTags(current.script).cleanText).then(() => {
        setToast("Đã tạo cảnh. Đóng xưởng để xem và bấm Tạo prompt.");
        onClose();
      });
    });
  }

  const tts = status?.tts;
  const ttsDisabledReason = !status ? "Đang kiểm tra…" : status.mock ? "Chế độ thử (mock) không gọi giọng thật." : !tts?.available ? tts?.reason || "Cần GEMINI_API_KEY trong .env của server." : tts.usedToday >= tts.limits.rpd ? `Hết ${tts.limits.rpd} lượt miễn phí hôm nay.` : "";

  return (
    <div className="script-studio" role="dialog" aria-label="Xưởng Kịch bản" data-testid="script-studio">
      <header className="ss-head">
        <b title="Viết câu chuyện mới bằng AI, sau đó chuyển thành cảnh">Viết kịch bản AI</b>
        <small className="ss-sub" data-testid="script-sub">Viết câu chuyện mới bằng AI, sau đó chuyển thành cảnh</small>
        <select value={current.id} onChange={(event) => setCurrentId(event.target.value)} aria-label="Chọn kịch bản">
          {projects.map((item) => <option key={item.id} value={item.id}>{item.title || "(chưa đặt tên)"} · {item.wordCount.toLocaleString("vi-VN")} từ</option>)}
        </select>
        <button type="button" onClick={() => { const fresh = newProject(); setProjects((list) => [fresh, ...list]); setCurrentId(fresh.id); }}><Plus size={14} /> Mới</button>
        <button type="button" onClick={() => setPanel(panel === "projects" ? "none" : "projects")}>Quản lý</button>
        <button type="button" onClick={() => setPanel(panel === "settings" ? "none" : "settings")} data-testid="script-settings-open"><Settings2 size={14} /> Prompt</button>
        <span className="ss-model">{status ? (status.mock ? "Chế độ thử (mock)" : status.serverKey ? `Khóa server · ${status.models.join(" → ")}` : status.ready ? "Khóa trình duyệt" : "Chưa có khóa Gemini") : ""}</span>
        <button type="button" className="icon" onClick={onClose} aria-label="Đóng xưởng kịch bản"><X size={16} /></button>
      </header>

      {panel === "projects" ? (
        <div className="ss-panel" data-testid="script-projects">
          <label>Tên kịch bản <input value={current.title} onChange={(event) => update({ title: event.target.value })} aria-label="Tên kịch bản" /></label>
          <ul>
            {projects.map((item) => (
              <li key={item.id}>
                <button type="button" className={item.id === current.id ? "active" : ""} onClick={() => setCurrentId(item.id)}>{item.title || "(chưa đặt tên)"}</button>
                <small>{item.wordCount.toLocaleString("vi-VN")} từ · {new Date(item.updatedAt).toLocaleString("vi-VN")}</small>
                <button type="button" className="icon" aria-label={`Xoá ${item.title}`} onClick={() => ask(`Xoá kịch bản "${item.title}"? Không hoàn tác được.`, "Xoá", () => {
                  setProjects((list) => {
                    const next = list.filter((row) => row.id !== item.id);
                    const safe = next.length ? next : [newProject()];
                    if (item.id === currentId) setCurrentId(safe[0].id);
                    return safe;
                  });
                })}><Trash2 size={13} /></button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {panel === "settings" ? (
        <div className="ss-panel settings" data-testid="script-settings">
          <p className="card-cost">Prompt lấy nguyên văn từ app "Kịch bản fin". Lưu trên server (dùng chung mọi trình duyệt). {settingsDefault ? "Đang dùng mặc định." : "Đã chỉnh sửa."}</p>
          <label>systemInstruction<textarea rows={10} value={systemInstruction} onChange={(event) => setSystemInstruction(event.target.value)} aria-label="systemInstruction" /></label>
          <label>Mẫu userPrompt (phải còn {"{{Topic}}"} và {"{{Content_Focus}}"})<textarea rows={8} value={customPrompt} onChange={(event) => setCustomPrompt(event.target.value)} aria-label="Mẫu userPrompt" /></label>
          <div className="card-actions">
            <button type="button" className="primary" onClick={() => void saveSettings(false)}>Lưu prompt</button>
            <button type="button" onClick={() => ask("Khôi phục systemInstruction và userPrompt về mặc định? Bản chỉnh sửa sẽ mất.", "Khôi phục", () => void saveSettings(true))}>Khôi phục mặc định</button>
          </div>
        </div>
      ) : null}

      <div className="ss-body">
        <section className="ss-setup">
          <div className="ss-presets">
            <span>Gợi ý mẫu:</span>
            {PRESETS.map((preset) => (
              <button key={preset.id} type="button" title={preset.description} onClick={() => update({ title: preset.title, topic: preset.topic, contentFocus: preset.contentFocus, contentFocusPart1: preset.contentFocusPart1 || "", contentFocusPart2: preset.contentFocusPart2 || "" })}>
                {preset.title.split("&")[0].trim()}
              </button>
            ))}
          </div>
          <label>{"{{Topic}}"} <small>Chủ đề cốt lõi & tiền đề tài chính âm thầm</small>
            <input value={current.topic} onChange={(event) => update({ topic: event.target.value })} aria-label="Topic" disabled={Boolean(running)} />
          </label>
          <label>{"{{Content_Focus}}"} <small>Bối cảnh, nhân vật, diễn biến</small>
            <textarea rows={6} value={current.contentFocus} onChange={(event) => update({ contentFocus: event.target.value, contentFocusPart1: "", contentFocusPart2: "" })} aria-label="Content_Focus" disabled={Boolean(running)} />
          </label>
          <details className="ss-split">
            <summary>Chia Content_Focus cho 2 phần (tự động: {split.method}{split.markerFound ? ` · "${split.markerFound}"` : ""})</summary>
            <label>Phần 1 (cold open + Movement 1 & 2)<textarea rows={3} value={part1} onChange={(event) => update({ contentFocusPart1: event.target.value })} aria-label="Content_Focus phần 1" /></label>
            <label>Phần 2 (Movement 3 & 4 + outro)<textarea rows={3} value={part2} onChange={(event) => update({ contentFocusPart2: event.target.value })} aria-label="Content_Focus phần 2" /></label>
          </details>
          <div className="ss-actions">
            <button type="button" className="primary" disabled={Boolean(running)} onClick={() => void run("oneclick")} data-testid="script-oneclick"><Wand2 size={14} /> 1-Click: viết đủ 2 phần</button>
            <button type="button" disabled={Boolean(running)} onClick={() => void run("p1")}>Tạo riêng P1</button>
            <button type="button" disabled={Boolean(running) || !current.script.trim()} onClick={() => void run("p2")}>Nối tiếp P2</button>
            <button type="button" disabled={Boolean(running)} onClick={() => ask("Critical Expansion viết lại TOÀN BỘ kịch bản 3.000+ từ trong 1 lượt (thay bản hiện tại, có thể Hoàn tác). Tiếp tục?", "Viết lại", () => void run("critical"))}>Critical Expansion (3,000+ Words)</button>
          </div>
          <div className="ss-expand">
            <input value={instruction} onChange={(event) => setInstruction(event.target.value)} placeholder="Yêu cầu mở rộng (tuỳ chọn), vd: thêm phép tính lãi kép ở Movement 3" aria-label="Yêu cầu mở rộng" disabled={Boolean(running)} />
            <button type="button" disabled={Boolean(running) || !current.script.trim()} onClick={() => void run("expand")}>Mở rộng</button>
          </div>
          {running ? (
            <div className="ss-running" data-testid="script-running">
              <span>{phase}{liveModel ? ` · ${liveModel}` : ""} · {countWords(streamed).toLocaleString("vi-VN")} từ</span>
              <button type="button" onClick={() => abortRef.current?.abort()}><Square size={12} /> Dừng</button>
            </div>
          ) : null}
          {error ? <p className="card-note error" role="alert">{error}</p> : null}
          {runStats.length ? (
            <ul className="ss-stats" data-testid="script-stats">
              {runStats.map((row, index) => <li key={index}>{row.label}: {row.words.toLocaleString("vi-VN")} từ · {(row.ms / 1000).toFixed(1)} s · {row.model}</li>)}
            </ul>
          ) : null}

          <h4>Kiểm tra cấu trúc</h4>
          <ul className="ss-check">
            <li>Movement: {levels.length ? levels.map((level) => `${level.levelNumber} (${level.wordCount} từ)`).join(" · ") : "chưa thấy tiêu đề"}</li>
            <li>Thẻ delay: {delayTags}</li>
            <li className={archetypes.protagonist ? "ok" : ""}>You (nhân vật chính): {archetypes.protagonist ? "có" : "chưa"}</li>
            <li className={archetypes.statusChaser ? "ok" : ""}>Người chạy theo địa vị: {archetypes.statusChaser ? "có" : "chưa"}</li>
            <li className={archetypes.mentor ? "ok" : ""}>Người dẫn dắt: {archetypes.mentor ? "có" : "chưa"}</li>
            <li className={archetypes.humanAnchor ? "ok" : ""}>Điểm neo con người: {archetypes.humanAnchor ? "có" : "chưa"}</li>
          </ul>
        </section>

        <section className="ss-editor">
          <div className="ss-meter" data-testid="script-meter">
            <span className={`words ${band}`}><b data-testid="script-words">{words.toLocaleString("vi-VN")}</b> / 3,000–4,000 từ (24–30 phút)</span>
            <span>{chars.toLocaleString("vi-VN")} ký tự</span>
            <span>Đọc ~{duration.formatted} (128 từ/phút)</span>
            <div className="bar"><i style={{ width: `${percent}%` }} className={band} /></div>
          </div>
          <div className="ss-toolbar">
            <button type="button" onClick={() => void paste()} disabled={Boolean(running)}><ClipboardPaste size={13} /> Dán</button>
            <button type="button" onClick={() => void copy(current.script, "Đã sao chép.")}><ClipboardCopy size={13} /> Sao chép</button>
            <button type="button" onClick={() => void copy(stripAllDelayTags(current.script).cleanText, "Đã sao chép (bỏ thẻ delay).")}>Sao chép bỏ thẻ delay</button>
            <button type="button" disabled={!undo.length || Boolean(running)} onClick={() => { const last = undo[undo.length - 1]; setUndo((stack) => stack.slice(0, -1)); update({ script: last }); }} data-testid="script-undo"><Undo2 size={13} /> Hoàn tác ({undo.length})</button>
            <button type="button" disabled={!current.script || Boolean(running)} onClick={() => ask("Xoá toàn bộ nội dung kịch bản? (Có thể Hoàn tác)", "Xoá", () => setScript(""))}><Trash2 size={13} /> Xoá</button>
          </div>
          <textarea className="ss-text" value={shown} readOnly={Boolean(running)} onChange={(event) => update({ script: event.target.value })} aria-label="Nội dung kịch bản" spellCheck={false} />
          <div className="ss-toolbar">
            <button type="button" disabled={!current.script} onClick={() => download(`${safeName(current.title)}-sach.txt`, stripAllDelayTags(current.script).cleanText, "text/plain;charset=utf-8")}><Download size={13} /> .txt sạch</button>
            <button type="button" disabled={!current.script} onClick={() => download(`${safeName(current.title)}-goc.txt`, current.script, "text/plain;charset=utf-8")}>.txt gốc (có thẻ delay)</button>
            <button type="button" onClick={() => download(`${safeName(current.title)}.json`, JSON.stringify({ ...current, wordCount: countWords(current.script) }, null, 2), "application/json")}>JSON</button>
            <button type="button" onClick={() => importRef.current?.click()}><FileUp size={13} /> Nhập JSON</button>
            <input ref={importRef} type="file" accept=".json,application/json" hidden onChange={(event) => { const file = event.target.files?.[0]; if (file) importJson(file); event.target.value = ""; }} data-testid="script-import" />
            <button type="button" className="primary" disabled={!current.script.trim() || Boolean(running)} onClick={toScenes} data-testid="script-to-scenes"><Film size={13} /> Chuyển kịch bản thành cảnh</button>
          </div>
        </section>

        <aside className="ss-tools">
          <h4>Phát âm cho giọng đọc</h4>
          {phonetic.length ? (
            <>
              <ul className="ss-phon" data-testid="script-phonetics">
                {phonetic.map((issue) => <li key={issue.original}><code>{issue.original}</code> → {issue.recommended} <small>×{issue.count}</small></li>)}
              </ul>
              <button type="button" disabled={Boolean(running)} onClick={() => { setScript(applyAutoPhoneticFixes(current.script)); setToast("Đã sửa phát âm."); }} data-testid="script-phonetics-fix">Sửa tự động ({phonetic.reduce((sum, issue) => sum + issue.count, 0)} chỗ)</button>
            </>
          ) : <p className="qa-ok">Không thấy từ viết tắt/số cần sửa.</p>}

          <h4>Tìm & thay</h4>
          <input value={find} onChange={(event) => setFind(event.target.value)} placeholder="Tìm" aria-label="Tìm" />
          <input value={replace} onChange={(event) => setReplace(event.target.value)} placeholder="Thay bằng" aria-label="Thay bằng" />
          <div className="ss-toggles">
            <label><input type="checkbox" checked={caseSensitive} onChange={(event) => setCaseSensitive(event.target.checked)} /> Phân biệt hoa/thường</label>
            <label><input type="checkbox" checked={wholeWord} onChange={(event) => setWholeWord(event.target.checked)} /> Nguyên từ</label>
          </div>
          <small data-testid="script-matches">{find ? `${matches} chỗ khớp (không tính trong thẻ delay)` : "Thẻ delay luôn được giữ nguyên."}</small>
          <div className="card-actions">
            <button type="button" disabled={!find || !matches || Boolean(running)} onClick={replaceAll}>Thay tất cả</button>
            <button type="button" disabled={!find} onClick={() => void saveRules([...rules, { id: `r-${Date.now().toString(36)}`, find, replace, enabled: true, caseSensitive, wholeWord }])}>Lưu thành quy tắc</button>
          </div>
          <h4>Quy tắc đã lưu ({rules.filter((rule) => rule.enabled).length}/{rules.length} bật)</h4>
          <ul className="ss-rules" data-testid="script-rules">
            {rules.map((rule) => (
              <li key={rule.id}>
                <input type="checkbox" checked={rule.enabled} aria-label={`Bật quy tắc ${rule.find}`} onChange={(event) => void saveRules(rules.map((row) => (row.id === rule.id ? { ...row, enabled: event.target.checked } : row)))} />
                <code>{rule.find}</code> → {rule.replace || <i>(xoá)</i>}
                <button type="button" className="icon" aria-label={`Xoá quy tắc ${rule.find}`} onClick={() => void saveRules(rules.filter((row) => row.id !== rule.id))}><Trash2 size={12} /></button>
              </li>
            ))}
          </ul>
          <div className="card-actions">
            <button type="button" disabled={!rules.some((rule) => rule.enabled) || Boolean(running)} onClick={applyRules} data-testid="script-rules-apply">Áp tất cả quy tắc</button>
            <button type="button" onClick={() => ask("Khôi phục danh sách quy tắc mặc định (15 quy tắc từ replace_rules.json)?", "Khôi phục", () => void saveRules(null))}>Mặc định</button>
          </div>

          <h4><Volume2 size={13} /> Nghe thử giọng (600 ký tự đầu)</h4>
          {tts ? <small>{tts.model} · miễn phí {tts.limits.rpd} lượt/ngày · đã dùng {tts.usedToday}/{tts.limits.rpd}</small> : null}
          <div className="card-actions">
            <select value={voice} onChange={(event) => setVoice(event.target.value)} aria-label="Giọng đọc" disabled={!tts}>
              {(tts?.voices ?? ["Charon"]).map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
            <button type="button" disabled={Boolean(ttsDisabledReason) || ttsBusy || !current.script.trim()} onClick={() => void speak()} title={ttsDisabledReason}><Play size={13} /> {ttsBusy ? "Đang đọc…" : "Nghe thử"}</button>
          </div>
          {ttsDisabledReason ? <small className="muted" data-testid="script-tts-reason">{ttsDisabledReason}</small> : null}
          {audioUrl ? <audio controls src={audioUrl} autoPlay /> : null}
        </aside>
      </div>

      {confirm ? (
        <div className="ss-confirm" role="alertdialog" aria-label="Xác nhận">
          <p>{confirm.text}</p>
          <div className="card-actions">
            <button type="button" className="primary" onClick={() => { const action = confirm.action; setConfirm(null); action(); }}>{confirm.label}</button>
            <button type="button" onClick={() => setConfirm(null)}>Huỷ</button>
          </div>
        </div>
      ) : null}
      {toast ? <div className="ss-toast" role="status">{toast}</div> : null}
    </div>
  );
}
