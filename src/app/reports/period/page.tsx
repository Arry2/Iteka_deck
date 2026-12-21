import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getPageSession } from "@/lib/page-session";
import { buildReport, parsePeriod } from "@/lib/day-close";
import { formatDateTime, formatMoney } from "@/lib/format";
import { PrintButton } from "@/app/shop/[slug]/account/invoice/[id]/print-button";
import { companyHeader } from "../report-document";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Sales report", robots: { index: false } };

/** Month / quarter / year report on A4 (owners and admins). */
export default async function PeriodReportPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const session = await getPageSession();
  const orgId = session.org.id;
  if (!orgId) notFound();
  if (!["owner", "admin"].includes(session.org.role) && session.user.role !== "owner") redirect("/dashboard/reports");
  let period;
  try {
    period = parsePeriod(await searchParams);
  } catch {
    notFound();
  }
  const [report, company] = await Promise.all([buildReport(orgId, period), companyHeader(orgId)]);
  const money = (c: number) => formatMoney(c, company.currency);
  const t = report.totals;
  const change = report.previousNetSalesCents ? Math.round(((t.netSalesCents - report.previousNetSalesCents) / report.previousNetSalesCents) * 100) : null;
  const cell = "px-2 py-1.5 text-right tabular-nums";
  return (
    <main className="min-h-screen bg-slate-100 py-6 print:bg-white print:py-0">
      <style>{"@page { size: A4; margin: 12mm; } @media print { tr { break-inside: avoid; } thead { display: table-header-group; } }"}</style>
      <nav className="mx-auto mb-4 flex max-w-[200mm] items-center justify-between px-4 print:hidden" style={{ ["--brand" as string]: "#1d4d3a" }}>
        <Link href="/dashboard/reports" className="text-sm font-medium text-slate-600 hover:text-slate-900">
          ← Reports
        </Link>
        <PrintButton />
      </nav>
      <article className="mx-auto w-[200mm] bg-white p-10 text-[11.5px] text-slate-900 shadow print:w-full print:p-0 print:shadow-none">
        <header className="flex items-start justify-between border-b border-slate-200 pb-4">
          <div>
            <p className="text-lg font-bold">{company.name}</p>
            {company.address ? <p className="text-slate-600">{company.address}</p> : null}
            {company.taxId ? <p className="text-slate-600">TIN: {company.taxId}</p> : null}
          </div>
          <div className="text-right">
            <p className="text-xl font-bold">Sales report</p>
            <p className="font-semibold">{report.label}</p>
            <p className="text-slate-500">Printed {formatDateTime(new Date())}</p>
          </div>
        </header>

        <section className="mt-5 grid grid-cols-4 gap-3">
          {[
            ["Net sales", money(t.netSalesCents), change === null ? "" : `${change >= 0 ? "+" : ""}${change}% vs previous`],
            ["Money received", money(t.receivedTotalCents), `${t.salesCount} sales · ${t.refundsCount} refunds`],
            ["Profit", money(t.profitCents), `after ${money(t.expensesCents)} expenses`],
            ["Cash short / over", money(report.cashShortCents + report.cashOverCents), `${report.closings.length} Z reports`],
          ].map(([label, value, sub]) => (
            <div key={label} className="rounded-lg border border-slate-200 p-3">
              <p className="text-[10px] font-semibold text-slate-500 uppercase">{label}</p>
              <p className="mt-1 text-base font-bold tabular-nums">{value}</p>
              {sub ? <p className="text-[10px] text-slate-500">{sub}</p> : null}
            </div>
          ))}
        </section>
        {report.unclosedDays.length ? (
          <p className="mt-3 text-amber-800">
            Days with sales but no Z report: {report.unclosedDays.slice(0, 15).join(", ")}
            {report.unclosedDays.length > 15 ? ` and ${report.unclosedDays.length - 15} more` : ""}
          </p>
        ) : null}

        <table className="mt-5 w-full border-collapse">
          <thead>
            <tr className="border-b-2 border-slate-300 text-[10px] text-slate-500 uppercase">
              <th className="px-2 py-1.5 text-left">{report.kind === "month" ? "Day" : "Month"}</th>
              <th className={cell}>Sales</th>
              <th className={cell}>Refunds</th>
              <th className={cell}>Net sales</th>
              <th className={cell}>Tax</th>
              <th className={cell}>Cash</th>
              <th className={cell}>MoMo</th>
              <th className={cell}>Card/bank</th>
              <th className={cell}>Owed</th>
              <th className="px-2 py-1.5 text-left">Z</th>
            </tr>
          </thead>
          <tbody>
            {report.rows.map((r) => (
              <tr key={r.key} className="border-b border-slate-100">
                <td className="px-2 py-1.5 whitespace-nowrap">{r.label}</td>
                <td className={cell}>{r.salesCount || "—"}</td>
                <td className={cell}>{r.refundsCents ? `−${money(r.refundsCents)}` : "—"}</td>
                <td className={`${cell} font-semibold`}>{money(r.netSalesCents)}</td>
                <td className={cell}>{money(r.taxCents)}</td>
                <td className={cell}>{money(r.received.cash)}</td>
                <td className={cell}>{money(r.received.mobile_money)}</td>
                <td className={cell}>{money(r.received.card + r.received.bank + r.received.other)}</td>
                <td className={cell}>{r.creditCents ? money(r.creditCents) : "—"}</td>
                <td className="px-2 py-1.5 text-[10px]">
                  {r.closings.join(" ")}
                  {r.cashDifferenceCents ? ` (${r.cashDifferenceCents < 0 ? "short" : "over"} ${money(Math.abs(r.cashDifferenceCents))})` : ""}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-slate-300 font-bold">
              <td className="px-2 py-2">Total</td>
              <td className={cell}>{t.salesCount}</td>
              <td className={cell}>{t.refundsCents ? `−${money(t.refundsCents)}` : "—"}</td>
              <td className={cell}>{money(t.netSalesCents)}</td>
              <td className={cell}>{money(t.taxCents)}</td>
              <td className={cell}>{money(t.received.cash)}</td>
              <td className={cell}>{money(t.received.mobile_money)}</td>
              <td className={cell}>{money(t.received.card + t.received.bank + t.received.other)}</td>
              <td className={cell}>{money(t.creditCents)}</td>
              <td />
            </tr>
          </tfoot>
        </table>

        <section className="mt-6 grid grid-cols-2 gap-8 break-inside-avoid">
          <div>
            <p className="font-bold">Profit and loss</p>
            <table className="mt-1 w-full border-collapse">
              <tbody>
                {[
                  ["Sales without tax", money(t.revenueExTaxCents)],
                  ["Cost of goods sold", `−${money(t.costOfSalesCents)}`],
                  ["Gross profit", money(t.grossProfitCents)],
                  [`Expenses (${t.expensesCount})`, `−${money(t.expensesCents)}`],
                  ["Profit (before income tax)", money(t.profitCents)],
                ].map(([label, value], i) => (
                  <tr key={label} className={`border-b border-slate-100 ${i === 2 || i === 4 ? "font-bold" : ""}`}>
                    <td className="px-2 py-1">{label}</td>
                    <td className={cell}>{value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div>
            <p className="font-bold">Expenses by category</p>
            <table className="mt-1 w-full border-collapse">
              <tbody>
                {t.expensesByCategory.length === 0 ? (
                  <tr>
                    <td className="px-2 py-1 text-slate-500">None</td>
                  </tr>
                ) : (
                  t.expensesByCategory.map((c) => (
                    <tr key={c.id} className="border-b border-slate-100">
                      <td className="px-2 py-1">{c.label}</td>
                      <td className={cell}>{money(c.cents)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="mt-6 break-inside-avoid">
          <p className="font-bold">Tax by rate</p>
          <table className="mt-1 w-1/2 border-collapse">
            <tbody>
              {t.taxBands.map((b) => (
                <tr key={b.ratePercent} className="border-b border-slate-100">
                  <td className="px-2 py-1">{b.ratePercent ? `${b.ratePercent}%` : "0%"}</td>
                  <td className={cell}>{b.sales} sales</td>
                  <td className={cell}>{money(b.taxableCents)}</td>
                  <td className={`${cell} font-semibold`}>{money(b.taxCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-[10px] text-slate-500">Check these figures against your EBM reports before declaring VAT. Itekadeck reports are not tax receipts.</p>
        </section>
      </article>
    </main>
  );
}
