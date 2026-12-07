import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { stockAdjustments } from "@/db/schema";
import { withTransaction } from "@/db/crud";
import { ApiError, assertModule, auth, jsonError, logActivity, parseId, requireManager } from "@/lib/api-helpers";
import { applyStockDeltas } from "@/lib/inventory";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Reverses an adjustment: undoes its stock movement and removes the record. */
export async function DELETE(_request: Request, { params }: Params) {
  try {
    const session = await auth();
    const { orgId } = requireManager(session);
    assertModule(session, "stockAdjustments");
    const adjustmentId = parseId((await params).id, "adjustment id");

    const existing = await withTransaction(async (tx) => {
      const scope = and(eq(stockAdjustments.id, adjustmentId), eq(stockAdjustments.organizationId, orgId));
      const [row] = await tx.select().from(stockAdjustments).where(scope).limit(1);
      if (!row) throw new ApiError("Adjustment not found.", 404, "not_found");
      await applyStockDeltas(tx, orgId, [{ productId: row.productId, quantity: -row.quantity }]);
      await tx.delete(stockAdjustments).where(scope);
      return row;
    });

    await logActivity(orgId, session.user.id, session.user.name, "reverted", "stock", `Reversed adjustment ${existing.reference}`);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
