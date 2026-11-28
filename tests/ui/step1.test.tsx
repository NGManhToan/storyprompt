// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it } from "vitest";
import { startBackend, type Backend } from "./backend.js";
import { openSample, promptBox, sceneRows } from "./helpers.js";

let backend: Backend;
beforeEach(() => { backend = startBackend(); });
afterEach(() => backend.dispose());

it("bước 1: chủ đề, nhân vật chính, thêm/bỏ tên, cắt lại cảnh (có xác nhận khi đã có prompt), mô phỏng", async () => {
  const { user } = await openSample();
  await user.click(document.querySelector<HTMLButtonElement>('nav.steps button[data-s="1"]')!);
  const options = () => document.querySelector<HTMLButtonElement>(".opt")!;
  await user.click(options());
  fireEvent.change(screen.getByPlaceholderText("VD: gia đình, hoài niệm"), { target: { value: "hoài niệm" } });
  fireEvent.change(screen.getByPlaceholderText("VD: Lan"), { target: { value: "Mai" } });
  const settings = () => JSON.parse(localStorage.getItem("storyprompt.settings.v4") ?? "{}") as { topic?: string; protagonist?: string };
  await waitFor(() => expect(settings()).toMatchObject({ topic: "hoài niệm", protagonist: "Mai" }));

  await user.type(screen.getByLabelText("Thêm nhân vật"), "Bà Tư{Enter}");
  await user.click(await screen.findByRole("button", { name: "Bỏ Bà Tư" }));
  expect(screen.queryByRole("button", { name: "Bỏ Bà Tư" })).toBeNull();

  await user.click(screen.getByRole("button", { name: "Cố định" }));
  await waitFor(() => expect(options().textContent).toMatch(/Cố định/));
  const fixedCount = sceneRows().length;
  expect(fixedCount).toBeGreaterThan(0);

  // Chạy mô phỏng từ nút ở bước 1 rồi cắt lại: phải hỏi trước khi xoá prompt.
  if (!document.querySelector(".opt[aria-expanded=true]")) await user.click(options());
  await user.click(screen.getByRole("button", { name: "Mô phỏng" }));
  await waitFor(() => expect(screen.getByRole("button", { name: /Viết tiếp prompt|Viết prompt cho tất cả/ }).hasAttribute("disabled")).toBe(false), { timeout: 20_000 });
  if (!document.querySelector(".opt[aria-expanded=true]")) await user.click(options());
  await user.click(screen.getByRole("button", { name: "Cụm nghĩa" }));
  expect(screen.getByText("Cắt lại sẽ xoá prompt hiện có.")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Giữ" }));
  expect(screen.queryByText("Cắt lại sẽ xoá prompt hiện có.")).toBeNull();
  await user.click(screen.getByRole("button", { name: "Cụm nghĩa" }));
  await user.click(screen.getByRole("button", { name: "Cắt lại" }));
  await waitFor(() => expect(options().textContent).toMatch(/Cụm nghĩa/));
  await user.click(document.querySelector<HTMLButtonElement>('nav.steps button[data-s="2"]')!);
  expect(promptBox()?.value ?? "").toBe("");
  expect(backend.external).toEqual([]);
});
