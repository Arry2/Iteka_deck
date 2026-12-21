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
import { ThermalPageSize } from "@/components/thermal-page-size";
import "./receipt.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Tax receipt", robots: { index: false } };

export default async function TaxReceiptPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ w?: string }>;
}) {
  const narrow = (await searchParams).w === "58";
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
    <main className={`tr-page${narrow ? " tr-58" : ""}`}>
      <style>{`@page { size: ${narrow ? 58 : 80}mm 297mm; margin: 0; }`}</style>
      <ThermalPageSize selector=".tax-receipt" widthMm={narrow ? 58 : 80} marginMm={0} />
      <nav className="tr-tools no-print" style={{ ["--brand" as string]: "#1d4d3a" }}>
        <Link href={`/invoice/${encodeId("sale", sale.id)}`}>Back to the sale</Link>
        <span className="tr-widths">
          <Link href={`/receipt/${encodeId("receipt", receipt.id)}`} replace aria-current={narrow ? undefined : "page"}>
            80 mm
          </Link>
          <Link href={`/receipt/${encodeId("receipt", receipt.id)}?w=58`} replace aria-current={narrow ? "page" : undefined}>
            58 mm
          </Link>
        </span>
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
