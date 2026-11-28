import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { classifyFlowError, countGeneration, gapMs, matchRefTitle, normalizeProjectUrl, poolState, splitMentions } from "../src/core/flowImages.js";
import { handleFlowApi } from "../src/server/flow/api.js";
import { chromeArgs, hiddenModeFromEnv } from "../src/server/flow/chrome.js";
import { FlowError, fullSizeSrc, newestTiles, type FlowDriver, type GenerateRequest } from "../src/server/flow/driver.js";
import { FlowImageManager } from "../src/server/flow/imageJobs.js";
import { buildZip, crc32 } from "../src/server/flow/zip.js";
import { flowDownloadName, flowDownloadNames, flowZipPicks, sceneNumber } from "../src/core/flowNames.js";

const PROJECT = "https://flow.google.com/project/0f8e4c1a-1111-2222-3333-444455556666";
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");

describe("tách @Tên", () => {
  it("giữ đúng thứ tự, tách cả @You's", () => {
    expect(splitMentions("@You's hand holds a card while @Derek waits. @you smiles", ["You", "Derek"])).toEqual([
      { mention: "You" },
      { text: "'s hand holds a card while " },
      { mention: "Derek" },
      { text: " waits. " },
      { mention: "You" },
      { text: " smiles" },
    ]);
  });
  it("không cắt tên dài hơn và bỏ qua tên không có ảnh", () => {
    expect(splitMentions("@Youth and @Chloe", ["You"])).toEqual([{ text: "@Youth and @Chloe" }]);
  });
});

describe("tìm ảnh tham chiếu trong Flow", () => {
  it("ưu tiên tên trùng, rồi tên tệp, rồi tệp StoryPrompt_<Tên>_", () => {
    const titles = ["Man standing on runway", "StoryPrompt_You_ee8b_67cc.png", "you.png", "You"];
    expect(matchRefTitle(titles, "You")).toBe(3);
    expect(matchRefTitle(titles.slice(0, 3), "you")).toBe(2);
    expect(matchRefTitle(titles.slice(0, 2), "You")).toBe(1);
    expect(matchRefTitle(["StoryPrompt_Youth_1.png", "Your desk"], "You")).toBe(-1);
    expect(matchRefTitle(titles, "Derek")).toBe(-1);
  });
});

describe("nhận ảnh mới trong lưới Flow", () => {
  it("chỉ lấy ô đứng trước ô cũ đầu tiên, bỏ ô cũ hiện ra ở cuối lưới ảo", () => {
    const t = (id: string) => ({ id, src: `s-${id}` });
    const before = new Set(["a", "b"]);
    expect(newestTiles([t("new"), t("a"), t("b"), t("old-hidden")], before).map((x) => x.id)).toEqual(["new"]);
    expect(newestTiles([t("a"), t("b"), t("old-hidden")], before)).toEqual([]);
    expect(newestTiles([t("x"), t("y")], before)).toEqual([]);
    expect(newestTiles([t("x")], new Set()).map((x) => x.id)).toEqual(["x"]);
  });
});

describe("hạn mức", () => {
  it("đặt lại sau 24 giờ từ lần đầu", () => {
    const t0 = 1_000_000;
    let usage = countGeneration({}, "pro", t0);
    usage = countGeneration(usage, "pro", t0 + 1000, 1);
    expect(poolState(usage, "pro", t0 + 2000)).toMatchObject({ used: 2, limit: 20, left: 18 });
    expect(poolState(usage, "pro", t0 + 24 * 3600 * 1000)).toMatchObject({ used: 0, left: 20 });
    expect(poolState(usage, "nb2", t0)).toMatchObject({ limit: 400, left: 400 });
  });
  it("giãn cách nằm trong khoảng", () => {
    expect(gapMs(60, 120, () => 0)).toBe(60_000);
    expect(gapMs(60, 120, () => 1)).toBe(120_000);
  });
});

