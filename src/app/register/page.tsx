import { redirect } from "next/navigation";
import { AuthForm } from "@/components/auth-form";
import { LanguageSwitch } from "@/components/language-switch";
import { getSession } from "@/lib/auth";
import { ensureSeeded } from "@/lib/seed";

export const dynamic = "force-dynamic";

export default async function RegisterPage() {
  try {
    await ensureSeeded();
  } catch (error) {
    console.error("[seed]", error);
  }
  const session = await getSession().catch(() => null);
  if (session) redirect("/dashboard");
  return (
    <>
      <div className="fixed top-3 right-3 z-50 w-48">
        <LanguageSwitch compact />
      </div>
      <AuthForm mode="register" />
    </>
  );
}
