import type { Metadata } from "next";
import { decodeId, encodeId } from "@/lib/opaque-id";
import { PoweredBy } from "@/components/support";
import { notFound, redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { customers, saleItems, sales, taxReceipts, users } from "@/db/schema";
import QRCode from "qrcode";
import { companyBrand } from "@/lib/notify";
import { trackUrl } from "@/lib/balances";
import { ebmSettings } from "@/lib/tax-receipts";
import { waDigits, waLink } from "@/lib/whatsapp";
import { SaleExtras } from "./sale-extras";
import { getPageSession } from "@/lib/page-session";
import { getWorkspaceSettings } from "@/lib/queries";
import { formatMoney, titleize } from "@/lib/format";
import { InvoiceToolbar } from "./invoice-toolbar";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Invoice · Itekadeck", robots: { index: false } };

type Size = "a4" | "a5" | "receipt" | "receipt58";

const PAGE_CSS: Record<Size, string> = {
  a4: "@page { size: A4; margin: 14mm; }",
  a5: "@page { size: A5; margin: 9mm; }",
  // Height is set by the toolbar once the receipt is measured (see invoice-toolbar).
  receipt: "@page { size: 80mm 200mm; margin: 3mm; }",
  receipt58: "@page { size: 58mm 200mm; margin: 2mm; }",
};

// Keep blocks whole when an invoice runs onto a second page: a row, the totals,
// the notes and the footer never split across pages, and the totals stay with the last rows.
const PRINT_FLOW =
  "@media print { tr, .keep-whole { break-inside: avoid; page-break-inside: avoid; } .keep-with-prev { break-before: avoid; page-break-before: avoid; } .keep-whole table, .keep-whole tr { break-inside: avoid; } thead { display: table-header-group; } }";

function lines(text: string | null | undefined) {
  return (text ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
}

export default async function InvoicePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ size?: string; print?: string }>;
}) {
  const session = await getPageSession();
  const orgId = session.org.id;
  if (!orgId) notFound();

  const { id } = await params;
  const { size: rawSize, print } = await searchParams;
  const size: Size = rawSize === "a5" || rawSize === "receipt" || rawSize === "receipt58" ? rawSize : "a4";
  // Links carry an unguessable code (s_…); plain numbers from old bookmarks still work for signed-in staff.
  const saleId = decodeId("sale", id) ?? (/^\d{1,10}$/.test(id) ? Number(id) : 0);
  if (!saleId) notFound();

  // Tenant-scoped: another organisation's sale is simply "not found".
  const [sale] = await db
    .select()
    .from(sales)
    .where(and(eq(sales.id, saleId), eq(sales.organizationId, orgId)))
    .limit(1);
  if (!sale) notFound();

  const [items, settings, customerRows, sellerRows] = await Promise.all([
    db.select().from(saleItems).where(eq(saleItems.saleId, sale.id)),
    getWorkspaceSettings(orgId),
    sale.customerId
      ? db
          .select()
          .from(customers)
          .where(and(eq(customers.id, sale.customerId), eq(customers.organizationId, orgId)))
          .limit(1)
      : Promise.resolve([]),
    sale.soldBy ? db.select({ name: users.name }).from(users).where(eq(users.id, sale.soldBy)).limit(1) : Promise.resolve([]),
  ]);
  const customer = customerRows[0] ?? null;
  const [brand, cfg, receiptRows] = await Promise.all([
    companyBrand(orgId),
    ebmSettings(orgId),
    db.select().from(taxReceipts).where(and(eq(taxReceipts.saleId, sale.id), eq(taxReceipts.organizationId, orgId))),
  ]);
  // The online copy (tracking page): the QR on the paper invoice opens it, and it goes in WhatsApp messages.
  const onlineUrl = brand ? trackUrl(brand.slug, orgId, "sale", sale.id, sale.reference) : null;
  const qr = onlineUrl ? await QRCode.toDataURL(onlineUrl, { margin: 1, width: 160, errorCorrectionLevel: "M" }) : null;
  const customerWa = waDigits(customer?.phone);
  const whatsappHref =
    customerWa && onlineUrl
      ? waLink(
          customerWa,
          `Hello ${customer?.name ?? ""}, here is your ${sale.status === "paid" ? "receipt" : "invoice"} ${sale.reference} from ${settings.companyName || session.org.name}: ${formatMoney(sale.totalCents, session.org.currency)}. See it online: ${onlineUrl}`,
        )
      : null;
  const fxReceived = sale.fxCurrency && sale.fxAmountCents && sale.fxRate ? Math.round(sale.fxAmountCents * Number(sale.fxRate)) : null;
  const seller = sellerRows[0]?.name ?? null;

  const currency = session.org.currency;
  const money = (cents: number) => formatMoney(cents, currency);
  const taxBase = sale.subtotalCents - sale.discountCents;
  const taxPercent = taxBase > 0 ? Math.round((sale.taxCents / taxBase) * 10000) / 100 : 0;
  const date = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric" }).format(sale.soldAt);
  const time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" }).format(sale.soldAt);
  const receipt = size === "receipt" || size === "receipt58";
  const narrow = size === "receipt58";
  const paid = Math.min(sale.paidCents ?? 0, sale.totalCents);
  const balance = sale.status === "refunded" ? 0 : Math.max(sale.totalCents - paid, 0);
  const title = sale.status === "paid" ? (receipt ? "Receipt" : "Invoice") : sale.status === "refunded" ? "Refund note" : "Invoice";
  const company = settings.companyName || session.org.name;

  const business = [
    ...lines(settings.address),
    settings.phone ? `Tel: ${settings.phone}` : null,
    settings.email,
    settings.taxId ? `TIN: ${settings.taxId}` : null,
  ].filter(Boolean) as string[];

  const billTo = customer
    ? [customer.company, ...lines(customer.address), customer.phone, customer.email].filter(Boolean) as string[]
    : [];

  return (
    <div className="min-h-screen bg-slate-100 py-6 print:min-h-0 print:bg-white print:py-0">
      <style>{`${PAGE_CSS[size]} ${PRINT_FLOW} @media print { html, body { background: #fff !important; } }`}</style>
      <InvoiceToolbar docId={encodeId("sale", sale.id)} size={size} autoPrint={print === "1"} reference={sale.reference} />
      <SaleExtras
        saleId={encodeId("sale", sale.id)}
        status={sale.status}
        ebmMode={cfg.mode}
        whatsappHref={whatsappHref}
        receipts={receiptRows
          .sort((x, y) => x.id - y.id)
          .map((r) => ({
            id: encodeId("receipt", r.id),
            number: r.number,
            type: r.receiptType,
            status: r.status,
            lastError: r.lastError,
            revision: r.revision,
            customerTin: r.customerTin,
            customerPhone: r.customerPhone,
            originalNumber: r.originalNumber,
          }))}
        defaultTin={sale.buyerTin ?? customer?.tin ?? ""}
        defaultPhone={customer?.phone ?? ""}
      />

      {receipt ? (
        /* ---------------- 80 mm / 58 mm thermal receipt ---------------- */
        <article
          id="receipt"
          className={`mx-auto bg-white font-mono leading-snug text-black shadow [overflow-wrap:anywhere] print:p-0 print:shadow-none ${
            narrow ? "w-[58mm] p-2 text-[9.5px] print:w-[54mm]" : "w-[80mm] p-4 text-[11px] print:w-[74mm]"
          }`}
        >
          <header className="text-center">
            <p className="text-[14px] font-bold">{company}</p>
            {business.map((l) => (
              <p key={l}>{l}</p>
            ))}
          </header>
          <hr className="my-2 border-dashed border-black" />
          <p className="text-center font-bold uppercase">{title}</p>
          <div className="mt-1 flex justify-between">
            <span>{sale.reference}</span>
            <span>
              {date} {time}
            </span>
          </div>
          {customer ? <p>Customer: {customer.name}</p> : null}
          {seller ? <p>Served by: {seller}</p> : null}
          <hr className="my-2 border-dashed border-black" />
          {items.map((item) => (
            <div key={item.id} className="mb-1">
              <p>{item.productName}</p>
              <div className="flex justify-between">
                <span>
                  {item.quantity} x {money(item.unitPriceCents)}
                </span>
                <span>{money(item.lineTotalCents)}</span>
              </div>
            </div>
          ))}
          <hr className="my-2 border-dashed border-black" />
          <div className="space-y-0.5">
            <div className="flex justify-between">
              <span>Subtotal</span>
              <span>{money(sale.subtotalCents)}</span>
            </div>
            {sale.discountCents > 0 ? (
              <div className="flex justify-between">
                <span>Discount</span>
                <span>-{money(sale.discountCents)}</span>
              </div>
            ) : null}
            {sale.taxCents > 0 ? (
              <div className="flex justify-between">
                <span>Tax ({taxPercent}%)</span>
                <span>{money(sale.taxCents)}</span>
              </div>
            ) : null}
            <div className="flex justify-between text-[13px] font-bold">
              <span>TOTAL</span>
              <span>{money(sale.totalCents)}</span>
            </div>
            {paid > 0 && balance > 0 ? (
              <>
                <div className="flex justify-between">
                  <span>Paid</span>
                  <span>{money(paid)}</span>
                </div>
                <div className="flex justify-between font-bold">
                  <span>BALANCE DUE</span>
                  <span>{money(balance)}</span>
                </div>
              </>
            ) : null}
            <div className="flex justify-between">
              <span>Payment</span>
              <span>{titleize(sale.paymentMethod)}</span>
            </div>
            <div className="flex justify-between">
              <span>Status</span>
              <span className="font-bold uppercase">{sale.status}</span>
            </div>
          </div>
          {fxReceived !== null ? (
            <div className="mt-1">
              <div className="flex justify-between">
                <span>Paid in {sale.fxCurrency}</span>
                <span>{formatMoney(sale.fxAmountCents ?? 0, sale.fxCurrency ?? currency)}</span>
              </div>
              <div className="flex justify-between">
                <span>Rate</span>
                <span>1 {sale.fxCurrency} = {Number(sale.fxRate).toLocaleString("en-US", { maximumSignificantDigits: 6 })} {currency}</span>
              </div>
              {fxReceived > sale.totalCents ? (
                <div className="flex justify-between font-bold">
                  <span>Change due</span>
                  <span>{money(fxReceived - sale.totalCents)}</span>
                </div>
              ) : null}
            </div>
          ) : null}
          {sale.notes ? <p className="mt-2">{sale.notes}</p> : null}
          <hr className="my-2 border-dashed border-black" />
          {lines(settings.invoiceNote).map((l) => (
            <p key={l} className="text-center">
              {l}
            </p>
          ))}
          <p className="mt-1 text-center">Thank you!</p>
          {qr ? (
            <div className="mt-2 flex flex-col items-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={qr} alt="Scan to see this receipt online" width={narrow ? 80 : 96} height={narrow ? 80 : 96} />
              <p className="text-[10px]">Scan to see it online</p>
            </div>
          ) : null}
        </article>
      ) : (
        /* ---------------- A4 / A5 invoice ---------------- */
        <article
          className={`relative mx-auto bg-white text-slate-900 shadow print:shadow-none ${
            size === "a5" ? "w-[148mm] p-[9mm] text-[10px]" : "w-[210mm] p-[14mm] text-[12px]"
          } print:w-full print:p-0`}
        >
          {sale.status === "refunded" ? (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <span className="-rotate-12 rounded-xl border-4 border-rose-300 px-6 py-2 text-5xl font-black tracking-widest text-rose-300/70 uppercase">
                Refunded
              </span>
            </div>
          ) : null}

          <header className="flex items-start justify-between gap-6">
            <div>
              <p className={`${size === "a5" ? "text-lg" : "text-2xl"} font-black tracking-tight`}>{company}</p>
              <div className="mt-1 space-y-0.5 text-slate-600">
                {business.map((l) => (
                  <p key={l}>{l}</p>
                ))}
              </div>
            </div>
            <div className="text-right">
              <p className={`${size === "a5" ? "text-xl" : "text-3xl"} font-black tracking-tight text-indigo-700 uppercase`}>
                {title}
              </p>
              <table className="mt-2 ml-auto text-right">
                <tbody>
                  <tr>
                    <td className="pr-3 text-slate-500">Number</td>
                    <td className="font-semibold">{sale.reference}</td>
                  </tr>
                  <tr>
                    <td className="pr-3 text-slate-500">Date</td>
                    <td className="font-semibold">{date}</td>
                  </tr>
                  <tr>
                    <td className="pr-3 text-slate-500">Status</td>
                    <td
                      className={`font-bold uppercase ${
                        sale.status === "paid" ? "text-emerald-700" : sale.status === "pending" ? "text-amber-700" : "text-rose-700"
                      }`}
                    >
                      {sale.status === "pending" ? "Payment due" : sale.status}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </header>

          <section className="mt-8 grid grid-cols-2 gap-6">
            <div>
              <p className="text-[0.8em] font-bold tracking-widest text-slate-400 uppercase">Bill to</p>
              {customer ? (
                <div className="mt-1 space-y-0.5">
                  <p className="font-semibold">{customer.name}</p>
                  {billTo.map((l) => (
                    <p key={l} className="text-slate-600">
                      {l}
                    </p>
                  ))}
                </div>
              ) : (
                <p className="mt-1 text-slate-600">Walk-in customer</p>
              )}
            </div>
            <div className="text-right">
              <p className="text-[0.8em] font-bold tracking-widest text-slate-400 uppercase">Payment</p>
              <p className="mt-1">{titleize(sale.paymentMethod)}</p>
              {seller ? <p className="text-slate-600">Served by {seller}</p> : null}
            </div>
          </section>

          <table className="mt-8 w-full border-collapse">
            <thead>
              <tr className="border-b-2 border-slate-900 text-left text-[0.85em] tracking-wide uppercase">
                <th className="py-2 pr-2">#</th>
                <th className="py-2 pr-2">Description</th>
                <th className="py-2 pr-2 text-right">Qty</th>
                <th className="py-2 pr-2 text-right">Unit price</th>
                <th className="py-2 text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item, i) => (
                <tr key={item.id} className="border-b border-slate-200 align-top">
                  <td className="py-2 print:py-[5px] pr-2 text-slate-500">{i + 1}</td>
                  <td className="py-2 print:py-[5px] pr-2 font-medium">{item.productName}</td>
                  <td className="py-2 print:py-[5px] pr-2 text-right tabular-nums">{item.quantity}</td>
                  <td className="py-2 print:py-[5px] pr-2 text-right tabular-nums">{money(item.unitPriceCents)}</td>
                  <td className="py-2 print:py-[5px] text-right font-semibold tabular-nums">{money(item.lineTotalCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <section className="keep-whole keep-with-prev mt-4 ml-auto w-[55%]">
            <table className="w-full text-right tabular-nums">
              <tbody>
                <tr>
                  <td className="py-1 pr-4 text-slate-500">Subtotal</td>
                  <td className="py-1">{money(sale.subtotalCents)}</td>
                </tr>
                {sale.discountCents > 0 ? (
                  <tr>
                    <td className="py-1 pr-4 text-slate-500">Discount</td>
                    <td className="py-1">-{money(sale.discountCents)}</td>
                  </tr>
                ) : null}
                <tr>
                  <td className="py-1 pr-4 text-slate-500">Tax{taxPercent ? ` (${taxPercent}%)` : ""}</td>
                  <td className="py-1">{money(sale.taxCents)}</td>
                </tr>
                <tr className="border-t-2 border-slate-900 text-[1.25em] font-black">
                  <td className="pt-2 pr-4">{sale.status === "pending" && paid === 0 ? "Amount due" : "Total"}</td>
                  <td className="pt-2">{money(sale.totalCents)}</td>
                </tr>
                {paid > 0 && balance > 0 ? (
                  <>
                    <tr>
                      <td className="py-1 pr-4 text-slate-500">Paid</td>
                      <td className="py-1 text-emerald-700">-{money(paid)}</td>
                    </tr>
                    <tr className="text-[1.1em] font-black">
                      <td className="py-1 pr-4">Balance due</td>
                      <td className="py-1 text-amber-700">{money(balance)}</td>
                    </tr>
                  </>
                ) : null}
                {sale.status !== "refunded" && balance === 0 ? (
                  <tr>
                    <td colSpan={2} className="pt-1 text-[0.9em] font-semibold text-emerald-700">
                      Paid in full — thank you
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </section>

          {sale.notes ? (
            <section className="keep-whole mt-6">
              <p className="text-[0.8em] font-bold tracking-widest text-slate-400 uppercase">Notes</p>
              <p className="mt-1 whitespace-pre-line text-slate-700">{sale.notes}</p>
            </section>
          ) : null}

          <footer className="keep-whole mt-10 border-t border-slate-200 pt-4 text-center text-slate-500 print:mt-5 print:pt-2">
            {lines(settings.invoiceNote).map((l) => (
              <p key={l}>{l}</p>
            ))}
            {qr ? (
              <div className="mx-auto mt-3 flex w-fit items-center gap-3 text-left print:mt-1">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={qr} alt="Scan to see this invoice online" width={84} height={84} className="print:size-[64px]" />
                <p className="max-w-[16em] text-[0.8em] text-slate-500">
                  Scan to see this {sale.status === "paid" ? "receipt" : "invoice"} online{balance > 0 ? " and pay the balance" : ""}.
                </p>
              </div>
            ) : null}
            {fxReceived !== null ? (
              <p className="mt-2 text-[0.85em]">
                Paid {formatMoney(sale.fxAmountCents ?? 0, sale.fxCurrency ?? currency)} at 1 {sale.fxCurrency} = {Number(sale.fxRate).toLocaleString("en-US", { maximumSignificantDigits: 6 })} {currency}
              </p>
            ) : null}
            <p className="mt-1 text-[0.85em] text-slate-400">
              {company} · {sale.reference}
            </p>
            <p className="mt-1 text-[0.75em] text-slate-400">
              <PoweredBy className="text-slate-500" />
            </p>
          </footer>
        </article>
      )}
    </div>
  );
}
