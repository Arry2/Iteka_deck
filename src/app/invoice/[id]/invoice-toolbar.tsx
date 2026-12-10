"use client";

import { printPage } from "@/lib/print";
import Link from "next/link";
import { useEffect } from "react";
import { btn } from "@/components/styles";

const SIZES = [
  { id: "a4", label: "A4 invoice" },
  { id: "a5", label: "A5 invoice" },
  { id: "receipt", label: "80 mm receipt" },
] as const;

/** On-screen controls for the invoice page; hidden when printing. */
export function InvoiceToolbar({
  docId,
  size,
  autoPrint,
  reference,
}: {
  docId: string;
  size: string;
  autoPrint: boolean;
  reference: string;
}) {
  // Thermal receipts are one continuous strip: size the page to the content
  // so the printer (or PDF) doesn't add blank paper.
  useEffect(() => {
    if (size !== "receipt") return;
    const el = document.getElementById("receipt");
    if (!el) return;
    const style = document.createElement("style");
    const update = () => {
      // px → mm, plus room for page margins and print font metrics.
      const mm = Math.ceil((el.scrollHeight / 96) * 25.4 * 1.06) + 14;
      style.textContent = `@page { size: 80mm ${Math.max(mm, 60)}mm; margin: 3mm; }`;
    };
    update();
    // Appended last so it overrides the 200 mm fallback rule in the page.
    document.body.appendChild(style);
    window.addEventListener("beforeprint", update);
    return () => {
      window.removeEventListener("beforeprint", update);
      style.remove();
    };
  }, [size]);

  useEffect(() => {
    document.title = `${reference} · Itekadeck`;
    if (!autoPrint) return;
    const timer = setTimeout(() => printPage(), 400);
    return () => clearTimeout(timer);
  }, [autoPrint, reference]);

  return (
    <div className="mx-auto mb-5 flex max-w-[210mm] flex-wrap items-center justify-between gap-3 px-4 print:hidden">
      <Link href="/dashboard/sales" className="text-sm font-semibold text-slate-600 hover:text-slate-900">
        ← Back to sales
      </Link>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-xl border border-slate-200 bg-white p-1 text-xs font-semibold">
          {SIZES.map((s) => (
            <Link
              key={s.id}
              href={`/invoice/${docId}?size=${s.id}`}
              replace
              className={`rounded-lg px-3 py-1.5 ${size === s.id ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"}`}
            >
              {s.label}
            </Link>
          ))}
        </div>
        <button type="button" className={btn.accent} onClick={() => printPage()}>
          Print / Save as PDF
        </button>
      </div>
    </div>
  );
}
