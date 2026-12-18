import "server-only";

/**
 * Tax receipts for Rwanda's EBM (Electronic Billing Machine) system.
 *
 * Every sale can have one tax receipt (and one more if it is refunded). Each
 * product carries an RRA tax band:
 *   A  exempt (0 %)   B  standard VAT (the company tax rate, 18 % in Rwanda)
 *   C  zero-rated / export (0 %)   D  not subject to VAT (0 %)
 *
 * Modes (Settings → Tax receipts):
 *   off       no tax receipts
 *   training  practice receipts, clearly marked, never sent to RRA — use while
 *             waiting for RRA to certify the company's connection
 *   live      each receipt is sent to the company's RRA-certified VSDC (Virtual
 *             Sales Data Controller), which signs it; the signature, internal
 *             data and SDC details are printed on the receipt with a QR code.
 *
 * RRA must certify a company's invoicing system before it may issue live
 * receipts. The VSDC request below follows RRA's VSDC JSON layout
 * (trnsSales/saveSales); confirm the field mapping during certification.
 */
import { and, eq, max } from "drizzle-orm";
import { db } from "@/db";
import { customers, products, saleItems, sales, settings, taxReceipts, type TaxReceipt } from "@/db/schema";
import { insertReturning, updateReturning, withTransaction } from "@/db/crud";
import { ApiError, isUniqueViolation } from "@/lib/api-helpers";

export type TaxBand = "A" | "B" | "C" | "D";
export const TAX_BANDS: Record<TaxBand, { name: string; standard: boolean }> = {
  A: { name: "Exempt", standard: false },
  B: { name: "Standard VAT", standard: true },
  C: { name: "Zero-rated", standard: false },
  D: { name: "Not subject to VAT", standard: false },
};
export const bandOf = (v: unknown): TaxBand => (["A", "B", "C", "D"].includes(String(v)) ? (String(v) as TaxBand) : "B");

export type ReceiptLine = { name: string; code: string; band: TaxBand; quantity: number; unitCents: number; totalCents: number };
export type BandTotal = { band: TaxBand; ratePct: number; taxableCents: number; taxCents: number };
export type ReceiptBreakdown = { lines: ReceiptLine[]; discountCents: number; bands: BandTotal[]; paymentMethod: string };

export type EbmSettings = { mode: "off" | "training" | "live"; tin: string | null; branchId: string; deviceNo: string | null; vsdcUrl: string | null; taxRateBp: number; companyName: string; address: string | null; phone: string | null };

export async function ebmSettings(orgId: number): Promise<EbmSettings> {
  const [row] = await db.select().from(settings).where(eq(settings.organizationId, orgId)).limit(1);
  const mode = row?.ebmMode === "training" || row?.ebmMode === "live" ? row.ebmMode : "off";
  return {
    mode,
    tin: row?.taxId ?? null,
    branchId: row?.ebmBranchId || "00",
    deviceNo: row?.ebmDeviceNo ?? null,
    vsdcUrl: row?.ebmVsdcUrl ?? null,
    taxRateBp: row?.taxRate ?? 0,
    companyName: row?.companyName ?? "",
    address: row?.address ?? null,
    phone: row?.phone ?? null,
  };
}

/**
 * Splits a sale into RRA tax bands. Receipt prices include tax, the way EBM
 * receipts show them. Band B's tax is the sale's own tax, so the receipt always
 * adds up to exactly what the customer paid.
 */
export function buildBreakdown(
  sale: { subtotalCents: number; discountCents: number; taxCents: number; totalCents: number; paymentMethod: string },
  items: Array<{ productName: string; quantity: number; unitPriceCents: number; lineTotalCents: number; band: TaxBand; code: string }>,
  taxRateBp: number,
): ReceiptBreakdown {
  const rate = taxRateBp / 10000;
  const incl = (cents: number, band: TaxBand) => (band === "B" ? Math.round(cents * (1 + rate)) : cents);
  const lines: ReceiptLine[] = items.map((i) => ({
    name: i.productName,
    code: i.code,
    band: i.band,
    quantity: i.quantity,
    unitCents: incl(i.unitPriceCents, i.band),
    totalCents: incl(i.lineTotalCents, i.band),
  }));
  const share = (cents: number) => (sale.subtotalCents > 0 ? (sale.discountCents * cents) / sale.subtotalCents : 0);
  const bands: BandTotal[] = (["A", "B", "C", "D"] as TaxBand[]).map((band) => {
    const net = items.filter((i) => i.band === band).reduce((s, i) => s + i.lineTotalCents, 0);
    const afterDiscount = Math.round(net - share(net));
    const taxCents = band === "B" ? sale.taxCents : 0;
    return { band, ratePct: band === "B" ? taxRateBp / 100 : 0, taxableCents: afterDiscount + taxCents, taxCents };
  });
  // Rounding: make the bands add up to the sale total exactly (adjust the biggest band).
  const sum = bands.reduce((s, b) => s + b.taxableCents, 0);
  const diff = sale.totalCents - sum;
  if (diff !== 0) {
    const biggest = bands.reduce((a, b) => (b.taxableCents > a.taxableCents ? b : a));
    biggest.taxableCents += diff;
  }
  const discountIncl = Math.max(0, lines.reduce((s, l) => s + l.totalCents, 0) - sale.totalCents);
  return { lines, discountCents: discountIncl, bands, paymentMethod: sale.paymentMethod };
}

