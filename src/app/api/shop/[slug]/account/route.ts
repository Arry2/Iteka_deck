import { NextResponse } from "next/server";
import { proofsForCustomer } from "@/lib/balances";
import { randomBytes } from "node:crypto";
import { and, count, desc, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { bookings, customers, invoices, notifications, organizations, saleItems, sales, shopCustomers, shopTokens, vehicles } from "@/db/schema";
import { insertReturning, updateWhere, withTransaction } from "@/db/crud";
import {
  ApiError,
  assertUnderLimit,
  clearLimit,
  clientIp,
  EMAIL_RE,
  isUniqueViolation,
  jsonError,
  optionalString,
  rateLimit,
  readJson,
  recordHit,
  requireString,
  toInt,
} from "@/lib/api-helpers";
import { hashPassword, verifyPassword } from "@/lib/auth";
import { validateNewPassword } from "@/lib/password-policy";
import { appBaseUrl } from "@/lib/mailer";
import { asPlanId, PLANS } from "@/lib/plans";
import { loadStorefront } from "@/lib/shop";
import { createShopSession, destroyAllShopSessions, destroyShopSession, getShopper, hashShopToken } from "@/lib/shop-auth";
import { issueInvoice, publicInvoice, readyToInvoice, requestRefund } from "@/lib/invoicing";
import { markRead, notifyStaff } from "@/lib/notify";
import { emailParts, sendCompanyEmail } from "@/lib/notifications";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ slug: string }> };
const WINDOW = 15 * 60_000;

function publicProfile(c: typeof shopCustomers.$inferSelect) {
  return { id: c.id, name: c.name, email: c.email, phone: c.phone, address: c.address, emailVerified: Boolean(c.emailVerifiedAt) };
}

const VERIFY_TTL = 48 * 60 * 60_000;

/** Emails a one-time link proving the customer owns the address. */
async function sendVerification(shop: { org: { id: number; name: string; slug: string }; brandColor: string }, me: typeof shopCustomers.$inferSelect) {
  const token = randomBytes(32).toString("base64url");
  await db.insert(shopTokens).values({ token: hashShopToken(token), shopCustomerId: me.id, purpose: "verify", expiresAt: new Date(Date.now() + VERIFY_TTL) });
  const link = `${appBaseUrl()}/shop/${shop.org.slug}/account?verify=${encodeURIComponent(token)}`;
  await sendCompanyEmail({
    organizationId: shop.org.id,
    companyName: shop.org.name,
    brandColor: shop.brandColor,
    to: me.email,
    toName: me.name,
    subject: `${shop.org.name}: confirm your email`,
    heading: `Welcome, ${me.name.split(" ")[0]}`,
    template: "customer_verify",
    bodyHtml:
      emailParts.p(`Please confirm this is your email address so ${shop.org.name} can send you invoices and booking reminders. The link works for 48 hours.`) +
      emailParts.button("Confirm my email", link, shop.brandColor) +
      emailParts.p("If you didn't create this account, you can ignore this email."),
    text: `Confirm your email for ${shop.org.name} within 48 hours: ${link}`,
  });
}

