import { formatMoney } from "@/lib/format";

/** A sale saved with no internet: enough to print a receipt at the counter. */
export type OfflineReceipt = {
  reference: string;
  company: string;
  date: string;
  customer: string | null;
  payment: string;
  status: string;
  lines: Array<{ name: string; quantity: number; unitCents: number }>;
  subtotalCents: number;
  discountCents: number;
  taxCents: number;
  totalCents: number;
  currency: string;
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Opens an 80 mm receipt in a new window and prints it. Works with no internet. */
export function printOfflineReceipt(r: OfflineReceipt) {
  const m = (c: number) => esc(formatMoney(c, r.currency));
  const rows = r.lines
    .map((l) => `<tr><td>${esc(l.name)}<br><small>${l.quantity} × ${m(l.unitCents)}</small></td><td class="r">${m(l.quantity * l.unitCents)}</td></tr>`)
    .join("");
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(r.reference)}</title>
<style>
@page{size:80mm auto;margin:4mm}body{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:12px;width:72mm;margin:0 auto;color:#000}
h1{font-size:15px;text-align:center;margin:4px 0}p{margin:2px 0}.c{text-align:center}.r{text-align:right}table{width:100%;border-collapse:collapse;margin:6px 0}
td{padding:3px 0;vertical-align:top;border-bottom:1px dashed #999}small{color:#333}.t td{border:0;padding:1px 0}.big td{font-weight:bold;font-size:14px;border-top:1px solid #000;padding-top:4px}
.note{border:1px dashed #000;padding:4px;margin-top:8px;font-size:11px;text-align:center}
</style></head><body>
<h1>${esc(r.company || "Receipt")}</h1>
<p class="c">Receipt ${esc(r.reference)}</p>
<p class="c">${esc(new Date(r.date).toLocaleString())}</p>
${r.customer ? `<p>Customer: ${esc(r.customer)}</p>` : ""}
<table>${rows}</table>
<table class="t">
<tr><td>Subtotal</td><td class="r">${m(r.subtotalCents)}</td></tr>
${r.discountCents ? `<tr><td>Discount</td><td class="r">-${m(r.discountCents)}</td></tr>` : ""}
${r.taxCents ? `<tr><td>Tax</td><td class="r">${m(r.taxCents)}</td></tr>` : ""}
<tr class="big"><td>TOTAL</td><td class="r">${m(r.totalCents)}</td></tr>
<tr><td>Payment</td><td class="r">${esc(r.payment.replace(/_/g, " "))}${r.status === "pending" ? " (due)" : ""}</td></tr>
</table>
<p class="note">Recorded offline. The invoice number is given when this device is back online.</p>
<p class="c" style="margin-top:8px">Thank you!</p>
</body></html>`;
  const w = window.open("", "_blank", "width=420,height=640");
  if (!w) return false;
  w.document.open();
  w.document.write(html);
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 250);
  return true;
}
