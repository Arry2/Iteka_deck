import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { customers, products, purchases, sales, users } from "@/db/schema";
import { ApiError, assertModule, auth, jsonError, requireOrg } from "@/lib/api-helpers";

export const dynamic = "force-dynamic";

type Row = Record<string, string | number | boolean | Date | null | undefined>;

/** CSV cell, quoted, with spreadsheet formula injection neutralised. */
function cell(value: Row[string]) {
  if (value === null || value === undefined) return "";
  let text = value instanceof Date ? value.toISOString() : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function toCsv(rows: Row[], columns: Array<[key: string, header: string]>) {
  const lines = [columns.map(([, header]) => cell(header)).join(",")];
  for (const row of rows) lines.push(columns.map(([key]) => cell(row[key])).join(","));
  return "﻿" + lines.join("\r\n") + "\r\n";
}

const money = (cents: number) => (cents / 100).toFixed(2);

/** GET /api/export?type=sales|products|customers|purchases → CSV download. */
export async function GET(request: Request) {
  try {
    const session = await auth();
    const { orgId } = requireOrg(session);
    assertModule(session, "dataExport");
    const type = new URL(request.url).searchParams.get("type") ?? "";

    let csv: string;
    if (type === "sales") {
      const rows = await db
        .select({
          reference: sales.reference,
          soldAt: sales.soldAt,
          customer: customers.name,
          status: sales.status,
          paymentMethod: sales.paymentMethod,
          subtotalCents: sales.subtotalCents,
          discountCents: sales.discountCents,
          taxCents: sales.taxCents,
          totalCents: sales.totalCents,
          costCents: sales.costCents,
          soldBy: users.name,
          notes: sales.notes,
        })
        .from(sales)
        .leftJoin(customers, eq(customers.id, sales.customerId))
        .leftJoin(users, eq(users.id, sales.soldBy))
        .where(eq(sales.organizationId, orgId))
        .orderBy(desc(sales.soldAt));
      csv = toCsv(
        rows.map((r) => ({
          ...r,
          subtotal: money(r.subtotalCents),
          discount: money(r.discountCents),
          tax: money(r.taxCents),
          total: money(r.totalCents),
          cost: money(r.costCents),
          profit: money(r.totalCents - r.taxCents - r.costCents),
        })),
        [
          ["reference", "Reference"],
          ["soldAt", "Date"],
          ["customer", "Customer"],
          ["status", "Status"],
          ["paymentMethod", "Payment method"],
          ["subtotal", "Subtotal"],
          ["discount", "Discount"],
          ["tax", "Tax"],
          ["total", "Total"],
          ["cost", "Cost"],
          ["profit", "Gross profit"],
          ["soldBy", "Sold by"],
          ["notes", "Notes"],
        ],
      );
    } else if (type === "products") {
      const rows = await db.select().from(products).where(eq(products.organizationId, orgId)).orderBy(products.name);
      csv = toCsv(
        rows.map((r) => ({ ...r, cost: money(r.costCents), price: money(r.priceCents) })),
        [
          ["sku", "SKU"],
          ["name", "Name"],
          ["category", "Category"],
          ["unit", "Unit"],
          ["cost", "Cost"],
          ["price", "Price"],
          ["stockQty", "In stock"],
          ["reorderLevel", "Reorder level"],
          ["status", "Status"],
          ["description", "Description"],
        ],
      );
    } else if (type === "customers") {
      const rows = await db.select().from(customers).where(eq(customers.organizationId, orgId)).orderBy(customers.name);
      csv = toCsv(rows, [
        ["name", "Name"],
        ["email", "Email"],
        ["phone", "Phone"],
        ["company", "Company"],
        ["address", "Address"],
        ["tier", "Tier"],
        ["notes", "Notes"],
        ["createdAt", "Created"],
      ]);
    } else if (type === "purchases") {
      const rows = await db
        .select()
        .from(purchases)
        .where(eq(purchases.organizationId, orgId))
        .orderBy(desc(purchases.purchasedAt));
      csv = toCsv(
        rows.map((r) => ({ ...r, subtotal: money(r.subtotalCents), tax: money(r.taxCents), total: money(r.totalCents) })),
        [
          ["reference", "Reference"],
          ["purchasedAt", "Date"],
          ["supplierName", "Supplier"],
          ["status", "Status"],
          ["subtotal", "Subtotal"],
          ["tax", "Tax"],
          ["total", "Total"],
          ["notes", "Notes"],
        ],
      );
    } else {
      throw new ApiError("Choose sales, products, customers or purchases.", 422, "validation");
    }

    const filename = `${session.org.slug}-${type}-${new Date().toISOString().slice(0, 10)}.csv`;
    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename.replace(/[^a-z0-9._-]/gi, "-")}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return jsonError(error);
  }
}
