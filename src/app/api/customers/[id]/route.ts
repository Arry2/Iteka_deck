import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { customers } from "@/db/schema";
import { deleteReturning, updateReturning } from "@/db/crud";
import { ApiError, auth, jsonError, logActivity, parseId, readJson, requireManager, requirePermission } from "@/lib/api-helpers";
import { parseCustomerInput, type CustomerBody } from "@/lib/customer-input";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Params) {
  try {
    const session = await auth();
    const { orgId, canManage } = requirePermission(session, "customers.write");
    const customerId = parseId((await params).id, "customer id");
    const input = parseCustomerInput(await readJson<CustomerBody>(request));
    if ("creditLimitCents" in input && !canManage) throw new ApiError("Only owners and admins can set a credit limit.", 403, "forbidden");

    const updated = await updateReturning(customers, customerId, input, {
      where: eq(customers.organizationId, orgId),
    });
    if (!updated) throw new ApiError("Customer not found.", 404, "not_found");

    await logActivity(orgId, session.user.id, session.user.name, "updated", "customer", `Updated ${updated.name}`);
    return NextResponse.json({ customer: updated });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(_request: Request, { params }: Params) {
  try {
    const session = await auth();
    const { orgId } = requireManager(session);
    const customerId = parseId((await params).id, "customer id");

    const deleted = await deleteReturning(customers, customerId, { where: eq(customers.organizationId, orgId) });
    if (!deleted) throw new ApiError("Customer not found.", 404, "not_found");

    await logActivity(orgId, session.user.id, session.user.name, "deleted", "customer", `Deleted ${deleted.name}`);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
