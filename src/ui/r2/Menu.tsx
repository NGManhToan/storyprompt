import { useEffect, useRef, useState, type ReactNode } from "react";

/** Click-outside / Escape dismiss for popovers. */
export function useDismiss<T extends HTMLElement>(open: boolean, close: () => void) {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) close();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, close]);
  return ref;
}

/** Dropdown with a spring-in panel and a gliding hover highlight (lucianlabs 037 + 475). */
export function Dropdown({
  trigger,
  children,
  className = "",
  align = "right",
  label,
}: {
  trigger: (props: { open: boolean; toggle: () => void }) => ReactNode;
  children: (close: () => void) => ReactNode;
  className?: string;
  align?: "right" | "left";
  label: string;
}) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const ref = useDismiss<HTMLDivElement>(open, close);
  const [hl, setHl] = useState<{ y: number; h: number } | null>(null);
  return (
    <div className={`ddw ${className}`} ref={ref}>
      {trigger({ open, toggle: () => setOpen((value) => !value) })}
      <div
        className={`dd al-${align}${open ? " open" : ""}`}
        role="menu"
        aria-label={label}
        aria-hidden={!open}
        onPointerMove={(event) => {
          const item = (event.target as HTMLElement).closest(".it") as HTMLElement | null;
          if (item && !item.hasAttribute("disabled")) setHl({ y: item.offsetTop, h: item.offsetHeight });
        }}
        onPointerLeave={() => setHl(null)}
      >
        <span className="dd-hl" style={hl ? { transform: `translateY(${hl.y}px)`, height: hl.h, opacity: 1 } : undefined} />
        {open ? children(close) : null}
      </div>
    </div>
  );
}
