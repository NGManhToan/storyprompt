import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// Chạy với server STORYPROMPT_ASSISTANT_MOCK=1 (hoặc STORYPROMPT_SCRIPT_MOCK=1) + STORYPROMPT_FLOW_MOCK=1: không gọi Gemini/Flow thật.
test.beforeEach(async ({ request }) => {
  const status = await request.get("/api/script/status");
  test.skip(!status.ok() || !((await status.json()) as { mock: boolean }).mock, "Cần server chạy chế độ mock");
  // Trả quy tắc + prompt về mặc định để các lượt chạy không ảnh hưởng nhau.
  await request.post("/api/script/rules", { data: { reset: true } });
  await request.post("/api/script/settings", { data: { reset: true } });
});

async function openStudio(page: Page) {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("sp-e2e-init")) {
      localStorage.removeItem("storyprompt.scripts.v1");
      localStorage.removeItem("storyprompt.job.v1");
      sessionStorage.setItem("sp-e2e-init", "1");
    }
  });
  await page.goto("/");
  // "Viết kịch bản AI" nằm trong menu Thêm.
  await page.locator("#more").click();
  await page.getByTestId("script-open").click();
  const studio = page.getByTestId("script-studio");
  await expect(studio).toBeVisible();
  return studio;
}

test("kịch bản: mẫu → 1-Click 2 phần (stream) → phát âm → tìm & thay + hoàn tác → xuất", async ({ page }) => {
  const studio = await openStudio(page);
  await studio.getByRole("button", { name: "Thanksgiving Dinner", exact: false }).first().click();
  await expect(studio.getByLabel("Topic")).not.toHaveValue("");
  await studio.getByTestId("script-oneclick").click();
  await expect(studio.getByTestId("script-running")).toBeVisible();
  await expect(studio.getByTestId("script-running")).toBeHidden({ timeout: 30_000 });
  await expect(studio.getByTestId("script-stats")).toContainText("Phần 1");
  await expect(studio.getByTestId("script-stats")).toContainText("Phần 2");
  const text = await studio.getByLabel("Nội dung kịch bản").inputValue();
  expect(text).toContain("movement one");
  expect(text).toContain("movement four");
  const words = Number((await studio.getByTestId("script-words").textContent())!.replace(/\D/g, ""));
  expect(words).toBeGreaterThan(400);

  // Phát âm: SUV / APR được sửa.
  await expect(studio.getByTestId("script-phonetics")).toContainText("SUV");
  await studio.getByTestId("script-phonetics-fix").click();
  expect(await studio.getByLabel("Nội dung kịch bản").inputValue()).not.toMatch(/\bSUV\b/);

  // Tìm & thay giữ thẻ delay, rồi hoàn tác.
  await studio.getByLabel("Tìm", { exact: true }).fill("delay");
  await expect(studio.getByTestId("script-matches")).toContainText("0 chỗ khớp");
  await studio.getByLabel("Tìm", { exact: true }).fill("banking app");
  await studio.getByLabel("Thay bằng").fill("phone app");
  await studio.getByRole("button", { name: "Thay tất cả" }).click();
  const replaced = await studio.getByLabel("Nội dung kịch bản").inputValue();
  expect(replaced).toContain("phone app");
  expect(replaced).toContain("[delay=0.8s]");
  await studio.getByTestId("script-undo").click();
  expect(await studio.getByLabel("Nội dung kịch bản").inputValue()).toContain("banking app");

  // Xuất .txt sạch: không còn thẻ delay.
  const download = page.waitForEvent("download");
  await studio.getByRole("button", { name: ".txt sạch" }).click();
  const file = await (await download).path();
  const clean = readFileSync(file!, "utf8");
  expect(clean).not.toContain("[delay");
  expect(clean.length).toBeGreaterThan(1000);

  // Lưu trong máy: tải lại trang vẫn còn.
  await page.reload();
  // "Viết kịch bản AI" nằm trong menu Thêm.
  await page.locator("#more").click();
  await page.getByTestId("script-open").click();
  expect(await page.getByTestId("script-studio").getByLabel("Nội dung kịch bản").inputValue()).toContain("movement four");
});

