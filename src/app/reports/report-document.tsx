import Link from "next/link";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { settings } from "@/db/schema";
import { formatDateTime, formatMoney } from "@/lib/format";
import type { PeriodTotals } from "@/lib/day-close";
import { ThermalPageSize } from "@/components/thermal-page-size";
import { PrintButton } from "@/app/shop/[slug]/account/invoice/[id]/print-button";

export type PaperSize = "80" | "58" | "a4";
export function paperFrom(params: { w?: string; size?: string }): PaperSize {
  return params.size === "a4" ? "a4" : params.w === "58" ? "58" : "80";
}

export async function companyHeader(orgId: number) {
  const [row] = await db
    .select({ name: settings.companyName, address: settings.address, phone: settings.phone, taxId: settings.taxId, currency: settings.currency })
    .from(settings)
    .where(eq(settings.organizationId, orgId))
    .limit(1);
  return row ?? { name: "Company", address: null, phone: null, taxId: null, currency: "USD" };
}

const METHODS = [
  ["cash", "Cash"],
  ["mobile_money", "Mobile money"],
  ["card", "Card"],
  ["bank", "Bank"],
  ["other", "Other"],
] as const;

/** One Z or X report, for thermal paper (80/58 mm) or A4. */
export function DayReportDocument({
  kind,
  number,
  company,
  totals,
  cash,
  closedAt,
  closedBy,
  note,
  paper,
  links,
}: {
  kind: "Z" | "X";
  number: string;
  company: Awaited<ReturnType<typeof companyHeader>>;
  totals: PeriodTotals;
  cash: { openingFloatCents: number; expectedCents: number; countedCents: number | null; differenceCents: number | null };
  closedAt: Date;
  closedBy: string | null;
  note?: string | null;
  paper: PaperSize;
  links: { base: string };
}) {
  const money = (c: number) => formatMoney(c, company.currency);
  const thermal = paper !== "a4";
  const width = paper === "58" ? "w-[58mm] text-[9.5px] p-2 print:w-[54mm]" : paper === "80" ? "w-[80mm] text-[11px] p-4 print:w-[74mm]" : "w-[190mm] text-[12px] p-10 print:w-full print:p-0";
  const row = (label: string, value: string, strong = false) => (
    <div className={`flex justify-between gap-2 ${strong ? "font-bold" : ""}`}>
      <span>{label}</span>
      <span className="tabular-nums whitespace-nowrap">{value}</span>
    </div>
  );
  const rule = <div className="my-1.5 border-t border-dashed border-black" />;
  const diff = cash.differenceCents;
  return (
    <main className="min-h-screen bg-slate-100 py-6 print:bg-white print:py-0">
      <style>{thermal ? `@page { size: ${paper}mm 297mm; margin: ${paper === "58" ? 2 : 3}mm; }` : "@page { size: A4; margin: 14mm; }"}</style>
      {thermal ? <ThermalPageSize selector="#day-report" widthMm={paper === "58" ? 58 : 80} marginMm={paper === "58" ? 2 : 3} /> : null}
      <nav className="mx-auto mb-4 flex max-w-[190mm] flex-wrap items-center justify-between gap-2 px-4 print:hidden" style={{ ["--brand" as string]: "#1d4d3a" }}>
        <Link href="/dashboard/reports" className="text-sm font-medium text-slate-600 hover:text-slate-900">
          ← Reports
        </Link>
        <span className="flex gap-1 text-sm">
          {(["80", "58", "a4"] as const).map((p) => (
            <Link
              key={p}
              replace
              href={`${links.base}${links.base.includes("?") ? "&" : "?"}${p === "a4" ? "size=a4" : p === "58" ? "w=58" : "w=80"}`}
              className={`rounded-md px-2 py-1 ${paper === p ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-white"}`}
            >
              {p === "a4" ? "A4" : `${p} mm`}
            </Link>
          ))}
        </span>
        <PrintButton />
      </nav>
      <article id="day-report" className={`mx-auto bg-white font-mono leading-snug text-black shadow [overflow-wrap:anywhere] print:shadow-none ${width}`}>
        <div className="text-center">
          <p className="text-[1.25em] font-bold">{company.name}</p>
          {company.address ? <p>{company.address}</p> : null}
          {company.phone ? <p>Tel: {company.phone}</p> : null}
          {company.taxId ? <p>TIN: {company.taxId}</p> : null}
        </div>
        {rule}
        <p className="text-center text-[1.15em] font-bold">
          {`${kind} REPORT ${kind === "Z" ? number : "(not closed)"}`}
        </p>
        {row("From", totals.from ? formatDateTime(totals.from) : "first sale")}
        {row(kind === "Z" ? "Closed" : "Printed", formatDateTime(closedAt))}
        {closedBy ? row(kind === "Z" ? "Closed by" : "By", closedBy) : null}
        {totals.firstReference ? row("Sales", `${totals.firstReference} – ${totals.lastReference}`) : null}
        {rule}
        {row(`Sales (${totals.salesCount})`, money(totals.grossCents))}
        {totals.discountCents ? row("of which discounts", `−${money(totals.discountCents)}`) : null}
        {row(`Refunds (${totals.refundsCount})`, totals.refundsCents ? `−${money(totals.refundsCents)}` : money(0))}
        {row("NET SALES", money(totals.netSalesCents), true)}
        {rule}
        <p className="font-bold">Tax</p>
        {totals.taxBands.length === 0 ? row("No sales", money(0)) : null}
        {totals.taxBands.map((b) => (
          <div key={b.ratePercent}>
            {row(b.ratePercent ? `${b.ratePercent}% on ${money(b.taxableCents)}` : `0% on ${money(b.taxableCents)}`, money(b.taxCents))}
          </div>
        ))}
        {row("Total tax", money(totals.taxCents), true)}
        {rule}
        <p className="font-bold">Money received</p>
        {METHODS.filter(([m]) => totals.received[m] || m === "cash").map(([m, label]) => (
          <div key={m}>{row(label, money(totals.received[m]))}</div>
        ))}
        {totals.hireReceivedCents ? row("of which vehicle hire", money(totals.hireReceivedCents)) : null}
        {row("Total received", money(totals.receivedTotalCents), true)}
        {METHODS.some(([m]) => totals.refundedMoney[m]) ? (
          <>
            <p className="mt-1 font-bold">Money refunded</p>
            {METHODS.filter(([m]) => totals.refundedMoney[m]).map(([m, label]) => (
              <div key={m}>{row(label, `−${money(totals.refundedMoney[m])}`)}</div>
            ))}
          </>
        ) : null}
        {totals.expensesCents ? (
          <>
            <p className="mt-1 font-bold">Expenses paid ({totals.expensesCount ?? 0})</p>
            {METHODS.filter(([m]) => totals.expensesByMethod?.[m]).map(([m, label]) => (
              <div key={m}>{row(label, `−${money(totals.expensesByMethod[m])}`)}</div>
            ))}
          </>
        ) : null}
        {row("Not paid yet (credit)", money(totals.creditCents))}
        {rule}
        <p className="font-bold">Cash drawer</p>
        {row("Opening cash", money(cash.openingFloatCents))}
        {row("Cash expected", money(cash.expectedCents))}
        {cash.countedCents !== null ? row("Cash counted", money(cash.countedCents)) : null}
        {diff !== null ? row(diff === 0 ? "Difference" : diff < 0 ? "SHORT" : "OVER", diff === 0 ? "correct" : money(Math.abs(diff)), true) : null}
        {note ? (
          <>
            {rule}
            <p>Note: {note}</p>
          </>
        ) : null}
        {rule}
        {kind === "Z" ? (
          <>
            <p className="mt-4">Cashier: ____________________</p>
            <p className="mt-4">Manager: ____________________</p>
          </>
        ) : (
          <p className="text-center">X report: the day is still open.</p>
        )}
        <p className="mt-3 text-center text-[0.85em]">Not a tax receipt · Itekadeck</p>
      </article>
    </main>
  );
}
