import type { ReactNode } from "react";
import { UiIcon } from "@/components/icons";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { Sidebar, type NavItem } from "@/components/sidebar";
import { LiquidBackground } from "@/components/liquid";
import { roleCan, type Permission, type ProductKey } from "@/lib/access";
import { RouteProgress } from "@/components/route-progress";
import { WorkspaceProvider } from "@/components/currency";
import { OfflineManager } from "@/components/pwa";
import { ensureSeeded } from "@/lib/seed";
import { twoFactorSetupRequired } from "@/lib/security-policy";
import { headers } from "next/headers";
import { db } from "@/db";
import { paymentProofs, settings } from "@/db/schema";
import { and, eq, inArray, sql } from "drizzle-orm";
import { mediaUrl } from "@/lib/media";
import { getPlatform } from "@/lib/platform";
import { DashboardFooter, TopBar } from "@/components/top-bar";

export const dynamic = "force-dynamic";

const SETUP_PATH = "/dashboard/security-setup";
/** Time of this request: the first clock reading, identical on server and client. */
const requestTime = () => Date.now();

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  try {
    await ensureSeeded();
  } catch (error) {
    console.error("[seed]", error);
  }

  const session = await getSession();
  if (!session) redirect("/login");
  if (session.user.isBlocked) redirect("/login");

  const { entitlements, user, org } = session;
  const isPlatformOwner = user.role === "owner";
  const hasOrg = org.id > 0;
  const canManage = hasOrg && (org.role === "owner" || org.role === "admin" || isPlatformOwner);
  // REQUIRE_2FA: until two-factor is on, the only thing this user can do is set it up.
  const mustSetUp2fa = twoFactorSetupRequired(session);
  // Redirect (rather than hide the page) so no page data is rendered at all.
  if (mustSetUp2fa && (await headers()).get("x-pathname") !== SETUP_PATH) redirect(SETUP_PATH);

  const shopLocked = !entitlements.modules.onlineShop && !isPlatformOwner;
  const has = (p: ProductKey) => org.products.includes(p);
  const can = (perm: Permission) => isPlatformOwner || roleCan(org.role, perm);
  const sells = has("sales") || has("shop");
  // Read access follows the job: a dispatcher doesn't need the till, a cashier doesn't need the fleet.
  const seesSales = sells && (can("sales.write") || org.role === "admin" || org.role === "owner");
  const seesStock = has("sales") && (can("stock.write") || org.role === "admin" || org.role === "owner");
  const seesHire = has("logistics") && (can("bookings.write") || can("fleet.write"));
  const seesWebsite = (has("shop") || has("logistics")) && can("shop.manage");
  // Proofs of payment waiting for someone who can approve them.
  const proofTypes = [...(seesSales ? ["sale"] : []), ...(has("logistics") && can("bookings.write") ? ["booking"] : [])];
  let pendingProofs = 0;
  if (hasOrg && proofTypes.length) {
    try {
      const [row] = await db
        .select({ n: sql<number>`count(*)` })
        .from(paymentProofs)
        .where(and(eq(paymentProofs.organizationId, org.id), eq(paymentProofs.status, "pending"), inArray(paymentProofs.sourceType, proofTypes)));
      pendingProofs = Number(row?.n ?? 0);
    } catch {
      /* badge is a nicety */
    }
  }
  const items: NavItem[] = hasOrg
    ? [
        ...(seesSales || !seesHire ? [{ href: "/dashboard", label: "Overview", icon: "overview", section: "Workspace" }] : []),
        ...(seesSales || seesHire
          ? [{ href: "/dashboard/assistant", label: "AI assistant", icon: "ai", section: "Workspace", locked: !entitlements.modules.ai && !isPlatformOwner }]
          : []),
        ...(seesSales
          ? [
              { href: "/dashboard/sales", label: has("sales") ? "Sales" : "Orders", icon: "sales", section: has("sales") ? "Sell" : "Shop" },
              { href: "/dashboard/products", label: "Products", icon: "products", section: has("sales") ? "Sell" : "Shop" },
              { href: "/dashboard/reports", label: "Day closing & reports", icon: "reports", section: has("sales") ? "Sell" : "Shop" },
              { href: "/dashboard/expenses", label: "Expenses", icon: "expenses", section: has("sales") ? "Sell" : "Shop" },
            ]
          : []),
        ...(seesWebsite && has("shop")
          ? [{ href: "/dashboard/shop", label: "Online shop", icon: "shop", section: has("sales") ? "Sell" : "Shop", locked: shopLocked }]
          : []),
        ...(seesStock
          ? [
              { href: "/dashboard/purchases", label: "Purchases", icon: "purchases", section: "Stock", locked: !entitlements.modules.purchases && !isPlatformOwner },
              { href: "/dashboard/inventory", label: "Stock control", icon: "inventory", section: "Stock", locked: !entitlements.modules.stockAdjustments && !isPlatformOwner },
            ]
          : []),
        ...(seesHire
          ? [
              { href: "/dashboard/bookings", label: "Bookings", icon: "bookings", section: "Logistics" },
              { href: "/dashboard/fleet", label: "Fleet", icon: "fleet", section: "Logistics" },
              ...(!seesSales ? [{ href: "/dashboard/expenses", label: "Expenses", icon: "expenses", section: "Logistics" }] : []),
            ]
          : []),
        ...(seesWebsite && has("logistics") && !has("shop")
          ? [{ href: "/dashboard/shop", label: "Booking website", icon: "shop", section: "Logistics", locked: shopLocked }]
          : []),
        ...(seesSales || seesHire ? [{ href: "/dashboard/invoices", label: "Invoices", icon: "invoices", section: "People" }] : []),
        ...(proofTypes.length
          ? [{ href: "/dashboard/payment-checks", label: "Payment checks", icon: "checks", section: "People", ...(pendingProofs ? { badge: String(pendingProofs) } : {}) }]
          : []),
        { href: "/dashboard/customers", label: "Customers", icon: "customers", section: "People" },
        ...(seesSales || seesHire ? [{ href: "/dashboard/credit", label: "Customer credit", icon: "credit", section: "People" }] : []),
        ...(canManage
          ? [
              { href: "/dashboard/team", label: "Team", icon: "team", section: "People", locked: !entitlements.modules.teamManagement && !isPlatformOwner },
              { href: "/dashboard/subscription", label: "Plan & billing", icon: "subscription", section: "Account" },
            ]
          : []),
        ...(seesSales || seesHire || seesWebsite
          ? [{ href: "/dashboard/exchange-rates", label: "Exchange rates", icon: "invoices", section: "Account" }]
          : []),
        ...(seesSales || seesHire ? [{ href: "/dashboard/devices", label: "Devices", icon: "devices", section: "Account" }] : []),
        { href: "/dashboard/settings", label: "Settings", icon: "settings", section: "Account" },
      ]
    : [{ href: "/dashboard/settings", label: "Settings", icon: "settings", section: "Account" }];
  if (isPlatformOwner) {
    items.push(
      { href: "/dashboard/admin", label: "Platform admin", icon: "admin", section: "Platform" },
      { href: "/dashboard/payouts", label: "Payouts", icon: "purchases", section: "Platform" },
    );
  }


  const [brandRow] = hasOrg
    ? await db.select({ logo: settings.logoMediaId, color: settings.brandColor }).from(settings).where(eq(settings.organizationId, org.id)).limit(1)
    : [];
  const brand = hasOrg ? { name: org.name, logoUrl: brandRow?.logo ? mediaUrl(brandRow.logo) : null, color: brandRow?.color || "#0f766e" } : null;

  const platform = await getPlatform();
  const menuLinks = [
    { href: "/dashboard/settings", label: "Settings & profile" },
    ...(canManage ? [{ href: "/dashboard/subscription", label: "Plan & billing" }] : []),
    ...(isPlatformOwner ? [{ href: "/dashboard/admin", label: "Platform admin" }] : []),
  ];

  return (
    <div className="app-shell flex min-h-screen flex-col lg:flex-row">
      <LiquidBackground />
      <RouteProgress />
      <Sidebar
        items={items}
        user={{ name: user.name, email: user.email, role: user.role, jobTitle: user.jobTitle }}
        planName={entitlements.planName}
        isPaid={entitlements.isPaid}
        orgs={session.orgs.map((o) => ({ id: o.id, name: o.name, role: o.role, plan: o.plan }))}
        activeOrgId={org.id}
        brand={brand}
      />
      <main className="min-w-0 flex-1">
        <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:py-8">
          {mustSetUp2fa ? null : <TopBar name={user.name} serverNow={requestTime()} support={platform.support} links={menuLinks} />}
          {!hasOrg && !isPlatformOwner ? (
            <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              You&apos;re not a member of any organisation yet. Ask an owner to add you to their team
              {isPlatformOwner ? (
                <>
                  , or open the{" "}
                  <Link href="/dashboard/admin" className="font-semibold underline">
                    platform admin console
                  </Link>
                </>
              ) : null}
              .
            </div>
          ) : null}
          {mustSetUp2fa ? null : !user.twoFactorEnabled && (isPlatformOwner || org.role === "owner") ? (
            <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200/80 bg-white px-4 py-3 text-sm text-slate-700">
              <span className="flex items-start gap-2.5">
                <UiIcon name="shield" className="mt-px size-[18px] shrink-0 text-indigo-700" />
                <span>
                <strong>Protect your account.</strong> As {isPlatformOwner ? "the platform owner" : "the owner"}, turn on
                two-factor authentication so a stolen password isn&apos;t enough to sign in.
                </span>
              </span>
              <Link href="/dashboard/settings" className="font-medium text-indigo-700 underline-offset-2 hover:underline">
                Set it up
              </Link>
            </div>
          ) : null}
          {org.status === "suspended" ? (
            <div className="mb-6 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
              <strong>{org.name}</strong> is suspended. Your data is safe and readable, but changes are disabled until
              the organisation is reactivated by Itekadeck support.
            </div>
          ) : null}
          <WorkspaceProvider
            value={{
              currency: org.currency,
              canManage,
              canExport: hasOrg && (entitlements.modules.dataExport || isPlatformOwner),
              role: org.role,
              products: org.products,
              isPlatformOwner,
              orgName: org.name,
            }}
          >
            <div className="page-enter">{children}</div>
          </WorkspaceProvider>
          <DashboardFooter support={platform.support} />
          {hasOrg || isPlatformOwner ? <OfflineManager owner={`${user.id}:${hasOrg ? org.id : 0}`} warmUrls={items.map((i) => i.href)} /> : null}
        </div>
      </main>
    </div>
  );
}
