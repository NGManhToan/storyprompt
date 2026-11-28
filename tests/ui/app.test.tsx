// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { App } from "../../src/ui/App.js";
import { startBackend, type Backend } from "./backend.js";

let backend: Backend;
beforeEach(() => {
  backend = startBackend();
});
afterEach(() => backend.dispose());

const clip = () => navigator.clipboard.readText();
const sceneRows = () => [...document.querySelectorAll<HTMLButtonElement>("#list .scene")];
const prompt = () => document.querySelector<HTMLTextAreaElement>("#prompt");

async function openSample() {
  const user = userEvent.setup();
  const view = render(<App />);
  await user.click(await screen.findByRole("button", { name: /Thử với file mẫu/ }));
  await waitFor(() => expect(sceneRows().length).toBe(20), { timeout: 10_000 });
  return { user, view };
}

async function openMenu(user: ReturnType<typeof userEvent.setup>) {
  await user.click(document.querySelector<HTMLButtonElement>("#more")!);
}

async function promptAction(user: ReturnType<typeof userEvent.setup>, id: string) {
  await user.click(screen.getByRole("button", { name: "Thêm thao tác" }));
  const item = document.querySelector<HTMLButtonElement>(`#${id}`);
  if (!item) throw new Error(`không thấy #${id}`);
  await user.click(item);
}

async function runMock(user: ReturnType<typeof userEvent.setup>) {
  await openMenu(user);
  await user.click(await screen.findByRole("menuitem", { name: /^Mô phỏng/ }));
  await waitFor(() => expect(document.querySelector(".cta.run")).toBeNull(), { timeout: 20_000 });
  await waitFor(() => expect(prompt()?.value ?? "").not.toBe(""), { timeout: 20_000 });
}

