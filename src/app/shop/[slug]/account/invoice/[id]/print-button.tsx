"use client";

export function PrintButton() {
  return (
    <button type="button" onClick={() => window.print()} className="brand-btn print:hidden">
      Print / save as PDF
    </button>
  );
}
