import { redirect } from "next/navigation";
import { AuthForm } from "@/components/auth-form";
import { LanguageSwitch } from "@/components/language-switch";
import { ClearOfflineCopies } from "@/components/pwa";
import { getSession } from "@/lib/auth";
import { availableDemoAccounts, DEMO_PASSWORD, demoDataEnabled, ensureSeeded } from "@/lib/seed";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  // Bring the database up first so a brand-new install can render this page.
  try {
    await ensureSeeded();
  } catch (error) {
    console.error("[seed]", error);
  }
  const session = await getSession().catch(() => null);
  if (session) redirect("/dashboard");
  const demo = demoDataEnabled();
  // Only offer demo logins that exist here, so a one-click sign-in never fails.
  const accounts = demo ? await availableDemoAccounts().catch(() => []) : [];
  return (
    <>
      <ClearOfflineCopies />
      <div className="fixed top-3 right-3 z-50 w-48">
        <LanguageSwitch compact />
      </div>
      <AuthForm mode="login" demoAccounts={accounts} demoPassword={demo && accounts.length ? DEMO_PASSWORD : undefined} />
    </>
  );
}
