import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { listenHost, parsePublicLink, readPublicLinkFile } from "../src/server/publicLink.js";

describe("parsePublicLink", () => {
  it("nhận link trycloudflare, bỏ dấu / cuối, không lấy chuỗi lạ", () => {
    expect(parsePublicLink("https://motion-barrier-tap-gate.trycloudflare.com\n")).toEqual({
      url: "https://motion-barrier-tap-gate.trycloudflare.com",
      status: "live",
    });
    expect(parsePublicLink("https://ABC-def.trycloudflare.com/")).toEqual({
      url: "https://abc-def.trycloudflare.com",
      status: "live",
    });
  });

  it("phân biệt đang tạo / đã tắt / rỗng", () => {
    expect(parsePublicLink("(đang tạo link…)\n")).toEqual({ url: null, status: "starting" });
    expect(parsePublicLink("(link đã tắt)\n")).toEqual({ url: null, status: "off" });
    expect(parsePublicLink("")).toEqual({ url: null, status: "off" });
    expect(parsePublicLink(undefined)).toEqual({ url: null, status: "off" });
  });

  it("không chấp nhận URL khác (tránh lấy nội dung giả từ file)", () => {
    expect(parsePublicLink("https://evil.example/steal").status).toBe("off");
    expect(parsePublicLink("https://example.trycloudflare.com.evil.example").url).toBeNull();
    expect(parsePublicLink("javascript:alert(1)")).toEqual({ url: null, status: "off" });
    const text = JSON.stringify({ url: "https://ok.trycloudflare.com", password: "secret-value-12345" });
    const parsed = parsePublicLink(text);
    expect(parsed.url).toBe("https://ok.trycloudflare.com");
    expect(JSON.stringify(parsed)).not.toMatch(/password|secret-value/i);
  });
});

describe("readPublicLinkFile", () => {
  it("đọc file và coi file thiếu như đã tắt", () => {
    const dir = mkdtempSync(join(tmpdir(), "sp-link-"));
    const path = join(dir, "public-link.txt");
    expect(readPublicLinkFile(path).status).toBe("off");
    writeFileSync(path, "https://fitting-posts-indexed-sanyo.trycloudflare.com\n");
    expect(readPublicLinkFile(path).status).toBe("live");
  });
});

describe("listenHost", () => {
  it("mặc định 127.0.0.1, chỉ nhận địa chỉ hợp lệ", () => {
    expect(listenHost({})).toBe("127.0.0.1");
    expect(listenHost({ STORYPROMPT_BIND: "" })).toBe("127.0.0.1");
    expect(listenHost({ STORYPROMPT_BIND: "0.0.0.0" })).toBe("0.0.0.0");
    expect(listenHost({ STORYPROMPT_BIND: "127.0.0.1" })).toBe("127.0.0.1");
    expect(listenHost({ STORYPROMPT_BIND: "not-an-ip" })).toBe("127.0.0.1");
  });
});
