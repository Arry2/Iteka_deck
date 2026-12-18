import { NextResponse } from "next/server";
import { ApiError, auth, jsonError, parseId, readJson, requirePermission } from "@/lib/api-helpers";
import { correctBuyerDetails, issueTaxReceipt } from "@/lib/tax-receipts";
import { decodeId, encodeId } from "@/lib/opaque-id";
import { normaliseTin, TIN_HINT } from "@/lib/tin";
import type { TaxReceipt } from "@/db/schema";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };
type Body = { kind?: string; customerTin?: string | null; customerPhone?: string | null };

const out = (r: TaxReceipt) => ({
  id: encodeId("receipt", r.id),
  number: r.number,
  type: r.receiptType,
  status: r.status,
  revision: r.revision,
  originalNumber: r.originalNumber,
  customerTin: r.customerTin,
  lastError: r.lastError,
});

/**
 * POST { kind?: "sale" | "refund" | "correct", customerTin?, customerPhone? }
 * - sale / refund: issues (or retries) the sale's tax receipt
 * - correct: fixes the buyer's TIN/phone on a signed receipt (refund receipt + new receipt)
 */
export async function POST(request: Request, { params }: Params) {
  try {
    const session = await auth();
    const { orgId } = requirePermission(session, "sales.write");
    // The sale page sends the sale's public id; scripts and tests may send the number.
    const raw = (await params).id;
    const saleId = /^\d+$/.test(raw) ? parseId(raw, "sale id") : decodeId("sale", raw);
    if (!saleId) throw new ApiError("Invalid sale id.", 400, "bad_request");
    const body = await readJson<Body>(request).catch(() => ({}) as Body);
    const tin = normaliseTin(body.customerTin);
    if (tin === false) throw new ApiError(`Check the buyer's TIN. ${TIN_HINT}`, 422, "validation");
    const phone = String(body.customerPhone ?? "").trim();
    if (phone && !/^[+0-9 ()-]{7,20}$/.test(phone)) throw new ApiError("Enter a valid phone number.", 422, "validation");
    if (body.kind === "correct") {
      const { cancelled, receipt } = await correctBuyerDetails(orgId, saleId, { customerTin: tin, customerPhone: phone || null });
      return NextResponse.json({ receipt: out(receipt), cancelled: cancelled ? out(cancelled) : null });
    }
    const receipt = await issueTaxReceipt(orgId, saleId, body.kind === "refund" ? "refund" : "sale", { customerTin: tin, customerPhone: phone || null });
    return NextResponse.json({ receipt: out(receipt) });
  } catch (error) {
    return jsonError(error);
  }
}
