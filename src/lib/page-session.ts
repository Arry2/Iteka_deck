import "server-only";

import { redirect } from "next/navigation";
import { getSession, type SessionContext } from "@/lib/auth";
import { twoFactorSetupRequired } from "@/lib/security-policy";
import { roleCan, type Permission, type ProductKey } from "@/lib/access";

/**
 * Session for a server-rendered page that shows business data.
 *
 * Every such page must call this itself — a redirect in the layout is NOT
 * enough, because Next.js renders the page in parallel and would still send
 * its data. Signed-out or suspended users go to /login; users who still have
 * to turn on two-factor (REQUIRE_2FA) go to the setup page.
 */
export async function getPageSession(): Promise<SessionContext> {
  const session = await getSession();
  if (!session || session.user.isBlocked) redirect("/login");
  if (twoFactorSetupRequired(session)) redirect("/dashboard/security-setup");
  return session;
}

/**
 * Pages that belong to a product or a job: without it, go back to the
 * dashboard instead of showing a page the company or role doesn't use.
 */
export async function getPageSessionFor(options: { products?: ProductKey[]; permissions?: Permission[] }) {
  const session = await getPageSession();
  const platformOwner = session.user.role === "owner";
  if (options.products && !options.products.some((p) => session.org.products.includes(p))) redirect("/dashboard");
  if (
    options.permissions &&
    !platformOwner &&
    !["owner", "admin"].includes(session.org.role) &&
    !options.permissions.some((perm) => roleCan(session.org.role, perm))
  ) {
    redirect("/dashboard");
  }
  return session;
}
