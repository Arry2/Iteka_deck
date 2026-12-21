import { NextResponse } from "next/server";
import { auth, jsonError, requireOrg } from "@/lib/api-helpers";
import { debtors } from "@/lib/credit";

export const dynamic = "force-dynamic";

/** Customers who owe money (ideni), biggest first, with how long it's been owed. */
export async function GET() {
  try {
    const session = await auth();
    const { orgId } = requireOrg(session, { write: false });
    return NextResponse.json(await debtors(orgId));
  } catch (error) {
    return jsonError(error);
  }
}
