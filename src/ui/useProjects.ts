import { useCallback, useEffect, useRef, useState } from "react";
import { splitExtraNames } from "../core/cast.js";
import type { ProjectCharacter, ProjectRecord } from "../server/projects.js";
import type { useStudio } from "./useStudio.js";

type Studio = ReturnType<typeof useStudio>;

export type { ProjectCharacter, ProjectRecord };

const CURRENT_KEY = "storyprompt.project.v1";
const JOB_KEY = "storyprompt.job.v1";

const lsGet = (key: string) => {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
};
const lsSet = (key: string, value: string) => {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    /* bỏ qua */
  }
};

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, { cache: "no-store", ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) } });
  const body = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(body.error || `Lỗi ${response.status}`);
  return body;
}

const baseName = (fileName: string) => fileName.replace(/\.(srt|txt)$/i, "") || "Dự án";
const same = (a: string, b: string) => a.localeCompare(b, "vi", { sensitivity: "accent" }) === 0;

/**
 * Dự án: mỗi dự án có file SRT, cảnh, nhân vật (+ ghi chú), phong cách, lượt viết prompt và job ảnh Flow riêng.
 * Lưu ở server (projects/projects.json) nên mở link trên máy khác vẫn thấy cùng danh sách.
 */
export function useProjects(studio: Studio) {
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [currentId, setCurrentId] = useState(() => lsGet(CURRENT_KEY));
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  /** Đang chuyển dự án: không đồng bộ ngược (tránh ghi file của dự án cũ vào dự án mới). */
  const switching = useRef(false);
  const current = projects.find((item) => item.id === currentId) ?? null;

  const upsert = useCallback((record: ProjectRecord) => {
    setProjects((list) => [record, ...list.filter((item) => item.id !== record.id)].sort((a, b) => b.updatedAt - a.updatedAt));
  }, []);

  const select = useCallback((id: string) => {
    setCurrentId(id);
    lsSet(CURRENT_KEY, id);
  }, []);

  const patch = useCallback(async (id: string, body: Record<string, unknown>) => {
    try {
      const { project } = await api<{ project: ProjectRecord }>(`/api/projects/${id}`, { method: "PATCH", body: JSON.stringify(body) });
      upsert(project);
      return project;
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
      return null;
    }
  }, [upsert]);

  const refresh = useCallback(async () => {
    try {
      const { projects: list } = await api<{ projects: ProjectRecord[] }>("/api/projects");
      setProjects(list);
      return list;
    } catch {
      return [];
    }
  }, []);

  // Mở trang: tải danh sách; chọn dự án đang mở lần trước, hoặc dự án chứa lượt chạy đang gắn.
  useEffect(() => {
    void (async () => {
      const list = await refresh();
      const stored = lsGet(CURRENT_KEY);
      if (!list.some((item) => item.id === stored)) {
        const job = lsGet(JOB_KEY);
        const match = list.find((item) => job && item.jobId === job);
        select(match?.id ?? "");
      }
      setLoaded(true);
    })();
  }, [refresh, select]);

  // Nhân vật của dự án → danh sách tên dùng cho prompt và ảnh tham chiếu Flow.
  const applyCharacters = useCallback((record: ProjectRecord) => {
    studio.setSettings({
      ...studio.settings,
      extraNames: record.characters.map((item) => item.name).join(", "),
      ...(record.style ? { prefix: record.style.prefix, footer: record.style.footer } : {}),
    });
  }, [studio]);

  async function open(id: string) {
    const record = projects.find((item) => item.id === id);
    if (!record) return;
    switching.current = true;
    try {
      select(id);
      applyCharacters(record);
      if (record.jobId) await studio.attachJob(record.jobId);
      else if (record.hasSource) {
        const source = await api<{ fileName: string; text: string }>(`/api/projects/${id}/source`).catch(() => null);
        if (source) await studio.ingest(source.fileName || record.fileName || "kich-ban.srt", source.text);
        else studio.clearProject();
      } else studio.clearProject();
    } finally {
      window.setTimeout(() => { switching.current = false; }, 0);
    }
  }

  async function create(name: string) {
    try {
      const { project } = await api<{ project: ProjectRecord }>("/api/projects", { method: "POST", body: JSON.stringify({ name: name.trim() || undefined }) });
      upsert(project);
      switching.current = true;
      select(project.id);
      studio.setSettings({ ...studio.settings, extraNames: "" });
      studio.clearProject();
      window.setTimeout(() => { switching.current = false; }, 0);
      return project;
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
      return null;
    }
  }

  async function duplicate(id: string) {
    try {
      const { project } = await api<{ project: ProjectRecord }>(`/api/projects/${id}/duplicate`, { method: "POST" });
      upsert(project);
      return project;
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
      return null;
    }
  }

  async function remove(id: string) {
    try {
      await api(`/api/projects/${id}`, { method: "DELETE" });
      setProjects((list) => list.filter((item) => item.id !== id));
      if (id === currentId) {
        switching.current = true;
        select("");
        studio.clearProject();
        window.setTimeout(() => { switching.current = false; }, 0);
      }
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    }
  }

  const rename = (id: string, name: string) => patch(id, { name });

  /** Ghi chú vai trò của một nhân vật (chỉ để bạn nhớ, không gửi vào prompt). */
  const setNote = (name: string, note: string) => {
    if (!current) return;
    const all = studio.knownNames.some((item) => same(item, name)) ? studio.knownNames : [...studio.knownNames, name];
    const characters = all.map((item) => ({ name: item, note: same(item, name) ? note : current.characters.find((row) => same(row.name, item))?.note }));
    void patch(current.id, { characters });
  };

  // Đồng bộ ngược: file mới, lượt chạy mới, job Flow mới, nhân vật đổi → lưu vào dự án đang mở.
  const fileName = studio.fileName;
  const jobId = studio.job?.id ?? "";
  const hasScenes = studio.scenes.length > 0;
  const creating = useRef(false);
  /** Người dùng chọn "Nhập file SRT vào dự án này": file mới thay file cũ của dự án đang mở. */
  const importInto = useRef("");
  const lastSource = useRef("");
  useEffect(() => {
    if (!loaded || switching.current || creating.current || !fileName || !hasScenes) return;
    const characters = studio.knownNames.map((name) => ({ name, note: current?.characters.find((row) => same(row.name, name))?.note }));
    // Chưa có dự án, hoặc dự án đang mở là của file khác: tạo dự án mới (không ghi đè dự án cũ).
    if (current && importInto.current === current.id && (current.fileName !== fileName || studio.rawText !== lastSource.current)) {
      lastSource.current = studio.rawText;
      importInto.current = "";
      void patch(current.id, { fileName, source: studio.rawText || undefined, jobId: jobId || "", flowJobId: "", characters });
      return;
    }
    if (!current || (current.fileName && current.fileName !== fileName)) {
      // Đã có dự án cho lượt chạy/file này (mở từ Lịch sử): chuyển sang dự án đó thay vì tạo trùng.
      const existing = projects.find((item) => (jobId && item.jobId === jobId) || (!current && item.fileName === fileName));
      if (existing) {
        select(existing.id);
        return;
      }
      creating.current = true;
      void api<{ project: ProjectRecord }>("/api/projects", { method: "POST", body: JSON.stringify({ name: baseName(fileName), fileName, jobId: jobId || undefined, characters, source: studio.rawText || undefined }) })
        .then(({ project }) => { upsert(project); select(project.id); })
        .catch(() => undefined)
        .finally(() => { creating.current = false; });
      return;
    }
    const body: Record<string, unknown> = {};
    if (!current.fileName) {
      body.fileName = fileName;
      if (/^Dự án \d+$/.test(current.name)) body.name = baseName(fileName);
    }
    if (studio.rawText && !current.hasSource) body.source = studio.rawText;
    if (jobId && current.jobId !== jobId) body.jobId = jobId;
    if (Object.keys(body).length) void patch(current.id, body);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, fileName, jobId, hasScenes, current?.id, current?.fileName, current?.jobId, studio.rawText]);

  // Kịch bản tự viết / AI viết vừa chia thành cảnh: lưu văn bản vào đúng dự án chứa file đó.
  const savedScript = useRef("");
  useEffect(() => {
    const text = studio.typedScript;
    if (!text || !current || switching.current || current.fileName !== fileName) return;
    const key = `${current.id}\u0000${text}`;
    if (savedScript.current === key) return;
    savedScript.current = key;
    void patch(current.id, { script: text });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studio.typedScript, current?.id, current?.fileName, fileName]);

  /** Job ảnh Flow của dự án đổi (tạo ảnh mới): lưu vào dự án. */
  const syncFlow = (flowJobId: string) => {
    if (!current || switching.current || !flowJobId || current.flowJobId === flowJobId) return;
    void patch(current.id, { flowJobId });
  };

  const namesKey = studio.knownNames.join("|");
  useEffect(() => {
    if (!current || switching.current || !hasScenes) return;
    const saved = current.characters.map((item) => item.name).join("|");
    if (saved === namesKey) return;
    const timer = window.setTimeout(() => {
      const characters = studio.knownNames.map((name) => ({ name, note: current.characters.find((row) => same(row.name, name))?.note }));
      void patch(current.id, { characters });
    }, 400);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [namesKey, current?.id, hasScenes]);

  // Dự án có nhân vật đã lưu mà danh sách thêm tay đang trống (mở trang mới): nạp lại.
  useEffect(() => {
    if (!current || switching.current) return;
    if (!splitExtraNames(studio.settings.extraNames).length && current.characters.length) applyCharacters(current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id]);

  const markImport = () => {
    importInto.current = current?.id ?? "";
    lastSource.current = studio.rawText;
  };

  /** Kịch bản dạng văn bản đã lưu của dự án đang mở ("" nếu chưa có). */
  async function loadScript(): Promise<string> {
    if (!current?.hasScript) return "";
    const body = await api<{ text: string }>(`/api/projects/${current.id}/script`).catch(() => ({ text: "" }));
    return body.text || "";
  }

  /** Lưu bản nháp kịch bản (chưa chia cảnh). Chưa có dự án nào: tạo một dự án mới để giữ bản nháp. */
  async function saveScript(text: string) {
    if (current) return patch(current.id, { script: text });
    if (!text.trim() || creating.current) return null;
    creating.current = true;
    try {
      const { project } = await api<{ project: ProjectRecord }>("/api/projects", { method: "POST", body: JSON.stringify({ name: "Kịch bản mới", script: text }) });
      upsert(project);
      select(project.id);
      return project;
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
      return null;
    } finally {
      creating.current = false;
    }
  }

  return { projects, current, loaded, error, clearError: () => setError(""), open, create, duplicate, remove, rename, setNote, refresh, markImport, syncFlow, loadScript, saveScript };
}

export type ProjectsHook = ReturnType<typeof useProjects>;
