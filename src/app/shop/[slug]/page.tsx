import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { loadStorefront, publicProducts, publicVehicles } from "@/lib/shop";
import { ensureSchema } from "@/db/bootstrap";
import { StorefrontClient } from "./storefront-client";
import { shopRates } from "@/lib/fx";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  await ensureSchema();
  const shop = await loadStorefront((await params).slug);
  if (!shop) return { title: "Shop not found" };
  return {
    title: `${shop.org.name} — Shop & hire`,
    description: shop.tagline ?? `Order equipment and hire vehicles from ${shop.org.name}.`,
  };
}

export default async function StorefrontPage({ params }: Params) {
  await ensureSchema();
  const shop = await loadStorefront((await params).slug);
  if (!shop) notFound();
  const [products, vehicles, rates] = await Promise.all([
    shop.shopEnabled ? publicProducts(shop.org.id) : Promise.resolve([]),
    shop.rentalsEnabled ? publicVehicles(shop.org.id) : Promise.resolve([]),
    shopRates(shop.org.id),
  ]);
  return <StorefrontClient shop={shop} products={products} vehicles={vehicles} rates={rates} />;
}
