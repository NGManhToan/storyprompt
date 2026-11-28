import { expect, test, type Page } from "@playwright/test";

// Giao diện R2 + tính năng của nhánh feat/fast-free-pipeline.
// Chạy với server STORYPROMPT_ASSISTANT_MOCK=1 + STORYPROMPT_FLOW_MOCK=1 + STORYPROMPT_ALLOW_MOCK=1 (bật nút Mô phỏng): không gọi Gemini/Flow thật.
test.beforeEach(async ({ request }) => {
  const status = await request.get("/api/script/status");
  test.skip(!status.ok() || !((await status.json()) as { mock: boolean }).mock, "Cần server chạy chế độ mock");
});

async function openSample(page: Page) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("sp-r2-init")) {
      localStorage.clear();
      sessionStorage.setItem("sp-r2-init", "1");
    }
  });
  await page.goto("/");
  await page.locator('input[accept=".srt,.txt"]').setInputFiles("public/samples/nha-ben-song-20.srt");
  await expect.poll(async () => page.locator("#list .scene").count(), { timeout: 30_000 }).toBeGreaterThan(3);
}

test("thanh đầu R2: Kịch bản, Trợ lý AI, Tạo ảnh, ⌘K, menu Thêm/Xuất, không có link chia sẻ, phông tự host", async ({ page }) => {
  const external: string[] = [];
  page.on("request", (request) => {
    if (/fonts\.(googleapis|gstatic)\.com/.test(request.url())) external.push(request.url());
  });
  await openSample(page);
  // Không còn nút Link chia sẻ trên thanh đầu.
  await expect(page.getByTestId("share-bar")).toHaveCount(0);

  // "Viết kịch bản AI" nằm trong menu Thêm.
  await page.locator("#more").click();
  await page.getByTestId("script-open").click();
  await expect(page.getByTestId("script-studio")).toBeVisible();
  await page.getByTestId("script-studio").getByRole("button", { name: /Đóng/ }).first().click();
  await expect(page.getByTestId("script-studio")).toBeHidden();

  await page.getByTestId("assistant-open").click();
  const assistant = page.getByRole("dialog", { name: "Trợ lý AI" });
  await expect(assistant).toBeVisible();
  await assistant.getByRole("button", { name: /Đóng/ }).first().click();
  await expect(assistant).toBeHidden();

  // Chưa có prompt → nút Tạo ảnh khoá (trừ khi spec trước đã tạo job Flow cùng tên file, app tự gắn lại); ⌘K có lệnh mở công cụ.
  const flowJobs = ((await (await page.request.get("/api/flow/jobs")).json()) as { jobs?: { label?: string }[] }).jobs ?? [];
  if (!flowJobs.some((item) => item.label === "nha-ben-song-20.srt")) await expect(page.getByTestId("flow-open")).toBeDisabled();
  await page.keyboard.press("Control+k");
  await page.keyboard.type("Lịch sử");
  await expect(page.getByText("Lịch sử chạy nền")).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Lịch sử chạy" })).toBeVisible();
  await page.getByRole("dialog", { name: "Lịch sử chạy" }).getByRole("button", { name: /Đóng/ }).click();

  await page.locator("#more").click();
  for (const name of ["Báo cáo", "Lịch sử chạy", "Cài đặt", /^Mô phỏng/]) await expect(page.getByRole("menuitem", { name })).toBeVisible();
  await page.getByRole("menuitem", { name: /^Mô phỏng/ }).click();
  await expect(page.locator(".cta.run")).toBeHidden({ timeout: 60_000 });
  await expect(page.getByTestId("flow-open")).toBeEnabled({ timeout: 30_000 });
  await page.locator("#export").click();
  await expect(page.getByRole("menuitem", { name: "Flow (kèm ảnh tham chiếu)" })).toBeVisible();
  await page.keyboard.press("Escape");

  // Phông tải từ /fonts (offline vẫn đúng), không gọi Google Fonts.
  const fonts = await page.evaluate(async () => {
    const loaded = [];
    for (const family of ["Geist", "Be Vietnam Pro", "Inter", "Geist Mono"]) {
      const faces = await document.fonts.load(`16px "${family}"`, "Tiếng Việt");
      loaded.push(faces.length > 0 && faces.every((face) => face.status === "loaded"));
    }
    return loaded;
  });
  expect(fonts).toEqual([true, true, true, true]);
  const css = await page.request.get("/fonts/fonts.css");
  expect(css.ok()).toBe(true);
  expect(external).toEqual([]);
});

