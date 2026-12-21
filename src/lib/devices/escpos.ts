/**
 * ESC/POS commands for thermal receipt printers (58 mm ≈ 32 characters, 80 mm ≈ 48).
 * Works with the common Epson-compatible printers sold in Rwanda (Xprinter, Rongta,
 * Gprinter, HPRT, Sunmi…). Safe for client and server (pure bytes, used in tests).
 */
const ESC = 0x1b;
const GS = 0x1d;

/** Printers use a single-byte code page: keep plain ASCII, drop accents, swap fancy punctuation. */
export function toPrinterText(text: string) {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2013\u2014\u2212]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/\u00a0/g, " ")
    .replace(/[^\x20-\x7e\n]/g, "?");
}

export class EscPos {
  private bytes: number[] = [];
  constructor(public width = 32) {}

  raw(...b: number[]) {
    this.bytes.push(...b);
    return this;
  }
  init() {
    return this.raw(ESC, 0x40);
  }
  align(where: "left" | "center" | "right") {
    return this.raw(ESC, 0x61, where === "left" ? 0 : where === "center" ? 1 : 2);
  }
  bold(on: boolean) {
    return this.raw(ESC, 0x45, on ? 1 : 0);
  }
  /** Double height and/or width (big totals, headings). */
  size(double: boolean) {
    return this.raw(GS, 0x21, double ? 0x11 : 0x00);
  }
  text(value: string) {
    for (const ch of toPrinterText(value)) this.bytes.push(ch.charCodeAt(0));
    return this;
  }
  line(value = "") {
    return this.text(value).raw(0x0a);
  }
  /** Wraps long text to the paper width. */
  wrap(value: string, width = this.width) {
    const words = toPrinterText(value).split(/\s+/);
    let row = "";
    for (const word of words) {
      if (!row) row = word;
      else if ((row + " " + word).length <= width) row += " " + word;
      else {
        this.line(row);
        row = word;
      }
      while (row.length > width) {
        this.line(row.slice(0, width));
        row = row.slice(width);
      }
    }
    if (row) this.line(row);
    return this;
  }
  /** Left text and right text on one line (prices). */
  pair(left: string, right: string, width = this.width) {
    const r = toPrinterText(right);
    const l = toPrinterText(left);
    const room = Math.max(1, width - r.length - 1);
    if (l.length <= room) return this.line(l + " ".repeat(width - l.length - r.length) + r);
    this.wrap(l, width);
    return this.line(" ".repeat(Math.max(0, width - r.length)) + r);
  }
  rule(char = "-") {
    return this.line(char.repeat(this.width));
  }
  feed(lines = 3) {
    return this.raw(ESC, 0x64, Math.max(0, Math.min(lines, 10)));
  }
  /** Partial cut (printers without a cutter ignore it). */
  cut() {
    return this.raw(GS, 0x56, 0x42, 0x00);
  }
  /** Opens a cash drawer plugged into the printer's RJ11 port (pin 2, then pin 5). */
  drawerKick() {
    return this.raw(ESC, 0x70, 0x00, 0x19, 0xfa).raw(ESC, 0x70, 0x01, 0x19, 0xfa);
  }
  /** A QR code (model 2) — most printers from the last ten years support it. */
  qr(data: string, moduleSize = 6) {
    const payload = toPrinterText(data);
    const len = payload.length + 3;
    this.raw(GS, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00);
    this.raw(GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, Math.max(1, Math.min(moduleSize, 16)));
    this.raw(GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31);
    this.raw(GS, 0x28, 0x6b, len & 0xff, (len >> 8) & 0xff, 0x31, 0x50, 0x30);
    this.text(payload);
    return this.raw(GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30);
  }
  build() {
    return new Uint8Array(this.bytes);
  }
}

export type ReceiptData = {
  company: { name: string; address?: string | null; phone?: string | null; tin?: string | null };
  title?: string;
  reference: string;
  date: string;
  customer?: string | null;
  servedBy?: string | null;
  lines: Array<{ name: string; quantity: number; unit?: string; unitCents: number }>;
  subtotalCents: number;
  discountCents: number;
  taxCents: number;
  totalCents: number;
  payment: string;
  paidCents?: number;
  dueCents?: number;
  footer?: string | null;
  qrUrl?: string | null;
  money: (cents: number) => string;
};

/** A sale receipt as printer bytes. */
export function receiptBytes(d: ReceiptData, opts: { width: 58 | 80; drawer?: boolean }) {
  const p = new EscPos(opts.width === 58 ? 32 : 48).init();
  if (opts.drawer) p.drawerKick();
  p.align("center").bold(true).size(true).wrap(d.company.name, opts.width === 58 ? 16 : 24).size(false).bold(false);
  if (d.company.address) p.wrap(d.company.address);
  if (d.company.phone) p.line(`Tel: ${d.company.phone}`);
  if (d.company.tin) p.line(`TIN: ${d.company.tin}`);
  p.align("left").rule();
  p.align("center").bold(true).line(d.title ?? "RECEIPT").bold(false).align("left");
  p.pair(d.reference, d.date);
  if (d.customer) p.line(`Customer: ${d.customer}`);
  if (d.servedBy) p.line(`Served by: ${d.servedBy}`);
  p.rule();
  for (const l of d.lines) {
    p.wrap(l.name);
    p.pair(`  ${l.quantity}${l.unit && l.unit !== "pcs" ? ` ${l.unit}` : ""} x ${d.money(l.unitCents)}`, d.money(l.quantity * l.unitCents));
  }
  p.rule();
  p.pair("Subtotal", d.money(d.subtotalCents));
  if (d.discountCents) p.pair("Discount", `-${d.money(d.discountCents)}`);
  if (d.taxCents) p.pair("Tax", d.money(d.taxCents));
  p.bold(true).size(true).pair("TOTAL", d.money(d.totalCents), opts.width === 58 ? 16 : 24).size(false).bold(false);
  p.pair("Payment", d.payment);
  if (d.dueCents) {
    p.pair("Paid", d.money(d.paidCents ?? 0));
    p.bold(true).pair("Balance due", d.money(d.dueCents)).bold(false);
  }
  p.rule();
  if (d.footer) p.align("center").wrap(d.footer).align("left");
  if (d.qrUrl) p.align("center").qr(d.qrUrl, opts.width === 58 ? 4 : 6).line().align("left");
  p.align("center").line("Thank you!").align("left");
  return p.feed(4).cut().build();
}
