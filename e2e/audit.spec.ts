import { expect, test, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const srt = `1
00:00:00,000 --> 00:00:08,000
Hello from the dropped street scene.

2
00:00:08,000 --> 00:00:16,000
Second beat stays on the wet pavement.
`;

function contrast(a: string, b: string) {
  const channel = (rgb: string) => rgb.match(/\d+/g)!.slice(0, 3).map((part) => {
    const value = Number(part) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  const lum = (rgb: string) => {
    const [r, g, b] = channel(rgb);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const hi = Math.max(lum(a), lum(b));
  const lo = Math.min(lum(a), lum(b));
  return (hi + 0.05) / (lo + 0.05);
}

async function promptMenu(page: Page) {
  await page.locator(".pc .sp-car").click();
}

async function moreMenu(page: Page) {
  await page.locator("#more").click();
}

async function imageMenu(page: Page) {
  await page.locator(".mp-tg").click();
}

async function dropSrt(page: Page, name: string, body = srt) {
  await page.locator(".drop").evaluate((element, payload: { name: string; body: string }) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([payload.body], payload.name, { type: "application/x-subrip" }));
    element.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: transfer }));
    element.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: transfer }));
  }, { name, body });
  await expect(page.locator("#title")).toContainText("Cố định 8s");
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("storyprompt.settings.v2", JSON.stringify({
      geminiKey: "test-key",
      directBrowser: false,
      lane: "gemini",
      maxAttempts: 1,
      batchSize: 4,
      concurrency: 1,
    }));
  });
});

test("empty drop, clipboard, edit survival, clear, style, nav, theme", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".dz")).toBeVisible();
  await dropSrt(page, "drop-one.srt");
  await expect(page.locator("#list .scene")).toHaveCount(2);

  await page.locator("#prompt").fill("A quiet street prompt that must survive the scene change.");
  await page.locator("#next").click();
  await expect(page.locator("#title")).toContainText("#002");
  await page.locator("#prev").click();
  await expect(page.locator("#prompt")).toHaveValue("A quiet street prompt that must survive the scene change.");

  await promptMenu(page);
  await page.locator("#clear").click();
  await expect(page.getByText("Xóa nội dung prompt của cảnh này?")).toBeVisible();
  await page.getByRole("button", { name: "Giữ lại" }).click();
  await expect(page.locator("#prompt")).toHaveValue("A quiet street prompt that must survive the scene change.");
  await promptMenu(page);
  await page.locator("#clear").click();
  await page.getByRole("button", { name: "Xóa", exact: true }).click();
  await expect(page.locator("#prompt")).toHaveValue("");

  await page.locator("#prompt").fill("Clipboard sentence for the street still.");
  await promptMenu(page);
  await page.locator("#copy").click();
  await expect.poll(async () => page.evaluate(() => navigator.clipboard.readText())).toContain("Clipboard sentence");

  await page.locator("#style").selectOption("flat");
  await expect.poll(async () => page.evaluate(() => localStorage.getItem("storyprompt.settings.v4") || "")).toContain("Flat 2D cartoon");

  await moreMenu(page);
  await page.getByTitle("Báo cáo").click();
  await expect(page.getByRole("heading", { name: "Báo cáo" })).toBeVisible();
  await page.getByRole("button", { name: "Đóng ×" }).click();
  await moreMenu(page);
  await page.getByTitle("Cài đặt").click();
  await expect(page.getByRole("heading", { name: "Cài đặt" })).toBeVisible();
  await page.getByRole("button", { name: "Đóng" }).click();
  await page.locator(".collapse").click();
  await expect(page.locator(".scenes")).toBeHidden();
  await page.locator(".collapse").click();
  await expect(page.locator(".scenes")).toBeVisible();

  // Dark is the default; check prompt text contrast in both themes.
  await expect(page.locator("body")).toHaveClass(/dark/);
  const readable = async () => page.evaluate(() => {
    const text = getComputedStyle(document.querySelector("#prompt")!).color;
    const card = getComputedStyle(document.querySelector(".pc")!).backgroundColor;
    return { text, card, title: document.querySelector("#title")!.textContent };
  });
  const dark = await readable();
  expect(dark.title).toContain("#001");
  expect(contrast(dark.text, dark.card)).toBeGreaterThan(4.5);
  await moreMenu(page);
  await page.locator("#theme").click();
  await expect(page.locator("body")).not.toHaveClass(/dark/);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.waitForTimeout(700);
  const light = await readable();
  expect(contrast(light.text, light.card)).toBeGreaterThan(4.5);
  await moreMenu(page);
  await page.locator("#theme").click();
  await expect(page.locator("body")).toHaveClass(/dark/);
});

