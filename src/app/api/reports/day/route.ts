import { NextResponse } from "next/server";
import { ApiError, auth, jsonError, logActivity, optionalString, parseMoney, rateLimit, readJson, requireOrg } from "@/lib/api-helpers";
import { cashExpected, closeDay, currentPeriod, zLabel } from "@/lib/day-close";
import { formatMoney } from "@/lib/format";

export const dynamic = "force-dynamic";

/** X report: everything since the last close (nothing is saved). */
export async function GET() {
  try {
    const session = await auth();
    const { orgId } = requireOrg(session);
    const { last, totals, nextNumber } = await currentPeriod(orgId);
    return NextResponse.json({
      totals,
      nextNumber: zLabel(nextNumber),
      lastClosing: last ? { id: last.id, number: zLabel(last.number), closedAt: last.closedAt, closedByName: last.closedByName } : null,
      cashExpectedCents: cashExpected(totals, 0),
    });
  } catch (error) {
    return jsonError(error);
  }
}

type Body = { openingFloat?: string | number; cashCounted?: string | number; note?: string };

/** Close day: saves the next Z report and locks everything up to now. */
export async function POST(request: Request) {
  try {
    const session = await auth();
    const { orgId } = requireOrg(session, { write: true });
    await rateLimit(`close-day:${orgId}`, 30, 60 * 60_000);
    const body = await readJson<Body>(request);
    if (body.cashCounted === undefined || String(body.cashCounted).trim() === "") {
      throw new ApiError("Count the cash in the drawer and enter the amount.", 422, "validation");
    }
    // parseMoney ignores a minus sign and letters, so check the typed text first.
    const amountText = (v: unknown) => /^\s*\d[\d,\s]*(\.\d{0,2})?\s*$/.test(String(v));
    if (!amountText(body.cashCounted)) throw new ApiError("Enter the cash you counted as a number, 0 or more.", 422, "validation");
    if (body.openingFloat !== undefined && String(body.openingFloat).trim() !== "" && !amountText(body.openingFloat)) {
      throw new ApiError("Enter the opening cash as a number, 0 or more.", 422, "validation");
    }
    const counted = parseMoney(body.cashCounted);
    const float = body.openingFloat === undefined || String(body.openingFloat).trim() === "" ? 0 : parseMoney(body.openingFloat);
    if (!Number.isFinite(counted) || counted < 0 || counted > 100_000_000_000) throw new ApiError("Enter the cash you counted (0 or more).", 422, "validation");
    if (!Number.isFinite(float) || float < 0 || float > 100_000_000_000) throw new ApiError("Enter the opening cash (0 or more).", 422, "validation");

    const z = await closeDay(orgId, { id: session.user.id, name: session.user.name }, {
      openingFloatCents: float,
      cashCountedCents: counted,
      note: optionalString(body.note, 400),
    });
    const currency = session.org.currency;
    const diff = z.differenceCents;
    await logActivity(
      orgId,
      session.user.id,
      session.user.name,
      "closed",
      "day",
      `Closed the day: ${zLabel(z.number)}, net sales ${formatMoney(z.netSalesCents, currency)}${diff === 0 ? ", cash correct" : diff < 0 ? `, cash short ${formatMoney(-diff, currency)}` : `, cash over ${formatMoney(diff, currency)}`}`,
    );
    return NextResponse.json({ ok: true, closing: { id: z.id, number: zLabel(z.number), differenceCents: diff, netSalesCents: z.netSalesCents } }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
