import { NextResponse } from "next/server";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { expenses } from "@/db/schema";
import { updateWhere } from "@/db/crud";
import { ApiError, auth, jsonError, logActivity, optionalString, parseId, readJson, requireManager } from "@/lib/api-helpers";
import { lockedUntil, zLabel } from "@/lib/day-close";
import { formatMoney } from "@/lib/format";

export const dynamic = "force-dynamic";
type Params = { params: Promise<{ id: string }> };

/** Void an expense entered by mistake (owners and admins). It stays in the history, crossed out. */
export async function DELETE(request: Request, { params }: Params) {
  try {
    const session = await auth();
    const { orgId } = requireManager(session);
    const id = parseId((await params).id, "expense id");
    const body = await readJson<{ reason?: string }>(request).catch(() => ({ reason: undefined }));
    const reason = optionalString(body.reason, 240);
    if (!reason) throw new ApiError("Say why you're voiding it, e.g. \"Entered twice\".", 422, "validation");
    const [row] = await db.select().from(expenses).where(and(eq(expenses.id, id), eq(expenses.organizationId, orgId))).limit(1);
    if (!row) throw new ApiError("Expense not found.", 404, "not_found");
    if (row.voidedAt) throw new ApiError("This expense is already voided.", 409, "conflict");
    const lock = await lockedUntil(orgId);
    if (lock && row.spentAt.getTime() <= lock.at.getTime()) {
      throw new ApiError(`This expense is in a closed day (${zLabel(lock.number)}), so it can't be voided.`, 409, "day_closed");
    }
    const changed = await updateWhere(
      expenses,
      { voidedAt: new Date(), voidedByName: session.user.name.slice(0, 120), voidReason: reason },
      and(eq(expenses.id, id), eq(expenses.organizationId, orgId), isNull(expenses.voidedAt)),
    );
    if (!changed) throw new ApiError("This expense was just voided.", 409, "conflict");
    await logActivity(orgId, session.user.id, session.user.name, "voided", "expense", `Voided expense ${formatMoney(row.amountCents, session.org.currency)} (${row.description}): ${reason}`);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
