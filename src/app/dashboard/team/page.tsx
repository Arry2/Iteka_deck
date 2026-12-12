import Link from "next/link";
import { UiIcon } from "@/components/icons";
import { getPageSession } from "@/lib/page-session";
import { getTeamMembers } from "@/lib/queries";
import { TeamClient } from "./team-client";

export const dynamic = "force-dynamic";

export default async function TeamPage() {
  const session = await getPageSession();
  if (!session) return null;
  const isPlatformOwner = session.user.role === "owner";
  const canManage = session.org.id > 0 && (["owner", "admin"].includes(session.org.role) || isPlatformOwner);

  if (!canManage) {
    return (
      <div className="space-y-6">
        <header>
          <h1 className="text-2xl font-semibold tracking-[-0.02em] text-slate-900 sm:text-[1.75rem]">Team</h1>
        </header>
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-slate-100 text-slate-500">
<UiIcon name="shield" className="size-6" />
</div>
          <h2 className="mt-5 text-xl font-semibold tracking-tight text-slate-900">Admins only</h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-500">
            Ask an owner or admin of {session.org.name} to change who has access.
          </p>
          <Link href="/dashboard" className="mt-6 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white">
            Back to overview
          </Link>
        </div>
      </div>
    );
  }

  const members = await getTeamMembers(session.org.id);
  return (
    <TeamClient
      initialMembers={members}
      currentUserId={session.user.id}
      orgName={session.org.name}
      isOwner={session.org.role === "owner" || isPlatformOwner}
      canInvite={session.entitlements.modules.teamManagement || session.entitlements.isOwner}
      seatLimit={session.entitlements.isOwner ? null : session.entitlements.limits.users}
      planName={session.entitlements.planName}
    />
  );
}
