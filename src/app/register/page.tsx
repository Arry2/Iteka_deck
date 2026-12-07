import { redirect } from "next/navigation";
import { AuthForm } from "@/components/auth-form";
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
  return <AuthForm mode="register" />;
}
