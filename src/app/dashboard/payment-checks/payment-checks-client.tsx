"use client";

import { UiIcon } from "@/components/icons";
import { useMemo, useState } from "react";
import { formatDateTime, formatMoney } from "@/lib/format";
import { Badge, EmptyState, Field, inputClass, Modal, SearchInput, Spinner, useToast } from "@/components/ui";
import { btn } from "@/components/styles";
import { useCurrency } from "@/components/currency";

export type ProofRow = {
  id: number;
  sourceType: "sale" | "booking";
  sourceId: number;
  payerName: string | null;
  amountCents: number;
  method: string;
  reference: string | null;
  message: string | null;
  status: "pending" | "approved" | "rejected";
  reviewNote: string | null;
  createdAt: string;
  reviewedAt: string | null;
  photoUrl: string | null;
  /** Saved AI reading of the receipt (JSON), if someone already asked for it. */
  aiCheck: string | null;
  source: { reference: string; label: string; totalCents: number; paidCents: number; balanceCents: number; status: string; customerName: string | null } | null;
};

const METHODS: Record<string, string> = { cash: "Cash", mobile_money: "Mobile money", bank: "Bank transfer", card: "Card", other: "Other" };
const STATUS: Record<ProofRow["status"], { label: string; tone: "amber" | "emerald" | "rose" }> = {
  pending: { label: "To check", tone: "amber" },
  approved: { label: "Approved", tone: "emerald" },
  rejected: { label: "Rejected", tone: "rose" },
};

type AiState = { enabled: boolean; included: boolean };

