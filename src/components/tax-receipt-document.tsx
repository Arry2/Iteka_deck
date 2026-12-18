import QRCode from "qrcode";
import type { TaxReceipt } from "@/db/schema";
import { formatMoney } from "@/lib/format";
import { TAX_BANDS, receiptQrText, type ReceiptBreakdown } from "@/lib/tax-receipts";

const TYPE_LABEL: Record<string, string> = {
  NS: "Normal sale",
  NR: "Normal refund",
  TS: "Training sale",
  TR: "Training refund",
};

function at(d: Date | null | undefined) {
  if (!d) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/**
 * The 80 mm tax receipt in the layout RRA asks for: seller, items with their
 * tax band, totals per band, the SDC block (receipt numbers, internal data,
 * signature) and a QR code. A training receipt carries a TRAINING mark on
 * every part and says plainly that it is not a tax receipt.
 */
export async function TaxReceiptDocument({
  receipt,
  company,
  saleReference,
  soldAt,
  currency,
  cashier,
}: {
  receipt: TaxReceipt;
  company: { name: string; tin: string | null; address: string | null; phone: string | null };
  saleReference: string;
  soldAt: Date;
  currency: string;
  cashier: string | null;
}) {
  const b = JSON.parse(receipt.breakdown) as ReceiptBreakdown;
  const training = receipt.receiptType.startsWith("T");
  const unsigned = !training && receipt.status !== "signed";
  const refund = receipt.receiptType.endsWith("R");
  const sign = refund ? -1 : 1;
  const m = (c: number) => formatMoney(sign * Math.abs(c), currency);
  const qr = await QRCode.toDataURL(receiptQrText(receipt, company.tin), { margin: 1, width: 180, errorCorrectionLevel: "M" });

  return (
    <article className={`tax-receipt${training ? " is-training" : ""}`} aria-label={`Tax receipt ${receipt.number}`}>
      {training && <div className="tr-watermark" aria-hidden>TRAINING</div>}
      <header className="tr-head">
        <strong className="tr-company">{company.name}</strong>
        {company.address && <span>{company.address}</span>}
        {company.phone && <span>Tel: {company.phone}</span>}
        <span>TIN: {company.tin || "—"}</span>
      </header>

      {training ? (
        <p className="tr-banner">TRAINING MODE — THIS IS NOT A TAX RECEIPT</p>
      ) : unsigned ? (
        <p className="tr-banner">NOT SIGNED YET — NOT A VALID TAX RECEIPT</p>
      ) : refund ? (
        <p className="tr-banner">REFUND</p>
      ) : null}

      {receipt.customerTin && <p className="tr-row"><span>Client TIN</span><span>{receipt.customerTin}</span></p>}
      {receipt.customerName && <p className="tr-row"><span>Client</span><span>{receipt.customerName}</span></p>}
      {receipt.customerPhone && <p className="tr-row"><span>Client phone</span><span>{receipt.customerPhone}</span></p>}

      <table className="tr-items">
        <tbody>
          {b.lines.map((l, i) => (
            <tr key={i}>
              <td>
                <span className="tr-item-name">{l.name}</span>
                <span className="tr-item-sub">
                  {formatMoney(l.unitCents, currency)} × {l.quantity}
                </span>
              </td>
              <td className="tr-num">
                {m(l.totalCents)} {l.band}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {b.discountCents > 0 && <p className="tr-row"><span>Discount</span><span>-{formatMoney(b.discountCents, currency)}</span></p>}

      <div className="tr-rule" />
      <p className="tr-row tr-total"><span>TOTAL</span><span>{m(receipt.totalCents)}</span></p>
      {b.bands.filter((x) => x.taxableCents !== 0).map((x) => (
        <p className="tr-row" key={`t${x.band}`}>
          <span>TOTAL {x.band}{x.band === "B" ? `-${x.ratePct}%` : ` (${TAX_BANDS[x.band].name})`}</span>
          <span>{m(x.taxableCents)}</span>
        </p>
      ))}
      {b.bands.filter((x) => x.taxCents !== 0).map((x) => (
        <p className="tr-row" key={`v${x.band}`}>
          <span>TOTAL TAX {x.band}</span>
          <span>{m(x.taxCents)}</span>
        </p>
      ))}
      <p className="tr-row"><span>TOTAL TAX</span><span>{m(receipt.taxCents)}</span></p>
      <div className="tr-rule" />
      <p className="tr-row"><span>{b.paymentMethod.replace(/_/g, " ").toUpperCase()}</span><span>{m(receipt.totalCents)}</span></p>
      <p className="tr-row"><span>Items</span><span>{b.lines.reduce((n, l) => n + l.quantity, 0)}</span></p>

      <div className="tr-rule" />
      <section className="tr-sdc">
        <strong>SDC INFORMATION</strong>
        <p className="tr-row"><span>Date</span><span>{at(receipt.sdcAt ?? receipt.createdAt)}</span></p>
        <p className="tr-row"><span>SDC ID</span><span>{receipt.sdcId ?? (training ? "TRAINING" : "—")}</span></p>
        <p className="tr-row">
          <span>Receipt number</span>
          <span>{receipt.sdcReceiptNo ? `${receipt.sdcReceiptNo}/${receipt.sdcTotalReceiptNo} ${receipt.receiptType}` : `${receipt.number} ${receipt.receiptType}`}</span>
        </p>
        {receipt.internalData && <p className="tr-mono"><span>Internal data</span>{receipt.internalData}</p>}
        {receipt.signature && <p className="tr-mono"><span>Receipt signature</span>{receipt.signature}</p>}
      </section>

      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="tr-qr" src={qr} alt={training ? "Training receipt code" : "Receipt verification code"} width={150} height={150} />

      <div className="tr-rule" />
      <p className="tr-row"><span>Receipt no.</span><span>{receipt.number}</span></p>
      <p className="tr-row"><span>Sale</span><span>{saleReference}</span></p>
      <p className="tr-row"><span>Date</span><span>{at(soldAt)}</span></p>
      {cashier && <p className="tr-row"><span>Served by</span><span>{cashier}</span></p>}
      {receipt.mrc && <p className="tr-row"><span>MRC</span><span>{receipt.mrc}</span></p>}
      <p className="tr-type">{TYPE_LABEL[receipt.receiptType] ?? receipt.receiptType}</p>
      {receipt.originalNumber ? (
        <p className="tr-type">{refund ? `Cancels receipt ${receipt.originalNumber}` : `Replaces receipt ${receipt.originalNumber} (buyer details corrected)`}</p>
      ) : null}
      {receipt.status === "failed" && <p className="tr-error">Not signed yet: {receipt.lastError ?? "the VSDC did not answer"}. Retry from the sale.</p>}
      <p className="tr-thanks">{training ? "Training receipt. Not valid for tax." : "Thank you for your purchase"}</p>
    </article>
  );
}