describe("phân loại lỗi và link", () => {
  it("nhận câu trong trợ giúp Flow", () => {
    expect(classifyFlowError("You're requesting generations too quickly")).toBe("rate");
    expect(classifyFlowError("Something new")).toBe("unknown");
  });
  it("chỉ nhận link project Flow", () => {
    expect(normalizeProjectUrl(`${PROJECT}/`)).toBe(PROJECT);
    expect(normalizeProjectUrl("https://evil.example/project/0f8e4c1a-1111-2222-3333-444455556666")).toBeNull();
  });
  it("đổi ảnh xem trước /asb/ sang cỡ gốc", () => {
    expect(fullSizeSrc("https://flow.google.com/asb/abc_DEF=s512-rw")).toBe("https://flow.google.com/asb/abc_DEF=s0");
    expect(fullSizeSrc("https://flow-content.google/image/0f8e4c1a-1111-2222-3333-444455556666")).toBe("https://flow-content.google/image/0f8e4c1a-1111-2222-3333-444455556666");
  });
  it("zip đúng CRC", () => {
    expect(crc32(Buffer.from("123456789"))).toBe(0xcbf43926);
    const zip = buildZip([{ name: "scene-001.png", data: PNG }]);
    expect(zip.readUInt32LE(0)).toBe(0x04034b50);
    expect(zip.readUInt32LE(zip.length - 22)).toBe(0x06054b50);
  });
});

class FakeDriver implements FlowDriver {
  calls: GenerateRequest[] = [];
  failWith: FlowError[] = [];
  async status() {
    return { browserOpen: true, signedIn: true, url: PROJECT, inProject: true };
  }
  uploads: string[] = [];
  prepared: (string | undefined)[] = [];
  inFlow = new Set(["You", "Derek"]);
  async open() {}
  async currentProjectUrl() {
    return PROJECT;
  }
  async prepare(url?: string) {
    this.prepared.push(url);
    return url || PROJECT;
  }
  async checkReferences(_url: string, names: string[]) {
    return Object.fromEntries(names.map((name) => [name, this.inFlow.has(name)]));
  }
  async uploadReference(_url: string, file: string) {
    this.uploads.push(file);
    this.inFlow.add(file.replace(/^.*[\\/]/, "").replace(/\.[a-z]+$/i, ""));
  }
  async generate(request: GenerateRequest) {
    this.calls.push(request);
    const fail = this.failWith.shift();
    if (fail) throw fail;
    return [{ data: PNG, mime: "image/png", width: 1376, height: 768 }];
  }
}

