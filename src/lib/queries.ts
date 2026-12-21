import "server-only";

import { encodeId } from "@/lib/opaque-id";
import { and, count, desc, eq, gte, inArray, isNotNull, lt, sql, sum } from "drizzle-orm";
import { db } from "@/db";
import { monthExpr } from "@/db/crud";
import {
  activityLog,
  memberships,
  customers,
  organizations,
  payments,
  products,
  purchaseItems,
  purchases,
  saleItems,
  shopCustomers,
  sales,
  settings as settingsTable,
  stockAdjustments,
  subscriptions,
  users,
} from "@/db/schema";

export async function getWorkspaceSettings(orgId: number) {
  const [row] = orgId
    ? await db.select().from(settingsTable).where(eq(settingsTable.organizationId, orgId)).limit(1)
    : [];
  if (row) return row;
  const [org] = orgId
    ? await db
        .select({ name: organizations.name, currency: organizations.currency })
        .from(organizations)
        .where(eq(organizations.id, orgId))
        .limit(1)
    : [];
  return {
    id: 0,
    organizationId: orgId,
    companyName: org?.name ?? "My company",
    currency: org?.currency ?? "USD",
    taxRate: 0,
    lowStockThreshold: 10,
    address: null,
    phone: null,
    email: null,
    taxId: null,
    invoiceNote: null,
    updatedAt: new Date(),
  };
}

function monthsAgo(n: number) {
  const d = new Date();
  d.setUTCDate(1);
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCMonth(d.getUTCMonth() - n);
  return d;
}

export type MonthPoint = { key: string; revenueCents: number; costCents: number; orders: number };

export async function getMonthlySeries(months: number, orgId: number): Promise<MonthPoint[]> {
  const from = monthsAgo(months - 1);
  const rows = await db
    .select({
      period: monthExpr(sales.soldAt),
      revenue: sql<number>`coalesce(sum(${sales.totalCents}), 0)`,
      cost: sql<number>`coalesce(sum(${sales.costCents}), 0)`,
      orders: count(),
    })
    .from(sales)
    .where(and(
      gte(sales.soldAt, from),
      sql`${sales.status} <> 'refunded'`,
      eq(sales.organizationId, orgId),
    ))
    .groupBy(monthExpr(sales.soldAt))
    .orderBy(monthExpr(sales.soldAt));

  const map = new Map(rows.map((r) => [r.period, r]));
  const series: MonthPoint[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const d = monthsAgo(i);
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    const row = map.get(key);
    series.push({
      key,
      revenueCents: Number(row?.revenue ?? 0),
      costCents: Number(row?.cost ?? 0),
      orders: Number(row?.orders ?? 0),
    });
  }
  return series;
}

