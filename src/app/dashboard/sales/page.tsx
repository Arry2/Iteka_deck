import { getPageSessionFor } from "@/lib/page-session";
import { getCustomers, getMonthlySeries, getProducts, getSaleItems, getSales } from "@/lib/queries";
import { getWorkspaceSettings } from "@/lib/queries";
import { SalesClient } from "./sales-client";

export const dynamic = "force-dynamic";

export default async function SalesPage({
  searchParams,
}: {
  searchParams: Promise<{ new?: string }>;
}) {
  const [session, params] = await Promise.all([getPageSessionFor({ products: ["sales", "shop"], permissions: ["sales.write"] }), searchParams]);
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
      customers={customers.map((c) => ({ id: c.id, name: c.name, tier: c.tier }))}
      products={products.map((p) => ({
        id: p.id,
        name: p.name,
        sku: p.sku,
        priceCents: p.priceCents,
        stockQty: p.stockQty,
        unit: p.unit,
      }))}
      series={series}
      taxRateBp={settings.taxRate}
      openNew={params?.new === "1"}
      canUseReports={Boolean(session?.entitlements.modules.reports) || session?.user.role === "owner"}
      monthlyLimit={session?.entitlements.isOwner ? 100000 : limits.salesPerMonth}
    />
  );
}
