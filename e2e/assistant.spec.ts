import { expect, test } from "@playwright/test";

// Chạy với server STORYPROMPT_ASSISTANT_MOCK=1 + STORYPROMPT_FLOW_MOCK=1 (không gọi Gemini/Flow thật).
const srt = Array.from({ length: 6 }, (_, i) => {
  const t = (n: number) => `00:00:${String(n).padStart(2, "0")},000`;
  return `${i + 1}\n${t(i * 8)} --> ${t(i * 8 + 8)}\nDerek đặt chén số ${i + 1} xuống bàn gỗ.\n`;
}).join("\n");

test.beforeEach(async ({ request }) => {
  const status = await request.get("/api/assistant/status");
  test.skip(!status.ok() || !((await status.json()) as { mock: boolean }).mock, "Cần server chạy với STORYPROMPT_ASSISTANT_MOCK=1");
});

async function openProject(page: import("@playwright/test").Page, request: import("@playwright/test").APIRequestContext) {
  const res = await request.post("/api/jobs", { data: { fileName: "asst.srt", text: srt, mode: "mock", settings: { batchSize: 6, concurrency: 1 } } });
  expect(res.status()).toBe(202);
  const id = ((await res.json()) as { id: string }).id;
  await expect.poll(async () => ((await (await request.get(`/api/jobs/${id}`)).json()) as { summary: { status: string } }).summary.status, { timeout: 20_000 }).toBe("done");
  await page.addInitScript((jobId) => localStorage.setItem("storyprompt.job.v1", jobId), id);
  await page.goto("/");
  await expect(page.locator("#list .scene")).toHaveCount(6);
  await page.getByTestId("assistant-open").click();
  const panel = page.getByRole("dialog", { name: "Trợ lý AI" });
  await expect(panel).toBeVisible();
  return { panel, id };
}

async function ask(panel: import("@playwright/test").Locator, text: string) {
  await panel.getByRole("textbox", { name: "Lệnh cho trợ lý" }).fill(text);
  await panel.getByRole("button", { name: "Gửi" }).click();
}

test("trợ lý: sửa hàng loạt có diff, cần xác nhận lần 2 mới ghi đè", async ({ page, request }) => {
  const { panel, id } = await openProject(page, request);
  await ask(panel, "Cảnh 2 đến 4 cho góc rộng");
  const card = panel.getByTestId("edit-card").last();
  await expect(card).toBeVisible();
  await expect(card.locator(".edit-row")).toHaveCount(3);
  await expect(card.locator("ins").first()).toBeVisible();
  const added = ((await card.locator(".edit-row").nth(1).locator("ins").first().textContent()) ?? "").trim();
  expect(added.length).toBeGreaterThan(0);
  await card.getByRole("button", { name: /Áp dụng 3 cảnh/ }).click();
  await expect(card.getByRole("group", { name: "Xác nhận ghi đè" })).toBeVisible();
  await card.getByRole("button", { name: "Xác nhận ghi đè" }).click();
  await expect(card.getByText("Đã áp dụng 3 cảnh.")).toBeVisible();
  await panel.getByRole("button", { name: "Đóng" }).click();
  await page.locator("#list .scene").nth(2).click();
  await expect(page.locator("body")).toContainText(added);
  await request.delete(`/api/jobs/${id}`);
});

test("trợ lý: rà lỗi miễn phí và qua AI", async ({ page, request }) => {
  const { panel, id } = await openProject(page, request);
  await panel.getByRole("button", { name: /Rà lỗi \(miễn phí\)/ }).click();
  await expect(panel.getByTestId("qa-card").first()).toContainText("Rà lỗi: 6 cảnh");
  await ask(panel, "Kiểm tra lỗi giúp mình");
  await expect(panel.getByTestId("qa-card")).toHaveCount(2);
  await request.delete(`/api/jobs/${id}`);
});

test("trợ lý: chạy hết cần xác nhận, tạo job ảnh Flow giả; làm lại ảnh tạo job 1 cảnh", async ({ page, request }) => {
  const { panel, id } = await openProject(page, request);
  await ask(panel, "Tạo ảnh từ đầu đến cuối với Derek");
  const run = panel.getByTestId("run-card");
  await expect(run).toContainText("6 cảnh → 6 ảnh Flow");
  await run.getByRole("button", { name: /Xác nhận: tạo 6 ảnh/ }).click();
  await expect(run.locator(".card-note.done")).toBeVisible({ timeout: 30_000 });

  await ask(panel, "Làm lại ảnh cảnh 3 rộng hơn");
  const redo = panel.getByTestId("redo-card");
  await expect(redo).toBeVisible();
  await expect(redo).toContainText("Tốn 1 lượt ảnh Flow");
  await redo.getByRole("button", { name: /Xác nhận: làm lại ảnh/ }).click();
  await expect(redo.getByRole("img", { name: /Ảnh mới cảnh 0*3/ })).toBeVisible({ timeout: 30_000 });
  await request.delete(`/api/jobs/${id}`);
});
