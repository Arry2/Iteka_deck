import "server-only";

import { and, eq, isNull, lt, or, sql } from "drizzle-orm";
import { discountCodes } from "@/db/schema";
import { updateWhere, type Executor } from "@/db/crud";
import { ApiError, parseMoney } from "@/lib/api-helpers";
import { zonedTimeToMs } from "@/lib/format";

/** Sale price if it's lower and still running, otherwise the regular price. */
export function effectiveCents(regular: number, sale: number | null | undefined, endsAt: Date | string | null | undefined, now = Date.now()) {
  if (sale === null || sale === undefined || sale <= 0 || sale >= regular) return regular;
  if (endsAt && new Date(endsAt).getTime() <= now) return regular;
  return sale;
}

/** Optional "sale price" + "sale ends" form fields; undefined = leave unchanged. */
export function parseSaleFields(body: { salePrice?: unknown; saleEndsAt?: unknown }, regularCents: number, label: string) {
  const out: { salePriceCents?: number | null; saleEndsAt?: Date | null } = {};
  if (body.salePrice !== undefined) {
    const cents = body.salePrice === null || body.salePrice === "" ? null : parseMoney(body.salePrice);
    if (cents !== null && cents >= regularCents) throw new ApiError(`The ${label} sale price must be lower than the regular price.`, 422, "validation");
    out.salePriceCents = cents && cents > 0 ? cents : null;
  }
  if (body.saleEndsAt !== undefined) {
    if (body.saleEndsAt === null || body.saleEndsAt === "") out.saleEndsAt = null;
    else {
      const raw = String(body.saleEndsAt);
      const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
      // A plain date means the sale runs to the end of that day, company time.
      const d = day ? new Date(zonedTimeToMs(Number(day[1]), Number(day[2]), Number(day[3]), 23, 59) + 59_999) : new Date(raw);
      if (Number.isNaN(d.getTime())) throw new ApiError("Invalid sale end date.", 422, "validation");
      out.saleEndsAt = d;
    }
  }
  return out;
}

export function normaliseCode(value: unknown) {
  return String(value ?? "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, "")
    .slice(0, 40);
}

/**
 * Checks a discount code for an order/hire subtotal and returns the amount
 * off. With `consume`, also uses one redemption atomically (inside the
 * caller's transaction) so a limited code can't be over-used.
 */
export async function applyDiscountCode(
  exec: Executor,
  orgId: number,
  rawCode: unknown,
  scope: "shop" | "hire",
  subtotalCents: number,
  { consume = false } = {},
) {
  const code = normaliseCode(rawCode);
  if (!code) return null;
  const [row] = await exec
    .select()
    .from(discountCodes)
    .where(and(eq(discountCodes.organizationId, orgId), eq(discountCodes.code, code)))
    .limit(1);
  const now = Date.now();
  if (!row || !row.active) throw new ApiError("That discount code isn't valid.", 422, "invalid_code");
  if (row.appliesTo !== "all" && row.appliesTo !== scope) {
    throw new ApiError(`That code is for ${row.appliesTo === "shop" ? "shop orders" : "vehicle hire"} only.`, 422, "invalid_code");
  }
  if (row.startsAt && row.startsAt.getTime() > now) throw new ApiError("That code isn't active yet.", 422, "invalid_code");
  if (row.endsAt && row.endsAt.getTime() <= now) throw new ApiError("That code has expired.", 422, "invalid_code");
  if (row.maxUses !== null && row.usedCount >= row.maxUses) throw new ApiError("That code has been fully used.", 422, "invalid_code");
  if (subtotalCents < row.minOrderCents) {
    throw new ApiError(`That code needs a minimum of ${(row.minOrderCents / 100).toFixed(2)}.`, 422, "invalid_code");
  }
  const discountCents = Math.min(
    subtotalCents,
    row.kind === "percent" ? Math.round((subtotalCents * Math.min(90, row.value)) / 100) : row.value,
  );
  if (consume) {
    const affected = await updateWhere(
      discountCodes,
      { usedCount: sql`${discountCodes.usedCount} + 1` as unknown as number },
      and(eq(discountCodes.id, row.id), or(isNull(discountCodes.maxUses), lt(discountCodes.usedCount, discountCodes.maxUses))),
      exec,
    );
    if (affected !== 1) throw new ApiError("That code has just been fully used.", 409, "invalid_code");
  }
  return { code, kind: row.kind, value: row.value, discountCents };
}