/** GET — the signed-in customer's profile, orders and bookings for this company only. */
export async function GET(_request: Request, { params }: Params) {
  try {
    const shop = await loadStorefront((await params).slug);
    if (!shop) throw new ApiError("Not found.", 404, "not_found");
    const me = await getShopper(shop.org.id);
    if (!me) return NextResponse.json({ customer: null });
    const orgId = shop.org.id;
    const [orders, hires] = await Promise.all([
      db
        .select({
          id: sales.id,
          reference: sales.reference,
          status: sales.status,
          totalCents: sales.totalCents,
          paidCents: sales.paidCents,
          discountCents: sales.discountCents,
          soldAt: sales.soldAt,
          deliveryAddress: sales.deliveryAddress,
        })
        .from(sales)
        .where(and(eq(sales.organizationId, orgId), eq(sales.shopCustomerId, me.id)))
        .orderBy(desc(sales.soldAt))
        .limit(50),
      db
        .select({
          id: bookings.id,
          reference: bookings.reference,
          status: bookings.status,
          paymentStatus: bookings.paymentStatus,
          startAt: bookings.startAt,
          endAt: bookings.endAt,
          days: bookings.days,
          totalCents: bookings.totalCents,
          paidCents: bookings.paidCents,
          withDriver: bookings.withDriver,
          vehicleName: vehicles.name,
          vehicleType: vehicles.type,
          vehicleColor: vehicles.color,
        })
        .from(bookings)
        .innerJoin(vehicles, eq(vehicles.id, bookings.vehicleId))
        .where(and(eq(bookings.organizationId, orgId), eq(bookings.shopCustomerId, me.id)))
        .orderBy(desc(bookings.startAt))
        .limit(50),
    ]);
    const [issued, notes, unread, proofs] = await Promise.all([
      db.select().from(invoices).where(and(eq(invoices.organizationId, orgId), eq(invoices.shopCustomerId, me.id))).orderBy(desc(invoices.issuedAt)).limit(50),
      db
        .select({ id: notifications.id, kind: notifications.kind, title: notifications.title, body: notifications.body, link: notifications.link, readAt: notifications.readAt, createdAt: notifications.createdAt })
        .from(notifications)
        .where(and(eq(notifications.organizationId, orgId), eq(notifications.shopCustomerId, me.id)))
        .orderBy(desc(notifications.createdAt))
        .limit(30),
      db
        .select({ value: count() })
        .from(notifications)
        .where(and(eq(notifications.organizationId, orgId), eq(notifications.shopCustomerId, me.id), isNull(notifications.readAt))),
      proofsForCustomer(orgId, me.id),
    ]);
    // Latest proof of payment for each order/hire (pending, approved or rejected with the reason).
    const lastProof = (type: string, id: number) => proofs.find((p) => p.sourceType === type && p.sourceId === id) ?? null;
    const invoiceFor = (type: string, id: number) => issued.find((i) => i.sourceType === type && i.sourceId === id);
    const items = orders.length
      ? await db
          .select({ saleId: saleItems.saleId, name: saleItems.productName, quantity: saleItems.quantity })
          .from(saleItems)
          .where(inArray(saleItems.saleId, orders.map((o) => o.id)))
      : [];
    return NextResponse.json({
      customer: publicProfile(me),
      orders: orders.map((o) => ({
        ...o,
        items: items.filter((i) => i.saleId === o.id).map(({ name, quantity }) => ({ name, quantity })),
        invoiceId: invoiceFor("sale", o.id)?.id ?? null,
        canConfirm: !invoiceFor("sale", o.id) && readyToInvoice({ type: "sale", id: o.id }, o.status),
        balanceCents: o.status === "refunded" ? 0 : Math.max(0, o.totalCents - o.paidCents),
        proof: lastProof("sale", o.id),
      })),
      bookings: hires.map((b) => ({
        ...b,
        invoiceId: invoiceFor("booking", b.id)?.id ?? null,
        canConfirm: !invoiceFor("booking", b.id) && readyToInvoice({ type: "booking", id: b.id }, b.status),
        balanceCents: b.status === "cancelled" || b.paymentStatus === "refunded" ? 0 : Math.max(0, b.totalCents - b.paidCents),
        proof: lastProof("booking", b.id),
      })),
      invoices: issued.map(publicInvoice),
      notifications: notes,
      unread: Number(unread[0]?.value ?? 0),
    });
  } catch (error) {
    return jsonError(error);
  }
}

type Body = {
  action?: string;
  name?: string;
  email?: string;
  phone?: string;
  address?: string;
  password?: string;
  currentPassword?: string;
  token?: string;
  bookingId?: number;
  orderId?: number;
  invoiceId?: number;
  reason?: string;
  ids?: unknown;
};

