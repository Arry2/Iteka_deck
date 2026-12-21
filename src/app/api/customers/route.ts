import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { customers } from "@/db/schema";
import { insertReturning } from "@/db/crud";
import { ApiError, assertWithinLimit, auth, jsonError, logActivity, readJson, requireOrg, requirePermission } from "@/lib/api-helpers";
import { parseCustomerInput, type CustomerBody } from "@/lib/customer-input";
import { openDebts } from "@/lib/credit";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await auth();
    const { orgId } = requireOrg(session);
    const rows = await db
      .select()
      .from(customers)
      .where(eq(customers.organizationId, orgId))
      .orderBy(desc(customers.createdAt));
    // What each customer still owes on unpaid counter sales and vehicle hire (ideni).
    const owed = new Map<number, number>();
    for (const d of await openDebts(orgId)) if (d.customerId) owed.set(d.customerId, (owed.get(d.customerId) ?? 0) + d.dueCents);
    return NextResponse.json({ customers: rows.map((c) => ({ ...c, owedCents: owed.get(c.id) ?? 0 })) });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const session = await auth();
    const { orgId, canManage } = requirePermission(session, "customers.write");
    const input = parseCustomerInput(await readJson<CustomerBody>(request));
    if ("creditLimitCents" in input && !canManage) throw new ApiError("Only owners and admins can set a credit limit.", 403, "forbidden");

    await assertWithinLimit(session, "customers");

    const created = await insertReturning(customers, {
      organizationId: orgId,
      ...input,
      createdBy: session.user.id,
    });
    await logActivity(orgId, session.user.id, session.user.name, "created", "customer", `Added ${created.name}`);
    return NextResponse.json({ customer: created }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