export async function getDashboardData(orgId: number) {
  const now = new Date();
  const thisMonthStart = monthsAgo(0);
  const lastMonthStart = monthsAgo(1);

  const [monthAgg] = await db
    .select({
      revenue: sql<number>`coalesce(sum(case when ${sales.status} <> 'refunded' then ${sales.totalCents} else 0 end), 0)`,
      cost: sql<number>`coalesce(sum(case when ${sales.status} <> 'refunded' then ${sales.costCents} else 0 end), 0)`,
      orders: count(),
      pending: sql<number>`coalesce(sum(case when ${sales.status} = 'pending' then 1 else 0 end), 0)`,
    })
    .from(sales)
    .where(and(eq(sales.organizationId, orgId), gte(sales.soldAt, thisMonthStart)));

  const [lastMonthAgg] = await db
    .select({
      revenue: sql<number>`coalesce(sum(case when ${sales.status} <> 'refunded' then ${sales.totalCents} else 0 end), 0)`,
      orders: count(),
    })
    .from(sales)
    .where(and(eq(sales.organizationId, orgId), gte(sales.soldAt, lastMonthStart), lt(sales.soldAt, thisMonthStart)));

  const [inventory] = await db
    .select({
      skus: count(),
      stockValue: sql<number>`coalesce(sum(${products.stockQty} * ${products.costCents}), 0)`,
      retailValue: sql<number>`coalesce(sum(${products.stockQty} * ${products.priceCents}), 0)`,
    })
    .from(products)
    .where(eq(products.organizationId, orgId));

  const lowStock = await db
    .select({
      id: products.id,
      name: products.name,
      sku: products.sku,
      stockQty: products.stockQty,
      reorderLevel: products.reorderLevel,
      category: products.category,
    })
    .from(products)
    .where(and(eq(products.organizationId, orgId), sql`${products.stockQty} <= ${products.reorderLevel}`))
    .orderBy(products.stockQty)
    .limit(6);

  const [customerCount] = await db.select({ value: count() }).from(customers).where(eq(customers.organizationId, orgId));

  const recentSales = await db
    .select({
      id: sales.id,
      organizationId: sales.organizationId,
      reference: sales.reference,
      totalCents: sales.totalCents,
      status: sales.status,
      soldAt: sales.soldAt,
      customerName: customers.name,
    })
    .from(sales)
    .leftJoin(customers, eq(customers.id, sales.customerId))
    .where(eq(sales.organizationId, orgId))
    .orderBy(desc(sales.soldAt))
    .limit(7);

  const topProducts = await db
    .select({
      productId: saleItems.productId,
      name: saleItems.productName,
      units: sql<number>`coalesce(sum(${saleItems.quantity}), 0)`,
      revenue: sql<number>`coalesce(sum(${saleItems.lineTotalCents}), 0)`,
    })
    .from(saleItems)
    .innerJoin(sales, eq(sales.id, saleItems.saleId))
    .where(and(eq(sales.organizationId, orgId), gte(sales.soldAt, monthsAgo(2))))
    .groupBy(saleItems.productId, saleItems.productName)
    .orderBy(desc(sql`sum(${saleItems.lineTotalCents})`))
    .limit(5);

  const activity = await db
    .select()
    .from(activityLog)
    .where(eq(activityLog.organizationId, orgId))
    .orderBy(desc(activityLog.createdAt))
    .limit(8);

  const [purchaseAgg] = await db
    .select({
      spend: sql<number>`coalesce(sum(case when ${purchases.status} <> 'cancelled' then ${purchases.totalCents} else 0 end), 0)`,
      open: sql<number>`coalesce(sum(case when ${purchases.status} = 'ordered' then 1 else 0 end), 0)`,
    })
    .from(purchases)
    .where(and(eq(purchases.organizationId, orgId), gte(purchases.purchasedAt, monthsAgo(1))));

  const series = await getMonthlySeries(8, orgId);

  const revenueCents = Number(monthAgg?.revenue ?? 0);
  const costCents = Number(monthAgg?.cost ?? 0);
  const lastRevenue = Number(lastMonthAgg?.revenue ?? 0);

  return {
    series,
    kpis: {
      revenueCents,
      costCents,
      grossProfitCents: revenueCents - costCents,
      margin: revenueCents > 0 ? ((revenueCents - costCents) / revenueCents) * 100 : 0,
      orders: Number(monthAgg?.orders ?? 0),
      pendingOrders: Number(monthAgg?.pending ?? 0),
      lastMonthRevenueCents: lastRevenue,
      revenueDelta: lastRevenue > 0 ? ((revenueCents - lastRevenue) / lastRevenue) * 100 : 100,
      orderDelta:
        Number(lastMonthAgg?.orders ?? 0) > 0
          ? ((Number(monthAgg?.orders ?? 0) - Number(lastMonthAgg?.orders ?? 1)) / Number(lastMonthAgg?.orders ?? 1)) * 100
          : 100,
      customerCount: Number(customerCount?.value ?? 0),
      skuCount: Number(inventory?.skus ?? 0),
      stockValueCents: Number(inventory?.stockValue ?? 0),
      retailValueCents: Number(inventory?.retailValue ?? 0),
      purchaseSpendCents: Number(purchaseAgg?.spend ?? 0),
      openPurchaseOrders: Number(purchaseAgg?.open ?? 0),
    },
    lowStock,
    recentSales,
    topProducts: topProducts.map((p) => ({
      productId: p.productId,
      name: p.name,
      units: Number(p.units),
      revenue: Number(p.revenue),
    })),
    activity,
    generatedAt: now,
  };
}

export type CustomerRow = Awaited<ReturnType<typeof getCustomers>>[number];