async function loadSale(orgId: number, saleId: number) {
  const [row] = await db
    .select({ sale: sales, customerName: customers.name, customerTin: customers.tin, customerPhone: customers.phone })
    .from(sales)
    .leftJoin(customers, eq(customers.id, sales.customerId))
    .where(and(eq(sales.id, saleId), eq(sales.organizationId, orgId)))
    .limit(1);
  if (!row) throw new ApiError("Sale not found.", 404, "not_found");
  const items = await db
    .select({ item: saleItems, taxType: products.taxType, sku: products.sku })
    .from(saleItems)
    .leftJoin(products, eq(products.id, saleItems.productId))
    .where(eq(saleItems.saleId, saleId));
  return {
    sale: row.sale,
    customerName: row.customerName,
    customerTin: row.customerTin,
    customerPhone: row.customerPhone,
    items: items.map((r) => ({
      productName: r.item.productName,
      quantity: r.item.quantity,
      unitPriceCents: r.item.unitPriceCents,
      lineTotalCents: r.item.lineTotalCents,
      band: bandOf(r.taxType),
      code: r.sku ?? `ITEM-${r.item.productId ?? r.item.id}`,
    })),
  };
}

type BuyerOpts = { customerTin?: string | null; customerPhone?: string | null };

const cleanPhone = (p: string | null | undefined) => (p ? p.replace(/[^\d+]/g, "").slice(0, 20) || null : null);
const cleanTin = (t: string | null | undefined) => (t ? t.replace(/\D/g, "").slice(0, 20) || null : null);

/** All receipts of one sale, newest revision first. */
async function receiptsOf(orgId: number, saleId: number) {
  const rows = await db.select().from(taxReceipts).where(and(eq(taxReceipts.organizationId, orgId), eq(taxReceipts.saleId, saleId)));
  return rows.sort((a, b) => b.revision - a.revision || b.id - a.id);
}

async function insertReceipt(orgId: number, saleId: number, values: Omit<typeof taxReceipts.$inferInsert, "organizationId" | "saleId" | "number">) {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      return await withTransaction(async (tx) => {
        const [top] = await tx.select({ n: max(taxReceipts.number) }).from(taxReceipts).where(eq(taxReceipts.organizationId, orgId));
        return insertReturning(taxReceipts, { organizationId: orgId, saleId, number: Number(top?.n ?? 0) + 1, ...values }, tx);
      });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      // Two receipts raced for the same number, or for the same sale: look again.
      const [again] = (await receiptsOf(orgId, saleId)).filter((r) => r.receiptType === values.receiptType && r.revision === (values.revision ?? 0));
      if (again) return again;
    }
  }
  throw new ApiError("Couldn't number the receipt. Try again.", 409, "conflict");
}

async function readyConfig(orgId: number) {
  const cfg = await ebmSettings(orgId);
  if (cfg.mode === "off") throw new ApiError("Tax receipts are turned off. Turn them on in Settings → Tax receipts.", 409, "ebm_off");
  if (cfg.mode === "live" && (!cfg.tin || !cfg.vsdcUrl || !cfg.deviceNo)) {
    throw new ApiError("Add your TIN, VSDC address and device number in Settings → Tax receipts first.", 409, "ebm_setup");
  }
  return cfg;
}

/**
 * Issues the tax receipt for a sale (kind "sale") or for its refund (kind "refund").
 * Safe to call twice: the second call returns the first receipt, retrying the
 * VSDC if signing failed last time. The buyer's TIN comes from `opts`, else the
 * TIN saved on the sale, else the customer's; the phone from `opts` or the customer.
 */
