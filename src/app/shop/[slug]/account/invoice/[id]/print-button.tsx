"use client";

import { printPage } from "@/lib/print";

export function PrintButton() {
  return (
    <button type="button" onClick={() => printPage()} className="brand-btn print:hidden">
      Print / save as PDF
    </button>
  );
}