export async function getCustomers(orgId: number) {
  return db
    .select({
      id: customers.id,
      organizationId: customers.organizationId,
      name: customers.name,
      email: customers.email,
      phone: customers.phone,
      tin: customers.tin,
      creditLimitCents: customers.creditLimitCents,
      owedCents: sql<number>`(select coalesce(sum(${sales.totalCents} - ${sales.paidCents}), 0) from ${sales} where ${sales.customerId} = ${customers.id} and ${sales.status} = 'pending' and ${sales.channel} <> 'online')`,
      company: customers.company,
      address: customers.address,
      tier: customers.tier,
      notes: customers.notes,
      createdAt: customers.createdAt,
      orderCount: sql<number>`(select count(*) from ${sales} where ${sales.customerId} = ${customers.id})`,
      lifetimeValue: sql<number>`(select coalesce(sum(${sales.totalCents}), 0) from ${sales} where ${sales.customerId} = ${customers.id} and ${sales.status} <> 'refunded')`,
      lastOrderAt: sql<string | null>`(select max(${sales.soldAt}) from ${sales} where ${sales.customerId} = ${customers.id})`,
    })
    .from(customers)
    .where(eq(customers.organizationId, orgId))
    .orderBy(desc(customers.createdAt));
}

export async function getProducts(orgId: number) {
  return db
    .select({
      id: products.id,
      organizationId: products.organizationId,
      sku: products.sku,
      barcode: products.barcode,
      name: products.name,
      category: products.category,
      description: products.description,
      unit: products.unit,
      costCents: products.costCents,
      priceCents: products.priceCents,
      stockQty: products.stockQty,
      reorderLevel: products.reorderLevel,
      status: products.status,
      shopPublished: products.shopPublished,
      salePriceCents: products.salePriceCents,
      saleEndsAt: products.saleEndsAt,
      clientRef: products.clientRef,
      taxType: products.taxType,
      createdAt: products.createdAt,
      unitsSold: sql<number>`(select coalesce(sum(${saleItems.quantity}), 0) from ${saleItems} where ${saleItems.productId} = ${products.id})`,
    })
    .from(products)
    .where(eq(products.organizationId, orgId))
    .orderBy(desc(products.createdAt));
}

export type SaleRow = Awaited<ReturnType<typeof getSales>>[number];

export async function getSales(orgId: number, limit = 200) {
  const rows = await db
    .select({
      id: sales.id,
      organizationId: sales.organizationId,
      reference: sales.reference,
      customerId: sales.customerId,
      customerName: customers.name,
      status: sales.status,
      paymentMethod: sales.paymentMethod,
      channel: sales.channel,
      deliveryAddress: sales.deliveryAddress,
      subtotalCents: sales.subtotalCents,
      discountCents: sales.discountCents,
      taxCents: sales.taxCents,
      totalCents: sales.totalCents,
      paidCents: sales.paidCents,
      costCents: sales.costCents,
      notes: sales.notes,
      soldAt: sales.soldAt,
      soldByName: users.name,
      shopCustomerId: sales.shopCustomerId,
      shopperVerifiedAt: shopCustomers.emailVerifiedAt,
      // Other orders from the same customer record (repeat customers are easier to trust).
      earlierOrders: sql<number>`(select count(*) from sales s2 where s2.organization_id = ${sales.organizationId} and s2.customer_id = ${sales.customerId} and s2.id <> ${sales.id} and s2.status <> 'refunded')`,
      itemCount: sql<number>`(select coalesce(sum(${saleItems.quantity}), 0) from ${saleItems} where ${saleItems.saleId} = ${sales.id})`,
    })
    .from(sales)
    .leftJoin(customers, eq(customers.id, sales.customerId))
    .leftJoin(users, eq(users.id, sales.soldBy))
    .leftJoin(shopCustomers, eq(shopCustomers.id, sales.shopCustomerId))
    .where(eq(sales.organizationId, orgId))
    .orderBy(desc(sales.soldAt))
    .limit(limit);

  // docId: the unguessable code used in invoice links instead of the number.
  return rows.map((row) => ({ ...row, itemCount: Number(row.itemCount), earlierOrders: Number(row.earlierOrders ?? 0), docId: encodeId("sale", row.id) }));
}

