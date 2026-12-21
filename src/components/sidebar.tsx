"use client";

import Link from "next/link";
import { NotificationBell } from "@/components/notification-bell";
import { usePathname, useRouter } from "next/navigation";
import { Fragment, useState } from "react";
import { initials } from "@/lib/format";
import { api } from "@/lib/client";
import { btn, Spinner, useToast } from "@/components/ui";
import { clearOfflineCopies, prepareSignOut } from "@/components/pwa";
import { LogoMark } from "@/components/logo";

export type NavItem = {
  href: string;
  label: string;
  icon: string;
  badge?: string;
  locked?: boolean;
  ownerOnly?: boolean;
  /** Group heading shown above the first item of each section. */
  section?: string;
};

const ICONS: Record<string, string> = {
  overview: "M3 10.5 10 4l7 6.5M5 9.5V17h10V9.5",
  customers: "M7 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm10 0a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM1.5 19c0-3 2.5-5 5.5-5s5.5 2 5.5 5M13 14.2c2.9.2 5 2.1 5 4.8",
  products: "M3 7.5 10 4l7 3.5v9L10 20l-7-3.5v-9Zm0 0 7 3.5 7-3.5M10 11v9",
  sales: "M4 19V5m0 14h16M8 16V9m4 7V6m4 10v-5",
  purchases: "M3 5h2.2l1.5 9.5h9.8L19 8H6.4M9 19.5a1 1 0 1 1-2 0 1 1 0 0 1 2 0Zm8 0a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z",
  inventory: "M4 8.5 10 5l6 3.5v7L10 19l-6-3.5v-7Zm6 3.5 6-3.5M10 12v7m0-7L4 8.5",
  subscription: "M3 8.5h14v10H3v-10Zm0 0 2.5-4H17l2.5 4M14.5 13.5h3",
  team: "M8 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm8 0a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM2 19c0-3 2.7-5 6-5s6 2 6 5m2-5c2.6.3 4 2.2 4 5",
  fleet: "M2 15.5V7.5h11v8M13 10h4l3 3.5v2h-7M5.5 18a1.7 1.7 0 1 0 0-3.4 1.7 1.7 0 0 0 0 3.4Zm11 0a1.7 1.7 0 1 0 0-3.4 1.7 1.7 0 0 0 0 3.4ZM2 15.5h1.8m3.4 0h7.6",
  bookings: "M4 6.5h16v13H4v-13Zm0 4h16M8.5 4v4m7-4v4M8 14h2.5m3 0H16m-8 3h2.5",
  invoices: "M7 3.5h10a1 1 0 0 1 1 1V20l-2.5-1.5L13 20l-2.5-1.5L8 20l-2-1.2V4.5a1 1 0 0 1 1-1ZM9 8h6m-6 3.5h6M9 15h3",
  reports: "M6 3.5h9l4 4V20.5H6v-17Zm9 0v4h4M9 16v-3m3 3v-6m3 6v-4",
  expenses: "M4 7h16v11H4V7Zm0 3h16M7.5 4.5h9M15 14.5h2.5",
  credit: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17Zm0 4v9m-2.5-6.5c0-1 1.1-1.7 2.5-1.7s2.5.7 2.5 1.7-1.1 1.6-2.5 1.8-2.5.8-2.5 1.8 1.1 1.7 2.5 1.7 2.5-.7 2.5-1.7",
  devices: "M6 8V4h12v4M6 17H4.5a1 1 0 0 1-1-1v-6a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2v6a1 1 0 0 1-1 1H18M7 14h10v6H7v-6Z",
  checks: "M4 6.5h16v11H4v-11Zm0 3.5h16M7.5 14.5h3m4.2.2 1.3 1.3 2.5-2.7",
  shop: "M4 9.5 5.5 4h13L20 9.5M4 9.5h16M4 9.5a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0 2.7 2.7 0 0 0 5.3 0M5.5 12.5V20h13v-7.5M10 20v-4.5h4V20",
  admin: "M12 3 4.5 6v5.5c0 4.5 3.2 8 7.5 9.5 4.3-1.5 7.5-5 7.5-9.5V6L12 3Zm-3 9 2.2 2.2L15.5 10",
  ai: "M11 3.5 12.7 8l4.5 1.7-4.5 1.8L11 16l-1.8-4.5L4.8 9.7 9.2 8 11 3.5Zm7 10 .9 2.2 2.1.8-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.8.9-2.2Z",
  settings: "M10 12.5a2.5 2.5 0 1 0 5 0 2.5 2.5 0 0 0-5 0Zm2.5-9.5v2m0 15v-2m6.5-7.5h-2m-11 0h-2m13.2-5.2-1.4 1.4m-9.6 9.6-1.4 1.4m0-12.4 1.4 1.4m9.6 9.6 1.4 1.4",
};

