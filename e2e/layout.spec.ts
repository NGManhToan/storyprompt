import { expect, test, type Page } from "@playwright/test";

// Bố cục bước 1 "Kịch bản gốc" ở các bề rộng cửa sổ hay gặp, cả khi thu danh sách cảnh.
// Chạy với server mock (STORYPROMPT_ALLOW_MOCK=1, ASSISTANT_MOCK=1, FLOW_MOCK=1): không gọi Gemini/Flow thật.
test.beforeEach(async ({ request }) => {
  const status = await request.get("/api/script/status");
  test.skip(!status.ok() || !((await status.json()) as { mock: boolean }).mock, "Cần server chạy chế độ mock");
});

async function box(page: Page, selector: string) {
  const rect = await page.locator(selector).first().boundingBox();
  if (!rect) throw new Error(`Không thấy ${selector}`);
  return rect;
}

for (const width of [1024, 1280, 1440]) {
  test(`bước 1 đủ rộng ở ${width}px, cả khi thu danh sách`, async ({ page }) => {
    await page.setViewportSize({ width, height: 768 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.locator('input[accept=".srt,.txt"]').setInputFiles("public/samples/nha-ben-song-20.srt");
    await expect.poll(async () => page.locator("#list .scene").count(), { timeout: 30_000 }).toBeGreaterThan(3);
    await page.locator('nav.steps button[data-s="1"]').click();

    const list = await box(page, "#list");
    expect(list.width).toBeGreaterThan(200);
    expect(list.height).toBeGreaterThan(300);
    const script = await box(page, ".v1 .card.scr");
    expect(script.width).toBeGreaterThan(width * 0.55);
    expect(script.height).toBeGreaterThan(300);
    expect((await box(page, ".v1 .gbx textarea")).width).toBeGreaterThan(300);

    await page.getByRole("button", { name: "Thu danh sách" }).click();
    await expect(page.locator("aside.side")).toBeHidden();
    await expect.poll(async () => (await box(page, ".v1 .card.scr")).width).toBeGreaterThan(width * 0.85);
    expect((await box(page, ".v1 .gbx textarea")).width).toBeGreaterThan(width * 0.5);
    expect((await box(page, ".v1 .card.scr")).height).toBeGreaterThan(300);

    // Bước 2 và 3 cũng phải đủ cao khi thu danh sách.
    await page.locator('nav.steps button[data-s="2"]').click();
    await expect.poll(async () => (await box(page, ".v2 .hero")).height).toBeGreaterThan(150);
    await page.locator('nav.steps button[data-s="3"]').click();
    await expect.poll(async () => (await box(page, ".v3")).height).toBeGreaterThan(300);
    await page.locator('nav.steps button[data-s="1"]').click();

    await page.getByRole("button", { name: "Mở danh sách" }).click();
    await expect(page.locator("#list")).toBeVisible();
  });
}

for (const [width, height] of [[390, 844], [412, 915]] as const) {
  test(`điện thoại ${width}px: không tràn ngang, nút đủ lớn để chạm`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, baseURL: test.info().project.use.baseURL });
    const page = await context.newPage();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.locator('input[accept=".srt,.txt"]').setInputFiles("public/samples/nha-ben-song-20.srt");
    await expect.poll(async () => page.locator("#list .scene").count(), { timeout: 30_000 }).toBeGreaterThan(3);
    for (const step of ["1", "2", "3"]) {
      await page.locator(`nav.steps button[data-s="${step}"]`).click();
      await page.waitForTimeout(300);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      const small = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>(".top button, nav.steps button, .tacts button, .h-r button")]
        .filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.height < 36; })
        .map((el) => el.getAttribute("aria-label") || el.textContent?.trim()));
      expect(small, `bước ${step}`).toEqual([]);
    }
    await context.close();
  });
}