export async function getSaleItems(saleIds: number[]) {
  if (saleIds.length === 0) return new Map<number, Array<typeof saleItems.$inferSelect>>();
  const rows = await db
    .select()
    .from(saleItems)
    .where(inArray(saleItems.saleId, saleIds));
  const map = new Map<number, Array<typeof saleItems.$inferSelect>>();
  for (const row of rows) {
    const list = map.get(row.saleId) ?? [];
    list.push(row);
    map.set(row.saleId, list);
  }
  return map;
}

export type PurchaseRow = Awaited<ReturnType<typeof getPurchases>>[number];

export async function getPurchases(orgId: number) {
  const rows = await db
    .select({
      id: purchases.id,
      organizationId: purchases.organizationId,
      reference: purchases.reference,
      supplierName: purchases.supplierName,
      status: purchases.status,
      subtotalCents: purchases.subtotalCents,
      taxCents: purchases.taxCents,
      totalCents: purchases.totalCents,
      notes: purchases.notes,
      purchasedAt: purchases.purchasedAt,
      createdByName: users.name,
      itemCount: sql<number>`(select coalesce(sum(${purchaseItems.quantity}), 0) from ${purchaseItems} where ${purchaseItems.purchaseId} = ${purchases.id})`,
    })
    .from(purchases)
    .leftJoin(users, eq(users.id, purchases.createdBy))
    .where(eq(purchases.organizationId, orgId))
    .orderBy(desc(purchases.purchasedAt))
    .limit(200);
  return rows.map((row) => ({ ...row, itemCount: Number(row.itemCount) }));
}

export async function getPurchaseItems(purchaseIds: number[]) {
  if (purchaseIds.length === 0) return new Map<number, Array<typeof purchaseItems.$inferSelect>>();
  const rows = await db
    .select()
    .from(purchaseItems)
    .where(inArray(purchaseItems.purchaseId, purchaseIds));
  const map = new Map<number, Array<typeof purchaseItems.$inferSelect>>();
  for (const row of rows) {
    const list = map.get(row.purchaseId) ?? [];
    list.push(row);
    map.set(row.purchaseId, list);
  }
  return map;
}

export async function getStockData(orgId: number) {
  const items = await db
    .select({
      id: products.id,
      organizationId: products.organizationId,
      sku: products.sku,
      name: products.name,
      category: products.category,
      unit: products.unit,
      stockQty: products.stockQty,
      reorderLevel: products.reorderLevel,
      costCents: products.costCents,
      priceCents: products.priceCents,
      status: products.status,
    })
    .from(products)
    .where(and(eq(products.organizationId, orgId)))
    .orderBy(products.name);

  const adjustments = await db
    .select({
      id: stockAdjustments.id,
      reference: stockAdjustments.reference,
      productId: stockAdjustments.productId,
      productName: products.name,
      sku: products.sku,
      type: stockAdjustments.type,
      quantity: stockAdjustments.quantity,
      balanceAfter: stockAdjustments.balanceAfter,
      reason: stockAdjustments.reason,
      createdAt: stockAdjustments.createdAt,
      createdByName: users.name,
    })
    .from(stockAdjustments)
    .leftJoin(products, eq(products.id, stockAdjustments.productId))
    .leftJoin(users, eq(users.id, stockAdjustments.createdBy))
    .where(eq(stockAdjustments.organizationId, orgId))
    .orderBy(desc(stockAdjustments.createdAt))
    .limit(60);

  return { items, adjustments };
}

export async function getSubscriptionData(orgId: number) {
  const [subscription] = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.organizationId, orgId))
    .orderBy(desc(subscriptions.updatedAt))
    .limit(1);

  const history = await db
    .select()
    .from(payments)
    .where(eq(payments.organizationId, orgId))
    .orderBy(desc(payments.createdAt))
    .limit(10);

  return { subscription: subscription ?? null, history };
}

export type TeamMember = {
  id: number;
  name: string;
  email: string;
  role: string;
  jobTitle: string | null;
  isBlocked: boolean;
  pending: boolean;
  joinedAt: Date;
  salesCount: number;
};

