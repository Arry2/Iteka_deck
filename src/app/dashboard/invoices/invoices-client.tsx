"use client";

import { useMemo, useState } from "react";
import { formatDate, formatMoney } from "@/lib/format";
import { Badge, EmptyState, Field, inputClass, Modal, SearchInput, Spinner, useToast } from "@/components/ui";
import { btn } from "@/components/styles";
import { useCurrency } from "@/components/currency";

type Line = { name: string; quantity: number; unitCents: number; totalCents: number };
export type InvoiceRow = {
  id: number;
  number: string;
  reference: string;
  sourceType: "sale" | "booking";
  customerName: string;
  customerEmail: string | null;
  lines: Line[];
  subtotalCents: number;
  discountCents: number;
  taxCents: number;
  totalCents: number;
  status: "issued" | "refund_requested" | "refunded";
  confirmedBy: "customer" | "staff";
  issuedAt: string;
  refundReason: string | null;
  refundRequestedAt: string | null;
  refundedAt: string | null;
  refundedCents: number;
  refundNote: string | null;
};
export type ReadyRow = { type: "sale" | "booking"; id: number; reference: string; name: string; totalCents: number; at: string; detail: string };

const STATUS: Record<InvoiceRow["status"], { label: string; tone: "emerald" | "amber" | "rose" }> = {
  issued: { label: "Issued", tone: "emerald" },
  refund_requested: { label: "Refund requested", tone: "amber" },
  refunded: { label: "Refunded · declined", tone: "rose" },
};

