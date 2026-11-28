// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { startBackend, type Backend } from "./backend.js";
import { openSample, promptBox, runMock, sceneRows } from "./helpers.js";

let backend: Backend;
beforeEach(() => {
  backend = startBackend();
});
afterEach(() => backend.dispose());

const switcher = () => screen.getByTestId("project-switcher");
const projectMenu = () => screen.getByRole("menu", { name: "Dự án" });

describe("Nhiều dự án", () => {
  it("nhập SRT tự tạo dự án; tạo dự án thứ hai trống; chuyển qua lại không mất cảnh; đổi tên, nhân bản, xoá", async () => {
    const { user } = await openSample();
    await waitFor(() => expect(backend.projects.list()).toHaveLength(1));
    const first = backend.projects.list()[0];
    expect(first).toMatchObject({ name: "nha-ben-song-20", fileName: "nha-ben-song-20.srt", hasSource: true });
    await waitFor(() => expect(switcher().textContent).toContain("nha-ben-song-20"));

    // Dự án thứ hai: trống, hiện ô nhập file.
    await user.click(switcher());
    await user.click(within(projectMenu()).getByTestId("project-new"));
    await user.type(within(projectMenu()).getByLabelText("Tên dự án mới"), "Tập 2{Enter}");
    await waitFor(() => expect(switcher().textContent).toContain("Tập 2"));
    await waitFor(() => expect(sceneRows()).toHaveLength(0));
    // Dự án trống: đúng 2 lựa chọn, không còn "Thử với file mẫu" hay link "Chưa có SRT".
    const zone = screen.getByTestId("dropzone");
    expect(within(zone).getAllByRole("button").map((item) => item.querySelector("b")?.textContent)).toEqual(["Nhập file SRT", "Viết kịch bản"]);
    expect(screen.queryByText(/Thử với file mẫu|Chưa có SRT/)).toBeNull();
    expect(backend.projects.list().map((item) => item.name)).toContain("Tập 2");

    // Quay lại dự án 1: cảnh nạp lại từ SRT lưu ở server.
    await user.click(switcher());
    await user.click(within(projectMenu()).getByRole("menuitem", { name: /nha-ben-song-20/ }));
    await waitFor(() => expect(sceneRows()).toHaveLength(20), { timeout: 10_000 });
    expect(switcher().textContent).toContain("nha-ben-song-20");

    // Đổi tên.
    await user.click(switcher());
    await user.click(within(projectMenu()).getByRole("menuitem", { name: "Đổi tên dự án" }));
    const input = within(projectMenu()).getByLabelText("Tên dự án");
    await user.clear(input);
    await user.type(input, "Bến sông{Enter}");
    await waitFor(() => expect(switcher().textContent).toContain("Bến sông"));

    // Nhân bản → 3 dự án.
    await user.click(switcher());
    await user.click(within(projectMenu()).getByRole("menuitem", { name: "Nhân bản dự án" }));
    await waitFor(() => expect(backend.projects.list()).toHaveLength(3));
    expect(backend.projects.list().some((item) => item.name === "Bến sông (bản sao)")).toBe(true);

    // Xoá dự án đang mở (cần xác nhận) → trống.
    await user.click(switcher());
    await user.click(within(projectMenu()).getByRole("menuitem", { name: "Xoá dự án" }));
    await user.click(within(projectMenu()).getByRole("button", { name: "Xoá" }));
    await waitFor(() => expect(backend.projects.list()).toHaveLength(2));
    await waitFor(() => expect(sceneRows()).toHaveLength(0));
  });
});

describe("Nhân vật của dự án", () => {
  it("thêm nhân vật có ghi chú, cảnh báo thiếu ảnh tham chiếu, tải ảnh, đổi tên đổi luôn @tag trong prompt, xoá", async () => {
    const { user } = await openSample();
    await runMock(user);
    await waitFor(() => expect(backend.projects.list()).toHaveLength(1));
    await user.click(screen.getByTestId("characters-open"));
    const panel = screen.getByTestId("characters-panel");
    const before = within(panel).getAllByTestId("character-row").length;

    await user.type(within(panel).getByLabelText("Tên nhân vật mới"), "@Mia");
    await user.type(within(panel).getByLabelText("Vai trò nhân vật mới"), "em gái");
    await user.click(within(panel).getByRole("button", { name: /Thêm/ }));
    await waitFor(() => expect(within(panel).getAllByTestId("character-row")).toHaveLength(before + 1));
    expect(within(panel).getByLabelText("Tên nhân vật Mia")).toBeTruthy();
    expect(screen.getByTestId("characters-open").textContent).toContain(String(before + 1));
    // Chưa có ảnh: cảnh báo.
    const miaRow = () => within(panel).getByLabelText("Tên nhân vật Mia").closest("li")!;
    expect(within(miaRow()).getByTestId("character-noref").textContent).toContain("Chưa có ảnh tham chiếu");
    await waitFor(() => expect(backend.projects.list()[0].characters.find((item) => item.name === "Mia")?.note).toBe("em gái"), { timeout: 3000 });

    // Tải ảnh tham chiếu → hết cảnh báo cho Mia.
    const png = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])], "mia.png", { type: "image/png" });
    await user.upload(within(miaRow()).getByLabelText("Chọn ảnh Mia"), png);
    await waitFor(() => expect(within(miaRow()).queryByTestId("character-noref")).toBeNull());
    expect(miaRow().querySelector("img")?.getAttribute("src")).toContain("/api/flow/refs/Mia");

    // Prompt có @Mia → đổi tên Mia → Mila đổi luôn trong prompt.
    await user.click(screen.getByTestId("characters-open").closest("body")!.querySelector<HTMLButtonElement>(".chars-panel [aria-label='Đóng']")!);
    await user.click(document.querySelector<HTMLButtonElement>('nav.steps button[data-s="2"]')!);
    fireEvent.change(promptBox()!, { target: { value: "@Mia waves at the window." } });
    await waitFor(() => expect(document.querySelector(".saved")?.textContent ?? "").toContain("Đã lưu"), { timeout: 8000 });
    await user.click(screen.getByTestId("characters-open"));
    const panel2 = screen.getByTestId("characters-panel");
    const name = within(panel2).getByLabelText("Tên nhân vật Mia");
    await user.clear(name);
    await user.type(name, "Mila{Enter}");
    await waitFor(() => expect(within(panel2).getByLabelText("Tên nhân vật Mila")).toBeTruthy());
    expect(promptBox()!.value).toBe("@Mila waves at the window.");

    // Xoá.
    await user.click(within(panel2).getByRole("button", { name: "Xoá Mila" }));
    await waitFor(() => expect(within(panel2).queryByLabelText("Tên nhân vật Mila")).toBeNull());
    await waitFor(() => expect(backend.projects.list()[0].characters.some((item) => item.name === "Mila")).toBe(false), { timeout: 3000 });
  });
});

