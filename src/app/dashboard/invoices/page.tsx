import { and, desc, eq, gte, notInArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { bookings, customers, invoices, sales, vehicles } from "@/db/schema";
import { getPageSessionFor } from "@/lib/page-session";
import { publicInvoice } from "@/lib/invoicing";
import { roleCan } from "@/lib/access";
import { InvoicesClient, type ReadyRow } from "./invoices-client";

export const dynamic = "force-dynamic";

const daysAgo = (days: number) => new Date(Date.now() - days * 86400000);

export default async function InvoicesPage() {
  const session = await getPageSessionFor({ products: ["sales", "shop", "logistics"], permissions: ["sales.write", "bookings.write"] });
  const orgId = session.org.id;
  const role = session.org.role;
  const owner = session.user.role === "owner" || role === "owner" || role === "admin";
  const seesOrders = owner || roleCan(role, "sales.write");
  const seesHires = owner || roleCan(role, "bookings.write");
  const since = daysAgo(120);

  const rows = await db.select().from(invoices).where(eq(invoices.organizationId, orgId)).orderBy(desc(invoices.issuedAt)).limit(300);
  const invoicedSales = rows.filter((r) => r.sourceType === "sale").map((r) => r.sourceId);
  const invoicedBookings = rows.filter((r) => r.sourceType === "booking").map((r) => r.sourceId);

  const [readySales, readyBookings] = await Promise.all([
    seesOrders && session.org.products.some((p) => p === "shop" || p === "sales")
      ? db
          .select({ id: sales.id, reference: sales.reference, totalCents: sales.totalCents, at: sales.soldAt, name: sql<string>`coalesce(${customers.name}, 'Walk-in customer')` })
          .from(sales)
          .leftJoin(customers, eq(customers.id, sales.customerId))
          .where(
            and(
              eq(sales.organizationId, orgId),
              eq(sales.status, "paid"),
              eq(sales.channel, "online"),
              gte(sales.soldAt, since),
              invoicedSales.length ? notInArray(sales.id, invoicedSales) : undefined,
            ),
          )
          .orderBy(desc(sales.soldAt))
          .limit(40)
      : [],
    seesHires && session.org.products.includes("logistics")
      ? db
          .select({ id: bookings.id, reference: bookings.reference, totalCents: bookings.totalCents, at: bookings.endAt, name: bookings.customerName, vehicle: vehicles.name })
          .from(bookings)
          .innerJoin(vehicles, eq(vehicles.id, bookings.vehicleId))
          .where(
            and(
              eq(bookings.organizationId, orgId),
              eq(bookings.status, "completed"),
              gte(bookings.endAt, since),
              invoicedBookings.length ? notInArray(bookings.id, invoicedBookings) : undefined,
            ),
          )
          .orderBy(desc(bookings.endAt))
          .limit(40)
      : [],
  ]);

  const ready: ReadyRow[] = [
    ...readySales.map((s) => ({ type: "sale" as const, id: s.id, reference: s.reference, name: s.name, totalCents: s.totalCents, at: s.at.toISOString(), detail: "Online order · delivered & paid" })),
    ...readyBookings.map((b) => ({ type: "booking" as const, id: b.id, reference: b.reference, name: b.name, totalCents: b.totalCents, at: b.at.toISOString(), detail: `${b.vehicle} · returned` })),
  ].sort((a, b) => b.at.localeCompare(a.at));

  const visible = rows.filter((r) => (r.sourceType === "sale" ? seesOrders : seesHires));
  return (
    <InvoicesClient
      initial={visible.map((r) => ({ ...JSON.parse(JSON.stringify(publicInvoice(r))), customerEmail: r.customerEmail }))}
      ready={ready}
      canRefund={owner}
    />
  );
}