test("lời thoại AI: dịch sang tiếng Anh (xem trước → áp dụng) và viết lại tự nhiên (huỷ)", async ({ page }) => {
  await openSample(page);
  await page.locator('nav.steps button[data-s="2"]').click();
  const before = (await page.locator(".dlg").innerText()).trim();

  await page.getByRole("button", { name: "Công cụ lời thoại" }).click();
  await page.getByRole("menuitem", { name: "Dịch sang tiếng Anh" }).click();
  const preview = page.getByTestId("dialogue-ai");
  await expect(preview).toContainText("[EN]");
  await preview.getByRole("button", { name: "Áp dụng" }).click();
  await expect(preview).toBeHidden();
  await expect(page.locator(".dlg")).toContainText("[EN]");
  await expect(page.locator("#toast")).toContainText("Đã áp dụng lời thoại mới");

  // Lời thoại đã sửa được lưu lại (reload vẫn còn qua bản lưu).
  await page.getByRole("button", { name: "Công cụ lời thoại" }).click();
  await page.getByRole("menuitem", { name: "Viết lại tự nhiên hơn" }).click();
  await expect(preview).toContainText("(tự nhiên hơn)");
  await preview.getByRole("button", { name: "Huỷ" }).click();
  await expect(page.locator(".dlg")).not.toContainText("(tự nhiên hơn)");
  expect(before).not.toContain("[EN]");
});

test("bước 3: lưới dùng ảnh Flow thật (giả lập), tải từng ảnh + zip; bước 2 hiện ảnh Flow", async ({ page, request }) => {
  await openSample(page);
  await page.locator("#more").click();
  await page.locator("#runMock").click();
  await expect(page.locator(".cta.run")).toBeHidden({ timeout: 60_000 });
  await expect(page.getByTestId("flow-open")).toBeEnabled({ timeout: 30_000 });

  await page.getByTestId("flow-open").click();
  const dialog = page.getByRole("dialog", { name: "Tạo ảnh bằng Google Flow" });
  await dialog.getByRole("button", { name: /Tạo ảnh cho \d+ cảnh/ }).click();
  await expect(dialog.getByTestId("flow-progress")).toContainText(/[1-9]\d*\/\d+ cảnh có ảnh/, { timeout: 45_000 });
  await dialog.getByRole("button", { name: "Đóng" }).click();

  await page.locator('nav.steps button[data-s="3"]').click();
  const flowImg = page.locator('.tile .tw img[src*="/api/flow/img/"]');
  await expect.poll(async () => flowImg.count(), { timeout: 30_000 }).toBeGreaterThan(0);
  await expect(page.getByTestId("tile-flow").first()).toBeVisible();
  const zip = page.getByTestId("g3-zip");
  await expect(zip).toHaveAttribute("href", /\/api\/flow\/jobs\/.+\/zip$/);
  const download = page.locator('.tacts a[href*="download=1"]').first();
  const href = await download.getAttribute("href");
  expect(href).toBeTruthy();
  expect((await request.get(href!)).headers()["content-type"]).toMatch(/image\//);
  await expect(page.getByTestId("g3-flow")).toBeVisible();

  // Mở ô đầu tiên có ảnh → bước 2 hiện ảnh Flow + dải ảnh Flow (tải / tạo lại).
  await flowImg.first().click();
  await expect(page.locator(".hero img.cur")).toHaveAttribute("src", /\/api\/flow\/img\//);
  await expect(page.getByTestId("flow-strip")).toBeVisible();

  // Dừng job ảnh giả để không chạy nền sau test.
  await page.getByTestId("flow-open").click();
  const stop = dialog.getByRole("button", { name: "Dừng" });
  if (await stop.isVisible()) await stop.click();
});

test("dự án trống: chỉ 2 nút (Nhập file SRT, Viết kịch bản); tự viết → chia thành cảnh → Sửa kịch bản", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  const zone = page.getByTestId("dropzone");
  await expect(zone.getByRole("button")).toHaveCount(2);
  await expect(page.getByText("Thử với file mẫu")).toHaveCount(0);
  await page.getByTestId("dz-write").click();
  await page.getByTestId("script-writer-text").fill("You open the door. Derek is waiting in the rain.\n\nChloe hands you the letter. You read it twice.");
  await page.getByRole("radio", { name: "Mỗi câu một cảnh" }).click();
  await page.getByTestId("script-writer-split").click();
  await expect(page.locator("#list .scene")).toHaveCount(4);
  await page.getByTestId("script-edit").click();
  await expect(page.getByTestId("script-writer-text")).toHaveValue(/Chloe hands you the letter/);
});
