"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client";
import { formatDateTime, formatMoney, statusTone } from "@/lib/format";
import { btn, inputClass } from "@/components/styles";
import { Badge, Card, Field, SectionHeader, Spinner, useToast } from "@/components/ui";

type ByMethod = { cash: number; mobile_money: number; card: number; bank: number; other: number };
type Totals = {
  from: string | null;
  to: string;
  salesCount: number;
  grossCents: number;
  discountCents: number;
  taxCents: number;
  refundsCount: number;
  refundsCents: number;
  netSalesCents: number;
  creditCents: number;
  received: ByMethod;
  receivedTotalCents: number;
  hireReceivedCents: number;
  refundedMoney: ByMethod;
  taxBands: Array<{ ratePercent: number; taxableCents: number; taxCents: number; sales: number }>;
  firstReference: string | null;
  lastReference: string | null;
  expensesCents: number;
  expensesCount: number;
  expensesByMethod: ByMethod;
  expensesByCategory: Array<{ id: string; label: string; cents: number }>;
  revenueExTaxCents: number;
  costOfSalesCents: number;
  grossProfitCents: number;
  profitCents: number;
};
type DayData = { totals: Totals; nextNumber: string; lastClosing: { id: number; number: string; closedAt: string; closedByName: string | null } | null; cashExpectedCents: number };
type Closing = { id: number; label: string; businessDay: string; closedAt: string; closedByName: string | null; netSalesCents: number; cashExpectedCents: number; cashCountedCents: number; differenceCents: number; note: string | null };
type ReportRow = { key: string; label: string; salesCount: number; grossCents: number; refundsCents: number; netSalesCents: number; taxCents: number; receivedTotalCents: number; received: ByMethod; creditCents: number; expensesCents: number; profitCents: number; closings: string[]; cashDifferenceCents: number };
type PeriodReport = {
  label: string;
  kind: "month" | "quarter" | "year";
  totals: Totals;
  previousNetSalesCents: number;
  rows: ReportRow[];
  closings: Array<{ id: number; number: string; businessDay: string; closedByName: string | null; netSalesCents: number; differenceCents: number }>;
  cashShortCents: number;
  cashOverCents: number;
  unclosedDays: string[];
  openSalesCount: number;
};
type SaleRow = {
  id: number;
  publicId: string;
  reference: string;
  soldAt: string;
  status: string;
  statusLabel: string;
  method: keyof ByMethod;
  channel: string;
  totalCents: number;
  paidCents: number;
  dueCents: number;
  customerName: string | null;
  soldByName: string | null;
  closed: boolean;
};
type SalesData = {
  sales: SaleRow[];
  total: number;
  shownCents: number;
  summary: Record<"paid" | "waiting" | "part_paid" | "refunded", { count: number; cents: number }>;
  lockedUntil: { at: string; label: string } | null;
};

const METHOD_LABELS: Record<keyof ByMethod, string> = { cash: "Cash", mobile_money: "Mobile money", card: "Card", bank: "Bank", other: "Other" };
const TABS = [
  { id: "today", label: "Today" },
  { id: "z", label: "Z reports" },
  { id: "period", label: "Month · quarter · year" },
  { id: "sales", label: "Sales" },
] as const;
type TabId = (typeof TABS)[number]["id"];

function todayInput() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function ReportsClient({ currency, canManage }: { currency: string; canManage: boolean }) {
  const [tab, setTab] = useState<TabId>("today");
  const money = useCallback((c: number) => formatMoney(c, currency), [currency]);
  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-[-0.02em] text-slate-900 sm:text-[1.75rem]">Day closing & reports</h1>
        <p className="mt-1 text-sm text-slate-500">Count the cash and close the day, then see every day, month, quarter and year.</p>
      </header>
      <nav className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-3" role="tablist">
        {TABS.filter((t) => t.id !== "period" || canManage).map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`rounded-lg px-3.5 py-2 text-sm font-medium transition ${tab === t.id ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"}`}
          >
            {t.label}
          </button>
        ))}
      </nav>
      {tab === "today" ? <TodayTab money={money} onClosed={() => setTab("z")} /> : null}
      {tab === "z" ? <ZTab money={money} /> : null}
      {tab === "period" && canManage ? <PeriodTab money={money} /> : null}
      {tab === "sales" ? <SalesTab money={money} /> : null}
    </div>
  );
}

