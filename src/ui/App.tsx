import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { isMockResult } from "../core/pipeline.js";
import {
  BarChart3, Check, ChevronDown, Copy, Download, Ellipsis, FileUp, FlaskConical, LayoutGrid, Moon,
  PanelLeft, Search, Settings, Sparkles, Square, Sun, Users, FileText, ScrollText, MessageSquareText, Film,
  History, Image as ImageIcon, RefreshCw, Layers, Bot, WandSparkles,
} from "lucide-react";
import { parseCues } from "../core/srt.js";
import { flowScenes } from "../core/export.js";
import { composeFlowPrompt, referencesFor } from "../core/flow.js";
import type { DialogueAction } from "../core/dialogueAi.js";
import type { SceneResult } from "../core/types.js";
import { AssistantPanel } from "./AssistantPanel.js";
import { FlowPanel } from "./FlowPanel.js";
import { ScriptStudio, type ScriptLaunch } from "./ScriptStudio.js";
import { ShareLink } from "./ShareLink.js";
import { ShotsEditor } from "./ShotsEditor.js";
import { downloadNameOf, imageUrl, useFlow, type FlowHook } from "./useFlow.js";
import { useProjects } from "./useProjects.js";
import { ProjectSwitcher } from "./r2/ProjectSwitcher.js";
import { CharactersPanel } from "./CharactersPanel.js";
import { loadStills, saveStills } from "./storage.js";
import { formatElapsed, useStudio } from "./useStudio.js";
import { CommandBar, type Command } from "./r2/CommandBar.js";
import { HistoryDialog, ReportDialog, SettingsDrawer } from "./r2/Dialogs.js";
import { DragOverlay, DropZone, ParsePanel, type ImportJob } from "./r2/Importer.js";
import { Dropdown } from "./r2/Menu.js";
import { ProgressRing, StageRing } from "./r2/Ring.js";
import { Step1 } from "./r2/Step1.js";
import { DialogueCard, Hero, PromptCard, STYLES } from "./r2/Step2.js";
import { Step3, type FlowTile } from "./r2/Step3.js";
import { sceneSpan, shortTime, stagesOf } from "./r2/dialogue.js";

const FIXTURE_PROMPT = "A cinematic wide shot of a city street at 8:03 AM on a gray Monday at the end of winter. Overcast sky, leafless trees, wet pavement, people in coats walking, calm and realistic mood.";
const FIXTURE_STILLS = ["/fixtures/still-1.jpg", "/fixtures/still-2.jpg", "/fixtures/still-3.jpg", "/fixtures/still-4.jpg"];
const STEP_KEY = "storyprompt.step.v1";

type Bucket = "waiting" | "done" | "review";
type Step = 1 | 2 | 3;

type SceneRowProps = { sceneId: string; label: string; fullTitle: string; time: string; thumb?: string; active: boolean; land: boolean; index: number; status: Bucket; stagesKey: string; onSelect: (id: string) => void };

/** Một dòng trong danh sách cảnh. memo: hỏi trạng thái job/Flow mỗi vài giây không vẽ lại cả 176 dòng. */
const SceneRow = memo(function SceneRow({ sceneId, label, fullTitle, time, thumb, active, land, index, status, stagesKey, onSelect }: SceneRowProps) {
  return (
    <button
      type="button"
      className={`scene row${active ? " active" : ""}${land ? " land" : ""}`}
      style={{ ["--i" as string]: index }}
      data-status={status}
      title={`#${sceneId} ${fullTitle}`}
      aria-current={active ? "true" : undefined}
      onClick={() => onSelect(sceneId)}
    >
      <span className="th">{thumb ? <img src={thumb} alt="" loading="lazy" decoding="async" /> : <span className="mono">{sceneId.slice(-2)}</span>}</span>
      <span className="tx">
        <b><span className="mono">{sceneId}</span> {label}</b>
        <small className="mono">{time}</small>
      </span>
      <StageRing stages={stagesKey.split(",") as Parameters<typeof StageRing>[0]["stages"]} />
    </button>
  );
});

function bucket(status?: string): Bucket {
  if (status === "accepted" || status === "edited") return "done";
  if (status === "failed" || status === "rejected" || status === "missing") return "review";
  return "waiting";
}

function readDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

/** Các cảnh con trong job Flow của một cảnh: chính nó hoặc các shot "<id>-sN". */
function flowRowsOf(flow: FlowHook, sceneId: string) {
  return (flow.job?.scenes ?? []).filter((row) => row.sceneId === sceneId || row.sceneId.startsWith(`${sceneId}-s`));
}

function flowTile(flow: FlowHook, sceneId: string): FlowTile | null {
  if (!flow.jobId) return null;
  const rows = flowRowsOf(flow, sceneId);
  if (!rows.length) return null;
  const first = rows.flatMap((row) => row.images)[0];
  const count = rows.reduce((sum, row) => sum + row.images.length, 0);
  const status = rows.some((row) => row.status === "running")
    ? "running"
    : rows.some((row) => row.status === "failed")
      ? "failed"
      : rows.every((row) => row.status === "done" || row.status === "skipped")
        ? (rows.every((row) => row.status === "skipped") ? "skipped" : "done")
        : "pending";
  return {
    url: first ? imageUrl(flow.jobId, first.file) : undefined,
    download: first ? imageUrl(flow.jobId, first.file, true) : undefined,
    downloadName: first ? downloadNameOf(flow.job?.scenes, first.file) : undefined,
    status,
    count,
    error: rows.find((row) => row.error)?.error,
  };
}

async function postDialogue(action: DialogueAction, lines: { speaker: string; text: string }[], body: Record<string, unknown>) {
  const response = await fetch("/api/script/dialogue", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, lines, ...body }) });
  const data = (await response.json().catch(() => ({}))) as { lines?: string[]; error?: string };
  if (!response.ok || !Array.isArray(data.lines)) throw new Error(data.error || `Lỗi ${response.status}`);
  return data.lines;
}

const STEPS: { id: Step; label: string; icon: typeof ScrollText }[] = [
  { id: 1, label: "Kịch bản gốc", icon: ScrollText },
  { id: 2, label: "Lời thoại & Prompt", icon: MessageSquareText },
  { id: 3, label: "Tạo ảnh", icon: Film },
];

