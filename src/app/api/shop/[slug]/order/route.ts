import { notifyStaff } from "@/lib/notify";
import { normaliseTin, TIN_HINT } from "@/lib/tin";
import { proofToken, trackUrl } from "@/lib/balances";
import { after, NextResponse } from "next/server";
import { and, eq, inArray, or } from "drizzle-orm";
import { customers, products, saleItems, sales } from "@/db/schema";
import { insertReturning, withTransaction } from "@/db/crud";
import {
  ApiError,
  boundedInt,
  clientIp,
  EMAIL_RE,
  jsonError,
  optionalString,
  rateLimit,
  readJson,
  reference,
  requireString,
} from "@/lib/api-helpers";
import { computeSaleTotals } from "@/lib/documents";
import { applyStockDeltas } from "@/lib/inventory";
import { formatMoney } from "@/lib/format";
import { sendShopNotification } from "@/lib/notifications";
import { loadStorefront, orgManagers } from "@/lib/shop";
import { getShopper } from "@/lib/shop-auth";
import { applyDiscountCode, effectiveCents } from "@/lib/pricing";
import { asPlanId, PLANS } from "@/lib/plans";
import { count } from "drizzle-orm";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ slug: string }> };
type OrderBody = {
  name?: string;
  phone?: string;
  email?: string;
  fulfilment?: string;
  address?: string;
  payment?: string;
  note?: string;
  code?: string;
  /** "whatsapp" when the visitor chose "Order on WhatsApp". */
  via?: string;
  /** Business buyers: TIN for a VAT tax receipt (optional). */
  tin?: string;
  items?: Array<{ productId?: number | string; quantity?: number | string }>;
};

