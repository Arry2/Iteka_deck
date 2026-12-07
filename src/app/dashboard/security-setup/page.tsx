import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { twoFactorPolicy, twoFactorSetupRequired } from "@/lib/security-policy";
import { SecurityPanel } from "../settings/security-panel";

export const dynamic = "force-dynamic";

/** The only page a user sees until REQUIRE_2FA is satisfied. Renders no business data. */
export default async function SecuritySetupPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!twoFactorSetupRequired(session)) redirect("/dashboard");

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-indigo-200 bg-indigo-50 px-5 py-4 text-sm text-indigo-900">
        <p className="text-base font-semibold">Two-factor authentication is required</p>
        <p className="mt-1">
          {twoFactorPolicy() === "all" ? "Every account" : "Every owner and admin account"} on this Itekadeck server
          must use an authenticator app (Google Authenticator, Microsoft Authenticator, Authy, 1Password…). Turn it on
          below — it takes about a minute — then save your recovery codes and your dashboard unlocks.
        </p>
      </div>
      <SecurityPanel />
    </div>
  );
}
