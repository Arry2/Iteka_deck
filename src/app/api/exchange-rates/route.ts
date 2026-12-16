import { NextResponse } from "next/server";
import { ApiError, auth, jsonError, readJson, requireManager, requireOrg } from "@/lib/api-helpers";
import { listRates, refreshMarketRates, removeRate, setManualRate, applyMarketRate } from "@/lib/fx";

export const dynamic = "force-dynamic";

const out = (rows: Awaited<ReturnType<typeof listRates>>) =>
  rows.sort((a, b) => a.currency.localeCompare(b.currency)).map((r) => ({ currency: r.currency, rate: r.rate, source: r.source, updatedAt: r.updatedAt }));

export async function GET() {
  try {
    const session = await auth();
    const { orgId } = requireOrg(session);
    return NextResponse.json({ base: session.org.currency, rates: out(await listRates(orgId)) });
  } catch (error) {
    return jsonError(error);
  }
}

/** { action: "refresh" } | { action: "set", currency, rate } | { action: "market", currency } | { action: "remove", currency } */
export async function POST(request: Request) {
  try {
    const session = await auth();
    const { orgId } = requireManager(session);
    const body = await readJson<{ action?: string; currency?: string; rate?: string | number }>(request);
    const currency = String(body.currency ?? "").toUpperCase();
    switch (body.action) {
      case "refresh":
        await refreshMarketRates(orgId);
        break;
      case "set":
        await setManualRate(orgId, currency, body.rate);
        break;
      case "market":
        await applyMarketRate(orgId, currency);
        break;
      case "remove":
        await removeRate(orgId, currency);
        break;
      default:
        throw new ApiError("Unknown action.", 422, "validation");
    }
    return NextResponse.json({ base: session.org.currency, rates: out(await listRates(orgId)) });
  } catch (error) {
    return jsonError(error);
  }
}