export async function issueTaxReceipt(orgId: number, saleId: number, kind: "sale" | "refund", opts: BuyerOpts = {}) {
  const cfg = await readyConfig(orgId);
  const { sale, customerName, customerTin: savedTin, customerPhone: savedPhone, items } = await loadSale(orgId, saleId);
  if (kind === "sale" && sale.status !== "paid") throw new ApiError("A tax receipt is issued once the sale is paid in full.", 409, "not_ready");
  if (kind === "refund" && sale.status !== "refunded") throw new ApiError("Only a refunded sale gets a refund receipt.", 409, "not_ready");
  const prefix = cfg.mode === "live" ? "N" : "T";
  const all = await receiptsOf(orgId, saleId);
  const latestSale = all.find((r) => r.receiptType === `${prefix}S`);

  if (kind === "sale") {
    if (latestSale) {
      if (latestSale.status === "failed" || latestSale.status === "pending") {
        // Not accepted by the VSDC yet: a TIN typed now can still go on it.
        const tin = cleanTin(opts.customerTin);
        const fresh = tin && tin !== latestSale.customerTin ? await updateReturning(taxReceipts, latestSale.id, { customerTin: tin }) : latestSale;
        return sign(orgId, fresh ?? latestSale, cfg);
      }
      return latestSale;
    }
  } else {
    if (!latestSale) throw new ApiError("This sale never had a tax receipt, so no refund receipt is needed.", 409, "not_ready");
    const done = all.find((r) => r.receiptType === `${prefix}R` && r.revision === latestSale.revision);
    if (done) return done.status === "failed" || done.status === "pending" ? sign(orgId, done, cfg) : done;
  }

  const breakdown = buildBreakdown(sale, items, cfg.taxRateBp);
  const row = await insertReceipt(orgId, saleId, {
    receiptType: `${prefix}${kind === "sale" ? "S" : "R"}`,
    revision: kind === "sale" ? 0 : latestSale!.revision,
    originalNumber: kind === "refund" ? latestSale!.number : null,
    status: cfg.mode === "live" ? "pending" : "training",
    // A refund carries the same buyer as the receipt it cancels.
    customerTin: kind === "refund" ? latestSale!.customerTin : cleanTin(opts.customerTin) ?? cleanTin(sale.buyerTin) ?? cleanTin(savedTin),
    customerName: kind === "refund" ? latestSale!.customerName : customerName ?? null,
    customerPhone: kind === "refund" ? latestSale!.customerPhone : cleanPhone(opts.customerPhone) ?? cleanPhone(savedPhone),
    breakdown: JSON.stringify(breakdown),
    totalCents: kind === "refund" ? -sale.totalCents : sale.totalCents,
    taxCents: kind === "refund" ? -sale.taxCents : sale.taxCents,
  });
  return cfg.mode === "live" && (row.status === "pending" || row.status === "failed") ? sign(orgId, row, cfg) : row;
}

/**
 * Corrects the buyer on a sale whose tax receipt is already signed, the way
 * RRA requires: the signed receipt is cancelled with a refund receipt, then
 * a new sale receipt is issued with the right TIN/phone. A receipt the VSDC
 * hasn't accepted yet is simply updated and sent again.
 */
