import "server-only";

import { endOfZonedToday, startOfZonedDay } from "@/lib/format";
import { and, eq } from "drizzle-orm";
import { customers, settings } from "@/db/schema";
import type { Executor } from "@/db/crud";
import { ApiError, boundedInt, toInt } from "@/lib/api-helpers";

/**
 * Shared validation + arithmetic for sales and purchase documents.
 * Everything here is pure or tenant-scoped; routes stay thin.
 */

export const SALE_STATUSES = ["paid", "pending", "refunded"] as const;
export const PURCHASE_STATUSES = ["received", "ordered", "cancelled"] as const;
export const PAYMENT_METHODS = ["cash", "card", "bank_transfer", "wallet", "mobile_money", "other"] as const;

const MAX_LINES = 200;
const MAX_QTY = 1_000_000;
const MAX_UNIT_CENTS = 100_000_000; // 1,000,000.00 per unit

export type LineInput = {
  productId?: number | string;
  quantity?: number | string;
  unitPriceCents?: number | string;
  unitCostCents?: number | string;
};

export type Line = {
  productId: number;
  quantity: number;
  /** Selling price for sales, buying cost for purchases (0 = use catalogue value). */
  unitCents: number;
};

export function pickStatus<T extends readonly string[]>(value: unknown, allowed: T, fallback: T[number]): T[number] {
  return (allowed as readonly string[]).includes(String(value)) ? (String(value) as T[number]) : fallback;
}

/** Validates line items. Duplicated products are merged into one line. */
export function normaliseLines(raw: LineInput[] | undefined, priceKey: "unitPriceCents" | "unitCostCents"): Line[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new ApiError("Add at least one line item.", 422, "validation");
  if (raw.length > MAX_LINES) throw new ApiError(`A document can have at most ${MAX_LINES} lines.`, 422, "validation");

  const merged = new Map<number, Line>();
  for (const item of raw) {
    const productId = toInt(item?.productId, 0);
    const quantity = toInt(item?.quantity, 0);
    if (productId <= 0) throw new ApiError("Every line needs a product.", 422, "validation");
    if (quantity <= 0 || quantity > MAX_QTY) {
      throw new ApiError("Quantities must be whole numbers greater than zero.", 422, "validation");
    }
    const unitCents = boundedInt(item?.[priceKey], { max: MAX_UNIT_CENTS });
    const existing = merged.get(productId);
    if (existing) {
      existing.quantity += quantity;
      if (!existing.unitCents) existing.unitCents = unitCents;
    } else {
      merged.set(productId, { productId, quantity, unitCents });
    }
  }
  return [...merged.values()];
}

export function computeSaleTotals(
  lines: Array<{ quantity: number; unitPriceCents: number; unitCostCents: number; taxType?: string | null }>,
  discountCents: number,
  taxRateBp: number,
) {
  const subtotalCents = lines.reduce((sum, l) => sum + l.quantity * l.unitPriceCents, 0);
  const costCents = lines.reduce((sum, l) => sum + l.quantity * l.unitCostCents, 0);
  const safeDiscount = Math.min(Math.max(0, discountCents), subtotalCents);
  // Only standard-rated items (RRA band B, the default) carry the tax rate;
  // exempt (A), zero-rated (C) and non-VAT (D) items don't. The discount is shared out pro rata.
  const taxableCents = lines.reduce((sum, l) => sum + (!l.taxType || l.taxType === "B" ? l.quantity * l.unitPriceCents : 0), 0);
  const taxableAfterDiscount = subtotalCents > 0 ? taxableCents - (safeDiscount * taxableCents) / subtotalCents : 0;
  const taxCents = Math.round((taxableAfterDiscount * taxRateBp) / 10000);
  const totalCents = subtotalCents - safeDiscount + taxCents;
  if (totalCents > 2_000_000_000 || costCents > 2_000_000_000) {
    throw new ApiError("This document is too large. Split it into smaller ones.", 422, "validation");
  }
  return { subtotalCents, costCents, discountCents: safeDiscount, taxCents, totalCents };
}

export function clampTaxRate(value: unknown, fallback: number) {
  return boundedInt(value, { min: 0, max: 5000, fallback });
}

export function parseDate(value: unknown, fallback: Date, label: string, { notFuture = false } = {}) {
  if (value === undefined || value === null || value === "") return fallback;
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) throw new ApiError(`Invalid ${label}.`, 422, "validation");
  const year = date.getUTCFullYear();
  if (year < 2000 || date.getTime() > Date.now() + 366 * 86400000) {
    throw new ApiError(`The ${label} is out of range.`, 422, "validation");
  }
  // Something that already happened (a sale, a purchase) can't be dated after today.
  if (notFuture && date.getTime() > endOfZonedToday()) {
    throw new ApiError(`The ${label} can't be in the future.`, 422, "validation");
  }
  return date;
}

/**
 * Sales and purchases are always dated the moment they're recorded, so dates can't get
 * mixed up or be moved into an earlier day. A date sent by the browser is only accepted
 * if it is today (company time); the stored time is always the server's own clock.
 */
export function recordedNow(value: unknown, label: string) {
  if (value !== undefined && value !== null && value !== "") {
    const date = new Date(String(value));
    if (Number.isNaN(date.getTime()) || startOfZonedDay(date.getTime()) !== startOfZonedDay(Date.now())) {
      throw new ApiError(`The ${label} is always today. It's set automatically when you record it.`, 422, "date_locked");
    }
  }
  return new Date();
}

/** On edit the original date stays. Sending a different day is refused rather than ignored. */
export function keepRecordedDate(value: unknown, existing: Date, label: string) {
  if (value !== undefined && value !== null && value !== "") {
    const date = new Date(String(value));
    if (Number.isNaN(date.getTime()) || startOfZonedDay(date.getTime()) !== startOfZonedDay(existing.getTime())) {
      throw new ApiError(`The ${label} can't be changed. It's the day the record was made.`, 422, "date_locked");
    }
  }
  return existing;
}

/** Ensures a customer id (if given) belongs to the organisation. */
export async function resolveCustomerId(exec: Executor, orgId: number, value: unknown): Promise<number | null> {
  if (value === null || value === undefined || value === "" || value === 0 || value === "0") return null;
  const id = toInt(value, 0);
  if (id <= 0) return null;
  const [row] = await exec
    .select({ id: customers.id })
    .from(customers)
    .where(and(eq(customers.id, id), eq(customers.organizationId, orgId)))
    .limit(1);
  if (!row) throw new ApiError("That customer no longer exists.", 404, "not_found");
  return row.id;
}

/** The organisation's default tax rate (basis points). */
export async function orgTaxRate(exec: Executor, orgId: number) {
  const [row] = await exec
    .select({ taxRate: settings.taxRate })
    .from(settings)
    .where(eq(settings.organizationId, orgId))
    .limit(1);
  return row?.taxRate ?? 0;
}