const dirs: string[] = [];
function setup(driver = new FakeDriver()) {
  const dir = mkdtempSync(join(tmpdir(), "flow-"));
  dirs.push(dir);
  let clock = 1_700_000_000_000;
  const sleeps: number[] = [];
  const manager = new FlowImageManager({
    dir,
    driver,
    now: () => (clock += 10),
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    random: () => 0.5,
  });
  manager.setConfig({ projectUrl: PROJECT });
  return { manager, driver, sleeps, dir };
}
async function settle(manager: FlowImageManager) {
  for (let i = 0; i < 200 && manager.activeId(); i++) await new Promise((resolve) => setTimeout(resolve, 5));
  await new Promise((resolve) => setTimeout(resolve, 5));
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const SCENES = [
  { sceneId: "001", prompt: "@You opens the laptop.", references: ["You"] },
  { sceneId: "002", prompt: "@Derek points at the screen.", references: ["Derek"] },
  { sceneId: "003", prompt: "An empty office at night.", references: [] },
];

describe("job ảnh Flow", () => {
  it("tạo từng cảnh, nghỉ giữa hai ảnh, đếm hạn mức", async () => {
    const { manager, driver, sleeps } = setup();
    const made = manager.create({ label: "test", scenes: SCENES });
    expect(made.ok).toBe(true);
    await settle(manager);
    const job = manager.get((made as { id: string }).id)!;
    expect(job.status).toBe("done");
    expect(job.scenes.every((scene) => scene.images.length === 1)).toBe(true);
    expect(driver.calls.map((call) => call.model)).toEqual(["nano-banana-2.1", "nano-banana-2.1", "nano-banana-2.1"]);
    expect(sleeps).toEqual([37_500, 37_500]);
    expect(manager.quota().nb2.used).toBe(3);
  });

  it("Flow báo tạo quá nhanh: nghỉ 30 phút rồi tự chạy lại một lần", async () => {
    const driver = new FakeDriver();
    driver.failWith = [new FlowError("rate", "Flow báo: You're requesting generations too quickly")];
    const { manager, sleeps } = setup(driver);
    const made = manager.create({ scenes: SCENES }) as { id: string };
    await settle(manager);
    const job = manager.get(made.id)!;
    expect(job.status).toBe("done");
    expect(sleeps).toContain(30 * 60_000);
    expect(driver.calls).toHaveLength(4);
  });

  it("báo tạo quá nhanh lần hai thì dừng hẳn; bấm Chạy tiếp thì chạy lại", async () => {
    const driver = new FakeDriver();
    const rate = () => new FlowError("rate", "Flow báo: You're requesting generations too quickly");
    driver.failWith = [rate(), rate()];
    const { manager, sleeps } = setup(driver);
    const made = manager.create({ scenes: SCENES }) as { id: string };
    await settle(manager);
    const job = manager.get(made.id)!;
    expect(job.status).toBe("paused");
    expect(job.pauseKind).toBe("rate");
    expect(sleeps.filter((ms) => ms === 30 * 60_000)).toHaveLength(1);
    expect(manager.resume(made.id).ok).toBe(true);
    await settle(manager);
    expect(manager.get(made.id)!.status).toBe("done");
  });

  it("trước khi vẽ: tự tải ảnh nhân vật còn thiếu từ máy lên Flow", async () => {
    const { manager, driver } = setup();
    expect(manager.saveRef("Arthur", "image/png", PNG).ok).toBe(true);
    expect(manager.saveRef("../x", "image/png", PNG).ok).toBe(false);
    expect(manager.saveRef("Chloe", "text/html", PNG).ok).toBe(false);
    const made = manager.create({ scenes: [...SCENES, { sceneId: "004", prompt: "@Arthur signs.", references: ["Arthur"] }] }) as { id: string };
    await settle(manager);
    expect(driver.uploads.map((file) => file.replace(/^.*[\\/]/, ""))).toEqual(["Arthur.png"]);
    expect(manager.get(made.id)!.status).toBe("done");
    expect(manager.listRefs().map((ref) => ref.name)).toEqual(["Arthur"]);
  });

  it("thiếu ảnh nhân vật cả trong Flow lẫn trên máy: dừng trước khi vẽ, nói rõ tên", async () => {
    const { manager, driver } = setup();
    const made = manager.create({ scenes: [{ sceneId: "001", prompt: "@Julian waves.", references: ["Julian"] }] }) as { id: string };
    await settle(manager);
    const job = manager.get(made.id)!;
    expect(job.pauseKind).toBe("missing-ref");
    expect(job.pauseReason).toContain("Julian");
    expect(driver.calls).toHaveLength(0);
  });

  it("chưa chọn project: app tự chọn và nhớ", async () => {
    const driver = new FakeDriver();
    const { manager } = setup(driver);
    manager.setConfig({ projectUrl: "" });
    const made = manager.create({ scenes: SCENES }) as { id: string };
    expect(made.id).toBeTruthy();
    await settle(manager);
    expect(manager.config.projectUrl).toBe(PROJECT);
    expect(manager.get(made.id)!.projectUrl).toBe(PROJECT);
  });

  it("cấu hình cũ 60–120 giây được đổi sang mặc định mới 30–45 giây", () => {
    const { manager, dir, driver } = setup();
    manager.setConfig({ gapMinSec: 60, gapMaxSec: 120 });
    const again = new FlowImageManager({ dir, driver });
    expect([again.config.gapMinSec, again.config.gapMaxSec]).toEqual([30, 45]);
  });

  it("Chrome chạy ẩn bằng headless của chính Chrome, không giả user-agent", () => {
    const headless = chromeArgs("/p", 9333, "headless", "https://flow.google.com/");
    expect(headless).toContain("--headless=new");
    expect(headless.join(" ")).not.toMatch(/user-agent|stealth|AutomationControlled/i);
    expect(chromeArgs("/p", 9333, "visible", "https://flow.google.com/")).not.toContain("--headless=new");
    expect(chromeArgs("/p", 9333, "offscreen", "x").join(" ")).toContain("--window-position=-3000,-3000");
    expect(hiddenModeFromEnv(undefined)).toBe("headless");
    expect(hiddenModeFromEnv("offscreen")).toBe("offscreen");
  });

  it("dừng khi hết hạn mức Pro", async () => {
    const { manager } = setup();
    for (let i = 0; i < 20; i++) manager.usage = countGeneration(manager.usage, "pro", Date.now() + 1e12);
    const made = manager.create({ scenes: SCENES, model: "nano-banana-pro" }) as { id: string };
    await settle(manager);
    expect(manager.get(made.id)!.pauseKind).toBe("quota");
  });

  it("tạo lại một cảnh thay ảnh cũ; API zip và ảnh chỉ đọc file hợp lệ", async () => {
    const { manager, driver } = setup();
    const made = manager.create({ scenes: SCENES }) as { id: string };
    await settle(manager);
    expect(manager.regenerate(made.id, "002", "@Derek waves.").ok).toBe(true);
    await settle(manager);
    const scene = manager.get(made.id)!.scenes[1];
    expect(scene.images[0].file).toBe("002-2-1.png");
    expect(driver.calls.at(-1)?.prompt).toBe("@Derek waves.");
    const zip = await handleFlowApi(new Request(`http://localhost/api/flow/jobs/${made.id}/zip`), manager, driver);
    expect(zip.headers.get("content-type")).toBe("application/zip");
    // Tên ảnh trong zip theo số cảnh: 1.png, 2.png… (không còn scene-001.png).
    const zipText = Buffer.from(await zip.arrayBuffer()).toString("latin1");
    expect(zipText).toContain("1.png");
    expect(zipText).toContain("2.png");
    expect(zipText).not.toContain("scene-");
    const one = await handleFlowApi(new Request(`http://localhost/api/flow/img/${made.id}/${scene.images[0].file}?download=1`), manager, driver);
    expect(one.headers.get("content-disposition")).toContain('filename="2.png"');
    const bad = await handleFlowApi(new Request(`http://localhost/api/flow/img/${made.id}/..%2F..%2Fsecret.png`), manager, driver);
    expect(bad.status).toBe(404);
    const refs = await handleFlowApi(new Request("http://localhost/api/flow/check-refs", { method: "POST", body: JSON.stringify({ names: ["You", "Arthur"] }) }), manager, driver);
    expect(await refs.json()).toMatchObject({ found: { You: true, Arthur: false } });
  });

  it("server khởi động lại: job đang chạy thành bị ngắt, không tự chạy", () => {
    const { manager, dir, driver } = setup();
    const made = manager.create({ scenes: SCENES }) as { id: string };
    manager.cancel(made.id);
    const job = manager.get(made.id)!;
    job.status = "running";
    manager.flush();
    const again = new FlowImageManager({ dir, driver });
    expect(again.get(made.id)!.status).toBe("interrupted");
    expect(again.activeId()).toBeNull();
  });
});

describe("tên file khi tải ảnh Flow", () => {
  it("chỉ là số cảnh, không số 0 ở đầu, không hậu tố, giữ đuôi thật", () => {
    expect(sceneNumber("001")).toBe("1");
    expect(sceneNumber("012-s2")).toBe("12");
    expect(sceneNumber("000")).toBe("0");
    expect(sceneNumber("intro scene")).toBe("intro-scene");
    const names = flowDownloadNames([
      { sceneId: "001", images: [{ file: "001-1.png" }] },
      { sceneId: "002", images: [{ file: "002-1.JPG" }] },
      { sceneId: "003", images: [] },
      { sceneId: "010", images: [{ file: "010-1.webp" }, { file: "010-2.webp" }] },
    ]);
    expect(names.get("001-1.png")).toBe("1.png");
    expect(names.get("002-1.JPG")).toBe("2.jpg");
    expect(names.get("010-1.webp")).toBe("10.webp");
    expect(names.get("010-2.webp")).toBe("10.webp");
    expect(flowDownloadName([{ sceneId: "002", images: [{ file: "c" }] }], "c")).toBe("2.png");
    expect(flowDownloadName([], "zzz.png")).toBe("zzz.png");
  });
  it("zip: mỗi cảnh một ảnh (ảnh mới nhất), tên 1.png, 2.png", () => {
    const picks = flowZipPicks([
      { sceneId: "001", images: [{ file: "old.png", createdAt: 1 }, { file: "new.png", createdAt: 5 }] },
      { sceneId: "002", images: [{ file: "b.jpg", createdAt: 2 }] },
      { sceneId: "003", images: [] },
    ]);
    expect(picks.map((item) => [item.name, item.image.file])).toEqual([["1.png", "new.png"], ["2.jpg", "b.jpg"]]);
  });
});
