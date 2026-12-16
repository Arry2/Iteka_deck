import type { Metadata } from "next";
import { and, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import Link from "next/link";
import { db } from "@/db";
import { sales, taxReceipts, users } from "@/db/schema";
import { decodeId, encodeId } from "@/lib/opaque-id";
import { getPageSession } from "@/lib/page-session";
import { ebmSettings } from "@/lib/tax-receipts";
import { TaxReceiptDocument } from "@/components/tax-receipt-document";
import { PrintButton } from "@/app/shop/[slug]/account/invoice/[id]/print-button";
import "./receipt.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Tax receipt", robots: { index: false } };

export default async function TaxReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getPageSession();
  const orgId = session.org.id;
  if (!orgId) notFound();
  const receiptId = decodeId("receipt", (await params).id);
  if (!receiptId) notFound();

  const [receipt] = await db
    .select()
    .from(taxReceipts)
    .where(and(eq(taxReceipts.id, receiptId), eq(taxReceipts.organizationId, orgId)))
    .limit(1);
  if (!receipt) notFound();
  const [sale] = await db.select().from(sales).where(and(eq(sales.id, receipt.saleId), eq(sales.organizationId, orgId))).limit(1);
  if (!sale) notFound();
  const [cfg, seller] = await Promise.all([
    ebmSettings(orgId),
    sale.soldBy ? db.select({ name: users.name }).from(users).where(eq(users.id, sale.soldBy)).limit(1) : Promise.resolve([]),
  ]);

  return (
    <main className="tr-page">
      <nav className="tr-tools no-print" style={{ ["--brand" as string]: "#1d4d3a" }}>
        <Link href={`/invoice/${encodeId("sale", sale.id)}`}>Back to the sale</Link>
        <PrintButton />
      </nav>
      <TaxReceiptDocument
        receipt={receipt}
        company={{ name: cfg.companyName, tin: cfg.tin, address: cfg.address, phone: cfg.phone }}
        saleReference={sale.reference}
        soldAt={sale.soldAt}
        currency={session.org.currency}
        cashier={seller[0]?.name ?? null}
      />
    </main>
  );
}
