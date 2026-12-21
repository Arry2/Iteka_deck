import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { dayClosings } from "@/db/schema";
import { auth, jsonError, requireOrg } from "@/lib/api-helpers";
import { zLabel } from "@/lib/day-close";

export const dynamic = "force-dynamic";

/** The company's Z reports, newest first. */
export async function GET(request: Request) {
  try {
    const session = await auth();
    const { orgId } = requireOrg(session);
    const limit = Math.min(Math.max(Number(new URL(request.url).searchParams.get("limit")) || 60, 1), 400);
    const rows = await db
      .select({
        id: dayClosings.id,
        number: dayClosings.number,
        businessDay: dayClosings.businessDay,
        openedAt: dayClosings.openedAt,
        closedAt: dayClosings.closedAt,
        closedByName: dayClosings.closedByName,
        netSalesCents: dayClosings.netSalesCents,
        cashExpectedCents: dayClosings.cashExpectedCents,
        cashCountedCents: dayClosings.cashCountedCents,
        differenceCents: dayClosings.differenceCents,
        note: dayClosings.note,
      })
      .from(dayClosings)
      .where(and(eq(dayClosings.organizationId, orgId)))
      .orderBy(desc(dayClosings.number))
      .limit(limit);
    return NextResponse.json({ closings: rows.map((r) => ({ ...r, label: zLabel(r.number) })) });
  } catch (error) {
    return jsonError(error);
  }
}
