import Link from "next/link";
import { VerifyEmailClient } from "./verify-email-client";
import { LogoMark } from "@/components/logo";

export const dynamic = "force-dynamic";

export default async function VerifyEmailPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-5 py-12">
      <Link href="/" className="mb-8 flex items-center gap-2.5">
        <LogoMark
          size={36}
          framed
          className="shrink-0 rounded-xl shadow-md shadow-indigo-900/20"
        />
        <span className="text-[17px] font-bold tracking-tight">Itekadeck</span>
      </Link>
      <VerifyEmailClient />
    </div>
  );
}
