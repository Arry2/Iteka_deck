import Link from "next/link";
import { UiIcon } from "@/components/icons";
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
          <h1 className="text-2xl font-semibold tracking-[-0.02em] text-slate-900 sm:text-[1.75rem]">Payouts</h1>
        </header>
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-slate-100 text-slate-500">
<UiIcon name="shield" className="size-6" />
</div>
          <h2 className="mt-5 text-xl font-semibold tracking-tight text-slate-900">Owner access required</h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-500">
            Only the Itekadeck platform owner can see payout destinations, incoming transfers and the email outbox.
          </p>
          <Link
            href="/dashboard/subscription"
            className="mt-6 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-indigo-600/20"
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