/** POST — a visitor places an order in the public shop. Becomes a pending online sale. */
export async function POST(request: Request, { params }: Params) {
  try {
    const shop = await loadStorefront((await params).slug);
    if (!shop || !shop.shopEnabled) throw new ApiError("This shop isn't available.", 404, "not_found");
    const ip = clientIp(request);
    await rateLimit(`shop:order:${ip}`, 8, 60 * 60_000);
    await rateLimit(`shop:order:org:${shop.org.id}`, 300, 60 * 60_000);

    const body = await readJson<OrderBody>(request);
    // No hidden spam-trap field: phone autofill filled it and real customers were refused.
    // Rate limits (per connection and per company) and the staff confirmation call stop spam.
    const name = requireString(body.name, "Your name", 160);
    const phone = requireString(body.phone, "Phone number", 40);
    if (!/^[+0-9 ()-]{7,20}$/.test(phone)) throw new ApiError("Enter a valid phone number.", 422, "validation");
    const buyerTin = normaliseTin(body.tin);
    if (buyerTin === false) throw new ApiError(`Check the TIN. ${TIN_HINT}`, 422, "validation");
    const email = optionalString(body.email, 200)?.toLowerCase() ?? null;
    if (email && !EMAIL_RE.test(email)) throw new ApiError("Enter a valid email address.", 422, "validation");
    const delivery = body.fulfilment !== "pickup";
    const address = delivery ? requireString(body.address, "Delivery address", 400) : null;
    const payment = body.payment === "mobile_money" ? "mobile_money" : "cash";

    const wanted = new Map<number, number>();
    for (const item of (body.items ?? []).slice(0, 30)) {
      const id = boundedInt(item.productId, { min: 0 });
      const qty = boundedInt(item.quantity, { min: 0 });
      if (qty > 100) throw new ApiError("You can order at most 100 of each item online. Call us for bigger orders.", 422, "validation");
      if (id > 0 && qty > 0) wanted.set(id, Math.min(100, (wanted.get(id) ?? 0) + qty));
    }
    if (!wanted.size) throw new ApiError("Your cart is empty.", 422, "validation");

    const orgId = shop.org.id;
    const shopper = await getShopper(orgId);
    const result = await withTransaction(async (tx) => {
      const rows = await tx
        .select()
        .from(products)
        .where(
          and(
            eq(products.organizationId, orgId),
            inArray(products.id, [...wanted.keys()]),
            eq(products.shopPublished, true),
            eq(products.status, "active"),
          ),
        );
      if (rows.length !== wanted.size) throw new ApiError("Some items are no longer available. Refresh the page.", 409, "stale_cart");
      // Prices always come from the database, never from the browser.
      const priced = rows.map((p) => ({
        productId: p.id,
        productName: p.name,
        quantity: wanted.get(p.id)!,
        unitPriceCents: effectiveCents(p.priceCents, p.salePriceCents, p.saleEndsAt),
        unitCostCents: p.costCents,
        stockQty: p.stockQty,
        taxType: p.taxType,
      }));
      for (const line of priced) {
        if (line.quantity > line.stockQty) {
          throw new ApiError(
            line.stockQty > 0 ? `Only ${line.stockQty} × ${line.productName} left.` : `${line.productName} just sold out.`,
            409,
            "insufficient_stock",
          );
        }
      }

      // Signed-in customers are linked to their own record; guests are matched by email/phone.
      const matchers = [eq(customers.phone, phone)];
      if (email) matchers.push(eq(customers.email, email));
      let [customer] = shopper?.customerId
        ? await tx.select().from(customers).where(and(eq(customers.organizationId, orgId), eq(customers.id, shopper.customerId))).limit(1)
        : await tx
            .select()
            .from(customers)
            .where(and(eq(customers.organizationId, orgId), or(...matchers)))
            .limit(1);
      if (!customer) {
        const { organizations } = await import("@/db/schema");
        const [org] = await tx.select({ plan: organizations.plan }).from(organizations).where(eq(organizations.id, orgId)).limit(1);
        const [used] = await tx.select({ value: count() }).from(customers).where(eq(customers.organizationId, orgId));
        if (Number(used?.value ?? 0) < PLANS[asPlanId(org?.plan)].limits.customers) {
          customer = await insertReturning(
            customers,
            { organizationId: orgId, name, email, phone, address, tier: "lead", notes: "Added from an online order." },
            tx,
          );
        }
      }

      const subtotal = priced.reduce((sum, l) => sum + l.quantity * l.unitPriceCents, 0);
      const discount = await applyDiscountCode(tx, orgId, body.code, "shop", subtotal, { consume: true });
      const totals = computeSaleTotals(priced, discount?.discountCents ?? 0, shop.taxRate);
      const sale = await insertReturning(
        sales,
        {
          organizationId: orgId,
          reference: reference("WEB"),
          customerId: customer?.id ?? null,
          status: "pending",
          paymentMethod: payment,
          ...totals,
          channel: "online",
          deliveryAddress: address,
          shopCustomerId: shopper?.id ?? null,
          discountCode: discount?.code ?? null,
          buyerTin,
          notes: [
            `${body.via === "whatsapp" && shop.whatsappOrdering ? "WhatsApp order" : "Online order"} · ${delivery ? "delivery" : "pickup"} · pay ${payment === "mobile_money" ? "with mobile money" : "on " + (delivery ? "delivery" : "pickup")}`,
            `Contact: ${name}, ${phone}${email ? ", " + email : ""}`,
            optionalString(body.note, 500) ? `Note: ${optionalString(body.note, 500)}` : "",
          ]
            .filter(Boolean)
            .join("\n"),
          soldBy: null,
          soldAt: new Date(),
        },
        tx,
      );
      await tx.insert(saleItems).values(
        priced.map((line) => ({
          saleId: sale.id,
          productId: line.productId,
          productName: line.productName,
          quantity: line.quantity,
          unitPriceCents: line.unitPriceCents,
          unitCostCents: line.unitCostCents,
          lineTotalCents: line.quantity * line.unitPriceCents,
        })),
      );
      // Pending sales reserve stock (and fail atomically if someone beat us to it).
      await applyStockDeltas(tx, orgId, priced.map((l) => ({ productId: l.productId, quantity: -l.quantity })));
      return { sale, priced };
    });

    const totalLabel = formatMoney(result.sale.totalCents, shop.org.currency);
    after(async () => {
      await sendShopNotification({
        organizationId: orgId,
        shopName: shop.org.name,
        kind: "order",
        reference: result.sale.reference,
        customerName: name,
        customerPhone: phone,
        customerEmail: email,
        totalLabel,
        lines: result.priced.map((l) => `${l.quantity} × ${l.productName}`),
        staff: await orgManagers(orgId),
        trackUrl: trackUrl(shop.org.slug, orgId, "sale", result.sale.id, result.sale.reference),
      });
      await notifyStaff(orgId, "orders", {
        kind: "online_order",
        title: `New online order ${result.sale.reference}`,
        body: `${name} · ${totalLabel} · ${result.priced.map((l) => `${l.quantity} × ${l.productName}`).join(", ")}`,
        link: "/dashboard/sales",
      });
    });
    return NextResponse.json(
      {
        reference: result.sale.reference,
        totalCents: result.sale.totalCents,
        proofToken: proofToken(shop.org.id, "sale", result.sale.id),
        trackUrl: trackUrl(shop.org.slug, shop.org.id, "sale", result.sale.id, result.sale.reference),
      },
      { status: 201 },
    );
  } catch (error) {
    return jsonError(error);
  }
}