export function PaymentChecksClient({ initial, ai }: { initial: ProofRow[]; ai: AiState }) {
  const currency = useCurrency();
  const money = (c: number) => formatMoney(c, currency);
  const toast = useToast();
  const [rows, setRows] = useState(initial);
  const [filter, setFilter] = useState<"pending" | "all">("pending");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<ProofRow | null>(null);

  const pending = rows.filter((r) => r.status === "pending").length;
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter(
      (r) =>
        (filter === "all" || r.status === "pending") &&
        (!q || [r.payerName ?? "", r.reference ?? "", r.message ?? "", r.source?.reference ?? "", r.source?.customerName ?? ""].some((f) => f.toLowerCase().includes(q))),
    );
  }, [rows, filter, query]);

  async function review(row: ProofRow, action: "approve" | "reject", payload: { amount?: string; note?: string }) {
    const res = await fetch(`/api/payment-proofs/${row.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, ...payload }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error ?? "Couldn't save that.");
    // Refresh so every proof for the same order shows the new balance.
    const list = await fetch("/api/payment-proofs?status=all").then((r) => r.json()).catch(() => null);
    if (list?.proofs) setRows(list.proofs);
    else setRows((all) => all.map((x) => (x.id === row.id ? { ...x, status: action === "approve" ? "approved" : "rejected" } : x)));
    setOpen(null);
    toast.push({
      title: action === "approve" ? "Payment approved" : "Proof rejected",
      description: action === "approve" ? "The amount was added to the order and the customer was told." : "The customer was told why.",
      tone: "success",
    });
  }

  return (
    <div className="space-y-6">
      <header data-reveal>
        <h1 className="text-2xl font-semibold tracking-[-0.02em] text-slate-900 sm:text-[1.75rem]">Payment checks</h1>
        <p className="mt-1.5 max-w-2xl text-sm text-slate-500">
          Customers who paid by mobile money or bank send a receipt photo or paste the confirmation message. Check it against your account, then approve to add it to the order or hire.
        </p>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1.5">
          {(["pending", "all"] as const).map((f) => (
            <button key={f} type="button" onClick={() => setFilter(f)} className={`press rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${filter === f ? "bg-slate-900 text-white" : "bg-white/60 text-slate-600 ring-1 ring-white hover:bg-white"}`}>
              {f === "pending" ? `To check${pending ? ` (${pending})` : ""}` : "All"}
            </button>
          ))}
        </div>
        <SearchInput value={query} onChange={setQuery} placeholder="Search name, reference, transaction…" className="w-full sm:w-72" />
      </div>

      {shown.length === 0 ? (
        <EmptyState
          title={filter === "pending" ? "Nothing to check" : "No proofs yet"}
          description="When a customer sends proof of payment from your website, it shows up here."
        />
      ) : (
        <ul className="stagger grid gap-3 md:grid-cols-2">
          {shown.map((r) => (
            <li key={r.id}>
              <button type="button" onClick={() => setOpen(r)} className="glass press flex w-full gap-3 rounded-xl p-4 text-left transition hover:bg-white/70">
                {r.photoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={r.photoUrl} alt="" className="size-16 shrink-0 rounded-lg object-cover ring-1 ring-slate-200" />
                ) : (
                  <span className="grid size-16 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-500"><UiIcon name="chat" className="size-6" /></span>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <p className="truncate text-sm font-semibold text-slate-900">{r.payerName || r.source?.customerName || "Customer"}</p>
                    <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>
                  </div>
                  <p className="text-xs text-slate-500">
                    {r.sourceType === "sale" ? "Order" : "Hire"} <span className="tabular-nums">{r.source?.reference ?? "—"}</span> · {formatDateTime(r.createdAt)}
                  </p>
                  <p className="mt-1 text-sm">
                    <span className="font-semibold text-slate-900">{money(r.amountCents)}</span>
                    <span className="text-xs text-slate-500"> · {METHODS[r.method] ?? r.method}{r.reference ? ` · ${r.reference}` : ""}</span>
                  </p>
                  {r.source ? (
                    <p className="text-[11px] text-slate-500">
                      Balance now: {money(r.source.balanceCents)} of {money(r.source.totalCents)}
                    </p>
                  ) : null}
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}

      {open ? <ReviewModal row={open} ai={ai} money={money} onClose={() => setOpen(null)} onReview={review} /> : null}
    </div>
  );
}

function ReviewModal({
  row,
  ai,
  money,
  onClose,
  onReview,
}: {
  row: ProofRow;
  ai: AiState;
  money: (c: number) => string;
  onClose: () => void;
  onReview: (row: ProofRow, action: "approve" | "reject", payload: { amount?: string; note?: string }) => Promise<void>;
}) {
  const src = row.source;
  const suggested = src ? Math.min(row.amountCents, Math.max(src.balanceCents, 0)) : row.amountCents;
  const [amount, setAmount] = useState((suggested / 100).toFixed(2));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<"approve" | "reject" | null>(null);
  const [error, setError] = useState("");
  const pending = row.status === "pending";

  async function go(action: "approve" | "reject") {
    setError("");
    if (action === "reject" && !note.trim()) {
      setError("Tell the customer why — e.g. “No payment with this ID reached our account.”");
      return;
    }
    setBusy(action);
    try {
      await onReview(row, action, action === "approve" ? { amount, note: note.trim() || undefined } : { note: note.trim() });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save that.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={`Payment for ${src?.reference ?? "order"}`}
      description={`${row.payerName || src?.customerName || "Customer"} · ${src?.label ?? ""}`}
      width="max-w-lg"
      footer={
        pending ? (
          <>
            <button type="button" className={btn.outline} disabled={!!busy} onClick={() => go("reject")}>
              {busy === "reject" ? <Spinner /> : null}
              Reject
            </button>
            <button type="button" className={btn.primary} disabled={!!busy || !src} onClick={() => go("approve")}>
              {busy === "approve" ? <Spinner /> : null}
              Approve payment
            </button>
          </>
        ) : (
          <button type="button" className={btn.outline} onClick={onClose}>Close</button>
        )
      }
    >
      <div className="space-y-4">
        {src ? (
          <div className="grid grid-cols-3 gap-2 text-center">
            {[
              ["Total", money(src.totalCents)],
              ["Paid", money(src.paidCents)],
              ["Balance", money(src.balanceCents)],
            ].map(([l, v]) => (
              <div key={l} className="rounded-xl bg-white/70 p-2 ring-1 ring-white">
                <p className="text-xs font-medium text-slate-500">{l}</p>
                <p className={`text-sm font-semibold ${l === "Balance" && src.balanceCents > 0 ? "text-amber-600" : "text-slate-900"}`}>{v}</p>
              </div>
            ))}
          </div>
        ) : (
          <p className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">This order or hire no longer exists.</p>
        )}

        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
          <dt className="text-slate-500">Customer says they paid</dt>
          <dd className="font-semibold text-slate-900">{money(row.amountCents)}</dd>
          <dt className="text-slate-500">Method</dt>
          <dd className="text-slate-800">{METHODS[row.method] ?? row.method}</dd>
          <dt className="text-slate-500">Transaction ID</dt>
          <dd className="tabular-nums text-slate-800">{row.reference || "—"}</dd>
          <dt className="text-slate-500">Sent</dt>
          <dd className="text-slate-800">{formatDateTime(row.createdAt)}</dd>
        </dl>

        {row.message ? (
          <div>
            <p className="mb-1 text-xs font-semibold text-slate-500">Pasted message</p>
            <pre className="max-h-40 overflow-auto rounded-xl bg-slate-900/90 p-3 text-xs whitespace-pre-wrap text-slate-100">{row.message}</pre>
          </div>
        ) : null}

        {row.photoUrl ? (
          <a href={row.photoUrl} target="_blank" rel="noreferrer" className="block">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={row.photoUrl} alt="Receipt" className="max-h-80 w-full rounded-xl object-contain ring-1 ring-white" />
            <span className="mt-1 block text-center text-[11px] text-slate-500">Tap to open full size</span>
          </a>
        ) : null}

        {ai.enabled && ai.included && (row.photoUrl || row.message) ? <AiProofCheck row={row} /> : null}

        {pending ? (
          <>
            <Field label="Amount to record" hint="Change it if the money that reached you differs.">
              <input className={inputClass} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </Field>
            <Field label="Note to the customer" hint="Required when rejecting.">
              <input className={inputClass} maxLength={240} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional when approving" />
            </Field>
          </>
        ) : (
          <p className="rounded-xl bg-white/70 p-3 text-sm text-slate-600 ring-1 ring-white">
            {STATUS[row.status].label}
            {row.reviewedAt ? ` on ${formatDateTime(row.reviewedAt)}` : ""}
            {row.reviewNote ? ` — “${row.reviewNote}”` : ""}
          </p>
        )}
        {error ? <p className="text-sm font-medium text-rose-600">{error}</p> : null}
      </div>
    </Modal>
  );
}

type ProofCheck = {
  verdict: "looks_right" | "check_carefully" | "does_not_match" | "unreadable";
  summary: string;
  reading: { amount: string | null; transactionId: string | null; paidAt: string | null; payerName: string | null; paidTo: string | null; status: string | null };
  checks: { label: string; ok: boolean | null; detail: string }[];
  checkedAt: string;
};

const VERDICT: Record<ProofCheck["verdict"], { label: string; box: string }> = {
  looks_right: { label: "Looks right", box: "bg-emerald-50 text-emerald-800 ring-emerald-200" },
  check_carefully: { label: "Check carefully", box: "bg-amber-50 text-amber-800 ring-amber-200" },
  does_not_match: { label: "Doesn't match", box: "bg-rose-50 text-rose-800 ring-rose-200" },
  unreadable: { label: "Couldn't read it", box: "bg-slate-100 text-slate-700 ring-slate-200" },
};

/** "Check with AI": reads the receipt and compares it with the order. Staff still decide. */
function AiProofCheck({ row }: { row: ProofRow }) {
  const [check, setCheck] = useState<ProofCheck | null>(() => {
    try {
      return row.aiCheck ? (JSON.parse(row.aiCheck) as ProofCheck) : null;
    } catch {
      return null;
    }
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run(again: boolean) {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/ai/proof/${row.id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ again }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "The AI couldn't read it.");
      setCheck(data.check as ProofCheck);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The AI couldn't read it.");
    } finally {
      setBusy(false);
    }
  }

  if (!check) {
    return (
      <div className="rounded-xl bg-indigo-50/70 p-3 ring-1 ring-indigo-100">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-slate-700">
            <UiIcon name="spark" className="mr-1 inline size-4 align-[-3px]" />Let AI read the receipt and compare it with this order.
          </p>
          <button type="button" className={btn.outline} disabled={busy} onClick={() => run(false)}>
            {busy ? <Spinner /> : null}
            {busy ? "Reading…" : "Check with AI"}
          </button>
        </div>
        {error ? <p className="mt-2 text-sm font-medium text-rose-600">{error}</p> : null}
      </div>
    );
  }

  const v = VERDICT[check.verdict] ?? VERDICT.check_carefully;
  const read = check.reading;
  return (
    <div className={`space-y-2.5 rounded-xl p-3 ring-1 ${v.box}`}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm font-semibold">
          <UiIcon name="spark" className="mr-1 inline size-4 align-[-3px]" />AI check: {v.label}
        </p>
        <button type="button" className={btn.tiny} disabled={busy} onClick={() => run(true)}>
          {busy ? <Spinner className="size-3" /> : null}
          Read again
        </button>
      </div>
      <p className="text-sm">{check.summary}</p>
      <ul className="space-y-1 text-sm">
        {check.checks.map((c) => (
          <li key={c.label} className="flex gap-2">
            <span aria-hidden className="w-4 shrink-0 text-center font-semibold">
              {c.ok === true ? "✓" : c.ok === false ? "✗" : "?"}
            </span>
            <span>
              <span className="font-semibold">{c.label}:</span> {c.detail}
            </span>
          </li>
        ))}
      </ul>
      {read.paidAt || read.payerName ? (
        <p className="text-xs opacity-80">
          {read.payerName ? `From ${read.payerName}` : ""}
          {read.payerName && read.paidAt ? " · " : ""}
          {read.paidAt ?? ""}
        </p>
      ) : null}
      <p className="text-[11px] opacity-70">AI can be wrong and can&apos;t see your account. Always confirm the money arrived before approving.</p>
      {error ? <p className="text-sm font-medium text-rose-600">{error}</p> : null}
    </div>
  );
}
