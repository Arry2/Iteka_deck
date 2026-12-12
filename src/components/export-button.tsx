"use client";

import { UiIcon } from "@/components/icons";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { placeUnder } from "@/lib/popover";
import { btn } from "@/components/ui";
import { useWorkspace } from "@/components/currency";

type ExportType = "sales" | "products" | "customers" | "purchases" | "bookings";

const FORMATS = [
  {
    format: "xlsx",
    label: "Excel (.xlsx)",
    hint: "Every column, totals, ready to filter",
  },
  { format: "pdf", label: "PDF", hint: "A printable report" },
  { format: "csv", label: "CSV", hint: "For other software" },
] as const;

/** Download as Excel, PDF or CSV (when the plan includes export), or an upgrade nudge. */
export function ExportButton({ type }: { type: ExportType }) {
  const { canExport } = useWorkspace();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
  } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      const inside =
        box.current?.contains(e.target as Node) ||
        menu.current?.contains(e.target as Node);
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !inside)
        setOpen(false);
    };
    // The menu is fixed on screen: close it when the page scrolls or resizes under it.
    const hide = (e?: Event) => {
      if (e && menu.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    const onResize = () => setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("resize", onResize);
    };
  }, [open]);

  if (!canExport) {
    return (
      <Link
        href="/dashboard/subscription"
        className={btn.outline}
        title="Downloads (Excel, PDF, CSV) are included in Pro and Business"
      >
        <UiIcon name="lock" className="size-4 text-slate-500" />
        Download
      </Link>
    );
  }
  return (
    <div className="relative" ref={box}>
      <button
        ref={trigger}
        type="button"
        className={btn.outline}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          const r = trigger.current?.getBoundingClientRect();
          if (r) setPos(placeUnder(r, 240));
          setOpen((v) => !v);
        }}
      >
        <svg
          viewBox="0 0 20 20"
          className="size-4"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
        >
          <path d="M10 3v9m0 0-3.5-3.5M10 12l3.5-3.5M4 14v1.5A1.5 1.5 0 0 0 5.5 17h9a1.5 1.5 0 0 0 1.5-1.5V14" />
        </svg>
        Download
        <svg
          viewBox="0 0 20 20"
          className="size-3.5 opacity-60"
          fill="currentColor"
          aria-hidden
        >
          <path
            d="M5.5 7.5 10 12l4.5-4.5"
            stroke="currentColor"
            strokeWidth="1.6"
            fill="none"
          />
        </svg>
      </button>
      {open && pos && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={menu}
              role="menu"
              style={{
                top: pos.top,
                left: pos.left,
                width: pos.width,
                maxHeight: pos.maxHeight,
              }}
              className="fixed z-50 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl shadow-slate-900/10"
            >
              {FORMATS.map((f) => (
                <a
                  key={f.format}
                  role="menuitem"
                  href={`/api/export?type=${type}&format=${f.format}`}
                  download
                  onClick={() => setOpen(false)}
                  className="block px-4 py-2.5 hover:bg-indigo-50"
                >
                  <span className="block text-sm font-semibold text-slate-800">
                    {f.label}
                  </span>
                  <span className="block text-xs text-slate-500">{f.hint}</span>
                </a>
              ))}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
