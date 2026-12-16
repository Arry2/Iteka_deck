import Link from "next/link";
import QRCode from "qrcode";
import type { Storefront } from "@/lib/shop";
import type { publicInvoice } from "@/lib/invoicing";
import type { getWorkspaceSettings } from "@/lib/queries";
import { PoweredBy } from "@/components/support";
import { formatDate, formatMoney } from "@/lib/format";
import { PrintButton } from "@/app/shop/[slug]/account/invoice/[id]/print-button";

type Props = {
  shop: Storefront;
  inv: ReturnType<typeof publicInvoice>;
  company: Awaited<ReturnType<typeof getWorkspaceSettings>>;
  /** What has reached the company so far, from the order or hire itself. */
  paid: number;
  billedEmail: string | null;
  backHref: string;
  backLabel: string;
  /** Link the printed QR code opens (the guest tracking copy of this invoice). */
  onlineUrl?: string | null;
};

/** A customer's invoice as a printable page: used in the account and on the private tracking link. */
export async function InvoiceDocument({ shop, inv, company, paid, billedEmail, backHref, backLabel, onlineUrl }: Props) {
  // Printed copies carry a QR code that opens this invoice online.
  const qr = onlineUrl ? await QRCode.toDataURL(onlineUrl, { margin: 1, width: 160, errorCorrectionLevel: "M" }) : null;
  const money = (c: number) => formatMoney(c, shop.org.currency);
  const declined = inv.status === "refunded";
  const balance = declined ? 0 : Math.max(inv.totalCents - paid, 0);
  return (
    <div className="min-h-screen bg-slate-100 py-8 print:bg-white print:py-0" style={{ ["--brand" as string]: shop.brandColor }}>
      <div className="mx-auto mb-4 flex max-w-3xl items-center justify-between px-4 print:hidden">
        <Link href={backHref} className="text-sm font-semibold text-slate-600 hover:text-slate-900">{backLabel}</Link>
        <PrintButton />
      </div>
      <article className="relative mx-auto max-w-3xl overflow-hidden rounded-2xl bg-white p-8 shadow-xl print:rounded-none print:shadow-none sm:p-12">
        {declined ? (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center" aria-hidden>
            <span className="-rotate-[18deg] rounded-xl border-8 border-rose-500/60 px-8 py-2 text-6xl font-black tracking-widest text-rose-500/60 uppercase">Declined</span>
          </div>
        ) : null}
        <header className="flex flex-wrap items-start justify-between gap-6 border-b-4 pb-6" style={{ borderColor: "var(--brand)" }}>
          <div className="flex items-center gap-3">
            {shop.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={shop.logoUrl} alt="" className="size-14 rounded-xl object-contain" />
            ) : null}
            <div>
              <p className="text-xl font-black text-slate-900">{shop.org.name}</p>
              {company?.address ? <p className="text-xs whitespace-pre-line text-slate-500">{company.address}</p> : null}
              <p className="text-xs text-slate-500">{[company?.phone, company?.email].filter(Boolean).join(" · ")}</p>
              {company?.taxId ? <p className="text-xs text-slate-500">Tax ID {company.taxId}</p> : null}
            </div>
          </div>
          <div className="text-right">
            <p className="text-3xl font-black tracking-tight" style={{ color: "var(--brand)" }}>INVOICE</p>
            <p className="font-mono text-sm font-bold text-slate-900">{inv.number}</p>
            <p className="text-xs text-slate-500">Issued {formatDate(inv.issuedAt)}</p>
            <p className={`mt-1 inline-block rounded-full px-2.5 py-0.5 text-[11px] font-bold ${declined ? "bg-rose-100 text-rose-700" : inv.status === "refund_requested" ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800"}`}>
              {declined ? "Refunded · declined" : inv.status === "refund_requested" ? "Refund requested" : "Issued"}
            </p>
          </div>
        </header>
        <section className="mt-6 grid gap-4 text-sm sm:grid-cols-2">
          <div>
            <p className="text-[11px] font-bold tracking-wider text-slate-400 uppercase">Billed to</p>
            <p className="font-semibold text-slate-900">{inv.customerName}</p>
            {billedEmail ? <p className="text-slate-500">{billedEmail}</p> : null}
          </div>
          <div className="sm:text-right">
            <p className="text-[11px] font-bold tracking-wider text-slate-400 uppercase">For</p>
            <p className="font-semibold text-slate-900">{inv.sourceType === "sale" ? "Order" : "Vehicle hire"} {inv.reference}</p>
            <p className="text-slate-500">Confirmed by {inv.confirmedBy === "customer" ? "you" : shop.org.name}</p>
          </div>
        </section>
        <table className="mt-8 w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-[11px] font-bold tracking-wider text-slate-400 uppercase">
              <th className="py-2">Description</th>
              <th className="py-2 text-right">Qty</th>
              <th className="py-2 text-right">Unit</th>
              <th className="py-2 text-right">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {inv.lines.map((l, i) => (
              <tr key={i}>
                <td className="py-2.5 text-slate-800">{l.name}</td>
                <td className="py-2.5 text-right text-slate-600">{l.quantity}</td>
                <td className="py-2.5 text-right text-slate-600">{money(l.unitCents)}</td>
                <td className="py-2.5 text-right font-medium text-slate-900">{money(l.totalCents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-4 ml-auto w-full max-w-xs space-y-1.5 text-sm">
          <div className="flex justify-between text-slate-600"><span>Subtotal</span><span>{money(inv.subtotalCents)}</span></div>
          {inv.discountCents ? <div className="flex justify-between text-emerald-700"><span>Discount</span><span>−{money(inv.discountCents)}</span></div> : null}
          {inv.taxCents ? <div className="flex justify-between text-slate-600"><span>Tax</span><span>{money(inv.taxCents)}</span></div> : null}
          <div className="flex justify-between border-t border-slate-200 pt-2 text-lg font-black text-slate-900"><span>Total</span><span>{money(inv.totalCents)}</span></div>
          {!declined && paid > 0 ? <div className="flex justify-between text-emerald-700"><span>Paid</span><span>−{money(paid)}</span></div> : null}
          {!declined ? (
            balance > 0 ? (
              <div className="flex justify-between rounded-lg bg-amber-50 px-2 py-1 font-black text-amber-700"><span>Balance due</span><span>{money(balance)}</span></div>
            ) : paid > 0 ? (
              <p className="text-right text-xs font-semibold text-emerald-700">Paid in full — thank you</p>
            ) : null
          ) : null}
          {declined ? <div className="flex justify-between font-bold text-rose-600"><span>Refunded{inv.refundedAt ? ` ${formatDate(inv.refundedAt)}` : ""}</span><span>−{money(inv.refundedCents)}</span></div> : null}
        </div>
        {declined && inv.refundNote ? <p className="mt-6 rounded-lg bg-rose-50 p-3 text-xs text-rose-800">Refund note: {inv.refundNote}</p> : null}
        {company?.invoiceNote ? <p className="mt-8 border-t border-slate-100 pt-4 text-xs whitespace-pre-line text-slate-500">{company.invoiceNote}</p> : null}
        {qr ? (
          <div className="mt-6 flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={qr} alt="Scan to open this invoice online" width={80} height={80} />
            <p className="text-xs text-slate-500">Scan to open this invoice online{balance > 0 ? " and pay the balance" : ""}.</p>
          </div>
        ) : null}
        <p className="mt-6 text-center text-[10px] text-slate-400">
          Issued through Itekadeck on behalf of {shop.org.name} · <PoweredBy className="text-slate-500" />
        </p>
      </article>
    </div>
  );
}