/** Members of one organisation, owners first. */
export async function getTeamMembers(orgId: number): Promise<TeamMember[]> {
  const rows = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: memberships.role,
      jobTitle: users.jobTitle,
      isBlocked: users.isBlocked,
      emailVerifiedAt: users.emailVerifiedAt,
      joinedAt: memberships.createdAt,
    })
    .from(memberships)
    .innerJoin(users, eq(memberships.userId, users.id))
    .where(eq(memberships.organizationId, orgId));
  const salesBy = await db
    .select({ userId: sales.soldBy, value: count() })
    .from(sales)
    .where(eq(sales.organizationId, orgId))
    .groupBy(sales.soldBy);
  const salesMap = new Map(salesBy.map((r) => [r.userId, Number(r.value)]));
  const rank: Record<string, number> = { owner: 0, admin: 1, staff: 2 };
  return rows
    .map(({ emailVerifiedAt, ...row }) => ({ ...row, pending: !emailVerifiedAt, salesCount: salesMap.get(row.id) ?? 0 }))
    .sort((a, b) => (rank[a.role] ?? 9) - (rank[b.role] ?? 9) || a.name.localeCompare(b.name));
}

/** Platform-wide user directory for the platform owner. */
export async function getPlatformUsers() {
  const rows = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      isBlocked: users.isBlocked,
      emailVerifiedAt: users.emailVerifiedAt,
      totpEnabledAt: users.totpEnabledAt,
      createdAt: users.createdAt,
    })
    .from(users)
    .orderBy(desc(users.createdAt))
    .limit(500);
  const memberRows = await db
    .select({ userId: memberships.userId, orgName: organizations.name, role: memberships.role })
    .from(memberships)
    .innerJoin(organizations, eq(organizations.id, memberships.organizationId));
  const orgsByUser = new Map<number, string[]>();
  for (const m of memberRows) {
    const list = orgsByUser.get(m.userId) ?? [];
    list.push(`${m.orgName} (${m.role})`);
    orgsByUser.set(m.userId, list);
  }
  return rows.map(({ emailVerifiedAt, totpEnabledAt, ...row }) => ({
    ...row,
    verified: Boolean(emailVerifiedAt),
    twoFactor: Boolean(totpEnabledAt),
    organisations: orgsByUser.get(row.id) ?? [],
  }));
}

export async function getLowStockCount(orgId: number, threshold: number) {
  const [row] = await db
    .select({ value: count() })
    .from(products)
    .where(
      and(
        eq(products.organizationId, orgId),
        sql`${products.stockQty} <= greatest(${products.reorderLevel}, ${threshold})`,
      ),
    );
  return Number(row?.value ?? 0);
}

export async function getPlanUsage(orgId: number) {
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const [productCount] = await db.select({ value: count() }).from(products).where(eq(products.organizationId, orgId));
  const [customerCount] = await db.select({ value: count() }).from(customers).where(eq(customers.organizationId, orgId));
  const [salesThisMonth] = await db
    .select({ value: count() })
    .from(sales)
    .where(and(eq(sales.organizationId, orgId), gte(sales.soldAt, start), eq(sales.status, "paid")));
  return {
    products: Number(productCount?.value ?? 0),
    customers: Number(customerCount?.value ?? 0),
    salesPerMonth: Number(salesThisMonth?.value ?? 0),
  };
}

/* ------------------------------------------------------------------ */
/* Owner payouts console                                              */
/* ------------------------------------------------------------------ */

export type PayoutRow = Awaited<ReturnType<typeof getOwnerPayoutData>>["payouts"][number];

