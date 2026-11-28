import { useEffect, useState } from "react";
import { Check, Copy, Link as LinkIcon } from "lucide-react";
import type { PublicLinkInfo } from "../server/publicLink.js";

const POLL_MS = 8_000;

export function ShareLink() {
  const [info, setInfo] = useState<PublicLinkInfo | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let timer = 0;
    let cancelled = false;
    const load = async () => {
      try {
        const res = await fetch("/api/share");
        if (res.ok && !cancelled) setInfo((await res.json()) as PublicLinkInfo);
      } catch {
        if (!cancelled) setInfo({ url: null, status: "off" });
      }
      if (!cancelled) timer = window.setTimeout(() => void load(), POLL_MS);
    };
    void load();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  if (!info) return null;

  const copy = async () => {
    if (!info.url) return;
    try {
      await navigator.clipboard.writeText(info.url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      /* trình duyệt chặn clipboard */
    }
  };

  const label =
    info.status === "live" && info.url
      ? info.url.replace(/^https:\/\//, "")
      : info.status === "starting"
        ? "Đang tạo đường link…"
        : "Chưa có link chia sẻ (chạy npm run share hoặc bật tự chạy cùng Windows)";

  return (
    <div className="share-bar" data-testid="share-bar" role="status">
      <LinkIcon size={14} aria-hidden />
      {info.url ? (
        <a href={info.url} target="_blank" rel="noreferrer" data-testid="share-link" title={info.url}>
          {label}
        </a>
      ) : (
        <span data-testid="share-link">{label}</span>
      )}
      {info.url ? (
        <button type="button" className="share-copy" onClick={() => void copy()} data-testid="share-copy" title="Sao chép link">
          {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? "Đã chép" : "Sao chép"}
        </button>
      ) : null}
    </div>
  );
}
