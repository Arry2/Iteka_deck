import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { loadStorefront } from "@/lib/shop";
import { ensureSchema } from "@/db/bootstrap";
import { TrackClient } from "./track-client";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ slug: string }>; searchParams: Promise<{ ref?: string; t?: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  await ensureSchema();
  const shop = await loadStorefront((await params).slug);
  return { title: shop ? `Track an order or booking — ${shop.org.name}` : "Not found", robots: { index: false } };
}

/** Customers without an account follow one order or hire here. */
export default async function TrackPage({ params, searchParams }: Params) {
  await ensureSchema();
  const shop = await loadStorefront((await params).slug);
  if (!shop || (!shop.shopEnabled && !shop.rentalsEnabled)) notFound();
  const { ref, t } = await searchParams;
  const clean = (v: unknown, re: RegExp) => (typeof v === "string" && re.test(v) ? v : null);
  return <TrackClient shop={shop} initialRef={clean(ref, /^[A-Za-z0-9-]{3,40}$/)} initialToken={clean(t, /^[\w-]{16,64}$/)} />;
}
