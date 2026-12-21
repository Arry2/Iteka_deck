import { NextResponse } from "next/server";
import { and, desc, eq, gte, ilike, inArray, isNull, isNotNull, lt, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { isMySql } from "@/db/dialect";
import { expenses, media } from "@/db/schema";
import { insertReturning, withTransaction } from "@/db/crud";
import { ApiError, auth, jsonError, logActivity, optionalString, parseMoney, rateLimit, readJson, requireOrg, requirePermission } from "@/lib/api-helpers";
import { EXPENSE_CATEGORIES, expenseCategoryLabel, isExpenseCategory } from "@/lib/expenses";
import { formatMoney, zonedTimeToMs } from "@/lib/format";
import { decodeDataUrl, mediaUrl } from "@/lib/media";
import { lockedUntil, moneyMethod, MONEY_METHODS } from "@/lib/day-close";

export const dynamic = "force-dynamic";

function dayStart(value: string | null, label: string) {
  if (!value) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) throw new ApiError(`${label} must be a date like 2026-12-21.`, 422, "validation");
  return new Date(zonedTimeToMs(Number(m[1]), Number(m[2]), Number(m[3])));
}

/** ?from&to=YYYY-MM-DD&category=…&method=…&q=…&voided=1 — newest first, with totals by category. */
export async function GET(request: Request) {
  try {
    const session = await auth();
    const { orgId } = requireOrg(session, { write: false });
    const params = new URL(request.url).searchParams;
    const filters: SQL[] = [eq(expenses.organizationId, orgId)];
    const from = dayStart(params.get("from"), "From");
    const to = dayStart(params.get("to"), "To");
    if (from && to && to < from) throw new ApiError("The end date is before the start date.", 422, "validation");
    if (from) filters.push(gte(expenses.spentAt, from));
    if (to) filters.push(lt(expenses.spentAt, new Date(to.getTime() + 24 * 3600_000)));
    const category = params.get("category");
    if (category && category !== "all") {
      if (!isExpenseCategory(category)) throw new ApiError("Unknown expense category.", 422, "validation");
      filters.push(eq(expenses.category, category));
    }
    filters.push(params.get("voided") === "1" ? isNotNull(expenses.voidedAt) : isNull(expenses.voidedAt));
    const q = (params.get("q") ?? "").trim().slice(0, 80);
    if (q) {
      const needle = q.toLowerCase().replace(/[%_\\]/g, "\\$&");
      const like = (column: Parameters<typeof ilike>[0]) => (isMySql ? sql`lower(${column}) like ${`%${needle}%`}` : ilike(column, `%${needle}%`));
      filters.push(or(like(expenses.description), like(expenses.paidTo))!);
    }
    const rows = await db.select().from(expenses).where(and(...filters)).orderBy(desc(expenses.spentAt), desc(expenses.id)).limit(1000);
    const method = params.get("method") ?? "all";
    const shown = method === "all" ? rows : rows.filter((r) => moneyMethod(r.paymentMethod) === method);

    const photos = shown.length
      ? await db
          .select({ id: media.id, ownerId: media.ownerId })
          .from(media)
          .where(and(eq(media.organizationId, orgId), eq(media.ownerType, "expense"), inArray(media.ownerId, shown.map((r) => r.id))))
      : [];
    const photoOf = new Map(photos.map((p) => [p.ownerId, p.id]));
    const byCategory = new Map<string, number>();
    for (const r of shown) byCategory.set(r.category, (byCategory.get(r.category) ?? 0) + r.amountCents);
    const lock = await lockedUntil(orgId);
    return NextResponse.json({
      expenses: shown.slice(0, 500).map((r) => ({
        ...r,
        categoryLabel: expenseCategoryLabel(r.category),
        method: moneyMethod(r.paymentMethod),
        receiptUrl: mediaUrl(photoOf.get(r.id)),
        closed: Boolean(lock && r.spentAt.getTime() <= lock.at.getTime()),
      })),
      totalCents: shown.reduce((sum, r) => sum + r.amountCents, 0),
      count: shown.length,
      byCategory: [...byCategory.entries()].map(([id, cents]) => ({ id, label: expenseCategoryLabel(id), cents })).sort((a, b) => b.cents - a.cents),
      categories: EXPENSE_CATEGORIES,
    });
  } catch (error) {
    return jsonError(error);
  }
}

type Body = { amount?: string | number; category?: string; description?: string; paidTo?: string; paymentMethod?: string; receipt?: string };

/** Record an expense paid now. Optional receipt photo (data URL, already resized). */
export async function POST(request: Request) {
  try {
    const session = await auth();
    const { orgId } = requirePermission(session, "expenses.write");
    await rateLimit(`expenses:${orgId}:${session.user.id}`, 120, 60 * 60_000);
    const body = await readJson<Body>(request, 2_200_000);
    if (!/^\s*\d[\d,\s]*(\.\d{0,2})?\s*$/.test(String(body.amount ?? ""))) throw new ApiError("Enter the amount paid, e.g. 15000.", 422, "validation");
    const amountCents = parseMoney(body.amount);
    if (amountCents <= 0 || amountCents > 100_000_000_000) throw new ApiError("Enter the amount paid (more than 0).", 422, "validation");
    const category = isExpenseCategory(body.category) ? body.category : null;
    if (!category) throw new ApiError("Choose what the money was for.", 422, "validation");
    const description = optionalString(body.description, 240);
    if (!description) throw new ApiError("Write what it was, e.g. \"Moto to deliver order INV-1204\".", 422, "validation");
    const method = (MONEY_METHODS as readonly string[]).includes(String(body.paymentMethod)) ? String(body.paymentMethod) : null;
    if (!method) throw new ApiError("Choose how it was paid: cash, mobile money, card, bank or other.", 422, "validation");
    const photo = body.receipt ? decodeDataUrl(body.receipt) : null;

    const created = await withTransaction(async (tx) => {
      const row = await insertReturning(
        expenses,
        {
          organizationId: orgId,
          category,
          description,
          paidTo: optionalString(body.paidTo, 160),
          amountCents,
          paymentMethod: method,
          spentAt: new Date(),
          recordedBy: session.user.id,
          recordedByName: session.user.name.slice(0, 120),
        },
        tx,
      );
      let photoId: number | null = null;
      if (photo) {
        const m = await insertReturning(
          media,
          { organizationId: orgId, ownerType: "expense", ownerId: row.id, mime: photo.mime, bytes: photo.buf.length, sort: 0, data: photo.buf.toString("base64") },
          tx,
        );
        photoId = m.id;
      }
      return { row, photoId };
    });
    await logActivity(orgId, session.user.id, session.user.name, "created", "expense", `Paid ${formatMoney(amountCents, session.org.currency)} for ${expenseCategoryLabel(category).toLowerCase()}: ${description}`);
    return NextResponse.json({ expense: { ...created.row, categoryLabel: expenseCategoryLabel(category), receiptUrl: mediaUrl(created.photoId) } }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
