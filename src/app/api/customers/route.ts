import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { customers } from "@/db/schema";
import { insertReturning } from "@/db/crud";
import { assertWithinLimit, auth, jsonError, logActivity, readJson, requireOrg, requirePermission } from "@/lib/api-helpers";
import { parseCustomerInput, type CustomerBody } from "@/lib/customer-input";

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
    return NextResponse.json({ customers: rows });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const session = await auth();
    const { orgId } = requirePermission(session, "customers.write");
    const input = parseCustomerInput(await readJson<CustomerBody>(request));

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
