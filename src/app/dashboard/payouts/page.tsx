import Link from "next/link";
import { getPageSession } from "@/lib/page-session";
import { getOwnerPayoutData } from "@/lib/queries";
import { PayoutsClient } from "./payouts-client";

export const dynamic = "force-dynamic";

export default async function PayoutsPage() {
  const session = await getPageSession();
  if (session?.user.role !== "owner") {
    return (
      <div className="space-y-6">
        <header>
          <p className="text-xs font-bold tracking-widest text-indigo-600 uppercase">Billing</p>
          <h1 className="mt-1 text-2xl font-black tracking-tight text-slate-900 sm:text-3xl">Payouts</h1>
        </header>
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <div className="grid-bg mx-auto flex size-16 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 text-3xl">
            🔐
          </div>
          <h2 className="mt-5 text-xl font-bold tracking-tight text-slate-900">Owner access required</h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-500">
            Only the Itekadeck platform owner can see payout destinations, incoming transfers and the email outbox.
          </p>
          <Link
            href="/dashboard/subscription"
            className="mt-6 inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-indigo-600/20"
          >
            View your plan
          </Link>
        </div>
      </div>
    );
  }

  const data = await getOwnerPayoutData(session.user.id);

  return (
    <PayoutsClient
      initialPayouts={data.payouts}
      initialAccounts={data.accounts}
      initialOutbox={data.outbox}
      totals={data.totals}
      mailerMode={data.mailerMode}
      providers={data.providers}
    />
  );
}