export function InvoicesClient({ initial, ready: initialReady, canRefund }: { initial: InvoiceRow[]; ready: ReadyRow[]; canRefund: boolean }) {
  const currency = useCurrency();
  const money = (c: number) => formatMoney(c, currency);
  const toast = useToast();
  const [rows, setRows] = useState(initial);
  const [ready, setReady] = useState(initialReady);
  const [filter, setFilter] = useState<"all" | InvoiceRow["status"]>(initial.some((r) => r.status === "refund_requested") ? "refund_requested" : "all");
  const [query, setQuery] = useState("");
  const [viewing, setViewing] = useState<InvoiceRow | null>(null);
  const [refunding, setRefunding] = useState<InvoiceRow | null>(null);
  const [issuing, setIssuing] = useState<string | null>(null);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => (filter === "all" || r.status === filter) && (!q || [r.number, r.reference, r.customerName, r.customerEmail ?? ""].some((f) => f.toLowerCase().includes(q))));
  }, [rows, filter, query]);
  const totals = useMemo(
    () => ({
      issued: rows.filter((r) => r.status !== "refunded").reduce((s, r) => s + r.totalCents, 0),
      refunded: rows.reduce((s, r) => s + r.refundedCents, 0),
      requests: rows.filter((r) => r.status === "refund_requested").length,
    }),
    [rows],
  );

  async function issue(row: ReadyRow) {
    const key = `${row.type}:${row.id}`;
    setIssuing(key);
    try {
      const res = await fetch("/api/invoices", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sourceType: row.type, sourceId: row.id }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Couldn't issue the invoice.");
      setRows((r) => [{ ...data.invoice, customerEmail: null }, ...r.filter((x) => x.id !== data.invoice.id)]);
      setReady((r) => r.filter((x) => !(x.type === row.type && x.id === row.id)));
      toast.push({ title: `Invoice ${data.invoice.number} issued`, description: "The customer is notified in their account and by email.", tone: "success" });
    } catch (e) {
      toast.push({ title: e instanceof Error ? e.message : "Couldn't issue the invoice.", tone: "error" });
    } finally {
      setIssuing(null);
    }
  }

  async function act(inv: InvoiceRow, action: "refund" | "reject", payload: { note?: string; amount?: string }) {
    const res = await fetch(`/api/invoices/${inv.id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, ...payload }) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? "Something went wrong.");
    setRows((r) => r.map((x) => (x.id === inv.id ? { ...x, ...data.invoice } : x)));
    setViewing((v) => (v && v.id === inv.id ? { ...v, ...data.invoice } : v));
    toast.push({ title: action === "refund" ? `Refunded — ${inv.number} declined` : "Refund request turned down", tone: "success" });
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4" data-reveal>
        <div>
          <p className="text-xs font-bold tracking-widest text-indigo-600 uppercase">Billing</p>
          <h1 className="mt-1 text-2xl font-black tracking-tight text-slate-900 sm:text-3xl">Invoices</h1>
          <p className="mt-1.5 max-w-2xl text-sm text-slate-500">
            Customers get their invoice when they confirm the order was delivered or the vehicle returned. You can also issue it yourself. A refund declines the invoice.
          </p>
        </div>
      </header>

      <div className="stagger grid gap-3 sm:grid-cols-3">
        {[
          ["Invoiced (active)", money(totals.issued)],
          ["Refunded", money(totals.refunded)],
          ["Refund requests", String(totals.requests)],
        ].map(([label, value]) => (
          <div key={label} className="glass rounded-2xl p-4">
            <p className="text-[11px] font-bold tracking-wider text-slate-500 uppercase">{label}</p>
            <p className={`mt-1 text-2xl font-black ${label === "Refund requests" && totals.requests ? "text-amber-600" : "text-slate-900"}`}>{value}</p>
          </div>
        ))}
      </div>

      {ready.length ? (
        <section className="glass rounded-2xl p-4 sm:p-5" data-reveal>
          <h2 className="text-sm font-bold text-slate-900">Ready to invoice</h2>
          <p className="text-xs text-slate-500">Finished but not yet confirmed by the customer — guests can&apos;t confirm online, so issue these yourself.</p>
          <ul className="rows-enter mt-3 divide-y divide-white/60">
            {ready.map((r) => (
              <li key={`${r.type}:${r.id}`} className="flex flex-wrap items-center gap-3 py-2.5">
                <span className="text-lg">{r.type === "sale" ? "📦" : "🚗"}</span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-slate-900">{r.name} · <span className="font-mono">{r.reference}</span></p>
                  <p className="text-xs text-slate-500">{r.detail} · {formatDate(r.at)}</p>
                </div>
                <span className="text-sm font-bold text-slate-900">{money(r.totalCents)}</span>
                <button type="button" className={btn.outline} disabled={issuing === `${r.type}:${r.id}`} onClick={() => issue(r)}>
                  {issuing === `${r.type}:${r.id}` ? <Spinner /> : null}
                  Issue invoice
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {(["all", "issued", "refund_requested", "refunded"] as const).map((f) => (
            <button key={f} type="button" onClick={() => setFilter(f)} className={`press rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${filter === f ? "bg-slate-900 text-white" : "bg-white/60 text-slate-600 ring-1 ring-white hover:bg-white"}`}>
              {f === "all" ? "All" : STATUS[f].label}
              {f === "refund_requested" && totals.requests ? ` (${totals.requests})` : ""}
            </button>
          ))}
        </div>
        <SearchInput value={query} onChange={setQuery} placeholder="Search number, reference, customer…" className="w-full sm:w-72" />
      </div>

      {shown.length === 0 ? (
        <EmptyState title="No invoices here yet" description="Invoices appear when customers confirm their orders and hires, or when you issue one." />
      ) : (
        <div className="glass overflow-hidden rounded-2xl">
          <table className="w-full text-sm">
            <thead className="bg-white/50 text-left text-[11px] font-bold tracking-wider text-slate-500 uppercase">
              <tr>
                <th className="px-4 py-3">Invoice</th>
                <th className="hidden px-4 py-3 sm:table-cell">Customer</th>
                <th className="hidden px-4 py-3 md:table-cell">Issued</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Total</th>
              </tr>
            </thead>
            <tbody className="rows-enter divide-y divide-white/60">
              {shown.map((r) => (
                <tr key={r.id} className="cursor-pointer transition hover:bg-white/60" onClick={() => setViewing(r)}>
                  <td className="px-4 py-3">
                    <p className="font-mono text-xs font-bold text-slate-900">{r.number}</p>
                    <p className="text-[11px] text-slate-500">{r.sourceType === "sale" ? "Order" : "Hire"} · {r.confirmedBy === "customer" ? "confirmed by customer" : "issued by staff"}</p>
                  </td>
                  <td className="hidden px-4 py-3 sm:table-cell">
                    <p className="font-medium text-slate-800">{r.customerName}</p>
                    {r.customerEmail ? <p className="text-[11px] text-slate-500">{r.customerEmail}</p> : null}
                  </td>
                  <td className="hidden px-4 py-3 text-slate-600 md:table-cell">{formatDate(r.issuedAt)}</td>
                  <td className="px-4 py-3"><Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge></td>
                  <td className={`px-4 py-3 text-right font-bold ${r.status === "refunded" ? "text-slate-400 line-through" : "text-slate-900"}`}>{money(r.totalCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {viewing ? (
        <Modal
          open
          onClose={() => setViewing(null)}
          title={`Invoice ${viewing.number}`}
          description={`${viewing.sourceType === "sale" ? "Order" : "Hire"} ${viewing.reference} · ${viewing.customerName}`}
          width="max-w-lg"
          footer={
            canRefund && viewing.status !== "refunded" ? (
              <>
                {viewing.status === "refund_requested" ? (
                  <RejectButton onReject={(note) => act(viewing, "reject", { note })} />
                ) : null}
                <button type="button" className={btn.danger} onClick={() => setRefunding(viewing)}>Refund &amp; decline invoice</button>
              </>
            ) : (
              <button type="button" className={btn.outline} onClick={() => setViewing(null)}>Close</button>
            )
          }
        >
          <div className="space-y-4">
            <Badge tone={STATUS[viewing.status].tone}>{STATUS[viewing.status].label}</Badge>
            {viewing.status === "refund_requested" && viewing.refundReason ? (
              <div className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-200">
                <p className="font-semibold">Customer asked for a refund</p>
                <p className="mt-1">“{viewing.refundReason}”</p>
              </div>
            ) : null}
            <table className="w-full text-sm">
              <tbody className="divide-y divide-slate-100">
                {viewing.lines.map((l, i) => (
                  <tr key={i}>
                    <td className="py-2 text-slate-700">{l.quantity} × {l.name}</td>
                    <td className="py-2 text-right font-medium text-slate-900">{money(l.totalCents)}</td>
                  </tr>
                ))}
                {viewing.discountCents ? <tr><td className="py-2 text-slate-500">Discount</td><td className="py-2 text-right text-emerald-600">−{money(viewing.discountCents)}</td></tr> : null}
                {viewing.taxCents ? <tr><td className="py-2 text-slate-500">Tax</td><td className="py-2 text-right">{money(viewing.taxCents)}</td></tr> : null}
                <tr><td className="py-2 font-bold text-slate-900">Total</td><td className="py-2 text-right text-lg font-black text-slate-900">{money(viewing.totalCents)}</td></tr>
              </tbody>
            </table>
            <p className="text-xs text-slate-500">Issued {formatDate(viewing.issuedAt)}{viewing.customerEmail ? ` · emailed to ${viewing.customerEmail}` : ""}</p>
            {viewing.status === "refunded" ? (
              <div className="rounded-xl bg-rose-50 p-3 text-sm text-rose-900 ring-1 ring-rose-200">
                Refunded {money(viewing.refundedCents)} on {viewing.refundedAt ? formatDate(viewing.refundedAt) : "—"}. This invoice is declined.
                {viewing.refundNote ? <p className="mt-1 text-rose-800">Note: {viewing.refundNote}</p> : null}
              </div>
            ) : null}
          </div>
        </Modal>
      ) : null}

      {refunding ? <RefundModal invoice={refunding} money={money} onClose={() => setRefunding(null)} onRefund={async (p) => { await act(refunding, "refund", p); setRefunding(null); }} /> : null}
    </div>
  );
}

function RejectButton({ onReject }: { onReject: (note: string) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className={btn.outline}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await onReject("");
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? <Spinner /> : null}
      Turn down request
    </button>
  );
}

function RefundModal({ invoice, money, onClose, onRefund }: { invoice: InvoiceRow; money: (c: number) => string; onClose: () => void; onRefund: (p: { note: string; amount: string }) => Promise<void> }) {
  const [amount, setAmount] = useState((invoice.totalCents / 100).toFixed(2));
  const [note, setNote] = useState(invoice.refundReason ? `Refund approved: ${invoice.refundReason}`.slice(0, 200) : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Modal
      open
      onClose={onClose}
      title={`Refund ${invoice.number}`}
      description={`Total ${money(invoice.totalCents)}. The invoice becomes declined; a full refund on an order returns the items to stock.`}
      width="max-w-md"
      footer={
        <>
          <button type="button" className={btn.outline} onClick={onClose}>Cancel</button>
          <button
            type="button"
            className={btn.danger}
            disabled={busy}
            onClick={async () => {
              setError(null);
              setBusy(true);
              try {
                await onRefund({ note, amount });
              } catch (e) {
                setError(e instanceof Error ? e.message : "Couldn't refund.");
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? <Spinner /> : null}
            Refund &amp; decline
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Amount to refund"><input className={inputClass} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field label="Note to the customer" hint="optional"><textarea className={`${inputClass} min-h-20`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} /></Field>
        <p className="text-xs text-slate-500">The customer sees this in their account and gets an email.</p>
        {error ? <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">{error}</p> : null}
      </div>
    </Modal>
  );
}