export function App() {
  const studio = useStudio();
  const fileRef = useRef<HTMLInputElement>(null);
  const imageRef = useRef<HTMLInputElement>(null);
  const imageTarget = useRef<string | null>(null);
  const fixtureStarted = useRef(false);
  const [listFilter, setListFilter] = useState<Bucket | "all">("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [notice, setNotice] = useState<{ text: string; bad?: boolean } | null>(null);
  const [stills, setStills] = useState<Record<string, string[]>>({});
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [saveState, setSaveState] = useState<"idle" | "unsaved" | "saving" | "saved" | "failed">("idle");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [confirmClear, setConfirmClear] = useState(false);
  const [zoom, setZoom] = useState(false);
  const [photo, setPhoto] = useState(0);
  const [step, setStepState] = useState<Step>(() => {
    const saved = Number(localStorage.getItem(STEP_KEY));
    return saved === 1 || saved === 3 ? saved : 2;
  });
  const [palette, setPalette] = useState(false);
  const [job, setJob] = useState<ImportJob | null>(null);
  const [landing, setLanding] = useState(false);
  const [errKey, setErrKey] = useState(0);
  const [drag, setDrag] = useState<{ kind: "srt" | "image" | "bad"; x: number; y: number } | null>(null);
  const [runningSince, setRunningSince] = useState<Record<string, number>>({});
  const projects = useProjects(studio);
  // Mỗi dự án giữ job ảnh Flow riêng (lưu ở server), chưa có dự án thì theo file đang mở.
  const flow = useFlow(projects.current?.id || studio.project, studio.fileName, projects.current?.flowJobId ?? "");
  useEffect(() => {
    projects.syncFlow(flow.jobId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flow.jobId, projects.current?.id]);
  const [charsOpen, setCharsOpen] = useState(false);
  const [flowOpen, setFlowOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [scriptOpen, setScriptOpen] = useState(false);
  const [scriptLaunch, setScriptLaunch] = useState<ScriptLaunch | null>(null);

  const hasScenes = studio.scenes.length > 0;
  const sceneCount = useRef(0);
  sceneCount.current = studio.scenes.length;

  const setStep = useCallback((value: Step) => {
    setStepState(value);
    localStorage.setItem(STEP_KEY, String(value));
  }, []);
  const say = useCallback((text: string, bad = false) => setNotice({ text, bad }), []);

  useEffect(() => {
    document.body.classList.toggle("dark", studio.theme === "dark");
  }, [studio.theme]);

  useEffect(() => {
    if (fixtureStarted.current) return;
    if (!new URLSearchParams(window.location.search).has("fixture")) return;
    fixtureStarted.current = true;
    void (async () => {
      const text = await fetch("/fixtures/voice-fin-001.srt").then((response) => response.text());
      await studio.onFile(new File([text], "voice fin 001.srt", { type: "application/x-subrip" }));
      setStills({ "001": FIXTURE_STILLS });
      const cinematic = STYLES.find((item) => item.id === "cinematic") ?? STYLES[0];
      studio.setSettings({ ...studio.settings, prefix: cinematic.prefix, footer: cinematic.footer });
    })();
  }, [studio]);

  useEffect(() => {
    if (!studio.scenes.length) {
      setSelectedId(null);
      return;
    }
    if (!selectedId || !studio.scenes.some((scene) => scene.sceneId === selectedId)) {
      setSelectedId(studio.scenes[0].sceneId);
    }
  }, [studio.scenes, selectedId]);

  useEffect(() => setPhoto(0), [selectedId]);

  // Drafts are keyed by scene id, so a different project must start clean.
  useEffect(() => {
    setDrafts({});
    setSaveState("idle");
  }, [studio.project]);

  useEffect(() => {
    if (!studio.project) return;
    let cancel = false;
    void loadStills(studio.project).then((rows) => {
      if (!cancel && rows) setStills((current) => ({ ...rows, ...current }));
    });
    return () => {
      cancel = true;
    };
  }, [studio.project]);

  useEffect(() => {
    if (!studio.project) return;
    void saveStills(studio.project, stills);
  }, [studio.project, stills]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 2200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    setRunningSince((current) => {
      const next: Record<string, number> = {};
      for (const row of studio.results) if (row.status === "running") next[row.sceneId] = current[row.sceneId] ?? Date.now();
      const same = Object.keys(next).length === Object.keys(current).length && Object.keys(next).every((key) => current[key] === next[key]);
      return same ? current : next;
    });
  }, [studio.results]);

  const counts = useMemo(() => {
    const done = studio.results.filter((row) => bucket(row.status) === "done").length;
    const review = studio.results.filter((row) => bucket(row.status) === "review").length;
    const waiting = Math.max(0, studio.scenes.length - done - review);
    const pct = studio.scenes.length ? Math.round((done / studio.scenes.length) * 100) : 0;
    return { done, review, waiting, pct };
  }, [studio.results, studio.scenes.length]);

  const resultOf = useMemo(() => new Map(studio.results.map((row) => [row.sceneId, row])), [studio.results]);
  const visibleScenes = studio.scenes.filter((scene) => listFilter === "all" || bucket(resultOf.get(scene.sceneId)?.status) === listFilter);
  const selected = studio.scenes.find((scene) => scene.sceneId === selectedId) ?? studio.scenes[0];
  const selectedResult = selected ? resultOf.get(selected.sceneId) : undefined;
  const selectedIndex = selected ? studio.scenes.findIndex((scene) => scene.sceneId === selected.sceneId) : -1;
  const usable = studio.results.some((row) => row.prompt && (row.status === "accepted" || row.status === "edited"));
  const flowImages = useMemo(
    () => (selected && flow.jobId ? flowRowsOf(flow, selected.sceneId).flatMap((row) => row.images.map((image) => imageUrl(flow.jobId, image.file))) : []),
    [selected, flow],
  );
  const manualImages = selected ? stills[selected.sceneId] ?? [] : [];
  // Ảnh Flow thật đứng trước, ảnh tự thêm (nút "+") đứng sau.
  const images = useMemo(() => [...flowImages, ...manualImages], [flowImages, manualImages]);
  const running = studio.phase === "running";
  const thumbOf = useCallback((sceneId: string) => flowTile(flow, sceneId)?.url ?? stills[sceneId]?.[0], [flow, stills]);
  const withImages = studio.scenes.filter((scene) => thumbOf(scene.sceneId)).length;
  // Prompt gửi sang Flow: đã gắn @Tên + khối phong cách; tỷ lệ chọn trong cài đặt Flow nên không thêm "--ar". Cảnh có shot tách thành "<id>-sN".
  const flowInputs = useMemo(
    () =>
      flowScenes(studio.scenes, studio.results, { prefix: studio.settings.prefix, footer: studio.settings.footer, roster: studio.knownNames, aspectRatio: studio.settings.aspectRatio, arSuffix: false }).map((scene) => ({
        sceneId: scene.id,
        prompt: scene.prompt,
        references: scene.references,
      })),
    [studio.scenes, studio.results, studio.settings.prefix, studio.settings.footer, studio.settings.aspectRatio, studio.knownNames],
  );
  const mockPrompts = useMemo(() => studio.results.filter((row) => row.prompt.trim() && isMockResult(row)).length, [studio.results]);
  const realPrompts = useMemo(() => studio.results.filter((row) => row.prompt.trim() && (row.status === "accepted" || row.status === "edited") && !isMockResult(row)).length, [studio.results]);
  const flowComposed = useCallback((text: string, result?: SceneResult) => (text
    ? composeFlowPrompt(text, result?.visibleCast ?? [], studio.settings.prefix, studio.settings.footer, studio.settings.arSuffix ? studio.settings.aspectRatio : undefined)
    : ""), [studio.settings]);
  const flowLabel = flow.summary && flow.running ? `Ảnh ${flow.summary.done}/${flow.summary.total}` : "Tạo ảnh";
  const isFixture = typeof window !== "undefined" && new URLSearchParams(window.location.search).has("fixture");
  const prompt = selected ? drafts[selected.sceneId] ?? (selectedResult?.prompt || (selected.sceneId === "001" && isFixture ? FIXTURE_PROMPT : "")) : "";
  const styleId = STYLES.find((item) => item.footer === studio.settings.footer)?.id ?? "flat";

  /* ---------- autosave ---------- */
  // studio/selected đổi danh tính mỗi lần render (Flow, job nền, link chia sẻ đều poll), nên đọc qua ref:
  // bộ hẹn giờ 800 ms chỉ đặt lại khi nội dung nháp hoặc cảnh đổi, không bị reset liên tục.
  const autosaveRef = useRef({ studio, selected, selectedResult });
  autosaveRef.current = { studio, selected, selectedResult };
  const draftText = selected ? drafts[selected.sceneId] : undefined;
  const savedPrompt = selectedResult?.prompt ?? "";
  useEffect(() => {
    const { selected } = autosaveRef.current;
    if (!selected) return;
    const text = draftText;
    if (text === undefined || text === savedPrompt) return;
    setSaveState("unsaved");
    const timer = window.setTimeout(() => {
      void (async () => {
        const { studio, selectedResult } = autosaveRef.current;
        setSaveState("saving");
        try {
          const stored = await studio.saveEdit(selected.sceneId, {
            title: selected.cutReason || selected.title,
            environment: selectedResult?.environment || "",
            prompt: text,
            cast: selectedResult?.visibleCast.join(", ") || "",
          });
          setSaveState(stored ? "saved" : "failed");
          if (stored) setSavedAt(Date.now());
        } catch {
          setSaveState("failed");
        }
      })();
    }, 800);
    return () => window.clearTimeout(timer);
  }, [draftText, savedPrompt, selected?.sceneId]);

  const saveNow = useCallback(async () => {
    if (!selected) return false;
    try {
      const ok = Boolean(await studio.saveEdit(selected.sceneId, { title: selected.cutReason || selected.title, environment: selectedResult?.environment || "", prompt, cast: selectedResult?.visibleCast.join(", ") || "" }));
      setSaveState(ok ? "saved" : "failed");
      if (ok) setSavedAt(Date.now());
      return ok;
    } catch {
      setSaveState("failed");
      return false;
    }
  }, [studio, selected, selectedResult, prompt]);

  /* ---------- files ---------- */
  const openFile = useCallback(() => fileRef.current?.click(), []);

  const startImport = useCallback(async (file: File) => {
    const text = await file.text();
    const isTxt = /\.txt$/i.test(file.name) || !text.includes("-->");
    const lines = isTxt
      ? text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line, i) => ({ tc: `dòng ${String(i + 1).padStart(3, "0")}`, text: line }))
      : parseCues(text).map((cue) => ({ tc: `${cue.start.slice(0, 8)} → ${cue.end.slice(0, 8)}`, text: cue.text.replace(/<[^>]*>/g, "").replace(/\n+/g, " ") }));
    if (lines.length) setJob({ id: Date.now(), name: file.name, lines: lines.slice(0, 600) });
    await studio.onFile(file);
  }, [studio]);

  const finishImport = useCallback(() => {
    const name = job?.name ?? "";
    setJob(null);
    if (!sceneCount.current) return;
    setLanding(true);
    window.setTimeout(() => setLanding(false), 1600);
    setStep(2);
    setListFilter("all");
    say(`Đã nhập ${sceneCount.current} cảnh · ${name}`);
  }, [job, say, setStep]);

  const addImages = useCallback(async (sceneId: string, pictures: File[]) => {
    const urls = await Promise.all(pictures.map((file) => readDataUrl(file)));
    setStills((current) => ({ ...current, [sceneId]: [...(current[sceneId] ?? []), ...urls] }));
  }, []);

  const takeFiles = useCallback((list: FileList | File[]) => {
    const files = [...list];
    const script = files.find((file) => /\.(srt|txt)$/i.test(file.name));
    const pictures = files.filter((file) => file.type.startsWith("image/"));
    if (script) {
      void startImport(script);
      return;
    }
    if (pictures.length && selected) {
      void addImages(selected.sceneId, pictures);
      say(`Đã thêm ${pictures.length} ảnh cho cảnh #${selected.sceneId}`);
      return;
    }
    if (files.length) {
      setErrKey((value) => value + 1);
      say("Chỉ nhận file .srt hoặc .txt", true);
    }
  }, [startImport, addImages, selected, say]);

  const loadSample = useCallback(async () => {
    const response = await fetch("/samples/nha-ben-song-20.srt");
    if (!response.ok) return say("Không tải được file mẫu.", true);
    await startImport(new File([await response.text()], "nha-ben-song-20.srt", { type: "application/x-subrip" }));
  }, [startImport, say]);

  /* ---------- window drag & drop ---------- */
  const takeRef = useRef(takeFiles);
  takeRef.current = takeFiles;
  const scenesRef = useRef(hasScenes);
  scenesRef.current = hasScenes;
  useEffect(() => {
    let depth = 0;
    let raf = 0;
    const kindOf = (event: DragEvent): "srt" | "image" | "bad" => {
      const items = [...(event.dataTransfer?.items ?? [])].filter((item) => item.kind === "file");
      if (!items.length) return "srt";
      if (items.some((item) => item.type === "" || /subrip|text\/plain|srt/i.test(item.type))) return "srt";
      if (items.some((item) => item.type.startsWith("image/"))) return scenesRef.current ? "image" : "bad";
      return "bad";
    };
    const hasFiles = (event: DragEvent) => [...(event.dataTransfer?.types ?? [])].includes("Files");
    const enter = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      depth += 1;
      setDrag({ kind: kindOf(event), x: event.clientX, y: event.clientY });
    };
    const over = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      const { clientX: x, clientY: y } = event;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setDrag((current) => (current ? { ...current, x, y } : depth > 0 ? { kind: kindOf(event), x, y } : current)));
    };
    const leave = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) setDrag(null);
    };
    const drop = (event: DragEvent) => {
      event.preventDefault();
      depth = 0;
      cancelAnimationFrame(raf);
      setDrag(null);
      if (event.dataTransfer?.files.length) takeRef.current(event.dataTransfer.files);
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
    };
  }, []);

  /* ---------- actions ---------- */
  const copyText = useCallback(async (value: string) => {
    if (!value) return say("Chưa có prompt để chép", true);
    try {
      await navigator.clipboard.writeText(value);
      say("Đã sao chép");
    } catch {
      say("Không thể truy cập clipboard", true);
    }
  }, [say]);

  const runAll = useCallback((mode: "live" | "mock") => void studio.run(mode, { fresh: !usable }), [studio, usable]);
  const rewrite = useCallback(() => {
    if (!selected) return;
    void studio.run(studio.lastMode, { only: [selected.sceneId], prior: studio.results.map((item) => (item.sceneId === selected.sceneId ? { ...item, status: "pending", attempts: 0 } : item)) });
  }, [studio, selected]);
  const go = useCallback((delta: number) => {
    const next = studio.scenes[selectedIndex + delta];
    if (next) setSelectedId(next.sceneId);
  }, [studio.scenes, selectedIndex]);
  const exportAs = useCallback((kind: "copy" | "flow" | "numbered" | "csv" | "json") => {
    if (kind === "copy") void studio.copyAll();
    else studio.download(kind);
  }, [studio]);
  const toggleTheme = useCallback(() => studio.setTheme(studio.theme === "dark" ? "light" : "dark"), [studio]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const mod = event.ctrlKey || event.metaKey;
      if (!mod) return;
      const key = event.key.toLowerCase();
      if (key === "k") { event.preventDefault(); setPalette((open) => !open); }
      if (key === "o") { event.preventDefault(); openFile(); }
      if (key === "s" && !event.shiftKey && hasScenes) { event.preventDefault(); void saveNow(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openFile, saveNow, hasScenes]);

  /* ---------- step tabs pill (lucianlabs 039 sliding pill) ---------- */
  const tabsRef = useRef<HTMLElement>(null);
  const [pill, setPill] = useState<{ left: number; width: number } | null>(null);
  useLayoutEffect(() => {
    const measure = () => {
      const button = tabsRef.current?.querySelector<HTMLButtonElement>(`button[data-s="${step}"]`);
      if (button) setPill({ left: button.offsetLeft, width: button.offsetWidth });
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [step, hasScenes]);

  const savedLabel = saveState === "saving"
    ? "Đang lưu"
    : saveState === "failed"
      ? "Lưu thất bại"
      : saveState === "saved" && savedAt
        ? `Đã lưu ${new Date(savedAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}`
        : saveState === "unsaved" ? "Chưa lưu" : selectedResult?.prompt ? "Đã lưu" : "Chưa lưu";

  const commands: Command[] = [
    ...(selected ? [{ id: "rw", group: "AI", label: "Viết lại prompt cảnh này", icon: <Sparkles />, keywords: "ai rewrite", run: rewrite }] : []),
    ...(hasScenes ? [
      { id: "all", group: "AI", label: usable ? "Viết tiếp prompt còn thiếu" : "Viết prompt cho tất cả cảnh", icon: <Sparkles />, keywords: "run chạy", run: () => runAll("live") },
      ...(studio.mockAllowed ? [{ id: "mock", group: "AI", label: "Mô phỏng (thử giao diện, câu mẫu)", icon: <FlaskConical />, keywords: "mock", run: () => runAll("mock") }] : []),
      ...STEPS.map((item) => ({ id: `s${item.id}`, group: "Đi tới", label: `Bước ${item.id} · ${item.label}`, icon: <item.icon />, hint: "", run: () => setStep(item.id) })),
    ] : []),
    { id: "script", group: "Công cụ", label: "Viết kịch bản AI: viết 3.000–4.000 từ, sửa phát âm, chuyển thành cảnh", icon: <ScrollText />, keywords: "script kich ban tts", run: () => setScriptOpen(true) },
    { id: "assistant", group: "Công cụ", label: "Trợ lý AI: sửa hàng loạt, rà lỗi, chạy hết, phân cảnh", icon: <Bot />, keywords: "ai assistant tro ly", run: () => setAssistantOpen(true) },
    { id: "flowimg", group: "Công cụ", label: `Tạo ảnh bằng Google Flow (${flowLabel})`, icon: <ImageIcon />, keywords: "flow image anh", run: () => setFlowOpen(true) },
    { id: "history", group: "Công cụ", label: "Lịch sử chạy nền", icon: <History />, keywords: "jobs history lich su", run: studio.openHistory },
    { id: "open", group: "Khác", label: "Nhập file SRT khác", icon: <FileUp />, hint: "⌘O", keywords: "open file", run: openFile },
    { id: "sample", group: "Khác", label: "Mở file mẫu", icon: <FileText />, keywords: "sample", run: () => void loadSample() },
    ...(usable ? [{ id: "flow", group: "Khác", label: "Tải gói Flow", icon: <Download />, keywords: "export xuất", run: () => exportAs("flow") }] : []),
    { id: "theme", group: "Khác", label: "Giao diện sáng / tối", icon: studio.theme === "dark" ? <Sun /> : <Moon />, keywords: "theme dark light", run: toggleTheme },
    { id: "settings", group: "Khác", label: "Cài đặt", icon: <Settings />, keywords: "settings api key", run: () => studio.setSettingsOpen(true) },
  ];
  const sceneCommands: Command[] = studio.scenes.map((scene) => ({
    id: `sc-${scene.sceneId}`,
    group: "Cảnh",
    label: `Cảnh ${scene.sceneId} · ${scene.cutReason || scene.title}`,
    icon: <LayoutGrid />,
    keywords: `${scene.source} ${resultOf.get(scene.sceneId)?.prompt ?? ""}`,
    run: () => { setSelectedId(scene.sceneId); if (step === 1) setStep(2); },
  }));

  const toastText = studio.error || notice?.text || studio.toast;
  const toastBad = Boolean(studio.error || notice?.bad);

  return (
    <>
      <div className="amb" aria-hidden="true"><i /><i /><i /></div>
      <div className="grain" aria-hidden="true" />
      <div className={`app${hasScenes && !job ? "" : " empty"}${job ? " importing" : ""}`}>
        <header className="top">
          <div className="brand">
            {hasScenes ? (
              <button className="ib collapse" type="button" title={collapsed ? "Mở danh sách" : "Thu danh sách"} aria-label={collapsed ? "Mở danh sách" : "Thu danh sách"} aria-expanded={!collapsed} onClick={() => setCollapsed((value) => !value)}><PanelLeft size={18} /></button>
            ) : null}
            <span className="mark" aria-hidden="true"><Sparkles /></span>
            <b>StoryPrompt</b>
            <ProjectSwitcher projects={projects} fileName={studio.fileName} onImport={() => { projects.markImport(); openFile(); }} />
          </div>
          <nav className="tabs steps" ref={tabsRef} aria-label="Các bước">
            <span className="pill" style={pill ? { left: pill.left, width: pill.width } : { opacity: 0 }} />
            {STEPS.map((item) => (
              <button key={item.id} type="button" data-s={item.id} className={step === item.id ? "on" : undefined} aria-current={step === item.id ? "step" : undefined} disabled={!hasScenes || Boolean(job)} onClick={() => setStep(item.id)}>
                <i>{item.id}</i>{item.label}
              </button>
            ))}
          </nav>
          <div className="right head-actions">
            <button className="hb ai-hb" type="button" title="Ra lệnh cho AI: sửa hàng loạt, rà lỗi, chạy hết, phân cảnh, viết kịch bản" onClick={() => setAssistantOpen(true)} data-testid="assistant-open"><WandSparkles size={15} /><span>Trợ lý AI</span></button>
            <button className={`hb${flow.running ? " live" : ""}`} type="button" title="Tạo ảnh bằng Google Flow (chạy nền)" disabled={!usable && !flow.summary} onClick={() => setFlowOpen(true)} data-testid="flow-open"><ImageIcon size={15} /><span>{flowLabel}</span></button>
            <ShareLink />
            <button className="k" type="button" onClick={() => setPalette(true)} aria-label="Hỏi AI hoặc tìm cảnh"><Search size={15} /><span>Hỏi AI hoặc tìm cảnh</span><kbd>⌘K</kbd></button>
            <Dropdown
              label="Thêm"
              trigger={({ open, toggle }) => <button className="ib" id="more" type="button" aria-label="Thêm" title="Thêm" aria-haspopup="menu" aria-expanded={open} onClick={toggle}><Ellipsis size={18} /></button>}
            >
              {(close) => (
                <>
                  {running ? (
                    <button className="it danger" type="button" role="menuitem" onClick={() => { studio.stop(); close(); }}><Square /><span>Dừng lượt chạy</span></button>
                  ) : (
                    <>
                      <button className="it aiop" id="runAll" type="button" role="menuitem" title="Chạy với khóa đã lưu trên máy" disabled={!hasScenes} onClick={() => { runAll("live"); close(); }}><Sparkles /><span>{usable ? "Viết tiếp prompt" : "Viết prompt cho tất cả"}</span></button>
                      {studio.mockAllowed ? <button className="it" id="runMock" type="button" role="menuitem" title="Mô phỏng (chế độ thử nghiệm): câu mẫu cố định, không đọc lời thoại" disabled={!hasScenes} onClick={() => { runAll("mock"); close(); }}><FlaskConical /><span>Mô phỏng (thử giao diện)</span></button> : null}
                    </>
                  )}
                  <div className="dd-sep" />
                  <button className="it" type="button" role="menuitem" title="Viết câu chuyện mới bằng AI, sau đó chuyển thành cảnh (không cần khi đã có SRT)" onClick={() => { setScriptOpen(true); close(); }} data-testid="script-open"><ScrollText /><span>Viết kịch bản AI (chưa có SRT)</span></button>
                  <button className="it" type="button" role="menuitem" onClick={() => { openFile(); close(); }}><FileUp /><span>Nhập file SRT khác</span><kbd>⌘O</kbd></button>
                  <button className="it" type="button" role="menuitem" title="Báo cáo" onClick={() => { setReportOpen(true); close(); }}><BarChart3 /><span>Báo cáo</span></button>
                  <button className="it" type="button" role="menuitem" title="Lịch sử chạy" onClick={() => { studio.openHistory(); close(); }}><History /><span>Lịch sử chạy</span></button>
                  <div className="dd-sep" />
                  <button className="it" id="theme" type="button" role="menuitem" aria-label="Đổi giao diện sáng/tối" onClick={() => { toggleTheme(); close(); }}>{studio.theme === "dark" ? <Sun /> : <Moon />}<span>Giao diện {studio.theme === "dark" ? "sáng" : "tối"}</span></button>
                  <button className="it" type="button" role="menuitem" title="Cài đặt" onClick={() => { studio.setSettingsOpen(true); close(); }}><Settings /><span>Cài đặt</span></button>
                </>
              )}
            </Dropdown>
            {running ? (
              <button className="cta run" type="button" onClick={studio.stop} title={studio.label}>
                <span className="fill" style={{ transform: `scaleX(${studio.scenes.length ? studio.doneCount / studio.scenes.length : 0})` }} />
                <Square size={14} /><span>Dừng · {studio.doneCount}/{studio.scenes.length}</span>
              </button>
            ) : (
              <Dropdown
                label="Xuất prompt"
                trigger={({ open, toggle }) => <button className="cta" id="export" type="button" title="Xuất prompt" aria-haspopup="menu" aria-expanded={open} disabled={!usable} onClick={toggle}><span className="fill" /><Download size={15} /><span>Xuất</span><ChevronDown size={14} /></button>}
              >
                {(close) => (
                  <>
                    <button className="it" type="button" role="menuitem" onClick={() => { exportAs("copy"); close(); }}><Copy /><span>Sao chép tất cả</span></button>
                    <button className="it" type="button" role="menuitem" title="Mỗi cảnh: danh sách ảnh tham chiếu cần gắn + prompt" onClick={() => { studio.download("flowsheet"); close(); }}><Film /><span>Flow (kèm ảnh tham chiếu)</span></button>
                    <button className="it" type="button" role="menuitem" onClick={() => { exportAs("flow"); close(); }}><Film /><span>Gói Flow (.json)</span></button>
                    <button className="it" type="button" role="menuitem" onClick={() => { exportAs("numbered"); close(); }}><FileText /><span>TXT đánh số</span></button>
                    <button className="it" type="button" role="menuitem" onClick={() => { exportAs("json"); close(); }}><Download /><span>JSON đầy đủ</span></button>
                    <button className="it" type="button" role="menuitem" onClick={() => { exportAs("csv"); close(); }}><Download /><span>CSV</span></button>
                  </>
                )}
              </Dropdown>
            )}
          </div>
        </header>
        <input ref={fileRef} type="file" accept=".srt,.txt" hidden onChange={(event) => { if (event.target.files) takeFiles(event.target.files); event.target.value = ""; }} />
        <div className="banners">
          {studio.jobNotice ? (
            <div className={studio.jobNotice.tone === "ok" ? "job-notice ok" : "job-notice warn"} role="status" data-testid="job-notice">
              <b>{studio.jobNotice.text}</b>
              <span className="job-actions">
                <a href={`/api/jobs/${studio.jobNotice.id}/export?kind=flowsheet`} download>Tải Flow (.flow.txt)</a>
                <a href={`/api/jobs/${studio.jobNotice.id}/export?kind=json`} download>JSON</a>
                {studio.jobNotice.canResume ? <button type="button" onClick={() => void studio.resumeJob(studio.jobNotice!.id)}>Chạy tiếp cảnh chưa đạt</button> : null}
                <button type="button" onClick={studio.dismissNotice}>Đóng</button>
              </span>
            </div>
          ) : running && studio.job ? (
            <div className="job-notice run" role="status" data-testid="job-running">
              <b>Đang chạy nền ở server · {studio.job.accepted}/{studio.job.sceneCount} cảnh · {formatElapsed(studio.elapsed)}</b>
              <span>Bạn có thể đóng tab, mở lại sẽ tự nối tiếp.</span>
            </div>
          ) : null}
        </div>

        <div className={`main${collapsed && hasScenes ? " collapsed" : ""}`}>
          <aside className="side scenes" hidden={collapsed && hasScenes} aria-label="Danh sách cảnh"
            onPointerMove={(event) => {
              const box = event.currentTarget.getBoundingClientRect();
              event.currentTarget.style.setProperty("--mx", `${event.clientX - box.left}px`);
              event.currentTarget.style.setProperty("--my", `${event.clientY - box.top}px`);
            }}
          >
            <div className="glow" aria-hidden="true" />
            <div className="seg tabs-f" role="group" aria-label="Lọc cảnh">
              {([["all", "Tất cả", studio.scenes.length], ["done", "Xong", counts.done], ["waiting", "Chờ", counts.waiting], ["review", "Lỗi", counts.review]] as const).map(([id, label, n]) => (
                <button key={id} type="button" className={listFilter === id ? "on" : undefined} aria-pressed={listFilter === id} disabled={!hasScenes} onClick={() => setListFilter(id)}>{label}<em className="mono">{n}</em></button>
              ))}
            </div>
            {!hasScenes || job ? (
              <div className="skel" aria-hidden="true">{Array.from({ length: 7 }, (_, i) => <i key={i} style={{ ["--k" as string]: i }} />)}<p>{job ? "Đang dựng cảnh…" : "Chưa có cảnh nào"}</p></div>
            ) : (
              <div id="list" className="rows">
                {visibleScenes.length === 0 ? <p className="list-empty">Không có cảnh phù hợp.</p> : null}
                {visibleScenes.map((scene, i) => {
                  const row = resultOf.get(scene.sceneId);
                  const picCount = (stills[scene.sceneId]?.length ?? 0) + (flowTile(flow, scene.sceneId)?.count ?? 0);
                  const span = sceneSpan(scene);
                  const stages = stagesOf(scene, row, picCount);
                  return (
                    <SceneRow
                      key={scene.sceneId}
                      sceneId={scene.sceneId}
                      label={scene.cutReason || scene.title}
                      fullTitle={scene.title}
                      time={`${shortTime(span.start)}${span.length ? ` · ${span.length.toFixed(1)}s` : ""}`}
                      thumb={thumbOf(scene.sceneId)}
                      active={scene.sceneId === selected?.sceneId}
                      land={landing && i < 16}
                      index={i}
                      status={bucket(row?.status)}
                      stagesKey={stages.join(",")}
                      onSelect={setSelectedId}
                    />
                  );
                })}
              </div>
            )}
            <div className="foot">
              <button className="cast" type="button" onClick={() => setCharsOpen(true)} disabled={!hasScenes} title="Nhân vật: thêm, đổi tên, xoá, ảnh tham chiếu Flow" data-testid="characters-open"><Users size={15} />Nhân vật · {studio.knownNames.length}</button>
              <div className="prog" title={`${counts.done}/${studio.scenes.length} prompt xong · ${withImages} ảnh`}>
                <ProgressRing pct={counts.pct} size={20} stroke={2.6} />
                <span className="mono">{counts.done}/{studio.scenes.length}</span>
              </div>
            </div>
          </aside>

          <section className="stage">
            {!hasScenes || job ? (
              <div className="view on v0">
                {job ? <ParsePanel job={job} sceneCount={studio.scenes.length} onDone={finishImport} /> : (
                  <DropZone errorKey={errKey} onPick={openFile} onSample={() => void loadSample()} onScript={() => setScriptOpen(true)} hint={studio.resumeOffer ? `Có bản lưu ${new Date(studio.resumeOffer.savedAt).toLocaleString("vi-VN")}.` : undefined} />
                )}
              </div>
            ) : selected ? (
              <div className={`view on v${step}`} key={step}>
                {step === 1 ? (
                  <Step1 studio={studio} selectedId={selected.sceneId} onSelect={setSelectedId} onRunAll={runAll} usable={usable} onCharacters={() => setCharsOpen(true)} />
                ) : step === 2 ? (
                  <>
                    <AllPromptsBar
                      total={studio.scenes.length}
                      real={realPrompts}
                      mock={mockPrompts}
                      running={running}
                      done={studio.doneCount}
                      label={studio.label}
                      onRun={(fresh) => void studio.run("live", { fresh })}
                      onStop={studio.stop}
                    />
                    <Hero
                      scene={selected}
                      index={selectedIndex}
                      total={studio.scenes.length}
                      images={images}
                      photo={photo}
                      setPhoto={setPhoto}
                      onPrev={() => go(-1)}
                      onNext={() => go(1)}
                      onAddImages={() => { imageTarget.current = selected.sceneId; imageRef.current?.click(); }}
                      onRemoveImage={(index) => {
                        if (index < flowImages.length) return say("Ảnh Flow nằm trong job Flow: tạo lại ở dải ảnh Flow bên dưới hoặc trong bảng Tạo ảnh", true);
                        const manual = index - flowImages.length;
                        setStills((current) => ({ ...current, [selected.sceneId]: (current[selected.sceneId] ?? []).filter((_, item) => item !== manual) }));
                        setPhoto(0);
                      }}
                      onZoom={() => setZoom(true)}
                    />
                    <div className="lower">
                      <DialogueCard
                        scene={selected}
                        names={studio.knownNames}
                        onChange={(patch) => void studio.editScene(selected.sceneId, patch)}
                        onNotice={(text) => say(text)}
                        onAi={(action, lines) => postDialogue(action, lines, { keys: studio.jobKeys(), settings: studio.jobSettings() })}
                      />
                      <PromptCard
                        sceneId={selected.sceneId}
                        prompt={prompt}
                        result={selectedResult}
                        running={selectedResult?.status === "running"}
                        busyAll={running}
                        saveState={saveState}
                        savedLabel={savedLabel}
                        styleId={styleId}
                        onStyle={(id) => {
                          const next = STYLES.find((item) => item.id === id) ?? STYLES[0];
                          studio.setSettings({ ...studio.settings, prefix: next.prefix, footer: next.footer });
                        }}
                        onPrompt={(value) => {
                          setDrafts((current) => ({ ...current, [selected.sceneId]: value }));
                          setSaveState("unsaved");
                        }}
                        onRewrite={rewrite}
                        onCopy={() => void copyText(flowComposed(prompt, selectedResult))}
                        onSave={() => void saveNow()}
                        onSaveNext={() => void saveNow().then(() => go(1))}
                        onClear={() => setConfirmClear(true)}
                        canNext={selectedIndex < studio.scenes.length - 1}
                      />
                    </div>
                    <SceneExtras
                      key={selected.sceneId}
                      studio={studio}
                      flow={flow}
                      sceneId={selected.sceneId}
                      result={selectedResult}
                      prompt={prompt}
                      composed={flowComposed(prompt, selectedResult)}
                      flowInputs={flowInputs}
                      onCopy={(text) => void copyText(text)}
                    />
                  </>
                ) : (
                  <Step3
                    scenes={studio.scenes}
                    results={studio.results}
                    stills={stills}
                    runningSince={runningSince}
                    now={Date.now()}
                    running={running}
                    selectedId={selected.sceneId}
                    onOpen={(id) => { setSelectedId(id); setStep(2); }}
                    onAddImage={(id) => { imageTarget.current = id; imageRef.current?.click(); }}
                    onCopyPrompt={(id) => {
                      const row = resultOf.get(id);
                      void copyText(flowComposed(row?.prompt ?? "", row));
                    }}
                    onRun={() => runAll("live")}
                    onStop={studio.stop}
                    onExport={exportAs}
                    flowFor={(id) => flowTile(flow, id)}
                    flowLabel={flowLabel}
                    flowBusy={flow.running}
                    onFlow={() => setFlowOpen(true)}
                    zipUrl={flow.summary && flow.summary.images > 0 ? `/api/flow/jobs/${flow.summary.id}/zip` : undefined}
                  />
                )}
              </div>
            ) : null}
          </section>
        </div>
      </div>

      <input ref={imageRef} type="file" accept="image/*" multiple hidden onChange={(event) => {
        const target = imageTarget.current ?? selected?.sceneId;
        if (event.target.files && target) void addImages(target, [...event.target.files]);
        imageTarget.current = null;
        event.target.value = "";
      }} />
      <DragOverlay kind={drag?.kind ?? null} x={drag?.x ?? 0} y={drag?.y ?? 0} />
      <CommandBar open={palette} onClose={() => setPalette(false)} commands={commands} scenes={sceneCommands} />
      <div id="toast" className={`toast${toastBad ? " bad error" : ""}`} role={toastBad ? "alert" : "status"} hidden={!toastText}>
        {toastBad ? <span className="tdot" /> : <Check className="tic" size={17} />}<span>{toastText}</span>
      </div>
      {confirmClear && selected ? (
        <div className="scrim" role="presentation" onClick={() => setConfirmClear(false)}>
          <dialog open className="confirm-d" role="alertdialog" aria-label="Xác nhận xóa nội dung" onClick={(event) => event.stopPropagation()}>
            <p>Xóa nội dung prompt của cảnh này?</p>
            <div className="row-b">
              <button type="button" onClick={() => setConfirmClear(false)}>Giữ lại</button>
              <button className="danger" type="button" onClick={() => { setDrafts((current) => ({ ...current, [selected.sceneId]: "" })); setSaveState("unsaved"); setConfirmClear(false); }}>Xóa</button>
            </div>
          </dialog>
        </div>
      ) : null}
      {zoom && images.length ? (
        <dialog id="lightbox" open aria-label="Ảnh phóng to" onClick={() => setZoom(false)}>
          <button id="close" type="button" onClick={() => setZoom(false)}>Đóng ×</button>
          <img id="large" src={images[Math.min(photo, images.length - 1)]} alt="Ảnh phóng to" />
        </dialog>
      ) : null}
      {reportOpen ? <ReportDialog studio={studio} counts={counts} onClose={() => setReportOpen(false)} /> : null}
      {studio.settingsOpen ? <SettingsDrawer studio={studio} onClose={() => studio.setSettingsOpen(false)} /> : null}
      {studio.historyOpen ? <HistoryDialog studio={studio} /> : null}
      {assistantOpen ? <AssistantPanel studio={studio} flow={flow} flowInputs={flowInputs} onClose={() => setAssistantOpen(false)} onOpenScript={(item) => { setScriptLaunch({ action: item.action, topic: item.topic, contentFocus: item.contentFocus, note: item.note, nonce: Date.now() }); setAssistantOpen(false); setScriptOpen(true); }} /> : null}
      {charsOpen ? <CharactersPanel studio={studio} flow={flow} projects={projects} onClose={() => setCharsOpen(false)} onRename={(from, to) => {
        studio.renameName(from, to);
        // Bản nháp prompt đang gõ dở cũng đổi @Cũ → @Mới.
        const tag = new RegExp(`@${from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}_])`, "gu");
        setDrafts((current) => Object.fromEntries(Object.entries(current).map(([id, text]) => [id, text.replace(tag, `@${to.trim().replace(/^@+/, "")}`)])));
      }} /> : null}
      {scriptOpen ? <ScriptStudio studio={studio} launch={scriptLaunch} onClose={() => setScriptOpen(false)} /> : null}
      {flowOpen ? <FlowPanel flow={flow} scenes={flowInputs} mockCount={mockPrompts} names={studio.knownNames} label={studio.fileName || "StoryPrompt"} onClose={() => setFlowOpen(false)} /> : null}
      {studio.resumeOffer ? (
        <div className="restore" role="dialog" aria-label="Khôi phục bản lưu">
          <p>Có bản lưu {new Date(studio.resumeOffer.savedAt).toLocaleString("vi-VN")} của {studio.resumeOffer.fileName}.</p>
          <button className="primary" type="button" onClick={() => studio.applyCheckpoint(studio.resumeOffer!)}>Tiếp tục</button>
          <button type="button" onClick={studio.dismissResume}>Bỏ</button>
        </div>
      ) : null}
    </>
  );
}

/** Dải dưới bước 2: ảnh tham chiếu @Tên cho Flow, ảnh Flow thật của cảnh (tải / tạo lại) và phân cảnh 2–4 shot. */
/** Bước 2: nút lớn "Tạo tất cả prompt" + tiến độ (chạy nền ở server bằng Gemini). */
function AllPromptsBar({ total, real, mock, running, done, label, onRun, onStop }: {
  total: number; real: number; mock: number; running: boolean; done: number; label: string;
  onRun: (fresh: boolean) => void; onStop: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const missing = Math.max(0, total - real);
  const pct = total ? Math.round((Math.min(done, total) / total) * 100) : 0;
  return (
    <div className="allbar" data-testid="all-prompts">
      {running ? (
        <>
          <span className="all-info"><b>Đang viết prompt {Math.min(done, total)}/{total}</b> · {label}</span>
          <span className="all-prog" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Tiến độ viết prompt"><i style={{ width: `${pct}%` }} /></span>
          <button type="button" className="all-sub" onClick={onStop}><Square size={12} /> Dừng</button>
        </>
      ) : (
        <>
          <span className="all-info">
            <b>Prompt: {real}/{total} cảnh</b>
            {mock ? <> · <span className="mock-tag">{mock} cảnh là câu mô phỏng, cần viết lại</span></> : null}
            {!missing ? " · đủ hết, sẵn sàng tạo ảnh" : null}
          </span>
          {missing ? (
            <button type="button" className="all-go" data-testid="all-prompts-go" onClick={() => onRun(real === 0)}>
              <Sparkles size={15} /> {real === 0 ? `Tạo tất cả prompt (${total} cảnh)` : `Tạo ${missing} prompt còn thiếu`}
            </button>
          ) : confirm ? (
            <>
              <span>Viết lại cả {total} prompt (ghi đè prompt hiện có, kể cả bản bạn đã sửa)?</span>
              <button type="button" className="all-go" onClick={() => { setConfirm(false); onRun(true); }}>Viết lại tất cả</button>
              <button type="button" className="all-sub" onClick={() => setConfirm(false)}>Giữ</button>
            </>
          ) : (
            <button type="button" className="all-sub" data-testid="all-prompts-redo" onClick={() => setConfirm(true)}><Sparkles size={13} /> Tạo lại tất cả prompt</button>
          )}
        </>
      )}
    </div>
  );
}

function SceneExtras({
  studio, flow, sceneId, result, prompt, composed, flowInputs, onCopy,
}: {
  studio: ReturnType<typeof useStudio>;
  flow: FlowHook;
  sceneId: string;
  result?: SceneResult;
  prompt: string;
  composed: string;
  flowInputs: { sceneId: string; prompt: string; references: string[] }[];
  onCopy: (text: string) => void;
}) {
  const [shotsOpen, setShotsOpen] = useState(false);
  const [unshot, setUnshot] = useState(false);
  const refs = referencesFor(result?.visibleCast ?? [], studio.knownNames);
  const shots = result?.shots ?? [];
  return (
    <div className="card extras">
      <div className="ex-row">
        <div className="flow-refs ex-group" id="flowRefs">
          <span className="ex-cap">Nhân vật gửi kèm Flow</span>
          {refs.length ? refs.map((name) => <span key={name} className="tag">@{name}</span>) : <small>không có nhân vật trong khung</small>}
          <button className="mini" type="button" title="Chép prompt hoàn chỉnh để dán vào Google Flow (đã gắn @tên + phong cách)" disabled={!composed} onClick={() => onCopy(composed)}><Copy size={12} /> Chép prompt Flow</button>
        </div>
        <div className="editor-head ex-group" data-testid="scene-shots">
          <span className="ex-cap"><Layers size={13} /> Số ảnh cho cảnh</span>
          <b><span>{shots.length ? `${shots.length} shot → ${shots.length} ảnh` : "1 ảnh"}</span></b>
          <button className="mini" type="button" disabled={!prompt && !result} onClick={() => setShotsOpen((open) => !open)} data-testid="shots-toggle" title="Chia cảnh dài thành 2–4 góc máy, mỗi góc một ảnh Flow">{shotsOpen ? "Đóng" : "Chia 2–4 shot"}</button>
          {shots.length ? <button className="mini" type="button" onClick={() => setUnshot(true)}>Bỏ phân cảnh</button> : null}
        </div>
      </div>
      <FlowSceneStrip flow={flow} sceneId={sceneId} input={flowInputs.find((item) => item.sceneId === sceneId)} />
      <div className="shots-card">
        {unshot ? (
          <div className="card-actions confirm">
            <span>Bỏ {shots.length} shot, quay về 1 ảnh Flow cho cảnh này?</span>
            <button className="primary" type="button" onClick={() => { void studio.applyShots({ [sceneId]: null }); setUnshot(false); }}>Bỏ phân cảnh</button>
            <button type="button" onClick={() => setUnshot(false)}>Giữ lại</button>
          </div>
        ) : null}
        {shots.length ? (
          <ol className="shot-list" data-testid="scene-shot-list">
            {shots.map((shot, shotIndex) => (
              <li key={shotIndex}>
                <small>Shot {shotIndex + 1}/{shots.length}{shot.cameraAngle ? ` · ${shot.cameraAngle}` : ""}{shot.visibleCast.length ? ` · @${shot.visibleCast.join(" @")}` : ""}</small>
                <p>{shot.prompt}</p>
                <FlowSceneStrip flow={flow} sceneId={`${sceneId}-s${shotIndex + 1}`} input={flowInputs.find((item) => item.sceneId === `${sceneId}-s${shotIndex + 1}`)} />
              </li>
            ))}
          </ol>
        ) : null}
        {shotsOpen ? <ShotsEditor studio={studio} sceneIds={[sceneId]} onApplied={() => setShotsOpen(false)} /> : null}
      </div>
    </div>
  );
}

/** Ảnh Flow của cảnh đang mở: xem, tải từng ảnh, tạo lại (dùng prompt hiện tại). */
function FlowSceneStrip({ flow, sceneId, input }: { flow: FlowHook; sceneId: string; input?: { sceneId: string; prompt: string; references: string[] } }) {
  const scene = flow.sceneImages(sceneId);
  if (!flow.jobId || !scene) return null;
  return (
    <div className="flow-strip" data-testid="flow-strip">
      {/* Ảnh đã hiện ở ảnh lớn phía trên: dải này chỉ còn một hàng nút gọn (tải, tạo lại). */}
      <span className="ex-cap">Ảnh Flow{scene.images.length ? ` · ${scene.images.length}` : ""}</span>
      {scene.images.map((image, index) => {
        const name = downloadNameOf(flow.job?.scenes, image.file);
        return (
          <a key={image.file} className="mini flow-dl" href={imageUrl(flow.jobId, image.file, true)} download={name} title={`Tải ${name}`} aria-label={`Tải ${name}`}><Download size={12} />{scene.images.length > 1 ? ` ${index + 1}` : " Tải"}</a>
        );
      })}
      {!scene.images.length ? <small>{scene.status === "running" ? "đang vẽ…" : scene.status === "failed" ? `lỗi: ${scene.error ?? ""}` : scene.status === "skipped" ? "đã bỏ qua" : "đang chờ"}</small> : null}
      <button className="mini" type="button" title="Tạo lại ảnh cảnh này bằng prompt hiện tại" disabled={scene.status === "running" || flow.busy} onClick={() => void flow.regen(sceneId, input?.prompt, input?.references)}><RefreshCw size={12} /> Tạo lại ảnh</button>
    </div>
  );
}
