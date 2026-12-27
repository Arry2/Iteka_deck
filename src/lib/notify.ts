import "server-only";

import { and, eq, inArray, isNull } from "drizzle-orm";
import { db } from "@/db";
import { memberships, notifications, organizations, settings, shopCustomers, users } from "@/db/schema";
import { roleCan, type Permission } from "@/lib/access";
import { emailParts, sendStaffAlert } from "@/lib/notifications";
import { appBaseUrl, type EmailTemplate } from "@/lib/mailer";

/** Which staff get a notification, by what their role lets them do. */
export type StaffTopic = "bookings" | "orders" | "refunds" | "billing";
const TOPIC_PERMISSION: Record<StaffTopic, Permission | "manager"> = {
  bookings: "bookings.write",
  orders: "sales.write",
  refunds: "manager",
  billing: "manager",
};

export type NoticeInput = { kind: string; title: string; body?: string | null; link?: string | null };

const clip = (value: string | null | undefined, max: number) => (value ? value.slice(0, max) : null);

/** Staff members of a company who should hear about a topic. */
export async function staffFor(orgId: number, topic: StaffTopic) {
  const rows = await db
    .select({ id: users.id, name: users.name, email: users.email, role: memberships.role, blocked: users.isBlocked })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(eq(memberships.organizationId, orgId));
  const need = TOPIC_PERMISSION[topic];
  return rows.filter(
    (r) => !r.blocked && (r.role === "owner" || r.role === "admin" || (need !== "manager" && roleCan(r.role, need))),
  );
}

/** In-app notification for every staff member who handles `topic`. Never throws. */
export async function notifyStaff(orgId: number, topic: StaffTopic, notice: NoticeInput, options: { email?: { subject: string; lines: string[]; template: EmailTemplate } } = {}) {
  try {
    const people = await staffFor(orgId, topic);
    if (!people.length) return;
    await db.insert(notifications).values(
      people.map((p) => ({
        organizationId: orgId,
        userId: p.id,
        kind: notice.kind,
        title: notice.title.slice(0, 200),
        body: clip(notice.body, 2000),
        link: clip(notice.link, 300),
      })),
    );
    if (options.email) {
      const link = notice.link ? `${appBaseUrl()}${notice.link}` : `${appBaseUrl()}/dashboard`;
      for (const person of people) {
        await sendStaffAlert({
          organizationId: orgId,
          to: person.email,
          toName: person.name,
          subject: options.email.subject,
          heading: notice.title,
          bodyHtml: (notice.body ? emailParts.p(notice.body) : "") + emailParts.list(options.email.lines) + emailParts.button("Open in Itekadeck", link),
          text: `${notice.title}\n${notice.body ?? ""}\n${options.email.lines.join("\n")}\n${link}`,
          template: options.email.template,
        });
      }
    }
  } catch (error) {
    console.error("[notify] staff", error);
  }
}

/** In-app notification for one website customer. Never throws. */
export async function notifyCustomer(orgId: number, shopCustomerId: number | null | undefined, notice: NoticeInput) {
  if (!shopCustomerId) return;
  try {
    // The customer must belong to this company — a stray id never crosses over.
    const [owner] = await db
      .select({ id: shopCustomers.id })
      .from(shopCustomers)
      .where(and(eq(shopCustomers.id, shopCustomerId), eq(shopCustomers.organizationId, orgId)))
      .limit(1);
    if (!owner) return;
    await db.insert(notifications).values({
      organizationId: orgId,
      shopCustomerId,
      kind: notice.kind,
      title: notice.title.slice(0, 200),
      body: clip(notice.body, 2000),
      link: clip(notice.link, 300),
    });
  } catch (error) {
    console.error("[notify] customer", error);
  }
}

/** Company name, colour and site address — for emails sent on its behalf. */
export async function companyBrand(orgId: number) {
  const [row] = await db
    .select({ name: organizations.name, slug: organizations.slug, currency: organizations.currency, color: settings.brandColor })
    .from(organizations)
    .leftJoin(settings, eq(settings.organizationId, organizations.id))
    .where(eq(organizations.id, orgId))
    .limit(1);
  return row ? { ...row, siteUrl: `${appBaseUrl()}/shop/${row.slug}`, accountUrl: `${appBaseUrl()}/shop/${row.slug}/account` } : null;
}

/** Marks notifications read for exactly one recipient. */
export async function markRead(recipient: { userId: number } | { shopCustomerId: number }, ids: number[] | "all") {
  const who = "userId" in recipient ? eq(notifications.userId, recipient.userId) : eq(notifications.shopCustomerId, recipient.shopCustomerId);
  const where = ids === "all" ? and(who, isNull(notifications.readAt)) : and(who, inArray(notifications.id, ids.slice(0, 200)));
  await db.update(notifications).set({ readAt: new Date() }).where(where);
}

/** In-app notification for the platform owner. Never throws. */
export async function notifyOwner(notice: NoticeInput) {
  try {
    // The bell only shows the current company's rows, so use the owner's own companies.
    const rows = await db
      .select({ userId: users.id, orgId: memberships.organizationId })
      .from(users)
      .innerJoin(memberships, eq(memberships.userId, users.id))
      .where(eq(users.role, "owner"));
    if (!rows.length) return;
    await db.insert(notifications).values(
      rows.map((r) => ({
        organizationId: r.orgId,
        userId: r.userId,
        kind: notice.kind,
        title: notice.title.slice(0, 200),
        body: clip(notice.body, 2000),
        link: clip(notice.link, 300),
      })),
    );
  } catch (error) {
    console.error("[notify] owner", error);
  }
}
