"use client";

import { printPage } from "@/lib/print";
import Link from "next/link";
import { useEffect } from "react";
import { btn } from "@/components/styles";
import { ThermalPageSize } from "@/components/thermal-page-size";

const SIZES = [
  { id: "a4", label: "A4 invoice" },
  { id: "a5", label: "A5 invoice" },
  { id: "receipt", label: "80 mm receipt" },
  { id: "receipt58", label: "58 mm receipt" },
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
  useEffect(() => {
    document.title = `${reference} · Itekadeck`;
    if (!autoPrint) return;
    const timer = setTimeout(() => printPage(), 400);
    return () => clearTimeout(timer);
  }, [autoPrint, reference]);

  const thermal = size === "receipt" || size === "receipt58";
  return (
    <>
      {thermal ? (
        <ThermalPageSize
          selector="#receipt"
          widthMm={size === "receipt58" ? 58 : 80}
          marginMm={size === "receipt58" ? 2 : 3}
        />
      ) : null}
      <div className="mx-auto mb-5 flex max-w-[210mm] flex-wrap items-center justify-between gap-3 px-4 print:hidden">
        <Link
          href="/dashboard/sales"
          className="text-sm font-semibold text-slate-600 hover:text-slate-900"
        >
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
          <button
            type="button"
            className={btn.accent}
            onClick={() => printPage()}
          >
            Print / Save as PDF
          </button>
        </div>
      </div>
    </>
  );
}
