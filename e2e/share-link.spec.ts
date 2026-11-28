import { expect, test } from "@playwright/test";

test("thanh link chia sẻ: hiện URL, sao chép, không lộ mật khẩu", async ({ page }) => {
  await page.goto("/");
  const bar = page.getByTestId("share-bar");
  // Đường hầm tắt → không chiếm chỗ (không có thanh).
  const share = (await (await page.request.get("/api/share")).json()) as { url: string | null; status: string };
  test.skip(!share.url && share.status !== "starting", "Đường hầm chia sẻ đang tắt");
  await expect(bar).toBeVisible();
  const link = page.getByTestId("share-link");
  await expect(link).toBeVisible();
  const text = (await link.innerText()) + (await bar.innerText());
  expect(text.toLowerCase()).not.toMatch(/gsk_|aiza|cfut_|password|mật khẩu\s*=/);
  const href = await link.getAttribute("href");
  if (href) {
    expect(href).toMatch(/^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/);
    await page.getByTestId("share-copy").click();
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    expect(clip).toBe(href);
  }
});
