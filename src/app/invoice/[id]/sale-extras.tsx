"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { btn } from "@/components/styles";

type Receipt = { id: string; number: number; type: string; status: string; lastError: string | null };

const STATUS: Record<string, string> = { signed: "Signed", training: "Training", pending: "Waiting", failed: "Not signed" };

/**
 * Below the invoice toolbar (never printed): the sale's tax receipts with a
 * button to issue or retry one, and a button to message the customer on WhatsApp.
 */
export function SaleExtras({
  saleId,
  status,
  ebmMode,
  receipts,
  whatsappHref,
}: {
  saleId: string;
  status: string;
  ebmMode: string;
  receipts: Receipt[];
  whatsappHref: string | null;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tin, setTin] = useState("");

  const sale = receipts.find((r) => r.type.endsWith("S"));
  const refund = receipts.find((r) => r.type.endsWith("R"));
  const wanted: "sale" | "refund" | null =
    ebmMode === "off" ? null : status === "refunded" && sale && (!refund || refund.status === "failed") ? "refund" : status === "paid" && (!sale || sale.status === "failed") ? "sale" : null;

  async function issue(kind: "sale" | "refund") {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/sales/${saleId}/tax-receipt`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind, customerTin: tin || undefined }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(data.error ?? "Couldn't issue the tax receipt.");
    if (data.receipt?.status === "failed") setError(data.receipt.lastError ?? "The VSDC didn't sign the receipt. Try again.");
    router.refresh();
  }

  if (!receipts.length && !wanted && !whatsappHref) return null;
  return (
    <div className="mx-auto mb-5 flex max-w-[210mm] flex-wrap items-center gap-2 px-4 text-sm print:hidden">
      {receipts.map((r) => (
        <a key={r.id} href={`/receipt/${r.id}`} className={btn.outline}>
          Tax receipt {r.number} {r.type.endsWith("R") ? "(refund)" : ""} · {STATUS[r.status] ?? r.status}
        </a>
      ))}
      {wanted && (
        <span className="flex flex-wrap items-center gap-2">
          {wanted === "sale" && !sale && (
            <input
              value={tin}
              onChange={(e) => setTin(e.target.value.replace(/\D/g, "").slice(0, 9))}
              placeholder="Client TIN (optional)"
              aria-label="Client TIN (optional)"
              inputMode="numeric"
              className="h-9 w-44 rounded-lg border border-slate-300 bg-white px-2.5"
            />
          )}
          <button type="button" className={btn.primary} disabled={busy} onClick={() => issue(wanted)}>
            {busy ? "Issuing…" : sale?.status === "failed" || refund?.status === "failed" ? "Retry tax receipt" : wanted === "refund" ? "Issue refund receipt" : "Issue tax receipt"}
          </button>
        </span>
      )}
      {whatsappHref && (
        <a href={whatsappHref} target="_blank" rel="noopener noreferrer" className={btn.outline}>
          WhatsApp customer
        </a>
      )}
      {error && <p className="basis-full text-red-700" role="alert">{error}</p>}
    </div>
  );
}
