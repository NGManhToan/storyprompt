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

  // Chưa bật link chia sẻ: không chiếm chỗ trên thanh đầu.
  if (!info || (!info.url && info.status !== "starting")) return null;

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

  // Gọn trong thanh đầu: biểu tượng + "Link" (địa chỉ đầy đủ ở tooltip), nút chép riêng.
  return (
    <div className="share-bar share-chip" data-testid="share-bar" role="status">
      <LinkIcon size={13} aria-hidden />
      {info.url ? (
        <a href={info.url} target="_blank" rel="noreferrer" data-testid="share-link" title={`Link chia sẻ: ${info.url}`}>
          Link
        </a>
      ) : (
        <span data-testid="share-link" title="Đang tạo đường link chia sẻ">Đang tạo link…</span>
      )}
      {info.url ? (
        <button type="button" className="share-copy" onClick={() => void copy()} data-testid="share-copy" title="Sao chép link chia sẻ" aria-label="Sao chép link chia sẻ">
          {copied ? <Check size={13} /> : <Copy size={13} />}
        </button>
      ) : null}
    </div>
  );
}
