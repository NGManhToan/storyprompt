// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it } from "vitest";
import { startBackend, type Backend } from "./backend.js";
import { openMenu, openSample } from "./helpers.js";

let backend: Backend;
beforeEach(() => { backend = startBackend({ allowMock: false }); });
afterEach(() => backend.dispose());

it("app thật: không có Mô phỏng; bước 2 có nút lớn Tạo tất cả prompt gửi job Gemini lên server", async () => {
  const { user } = await openSample();
  // Không có lối vào Mô phỏng ở menu Thêm, bước 1 và ⌘K.
  await openMenu(user);
  expect(screen.queryByRole("menuitem", { name: /Mô phỏng/ })).toBeNull();
  await user.keyboard("{Escape}");
  await user.click(document.querySelector<HTMLButtonElement>('nav.steps button[data-s="1"]')!);
  expect(screen.queryByRole("button", { name: "Mô phỏng" })).toBeNull();
  expect(document.querySelector('nav.steps button[data-s="1"]')?.textContent).toContain("Kịch bản gốc");
  expect(screen.getByTestId("script-open").textContent).toContain("Viết kịch bản AI");

  await user.click(document.querySelector<HTMLButtonElement>('nav.steps button[data-s="2"]')!);
  const bar = screen.getByTestId("all-prompts");
  expect(bar.textContent).toContain("Prompt: 0/20 cảnh");
  await user.click(within(bar).getByTestId("all-prompts-go"));
  // Server test không có khóa → báo lỗi rõ ràng, không lặng lẽ dùng câu mẫu.
  await waitFor(() => expect(backend.calls.some((call) => call.method === "POST" && call.path === "/api/jobs")).toBe(true));
  await waitFor(() => expect(document.body.textContent).toMatch(/Chưa có khóa nào dùng được/));
  expect(document.querySelectorAll('[data-testid="mock-note"]').length).toBe(0);
  expect(backend.external).toEqual([]);
});
