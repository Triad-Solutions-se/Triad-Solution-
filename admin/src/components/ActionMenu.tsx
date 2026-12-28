"use client";
import { useEffect, useRef, useState } from "react";
import { MoreHorizontal } from "lucide-react";

export type MenuAction = {
  label: string;
  icon: React.ReactNode;
  onSelect: () => void;
  disabled?: boolean;
  danger?: boolean;
};

// "Mer"-knapp med sällan använda åtgärder. Stängs med Esc och klick utanför.
export function ActionMenu({ actions, disabled }: { actions: MenuAction[]; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  // Menyn öppnas in mot sidan, så att den ryms även på mobil.
  const [alignRight, setAlignRight] = useState(true);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  if (!actions.length) return null;
  return (
    <div ref={root} className="relative">
      <button
        type="button"
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          setAlignRight(box.left + box.width / 2 > window.innerWidth / 2);
          setOpen((v) => !v);
        }}
        disabled={disabled}
        aria-expanded={open}
        className="flex items-center gap-2 rounded-btn border border-white/10 bg-white/5 px-3 py-2 text-sm transition-colors hover:bg-white/10 disabled:opacity-50"
      >
        <MoreHorizontal size={14} /> Mer
      </button>
      {open && (
        <div
          className={`absolute top-full z-30 mt-1 w-64 ${alignRight ? "right-0" : "left-0"} rounded-xl border border-white/10 bg-[var(--surface-hi)] p-1 shadow-xl`}
        >
          {actions.map((a) => (
            <button
              key={a.label}
              type="button"
              disabled={a.disabled}
              onClick={() => {
                setOpen(false);
                a.onSelect();
              }}
              className={`flex w-full items-center gap-2.5 rounded-btn px-3 py-2 text-left text-sm transition-colors hover:bg-white/10 disabled:opacity-50 ${
                a.danger ? "text-rose-300" : ""
              }`}
            >
              {a.icon}
              {a.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
