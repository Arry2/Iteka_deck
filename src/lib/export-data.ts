import "server-only";

import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { bookings, customers, products, purchases, sales, users, vehicles } from "@/db/schema";

/**
 * What each download contains, independent of the file format: one list of
 * columns and rows, turned into CSV, Excel or PDF by src/lib/export-files.ts.
 */

export const EXPORT_TYPES = ["sales", "products", "customers", "purchases", "bookings"] as const;
export type ExportType = (typeof EXPORT_TYPES)[number];

export type ColumnKind = "text" | "money" | "int" | "date" | "datetime";
export type Column = {
  key: string;
  header: string;
  kind: ColumnKind;
  /** Shown in the PDF (which has room for fewer columns than a spreadsheet). */
  pdf?: boolean;
  /** Relative width in the PDF. */
  pdfWidth?: number;
  /** Add a total under this column (Excel formula, PDF line). */
  total?: boolean;
};
export type Cell = string | number | Date | null;
export type ExportTable = { title: string; columns: Column[]; rows: Record<string, Cell>[] };

const m = (cents: number | null | undefined) => (cents ?? 0) / 100;
const label = (v: string | null | undefined) => (v ? v.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()) : null);

export async function loadExport(orgId: number, type: ExportType): Promise<ExportTable> {
  if (type === "sales") {
    const rows = await db
      .select({
        reference: sales.reference,
        soldAt: sales.soldAt,
        customer: customers.name,
        status: sales.status,
        channel: sales.channel,
        paymentMethod: sales.paymentMethod,
        subtotalCents: sales.subtotalCents,
        discountCents: sales.discountCents,
        taxCents: sales.taxCents,
        totalCents: sales.totalCents,
        paidCents: sales.paidCents,
        costCents: sales.costCents,
        soldBy: users.name,
        notes: sales.notes,
      })
      .from(sales)
      .leftJoin(customers, eq(customers.id, sales.customerId))
      .leftJoin(users, eq(users.id, sales.soldBy))
      .where(eq(sales.organizationId, orgId))
      .orderBy(desc(sales.soldAt));
    return {
      title: "Sales",
      columns: [
        { key: "reference", header: "Reference", kind: "text", pdf: true, pdfWidth: 1.3 },
        { key: "soldAt", header: "Date", kind: "datetime", pdf: true, pdfWidth: 1.3 },
        { key: "customer", header: "Customer", kind: "text", pdf: true, pdfWidth: 1.6 },
        { key: "status", header: "Status", kind: "text", pdf: true, pdfWidth: 0.8 },
        { key: "channel", header: "Channel", kind: "text" },
        { key: "paymentMethod", header: "Payment method", kind: "text", pdf: true, pdfWidth: 1 },
        { key: "subtotal", header: "Subtotal", kind: "money", total: true },
        { key: "discount", header: "Discount", kind: "money", total: true },
        { key: "tax", header: "Tax", kind: "money", total: true },
        { key: "total", header: "Total", kind: "money", pdf: true, total: true },
        { key: "paid", header: "Paid", kind: "money", pdf: true, total: true },
        { key: "balance", header: "Balance due", kind: "money", pdf: true, total: true },
        { key: "cost", header: "Cost", kind: "money", total: true },
        { key: "profit", header: "Gross profit", kind: "money", pdf: true, total: true },
        { key: "soldBy", header: "Sold by", kind: "text" },
        { key: "notes", header: "Notes", kind: "text" },
      ],
      rows: rows.map((r) => {
        const refunded = r.status === "refunded";
        const paid = refunded ? 0 : Math.min(r.paidCents, r.totalCents);
        return {
          reference: r.reference,
          soldAt: r.soldAt,
          customer: r.customer ?? "Walk-in",
          status: label(r.status),
          channel: r.channel === "online" ? "Website" : "Counter",
          paymentMethod: label(r.paymentMethod),
          subtotal: m(r.subtotalCents),
          discount: m(r.discountCents),
          tax: m(r.taxCents),
          total: m(r.totalCents),
          paid: m(paid),
          balance: refunded ? 0 : m(Math.max(r.totalCents - paid, 0)),
          cost: m(r.costCents),
          profit: m(r.totalCents - r.taxCents - r.costCents),
          soldBy: r.soldBy,
          notes: r.notes,
        };
      }),
    };
  }

  if (type === "products") {
    const rows = await db.select().from(products).where(eq(products.organizationId, orgId)).orderBy(products.name);
    return {
      title: "Products",
      columns: [
        { key: "sku", header: "SKU", kind: "text", pdf: true, pdfWidth: 1 },
        { key: "name", header: "Name", kind: "text", pdf: true, pdfWidth: 2.4 },
        { key: "category", header: "Category", kind: "text", pdf: true, pdfWidth: 1.2 },
        { key: "unit", header: "Unit", kind: "text" },
        { key: "cost", header: "Cost", kind: "money", pdf: true },
        { key: "price", header: "Price", kind: "money", pdf: true },
        { key: "stockQty", header: "In stock", kind: "int", pdf: true, pdfWidth: 0.7, total: true },
        { key: "reorderLevel", header: "Reorder level", kind: "int", pdf: true, pdfWidth: 0.7 },
        { key: "stockValue", header: "Stock value (cost)", kind: "money", pdf: true, total: true },
        { key: "status", header: "Status", kind: "text", pdf: true, pdfWidth: 0.8 },
        { key: "description", header: "Description", kind: "text" },
      ],
      rows: rows.map((r) => ({
        sku: r.sku,
        name: r.name,
        category: r.category,
        unit: r.unit,
        cost: m(r.costCents),
        price: m(r.priceCents),
        stockQty: r.stockQty,
        reorderLevel: r.reorderLevel,
        stockValue: m(r.costCents * Math.max(r.stockQty, 0)),
        status: label(r.status),
        description: r.description,
      })),
    };
  }

  if (type === "customers") {
    const rows = await db.select().from(customers).where(eq(customers.organizationId, orgId)).orderBy(customers.name);
    return {
      title: "Customers",
      columns: [
        { key: "name", header: "Name", kind: "text", pdf: true, pdfWidth: 1.6 },
        { key: "email", header: "Email", kind: "text", pdf: true, pdfWidth: 2 },
        { key: "phone", header: "Phone", kind: "text", pdf: true, pdfWidth: 1.2 },
        { key: "company", header: "Company", kind: "text", pdf: true, pdfWidth: 1.4 },
        { key: "address", header: "Address", kind: "text", pdf: true, pdfWidth: 1.6 },
        { key: "tier", header: "Tier", kind: "text", pdf: true, pdfWidth: 0.7 },
        { key: "notes", header: "Notes", kind: "text" },
        { key: "createdAt", header: "Added", kind: "date", pdf: true, pdfWidth: 0.9 },
      ],
      rows: rows.map((r) => ({ ...r, tier: label(r.tier) })) as unknown as Record<string, Cell>[],
    };
  }

  if (type === "purchases") {
    const rows = await db.select().from(purchases).where(eq(purchases.organizationId, orgId)).orderBy(desc(purchases.purchasedAt));
    return {
      title: "Purchases",
      columns: [
        { key: "reference", header: "Reference", kind: "text", pdf: true, pdfWidth: 1.3 },
        { key: "purchasedAt", header: "Date", kind: "date", pdf: true },
        { key: "supplierName", header: "Supplier", kind: "text", pdf: true, pdfWidth: 2 },
        { key: "status", header: "Status", kind: "text", pdf: true, pdfWidth: 0.9 },
        { key: "subtotal", header: "Subtotal", kind: "money", pdf: true, total: true },
        { key: "tax", header: "Tax", kind: "money", pdf: true, total: true },
        { key: "total", header: "Total", kind: "money", pdf: true, total: true },
        { key: "notes", header: "Notes", kind: "text" },
      ],
      rows: rows.map((r) => ({
        reference: r.reference,
        purchasedAt: r.purchasedAt,
        supplierName: r.supplierName,
        status: label(r.status),
        subtotal: m(r.subtotalCents),
        tax: m(r.taxCents),
        total: m(r.totalCents),
        notes: r.notes,
      })),
    };
  }

  const rows = await db
    .select({ b: bookings, vehicle: vehicles.name, plate: vehicles.plate })
    .from(bookings)
    .innerJoin(vehicles, eq(vehicles.id, bookings.vehicleId))
    .where(and(eq(bookings.organizationId, orgId)))
    .orderBy(desc(bookings.startAt));
  return {
    title: "Vehicle hires",
    columns: [
      { key: "reference", header: "Reference", kind: "text", pdf: true, pdfWidth: 1.2 },
      { key: "vehicle", header: "Vehicle", kind: "text", pdf: true, pdfWidth: 1.5 },
      { key: "plate", header: "Plate", kind: "text", pdf: true, pdfWidth: 0.9 },
      { key: "customer", header: "Customer", kind: "text", pdf: true, pdfWidth: 1.4 },
      { key: "phone", header: "Phone", kind: "text" },
      { key: "startAt", header: "Pick-up", kind: "datetime", pdf: true, pdfWidth: 1.2 },
      { key: "endAt", header: "Return", kind: "datetime", pdf: true, pdfWidth: 1.2 },
      { key: "days", header: "Days", kind: "int", pdf: true, pdfWidth: 0.5, total: true },
      { key: "withDriver", header: "Driver", kind: "text" },
      { key: "status", header: "Status", kind: "text", pdf: true, pdfWidth: 0.8 },
      { key: "channel", header: "Source", kind: "text" },
      { key: "total", header: "Total", kind: "money", pdf: true, total: true },
      { key: "paid", header: "Paid", kind: "money", pdf: true, total: true },
      { key: "balance", header: "Balance due", kind: "money", pdf: true, total: true },
      { key: "payment", header: "Payment", kind: "text" },
    ],
    rows: rows.map(({ b, vehicle, plate }) => {
      const stopped = b.status === "cancelled" || b.paymentStatus === "refunded";
      const paid = b.paymentStatus === "refunded" ? 0 : Math.min(b.paidCents, b.totalCents);
      return {
        reference: b.reference,
        vehicle,
        plate,
        customer: b.customerName,
        phone: b.customerPhone,
        startAt: b.startAt,
        endAt: b.endAt,
        days: b.days,
        withDriver: b.withDriver ? "Yes" : "No",
        status: b.status === "active" ? "On hire" : b.status === "completed" ? "Returned" : label(b.status),
        channel: b.channel === "online" ? "Website" : "Desk",
        total: m(b.totalCents),
        paid: m(paid),
        balance: stopped ? 0 : m(Math.max(b.totalCents - paid, 0)),
        payment: label(b.paymentStatus === "deposit" ? "partial" : b.paymentStatus),
      };
    }),
  };
}
