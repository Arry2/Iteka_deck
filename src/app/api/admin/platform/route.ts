import { NextResponse } from "next/server";
import { desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import {
  customers, memberships, organizations, products, purchases,
  purchaseItems, saleItems, sales, settings, stockAdjustments, subscriptions, users,
} from "@/db/schema";
import { ApiError, assertOwner, auth, jsonError, optionalString, readJson, toInt } from "@/lib/api-helpers";
import { getPlatformData } from "@/lib/queries";
import { deleteOrganization, endGift, giftPlan, setDiscount } from "@/lib/owner-actions";
import { fromZonedInput } from "@/lib/format";

export const dynamic = "force-dynamic";

/** Platform-owner console: every tenant, its usage, and its plan. */
export async function GET() {
  try {
    const session = await auth();
    assertOwner(session);

    const data = await getPlatformData();

    const memberRows = await db
      .select({
        organizationId: memberships.organizationId,
        userId: users.id,
        name: users.name,
        email: users.email,
        role: memberships.role,
        isBlocked: users.isBlocked,
      })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId));

    return NextResponse.json({
      orgs: data.orgs,
      members: memberRows,
      totals: { ...data.totals, members: memberRows.length },
    });
  } catch (error) {
    return jsonError(error);
  }
}

/**
 * Owner support actions: suspend/activate a tenant, change its plan, gift a
 * plan for some months, give a plan discount, end a gift, or delete the company.
 */
export async function PATCH(request: Request) {
  try {
    const session = await auth();
    assertOwner(session);
    const body = await readJson<Record<string, unknown>>(request);
    const organizationId = toInt(body.organizationId, 0);
    if (!organizationId) throw new ApiError("Choose an organisation.", 422, "validation");
    const action = String(body.action ?? "");

    const [target] = await db.select({ id: organizations.id }).from(organizations).where(eq(organizations.id, organizationId)).limit(1);
    if (!target) throw new ApiError("Organisation not found.", 404, "not_found");

    if (action === "suspend" || action === "activate") {
      await db
        .update(organizations)
        .set({ status: action === "suspend" ? "suspended" : "active" })
        .where(eq(organizations.id, organizationId));
      return NextResponse.json({ ok: true, status: action === "suspend" ? "suspended" : "active" });
    }

    if (action === "setPlan") {
      const plan = ["free", "pro", "business"].includes(String(body.plan)) ? String(body.plan) : "free";
      await db.update(organizations).set({ plan }).where(eq(organizations.id, organizationId));
      const [existing] = await db
        .select()
        .from(subscriptions)
        .where(eq(subscriptions.organizationId, organizationId))
        .orderBy(desc(subscriptions.updatedAt))
        .limit(1);
      const values = {
        plan,
        status: "active",
        grantedByOwner: plan !== "free",
        currentPeriodEnd: null,
        updatedAt: new Date(),
      };
      if (existing) {
        await db.update(subscriptions).set(values).where(eq(subscriptions.id, existing.id));
      } else {
        await db.insert(subscriptions).values({ organizationId, userId: session.user.id, seats: 1, ...values });
      }
      return NextResponse.json({ ok: true, plan });
    }

    if (action === "gift") {
      const plan = body.plan === "business" ? "business" : "pro";
      const result = await giftPlan(organizationId, session.user.id, plan, toInt(body.months, 0));
      return NextResponse.json({ ok: true, plan: result.plan, giftEndsAt: result.endsAt });
    }

    if (action === "endGift") {
      await endGift(organizationId, session.user.id);
      return NextResponse.json({ ok: true, plan: "free" });
    }

    if (action === "discount") {
      const percent = toInt(body.percent, -1);
      const raw = typeof body.endsAt === "string" ? body.endsAt.trim() : "";
      // A plain date means "until the end of that day", company time.
      const endsAt = raw ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(raw) ? fromZonedInput(`${raw}T23:59`) : raw) : null;
      if (endsAt && Number.isNaN(endsAt.getTime())) throw new ApiError("Enter a valid end date.", 422, "validation");
      await setDiscount(organizationId, percent, endsAt, optionalString(body.note, 160));
      return NextResponse.json({ ok: true, discountPercent: percent, discountEndsAt: percent ? endsAt : null });
    }

    if (action === "delete") {
      const org = await deleteOrganization(organizationId, String(body.confirmName ?? ""));
      return NextResponse.json({ ok: true, deleted: org.name });
    }

    throw new ApiError("Unknown action.", 422, "validation");
  } catch (error) {
    return jsonError(error);
  }
}

/** Backup: exports one organisation's data as JSON for restore/migration. */
export async function POST(request: Request) {
  try {
    const session = await auth();
    assertOwner(session);
    const body = await readJson<{ organizationId?: number | string }>(request);
    const organizationId = toInt(body.organizationId, 0);
    if (!organizationId) throw new ApiError("Choose an organisation.", 422, "validation");

    const [org] = await db.select().from(organizations).where(eq(organizations.id, organizationId)).limit(1);
    if (!org) throw new ApiError("Organisation not found.", 404, "not_found");

    // Line-item tables carry no organisation column of their own — they are
    // reached through their parent sale/purchase, so filter on the parent ids.
    const orgSales = await db.select({ id: sales.id }).from(sales).where(eq(sales.organizationId, organizationId));
    const orgPurchases = await db.select({ id: purchases.id }).from(purchases).where(eq(purchases.organizationId, organizationId));
    const saleIds = orgSales.map((s) => s.id);
    const purchaseIds = orgPurchases.map((s) => s.id);

    const [cust, prod, saleRows, purchRows, adj, cfg, memberRows] = await Promise.all([
      db.select().from(customers).where(eq(customers.organizationId, organizationId)),
      db.select().from(products).where(eq(products.organizationId, organizationId)),
      db.select().from(sales).where(eq(sales.organizationId, organizationId)),
      db.select().from(purchases).where(eq(purchases.organizationId, organizationId)),
      db.select().from(stockAdjustments).where(eq(stockAdjustments.organizationId, organizationId)),
      db.select().from(settings).where(eq(settings.organizationId, organizationId)),
      db.select().from(memberships).where(eq(memberships.organizationId, organizationId)),
    ]);
    const saleItemRows = saleIds.length
      ? await db.select().from(saleItems).where(inArray(saleItems.saleId, saleIds))
      : [];
    const purchItemRows = purchaseIds.length
      ? await db.select().from(purchaseItems).where(inArray(purchaseItems.purchaseId, purchaseIds))
      : [];

    return NextResponse.json({
      version: 1,
      exportedAt: new Date().toISOString(),
      organization: { name: org.name, slug: org.slug, plan: org.plan, currency: org.currency },
      counts: {
        customers: cust.length,
        products: prod.length,
        sales: saleRows.length,
        saleItems: saleItemRows.length,
        purchases: purchRows.length,
        purchaseItems: purchItemRows.length,
        adjustments: adj.length,
        settings: cfg.length,
        memberships: memberRows.length,
      },
      data: {
        customers: cust,
        products: prod,
        sales: saleRows,
        saleItems: saleItemRows,
        purchases: purchRows,
        purchaseItems: purchItemRows,
        stockAdjustments: adj,
        settings: cfg,
        memberships: memberRows,
      },
    });
  } catch (error) {
    return jsonError(error);
  }
}