test("wrong file type shakes the drop zone and explains", async ({ page }) => {
  await page.goto("/");
  await page.locator(".drop").evaluate((element) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(["x"], "anh-bia.pdf", { type: "application/pdf" }));
    element.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: transfer }));
  });
  await expect(page.locator(".dz.err")).toBeVisible();
  await expect(page.locator("#toast")).toContainText("Chỉ nhận file .srt");
  await expect(page.locator("#list .scene")).toHaveCount(0);
});

test("reduced motion skips the parse animation", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await dropSrt(page, "calm-one.srt");
  await expect(page.locator(".ppn")).toHaveCount(0);
  await expect(page.locator("#list .scene")).toHaveCount(2);
});

test("steps, flow grid, dialogue editor and command bar", async ({ page }) => {
  await page.goto("/");
  await dropSrt(page, "steps-one.srt");

  await page.locator('.tabs button[data-s="3"]').click();
  await expect(page.locator(".tile")).toHaveCount(2);
  await page.locator(".tile").nth(1).locator(".tile-hit").click();
  await expect(page.locator('.tabs button[data-s="2"]')).toHaveClass(/on/);
  await expect(page.locator("#title")).toContainText("#002");

  const line = page.locator(".cue p").first();
  await line.click();
  await line.evaluate((element) => { element.textContent = "Second beat stays on the dry pavement."; });
  await line.press("Enter");
  await expect(page.locator(".cue p").first()).toHaveText("Second beat stays on the dry pavement.");

  await page.locator(".cue p").first().evaluate((element) => {
    const node = element.firstChild!;
    const range = document.createRange();
    range.setStart(node, "Second beat".length);
    range.collapse(true);
    (element as HTMLElement).focus();
    const selection = getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    element.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true }));
  });
  await page.locator(".dlgc .ddw .ib").click();
  await page.locator("#DSP").click();
  await expect(page.locator(".cue")).toHaveCount(2);
  await expect(page.locator(".cue p").nth(1)).toHaveText("stays on the dry pavement.");

  await page.locator('.tabs button[data-s="1"]').click();
  await expect(page.locator(".sc")).toHaveCount(2);
  await expect(page.locator(".sc.on")).toContainText("stays on the dry pavement.");

  await page.keyboard.press("Control+k");
  await expect(page.locator(".pal")).toBeVisible();
  await page.keyboard.type("Cảnh 001");
  await page.keyboard.press("Enter");
  await expect(page.locator(".pal")).toHaveCount(0);
  await expect(page.locator('.tabs button[data-s="2"]')).toHaveClass(/on/);
  await expect(page.locator("#title")).toContainText("#001");
});

test("autosave states, restore on reopen, and dismiss", async ({ page }) => {
  await page.goto("/");
  await dropSrt(page, "save-one.srt");
  await page.locator("#prompt").fill("Saved prompt that must come back after reload.");
  await expect(page.locator(".saved")).toContainText(/Chưa lưu|Đang lưu/);
  await expect(page.locator(".saved")).toContainText("Đã lưu", { timeout: 8_000 });

  // The checkpoint is offered again when the same file is reopened.
  await page.reload();
  await dropSrt(page, "save-one.srt");
  await expect(page.locator(".restore")).toBeVisible();
  const banner = await page.evaluate(() => {
    const root = document.querySelector(".restore")!;
    const keep = root.querySelector(".primary")!;
    const drop = [...root.querySelectorAll("button")].find((button) => button.textContent?.includes("Bỏ"))!;
    return {
      keep: { fg: getComputedStyle(keep).color, bg: getComputedStyle(keep).backgroundColor },
      drop: { fg: getComputedStyle(drop).color, bg: getComputedStyle(drop).backgroundColor },
    };
  });
  expect(contrast(banner.keep.fg, banner.keep.bg)).toBeGreaterThan(3);
  expect(contrast(banner.drop.fg, banner.drop.bg)).toBeGreaterThan(3);
  await page.getByRole("button", { name: "Tiếp tục" }).click();
  await expect(page.locator("#prompt")).toHaveValue("Saved prompt that must come back after reload.");

  await page.reload();
  await dropSrt(page, "save-one.srt");
  await expect(page.locator(".restore")).toBeVisible();
  await page.getByRole("button", { name: "Bỏ" }).click();
  await expect(page.locator(".restore")).toHaveCount(0);
  await expect(page.locator("#prompt")).toHaveValue("");
});

