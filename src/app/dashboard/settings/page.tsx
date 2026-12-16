import { getPageSession } from "@/lib/page-session";
import { getSubscriptionData, getWorkspaceSettings } from "@/lib/queries";
import { SettingsClient } from "./settings-client";
import { SecurityPanel } from "./security-panel";
import { PlatformCard } from "./platform-card";
import { AppearanceCard } from "./appearance-card";
import { AiCard } from "./ai-card";
import { TaxReceiptsCard, WhatsappQrCard, type Features } from "./selling-tools";
import { db } from "@/db";
import { settings as settingsTable } from "@/db/schema";
import { eq } from "drizzle-orm";
import { companyBrand } from "@/lib/notify";
import { aiAllowance, aiEnabled } from "@/lib/ai";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const session = await getPageSession();
  if (!session) return null;
  const [settings, { history }] = await Promise.all([
    getWorkspaceSettings(session.org.id),
    getSubscriptionData(session.org.id),
  ]);

  const orgId = session.org.id;
  const [row] = orgId > 0 ? await db.select().from(settingsTable).where(eq(settingsTable.organizationId, orgId)).limit(1) : [];
  const brand = orgId > 0 ? await companyBrand(orgId) : null;
  const features: Features = {
    ebmMode: (row?.ebmMode as Features["ebmMode"]) ?? "off",
    ebmVsdcUrl: row?.ebmVsdcUrl ?? "",
    ebmBranchId: row?.ebmBranchId ?? "00",
    ebmDeviceNo: row?.ebmDeviceNo ?? "",
    tin: row?.taxId ?? "",
    whatsappNumber: row?.whatsappNumber ? `+${row.whatsappNumber}` : "",
    whatsappOrdering: row?.whatsappOrdering ?? false,
    shopCurrencies: (row?.shopCurrencies ?? "").split(",").filter(Boolean),
  };
  const canManage = ["owner", "admin"].includes(session.org.role) || session.user.role === "owner";
  const sells = session.org.products.includes("sales") || session.org.products.includes("shop");
  const hasSite = session.org.products.includes("shop") || session.org.products.includes("logistics");

  return (
    <div className="space-y-6">
    <SettingsClient
      user={{
        name: session.user.name,
        email: session.user.email,
        role: session.user.role === "owner" ? "platform owner" : session.org.role,
        jobTitle: session.user.jobTitle,
        phone: session.user.phone,
        createdAt: session.user.createdAt,
      }}
      plan={session.entitlements.plan}
      planName={session.entitlements.planName}
      grantedByOwner={session.entitlements.grantedByOwner}
      canEditWorkspace={session.org.id > 0 && (["owner", "admin"].includes(session.org.role) || session.user.role === "owner")}
      settings={{
        companyName: settings.companyName,
        currency: settings.currency,
        taxRateBp: settings.taxRate,
        lowStockThreshold: settings.lowStockThreshold,
        address: settings.address ?? "",
        phone: settings.phone ?? "",
        email: settings.email ?? "",
        taxId: settings.taxId ?? "",
        invoiceNote: settings.invoiceNote ?? "",
      }}
      paymentCount={history.length}
    />
    {session.org.id > 0 ? (
      <PlatformCard initial={session.org.products} canEdit={session.org.role === "owner" || session.user.role === "owner"} />
    ) : null}
    {session.org.id > 0 ? (
      <AiCard
        enabled={aiEnabled()}
        included={session.entitlements.isOwner || session.entitlements.modules.ai}
        planName={session.entitlements.planName}
        allowance={session.entitlements.modules.ai && !session.entitlements.isOwner ? await aiAllowance(session.org.id, session.entitlements.plan) : null}
        hasWebsite={session.org.products.includes("shop") || session.org.products.includes("logistics")}
        canEdit={["owner", "admin"].includes(session.org.role) || session.user.role === "owner"}
        storefrontHelper={(settings as { aiStorefrontHelper?: boolean }).aiStorefrontHelper ?? true}
      />
    ) : null}
    {orgId > 0 && sells ? <TaxReceiptsCard initial={features} canEdit={canManage} /> : null}
    {orgId > 0 && hasSite ? (
      <WhatsappQrCard
        initial={features}
        canEdit={canManage}
        shopUrl={row?.shopEnabled && brand ? brand.siteUrl : null}
        companyName={settings.companyName || session.org.name}
        baseCurrency={session.org.currency}
      />
    ) : null}
    <AppearanceCard />
    <SecurityPanel />
    </div>
  );
}