export async function correctBuyerDetails(orgId: number, saleId: number, opts: BuyerOpts) {
  const cfg = await readyConfig(orgId);
  const tin = cleanTin(opts.customerTin);
  const phone = cleanPhone(opts.customerPhone);
  const { sale, customerName, items } = await loadSale(orgId, saleId);
  if (sale.status !== "paid") throw new ApiError("Only a paid sale's receipt can be corrected.", 409, "not_ready");
  const prefix = cfg.mode === "live" ? "N" : "T";
  const all = await receiptsOf(orgId, saleId);
  const current = all.find((r) => r.receiptType === `${prefix}S`);
  if (!current) throw new ApiError("This sale has no tax receipt yet. Issue it with the right TIN instead.", 409, "not_ready");
  if (current.customerTin === tin && (current.customerPhone ?? null) === phone) {
    throw new ApiError("Those are already the buyer details on the receipt.", 409, "unchanged");
  }
  // Keep the sale in step, so receipts issued later carry the same TIN.
  await db.update(sales).set({ buyerTin: tin }).where(and(eq(sales.id, saleId), eq(sales.organizationId, orgId)));

  if (current.status === "failed" || current.status === "pending") {
    const fresh = await updateReturning(taxReceipts, current.id, { customerTin: tin, customerPhone: phone });
    return { cancelled: null, receipt: await sign(orgId, fresh ?? current, cfg) };
  }

  // 1. Cancel the signed receipt with a refund receipt (same buyer, same amounts).
  let refund = all.find((r) => r.receiptType === `${prefix}R` && r.revision === current.revision);
  if (!refund) {
    refund = await insertReceipt(orgId, saleId, {
      receiptType: `${prefix}R`,
      revision: current.revision,
      originalNumber: current.number,
      status: cfg.mode === "live" ? "pending" : "training",
      customerTin: current.customerTin,
      customerName: current.customerName,
      customerPhone: current.customerPhone,
      breakdown: current.breakdown,
      totalCents: -Math.abs(current.totalCents),
      taxCents: -Math.abs(current.taxCents),
    });
  }
  if (refund.status === "pending" || refund.status === "failed") refund = await sign(orgId, refund, cfg);
  if (refund.status === "failed") {
    throw new ApiError(`The VSDC didn't accept the cancelling receipt: ${refund.lastError ?? "no answer"}. Try again.`, 502, "vsdc_failed");
  }

  // 2. The new sale receipt with the right buyer.
  const replacement = await insertReceipt(orgId, saleId, {
    receiptType: `${prefix}S`,
    revision: current.revision + 1,
    originalNumber: current.number,
    status: cfg.mode === "live" ? "pending" : "training",
    customerTin: tin,
    customerName: customerName ?? current.customerName,
    customerPhone: phone,
    breakdown: JSON.stringify(buildBreakdown(sale, items, cfg.taxRateBp)),
    totalCents: sale.totalCents,
    taxCents: sale.taxCents,
  });
  const receipt = cfg.mode === "live" && (replacement.status === "pending" || replacement.status === "failed") ? await sign(orgId, replacement, cfg) : replacement;
  return { cancelled: refund, receipt };
}

/* ------------------------------------------------------------------ */
/* VSDC connection                                                     */
/* ------------------------------------------------------------------ */

// RRA payment type codes: 01 cash, 02 credit, 03 cash/credit, 04 bank, 05 card, 06 mobile money, 07 other.
const PAY_CODES: Record<string, string> = { cash: "01", credit: "02", bank_transfer: "04", bank: "04", card: "05", mobile_money: "06", wallet: "06", momo: "06" };
const rraDate = (d: Date) => {
  // VSDC dates are Rwanda time (UTC+2): yyyyMMddHHmmss
  const k = new Date(d.getTime() + 2 * 3600_000).toISOString();
  return k.slice(0, 19).replace(/[-T:]/g, "");
};
const units = (cents: number) => Math.round(cents) / 100;

export function vsdcSalePayload(cfg: EbmSettings, receipt: TaxReceipt, sale: { reference: string; soldAt: Date }) {
  const b = JSON.parse(receipt.breakdown) as ReceiptBreakdown;
  const refund = receipt.receiptType.endsWith("R");
  const band = (x: TaxBand) => b.bands.find((t) => t.band === x)!;
  return {
    tin: cfg.tin,
    bhfId: cfg.branchId,
    invcNo: receipt.number,
    orgInvcNo: refund ? (receipt.originalNumber ?? 0) : 0,
    custTin: receipt.customerTin,
    custNm: receipt.customerName,
    salesTyCd: "N",
    rcptTyCd: refund ? "R" : "S",
    pmtTyCd: PAY_CODES[(b.paymentMethod || "cash").toLowerCase()] ?? "01",
    salesSttsCd: "02",
    cfmDt: rraDate(receipt.createdAt),
    salesDt: rraDate(sale.soldAt).slice(0, 8),
    totItemCnt: b.lines.length,
    ...Object.fromEntries((["A", "B", "C", "D"] as TaxBand[]).flatMap((x) => [
      [`taxblAmt${x}`, units(band(x).taxableCents)],
      [`taxRt${x}`, band(x).ratePct],
      [`taxAmt${x}`, units(band(x).taxCents)],
    ])),
    totTaxblAmt: units(Math.abs(receipt.totalCents)),
    totTaxAmt: units(Math.abs(receipt.taxCents)),
    totAmt: units(Math.abs(receipt.totalCents)),
    prchrAcptcYn: "N",
    remark: sale.reference,
    regrId: "itekadeck",
    regrNm: "Itekadeck",
    modrId: "itekadeck",
    modrNm: "Itekadeck",
    receipt: { custTin: receipt.customerTin, custMblNo: receipt.customerPhone, rptNo: receipt.number, trdeNm: cfg.companyName, adrs: cfg.address, topMsg: cfg.companyName, btmMsg: "Thank you", prchrAcptcYn: "N" },
    itemList: b.lines.map((l, i) => ({
      itemSeq: i + 1,
      itemCd: l.code,
      itemNm: l.name,
      qty: l.quantity,
      prc: units(l.unitCents),
      splyAmt: units(l.totalCents),
      dcRt: 0,
      dcAmt: 0,
      taxTyCd: l.band,
      taxblAmt: units(l.totalCents),
      taxAmt: l.band === "B" && cfg.taxRateBp ? units(Math.round(l.totalCents - l.totalCents / (1 + cfg.taxRateBp / 10000))) : 0,
      totAmt: units(l.totalCents),
    })),
  };
}

