"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import { centsToInput, formatDateTime, formatMoney } from "@/lib/format";
import { btn, inputClass } from "@/components/styles";
import { Field, Modal, Spinner, useToast } from "@/components/ui";

type Payment = { id: number; amountCents: number; method: string; reference: string | null; note: string | null; proofId: number | null; createdAt: string };
const METHODS: Array<[string, string]> = [
  ["cash", "Cash"],
  ["mobile_money", "Mobile money"],
  ["bank", "Bank transfer"],
  ["card", "Card"],
  ["other", "Other"],
];
const label = (m: string) => METHODS.find(([k]) => k === m)?.[1] ?? m;

/**
 * Staff: record money received for an order or a hire. Shows total, paid and
 * balance, and every payment so far. Part payments are fine: the customer is
 * told the balance and reminded until it's paid.
 */
export function RecordPaymentModal({
  sourceType,
  sourceId,
  reference,
  totalCents,
  paidCents,
  currency,
  onClose,
  onRecorded,
}: {
  sourceType: "sale" | "booking";
  sourceId: number;
  reference: string;
  totalCents: number;
  paidCents: number;
  currency: string;
  onClose: () => void;
  onRecorded: (result: { paidCents: number; balanceCents: number; state: string }) => void;
}) {
  const toast = useToast();
  const balance = Math.max(0, totalCents - paidCents);
  const [amount, setAmount] = useState(centsToInput(balance));
  const [method, setMethod] = useState("cash");
  const [reference2, setReference2] = useState("");
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<Payment[] | null>(null);
  const money = (c: number) => formatMoney(c, currency);

  useEffect(() => {
    let alive = true;
    api<{ payments: Payment[] }>(`/api/payments?sourceType=${sourceType}&sourceId=${sourceId}`)
      .then((r) => alive && setHistory(r.payments))
      .catch(() => alive && setHistory([]));
    return () => {
      alive = false;
    };
  }, [sourceType, sourceId]);

  async function save() {
    setBusy(true);
    try {
      const result = await api<{ paidCents: number; balanceCents: number; state: string }>("/api/payments", {
        method: "POST",
        body: { sourceType, sourceId, amount, method, reference: reference2 },
      });
      toast.push({
        title: result.balanceCents > 0 ? `Payment recorded — ${money(result.balanceCents)} still due` : `${reference} is paid in full`,
        description: result.balanceCents > 0 ? "The customer was told the balance and will be reminded." : undefined,
        tone: "success",
      });
      onRecorded(result);
    } catch (e) {
      toast.push({ title: "Couldn't record the payment", description: e instanceof Error ? e.message : undefined, tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={`Payment · ${reference}`}
      footer={
        <>
          <button type="button" className={btn.outline} onClick={onClose}>
            Close
          </button>
          {balance > 0 ? (
            <button type="button" className={btn.accent} onClick={() => void save()} disabled={busy}>
              {busy ? <Spinner /> : null}
              Record payment
            </button>
          ) : null}
        </>
      }
    >
      <div className="grid grid-cols-3 gap-2 text-center">
        {[
          ["Total", money(totalCents), "text-slate-900"],
          ["Paid", money(paidCents), "text-emerald-700"],
          ["Balance", money(balance), balance > 0 ? "text-amber-700" : "text-emerald-700"],
        ].map(([k, v, tone]) => (
          <div key={k} className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-100">
            <p className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase">{k}</p>
            <p className={`mt-1 font-mono text-sm font-bold ${tone}`}>{v}</p>
          </div>
        ))}
      </div>
      {balance > 0 ? (
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <Field label="Amount received now" hint="part payments are fine">
            <input className={inputClass} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />
          </Field>
          <Field label="Method">
            <select className={inputClass} value={method} onChange={(e) => setMethod(e.target.value)}>
              {METHODS.map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Transaction ID" hint="optional" className="sm:col-span-2">
            <input className={inputClass} value={reference2} maxLength={80} onChange={(e) => setReference2(e.target.value)} placeholder="MoMo / bank reference" />
          </Field>
        </div>
      ) : (
        <p className="mt-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">Paid in full — nothing more to record.</p>
      )}
      <div className="mt-5">
        <p className="text-xs font-bold tracking-wide text-slate-500 uppercase">Payments so far</p>
        {history === null ? (
          <div className="py-3"><Spinner /></div>
        ) : history.length === 0 ? (
          <p className="mt-1 text-sm text-slate-500">None recorded yet.</p>
        ) : (
          <ul className="mt-2 divide-y divide-slate-100 text-sm">
            {history.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 py-2">
                <span className="text-slate-600">
                  {formatDateTime(p.createdAt)} · {label(p.method)}
                  {p.reference ? ` · ${p.reference}` : ""}
                  {p.proofId ? " · from customer's proof" : ""}
                </span>
                <span className="font-mono font-semibold text-slate-900">{money(p.amountCents)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}
