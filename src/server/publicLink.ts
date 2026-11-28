import { existsSync, readFileSync } from "node:fs";

/** Trạng thái đường link công khai (Cloudflare Quick Tunnel). Không bao giờ kèm mật khẩu. */
export type PublicLinkStatus = "live" | "starting" | "off";
export type PublicLinkInfo = { url: string | null; status: PublicLinkStatus };

const LIVE = /https:\/\/[a-z0-9-]+\.trycloudflare\.com(?=[/:?#\s'"<>]|$)/i;
const STARTING = /đang tạo link/i;

/** Đọc nội dung public-link.txt (hoặc chuỗi tương đương). Chỉ chấp nhận host trycloudflare.com. */
export function parsePublicLink(text: string | null | undefined): PublicLinkInfo {
  const raw = (text ?? "").trim();
  if (!raw) return { url: null, status: "off" };
  const match = LIVE.exec(raw);
  if (match) {
    const url = match[0].replace(/\/+$/, "").toLowerCase().replace(/^http:/, "https:");
    return { url, status: "live" };
  }
  if (STARTING.test(raw)) return { url: null, status: "starting" };
  return { url: null, status: "off" };
}

export function readPublicLinkFile(path: string): PublicLinkInfo {
  if (!existsSync(path)) return { url: null, status: "off" };
  try {
    return parsePublicLink(readFileSync(path, "utf8"));
  } catch {
    return { url: null, status: "off" };
  }
}

/** Địa chỉ lắng nghe của server StoryPrompt. Mặc định chỉ localhost, ra ngoài phải qua cổng đăng nhập. */
export function listenHost(env: NodeJS.Dict<string | undefined> = process.env): string {
  const value = (env.STORYPROMPT_BIND ?? "").trim();
  if (value === "0.0.0.0" || value === "::") return value;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(value) || value === "127.0.0.1" || value === "::1") return value;
  return "127.0.0.1";
}