async function sign(orgId: number, receipt: TaxReceipt, cfg: EbmSettings): Promise<TaxReceipt> {
  const [sale] = await db.select({ reference: sales.reference, soldAt: sales.soldAt }).from(sales).where(and(eq(sales.id, receipt.saleId), eq(sales.organizationId, orgId))).limit(1);
  const base = (cfg.vsdcUrl ?? "").replace(/\/+$/, "");
  let update: Partial<TaxReceipt>;
  try {
    const res = await fetch(`${base}/trnsSales/saveSales`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(vsdcSalePayload(cfg, receipt, sale ?? { reference: "", soldAt: receipt.createdAt })),
      signal: AbortSignal.timeout(15_000),
    });
    const data = (await res.json().catch(() => ({}))) as { resultCd?: string; resultMsg?: string; data?: Record<string, unknown> };
    if (!res.ok || data.resultCd !== "000" || !data.data) throw new Error(data.resultMsg || `The VSDC answered ${res.status}.`);
    const d = data.data;
    const str = (k: string) => (d[k] === undefined || d[k] === null ? null : String(d[k]).slice(0, 120));
    const when = str("vsdcRcptPbctDate");
    update = {
      status: "signed",
      sdcId: str("sdcId"),
      sdcReceiptNo: str("rcptNo"),
      sdcTotalReceiptNo: str("totRcptNo"),
      internalData: str("intrlData"),
      signature: str("rcptSign"),
      mrc: str("mrcNo") ?? cfg.deviceNo,
      sdcAt: when && /^\d{14}$/.test(when) ? new Date(Date.UTC(+when.slice(0, 4), +when.slice(4, 6) - 1, +when.slice(6, 8), +when.slice(8, 10) - 2, +when.slice(10, 12), +when.slice(12, 14))) : new Date(),
      lastError: null,
    };
  } catch (error) {
    update = { status: "failed", lastError: (error instanceof Error ? error.message : String(error)).slice(0, 500) };
  }
  const row = await updateReturning(taxReceipts, receipt.id, { ...update, attempts: receipt.attempts + 1 }, { where: eq(taxReceipts.organizationId, orgId) });
  return row ?? { ...receipt, ...update };
}

/** "Test connection" in Settings: asks the VSDC who it is. */
export async function testVsdc(cfg: { tin: string | null; branchId: string; deviceNo: string | null; vsdcUrl: string | null }) {
  if (!cfg.vsdcUrl || !cfg.tin || !cfg.deviceNo) throw new ApiError("Enter your TIN, the VSDC address and the device number.", 422, "validation");
  const res = await fetch(`${cfg.vsdcUrl.replace(/\/+$/, "")}/initializer/selectInitInfo`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ tin: cfg.tin, bhfId: cfg.branchId, dvcSrlNo: cfg.deviceNo }),
    signal: AbortSignal.timeout(10_000),
  }).catch((e: unknown) => {
    throw new ApiError(`Couldn't reach the VSDC: ${e instanceof Error ? e.message : String(e)}`, 502, "vsdc_unreachable");
  });
  const data = (await res.json().catch(() => ({}))) as { resultCd?: string; resultMsg?: string };
  if (!res.ok || !["000", "902"].includes(String(data.resultCd))) {
    throw new ApiError(`The VSDC said: ${data.resultMsg ?? `error ${res.status}`}`, 502, "vsdc_error");
  }
  return { ok: true, message: data.resultMsg ?? "Connected" };
}

/** The text in a receipt's QR code: enough for RRA or the customer to check it. */
export function receiptQrText(r: TaxReceipt, tin: string | null) {
  if (r.receiptType.startsWith("T")) return `TRAINING RECEIPT ${r.number} - not a tax receipt`;
  if (r.status !== "signed") return `UNSIGNED RECEIPT ${r.number} - not yet valid`;
  const at = r.sdcAt ? rraDate(r.sdcAt) : "";
  return [at, r.sdcId, `${r.sdcReceiptNo}/${r.sdcTotalReceiptNo} ${r.receiptType}`, r.internalData, r.signature, tin].join("#");
}
