import { expect, test } from "@playwright/test";

test("thanh link chia sẻ: hiện URL, sao chép, không lộ mật khẩu", async ({ page }) => {
  await page.goto("/");
  const bar = page.getByTestId("share-bar");
  await expect(bar).toBeVisible();
  const link = page.getByTestId("share-link");
  await expect(link).toBeVisible();
  const text = (await link.innerText()) + (await bar.innerText());
  expect(text.toLowerCase()).not.toMatch(/gsk_|aiza|cfut_|password|mật khẩu\s*=/);
  const href = await link.getAttribute("href");
  if (href) {
    expect(href).toMatch(/^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/);
    await page.getByTestId("share-copy").click();
    await expect(page.getByTestId("share-copy")).toContainText(/Đã chép|Sao chép/);
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    expect(clip).toBe(href);
  }
});
