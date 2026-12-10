import { and, asc, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { bookings, discountCodes, organizations, products, sales, settings, vehicles } from "@/db/schema";
import { mediaUrl } from "@/lib/media";
import { getPageSessionFor } from "@/lib/page-session";
import { ShopAdminClient } from "./shop-admin-client";

export const dynamic = "force-dynamic";

export default async function ShopAdminPage() {
  const session = await getPageSessionFor({ products: ["shop", "logistics"], permissions: ["shop.manage"] });
  const orgId = session.org.id;
  const [config] = await db.select().from(settings).where(eq(settings.organizationId, orgId)).limit(1);
  const [org] = await db.select({ slug: organizations.slug }).from(organizations).where(eq(organizations.id, orgId)).limit(1);
  const [codes, logoMedia] = await Promise.all([
    db.select().from(discountCodes).where(eq(discountCodes.organizationId, orgId)).orderBy(desc(discountCodes.createdAt)),
    config?.logoMediaId ? Promise.resolve([{ id: config.logoMediaId, url: mediaUrl(config.logoMediaId)! }]) : Promise.resolve([]),
  ]);
  const [catalogue, fleet, orders, requests] = await Promise.all([
    db
      .select({ id: products.id, name: products.name, sku: products.sku, category: products.category, priceCents: products.priceCents, stockQty: products.stockQty, status: products.status, shopPublished: products.shopPublished })
      .from(products)
      .where(eq(products.organizationId, orgId))
      .orderBy(asc(products.category), asc(products.name)),
    db
      .select({ id: vehicles.id, name: vehicles.name, plate: vehicles.plate, type: vehicles.type, color: vehicles.color, dailyRateCents: vehicles.dailyRateCents, status: vehicles.status, shopPublished: vehicles.shopPublished })
      .from(vehicles)
      .where(eq(vehicles.organizationId, orgId))
      .orderBy(asc(vehicles.name)),
    db
      .select({ id: sales.id, reference: sales.reference, totalCents: sales.totalCents, status: sales.status, soldAt: sales.soldAt, notes: sales.notes, deliveryAddress: sales.deliveryAddress })
      .from(sales)
      .where(and(eq(sales.organizationId, orgId), eq(sales.channel, "online")))
      .orderBy(desc(sales.soldAt))
      .limit(8),
    db
      .select({ id: bookings.id, reference: bookings.reference, customerName: bookings.customerName, totalCents: bookings.totalCents, status: bookings.status, startAt: bookings.startAt, createdAt: bookings.createdAt })
      .from(bookings)
      .where(and(eq(bookings.organizationId, orgId), eq(bookings.channel, "online")))
      .orderBy(desc(bookings.createdAt))
      .limit(8),
  ]);
  return (
    <ShopAdminClient
      slug={org?.slug ?? ""}
      allowed={session.entitlements.modules.onlineShop || session.entitlements.isOwner}
      initial={{ shopEnabled: config?.shopEnabled ?? false, rentalsEnabled: config?.rentalsEnabled ?? false, shopTagline: config?.shopTagline ?? "" }}
      hasContact={Boolean(config?.phone)}
      companyProducts={session.org.products}
      companyName={config?.companyName ?? session.org.name}
      canBrand={["owner", "admin"].includes(session.org.role) || session.user.role === "owner"}
      branding={{
        brandColor: config?.brandColor ?? "#0f766e",
        shopHeadline: config?.shopHeadline ?? "",
        shopAbout: config?.shopAbout ?? "",
        shopPaymentInstructions: config?.shopPaymentInstructions ?? "",
        logo: logoMedia,
      }}
      codes={codes}
      products={catalogue}
      vehicles={fleet}
      orders={orders}
      requests={requests}
    />
  );
}
