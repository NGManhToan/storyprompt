import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FLOW_STYLE_FOOTER, WEBTOON_FOOTER } from "../core/flow.js";

const LEGACY_WEBTOON = "modern 2D webtoon comic style, crisp ink line art, cel-shaded, warm daylight, clean frame, no text, 16:9";

/** Nhân vật của một dự án: tên = thẻ @Tên trong prompt và tên ảnh tham chiếu Flow. Ghi chú chỉ để người dùng nhớ vai trò, không gửi vào prompt. */
export type ProjectCharacter = { name: string; note?: string };

export type ProjectRecord = {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  /** Tên file SRT/TXT nguồn của dự án. */
  fileName?: string;
  /** Lượt viết prompt gần nhất (jobs/<id>.json) chứa cảnh + prompt. */
  jobId?: string;
  /** Job ảnh Flow gắn với dự án. */
  flowJobId?: string;
  characters: ProjectCharacter[];
  /** Phong cách (prefix/footer) riêng của dự án. */
  style?: { prefix: string; footer: string };
  /** Có lưu nội dung SRT gốc trên server (projects/<id>.src.txt). */
  hasSource?: boolean;
  /** Có lưu kịch bản tự viết / AI viết (projects/<id>.script.txt). */
  hasScript?: boolean;
};

export type ProjectPatch = Partial<Pick<ProjectRecord, "name" | "fileName" | "jobId" | "flowJobId" | "characters" | "style">> & { source?: string; script?: string };

