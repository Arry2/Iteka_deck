import { NextResponse } from "next/server";
import { auth, jsonError, parseId, readJson, requirePermission } from "@/lib/api-helpers";
import { aiFailure, finishAi, startAi } from "@/lib/ai";
import { cachedCheck, checkProof, loadProofForCheck } from "@/lib/ai-proof";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Params = { params: Promise<{ id: string }> };

/** POST { again?: boolean } — have the AI read a customer's proof of payment. */
export async function POST(request: Request, { params }: Params) {
  try {
    const session = await auth();
    const id = parseId((await params).id, "proof id");
    const proof = await loadProofForCheck(session.org?.id ?? -1, id);
    const { orgId } = requirePermission(session, proof.sourceType === "sale" ? "sales.write" : "bookings.write");
    const body = await readJson<{ again?: unknown }>(request).catch(() => ({}) as { again?: unknown });
    // Already read: show it again for free.
    const cached = cachedCheck(proof.aiCheck);
    if (cached && body.again !== true) return NextResponse.json({ check: cached, cached: true });
    const run = await startAi(session, "proof");
    try {
      const check = await checkProof(run, orgId, id, session.org.currency || "USD");
      return NextResponse.json({ check, cached: false });
    } catch (error) {
      throw aiFailure(error);
    } finally {
      await finishAi(run);
    }
  } catch (error) {
    return jsonError(error);
  }
}
