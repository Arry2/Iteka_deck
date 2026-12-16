import { NextResponse } from "next/server";
import { auth, jsonError, parseId, readJson, requirePermission } from "@/lib/api-helpers";
import { issueTaxReceipt } from "@/lib/tax-receipts";
import { encodeId } from "@/lib/opaque-id";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** POST { kind?: "sale" | "refund", customerTin? } — issues (or retries) the sale's tax receipt. */
export async function POST(request: Request, { params }: Params) {
  try {
    const session = await auth();
    const { orgId } = requirePermission(session, "sales.write");
    const saleId = parseId((await params).id, "sale id");
    const body = await readJson<{ kind?: string; customerTin?: string }>(request).catch(() => ({}) as { kind?: string; customerTin?: string });
    const receipt = await issueTaxReceipt(orgId, saleId, body.kind === "refund" ? "refund" : "sale", { customerTin: body.customerTin });
    return NextResponse.json({
      receipt: { id: encodeId("receipt", receipt.id), number: receipt.number, type: receipt.receiptType, status: receipt.status, lastError: receipt.lastError },
    });
  } catch (error) {
    return jsonError(error);
  }
}
