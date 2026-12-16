import type { Metadata } from "next";
import { trackInvoiceUrl } from "@/lib/balances";
import { decodeId } from "@/lib/opaque-id";
import { notFound, redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { bookings, invoices, sales } from "@/db/schema";
import { ensureSchema } from "@/db/bootstrap";
import { loadStorefront } from "@/lib/shop";
import { getShopper } from "@/lib/shop-auth";
import { getWorkspaceSettings } from "@/lib/queries";
import { publicInvoice } from "@/lib/invoicing";
import { InvoiceDocument } from "@/components/invoice-document";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Invoice", robots: { index: false } };

type Params = { params: Promise<{ slug: string; id: string }> };

/** A website customer's own invoice — only ever theirs, only on this company's site. */
export default async function CustomerInvoicePage({ params }: Params) {
  await ensureSchema();
  const { slug, id } = await params;
  const shop = await loadStorefront(slug);
  if (!shop) notFound();
  const me = await getShopper(shop.org.id);
  if (!me) redirect(`/shop/${slug}/account`);
  // Only the unguessable code (i_…) opens an invoice; the row must also be this customer's.
  const invoiceId = decodeId("invoice", id) ?? 0;
  const [row] = invoiceId
    ? await db
        .select()
        .from(invoices)
        .where(and(eq(invoices.id, invoiceId), eq(invoices.organizationId, shop.org.id), eq(invoices.shopCustomerId, me.id)))
        .limit(1)
    : [];
  if (!row) notFound();
  const inv = publicInvoice(row);
  const company = await getWorkspaceSettings(shop.org.id);
  // What has reached the company so far, from the order or hire itself.
  const [src] =
    row.sourceType === "sale"
      ? await db.select({ paid: sales.paidCents }).from(sales).where(and(eq(sales.id, row.sourceId), eq(sales.organizationId, shop.org.id))).limit(1)
      : await db.select({ paid: bookings.paidCents }).from(bookings).where(and(eq(bookings.id, row.sourceId), eq(bookings.organizationId, shop.org.id))).limit(1);
  const paid = Math.min(src?.paid ?? 0, inv.totalCents);

  return (
    <InvoiceDocument shop={shop} inv={inv} company={company} paid={paid} billedEmail={me.email} backHref={`/shop/${slug}/account?tab=invoices`} backLabel="← My account" onlineUrl={trackInvoiceUrl(slug, shop.org.id, row.sourceType as "sale" | "booking", row.sourceId, row.reference)} />
  );
}
