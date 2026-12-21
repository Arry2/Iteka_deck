import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getPageSession } from "@/lib/page-session";
import { statement } from "@/lib/credit";
import { formatDate, formatDateTime, formatMoney } from "@/lib/format";
import { waDigits, waLink } from "@/lib/whatsapp";
import { PrintButton } from "@/app/shop/[slug]/account/invoice/[id]/print-button";
import { companyHeader } from "@/app/reports/report-document";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Customer statement", robots: { index: false } };

/** A customer's account statement (A4): what they bought on account, paid, and still owe. */
export default async function StatementPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getPageSession();
  const orgId = session.org.id;
  if (!orgId) notFound();
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  let data;
  try {
    data = await statement(orgId, id);
  } catch {
    notFound();
  }
  const company = await companyHeader(orgId);
  const money = (c: number) => formatMoney(c, company.currency);
  const c = data.customer;
  const wa = waDigits(c.phone);
  const message = data.owedCents
    ? `Hello ${c.name}, this is ${company.name}. Your balance with us is ${money(data.owedCents)}${data.openDebts.length ? ` (${data.openDebts.map((d) => d.reference).join(", ")})` : ""}. You can pay by cash or MoMo. Thank you!`
    : `Hello ${c.name}, this is ${company.name}. Your account is fully paid. Thank you!`;
  const cell = "px-2 py-1.5 text-right tabular-nums";
  return (
    <main className="min-h-screen bg-slate-100 py-6 print:bg-white print:py-0">
      <style>{"@page { size: A4; margin: 14mm; } @media print { tr { break-inside: avoid; } thead { display: table-header-group; } }"}</style>
      <nav className="mx-auto mb-4 flex max-w-[190mm] flex-wrap items-center justify-between gap-2 px-4 print:hidden" style={{ ["--brand" as string]: "#1d4d3a" }}>
        <Link href="/dashboard/credit" className="text-sm font-medium text-slate-600 hover:text-slate-900">
          ← Customer credit
        </Link>
        <span className="flex gap-2">
          {wa ? (
            <a href={waLink(wa, message)} target="_blank" rel="noreferrer" className="rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-700">
              Send on WhatsApp
            </a>
          ) : null}
          <PrintButton />
        </span>
      </nav>
      <article className="mx-auto w-[190mm] bg-white p-10 text-[12px] text-slate-900 shadow print:w-full print:p-0 print:shadow-none">
        <header className="flex items-start justify-between border-b border-slate-200 pb-4">
          <div>
            <p className="text-lg font-bold">{company.name}</p>
            {company.address ? <p className="text-slate-600">{company.address}</p> : null}
            {company.phone ? <p className="text-slate-600">Tel: {company.phone}</p> : null}
            {company.taxId ? <p className="text-slate-600">TIN: {company.taxId}</p> : null}
          </div>
          <div className="text-right">
            <p className="text-xl font-bold">Statement</p>
            <p className="text-slate-500">{formatDate(new Date())}</p>
          </div>
        </header>
        <section className="mt-4 flex items-start justify-between gap-6">
          <div>
            <p className="text-[10px] font-semibold text-slate-500 uppercase">Customer</p>
            <p className="font-semibold">{c.name}</p>
            {c.company ? <p>{c.company}</p> : null}
            {c.phone ? <p>{c.phone}</p> : null}
            {c.email ? <p>{c.email}</p> : null}
            {c.tin ? <p>TIN: {c.tin}</p> : null}
          </div>
          <div className="rounded-lg border-2 border-slate-900 px-4 py-3 text-right">
            <p className="text-[10px] font-semibold text-slate-500 uppercase">Balance due</p>
            <p className="text-2xl font-bold tabular-nums">{money(data.owedCents)}</p>
            {c.creditLimitCents !== null ? <p className="text-[10px] text-slate-500">Credit limit {money(c.creditLimitCents)}</p> : null}
          </div>
        </section>

        <table className="mt-5 w-full border-collapse">
          <thead>
            <tr className="border-b-2 border-slate-300 text-[10px] text-slate-500 uppercase">
              <th className="px-2 py-1.5 text-left">Date</th>
              <th className="px-2 py-1.5 text-left">Reference</th>
              <th className="px-2 py-1.5 text-left">Details</th>
              <th className={cell}>Charged</th>
              <th className={cell}>Paid</th>
              <th className={cell}>Balance</th>
            </tr>
          </thead>
          <tbody>
            {data.lines.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-2 py-6 text-center text-slate-500">
                  Nothing on this account yet.
                </td>
              </tr>
            ) : (
              data.lines.map((l, i) => (
                <tr key={i} className="border-b border-slate-100">
                  <td className="px-2 py-1.5 whitespace-nowrap">{formatDateTime(l.date)}</td>
                  <td className="px-2 py-1.5 font-medium">{l.reference}</td>
                  <td className="px-2 py-1.5">{l.description}</td>
                  <td className={cell}>{l.chargeCents ? money(l.chargeCents) : ""}</td>
                  <td className={cell}>{l.paymentCents ? money(l.paymentCents) : ""}</td>
                  <td className={`${cell} font-semibold`}>{money(l.balanceCents)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>

        {data.owedCents ? (
          <section className="mt-6 break-inside-avoid">
            <p className="font-bold">How long it has been owed</p>
            <div className="mt-2 grid grid-cols-4 gap-2 text-center">
              {[
                ["0–30 days", data.aging.d0_30],
                ["31–60 days", data.aging.d31_60],
                ["61–90 days", data.aging.d61_90],
                ["Over 90 days", data.aging.d90],
              ].map(([label, cents]) => (
                <div key={label as string} className={`rounded-lg border p-2 ${Number(cents) && label === "Over 90 days" ? "border-rose-300 bg-rose-50" : "border-slate-200"}`}>
                  <p className="text-[10px] text-slate-500">{label}</p>
                  <p className="font-semibold tabular-nums">{money(Number(cents))}</p>
                </div>
              ))}
            </div>
          </section>
        ) : null}
        <p className="mt-6 text-center text-[10px] text-slate-500">Questions about this statement? Contact {company.name}{company.phone ? ` on ${company.phone}` : ""}.</p>
      </article>
    </main>
  );
}