/** POST { action: register | login | logout | forgot | reset | profile | cancel_booking | verify | resend_verification | confirm | request_refund | read_notifications } */
export async function POST(request: Request, { params }: Params) {
  try {
    const { slug } = await params;
    const shop = await loadStorefront(slug);
    if (!shop) throw new ApiError("Not found.", 404, "not_found");
    const orgId = shop.org.id;
    const ip = clientIp(request);
    const body = await readJson<Body>(request);

    switch (body.action) {
      case "register": {
        await rateLimit(`shop:register:${ip}`, 5, WINDOW);
        const name = requireString(body.name, "Your name", 160);
        const email = requireString(body.email, "Email", 200).toLowerCase();
        if (!EMAIL_RE.test(email)) throw new ApiError("Enter a valid email address.", 422, "validation");
        const phone = optionalString(body.phone, 40);
        const password = await validateNewPassword(body.password, { email, name });
        try {
          const created = await withTransaction(async (tx) => {
            // Link to (or add to) the company's own customer list.
            let [customer] = await tx
              .select({ id: customers.id })
              .from(customers)
              .where(and(eq(customers.organizationId, orgId), eq(customers.email, email)))
              .limit(1);
            if (!customer) {
              const [org] = await tx.select({ plan: organizations.plan }).from(organizations).where(eq(organizations.id, orgId)).limit(1);
              const [used] = await tx.select({ value: count() }).from(customers).where(eq(customers.organizationId, orgId));
              if (Number(used?.value ?? 0) < PLANS[asPlanId(org?.plan)].limits.customers) {
                customer = await insertReturning(customers, { organizationId: orgId, name, email, phone, tier: "regular", notes: "Created a website account." }, tx);
              }
            }
            return insertReturning(
              shopCustomers,
              { organizationId: orgId, name, email, phone, passwordHash: hashPassword(password), customerId: customer?.id ?? null, lastLoginAt: new Date() },
              tx,
            );
          });
          await createShopSession(orgId, created.id);
          await sendVerification(shop, created);
          return NextResponse.json({ customer: publicProfile(created) }, { status: 201 });
        } catch (error) {
          if (isUniqueViolation(error)) throw new ApiError("You already have an account here — sign in instead.", 409, "conflict");
          throw error;
        }
      }

      case "login": {
        const email = requireString(body.email, "Email", 200).toLowerCase();
        const pairKey = `shop:login:${orgId}:${ip}:${email}`;
        const accountKey = `shop:login:acct:${orgId}:${email}`;
        await assertUnderLimit(pairKey, 10, WINDOW);
        await assertUnderLimit(accountKey, 15, WINDOW);
        const [me] = await db
          .select()
          .from(shopCustomers)
          .where(and(eq(shopCustomers.organizationId, orgId), eq(shopCustomers.email, email)))
          .limit(1);
        if (!verifyPassword(String(body.password ?? ""), me?.passwordHash)) {
          await recordHit(pairKey, WINDOW);
          await recordHit(accountKey, WINDOW);
          throw new ApiError("Wrong email or password.", 401, "invalid_credentials");
        }
        await clearLimit(pairKey);
        await db.update(shopCustomers).set({ lastLoginAt: new Date() }).where(eq(shopCustomers.id, me!.id));
        await createShopSession(orgId, me!.id);
        return NextResponse.json({ customer: publicProfile(me!) });
      }

      case "logout": {
        await destroyShopSession(orgId);
        return NextResponse.json({ ok: true });
      }

      case "forgot": {
        await rateLimit(`shop:forgot:${ip}`, 5, 60 * 60_000);
        const email = String(body.email ?? "").trim().toLowerCase();
        const [me] = EMAIL_RE.test(email)
          ? await db.select().from(shopCustomers).where(and(eq(shopCustomers.organizationId, orgId), eq(shopCustomers.email, email))).limit(1)
          : [];
        if (me) {
          const token = randomBytes(32).toString("base64url");
          await db.insert(shopTokens).values({ token: hashShopToken(token), shopCustomerId: me.id, purpose: "reset", expiresAt: new Date(Date.now() + 60 * 60_000) });
          const link = `${appBaseUrl()}/shop/${slug}/account?reset=${encodeURIComponent(token)}`;
          await sendCompanyEmail({
            organizationId: orgId,
            companyName: shop.org.name,
            brandColor: shop.brandColor,
            to: me.email,
            toName: me.name,
            subject: `${shop.org.name}: reset your password`,
            heading: "Reset your password",
            template: "password_reset",
            bodyHtml:
              emailParts.p(`Use this link within an hour to choose a new password for your ${shop.org.name} account.`) +
              emailParts.button("Reset my password", link, shop.brandColor) +
              emailParts.p("If you didn't ask for this, ignore this email — your password stays the same."),
            text: `Reset your ${shop.org.name} password within an hour: ${link}`,
          });
        }
        // Same answer either way, so the form can't reveal who has an account.
        return NextResponse.json({ ok: true });
      }

      case "reset": {
        await rateLimit(`shop:reset:${ip}`, 10, WINDOW);
        const tokenHash = hashShopToken(String(body.token ?? ""));
        const [row] = await db
          .select({ token: shopTokens, customer: shopCustomers })
          .from(shopTokens)
          .innerJoin(shopCustomers, eq(shopCustomers.id, shopTokens.shopCustomerId))
          .where(and(eq(shopTokens.token, tokenHash), eq(shopTokens.purpose, "reset"), isNull(shopTokens.usedAt), gt(shopTokens.expiresAt, new Date()), eq(shopCustomers.organizationId, orgId)))
          .limit(1);
        if (!row) throw new ApiError("This reset link is invalid or has expired. Ask for a new one.", 400, "invalid_token");
        const password = await validateNewPassword(body.password, { email: row.customer.email, name: row.customer.name });
        const used = await updateWhere(shopTokens, { usedAt: new Date() }, and(eq(shopTokens.token, tokenHash), isNull(shopTokens.usedAt)));
        if (!used) throw new ApiError("This reset link was already used.", 400, "invalid_token");
        // Clicking the emailed link proves the address too.
        await db.update(shopCustomers).set({ passwordHash: hashPassword(password), emailVerifiedAt: row.customer.emailVerifiedAt ?? new Date() }).where(eq(shopCustomers.id, row.customer.id));
        await destroyAllShopSessions(row.customer.id);
        await createShopSession(orgId, row.customer.id);
        return NextResponse.json({ customer: publicProfile(row.customer) });
      }

      case "profile": {
        const me = await getShopper(orgId);
        if (!me) throw new ApiError("Please sign in.", 401, "unauthorized");
        const changes: Partial<typeof shopCustomers.$inferInsert> = {};
        if (body.name !== undefined) changes.name = requireString(body.name, "Your name", 160);
        if (body.phone !== undefined) changes.phone = optionalString(body.phone, 40);
        if (body.address !== undefined) changes.address = optionalString(body.address, 400);
        if (body.password) {
          if (!verifyPassword(String(body.currentPassword ?? ""), me.passwordHash)) throw new ApiError("Your current password is wrong.", 401, "invalid_credentials");
          changes.passwordHash = hashPassword(await validateNewPassword(body.password, { email: me.email, name: me.name }));
        }
        await db.update(shopCustomers).set(changes).where(eq(shopCustomers.id, me.id));
        if (changes.passwordHash) {
          await destroyAllShopSessions(me.id);
          await createShopSession(orgId, me.id);
        }
        return NextResponse.json({ customer: publicProfile({ ...me, ...changes } as typeof me) });
      }

      case "cancel_booking": {
        const me = await getShopper(orgId);
        if (!me) throw new ApiError("Please sign in.", 401, "unauthorized");
        const [row] = await db
          .select()
          .from(bookings)
          .where(and(eq(bookings.id, toInt(body.bookingId, 0)), eq(bookings.organizationId, orgId), eq(bookings.shopCustomerId, me.id)))
          .limit(1);
        if (!row) throw new ApiError("Booking not found.", 404, "not_found");
        // Conditional update: a booking confirmed a moment ago can't be cancelled here.
        const done = await updateWhere(
          bookings,
          { status: "cancelled", notes: `${row.notes ? row.notes + "\n" : ""}Cancelled online by the customer.` },
          and(eq(bookings.id, row.id), eq(bookings.organizationId, orgId), eq(bookings.status, "request")),
        );
        if (!done) throw new ApiError("This booking is already confirmed — please call us to change it.", 409, "locked");
        await notifyStaff(orgId, "bookings", {
          kind: "booking_cancelled",
          title: `${me.name} cancelled ${row.reference}`,
          body: "The customer cancelled their booking request online. The vehicle is free again for those dates.",
          link: "/dashboard/bookings",
        });
        return NextResponse.json({ ok: true });
      }

      case "verify": {
        await rateLimit(`shop:verify:${ip}`, 20, WINDOW);
        const tokenHash = hashShopToken(String(body.token ?? ""));
        const [row] = await db
          .select({ token: shopTokens, customer: shopCustomers })
          .from(shopTokens)
          .innerJoin(shopCustomers, eq(shopCustomers.id, shopTokens.shopCustomerId))
          .where(
            and(
              eq(shopTokens.token, tokenHash),
              eq(shopTokens.purpose, "verify"),
              isNull(shopTokens.usedAt),
              gt(shopTokens.expiresAt, new Date()),
              eq(shopCustomers.organizationId, orgId),
            ),
          )
          .limit(1);
        if (!row) throw new ApiError("This confirmation link is invalid or has expired. Sign in to get a new one.", 400, "invalid_token");
        const used = await updateWhere(shopTokens, { usedAt: new Date() }, and(eq(shopTokens.token, tokenHash), isNull(shopTokens.usedAt)));
        if (!used) throw new ApiError("This confirmation link was already used.", 400, "invalid_token");
        const me = row.customer;
        await db.update(shopCustomers).set({ emailVerifiedAt: new Date() }).where(eq(shopCustomers.id, me.id));
        // Now that the address is proven, earlier guest bookings/orders with it become theirs.
        await db
          .update(bookings)
          .set({ shopCustomerId: me.id })
          .where(and(eq(bookings.organizationId, orgId), isNull(bookings.shopCustomerId), sql`lower(${bookings.customerEmail}) = ${me.email}`));
        const guestCustomers = await db
          .select({ id: customers.id })
          .from(customers)
          .where(and(eq(customers.organizationId, orgId), sql`lower(${customers.email}) = ${me.email}`));
        if (guestCustomers.length) {
          await db
            .update(sales)
            .set({ shopCustomerId: me.id })
            .where(and(eq(sales.organizationId, orgId), eq(sales.channel, "online"), isNull(sales.shopCustomerId), inArray(sales.customerId, guestCustomers.map((c) => c.id))));
        }
        return NextResponse.json({ ok: true, customer: publicProfile({ ...me, emailVerifiedAt: new Date() }) });
      }

      case "resend_verification": {
        const me = await getShopper(orgId);
        if (!me) throw new ApiError("Please sign in.", 401, "unauthorized");
        if (me.emailVerifiedAt) return NextResponse.json({ ok: true, alreadyVerified: true });
        await rateLimit(`shop:verify-send:${me.id}`, 3, 60 * 60_000);
        await sendVerification(shop, me);
        return NextResponse.json({ ok: true });
      }

      case "confirm": {
        // The customer's final confirmation that they received the service → invoice.
        const me = await getShopper(orgId);
        if (!me) throw new ApiError("Please sign in.", 401, "unauthorized");
        await rateLimit(`shop:confirm:${me.id}`, 30, WINDOW);
        const source = body.orderId !== undefined ? { type: "sale" as const, id: toInt(body.orderId, 0) } : { type: "booking" as const, id: toInt(body.bookingId, 0) };
        const { invoice, created } = await issueInvoice(orgId, source, { kind: "customer", shopCustomerId: me.id });
        return NextResponse.json({ invoice: publicInvoice(invoice) }, { status: created ? 201 : 200 });
      }

      case "request_refund": {
        const me = await getShopper(orgId);
        if (!me) throw new ApiError("Please sign in.", 401, "unauthorized");
        await rateLimit(`shop:refund:${me.id}`, 10, 60 * 60_000);
        const reason = requireString(body.reason, "Reason", 1000);
        const invoice = await requestRefund(orgId, toInt(body.invoiceId, 0), me.id, reason);
        return NextResponse.json({ invoice: publicInvoice(invoice) });
      }

      case "read_notifications": {
        const me = await getShopper(orgId);
        if (!me) throw new ApiError("Please sign in.", 401, "unauthorized");
        const ids = Array.isArray(body.ids) ? body.ids.map((v) => toInt(v, 0)).filter((v) => v > 0) : "all";
        await markRead({ shopCustomerId: me.id }, ids);
        return NextResponse.json({ ok: true });
      }

      default:
        throw new ApiError("Unknown action.", 400, "bad_request");
    }
  } catch (error) {
    return jsonError(error);
  }
}
