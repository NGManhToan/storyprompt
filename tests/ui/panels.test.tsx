// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { startBackend, type Backend } from "./backend.js";
import { clip, menuItem, openJob, openMenu, openSample, promptBox, runMock, sceneRows } from "./helpers.js";

let backend: Backend;
beforeEach(() => {
  backend = startBackend();
});
afterEach(() => backend.dispose());

describe("Tạo ảnh Flow (giả lập) và bước 3", () => {
  it("một chạm tạo ảnh → tiến độ → lưới bước 3 dùng ảnh Flow thật, tải từng ảnh, zip, tạo lại, ảnh lớn ở bước 2", async () => {
    const { user } = await openSample();
    await runMock(user);
    await user.click(screen.getByTestId("flow-open"));
    // Prompt mô phỏng phải được đánh dấu rõ: ghi chú ở bước 2 và cảnh báo trong bảng Flow.
    expect(screen.getByTestId("mock-note").textContent).toContain("mô phỏng");
    expect(screen.getByTestId("mock-badge").textContent).toContain("MÔ PHỎNG");
    expect(screen.getByTestId("all-prompts").textContent).toContain("20 cảnh là câu mô phỏng");
    expect(screen.getByTestId("all-prompts-go").textContent).toContain("Tạo tất cả prompt (20 cảnh)");
    const panel = screen.getByRole("dialog", { name: "Tạo ảnh bằng Google Flow" });
    expect(within(panel).getByTestId("flow-mock-warning").textContent).toContain("20 cảnh đang là prompt");
    await user.click(await within(panel).findByRole("button", { name: /Tạo ảnh cho 20 cảnh/ }));
    await waitFor(() => expect(within(panel).getByTestId("flow-progress").textContent).toMatch(/20\/20 cảnh có ảnh/), { timeout: 15_000 });
    expect(backend.flowDriver.calls).toHaveLength(20);
    expect(backend.flowDriver.calls[0].prompt).toContain("@Lan");
    expect(within(panel).getByRole("link", { name: /Tải tất cả \(zip\)/ }).getAttribute("href")).toMatch(/\/api\/flow\/jobs\/.+\/zip$/);
    await user.click(within(panel).getByRole("button", { name: "Đóng" }));

    await user.click(screen.getByRole("button", { name: /3\s*Tạo ảnh/ }));
    await waitFor(() => expect(document.querySelectorAll('.tile .tw img[src*="/api/flow/img/"]').length).toBe(20));
    expect(screen.getAllByTestId("tile-flow")[0].textContent).toContain("Ảnh Flow");
    expect(screen.getAllByTestId("tile-mock")).toHaveLength(20);
    expect(screen.getByTestId("g3-zip").getAttribute("href")).toMatch(/zip$/);
    const download = document.querySelector<HTMLAnchorElement>('.tacts a[href*="download=1"]')!;
    const res = await fetch(download.getAttribute("href")!);
    expect(res.headers.get("content-type")).toMatch(/image\/png/);
    // Tải về đặt tên theo số cảnh: cảnh 1 → 1.png.
    expect(download.getAttribute("download")).toBe("1.png");
    expect(res.headers.get("content-disposition")).toContain('filename="1.png"');
    expect(screen.getByText(/20\/20 prompt · 20 ảnh/)).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Mở cảnh 002" }));
    expect(document.querySelector<HTMLImageElement>(".hero img.cur")?.getAttribute("src")).toMatch(/\/api\/flow\/img\//);
    const strip = screen.getByTestId("flow-strip");
    // Dải dưới gọn một hàng: không còn ảnh nhỏ (ảnh đã ở ảnh lớn), nút tải đặt tên 2.png.
    expect(strip.querySelector("img")).toBeNull();
    expect(within(strip).getByRole("link", { name: "Tải 2.png" }).getAttribute("download")).toBe("2.png");
    await user.click(within(strip).getByRole("button", { name: /Tạo lại/ }));
    await waitFor(() => expect(backend.flowDriver.calls.length).toBe(21), { timeout: 10_000 });
    // Ảnh Flow không xoá được từ ảnh lớn: báo cách tạo lại.
    await user.click(screen.getByTitle("Tuỳ chọn ảnh"));
    await user.click(screen.getByRole("menuitem", { name: "Xóa ảnh này" }));
    expect(document.querySelector("#toast")?.textContent).toContain("Ảnh Flow nằm trong job Flow");
    expect(backend.external).toEqual([]);
  });
});

describe("Trợ lý AI (model giả)", () => {
  it("sửa hàng loạt có diff + xác nhận ghi đè; rà lỗi miễn phí; chạy hết tạo job ảnh; lệnh viết kịch bản mở xưởng", async () => {
    const { user } = await openJob();
    await user.click(screen.getByTestId("assistant-open"));
    const panel = screen.getByRole("dialog", { name: "Trợ lý AI" });
    const ask = async (text: string) => {
      fireEvent.change(within(panel).getByRole("textbox", { name: "Lệnh cho trợ lý" }), { target: { value: text } });
      await user.click(within(panel).getByRole("button", { name: "Gửi" }));
    };

    await ask("Cảnh 2 đến 4 cho góc rộng");
    const card = await within(panel).findByTestId("edit-card", {}, { timeout: 10_000 });
    expect(card.querySelectorAll(".edit-row")).toHaveLength(3);
    expect(card.querySelector("ins")).toBeTruthy();
    await user.click(within(card).getByRole("button", { name: /Áp dụng 3 cảnh/ }));
    await user.click(within(card).getByRole("button", { name: "Xác nhận ghi đè" }));
    await waitFor(() => expect(card.textContent).toContain("Đã áp dụng 3 cảnh."));

    await user.click(within(panel).getByRole("button", { name: /Rà lỗi \(miễn phí\)/ }));
    await waitFor(() => expect(within(panel).getAllByTestId("qa-card")[0].textContent).toContain("Rà lỗi: 6 cảnh"));

    await ask("Tạo ảnh từ đầu đến cuối với Derek");
    const run = await within(panel).findByTestId("run-card", {}, { timeout: 10_000 });
    expect(run.textContent).toContain("6 cảnh → 6 ảnh Flow");
    await user.click(within(run).getByRole("button", { name: /Xác nhận: tạo 6 ảnh/ }));
    await waitFor(() => expect(run.querySelector(".card-note.done")).toBeTruthy(), { timeout: 15_000 });

    await ask("Làm lại ảnh cảnh 3 rộng hơn");
    const redo = await within(panel).findByTestId("redo-card", {}, { timeout: 10_000 });
    expect(redo.textContent).toContain("Tốn 1 lượt ảnh Flow");
    await user.click(within(redo).getByRole("button", { name: /Xác nhận: làm lại ảnh/ }));
    await waitFor(() => expect(within(redo).getByRole("img", { name: /Ảnh mới cảnh 0*3/ })).toBeTruthy(), { timeout: 15_000 });

    await ask("Viết kịch bản mới về hàng xóm khoe thuyền");
    const script = await within(panel).findByTestId("script-card", {}, { timeout: 10_000 });
    await user.click(within(script).getByRole("button", { name: /Mở và viết kịch bản/ }));
    const studio = await screen.findByTestId("script-studio");
    expect((within(studio).getByLabelText("Topic") as HTMLInputElement).value).not.toBe("");
    expect(backend.external).toEqual([]);
  });
});

describe("Xưởng Kịch bản (Gemini giả)", () => {
  it("mẫu → 1-Click 2 phần (stream) → phát âm → tìm & thay + hoàn tác → xuất → chuyển thành cảnh", async () => {
    const { user } = await openSample();
    await openMenu(user);
    await user.click(screen.getByTestId("script-open"));
    const studio = screen.getByTestId("script-studio");
    await user.click(within(studio).getAllByRole("button", { name: /Thanksgiving Dinner/ })[0]);
    expect((within(studio).getByLabelText("Topic") as HTMLInputElement).value).not.toBe("");
    await user.click(within(studio).getByTestId("script-oneclick"));
    await waitFor(() => expect(within(studio).queryByTestId("script-stats")?.textContent ?? within(studio).queryByRole("alert")?.textContent ?? "").toContain("Phần 2"), { timeout: 15_000 });
    const text = () => (within(studio).getByLabelText("Nội dung kịch bản") as HTMLTextAreaElement).value;
    expect(within(studio).getByTestId("script-stats").textContent).toContain("Phần 2");
    expect(text()).toContain("movement four");

    expect(within(studio).getByTestId("script-phonetics").textContent).toContain("SUV");
    await user.click(within(studio).getByTestId("script-phonetics-fix"));
    expect(text()).not.toMatch(/\bSUV\b/);

    fireEvent.change(within(studio).getByLabelText("Tìm", { exact: true } as never), { target: { value: "banking app" } });
    fireEvent.change(within(studio).getByLabelText("Thay bằng"), { target: { value: "phone app" } });
    await user.click(within(studio).getByRole("button", { name: "Thay tất cả" }));
    expect(text()).toContain("phone app");
    expect(text()).toContain("[delay=0.8s]");
    await user.click(within(studio).getByTestId("script-undo"));
    expect(text()).toContain("banking app");

    await user.click(within(studio).getByRole("button", { name: ".txt sạch" }));
    expect(within(studio).getByTestId("script-tts-reason").textContent).toContain("mock");

    await user.click(within(studio).getByTestId("script-to-scenes"));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Chuyển thành cảnh" }));
    await waitFor(() => expect(screen.queryByTestId("script-studio")).toBeNull());
    await waitFor(() => expect(sceneRows().length).toBeGreaterThan(3));
  });

  it("quy tắc lưu ở server, cài đặt prompt lưu/khôi phục", async () => {
    const { user } = await openSample();
    await openMenu(user);
    await user.click(screen.getByTestId("script-open"));
    const studio = screen.getByTestId("script-studio");
    const rules = await within(studio).findByTestId("script-rules");
    await waitFor(() => expect(rules.querySelectorAll("li")).toHaveLength(15));
    await user.click(within(studio).getByLabelText("Xoá quy tắc SUV"));
    await waitFor(() => expect(rules.querySelectorAll("li")).toHaveLength(14));
    const saved = (await (await fetch("/api/script/rules")).json()) as { rules: unknown[] };
    expect(saved.rules).toHaveLength(14);

    await user.click(within(studio).getByTestId("script-settings-open"));
    const settings = within(studio).getByTestId("script-settings");
    fireEvent.change(within(settings).getByLabelText("systemInstruction"), { target: { value: "Custom system for test." } });
    await user.click(within(settings).getByRole("button", { name: "Lưu prompt" }));
    await waitFor(() => expect(settings.textContent).toContain("Đã chỉnh sửa"));
    await user.click(within(settings).getByRole("button", { name: "Khôi phục mặc định" }));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Khôi phục" }));
    await waitFor(() => expect(settings.textContent).toContain("Đang dùng mặc định"));
    await user.click(screen.getByRole("button", { name: "Đóng xưởng kịch bản" }));
    expect(screen.queryByTestId("script-studio")).toBeNull();
  });
});

describe("Phân cảnh 2–4 shot", () => {
  it("chia 3 shot (xác nhận) → danh sách shot; Flow đếm thêm 2 ảnh; bỏ phân cảnh", async () => {
    const { user } = await openSample();
    await runMock(user);
    const flowCount = async () => {
      await user.click(screen.getByTestId("flow-open"));
      const panel = screen.getByRole("dialog", { name: "Tạo ảnh bằng Google Flow" });
      const button = await within(panel).findByRole("button", { name: /Tạo ảnh cho \d+ cảnh/ });
      const value = Number((button.textContent ?? "").replace(/\D/g, ""));
      await user.click(within(panel).getByRole("button", { name: "Đóng" }));
      return value;
    };
    const before = await flowCount();
    await user.click(screen.getByTestId("shots-toggle"));
    const editor = screen.getByTestId("shots-editor");
    fireEvent.change(within(editor).getByLabelText("Số shot mỗi cảnh"), { target: { value: "3" } });
    await user.click(within(editor).getByRole("button", { name: /Phân cảnh \(2–4 Shots\)/ }));
    await waitFor(() => expect(editor.querySelectorAll(".shot-list > li")).toHaveLength(3), { timeout: 10_000 });
    await user.click(within(editor).getByRole("button", { name: /Áp dụng 1 cảnh \(\+2 ảnh Flow\)/ }));
    await user.click(within(editor).getByRole("button", { name: "Xác nhận lưu phân cảnh" }));
    await waitFor(() => expect(screen.getByTestId("scene-shot-list").querySelectorAll(":scope > li")).toHaveLength(3));
    expect(await flowCount()).toBe(before + 2);
    await user.click(screen.getByRole("button", { name: "Bỏ phân cảnh" }));
    const confirm = document.querySelector(".card-actions.confirm")!;
    await user.click(within(confirm as HTMLElement).getByRole("button", { name: "Bỏ phân cảnh" }));
    await waitFor(() => expect(screen.queryByTestId("scene-shot-list")).toBeNull());
    expect(promptBox()?.value).not.toBe("");
  });
});

describe("Cài đặt, lịch sử, báo cáo, ⌘K, link chia sẻ, giao diện", () => {
  it("khóa API: thêm, che, kiểm tra, trùng, Cloudflare cần Account ID, tắt, xoá", async () => {
    backend.override((_request, url) => (url.pathname === "/api/health" ? Response.json({ ok: true, gemini: true, groq: false, cloudflare: false, hints: { gemini: "…9z9z" } }) : undefined));
    const tested: unknown[] = [];
    backend.override(async (request, url) => {
      if (url.pathname !== "/api/test-key") return undefined;
      tested.push(await request.json());
      return Response.json({ ok: true, status: 200, message: "Key dùng được.", models: 7 });
    });
    const { user } = await openSample();
    await menuItem(user, "Cài đặt");
    const keys = document.querySelector<HTMLElement>(".keys")!;
    const server = await screen.findByTestId("key-server-gemini");
    expect(server.textContent).toContain("Từ server (.env)");
    await user.click(within(server).getByRole("button", { name: "Kiểm tra" }));
    await waitFor(() => expect(server.textContent).toContain("Key dùng được"));

    const group = (name: string) => [...keys.querySelectorAll<HTMLElement>(".key-group")].find((el) => el.textContent?.includes(name))!;
    await user.click(within(group("Groq")).getByRole("button", { name: /Thêm key mới/ }));
    fireEvent.change(keys.querySelector(".key-form input[placeholder^='vd.']")!, { target: { value: "Groq phụ" } });
    fireEvent.change(keys.querySelector(".key-form input[type=password]")!, { target: { value: "gsk_abcdefghijklmnopqrstuvwxyz1234" } });
    await user.click(screen.getByRole("button", { name: "Lưu key" }));
    const row = () => [...keys.querySelectorAll<HTMLElement>(".key-row")].find((el) => el.textContent?.includes("gsk_…1234"));
    await waitFor(() => expect(row()).toBeTruthy());
    expect(keys.textContent).not.toContain("abcdefghijklmnopqrstuvwxyz");

    await user.click(within(group("Groq")).getByRole("button", { name: /Thêm key mới/ }));
    fireEvent.change(keys.querySelector(".key-form input[type=password]")!, { target: { value: "gsk_abcdefghijklmnopqrstuvwxyz1234" } });
    await user.click(screen.getByRole("button", { name: "Lưu key" }));
    expect(screen.getByRole("alert").textContent).toContain("đã có");
    await user.click(screen.getByRole("button", { name: "Huỷ" }));

    await user.click(within(group("Cloudflare")).getByRole("button", { name: /Thêm key mới/ }));
    fireEvent.change(keys.querySelector(".key-form input[type=password]")!, { target: { value: "cfut_abcdefghijklmnopqrstuvwxyz" } });
    await user.click(screen.getByRole("button", { name: "Lưu key" }));
    expect(screen.getByRole("alert").textContent).toContain("32 ký tự");
    const account = [...keys.querySelectorAll(".key-form label")].find((el) => el.textContent?.includes("Account ID"))!.querySelector("input")!;
    fireEvent.change(account, { target: { value: "0123456789abcdef0123456789abcdef" } });
    await user.click(screen.getByRole("button", { name: "Lưu key" }));
    await waitFor(() => expect(keys.textContent).toContain("cfut…wxyz"));

    await user.click(within(row()!).getByRole("button", { name: "Kiểm tra" }));
    await waitFor(() => expect(row()!.textContent).toContain("Key dùng được"));
    expect(tested.at(-1)).toMatchObject({ provider: "groq" });
    await user.click(within(row()!).getAllByRole("checkbox")[0]);
    expect((within(row()!).getAllByRole("checkbox")[0] as HTMLInputElement).checked).toBe(false);
    await user.click(within(row()!).getByRole("button", { name: /Xoá/ }));
    expect(row()).toBeUndefined();
    await user.click(screen.getByRole("button", { name: "Đóng" }));
  });

  it("lịch sử chạy: liệt kê, mở lại, xoá; báo cáo; ⌘K; giao diện sáng; link chia sẻ sao chép", async () => {
    backend.share = { url: "https://demo-link.trycloudflare.com", status: "on" };
    const { user, id } = await openJob("lich-su.srt");
    await waitFor(() => expect(screen.getByTestId("share-link").getAttribute("href")).toBe("https://demo-link.trycloudflare.com"));
    await user.click(screen.getByTestId("share-copy"));
    await waitFor(async () => expect(await clip()).toBe("https://demo-link.trycloudflare.com"));

    await menuItem(user, "Lịch sử chạy");
    const history = screen.getByRole("dialog", { name: "Lịch sử chạy" });
    const jobRow = within(history).getByTestId("job-row");
    expect(jobRow.textContent).toContain("lich-su.srt");
    expect(within(jobRow).getByRole("link", { name: /Flow/ }).getAttribute("href")).toBe(`/api/jobs/${id}/export?kind=flowsheet`);
    await user.click(within(jobRow).getByRole("button", { name: "Mở" }));
    await menuItem(user, "Lịch sử chạy");
    await user.click(within(screen.getByTestId("job-row")).getByRole("button", { name: "Xoá" }));
    await waitFor(() => expect(screen.queryByTestId("job-row")).toBeNull());
    await user.click(screen.getByRole("button", { name: "Đóng ×" }));

    await menuItem(user, "Báo cáo");
    expect(document.querySelector(".report")?.textContent).toMatch(/cảnh/);
    await user.click(screen.getByRole("button", { name: "Đóng ×" }));

    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const search = screen.getByLabelText("Tìm lệnh hoặc cảnh") as HTMLInputElement;
    await user.type(search, "Cảnh 004");
    await user.keyboard("{Enter}");
    await waitFor(() => expect(document.querySelector("#title")?.textContent).toContain("#004"));

    await menuItem(user, "Đổi giao diện sáng/tối");
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(localStorage.getItem("storyprompt.theme.v2")).toBe("light");
  });
});
