import Link from "next/link";
import { VerifyEmailClient } from "./verify-email-client";

export const dynamic = "force-dynamic";

export default async function VerifyEmailPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-5 py-12">
      <Link href="/" className="mb-8 flex items-center gap-2.5">
        <span className="flex size-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-violet-600 text-sm font-black text-white">
          ID
        </span>
        <span className="text-[17px] font-bold tracking-tight">Itekadeck</span>
      </Link>
      <VerifyEmailClient />
    </div>
  );
}
