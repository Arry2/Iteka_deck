import type { Metadata } from "next";
import { trackInvoiceUrl } from "@/lib/balances";
import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { bookings, invoices, sales } from "@/db/schema";
import { ensureSchema } from "@/db/bootstrap";
import { loadStorefront } from "@/lib/shop";
import { verifyProofToken } from "@/lib/balances";
import { cleanReference, findByReference } from "@/lib/tracking";
import { getWorkspaceSettings } from "@/lib/queries";
import { publicInvoice } from "@/lib/invoicing";
import { InvoiceDocument } from "@/components/invoice-document";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Invoice", robots: { index: false } };

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ ref?: string; t?: string }> };

/**
 * A guest's invoice, opened from their private tracking link (no account).
 * The signed token in the link must match this exact order or booking.
 */
export default async function GuestInvoicePage({ params, searchParams }: Props) {
  await ensureSchema();
  const { slug } = await params;
  const { ref: rawRef, t } = await searchParams;
  const shop = await loadStorefront(slug);
  if (!shop) notFound();
  const ref = cleanReference(rawRef);
  const found = ref ? await findByReference(shop.org.id, ref) : null;
  if (!found || !verifyProofToken(shop.org.id, found.type, found.id, t)) notFound();
  const [row] = await db
    .select()
    .from(invoices)
    .where(and(eq(invoices.organizationId, shop.org.id), eq(invoices.sourceType, found.type), eq(invoices.sourceId, found.id)))
    .limit(1);
  if (!row) notFound();
  const inv = publicInvoice(row);
  const company = await getWorkspaceSettings(shop.org.id);
  const [src] =
    found.type === "sale"
      ? await db.select({ paid: sales.paidCents }).from(sales).where(and(eq(sales.id, found.id), eq(sales.organizationId, shop.org.id))).limit(1)
      : await db.select({ paid: bookings.paidCents }).from(bookings).where(and(eq(bookings.id, found.id), eq(bookings.organizationId, shop.org.id))).limit(1);
  const paid = Math.min(src?.paid ?? 0, inv.totalCents);
  const back = `/shop/${slug}/track?ref=${encodeURIComponent(row.reference)}&t=${encodeURIComponent(String(t))}`;
  return <InvoiceDocument shop={shop} inv={inv} company={company} paid={paid} billedEmail={row.customerEmail} backHref={back} backLabel="← Back to tracking" onlineUrl={trackInvoiceUrl(slug, shop.org.id, found.type, found.id, row.reference)} />;
}