const MAX_PROJECTS = 200;
const MAX_SOURCE = 4_000_000;
const NAME_RE = /^[\p{L}\p{N}][\p{L}\p{N} ._'-]{0,39}$/u;

export function cleanCharacters(raw: unknown): ProjectCharacter[] {
  if (!Array.isArray(raw)) return [];
  const out: ProjectCharacter[] = [];
  for (const item of raw.slice(0, 60)) {
    const name = typeof item === "string" ? item.trim() : typeof item?.name === "string" ? item.name.trim().replace(/^@+/, "") : "";
    if (!name || !NAME_RE.test(name)) continue;
    if (out.some((row) => row.name.localeCompare(name, "vi", { sensitivity: "accent" }) === 0)) continue;
    const note = typeof item?.note === "string" ? item.note.trim().slice(0, 120) : "";
    out.push(note ? { name, note } : { name });
  }
  return out;
}

function cleanName(raw: unknown, fallback: string): string {
  const name = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim().slice(0, 80) : "";
  return name || fallback;
}

type JobLike = { id: string; fileName?: string; createdAt?: number; status?: string; knownNames?: string[]; settings?: { extraNames?: string; prefix?: string; footer?: string }; results?: { status?: string }[] };

/** Lưu dự án ở server (projects/projects.json) để mọi thiết bị qua link chia sẻ thấy cùng danh sách. */
export class ProjectStore {
  private readonly file: string;
  private projects: ProjectRecord[] = [];
  private readonly now: () => number;

  constructor(private readonly dir: string, options: { jobsDir?: string; now?: () => number } = {}) {
    this.now = options.now ?? Date.now;
    mkdirSync(dir, { recursive: true });
    this.file = join(dir, "projects.json");
    if (existsSync(this.file)) {
      try {
        const parsed = JSON.parse(readFileSync(this.file, "utf8")) as { projects?: ProjectRecord[]; styleV3?: boolean };
        this.projects = Array.isArray(parsed.projects) ? parsed.projects : [];
        // 29/11: một lần đổi phong cách mặc định cũ của dự án sang khối webtoon của file prompt mẫu (chọn lại "2D phẳng" sau đó vẫn giữ).
        if (parsed.styleV3 !== true) {
          for (const record of this.projects) {
            if (record.style && (record.style.footer === FLOW_STYLE_FOOTER || record.style.footer === LEGACY_WEBTOON)) record.style = { ...record.style, footer: WEBTOON_FOOTER };
          }
          try {
            this.save();
          } catch {
            /* chỉ đọc được: giữ bản đổi trong bộ nhớ */
          }
        }
      } catch {
        this.projects = [];
      }
    } else if (options.jobsDir) {
      this.migrate(options.jobsDir);
    }
  }

  /** Lần đầu: mỗi tên file đã chạy thành một dự án (job mới nhất), không xoá gì. */
  private migrate(jobsDir: string) {
    if (!existsSync(jobsDir)) return;
    const jobs: JobLike[] = [];
    for (const name of readdirSync(jobsDir)) {
      if (!/^job-.+\.json$/.test(name)) continue;
      try {
        jobs.push(JSON.parse(readFileSync(join(jobsDir, name), "utf8")) as JobLike);
      } catch {
        /* bỏ qua file hỏng */
      }
    }
    const byFile = new Map<string, JobLike>();
    const score = (job: JobLike) => (job.results ?? []).filter((row) => row.status === "accepted" || row.status === "edited").length;
    for (const job of jobs) {
      const key = job.fileName || "storyprompt.srt";
      const prev = byFile.get(key);
      if (!prev || score(job) > score(prev) || (score(job) === score(prev) && (job.createdAt ?? 0) > (prev.createdAt ?? 0))) byFile.set(key, job);
    }
    const at = this.now();
    let index = 0;
    for (const [fileName, job] of [...byFile.entries()].sort((a, b) => (a[1].createdAt ?? 0) - (b[1].createdAt ?? 0))) {
      const extra = (job.settings?.extraNames ?? "").split(/[,\n]/).map((item) => item.trim()).filter(Boolean);
      this.projects.push({
        id: `prj-${at.toString(36)}-${index++}`,
        name: fileName.replace(/\.(srt|txt)$/i, ""),
        createdAt: job.createdAt ?? at,
        updatedAt: job.createdAt ?? at,
        fileName,
        jobId: job.id,
        characters: cleanCharacters(extra.length ? extra : job.knownNames ?? []),
        style: job.settings?.footer !== undefined ? { prefix: job.settings?.prefix ?? "", footer: job.settings?.footer ?? "" } : undefined,
      });
    }
    if (this.projects.length) this.save();
  }

  private save() {
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify({ projects: this.projects, styleV3: true }, null, 2));
    renameSync(tmp, this.file);
  }

  private sourceFile(id: string) {
    return join(this.dir, `${id.replace(/[^a-z0-9-]/gi, "")}.src.txt`);
  }

  private scriptFile(id: string) {
    return join(this.dir, `${id.replace(/[^a-z0-9-]/gi, "")}.script.txt`);
  }

  /** Kịch bản dạng văn bản của dự án (tự viết hoặc AI viết), trước khi chia cảnh. */
  script(id: string): string | null {
    const file = this.scriptFile(id);
    return this.get(id) && existsSync(file) ? readFileSync(file, "utf8") : null;
  }

  list(): ProjectRecord[] {
    return [...this.projects].sort((a, b) => b.updatedAt - a.updatedAt);
  }

  get(id: string): ProjectRecord | undefined {
    return this.projects.find((item) => item.id === id);
  }

  source(id: string): string | null {
    const file = this.sourceFile(id);
    return this.get(id) && existsSync(file) ? readFileSync(file, "utf8") : null;
  }

  create(input: ProjectPatch = {}): ProjectRecord | { error: string } {
    if (this.projects.length >= MAX_PROJECTS) return { error: `Tối đa ${MAX_PROJECTS} dự án.` };
    const at = this.now();
    const record: ProjectRecord = {
      id: `prj-${at.toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`,
      name: cleanName(input.name, `Dự án ${this.projects.length + 1}`),
      createdAt: at,
      updatedAt: at,
      characters: cleanCharacters(input.characters ?? []),
    };
    this.projects.push(record);
    const result = this.update(record.id, { ...input, name: record.name });
    return result ?? record;
  }

  update(id: string, patch: ProjectPatch): ProjectRecord | undefined {
    const record = this.get(id);
    if (!record) return undefined;
    if (patch.name !== undefined) record.name = cleanName(patch.name, record.name);
    if (patch.fileName !== undefined) record.fileName = typeof patch.fileName === "string" ? patch.fileName.slice(0, 200) : undefined;
    if (patch.jobId !== undefined) record.jobId = typeof patch.jobId === "string" && /^job-[a-z0-9-]+$/i.test(patch.jobId) ? patch.jobId : undefined;
    if (patch.flowJobId !== undefined) record.flowJobId = typeof patch.flowJobId === "string" && /^fj-[a-z0-9-]+$/i.test(patch.flowJobId) ? patch.flowJobId : undefined;
    if (patch.characters !== undefined) record.characters = cleanCharacters(patch.characters);
    if (patch.style !== undefined) record.style = patch.style && typeof patch.style.footer === "string" ? { prefix: String(patch.style.prefix ?? "").slice(0, 2000), footer: patch.style.footer.slice(0, 2000) } : undefined;
    if (typeof patch.source === "string") {
      if (patch.source.length > MAX_SOURCE) return undefined;
      writeFileSync(this.sourceFile(id), patch.source);
      record.hasSource = true;
    }
    if (typeof patch.script === "string") {
      if (patch.script.length > MAX_SOURCE) return undefined;
      if (patch.script.trim()) {
        writeFileSync(this.scriptFile(id), patch.script);
        record.hasScript = true;
      } else {
        rmSync(this.scriptFile(id), { force: true });
        record.hasScript = false;
      }
    }
    record.updatedAt = this.now();
    this.save();
    return record;
  }

  duplicate(id: string): ProjectRecord | { error: string } | undefined {
    const record = this.get(id);
    if (!record) return undefined;
    const copy = this.create({ name: `${record.name} (bản sao)`, fileName: record.fileName, jobId: record.jobId, characters: record.characters, style: record.style, source: this.source(id) ?? undefined, script: this.script(id) ?? undefined });
    return copy;
  }

  /** Xoá dự án khỏi danh sách (lượt chạy và ảnh vẫn còn trong Lịch sử chạy). */
  remove(id: string): boolean {
    const before = this.projects.length;
    this.projects = this.projects.filter((item) => item.id !== id);
    if (this.projects.length === before) return false;
    rmSync(this.sourceFile(id), { force: true });
    rmSync(this.scriptFile(id), { force: true });
    this.save();
    return true;
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

export function isProjectsPath(path: string): boolean {
  return path === "/api/projects" || path.startsWith("/api/projects/");
}

export async function handleProjectsApi(request: Request, store: ProjectStore): Promise<Response> {
  const url = new URL(request.url);
  const parts = url.pathname.replace(/\/+$/, "").split("/").filter(Boolean); // ["api","projects",id?,action?]
  const id = parts[2];
  const action = parts[3];
  const method = request.method;
  const body = async () => (await request.json().catch(() => ({}))) as ProjectPatch;
  if (!id) {
    if (method === "GET") return json({ projects: store.list() });
    if (method === "POST") {
      const created = store.create(await body());
      return "error" in created ? json(created, 400) : json({ project: created }, 201);
    }
    return json({ error: "Method không hỗ trợ." }, 405);
  }
  if (!store.get(id)) return json({ error: "Không tìm thấy dự án." }, 404);
  if (action === "source" && method === "GET") {
    const text = store.source(id);
    return text === null ? json({ error: "Dự án chưa có file nguồn." }, 404) : json({ fileName: store.get(id)?.fileName ?? "", text });
  }
  if (action === "script" && method === "GET") return json({ text: store.script(id) ?? "" });
  if (action === "duplicate" && method === "POST") {
    const copy = store.duplicate(id);
    return !copy ? json({ error: "Không tìm thấy dự án." }, 404) : "error" in copy ? json(copy, 400) : json({ project: copy }, 201);
  }
  if (!action && method === "GET") return json({ project: store.get(id) });
  if (!action && method === "PATCH") {
    const updated = store.update(id, await body());
    return updated ? json({ project: updated }) : json({ error: "File nguồn quá lớn." }, 413);
  }
  if (!action && method === "DELETE") return store.remove(id) ? json({ ok: true }) : json({ error: "Không tìm thấy dự án." }, 404);
  return json({ error: "Method không hỗ trợ." }, 405);
}