test("kịch bản: quy tắc lưu ở server, cài đặt prompt lưu/khôi phục, giọng đọc tắt ở mock", async ({ page, request }) => {
  const studio = await openStudio(page);
  const rules = studio.getByTestId("script-rules");
  await expect(rules.locator("li")).toHaveCount(15);
  await studio.getByLabel("Xoá quy tắc SUV").click();
  await expect(rules.locator("li")).toHaveCount(14);
  const saved = (await (await request.get("/api/script/rules")).json()) as { rules: unknown[] };
  expect(saved.rules).toHaveLength(14);

  await studio.getByTestId("script-settings-open").click();
  const settings = studio.getByTestId("script-settings");
  await settings.getByLabel("systemInstruction").fill("Custom system for test.");
  await settings.getByRole("button", { name: "Lưu prompt" }).click();
  await expect(settings).toContainText("Đã chỉnh sửa");
  expect(((await (await request.get("/api/script/settings")).json()) as { systemInstruction: string }).systemInstruction).toBe("Custom system for test.");
  await settings.getByRole("button", { name: "Khôi phục mặc định" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Khôi phục" }).click();
  await expect(settings).toContainText("Đang dùng mặc định");

  await expect(studio.getByTestId("script-tts-reason")).toContainText("mock");
});

test("kịch bản → cảnh → phân cảnh 3 shot (xác nhận) → Flow đếm đúng số ảnh", async ({ page }) => {
  const studio = await openStudio(page);
  await studio.getByRole("button", { name: "Blue-Collar Route", exact: false }).first().click();
  await studio.getByRole("button", { name: "Tạo riêng P1" }).click();
  await expect(studio.getByTestId("script-running")).toBeHidden({ timeout: 30_000 });
  await studio.getByTestId("script-to-scenes").click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Chuyển thành cảnh" }).click();
  await expect(page.getByTestId("script-studio")).toBeHidden();
  const scenes = page.locator("#list .scene");
  await expect.poll(async () => scenes.count()).toBeGreaterThan(3);
  const total = await scenes.count();

  // Tạo prompt (mock) cho tất cả cảnh.
  await page.locator("#rewrite").waitFor();
  await page.locator("#more").click();
  await page.locator("#runMock").click();
  await expect(page.locator(".cta.run")).toBeHidden({ timeout: 60_000 });
  await expect(page.locator("#export")).toBeVisible();
  await expect.poll(async () => page.locator("#prompt").inputValue(), { timeout: 60_000 }).not.toBe("");
  await expect(page.getByTestId("flow-open")).toBeEnabled({ timeout: 60_000 });

  const flowCount = async () => {
    await page.getByTestId("flow-open").click();
    const dialog = page.getByRole("dialog", { name: "Tạo ảnh bằng Google Flow" });
    const button = dialog.getByRole("button", { name: /Tạo ảnh cho \d+ cảnh/ });
    await expect(button).toBeVisible();
    const value = Number(((await button.textContent()) ?? "").replace(/\D/g, ""));
    await dialog.getByRole("button", { name: "Đóng" }).click();
    return value;
  };
  const before = await flowCount();
  expect(before).toBeGreaterThan(0);
  expect(before).toBeLessThanOrEqual(total);

  await page.getByTestId("shots-toggle").click();
  const editor = page.getByTestId("shots-editor");
  await editor.getByLabel("Số shot mỗi cảnh").selectOption("3");
  await editor.getByRole("button", { name: /Phân cảnh \(2–4 Shots\)/ }).click();
  await expect(editor.locator(".shot-list > li")).toHaveCount(3);
  await editor.getByRole("button", { name: /Áp dụng 1 cảnh \(\+2 ảnh Flow\)/ }).click();
  await expect(editor.getByRole("group", { name: "Xác nhận phân cảnh" })).toContainText("thêm 2");
  await editor.getByRole("button", { name: "Xác nhận lưu phân cảnh" }).click();
  await expect(page.getByTestId("scene-shot-list").locator("> li")).toHaveCount(3);

  expect(await flowCount()).toBe(before + 2);
});

test("trợ lý: lệnh viết kịch bản mở xưởng với Topic điền sẵn", async ({ page }) => {
  await openStudio(page);
  await page.getByRole("button", { name: "Đóng xưởng kịch bản" }).click();
  await page.getByTestId("assistant-open").click();
  const panel = page.getByRole("dialog", { name: "Trợ lý AI" });
  await panel.getByRole("textbox", { name: "Lệnh cho trợ lý" }).fill("Viết kịch bản mới về hàng xóm khoe thuyền");
  await panel.getByRole("button", { name: "Gửi" }).click();
  await panel.getByTestId("script-card").getByRole("button", { name: /Mở và viết kịch bản/ }).click();
  const studio = page.getByTestId("script-studio");
  await expect(studio).toBeVisible();
  await expect(studio.getByLabel("Topic")).not.toHaveValue("");
});
