import Link from "next/link";
import { twoFactorPolicy } from "@/lib/security-policy";
import { databaseHost, dbTlsMode } from "@/db/tls";
import { getPageSession } from "@/lib/page-session";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { verifyPassword } from "@/lib/auth";
import { mailerMode } from "@/lib/mailer";
import { providerStatuses, sandboxPaymentsAllowed } from "@/lib/payments";
import { getPlatformData, getPlatformUsers } from "@/lib/queries";
import { DEMO_PASSWORD, demoDataEnabled } from "@/lib/seed";
import { authSecretConfigured } from "@/lib/secret-box";
import { AdminClient } from "./admin-client";
import { getPlatform } from "@/lib/platform";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const session = await getPageSession();
  if (session?.user.role !== "owner") {
    return (
      <div className="space-y-6">
        <header>
          <p className="text-xs font-bold tracking-widest text-indigo-600 uppercase">Platform</p>
          <h1 className="mt-1 text-2xl font-black tracking-tight text-slate-900 sm:text-3xl">Admin console</h1>
        </header>
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <div className="grid-bg mx-auto flex size-16 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 text-3xl">
            🔐
          </div>
          <h2 className="mt-5 text-xl font-bold tracking-tight text-slate-900">Platform owner only</h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-500">
            This console manages every organisation on the platform — plans, suspension and data backups.
          </p>
          <Link
            href="/dashboard"
            className="mt-6 inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-indigo-600/20"
          >
            Back to dashboard
          </Link>
        </div>
      </div>
    );
  }

  const [data, people, [me], platform] = await Promise.all([
    getPlatformData(),
    getPlatformUsers(),
    db.select({ passwordHash: users.passwordHash }).from(users).where(eq(users.id, session.user.id)).limit(1),
    getPlatform(),
  ]);

  const production = process.env.NODE_ENV === "production";
  const warnings: string[] = [];
  if (me && verifyPassword(DEMO_PASSWORD, me.passwordHash)) {
    warnings.push(`Your account still uses the demo password "${DEMO_PASSWORD}". Change it in Settings now.`);
  }
  if (!session.user.twoFactorEnabled) {
    warnings.push("Two-factor authentication is off for your platform-owner account. Turn it on in Settings.");
  }
  if (production && !authSecretConfigured()) {
    warnings.push("AUTH_SECRET is not set (32+ characters), so two-factor secrets are stored unencrypted.");
  }
  if (production && demoDataEnabled()) warnings.push("SEED_DEMO_DATA is enabled in production. Set it to false.");
  if (production && sandboxPaymentsAllowed()) {
    warnings.push("ALLOW_SANDBOX_PAYMENTS is on in production — anyone can upgrade with a fake card.");
  }
  if (production && mailerMode() === "capture") {
    warnings.push("SMTP is not configured, so verification and invite emails are not being delivered.");
  }
  if (production && process.env.APP_BASE_URL && !process.env.APP_BASE_URL.startsWith("https://")) {
    warnings.push("APP_BASE_URL is not https://. Serve Itekadeck over HTTPS only (see DEPLOY-FREE.md).");
  }
  if (production && twoFactorPolicy() === "off") {
    warnings.push("REQUIRE_2FA=off — owners and admins can sign in with a password alone. Use admins or all.");
  }
  if (dbTlsMode() === "off" && !["localhost", "127.0.0.1", "::1", ""].includes(databaseHost())) {
    warnings.push("The database is on another machine but DATABASE_SSL=off, so data travels unencrypted. Set DATABASE_SSL=verify.");
  } else if (dbTlsMode() === "require") {
    warnings.push("DATABASE_SSL=require encrypts database traffic but doesn't check the certificate. Prefer verify (add DATABASE_SSL_CA if needed).");
  }
  if (production && !process.env.APP_BASE_URL) {
    warnings.push("APP_BASE_URL is not set, so links in emails point at localhost.");
  }
  if (production && providerStatuses().every((p) => !p.live) && !sandboxPaymentsAllowed()) {
    warnings.push("No payment provider is configured, so customers cannot upgrade by themselves yet.");
  }

  return (
    <AdminClient
      initialOrgs={data.orgs}
      initialUsers={people}
      currentUserId={session.user.id}
      totals={data.totals}
      mailerMode={data.mailerMode}
      warnings={warnings}
      platform={platform}
    />
  );
}
