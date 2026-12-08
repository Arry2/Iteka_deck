import { NextResponse } from "next/server";
import { auth, jsonError, requireOrg, requirePermission } from "@/lib/api-helpers";
import { listProofs, type SourceType } from "@/lib/balances";

export const dynamic = "force-dynamic";

/** GET ?status=pending|all — customers' proofs of payment this person may review. */
export async function GET(request: Request) {
  try {
    const session = await auth();
    const { orgId } = requireOrg(session);
    // Order proofs for people who handle sales, hire proofs for people who handle bookings.
    const allowed = (["sale", "booking"] as SourceType[]).filter((type) => {
      try {
        requirePermission(session, type === "sale" ? "sales.write" : "bookings.write");
        return true;
      } catch {
        return false;
      }
    });
    const status = new URL(request.url).searchParams.get("status") === "all" ? "all" : "pending";
    return NextResponse.json({ proofs: await listProofs(orgId, status, allowed) });
  } catch (error) {
    return jsonError(error);
  }
}
