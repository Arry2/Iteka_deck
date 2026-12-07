import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { loadStorefront } from "@/lib/shop";
import { ensureSchema } from "@/db/bootstrap";
import { AccountClient } from "./account-client";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ slug: string }>; searchParams: Promise<{ reset?: string; verify?: string; tab?: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  await ensureSchema();
  const shop = await loadStorefront((await params).slug);
  return { title: shop ? `My account — ${shop.org.name}` : "Not found", robots: { index: false } };
}

export default async function ShopAccountPage({ params, searchParams }: Params) {
  await ensureSchema();
  const shop = await loadStorefront((await params).slug);
  if (!shop || (!shop.shopEnabled && !shop.rentalsEnabled)) notFound();
  const { reset, verify, tab } = await searchParams;
  const token = (v: unknown) => (typeof v === "string" && /^[\w-]{20,100}$/.test(v) ? v : null);
  return <AccountClient shop={shop} resetToken={token(reset)} verifyToken={token(verify)} initialTab={typeof tab === "string" ? tab.slice(0, 20) : null} />;
}
