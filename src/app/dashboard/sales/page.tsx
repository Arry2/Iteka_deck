import { getPageSessionFor } from "@/lib/page-session";
import { getCustomers, getMonthlySeries, getProducts, getSaleItems, getSales } from "@/lib/queries";
import { getWorkspaceSettings } from "@/lib/queries";
import { SalesClient } from "./sales-client";
import { listRates } from "@/lib/fx";
import { ebmSettings } from "@/lib/tax-receipts";

export const dynamic = "force-dynamic";

export default async function SalesPage({
  searchParams,
}: {
  searchParams: Promise<{ new?: string }>;
}) {
  const [session, params] = await Promise.all([getPageSessionFor({ products: ["sales", "shop"], permissions: ["sales.write"] }), searchParams]);
  const [rates, ebm] = await Promise.all([listRates(session!.org.id), ebmSettings(session!.org.id)]);
  const [sales, customers, products, series, settings] = await Promise.all([
    getSales(session!.org.id),
    getCustomers(session!.org.id),
    getProducts(session!.org.id),
    getMonthlySeries(12, session!.org.id),
    getWorkspaceSettings(session!.org.id),
  ]);
  const itemsMap = await getSaleItems(sales.map((s) => s.id));

  const limits = session?.entitlements.limits ?? { products: 0, customers: 0, salesPerMonth: 0, users: 0 };

  return (
    <SalesClient
      initialSales={sales}
      initialItems={Object.fromEntries(itemsMap)}
      customers={customers.map((c) => ({ id: c.id, name: c.name, tier: c.tier, tin: c.tin ?? null }))}
      ebmMode={ebm.mode}
      company={{
        address: (settings as { address?: string | null }).address ?? null,
        phone: (settings as { phone?: string | null }).phone ?? null,
        tin: (settings as { taxId?: string | null }).taxId ?? null,
        invoiceNote: (settings as { invoiceNote?: string | null }).invoiceNote ?? null,
      }}
      products={products.map((p) => ({
        id: p.id,
        name: p.name,
        sku: p.sku,
        barcode: p.barcode ?? null,
        priceCents: p.priceCents,
        stockQty: p.stockQty,
        unit: p.unit,
        taxType: p.taxType ?? "B",
      }))}
      rates={rates.map((r) => ({ currency: r.currency, rate: r.rate }))}
      series={series}
      taxRateBp={settings.taxRate}
      openNew={params?.new === "1"}
      canUseReports={Boolean(session?.entitlements.modules.reports) || session?.user.role === "owner"}
      monthlyLimit={session?.entitlements.isOwner ? 100000 : limits.salesPerMonth}
    />
  );
}
