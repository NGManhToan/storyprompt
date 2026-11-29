import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { cleanCharacters, handleProjectsApi, isProjectsPath, ProjectStore } from "../src/server/projects.js";
import { readFileSync } from "node:fs";
import { FLOW_STYLE_FOOTER, WEBTOON_FOOTER } from "../src/core/flow.js";

const dirs: string[] = [];
const temp = () => {
  const dir = mkdtempSync(join(tmpdir(), "sp-proj-"));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const job = (id: string, fileName: string, createdAt: number, accepted: number, extra = "") => ({
  id, fileName, createdAt, status: "done", knownNames: ["You", "Derek"], settings: { extraNames: extra, prefix: "", footer: "flat style" },
  results: Array.from({ length: 4 }, (_, i) => ({ status: i < accepted ? "accepted" : "failed" })),
});

describe("dự án: chuyển lượt chạy cũ thành dự án", () => {
  it("mỗi tên file một dự án, lấy lượt nhiều cảnh đạt nhất, không xoá job", () => {
    const root = temp();
    const jobs = join(root, "jobs");
    mkdirSync(jobs);
    writeFileSync(join(jobs, "job-a.json"), JSON.stringify(job("job-a", "voice fin 001.srt", 1, 1)));
    writeFileSync(join(jobs, "job-b.json"), JSON.stringify(job("job-b", "voice fin 001.srt", 2, 4, "You, Derek, Chloe")));
    writeFileSync(join(jobs, "job-c.json"), JSON.stringify(job("job-c", "user-test.srt", 3, 2)));
    writeFileSync(join(jobs, "broken.json"), "{");
    writeFileSync(join(jobs, "job-bad.json"), "{");
    const store = new ProjectStore(join(root, "projects"), { jobsDir: jobs, now: () => 10 });
    const list = store.list();
    expect(list.map((item) => item.name).sort()).toEqual(["user-test", "voice fin 001"]);
    const voice = list.find((item) => item.fileName === "voice fin 001.srt")!;
    expect(voice.jobId).toBe("job-b");
    expect(voice.characters.map((item) => item.name)).toEqual(["You", "Derek", "Chloe"]);
    expect(voice.style).toEqual({ prefix: "", footer: "flat style" });
    expect(list.find((item) => item.fileName === "user-test.srt")!.characters.map((item) => item.name)).toEqual(["You", "Derek"]);
    // Lần sau đọc lại file, không chuyển lại.
    const again = new ProjectStore(join(root, "projects"), { jobsDir: jobs });
    expect(again.list()).toHaveLength(2);
  });

  it("không có thư mục jobs: danh sách trống; file hỏng: bắt đầu lại", () => {
    const root = temp();
    expect(new ProjectStore(join(root, "p"), { jobsDir: join(root, "nope") }).list()).toEqual([]);
    mkdirSync(join(root, "q"));
    writeFileSync(join(root, "q", "projects.json"), "not json");
    expect(new ProjectStore(join(root, "q")).list()).toEqual([]);
  });
});

describe("dự án: tạo, sửa, nhân bản, xoá", () => {
  it("giữ SRT, nhân vật, job; nhân bản chép cả SRT; xoá không đụng job", () => {
    let t = 100;
    const store = new ProjectStore(temp(), { now: () => ++t });
    const made = store.create({ name: "  Tập   1 ", fileName: "a.srt", source: "1\n00:00:00,000 --> 00:00:02,000\nXin chào\n", characters: [{ name: "@Mia", note: "em gái" }, { name: "Mia" }, { name: "" }, "Derek"] as never });
    if ("error" in made) throw new Error(made.error);
    expect(made.name).toBe("Tập 1");
    expect(made.characters).toEqual([{ name: "Mia", note: "em gái" }, { name: "Derek" }]);
    expect(store.source(made.id)).toContain("Xin chào");
    expect(store.update(made.id, { jobId: "job-x1", flowJobId: "fj-y2" })!.jobId).toBe("job-x1");
    expect(store.update(made.id, { jobId: "../evil" })!.jobId).toBeUndefined();
    expect(store.update(made.id, { style: { prefix: "p", footer: "f" } })!.style).toEqual({ prefix: "p", footer: "f" });
    expect(store.update(made.id, { source: "x".repeat(4_000_001) })).toBeUndefined();
    const copy = store.duplicate(made.id);
    if (!copy || "error" in copy) throw new Error("dup");
    expect(copy.name).toBe("Tập 1 (bản sao)");
    expect(store.source(copy.id)).toContain("Xin chào");
    expect(store.list()[0].id).toBe(copy.id);
    expect(store.remove(made.id)).toBe(true);
    expect(store.remove(made.id)).toBe(false);
    expect(store.source(made.id)).toBeNull();
    expect(store.duplicate("nope")).toBeUndefined();
    expect(store.update("nope", {})).toBeUndefined();
    const plain = store.create();
    expect("error" in plain ? "" : plain.name).toBe("Dự án 2");
  });

  it("làm sạch tên nhân vật", () => {
    expect(cleanCharacters("x")).toEqual([]);
    expect(cleanCharacters(["You", "you", "A".repeat(50), "Bà Tư", { name: "Lan", note: " " }])).toEqual([{ name: "You" }, { name: "Bà Tư" }, { name: "Lan" }]);
  });
});

describe("API /api/projects", () => {
  it("liệt kê, tạo, sửa, đọc SRT, nhân bản, xoá, lỗi", async () => {
    const store = new ProjectStore(temp());
    const call = (path: string, init?: RequestInit) => handleProjectsApi(new Request(`http://localhost${path}`, init), store);
    expect(isProjectsPath("/api/projects")).toBe(true);
    expect(isProjectsPath("/api/projectsx")).toBe(false);
    const created = await call("/api/projects", { method: "POST", body: JSON.stringify({ name: "Tập 2" }) });
    expect(created.status).toBe(201);
    const { project } = (await created.json()) as { project: { id: string } };
    expect(((await (await call("/api/projects")).json()) as { projects: unknown[] }).projects).toHaveLength(1);
    expect((await call(`/api/projects/${project.id}/source`)).status).toBe(404);
    const patched = await call(`/api/projects/${project.id}`, { method: "PATCH", body: JSON.stringify({ fileName: "b.srt", source: "abc" }) });
    expect(((await patched.json()) as { project: { hasSource: boolean } }).project.hasSource).toBe(true);
    expect(await (await call(`/api/projects/${project.id}/source`)).json()).toEqual({ fileName: "b.srt", text: "abc" });
    expect((await call(`/api/projects/${project.id}`)).status).toBe(200);
    expect((await call(`/api/projects/${project.id}`, { method: "PATCH", body: JSON.stringify({ source: "x".repeat(4_000_001) }) })).status).toBe(413);
    expect((await call(`/api/projects/${project.id}/duplicate`, { method: "POST" })).status).toBe(201);
    expect((await call(`/api/projects/${project.id}`, { method: "DELETE" })).status).toBe(200);
    expect((await call(`/api/projects/${project.id}`)).status).toBe(404);
    expect((await call("/api/projects", { method: "PUT" })).status).toBe(405);
    const other = ((await (await call("/api/projects")).json()) as { projects: { id: string }[] }).projects[0];
    expect((await call(`/api/projects/${other.id}/x`, { method: "POST" })).status).toBe(405);
  });
});

describe("dự án: kịch bản tự viết", () => {
  it("lưu, đọc qua API, nhân bản chép cả kịch bản, chuỗi rỗng thì xoá, xoá dự án xoá file", async () => {
    const store = new ProjectStore(temp());
    const made = store.create({ name: "Viết tay", script: "Câu một. Câu hai." });
    if ("error" in made) throw new Error(made.error);
    expect(made.hasScript).toBe(true);
    const call = (path: string, init?: RequestInit) => handleProjectsApi(new Request(`http://x${path}`, init), store);
    expect(await (await call(`/api/projects/${made.id}/script`)).json()).toEqual({ text: "Câu một. Câu hai." });
    const copy = store.duplicate(made.id);
    if (!copy || "error" in copy) throw new Error("copy");
    expect(store.script(copy.id)).toBe("Câu một. Câu hai.");
    await call(`/api/projects/${made.id}`, { method: "PATCH", body: JSON.stringify({ script: "  " }) });
    expect(store.get(made.id)?.hasScript).toBe(false);
    expect(await (await call(`/api/projects/${made.id}/script`)).json()).toEqual({ text: "" });
    expect(store.update(copy.id, { script: "x".repeat(4_000_001) })).toBeUndefined();
    store.remove(copy.id);
    expect(store.script(copy.id)).toBeNull();
  });
});

describe("dự án: đổi phong cách mặc định cũ một lần", () => {
  it("phong cách 2D phẳng cũ → webtoon của file mẫu, giữ phong cách riêng, không đổi lại lần sau", () => {
    const root = temp();
    const dir = join(root, "p");
    mkdirSync(dir);
    const base = { createdAt: 1, updatedAt: 1, fileName: "a.srt", characters: [] };
    writeFileSync(join(dir, "projects.json"), JSON.stringify({ projects: [
      { ...base, id: "a", name: "A", style: { prefix: "", footer: FLOW_STYLE_FOOTER } },
      { ...base, id: "b", name: "B", style: { prefix: "", footer: "my own" } },
    ] }));
    const store = new ProjectStore(dir);
    const styles = store.list().map((item) => item.style?.footer);
    expect(styles).toContain(WEBTOON_FOOTER);
    expect(styles).toContain("my own");
    expect(JSON.parse(readFileSync(join(dir, "projects.json"), "utf8")).styleV3).toBe(true);
    store.update("a", { style: { prefix: "", footer: FLOW_STYLE_FOOTER } });
    expect(new ProjectStore(dir).list().find((item) => item.id === "a")?.style?.footer).toBe(FLOW_STYLE_FOOTER);
  });
});