describe("Viết kịch bản (tự gõ / dán)", () => {
  const SCRIPT = "It is 8:03 in the morning on a gray Monday. You sit at the kitchen table with the loan papers.\n\nDerek walks in, still in his work jacket. He drops his keys on the counter and stares at you.\n\nChloe calls from the hallway. Nobody answers her.";

  it("dự án trống → Viết kịch bản → gõ → chia theo câu; lưu vào dự án; Sửa kịch bản → chia lại theo đoạn", async () => {
    const { App } = await import("../../src/ui/App.js");
    const { render } = await import("@testing-library/react");
    const userEvent = (await import("@testing-library/user-event")).default;
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByTestId("dz-write"));
    const box = await screen.findByTestId("script-writer-text") as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: SCRIPT } });
    expect(screen.getByTestId("script-writer-stats").textContent).toMatch(/\d+ từ · 6 câu/);
    // Chưa có dự án: bản nháp tự lưu thành dự án mới.
    await waitFor(() => expect(backend.projects.list()).toHaveLength(1), { timeout: 5000 });
    const id = backend.projects.list()[0].id;
    expect(backend.projects.script(id)).toBe(SCRIPT);
    expect(screen.getByTestId("script-writer-saved").textContent).toMatch(/Đã lưu vào dự án/);

    await user.click(screen.getByRole("radio", { name: "Mỗi câu một cảnh" }));
    expect(screen.getByTestId("script-writer-preview").textContent).toContain("và 2 cảnh nữa");
    await user.click(screen.getByTestId("script-writer-split"));
    await waitFor(() => expect(sceneRows()).toHaveLength(6), { timeout: 10_000 });
    expect(screen.queryByTestId("script-writer")).toBeNull();
    expect(screen.getByTestId("script-source-sub").textContent).toContain("kịch bản bạn viết");
    await waitFor(() => expect(backend.projects.get(id)).toMatchObject({ hasScript: true, hasSource: true }));
    expect(backend.projects.list()).toHaveLength(1);

    // Quay lại sửa: mở đúng văn bản đã lưu, chia lại theo đoạn (cần xác nhận) → 3 cảnh, vẫn cùng dự án.
    await user.click(screen.getByTestId("script-edit"));
    await waitFor(() => expect((screen.getByTestId("script-writer-text") as HTMLTextAreaElement).value).toBe(SCRIPT));
    await user.click(screen.getByRole("radio", { name: "Mỗi đoạn một cảnh" }));
    await user.click(screen.getByTestId("script-writer-split"));
    await user.click(within(screen.getByRole("group", { name: "Xác nhận chia lại cảnh" })).getByRole("button", { name: "Chia lại" }));
    await waitFor(() => expect(sceneRows()).toHaveLength(3), { timeout: 10_000 });
    expect(backend.projects.list()).toHaveLength(1);
    await waitFor(() => expect(backend.projects.source(id)).toContain("Derek walks in"));

    // "Nhờ AI viết giúp" mở xưởng viết kịch bản AI; đóng ô soạn trả về các cảnh.
    await user.click(screen.getByTestId("script-edit"));
    await user.click(await screen.findByTestId("script-writer-ai"));
    expect(await screen.findByTestId("script-studio")).toBeTruthy();
    await user.click(within(screen.getByTestId("script-studio")).getAllByRole("button", { name: /Đóng/ })[0]);
    await user.click(screen.getByRole("button", { name: "Đóng soạn kịch bản" }));
    expect(sceneRows()).toHaveLength(3);
  });

  it("theo thời lượng: gom câu thành cảnh ~8 giây; xem trước khớp số cảnh tạo ra", async () => {
    const { previewScenes } = await import("../../src/ui/r2/ScriptWriter.js");
    const long = Array.from({ length: 12 }, (_, i) => `Sentence number ${i + 1} describes the quiet kitchen in some detail today.`).join(" ");
    const scenes = previewScenes(long, "seconds", 8);
    expect(scenes.length).toBeGreaterThan(2);
    expect(scenes.length).toBeLessThan(12);
    expect(previewScenes("", "sentence")).toEqual([]);
    expect(previewScenes("A. B!\n\nC?", "paragraph")).toEqual(["A. B!", "C?"]);
  });
});
