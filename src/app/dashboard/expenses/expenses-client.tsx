"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import { formatDateTime, formatMoney } from "@/lib/format";
import { EXPENSE_CATEGORIES } from "@/lib/expenses";
import { btn, inputClass } from "@/components/styles";
import { Card, Field, SectionHeader, Spinner, useToast } from "@/components/ui";
import { shrink } from "@/components/image-uploader";

type Row = {
  id: number;
  category: string;
  categoryLabel: string;
  description: string;
  paidTo: string | null;
  amountCents: number;
  method: "cash" | "mobile_money" | "card" | "bank" | "other";
  spentAt: string;
  recordedByName: string | null;
  receiptUrl: string | null;
  closed: boolean;
  voidedAt: string | null;
  voidReason: string | null;
  voidedByName: string | null;
};
type Data = { expenses: Row[]; totalCents: number; count: number; byCategory: Array<{ id: string; label: string; cents: number }> };

const METHODS = [
  { id: "cash", label: "Cash" },
  { id: "mobile_money", label: "Mobile money" },
  { id: "bank", label: "Bank" },
  { id: "card", label: "Card" },
  { id: "other", label: "Other" },
] as const;

function isoDay(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function ExpensesClient({ currency, canRecord, canVoid }: { currency: string; canRecord: boolean; canVoid: boolean }) {
  const toast = useToast();
  const money = (c: number) => formatMoney(c, currency);
  const monthStart = new Date();
  monthStart.setDate(1);
  const [f, setF] = useState({ from: isoDay(monthStart), to: isoDay(new Date()), category: "all", method: "all", q: "", voided: "" });
  const [loaded, setLoaded] = useState<{ query: string; data: Data } | null>(null);
  const [reload, setReload] = useState(0);
  const [form, setForm] = useState({ amount: "", category: "", description: "", paidTo: "", paymentMethod: "cash" });
  const [receipt, setReceipt] = useState<{ dataUrl: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const query = new URLSearchParams(Object.entries(f).filter(([, v]) => v !== "" && v !== "all")).toString();

  useEffect(() => {
    let gone = false;
    const timer = setTimeout(() => {
      api<Data>(`/api/expenses?${query}`)
        .then((d) => !gone && setLoaded({ query: `${query}#${reload}`, data: d }))
        .catch((e: unknown) => !gone && toast.push({ title: "Couldn't load expenses", description: e instanceof Error ? e.message : undefined, tone: "error" }));
    }, 200);
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [query, reload, toast]);
  const data = loaded?.data ?? null;

  async function pickReceipt(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;
    try {
      const small = await shrink(file, 1400);
      setReceipt({ dataUrl: small.dataUrl, name: file.name });
    } catch {
      toast.push({ title: "Couldn't read that photo", tone: "error" });
    }
  }

  async function save() {
    setBusy(true);
    try {
      await api("/api/expenses", { method: "POST", body: { ...form, receipt: receipt?.dataUrl } });
      toast.push({ title: `Expense recorded: ${money(Math.round(Number(form.amount.replace(/,/g, "")) * 100))}`, tone: "success" });
      setForm({ amount: "", category: form.category, description: "", paidTo: "", paymentMethod: form.paymentMethod });
      setReceipt(null);
      setReload((n) => n + 1);
    } catch (e) {
      toast.push({ title: "Couldn't record it", description: e instanceof Error ? e.message : undefined, tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  async function voidRow(row: Row) {
    const reason = window.prompt(`Void ${money(row.amountCents)} (${row.description})? Say why:`, "Entered twice");
    if (!reason) return;
    try {
      await api(`/api/expenses/${row.id}`, { method: "DELETE", body: { reason } });
      toast.push({ title: "Expense voided", tone: "success" });
      setReload((n) => n + 1);
    } catch (e) {
      toast.push({ title: "Couldn't void it", description: e instanceof Error ? e.message : undefined, tone: "error" });
    }
  }

  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm((s) => ({ ...s, [key]: e.target.value }));
  const setFilter = (key: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((s) => ({ ...s, [key]: e.target.value }));

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-[-0.02em] text-slate-900 sm:text-[1.75rem]">Expenses</h1>
        <p className="mt-1 text-sm text-slate-500">Rent, salaries, transport, fuel… Cash expenses come out of the cash expected when you close the day.</p>
      </header>

      <div className="grid gap-6 lg:grid-cols-[1fr_1.6fr]">
        {canRecord ? (
          <Card>
            <SectionHeader title="Record an expense" description="Dated now, when you save it." />
            <div className="mt-4 space-y-4">
              <Field label="Amount paid">
                <input className={`${inputClass} text-lg tabular-nums`} inputMode="decimal" placeholder="0" value={form.amount} onChange={set("amount")} />
              </Field>
              <Field label="What for">
                <select className={inputClass} value={form.category} onChange={set("category")}>
                  <option value="" disabled>
                    Choose…
                  </option>
                  {EXPENSE_CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Details">
                <input className={inputClass} maxLength={240} placeholder="e.g. Moto to deliver INV-1204" value={form.description} onChange={set("description")} />
              </Field>
              <Field label="Paid to" hint="optional">
                <input className={inputClass} maxLength={160} placeholder="Person or company" value={form.paidTo} onChange={set("paidTo")} />
              </Field>
              <Field label="Paid with">
                <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-5">
                  {METHODS.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setForm((s) => ({ ...s, paymentMethod: m.id }))}
                      className={`rounded-lg px-2 py-2 text-xs font-semibold ring-1 ring-inset ${form.paymentMethod === m.id ? "bg-indigo-600 text-white ring-indigo-600" : "bg-white text-slate-700 ring-slate-200 hover:bg-slate-50"}`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </Field>
              <Field label="Receipt photo" hint="optional">
                <input type="file" accept="image/*" capture="environment" className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-sm file:font-medium" onChange={(e) => void pickReceipt(e.target.files)} />
                {receipt ? <span className="mt-1 block text-xs text-emerald-700">✓ {receipt.name}</span> : null}
              </Field>
              <button type="button" className={`${btn.primary} w-full`} disabled={busy || !form.amount || !form.category || !form.description.trim()} onClick={() => void save()}>
                {busy ? <Spinner /> : null}
                Record expense
              </button>
            </div>
          </Card>
        ) : null}

        <div className="space-y-4">
          <Card>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="From">
                <input type="date" className={inputClass} value={f.from} onChange={setFilter("from")} />
              </Field>
              <Field label="To">
                <input type="date" className={inputClass} value={f.to} onChange={setFilter("to")} />
              </Field>
              <Field label="Category">
                <select className={inputClass} value={f.category} onChange={setFilter("category")}>
                  <option value="all">All</option>
                  {EXPENSE_CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Paid with">
                <select className={inputClass} value={f.method} onChange={setFilter("method")}>
                  <option value="all">Any way</option>
                  {METHODS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <input className={`${inputClass} max-w-xs`} placeholder="Search details or paid to" value={f.q} onChange={setFilter("q")} />
              <label className="flex items-center gap-2 text-sm text-slate-600">
                <input type="checkbox" checked={f.voided === "1"} onChange={(e) => setF((s) => ({ ...s, voided: e.target.checked ? "1" : "" }))} />
                Show voided only
              </label>
            </div>
          </Card>

          {data ? (
            <Card>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-sm text-slate-500">
                  {data.count} expense(s) {f.voided ? "voided" : ""}
                </p>
                <p className="text-xl font-semibold tabular-nums text-slate-900">{money(data.totalCents)}</p>
              </div>
              {data.byCategory.length ? (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {data.byCategory.map((c) => (
                    <span key={c.id} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-700">
                      {c.label} · <span className="font-semibold tabular-nums">{money(c.cents)}</span>
                    </span>
                  ))}
                </div>
              ) : null}
            </Card>
          ) : null}

          <Card padded={false}>
            {!data ? (
              <div className="p-8 text-center">
                <Spinner />
              </div>
            ) : data.expenses.length === 0 ? (
              <p className="px-5 py-10 text-center text-sm text-slate-500">No expenses for these dates.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {data.expenses.map((r) => (
                  <li key={r.id} className="flex items-start gap-3 px-5 py-3.5">
                    <div className="min-w-0 flex-1">
                      <p className={`font-medium text-slate-900 ${r.voidedAt ? "line-through" : ""}`}>{r.description}</p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {r.categoryLabel} · {METHODS.find((m) => m.id === r.method)?.label}
                        {r.paidTo ? ` · to ${r.paidTo}` : ""} · {formatDateTime(r.spentAt)}
                        {r.recordedByName ? ` · by ${r.recordedByName}` : ""}
                      </p>
                      {r.voidedAt ? (
                        <p className="mt-0.5 text-xs text-rose-700">
                          Voided by {r.voidedByName}: {r.voidReason}
                        </p>
                      ) : null}
                    </div>
                    <div className="text-right">
                      <p className="font-semibold tabular-nums text-slate-900">{money(r.amountCents)}</p>
                      <p className="mt-0.5 space-x-2 text-xs">
                        {r.receiptUrl ? (
                          <a href={r.receiptUrl} target="_blank" rel="noreferrer" className="font-medium text-indigo-700 hover:underline">
                            Receipt
                          </a>
                        ) : null}
                        {canVoid && !r.voidedAt && !r.closed ? (
                          <button type="button" className="font-medium text-rose-700 hover:underline" onClick={() => void voidRow(r)}>
                            Void
                          </button>
                        ) : null}
                        {r.closed && !r.voidedAt ? <span className="text-slate-400" title="In a closed day">🔒</span> : null}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
