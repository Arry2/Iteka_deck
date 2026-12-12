import { NextResponse } from "next/server";
import { auth, jsonError, requireOrg } from "@/lib/api-helpers";
import { aiAllowance, aiEnabled } from "@/lib/ai";

export const dynamic = "force-dynamic";

/** GET — is AI available to this company, and how much of this month's allowance is left. */
export async function GET() {
  try {
    const session = await auth();
    const { orgId } = requireOrg(session);
    const included = session.entitlements.isOwner || session.entitlements.modules.ai;
    return NextResponse.json({
      enabled: aiEnabled(),
      included,
      plan: session.entitlements.planName,
      allowance: included && !session.entitlements.isOwner ? await aiAllowance(orgId, session.entitlements.plan) : null,
    });
  } catch (error) {
    return jsonError(error);
  }
}