test("save failed when storage throws", async ({ page }) => {
  await page.goto("/");
  await dropSrt(page, "fail-save.srt");
  await page.evaluate(() => {
    indexedDB.open = () => {
      throw new Error("blocked");
    };
  });
  await page.locator("#prompt").fill("This edit should report a failed save.");
  await expect(page.locator(".saved")).toContainText("Lưu thất bại", { timeout: 8_000 });
});

test("image add, lightbox, remove, and failed rewrite keeps the prompt", async ({ page }) => {
  await page.route("**/api/generate", (route) => route.fulfill({ status: 504, contentType: "application/json", body: "{\"error\":\"timeout\"}" }));
  // Lượt chạy thật đi qua job nền ở server (/api/jobs): giả lập server quá giờ.
  await page.route("**/api/jobs", (route) => (route.request().method() === "POST" ? route.fulfill({ status: 504, contentType: "application/json", body: "{\"error\":\"timeout\"}" }) : route.continue()));
  await page.goto("/");
  await dropSrt(page, "image-one.srt");
  await page.locator("#prompt").fill("Keep this prompt when the provider times out.");
  await expect(page.locator(".saved")).toContainText("Đã lưu", { timeout: 8_000 });
  await page.locator("input[accept='image/*']").setInputFiles("public/fixtures/still-1.jpg");
  // Một ảnh: hiện trên ảnh lớn, không có dải chuyển ảnh (chỉ hiện khi từ 2 ảnh).
  await expect(page.locator(".hero img.cur")).toBeVisible();
  await expect(page.locator(".gallery")).toBeHidden();
  await imageMenu(page);
  await page.locator("#expand").click();
  await expect(page.locator("#lightbox")).toBeVisible();
  await page.locator("#close").click();
  await imageMenu(page);
  await page.locator(".remove-still").click();
  await expect(page.locator(".hero img.cur")).toHaveCount(0);

  await page.locator("input[accept='image/*']").setInputFiles(["public/fixtures/still-1.jpg", "public/fixtures/still-2.jpg"]);
  await expect(page.locator(".gallery")).toBeVisible();
  await page.locator("#imageNext").click();
  await expect(page.locator("#thumbList button.active")).toHaveCount(1);

  await moreMenu(page);
  await page.locator("#runAll").click();
  await expect(page.locator("#prompt")).toHaveValue("Keep this prompt when the provider times out.", { timeout: 20_000 });
});

test("invalid generate body does not wipe the prompt", async ({ page }) => {
  await page.route("**/api/generate", (route) => route.fulfill({ status: 200, contentType: "application/json", body: "not-json" }));
  await page.route("**/api/jobs", (route) => (route.request().method() === "POST" ? route.fulfill({ status: 200, contentType: "application/json", body: "not-json" }) : route.continue()));
  await page.goto("/");
  await dropSrt(page, "bad-json.srt");
  await page.locator("#prompt").fill("Prompt that must remain after a broken response.");
  await expect(page.locator(".saved")).toContainText("Đã lưu", { timeout: 8_000 });
  await moreMenu(page);
  await page.locator("#runAll").click();
  await expect(page.locator("#prompt")).toHaveValue("Prompt that must remain after a broken response.", { timeout: 20_000 });
});

test("viewport shots without horizontal overflow", async ({ page }) => {
  const dir = "test-results/viewports";
  await mkdir(dir, { recursive: true });
  const viewports = [
    [1920, 1080],
    [1440, 900],
    [1366, 768],
    [1280, 720],
    [1024, 576],
    [768, 1024],
    [390, 844],
  ] as const;
  for (const [width, height] of viewports) {
    await page.setViewportSize({ width, height });
    await page.goto("/?fixture=1");
    await expect(page.locator("#title")).toContainText("#001 Cố định 8s");
    await expect(page.locator("#prompt")).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(overflow, `overflow at ${width}x${height}`).toBeLessThanOrEqual(1);
    await page.screenshot({ path: `${dir}/app-${width}x${height}-dark.png` });
    await moreMenu(page);
    await page.locator("#theme").click();
    await expect(page.locator("body")).not.toHaveClass(/dark/);
    await page.screenshot({ path: `${dir}/app-${width}x${height}-light.png` });
    await moreMenu(page);
    await page.locator("#theme").click();
  }
});
