"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { btn } from "@/components/styles";

type Receipt = {
  id: string;
  number: number;
  type: string;
  status: string;
  lastError: string | null;
  revision: number;
  customerTin: string | null;
  customerPhone: string | null;
  originalNumber: number | null;
};

const STATUS: Record<string, string> = { signed: "Signed", training: "Training", pending: "Waiting", failed: "Not signed" };
const field = "h-9 rounded-lg border border-slate-300 bg-white px-2.5";

/**
 * Below the invoice toolbar (never printed): the sale's tax receipts, a button
 * to issue or retry one, a way to correct the buyer's TIN/phone on a signed
 * receipt, and a button to message the customer on WhatsApp.
 */
export function SaleExtras({
  saleId,
  status,
  ebmMode,
  receipts,
  whatsappHref,
  defaultTin = "",
  defaultPhone = "",
}: {
  saleId: string;
  status: string;
  ebmMode: string;
  receipts: Receipt[];
  whatsappHref: string | null;
  defaultTin?: string;
  defaultPhone?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tin, setTin] = useState(defaultTin);
  const [correcting, setCorrecting] = useState(false);
  const prefix = ebmMode === "live" ? "N" : "T";
  const ofMode = receipts.filter((r) => r.type.startsWith(prefix));
  // The receipt in force: the newest sale receipt, and its refund if any.
  const sale = [...ofMode].filter((r) => r.type.endsWith("S")).sort((a, b) => b.revision - a.revision)[0];
  const refund = sale ? ofMode.find((r) => r.type.endsWith("R") && r.revision === sale.revision) : undefined;
  const [fixTin, setFixTin] = useState(sale?.customerTin ?? defaultTin);
  const [fixPhone, setFixPhone] = useState(sale?.customerPhone ?? defaultPhone);

  const wanted: "sale" | "refund" | null =
    ebmMode === "off" ? null : status === "refunded" && sale && (!refund || refund.status === "failed") ? "refund" : status === "paid" && (!sale || sale.status === "failed") ? "sale" : null;
  const canCorrect = ebmMode !== "off" && status === "paid" && sale && (sale.status === "signed" || sale.status === "training") && !refund;

  async function post(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    setNotice(null);
    const res = await fetch(`/api/sales/${saleId}/tax-receipt`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(data.error ?? "Couldn't update the tax receipt.");
      return null;
    }
    if (data.receipt?.status === "failed") setError(data.receipt.lastError ?? "The VSDC didn't sign the receipt. Try again.");
    router.refresh();
    return data;
  }

  async function issue(kind: "sale" | "refund") {
    await post({ kind, customerTin: kind === "sale" && !sale ? tin || undefined : undefined });
  }

  async function correct() {
    const data = await post({ kind: "correct", customerTin: fixTin || null, customerPhone: fixPhone || null });
    if (data) {
      setCorrecting(false);
      setNotice(
        data.cancelled
          ? `Receipt ${data.cancelled.originalNumber} was cancelled with refund receipt ${data.cancelled.number}, and receipt ${data.receipt.number} was issued with the new buyer details. Give the customer receipt ${data.receipt.number}.`
          : `Receipt ${data.receipt.number} now has the new buyer details.`,
      );
    }
  }

  if (!receipts.length && !wanted && !whatsappHref) return null;
  return (
    <div className="mx-auto mb-5 max-w-[210mm] space-y-2 px-4 text-sm print:hidden">
      <div className="flex flex-wrap items-center gap-2">
        {receipts.map((r) => (
          <a key={r.id} href={`/receipt/${r.id}`} className={btn.outline}>
            Tax receipt {r.number}
            {r.type.endsWith("R") ? " (refund)" : r.originalNumber ? " (corrected)" : ""} · {STATUS[r.status] ?? r.status}
            {r.customerTin ? ` · TIN ${r.customerTin}` : ""}
          </a>
        ))}
        {wanted && (
          <span className="flex flex-wrap items-center gap-2">
            {wanted === "sale" && !sale && (
              <input
                value={tin}
                onChange={(e) => setTin(e.target.value.replace(/[^\d\s-]/g, "").slice(0, 11))}
                placeholder="Buyer TIN (optional)"
                aria-label="Buyer TIN (optional)"
                inputMode="numeric"
                className={`${field} w-44`}
              />
            )}
            <button type="button" className={btn.primary} disabled={busy} onClick={() => issue(wanted)}>
              {busy ? "Issuing…" : sale?.status === "failed" || refund?.status === "failed" ? "Retry tax receipt" : wanted === "refund" ? "Issue refund receipt" : "Issue tax receipt"}
            </button>
          </span>
        )}
        {canCorrect && !correcting && (
          <button type="button" className={btn.outline} onClick={() => setCorrecting(true)}>
            Correct buyer details
          </button>
        )}
        {whatsappHref && (
          <a href={whatsappHref} target="_blank" rel="noopener noreferrer" className={btn.outline}>
            WhatsApp customer
          </a>
        )}
      </div>
      {correcting && sale && (
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <p className="font-medium text-slate-900">Correct the buyer on receipt {sale.number}</p>
          <p className="mt-0.5 text-xs text-slate-500">
            {sale.status === "signed"
              ? "A signed receipt can't be edited. Itekadeck cancels it with a refund receipt and issues a new receipt with these details. Give the customer the new receipt."
              : "This training receipt is cancelled and a new one is issued with these details."}
          </p>
          <div className="mt-2 flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1 text-xs text-slate-600">
              Buyer TIN
              <input value={fixTin} onChange={(e) => setFixTin(e.target.value.replace(/[^\d\s-]/g, "").slice(0, 11))} inputMode="numeric" placeholder="9 digits, or leave empty" className={`${field} w-44`} />
            </label>
            <label className="flex flex-col gap-1 text-xs text-slate-600">
              Buyer phone
              <input value={fixPhone} onChange={(e) => setFixPhone(e.target.value)} inputMode="tel" placeholder="Optional" className={`${field} w-44`} />
            </label>
            <button type="button" className={btn.primary} disabled={busy} onClick={correct}>
              {busy ? "Correcting…" : "Cancel and reissue"}
            </button>
            <button type="button" className={btn.ghost} disabled={busy} onClick={() => setCorrecting(false)}>
              Keep receipt
            </button>
          </div>
        </div>
      )}
      {notice && <p className="text-emerald-700" role="status">{notice}</p>}
      {error && <p className="text-red-700" role="alert">{error}</p>}
    </div>
  );
}
