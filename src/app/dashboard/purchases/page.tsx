import Link from "next/link";
import { getPageSessionFor } from "@/lib/page-session";
import { getProducts, getPurchaseItems, getPurchases } from "@/lib/queries";
import { PurchasesClient } from "./purchases-client";

export const dynamic = "force-dynamic";

export default async function PurchasesPage() {
  const session = await getPageSessionFor({ products: ["sales"], permissions: ["stock.write"] });
  const entitlements = session?.entitlements;
  const hasAccess = Boolean(entitlements?.modules.purchases) || session?.user.role === "owner";

  if (!hasAccess) {
    return (
      <div className="space-y-6">
        <header>
          <p className="text-xs font-bold tracking-widest text-indigo-600 uppercase">Supply</p>
          <h1 className="mt-1 text-2xl font-black tracking-tight text-slate-900 sm:text-3xl">Purchases</h1>
        </header>
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <div className="grid-bg mx-auto flex size-16 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 text-3xl">
            🔒
          </div>
          <h2 className="mt-5 text-xl font-bold tracking-tight text-slate-900">
            Purchase orders are a Pro feature
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-500">
            Your {entitlements?.planName ?? "Starter"} plan covers customers, products and sales. Upgrade to raise
            purchase orders, receive stock from suppliers and track landed costs.
          </p>
          <Link
            href="/dashboard/subscription"
            className="mt-6 inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-indigo-600/20"
          >
            See upgrade options
          </Link>
        </div>
      </div>
    );
  }

  const [purchases, products] = await Promise.all([getPurchases(session!.org.id), getProducts(session!.org.id)]);
  const itemsMap = await getPurchaseItems(purchases.map((p) => p.id));

  return (
    <PurchasesClient
      initialPurchases={purchases}
      initialItems={Object.fromEntries(itemsMap)}
      products={products.map((p) => ({
        id: p.id,
        name: p.name,
        sku: p.sku,
        costCents: p.costCents,
        unit: p.unit,
      }))}
    />
  );
}