type Money = (cents: number) => string;

function Line({ label, value, strong = false, tone = "" }: { label: string; value: string; strong?: boolean; tone?: string }) {
  return (
    <div className={`flex justify-between gap-4 py-1.5 text-sm ${strong ? "font-semibold text-slate-900" : "text-slate-600"}`}>
      <span>{label}</span>
      <span className={`tabular-nums ${tone}`}>{value}</span>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Today: X report + close the day                                    */
/* ------------------------------------------------------------------ */

function TodayTab({ money, onClosed }: { money: Money; onClosed: () => void }) {
  const toast = useToast();
  const [data, setData] = useState<DayData | null>(null);
  const [form, setForm] = useState({ openingFloat: "", cashCounted: "", note: "" });
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let gone = false;
    api<DayData>("/api/reports/day")
      .then((d) => !gone && setData(d))
      .catch((e: unknown) => !gone && toast.push({ title: "Couldn't load today", description: e instanceof Error ? e.message : undefined, tone: "error" }));
    return () => {
      gone = true;
    };
  }, [reload, toast]);

  if (!data) return <Spinner />;
  const t = data.totals;
  const float = Math.round((Number(form.openingFloat.replace(/,/g, "")) || 0) * 100);
  const counted = form.cashCounted.trim() === "" ? null : Math.round((Number(form.cashCounted.replace(/,/g, "")) || 0) * 100);
  const expected = data.cashExpectedCents + float;
  const diff = counted === null ? null : counted - expected;

  async function close() {
    if (counted === null) return;
    if (!window.confirm(`Close the day as ${data!.nextNumber}? Sales up to now will be locked: they can only be refunded, not changed.`)) return;
    setBusy(true);
    try {
      const result = await api<{ closing: { id: number; number: string; differenceCents: number } }>("/api/reports/day", { method: "POST", body: form });
      const d = result.closing.differenceCents;
      toast.push({
        title: `Day closed: ${result.closing.number}`,
        description: d === 0 ? "The cash is correct." : d < 0 ? `Cash short by ${money(-d)}.` : `Cash over by ${money(d)}.`,
        tone: d < 0 ? "error" : "success",
      });
      window.open(`/reports/z/${result.closing.id}`, "_blank", "noopener");
      setForm({ openingFloat: "", cashCounted: "", note: "" });
      setReload((n) => n + 1);
      onClosed();
    } catch (e) {
      toast.push({ title: "Couldn't close the day", description: e instanceof Error ? e.message : undefined, tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
      <Card>
        <SectionHeader
          title={`X report · since ${data.lastClosing ? `${data.lastClosing.number} (${formatDateTime(data.lastClosing.closedAt)})` : "the start"}`}
          description="Live numbers for the day so far. Nothing is saved until you close the day."
          action={
            <Link href="/reports/x" target="_blank" className={btn.outline}>
              Print X report
            </Link>
          }
        />
        <div className="mt-4 divide-y divide-slate-100">
          <Line label={`Sales (${t.salesCount}${t.firstReference ? `, ${t.firstReference} to ${t.lastReference}` : ""})`} value={money(t.grossCents)} />
          <Line label={`Refunds (${t.refundsCount})`} value={t.refundsCents ? `−${money(t.refundsCents)}` : money(0)} />
          <Line label="Net sales" value={money(t.netSalesCents)} strong />
          {t.taxBands.map((b) => (
            <Line key={b.ratePercent} label={b.ratePercent ? `Tax ${b.ratePercent}% on ${money(b.taxableCents)}` : `No tax on ${money(b.taxableCents)}`} value={money(b.taxCents)} />
          ))}
          <Line label="Not paid yet (credit)" value={money(t.creditCents)} tone={t.creditCents ? "text-amber-700" : ""} />
        </div>
        <h3 className="mt-5 text-sm font-semibold text-slate-900">Money received</h3>
        <div className="mt-1 divide-y divide-slate-100">
          {(Object.keys(METHOD_LABELS) as Array<keyof ByMethod>)
            .filter((m) => t.received[m] || t.refundedMoney[m] || m === "cash")
            .map((m) => (
              <Line key={m} label={METHOD_LABELS[m] + (t.refundedMoney[m] ? ` (refunded −${money(t.refundedMoney[m])})` : "")} value={money(t.received[m])} />
            ))}
          {t.hireReceivedCents ? <Line label="of which vehicle hire" value={money(t.hireReceivedCents)} /> : null}
          <Line label="Total received" value={money(t.receivedTotalCents)} strong />
        </div>
        {t.expensesCents ? (
          <>
            <h3 className="mt-5 text-sm font-semibold text-slate-900">Expenses paid ({t.expensesCount})</h3>
            <div className="mt-1 divide-y divide-slate-100">
              {(Object.keys(METHOD_LABELS) as Array<keyof ByMethod>)
                .filter((m) => t.expensesByMethod[m])
                .map((m) => (
                  <Line key={m} label={METHOD_LABELS[m]} value={`−${money(t.expensesByMethod[m])}`} />
                ))}
            </div>
          </>
        ) : null}
      </Card>

      <Card>
        <SectionHeader title={`Close the day · ${data.nextNumber}`} description="Count the cash in the drawer. Itekadeck compares it with the cash sales and saves the Z report." />
        <div className="mt-4 space-y-4">
          <Field label="Cash in the drawer at opening" hint="float, optional">
            <input className={`${inputClass} tabular-nums`} inputMode="decimal" placeholder="0" value={form.openingFloat} onChange={(e) => setForm((f) => ({ ...f, openingFloat: e.target.value }))} />
          </Field>
          <Field label="Cash you counted now">
            <input className={`${inputClass} tabular-nums text-lg`} inputMode="decimal" placeholder="0" value={form.cashCounted} onChange={(e) => setForm((f) => ({ ...f, cashCounted: e.target.value }))} />
          </Field>
          <div className="rounded-xl bg-slate-50 px-4 py-3">
            <Line label="Cash expected" value={money(expected)} />
            {diff !== null ? (
              <Line
                label={diff === 0 ? "Difference" : diff < 0 ? "Short" : "Over"}
                value={diff === 0 ? "Correct" : money(Math.abs(diff))}
                strong
                tone={diff === 0 ? "text-emerald-700" : diff < 0 ? "text-rose-700" : "text-amber-700"}
              />
            ) : null}
          </div>
          <Field label="Note" hint="optional, e.g. why cash is short">
            <input className={inputClass} maxLength={400} value={form.note} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} />
          </Field>
          <button type="button" className={`${btn.primary} w-full`} disabled={busy || counted === null} onClick={() => void close()}>
            {busy ? <Spinner /> : null}
            Close the day and print {data.nextNumber}
          </button>
          <p className="text-xs text-slate-500">After closing, these sales can be refunded but not edited or deleted. Refunds and late payments count on the day they happen.</p>
        </div>
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Z reports list                                                      */
/* ------------------------------------------------------------------ */

function ZTab({ money }: { money: Money }) {
  const toast = useToast();
  const [rows, setRows] = useState<Closing[] | null>(null);
  const [range, setRange] = useState({ from: "", to: "" });
  useEffect(() => {
    let gone = false;
    api<{ closings: Closing[] }>("/api/reports/closings?limit=400")
      .then((d) => !gone && setRows(d.closings))
      .catch((e: unknown) => !gone && toast.push({ title: "Couldn't load Z reports", description: e instanceof Error ? e.message : undefined, tone: "error" }));
    return () => {
      gone = true;
    };
  }, [toast]);
  if (!rows) return <Spinner />;
  const shown = rows.filter((r) => (!range.from || r.businessDay >= range.from) && (!range.to || r.businessDay <= range.to));
  return (
    <Card padded={false}>
      <div className="flex flex-wrap items-end gap-3 p-5">
        <SectionHeader title="Z reports" description="Every closed day. They can't be changed." />
        <div className="ml-auto flex gap-3">
          <Field label="From">
            <input type="date" className={inputClass} value={range.from} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} />
          </Field>
          <Field label="To">
            <input type="date" className={inputClass} value={range.to} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} />
          </Field>
        </div>
      </div>
      {shown.length === 0 ? (
        <p className="border-t border-slate-100 px-5 py-10 text-center text-sm text-slate-500">{rows.length ? "No Z reports between these dates." : "No day closed yet. Close your first day in the Today tab."}</p>
      ) : (
        <div className="overflow-x-auto border-t border-slate-100">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead>
              <tr className="bg-slate-50/60 text-xs font-medium text-slate-500">
                <th className="px-5 py-3">Z report</th>
                <th className="px-3 py-3">Closed</th>
                <th className="px-3 py-3">By</th>
                <th className="px-3 py-3 text-right">Net sales</th>
                <th className="px-3 py-3 text-right">Cash expected</th>
                <th className="px-3 py-3 text-right">Counted</th>
                <th className="px-3 py-3 text-right">Difference</th>
                <th className="px-5 py-3 text-right">Print</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shown.map((r) => (
                <tr key={r.id}>
                  <td className="px-5 py-3 font-semibold text-slate-900 tabular-nums">{r.label}</td>
                  <td className="px-3 py-3 text-xs text-slate-500">{formatDateTime(r.closedAt)}</td>
                  <td className="px-3 py-3 text-xs text-slate-600">{r.closedByName ?? "—"}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{money(r.netSalesCents)}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{money(r.cashExpectedCents)}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{money(r.cashCountedCents)}</td>
                  <td className={`px-3 py-3 text-right font-semibold tabular-nums ${r.differenceCents < 0 ? "text-rose-700" : r.differenceCents > 0 ? "text-amber-700" : "text-emerald-700"}`}>
                    {r.differenceCents === 0 ? "Correct" : `${r.differenceCents < 0 ? "Short " : "Over "}${money(Math.abs(r.differenceCents))}`}
                  </td>
                  <td className="px-5 py-3 text-right whitespace-nowrap">
                    <Link href={`/reports/z/${r.id}`} target="_blank" className="text-xs font-semibold text-indigo-700 hover:underline">
                      80 mm
                    </Link>
                    <span className="mx-1.5 text-slate-300">·</span>
                    <Link href={`/reports/z/${r.id}?w=58`} target="_blank" className="text-xs font-semibold text-indigo-700 hover:underline">
                      58 mm
                    </Link>
                    <span className="mx-1.5 text-slate-300">·</span>
                    <Link href={`/reports/z/${r.id}?size=a4`} target="_blank" className="text-xs font-semibold text-indigo-700 hover:underline">
                      A4
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Month / quarter / year                                              */
/* ------------------------------------------------------------------ */

function PeriodTab({ money }: { money: Money }) {
  const toast = useToast();
  const now = new Date();
  const [sel, setSel] = useState({ period: "month", year: String(now.getFullYear()), month: String(now.getMonth() + 1), quarter: String(Math.ceil((now.getMonth() + 1) / 3)) });
  const [loaded, setLoaded] = useState<{ query: string; report: PeriodReport } | null>(null);
  const query = new URLSearchParams({ period: sel.period, year: sel.year, ...(sel.period === "month" ? { month: sel.month } : sel.period === "quarter" ? { quarter: sel.quarter } : {}) }).toString();

  useEffect(() => {
    let gone = false;
    api<{ report: PeriodReport }>(`/api/reports/summary?${query}`)
      .then((d) => !gone && setLoaded({ query, report: d.report }))
      .catch((e: unknown) => !gone && toast.push({ title: "Couldn't load the report", description: e instanceof Error ? e.message : undefined, tone: "error" }));
    return () => {
      gone = true;
    };
  }, [query, toast]);

  const report = loaded?.report ?? null;
  const loading = loaded?.query !== query;
  const years = Array.from({ length: 6 }, (_, i) => String(now.getFullYear() - i));
  const t = report?.totals;
  const change = report && report.previousNetSalesCents ? Math.round(((report.totals.netSalesCents - report.previousNetSalesCents) / report.previousNetSalesCents) * 100) : null;

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Report">
            <select className={inputClass} value={sel.period} onChange={(e) => setSel((s) => ({ ...s, period: e.target.value }))}>
              <option value="month">Month</option>
              <option value="quarter">Quarter (VAT)</option>
              <option value="year">Year</option>
            </select>
          </Field>
          {sel.period === "month" ? (
            <Field label="Month">
              <select className={inputClass} value={sel.month} onChange={(e) => setSel((s) => ({ ...s, month: e.target.value }))}>
                {["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"].map((m, i) => (
                  <option key={m} value={String(i + 1)}>
                    {m}
                  </option>
                ))}
              </select>
            </Field>
          ) : null}
          {sel.period === "quarter" ? (
            <Field label="Quarter">
              <select className={inputClass} value={sel.quarter} onChange={(e) => setSel((s) => ({ ...s, quarter: e.target.value }))}>
                <option value="1">Q1 · Jan–Mar</option>
                <option value="2">Q2 · Apr–Jun</option>
                <option value="3">Q3 · Jul–Sep</option>
                <option value="4">Q4 · Oct–Dec</option>
              </select>
            </Field>
          ) : null}
          <Field label="Year">
            <select className={inputClass} value={sel.year} onChange={(e) => setSel((s) => ({ ...s, year: e.target.value }))}>
              {years.map((y) => (
                <option key={y}>{y}</option>
              ))}
            </select>
          </Field>
          <div className="ml-auto flex gap-2">
            <a href={`/api/reports/summary?${query}&format=csv`} className={btn.outline}>
              Download Excel
            </a>
            <Link href={`/reports/period?${query}`} target="_blank" className={btn.outline}>
              Print
            </Link>
          </div>
        </div>
      </Card>

      {!report || !t ? (
        <Spinner />
      ) : (
        <>
          <div className={`grid gap-4 sm:grid-cols-2 lg:grid-cols-4 ${loading ? "opacity-60" : ""}`}>
            <Stat label={`Net sales · ${report.label}`} value={money(t.netSalesCents)} sub={change === null ? "" : `${change >= 0 ? "+" : ""}${change}% vs previous`} />
            <Stat label="Money received" value={money(t.receivedTotalCents)} sub={`Cash ${money(t.received.cash)} · MoMo ${money(t.received.mobile_money)}`} />
            <Stat
              label="Profit"
              value={money(t.profitCents)}
              sub={`after ${money(t.expensesCents)} expenses`}
              tone={t.profitCents < 0 ? "text-rose-700" : "text-emerald-700"}
            />
            <Stat
              label="Cash short / over"
              value={money(report.cashShortCents + report.cashOverCents)}
              sub={`Short ${money(-report.cashShortCents)} · over ${money(report.cashOverCents)}`}
              tone={report.cashShortCents < 0 ? "text-rose-700" : ""}
            />
          </div>
          {report.unclosedDays.length || report.openSalesCount ? (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              {report.unclosedDays.length
                ? `Days with sales but no Z report: ${report.unclosedDays.slice(0, 10).join(", ")}${report.unclosedDays.length > 10 ? ` and ${report.unclosedDays.length - 10} more` : ""}. `
                : ""}
              {report.openSalesCount ? `${report.openSalesCount} sale(s) aren't in a closed day yet.` : ""}
            </p>
          ) : null}
          <Card padded={false}>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1080px] text-left text-sm [&_td]:whitespace-nowrap">
                <thead>
                  <tr className="bg-slate-50/60 text-xs font-medium text-slate-500">
                    <th className="px-5 py-3">{report.kind === "month" ? "Day" : "Month"}</th>
                    <th className="px-3 py-3 text-right">Sales</th>
                    <th className="px-3 py-3 text-right">Refunds</th>
                    <th className="px-3 py-3 text-right">Net sales</th>
                    <th className="px-3 py-3 text-right">Tax</th>
                    <th className="px-3 py-3 text-right">Cash</th>
                    <th className="px-3 py-3 text-right">MoMo</th>
                    <th className="px-3 py-3 text-right">Card / bank</th>
                    <th className="px-3 py-3 text-right">Still owed</th>
                    <th className="px-3 py-3 text-right">Expenses</th>
                    <th className="px-3 py-3 text-right">Profit</th>
                    <th className="px-5 py-3">Z reports</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.rows.map((r) => (
                    <tr key={r.key} className={r.salesCount === 0 && !r.receivedTotalCents ? "text-slate-400" : ""}>
                      <td className="px-5 py-2.5 whitespace-nowrap">{r.label}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{r.salesCount}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{r.refundsCents ? `−${money(r.refundsCents)}` : "—"}</td>
                      <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{money(r.netSalesCents)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{money(r.taxCents)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{money(r.received.cash)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{money(r.received.mobile_money)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{money(r.received.card + r.received.bank + r.received.other)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{r.creditCents ? money(r.creditCents) : "—"}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{r.expensesCents ? `−${money(r.expensesCents)}` : "—"}</td>
                      <td className={`px-3 py-2.5 text-right tabular-nums ${r.profitCents < 0 ? "text-rose-700" : ""}`}>{money(r.profitCents)}</td>
                      <td className="px-5 py-2.5 text-xs">
                        {r.closings.length ? r.closings.join(", ") : "—"}
                        {r.cashDifferenceCents ? (
                          <span className={`ml-1.5 font-semibold ${r.cashDifferenceCents < 0 ? "text-rose-700" : "text-amber-700"}`}>
                            {r.cashDifferenceCents < 0 ? "short" : "over"} {money(Math.abs(r.cashDifferenceCents))}
                          </span>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-200 font-semibold text-slate-900">
                    <td className="px-5 py-3">Total</td>
                    <td className="px-3 py-3 text-right tabular-nums">{t.salesCount}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{t.refundsCents ? `−${money(t.refundsCents)}` : "—"}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{money(t.netSalesCents)}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{money(t.taxCents)}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{money(t.received.cash)}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{money(t.received.mobile_money)}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{money(t.received.card + t.received.bank + t.received.other)}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{money(t.creditCents)}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{t.expensesCents ? `−${money(t.expensesCents)}` : "—"}</td>
                    <td className={`px-3 py-3 text-right tabular-nums ${t.profitCents < 0 ? "text-rose-700" : ""}`}>{money(t.profitCents)}</td>
                    <td className="px-5 py-3 text-xs">{report.closings.length} closed</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </Card>
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <SectionHeader title="Profit and loss" description="Sales without VAT, less what the goods cost you, less expenses." />
              <div className="mt-3 divide-y divide-slate-100">
                <Line label="Sales without tax" value={money(t.revenueExTaxCents)} />
                <Line label="Cost of goods sold" value={`−${money(t.costOfSalesCents)}`} />
                <Line label="Gross profit" value={money(t.grossProfitCents)} strong />
                <Line label={`Expenses (${t.expensesCount})`} value={`−${money(t.expensesCents)}`} />
                <Line label="Profit" value={money(t.profitCents)} strong tone={t.profitCents < 0 ? "text-rose-700" : "text-emerald-700"} />
              </div>
              <p className="mt-3 text-xs text-slate-500">Before income tax. Cost of goods comes from each product&apos;s cost price.</p>
            </Card>
            <Card>
              <SectionHeader title="Expenses by category" description="Where the money went." />
              {t.expensesByCategory.length === 0 ? (
                <p className="mt-4 text-sm text-slate-500">No expenses in this period.</p>
              ) : (
                <div className="mt-3 space-y-2">
                  {t.expensesByCategory.map((c) => (
                    <div key={c.id}>
                      <div className="flex justify-between text-sm">
                        <span className="text-slate-700">{c.label}</span>
                        <span className="font-semibold tabular-nums text-slate-900">{money(c.cents)}</span>
                      </div>
                      <div className="mt-1 h-1.5 rounded-full bg-slate-100">
                        <div className="h-1.5 rounded-full bg-indigo-500" style={{ width: `${Math.max(2, Math.round((c.cents / t.expensesCents) * 100))}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
          <Card>
            <SectionHeader title="Tax by rate" description="For your VAT declaration. Check it against your EBM reports before you declare." />
            <table className="mt-3 w-full text-sm">
              <thead>
                <tr className="text-xs text-slate-500">
                  <th className="py-2 text-left">Rate</th>
                  <th className="py-2 text-right">Sales</th>
                  <th className="py-2 text-right">Taxable amount</th>
                  <th className="py-2 text-right">Tax</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {t.taxBands.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-3 text-center text-slate-400">
                      No sales in this period.
                    </td>
                  </tr>
                ) : (
                  t.taxBands.map((b) => (
                    <tr key={b.ratePercent}>
                      <td className="py-2">{b.ratePercent ? `${b.ratePercent}%` : "No tax (0%)"}</td>
                      <td className="py-2 text-right tabular-nums">{b.sales}</td>
                      <td className="py-2 text-right tabular-nums">{money(b.taxableCents)}</td>
                      <td className="py-2 text-right font-semibold tabular-nums">{money(b.taxCents)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </Card>
        </>
      )}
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

/* ------------------------------------------------------------------ */
/* Sales search: dates + status + method + sort                       */
/* ------------------------------------------------------------------ */

const SALE_STATUSES = [
  { id: "all", label: "All" },
  { id: "paid", label: "Paid" },
  { id: "waiting", label: "Waiting" },
  { id: "part_paid", label: "Part-paid" },
  { id: "refunded", label: "Refunded" },
] as const;

function SalesTab({ money }: { money: Money }) {
  const toast = useToast();
  const [f, setF] = useState({ from: todayInput(), to: todayInput(), status: "all", method: "all", q: "", sort: "newest" });
  const [loaded, setLoaded] = useState<{ query: string; data: SalesData } | null>(null);
  const query = new URLSearchParams(Object.entries(f).filter(([, v]) => v !== "" && v !== "all")).toString();

  useEffect(() => {
    let gone = false;
    const timer = setTimeout(() => {
      api<SalesData>(`/api/reports/sales?${query}`)
        .then((d) => !gone && setLoaded({ query, data: d }))
        .catch((e: unknown) => !gone && toast.push({ title: "Couldn't search sales", description: e instanceof Error ? e.message : undefined, tone: "error" }));
    }, 250);
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [query, toast]);

  const data = loaded?.data ?? null;
  const loading = loaded?.query !== query;
  const set = (key: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((s) => ({ ...s, [key]: e.target.value }));
  const quick = (days: number) => {
    const end = new Date();
    const start = new Date();
    start.setDate(start.getDate() - days);
    const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    setF((s) => ({ ...s, from: iso(start), to: iso(end) }));
  };

  return (
    <div className="space-y-4">
      <Card>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <Field label="From">
            <input type="date" className={inputClass} value={f.from} onChange={set("from")} />
          </Field>
          <Field label="To">
            <input type="date" className={inputClass} value={f.to} onChange={set("to")} />
          </Field>
          <Field label="Paid by">
            <select className={inputClass} value={f.method} onChange={set("method")}>
              <option value="all">Any way</option>
              {(Object.keys(METHOD_LABELS) as Array<keyof ByMethod>).map((m) => (
                <option key={m} value={m}>
                  {METHOD_LABELS[m]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Sort">
            <select className={inputClass} value={f.sort} onChange={set("sort")}>
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="amount">Biggest amount</option>
              <option value="amount_low">Smallest amount</option>
            </select>
          </Field>
          <Field label="Search">
            <input className={inputClass} placeholder="Sale number or customer" value={f.q} onChange={set("q")} />
          </Field>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs text-slate-500">Dates:</span>
          {[
            { label: "Today", days: 0 },
            { label: "7 days", days: 6 },
            { label: "30 days", days: 29 },
          ].map((q) => (
            <button key={q.label} type="button" className="rounded-full px-2.5 py-1 text-xs font-medium text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50" onClick={() => quick(q.days)}>
              {q.label}
            </button>
          ))}
          <button type="button" className="rounded-full px-2.5 py-1 text-xs font-medium text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50" onClick={() => setF((s) => ({ ...s, from: "", to: "" }))}>
            All time
          </button>
        </div>
      </Card>

      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Status">
        {SALE_STATUSES.map((s) => {
          const sum = s.id === "all" ? null : data?.summary[s.id];
          return (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={f.status === s.id}
              onClick={() => setF((x) => ({ ...x, status: s.id }))}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold ring-1 ring-inset transition ${f.status === s.id ? "bg-indigo-600 text-white ring-indigo-600" : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50"}`}
            >
              {s.label}
              {sum ? ` · ${sum.count} · ${money(sum.cents)}` : ""}
            </button>
          );
        })}
      </div>

      <Card padded={false}>
        {!data ? (
          <div className="p-8 text-center">
            <Spinner />
          </div>
        ) : data.sales.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-slate-500">No sales match. Try other dates or another status.</p>
        ) : (
          <div className={`overflow-x-auto ${loading ? "opacity-60" : ""}`}>
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead>
                <tr className="bg-slate-50/60 text-xs font-medium text-slate-500">
                  <th className="px-5 py-3">Sale</th>
                  <th className="px-3 py-3">Date</th>
                  <th className="px-3 py-3">Customer</th>
                  <th className="px-3 py-3">Paid by</th>
                  <th className="px-3 py-3 text-right">Total</th>
                  <th className="px-3 py-3 text-right">Still owed</th>
                  <th className="px-5 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.sales.map((r) => (
                  <tr key={r.id}>
                    <td className="px-5 py-2.5">
                      <Link href={`/invoice/${r.publicId}`} className="font-semibold text-indigo-700 tabular-nums hover:underline">
                        {r.reference}
                      </Link>
                      {r.channel === "online" ? <Badge tone="sky" className="ml-1.5">online</Badge> : null}
                    </td>
                    <td className="px-3 py-2.5 text-xs text-slate-500">{formatDateTime(r.soldAt)}</td>
                    <td className="px-3 py-2.5 text-slate-700">{r.customerName ?? "Walk-in"}</td>
                    <td className="px-3 py-2.5 text-xs text-slate-600">{METHOD_LABELS[r.method]}</td>
                    <td className={`px-3 py-2.5 text-right font-semibold tabular-nums ${r.status === "refunded" ? "text-slate-400 line-through" : "text-slate-900"}`}>{money(r.totalCents)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{r.dueCents ? <span className="text-amber-700">{money(r.dueCents)}</span> : "—"}</td>
                    <td className="px-5 py-2.5">
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${statusTone(r.status === "pending" && r.paidCents > 0 ? "partial" : r.status)}`}>{r.statusLabel}</span>
                      {r.closed ? <span className="ml-1.5 text-[11px] text-slate-400" title="In a closed day: can be refunded, not edited">🔒</span> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
              {data.total > data.sales.length ? `Showing the first ${data.sales.length} of ${data.total}. ` : `${data.total} sale(s). `}
              Total (without refunds): <span className="font-semibold text-slate-700">{money(data.shownCents)}</span>
              {data.lockedUntil ? ` · closed up to ${data.lockedUntil.label}` : ""}
            </p>
          </div>
        )}
      </Card>
    </div>
  );
}
