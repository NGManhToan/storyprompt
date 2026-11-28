import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CornerDownLeft, Search } from "lucide-react";

export type Command = { id: string; group: string; label: string; icon?: ReactNode; hint?: string; keywords?: string; run: () => void };

/** ⌘K palette: AI actions, navigation and scene search in one list. */
export function CommandBar({ open, onClose, commands, scenes }: { open: boolean; onClose: () => void; commands: Command[]; scenes: Command[] }) {
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);

  useEffect(() => {
    if (open) {
      setQ("");
      setAt(0);
      input.current?.focus();
    }
  }, [open]);

  const items = useMemo(() => {
    const needle = q.trim().toLocaleLowerCase("vi");
    const match = (c: Command) => !needle || `${c.label} ${c.keywords ?? ""}`.toLocaleLowerCase("vi").includes(needle);
    const cmd = commands.filter(match);
    const sc = scenes.filter(match).slice(0, needle ? 8 : 4);
    return [...cmd, ...sc];
  }, [q, commands, scenes]);

  useEffect(() => setAt(0), [q]);
  useEffect(() => {
    list.current?.querySelector(".on")?.scrollIntoView({ block: "nearest" });
  }, [at]);

  if (!open) return null;
  const pick = (c?: Command) => {
    if (!c) return;
    onClose();
    c.run();
  };
  let last = "";
  return (
    <div className="scrim pal-s" role="presentation" onPointerDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="pal" role="dialog" aria-label="Lệnh và tìm kiếm">
        <div className="in">
          <Search size={17} />
          <input
            ref={input}
            autoFocus
            value={q}
            placeholder="Hỏi AI, chạy lệnh hoặc tìm cảnh…"
            aria-label="Tìm lệnh hoặc cảnh"
            onChange={(event) => setQ(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") { event.preventDefault(); setAt((v) => Math.min(items.length - 1, v + 1)); }
              if (event.key === "ArrowUp") { event.preventDefault(); setAt((v) => Math.max(0, v - 1)); }
              if (event.key === "Enter") { event.preventDefault(); pick(items[at]); }
              if (event.key === "Escape") onClose();
            }}
          />
          <kbd>Esc</kbd>
        </div>
        <ul ref={list}>
          {items.length === 0 ? <li className="none">Không có kết quả cho “{q}”.</li> : null}
          {items.map((c, i) => {
            const head = c.group !== last ? c.group : "";
            last = c.group;
            return [
              head ? <li key={`g-${head}`} className="grp">{head}</li> : null,
              <li key={c.id} className={i === at ? "on" : undefined} onPointerMove={() => setAt(i)} onClick={() => pick(c)} role="option" aria-selected={i === at}>
                {c.icon}<span>{c.label}</span>{c.hint ? <kbd>{c.hint}</kbd> : i === at ? <CornerDownLeft size={14} className="ret" /> : null}
              </li>,
            ];
          })}
        </ul>
      </div>
    </div>
  );
}