describe("App R2: 3 bước", () => {
  it("mở file mẫu → danh sách 20 cảnh, lọc, chuyển cảnh, đổi bước", async () => {
    const { user } = await openSample();
    expect(screen.getByTestId("project-switcher").textContent).toContain("nha-ben-song-20");
    // Bộ lọc: chưa chạy nên "Xong" rỗng.
    await user.click(screen.getByRole("button", { name: /^Xong/ }));
    expect(sceneRows()).toHaveLength(0);
    expect(screen.getByText("Không có cảnh phù hợp.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /^Tất cả/ }));
    expect(sceneRows()).toHaveLength(20);

    await user.click(sceneRows()[2]);
    expect(document.querySelector("#title")?.textContent).toContain("#003");
    await user.click(document.querySelector<HTMLButtonElement>("#next")!);
    expect(document.querySelector("#title")?.textContent).toContain("#004");
    await user.click(document.querySelector<HTMLButtonElement>("#prev")!);
    expect(document.querySelector("#title")?.textContent).toContain("#003");

    await user.click(screen.getByRole("button", { name: /1\s*Kịch bản/ }));
    expect(screen.getByLabelText("Tóm tắt câu chuyện")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /3\s*Tạo ảnh/ }));
    expect(document.querySelectorAll(".tile")).toHaveLength(20);
    expect(localStorage.getItem("storyprompt.step.v1")).toBe("3");
    // Bấm một ô → về bước 2, đúng cảnh.
    await user.click(screen.getByRole("button", { name: "Mở cảnh 005" }));
    expect(document.querySelector("#title")?.textContent).toContain("#005");
    expect(backend.external).toEqual([]);
  });

  it("mô phỏng viết prompt (job nền giả), xuất, sao chép prompt kèm @tên, tự lưu khi sửa", async () => {
    const { user } = await openSample();
    await runMock(user);
    await waitFor(() => expect(screen.getByRole("button", { name: /^Xong/ }).textContent).toContain("20"));
    expect(screen.getByTestId("flow-open")).not.toHaveProperty("disabled", true);

    // Sao chép prompt: có khối phong cách mặc định "2D phẳng".
    await promptAction(user, "copy");
    await waitFor(async () => expect(await clip()).toContain(prompt()!.value.slice(0, 20)));
    expect((await clip()).length).toBeGreaterThan(prompt()!.value.length);

    // Xuất: sao chép tất cả + tải file.
    await user.click(document.querySelector<HTMLButtonElement>("#export")!);
    await user.click(screen.getByRole("menuitem", { name: "Sao chép tất cả" }));
    await waitFor(async () => expect((await clip()).split("\n").length).toBeGreaterThan(10));
    for (const name of ["Flow (kèm ảnh tham chiếu)", "Gói Flow (.json)", "TXT đánh số", "JSON đầy đủ", "CSV"]) {
      await user.click(document.querySelector<HTMLButtonElement>("#export")!);
      await user.click(screen.getByRole("menuitem", { name }));
    }

    // Sửa prompt → "Chưa lưu" → tự lưu.
    fireEvent.change(prompt()!, { target: { value: "A wide shot of a quiet river dock at dawn, mist over water." } });
    await waitFor(() => expect(document.querySelector(".saved")?.textContent).toMatch(/Đã lưu/), { timeout: 5_000 });
    // Người dùng tự sửa → không còn là prompt mô phỏng.
    expect(screen.queryByTestId("mock-note")).toBeNull();

    // Đổi phong cách → footer lưu trong cài đặt.
    fireEvent.change(document.querySelector<HTMLSelectElement>("#style")!, { target: { value: "webtoon" } });
    await waitFor(() => expect(localStorage.getItem("storyprompt.settings.v4") ?? "").toContain("webtoon"));

    // Xoá prompt cần xác nhận.
    await promptAction(user, "clear");
    const confirm = screen.getByRole("alertdialog", { name: "Xác nhận xóa nội dung" });
    await user.click(within(confirm).getByRole("button", { name: "Giữ lại" }));
    expect(prompt()!.value).not.toBe("");
    await promptAction(user, "clear");
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Xóa" }));
    expect(prompt()!.value).toBe("");
  });

  it("lời thoại AI: dịch (xem trước → áp dụng), viết lại (huỷ), lỗi server hiện trong khung", async () => {
    const { user } = await openSample();
    await user.click(screen.getByRole("button", { name: /2\s*Lời thoại/ }));
    const dlg = () => document.querySelector(".dlg")!;

    await user.click(screen.getByRole("button", { name: "Công cụ lời thoại" }));
    await user.click(screen.getByRole("menuitem", { name: "Dịch sang tiếng Anh" }));
    const preview = await screen.findByTestId("dialogue-ai");
    await waitFor(() => expect(preview.textContent).toContain("[EN]"));
    await user.click(within(preview).getByRole("button", { name: "Áp dụng" }));
    expect(screen.queryByTestId("dialogue-ai")).toBeNull();
    expect(dlg().textContent).toContain("[EN]");
    const sent = backend.calls.find((call) => call.path === "/api/script/dialogue");
    expect(JSON.parse(sent!.body!)).toMatchObject({ action: "translate" });

    await user.click(screen.getByRole("button", { name: "Công cụ lời thoại" }));
    await user.click(screen.getByRole("menuitem", { name: "Viết lại tự nhiên hơn" }));
    await waitFor(() => expect(screen.getByTestId("dialogue-ai").textContent).toContain("(tự nhiên hơn)"));
    await user.click(within(screen.getByTestId("dialogue-ai")).getByRole("button", { name: "Huỷ" }));
    expect(dlg().textContent).not.toContain("(tự nhiên hơn)");

    backend.override((_request, url) => (url.pathname === "/api/script/dialogue" ? Response.json({ error: "Gemini quá tải" }, { status: 502 }) : undefined));
    await user.click(screen.getByRole("button", { name: "Công cụ lời thoại" }));
    await user.click(screen.getByRole("menuitem", { name: "Viết lại tự nhiên hơn" }));
    await waitFor(() => expect(screen.getByTestId("dialogue-ai").textContent).toContain("Gemini quá tải"));
    expect(within(screen.getByTestId("dialogue-ai")).queryByRole("button", { name: "Áp dụng" })).toBeNull();
  });
});
