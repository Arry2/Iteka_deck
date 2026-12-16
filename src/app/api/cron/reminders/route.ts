import { NextResponse } from "next/server";
import { createHash, timingSafeEqual } from "node:crypto";
import { ensureSchema } from "@/db/bootstrap";
import { jsonError } from "@/lib/api-helpers";
import { runReminders } from "@/lib/reminders";
import { refreshAllMarketRates } from "@/lib/fx";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Constant-time comparison of the bearer token with CRON_SECRET. */
function authorised(request: Request) {
  const secret = process.env.CRON_SECRET ?? "";
  if (secret.length < 16) return false;
  const given = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(secret).digest();
  return timingSafeEqual(a, b);
}

/** GET — Vercel Cron calls this daily with `Authorization: Bearer $CRON_SECRET`. */
export async function GET(request: Request) {
  try {
    if (!authorised(request)) return NextResponse.json({ error: "Not found." }, { status: 404 });
    await ensureSchema();
    const sent = await runReminders();
    // Daily exchange rates for companies that use foreign currencies (never blocks the reminders).
    const fxCompanies = await refreshAllMarketRates().catch(() => 0);
    return NextResponse.json({ ok: true, sent, fxCompanies });
  } catch (error) {
    return jsonError(error);
  }
}
