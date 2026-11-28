// Môi trường trình duyệt giả (jsdom) cho test giao diện: IndexedDB, clipboard, matchMedia… Không gọi mạng thật.
import "fake-indexeddb/auto";
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

if (typeof window !== "undefined") {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const clip = { text: "" };
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: {
      writeText: vi.fn(async (value: string) => {
        clip.text = value;
      }),
      readText: vi.fn(async () => clip.text),
    },
  });
  (globalThis as { __clip?: typeof clip }).__clip = clip;
  if (!window.matchMedia) {
    window.matchMedia = ((query: string) => ({
      matches: query.includes("reduce"),
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    })) as typeof window.matchMedia;
  }
  // jsdom chưa có Blob.text()/arrayBuffer(): đọc bằng FileReader như trình duyệt cũ.
  const read = <T,>(blob: Blob, how: "readAsText" | "readAsArrayBuffer") =>
    new Promise<T>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as T);
      reader.onerror = () => reject(reader.error);
      reader[how](blob);
    });
  if (!Blob.prototype.text) Blob.prototype.text = function text() { return read<string>(this, "readAsText"); };
  if (!Blob.prototype.arrayBuffer) Blob.prototype.arrayBuffer = function arrayBuffer() { return read<ArrayBuffer>(this, "readAsArrayBuffer"); };
  Element.prototype.scrollTo = function scrollTo() {};
  Element.prototype.scrollIntoView = function scrollIntoView() {};
  if (!URL.createObjectURL) URL.createObjectURL = () => "blob:mock";
  if (!URL.revokeObjectURL) URL.revokeObjectURL = () => {};
  HTMLAnchorElement.prototype.click = function click() {};
  afterEach(() => {
    cleanup();
    localStorage.clear();
    sessionStorage.clear();
  });
}
