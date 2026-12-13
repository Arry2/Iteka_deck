"use client";

import Link from "next/link";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import type { Storefront } from "@/lib/shop";
import { LanguageSwitch } from "@/components/language-switch";

export type Shopper = { id: number; name: string; email: string; phone: string | null; address: string | null; emailVerified?: boolean; unread?: number };

/** CSS variables that paint a company's website in its own colours. */
export function brandStyle(shop: Storefront): CSSProperties {
  return { ["--brand" as string]: shop.brandColor };
}

export function initialsOf(name: string) {
  return name
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

export function StoreLogo({ shop, size = 36 }: { shop: Storefront; size?: number }) {
  return shop.logoUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={shop.logoUrl} alt={shop.org.name} style={{ width: size, height: size }} className="shrink-0 rounded-xl object-cover shadow-md ring-1 ring-white" />
  ) : (
    <span
      style={{ width: size, height: size, background: "linear-gradient(135deg, var(--brand), color-mix(in oklab, var(--brand) 60%, #06b6d4))" }}
      className="flex shrink-0 items-center justify-center rounded-xl text-sm font-black text-white shadow-md"
    >
      {initialsOf(shop.org.name)}
    </span>
  );
}

/** Who is signed in to this company's website (null = guest). */
export function useShopper(slug: string) {
  const [shopper, setShopper] = useState<Shopper | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    fetch(`/api/shop/${slug}/account`, { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => alive && setShopper(d.customer ? { ...d.customer, unread: Number(d.unread ?? 0) } : null))
      .catch(() => alive && setShopper(null));
    return () => {
      alive = false;
    };
  }, [slug]);
  return [shopper, setShopper] as const;
}

export function StoreHeader({ shop, shopper, nav, right }: { shop: Storefront; shopper: Shopper | null | undefined; nav?: ReactNode; right?: ReactNode }) {
  return (
    <header className="sticky top-0 z-40 border-b border-white/60 bg-white/60 shadow-sm shadow-slate-900/5 backdrop-blur-xl backdrop-saturate-150">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <Link href={`/shop/${shop.org.slug}`} className="flex min-w-0 items-center gap-2.5">
          <StoreLogo shop={shop} />
          <span translate="no" className="truncate text-[16px] font-bold tracking-tight text-slate-900">{shop.org.name}</span>
        </Link>
        {nav ? <nav className="hidden items-center gap-1 text-sm font-medium text-slate-600 md:flex">{nav}</nav> : null}
        <div className="flex items-center gap-2">
          <LanguageSwitch compact short />
          <Link
            href={`/shop/${shop.org.slug}/account${shopper?.unread ? "?tab=notifications" : ""}`}
            className="press flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm font-semibold text-slate-700 transition hover:bg-white/70"
            aria-label={shopper?.unread ? `My account, ${shopper.unread} new notifications` : undefined}
          >
            <span className="relative flex size-7 items-center justify-center rounded-full bg-slate-900/5 text-xs font-bold">
              {shopper ? initialsOf(shopper.name) : "👤"}
              {shopper?.unread ? (
                <span className="cart-bump absolute -top-1.5 -right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-black text-white ring-2 ring-white">
                  {shopper.unread > 9 ? "9+" : shopper.unread}
                </span>
              ) : null}
            </span>
            <span className="hidden sm:inline">{shopper ? "My account" : "Sign in"}</span>
          </Link>
          {right}
        </div>
      </div>
    </header>
  );
}
