"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import { formatDate, formatMoney } from "@/lib/format";
import { waDigits, waLink } from "@/lib/whatsapp";
import { btn, inputClass } from "@/components/styles";
import { Card, Field, Modal, Spinner, useToast } from "@/components/ui";

type Aging = { d0_30: number; d31_60: number; d61_90: number; d90: number };
type Debtor = {
  customerId: number | null;
  name: string;
  phone: string | null;
  email: string | null;
  creditLimitCents: number | null;
  owedCents: number;
  openCount: number;
  oldestDate: string;
  oldestAgeDays: number;
  aging: Aging;
  overLimit: boolean;
  lastPaymentAt: string | null;
};
type Data = { debtors: Debtor[]; totals: { owedCents: number; customers: number; aging: Aging; overLimit: number } };

const METHODS = [
  { id: "cash", label: "Cash" },
  { id: "mobile_money", label: "Mobile money" },
  { id: "bank", label: "Bank" },
  { id: "card", label: "Card" },
  { id: "other", label: "Other" },
];

export function CreditClient({ currency, companyName, canReceive }: { currency: string; companyName: string; canReceive: boolean }) {
  const toast = useToast();
  const money = (c: number) => formatMoney(c, currency);
  const [loaded, setLoaded] = useState<{ n: number; data: Data } | null>(null);
  const [reload, setReload] = useState(0);
  const [paying, setPaying] = useState<Debtor | null>(null);
  const [form, setForm] = useState({ amount: "", method: "cash", reference: "" });
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<"all" | "over30" | "over90" | "overLimit">("all");

  useEffect(() => {
    let gone = false;
    api<Data>("/api/credit")
      .then((d) => !gone && setLoaded({ n: reload, data: d }))
      .catch((e: unknown) => !gone && toast.push({ title: "Couldn't load customer credit", description: e instanceof Error ? e.message : undefined, tone: "error" }));
    return () => {
      gone = true;
    };
  }, [reload, toast]);

  async function receive() {
    if (!paying?.customerId) return;
    setBusy(true);
    try {
      const r = await api<{ applied: Array<{ reference: string; amountCents: number }>; owedAfterCents: number }>(`/api/customers/${paying.customerId}/payments`, { method: "POST", body: form });
      toast.push({
        title: `Received ${money(Math.round(Number(form.amount.replace(/,/g, "")) * 100))} from ${paying.name}`,
        description: `Paid: ${r.applied.map((a) => a.reference).join(", ")}. Still owes ${money(r.owedAfterCents)}.`,
        tone: "success",
      });
      setPaying(null);
      setForm({ amount: "", method: "cash", reference: "" });
      setReload((n) => n + 1);
    } catch (e) {
      toast.push({ title: "Couldn't record the payment", description: e instanceof Error ? e.message : undefined, tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  const data = loaded?.data;
  if (!data) return <Spinner />;
  const shown = data.debtors.filter((d) =>
    filter === "over30" ? d.aging.d31_60 + d.aging.d61_90 + d.aging.d90 > 0 : filter === "over90" ? d.aging.d90 > 0 : filter === "overLimit" ? d.overLimit : true,
  );
  const reminder = (d: Debtor) =>
    `Hello ${d.name}, this is ${companyName}. A friendly reminder that your balance with us is ${money(d.owedCents)}. You can pay by cash or MoMo. Thank you!`;

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-[-0.02em] text-slate-900 sm:text-[1.75rem]">Customer credit (ideni)</h1>
        <p className="mt-1 text-sm text-slate-500">Who owes you, how much, and for how long. Payments clear their oldest debts first.</p>
      </header>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Owed to you" value={money(data.totals.owedCents)} sub={`${data.totals.customers} customer(s)`} />
        <Stat label="0–30 days" value={money(data.totals.aging.d0_30)} />
        <Stat label="31–90 days" value={money(data.totals.aging.d31_60 + data.totals.aging.d61_90)} tone={data.totals.aging.d31_60 + data.totals.aging.d61_90 ? "text-amber-700" : ""} />
        <Stat label="Over 90 days" value={money(data.totals.aging.d90)} sub={data.totals.overLimit ? `${data.totals.overLimit} over their limit` : undefined} tone={data.totals.aging.d90 ? "text-rose-700" : ""} />
      </div>

      <div className="flex flex-wrap gap-1.5" role="tablist">
        {(
          [
            ["all", "Everyone who owes"],
            ["over30", "Owed over 30 days"],
            ["over90", "Over 90 days"],
            ["overLimit", "Over their limit"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={filter === id}
            onClick={() => setFilter(id)}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold ring-1 ring-inset ${filter === id ? "bg-indigo-600 text-white ring-indigo-600" : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50"}`}
          >
            {label}
          </button>
        ))}
      </div>

      <Card padded={false}>
        {shown.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-slate-500">{data.debtors.length ? "Nobody in this group." : "Nobody owes you anything. 🎉"}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-sm">
              <thead>
                <tr className="bg-slate-50/60 text-xs font-medium text-slate-500">
                  <th className="px-5 py-3">Customer</th>
                  <th className="px-3 py-3 text-right">Owes</th>
                  <th className="px-3 py-3">Oldest</th>
                  <th className="px-3 py-3 text-right">0–30</th>
                  <th className="px-3 py-3 text-right">31–90</th>
                  <th className="px-3 py-3 text-right">90+</th>
                  <th className="px-3 py-3">Last paid</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {shown.map((d) => {
                  const wa = waDigits(d.phone);
                  return (
                    <tr key={d.customerId ?? "none"} className="align-top">
                      <td className="px-5 py-3">
                        <p className="font-medium text-slate-900">{d.name}</p>
                        <p className="text-xs text-slate-500">
                          {d.openCount} unpaid · {d.phone ?? d.email ?? "no contact"}
                        </p>
                        {d.creditLimitCents !== null ? (
                          <p className={`text-xs ${d.overLimit ? "font-semibold text-rose-700" : "text-slate-500"}`}>
                            Limit {money(d.creditLimitCents)}
                            {d.overLimit ? " · over the limit" : ""}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-3 py-3 text-right text-base font-semibold tabular-nums text-slate-900">{money(d.owedCents)}</td>
                      <td className="px-3 py-3 text-xs text-slate-600">
                        {formatDate(d.oldestDate)}
                        <span className={`block ${d.oldestAgeDays > 90 ? "font-semibold text-rose-700" : d.oldestAgeDays > 30 ? "text-amber-700" : "text-slate-400"}`}>{d.oldestAgeDays === 1 ? "1 day" : `${d.oldestAgeDays} days`}</span>
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">{d.aging.d0_30 ? money(d.aging.d0_30) : "—"}</td>
                      <td className="px-3 py-3 text-right tabular-nums text-amber-700">{d.aging.d31_60 + d.aging.d61_90 ? money(d.aging.d31_60 + d.aging.d61_90) : "—"}</td>
                      <td className="px-3 py-3 text-right font-semibold tabular-nums text-rose-700">{d.aging.d90 ? money(d.aging.d90) : "—"}</td>
                      <td className="px-3 py-3 text-xs text-slate-500">{d.lastPaymentAt ? formatDate(d.lastPaymentAt) : "never"}</td>
                      <td className="px-5 py-3 text-right whitespace-nowrap">
                        {d.customerId ? (
                          <span className="inline-flex flex-wrap justify-end gap-1.5">
                            {canReceive ? (
                              <button type="button" className={btn.primary} onClick={() => { setPaying(d); setForm({ amount: (d.owedCents / 100).toFixed(2), method: "cash", reference: "" }); }}>
                                Receive
                              </button>
                            ) : null}
                            <Link href={`/statement/${d.customerId}`} target="_blank" className={btn.outline}>
                              Statement
                            </Link>
                            {wa ? (
                              <a href={waLink(wa, reminder(d))} target="_blank" rel="noreferrer" className={btn.outline} title="Send a reminder on WhatsApp">
                                Remind
                              </a>
                            ) : null}
                          </span>
                        ) : (
                          <span className="text-xs text-slate-400">Choose a customer on these sales</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal open={Boolean(paying)} onClose={() => setPaying(null)} title={paying ? `Receive from ${paying.name}` : ""}>
        {paying ? (
          <div className="space-y-4">
            <p className="text-sm text-slate-600">
              Owes <span className="font-semibold text-slate-900">{money(paying.owedCents)}</span> on {paying.openCount} unpaid sale(s). The payment clears the oldest first.
            </p>
            <Field label="Amount received">
              <input className={`${inputClass} text-lg tabular-nums`} inputMode="decimal" value={form.amount} onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))} />
            </Field>
            <Field label="Paid with">
              <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-5">
                {METHODS.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setForm((f) => ({ ...f, method: m.id }))}
                    className={`rounded-lg px-2 py-2 text-xs font-semibold ring-1 ring-inset ${form.method === m.id ? "bg-indigo-600 text-white ring-indigo-600" : "bg-white text-slate-700 ring-slate-200"}`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </Field>
            <Field label="Reference" hint="optional, e.g. MoMo ID">
              <input className={inputClass} maxLength={80} value={form.reference} onChange={(e) => setForm((f) => ({ ...f, reference: e.target.value }))} />
            </Field>
            <div className="flex justify-end gap-2">
              <button type="button" className={btn.outline} onClick={() => setPaying(null)}>
                Cancel
              </button>
              <button type="button" className={btn.primary} disabled={busy || !form.amount} onClick={() => void receive()}>
                {busy ? <Spinner /> : null}
                Record payment
              </button>
            </div>
          </div>
        ) : null}
      </Modal>
      <p className="text-xs text-slate-500">Set a customer&apos;s credit limit when you edit them under Customers (owners and admins). 0 means they can&apos;t buy on credit.</p>
    </div>
  );
}

function Stat({ label, value, sub, tone = "" }: { label: string; value: string; sub?: string; tone?: string }) {
  return (
    <Card>
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className={`mt-1.5 text-xl font-semibold tabular-nums text-slate-900 ${tone}`}>{value}</p>
      {sub ? <p className="mt-1 text-xs text-slate-500">{sub}</p> : null}
    </Card>
  );
}
