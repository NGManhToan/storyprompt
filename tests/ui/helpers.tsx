import { readFileSync } from "node:fs";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect } from "vitest";
import { App } from "../../src/ui/App.js";

export type User = ReturnType<typeof userEvent.setup>;
export const sceneRows = () => [...document.querySelectorAll<HTMLButtonElement>("#list .scene")];
export const promptBox = () => document.querySelector<HTMLTextAreaElement>("#prompt");
export const clip = () => navigator.clipboard.readText();

export const SRT6 = Array.from({ length: 6 }, (_, i) => {
  const t = (n: number) => `00:00:${String(n).padStart(2, "0")},000`;
  return `${i + 1}\n${t(i * 8)} --> ${t(i * 8 + 8)}\nDerek đặt chén số ${i + 1} xuống bàn gỗ.\n`;
}).join("\n");

/** File SRT mẫu 20 cảnh (public/samples), nhập qua nút "Nhập file SRT" như người dùng. */
export const sampleFile = () => new File([readFileSync("public/samples/nha-ben-song-20.srt", "utf8")], "nha-ben-song-20.srt", { type: "application/x-subrip" });

export async function importSample(user: User) {
  await screen.findByTestId("dz-import");
  await user.upload(document.querySelector<HTMLInputElement>('input[accept=".srt,.txt"]')!, sampleFile());
}

export async function openSample() {
  const user = userEvent.setup();
  const view = render(<App />);
  await importSample(user);
  await waitFor(() => expect(sceneRows().length).toBe(20), { timeout: 10_000 });
  return { user, view };
}

/** Tạo job nền giả (mock) qua API rồi mở app nối vào job đó, như e2e. */
export async function openJob(fileName = "asst.srt", text = SRT6) {
  const res = await fetch("/api/jobs", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ fileName, text, mode: "mock", settings: { batchSize: 6, concurrency: 1 } }) });
  expect(res.status).toBe(202);
  const { id } = (await res.json()) as { id: string };
  await waitFor(async () => {
    const body = (await (await fetch(`/api/jobs/${id}`)).json()) as { summary: { status: string } };
    expect(body.summary.status).toBe("done");
  }, { timeout: 15_000 });
  localStorage.setItem("storyprompt.job.v1", id);
  const user = userEvent.setup();
  const view = render(<App />);
  await waitFor(() => expect(sceneRows().length).toBe(6), { timeout: 10_000 });
  return { user, view, id };
}

export async function openMenu(user: User) {
  await user.click(document.querySelector<HTMLButtonElement>("#more")!);
}

export async function menuItem(user: User, name: string | RegExp) {
  await openMenu(user);
  await user.click(screen.getByRole("menuitem", { name }));
}

export async function runMock(user: User) {
  await openMenu(user);
  await user.click(await screen.findByRole("menuitem", { name: /^Mô phỏng/ }));
  await waitFor(() => expect(document.querySelector(".cta.run")).toBeNull(), { timeout: 20_000 });
  await waitFor(() => expect(promptBox()?.value ?? "").not.toBe(""), { timeout: 20_000 });
}