/** Platform-wide: every subscription payout, the owner's destinations and the outbox. */
export async function getOwnerPayoutData(ownerUserId: number) {
  const { emailOutbox, payoutAccounts, payouts } = await import("@/db/schema");
  const { mailerMode } = await import("@/lib/mailer");
  const { providerStatuses } = await import("@/lib/payments");

  const [payoutRows, accounts, outbox, paymentRows] = await Promise.all([
    db
      .select({
        id: payouts.id,
        amountCents: payouts.amountCents,
        currency: payouts.currency,
        method: payouts.method,
        destinationLabel: payouts.destinationLabel,
        destinationDetail: payouts.destinationDetail,
        status: payouts.status,
        provider: payouts.provider,
        providerReference: payouts.providerReference,
        ownerNotifiedAt: payouts.ownerNotifiedAt,
        transferredAt: payouts.transferredAt,
        createdAt: payouts.createdAt,
        payerPhone: payments.payerPhone,
        paymentReference: payments.reference,
      })
      .from(payouts)
      .leftJoin(payments, eq(payments.id, payouts.paymentId))
      .orderBy(desc(payouts.createdAt))
      .limit(100),
    db.select().from(payoutAccounts).where(eq(payoutAccounts.ownerUserId, ownerUserId)).orderBy(desc(payoutAccounts.isDefault)),
    db
      .select({
        id: emailOutbox.id,
        toEmail: emailOutbox.toEmail,
        toName: emailOutbox.toName,
        subject: emailOutbox.subject,
        template: emailOutbox.template,
        text: emailOutbox.text,
        status: emailOutbox.status,
        errorMessage: emailOutbox.errorMessage,
        createdAt: emailOutbox.createdAt,
      })
      .from(emailOutbox)
      .orderBy(desc(emailOutbox.createdAt))
      .limit(50),
    db.select({ amountCents: payments.amountCents, status: payments.status }).from(payments),
  ]);

  const succeeded = paymentRows.filter((p) => p.status === "succeeded");

  return {
    payouts: payoutRows,
    accounts,
    outbox,
    mailerMode: mailerMode(),
    providers: providerStatuses(),
    totals: {
      grossCents: succeeded.reduce((sum, p) => sum + p.amountCents, 0),
      payoutCount: payoutRows.length,
      transferredCents: payoutRows
        .filter((p) => p.status === "transferred")
        .reduce((sum, p) => sum + p.amountCents, 0),
      pendingCents: payoutRows.filter((p) => p.status === "pending").reduce((sum, p) => sum + p.amountCents, 0),
    },
  };
}

/* ------------------------------------------------------------------ */
/* Platform owner console                                             */
/* ------------------------------------------------------------------ */

export async function getPlatformData() {
  const { rowsOf } = await import("@/db/crud");
  const { mailerMode } = await import("@/lib/mailer");

  const orgs = await db.select().from(organizations).orderBy(desc(organizations.createdAt));
  const counts = await db.execute(sql`
    select o.id as id,
      (select count(*) from customers where organization_id = o.id)  as customers,
      (select count(*) from products where organization_id = o.id)   as products,
      (select count(*) from sales where organization_id = o.id)      as sales,
      (select count(*) from purchases where organization_id = o.id)  as purchases,
      (select coalesce(sum(amount_cents),0) from payments where organization_id = o.id and status='succeeded') as revenue,
      (select count(*) from memberships where organization_id = o.id) as members
    from organizations o`);
  const rows = rowsOf<Record<string, number | string>>(counts);
  const byOrg = new Map(rows.map((r) => [Number(r.id), r]));
  // Latest subscription per company: tells a gift (with its end date) from a paid plan.
  const subs = await db.select().from(subscriptions).orderBy(desc(subscriptions.updatedAt));
  const subByOrg = new Map<number, (typeof subs)[number]>();
  for (const sub of subs) if (!subByOrg.has(sub.organizationId)) subByOrg.set(sub.organizationId, sub);

  return {
    orgs: orgs.map((org) => {
      const c = byOrg.get(org.id) ?? {};
      const sub = subByOrg.get(org.id);
      const discountRunning = org.discountPercent > 0 && (!org.discountEndsAt || org.discountEndsAt.getTime() > Date.now());
      return {
        plan: sub?.plan ?? org.plan,
        giftEndsAt: sub?.grantedByOwner && sub.currentPeriodEnd ? sub.currentPeriodEnd : null,
        grantedByOwner: Boolean(sub?.grantedByOwner),
        discountPercent: discountRunning ? org.discountPercent : 0,
        discountEndsAt: discountRunning ? org.discountEndsAt : null,
        discountNote: discountRunning ? org.discountNote : null,
        id: org.id,
        name: org.name,
        slug: org.slug,
        status: org.status,
        currency: org.currency,
        customers: Number(c.customers ?? 0),
        products: Number(c.products ?? 0),
        sales: Number(c.sales ?? 0),
        purchases: Number(c.purchases ?? 0),
        members: Number(c.members ?? 0),
        revenueCents: Number(c.revenue ?? 0),
      };
    }),
    totals: {
      orgs: orgs.length,
      revenueCents: orgs.reduce((sum, o) => sum + Number(byOrg.get(o.id)?.revenue ?? 0), 0),
    },
    mailerMode: mailerMode(),
  };
}