function Icon({ name, className = "size-[18px]" }: { name: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d={ICONS[name] ?? ICONS.overview} />
    </svg>
  );
}

function LockIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <rect x="5.5" y="10.5" width="11" height="9" rx="2" />
      <path d="M8.5 10.5V8a3 3 0 0 1 6 0v2.5" />
    </svg>
  );
}

function BrandMark({ brand, size }: { brand?: { name: string; logoUrl: string | null; color: string } | null; size: string }) {
  if (brand?.logoUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={brand.logoUrl} alt="" className={`${size} shrink-0 rounded-lg bg-white object-contain p-0.5`} />;
  }
  const letters = (brand?.name ?? "Itekadeck").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "ID";
  return (
    <span
      className={`${size} ${brand ? "" : "liquid-fill"} relative flex shrink-0 items-center justify-center rounded-lg text-xs font-semibold text-white ring-1 ring-white/10`}
      style={brand ? { background: `linear-gradient(135deg, ${brand.color}, color-mix(in oklab, ${brand.color} 60%, #000))` } : undefined}
    >
      {brand ? letters : <LogoMark size={40} className="relative z-10 size-full" />}
    </span>
  );
}

export function Sidebar({
  items,
  user,
  planName,
  isPaid,
  orgs,
  activeOrgId,
  brand,
}: {
  items: NavItem[];
  user: { name: string; email: string; role: string; jobTitle: string | null };
  planName: string;
  isPaid: boolean;
  orgs: Array<{ id: number; name: string; role: string; plan: string }>;
  activeOrgId: number;
  /** The company's own name, logo and colour — the workspace is theirs. */
  brand?: { name: string; logoUrl: string | null; color: string } | null;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const toast = useToast();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [switching, setSwitching] = useState<number | null>(null);

  async function switchOrg(organizationId: number) {
    if (organizationId === activeOrgId) return;
    setSwitching(organizationId);
    try {
      await api("/api/org", { method: "POST", body: { organizationId } });
      // Saved pages belong to the company just left.
      await clearOfflineCopies();
      window.location.reload();
    } catch {
      setSwitching(null);
      toast.push({ title: "Could not switch organisation", tone: "error" });
    }
  }

  async function signOut() {
    if (!(await prepareSignOut())) return;
    setSigningOut(true);
    try {
      await api("/api/auth/logout", { method: "POST" });
      router.replace("/login");
      router.refresh();
    } catch {
      setSigningOut(false);
      toast.push({ title: "Could not sign out", tone: "error" });
    }
  }

  const nav = (
    <div className="flex h-full flex-col gap-0.5 overflow-y-auto px-3 pt-3 pb-4">
      <div className="mb-5 flex items-center gap-2 px-2 pt-1.5">
        <Link href="/dashboard" className="flex min-w-0 flex-1 items-center gap-2.5">
          <BrandMark brand={brand} size="size-9" />
          <span className="min-w-0">
            <span className="block truncate text-[15px] font-semibold tracking-[-0.01em] text-white">{brand?.name ?? "Itekadeck"}</span>
            {brand ? <span className="block text-xs text-[var(--side-muted,#93b2ac)]">on Itekadeck</span> : null}
          </span>
        </Link>
        {brand ? <NotificationBell tone="dark" /> : null}
      </div>

      {items.map((item, index) => {
        const heading = item.section && item.section !== items[index - 1]?.section ? item.section : null;
        const active = pathname === item.href || (item.href !== "/dashboard" && pathname.startsWith(item.href + "/"));
        return (
          <Fragment key={item.href}>
          {heading ? (
            <p className={`px-3 pb-1.5 text-xs text-[var(--side-muted,#93b2ac)] ${index > 0 ? "pt-5" : ""}`}>{heading}</p>
          ) : null}
          <Link
            href={item.href}
            onClick={() => setMobileOpen(false)}
            className={`group relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors ${
              active ? "nav-active font-medium text-white" : "text-[var(--side-ink,#e3eeec)]/80 hover:bg-white/[0.06] hover:text-white"
            }`}
          >
            <span className={active ? "text-[#99f6e4]" : "text-[var(--side-muted,#93b2ac)] group-hover:text-white/90"}>
              <Icon name={item.icon} />
            </span>
            <span className="flex-1 truncate">{item.label}</span>
            {item.locked ? (
              <span className="text-[var(--side-muted,#93b2ac)]" title="Upgrade to unlock">
                <LockIcon />
              </span>
            ) : null}
            {item.badge ? (
              <span className="min-w-5 rounded-full bg-[#5eead4]/20 px-1.5 py-0.5 text-center text-[11px] font-medium text-[#ccfbf1]">
                {item.badge}
              </span>
            ) : null}
          </Link>
          </Fragment>
        );
      })}

      <div className="mt-auto space-y-3 pt-4">
        {orgs.length === 1 && orgs[0].id > 0 ? (
          <div className="rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2.5">
            <p className="text-xs text-[var(--side-muted,#93b2ac)]">Organisation</p>
            <p className="mt-1 flex items-center gap-2 text-[12px] font-semibold text-white">
              <span className="min-w-0 flex-1 truncate">{orgs[0].name}</span>
              <span className="text-[9px] text-[#99f6e4]">{orgs[0].role}</span>
            </p>
          </div>
        ) : null}
        {orgs.length > 1 ? (
          <div className="rounded-lg border border-white/10 bg-white/[0.04] p-3">
            <p className="mb-2 text-xs text-[var(--side-muted,#93b2ac)]">
              Organisation
            </p>
            <div className="space-y-1">
              {orgs.map((org) => (
                <button
                  key={org.id}
                  type="button"
                  onClick={() => void switchOrg(org.id)}
                  disabled={switching !== null}
                  className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12px] font-semibold transition ${
                    org.id === activeOrgId
                      ? "bg-white/10 text-white"
                      : "text-slate-400 hover:bg-white/10 hover:text-white"
                  }`}
                >
                  <span className="flex size-5 shrink-0 items-center justify-center rounded bg-white/10 text-[9px] font-semibold">
                    {org.name.slice(0, 2).toUpperCase()}
                  </span>
                  <span className="min-w-0 flex-1 truncate">{org.name}</span>
                  {switching === org.id ? (
                    <Spinner className="size-3 animate-spin text-slate-300" />
                  ) : org.id === activeOrgId ? (
                    <span className="text-[9px] text-[#99f6e4]">{org.role}</span>
                  ) : null}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {!isPaid ? (
          <div className="rounded-lg border border-white/10 bg-white/[0.04] p-3.5">
            <p className="text-xs font-semibold text-white">You&apos;re on {planName}</p>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
              Unlock purchases, stock adjustments, reports and team seats.
            </p>
            <Link
              href="/dashboard/subscription"
              className="mt-3 flex items-center justify-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-[13px] font-semibold text-[#0d302d] transition hover:bg-white/90"
            >
              Upgrade plan
            </Link>
          </div>
        ) : null}

        <div className="rounded-lg border border-white/10 bg-white/[0.04] p-3">
          <div className="flex items-center gap-2.5">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[#0f766e] text-xs font-semibold text-white">
              {initials(user.name)}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-semibold text-white">{user.name}</p>
              <p className="truncate text-[11px] text-slate-400">{user.jobTitle ?? user.email}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void signOut()}
            disabled={signingOut}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg border border-white/10 px-3 py-1.5 text-[12px] font-semibold text-slate-300 transition hover:bg-white/10 hover:text-white disabled:opacity-50"
          >
            Sign out
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Mobile top bar */}
      <div className="sticky top-0 z-40 flex items-center justify-between gap-3 border-b border-slate-200/80 bg-white/95 px-4 py-2.5 lg:hidden">
        <button
          type="button"
          onClick={() => setMobileOpen(true)}
          className="flex items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-2 text-slate-600"
          aria-label="Open navigation"
        >
          <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
            <path d="M4 7h16M4 12h16M4 17h16" />
          </svg>
        </button>
        <Link href="/dashboard" className="flex items-center gap-2">
          <BrandMark brand={brand} size="size-7" />
          <span className="max-w-40 truncate text-sm font-semibold tracking-tight">{brand?.name ?? "Itekadeck"}</span>
        </Link>
        <div className="flex items-center gap-1">
          {brand ? <NotificationBell tone="light" /> : null}
          <Link href="/dashboard/subscription" className={btn.tiny}>
            <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-700">{planName}</span>
          </Link>
        </div>
      </div>

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="animate-fade-in absolute inset-0 bg-slate-950/40" onClick={() => setMobileOpen(false)} />
          <div className="drawer-in glass-dark absolute inset-y-0 left-0 w-72">{nav}</div>
        </div>
      ) : null}

      {/* Desktop sidebar */}
      <aside className="glass-dark hidden w-[248px] shrink-0 border-r lg:sticky lg:top-0 lg:block lg:h-screen">
        {nav}
      </aside>
    </>
  );
}
