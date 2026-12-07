import Link from "next/link";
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
          <p className="text-xs font-bold tracking-widest text-indigo-600 uppercase">Organisation</p>
          <h1 className="mt-1 text-2xl font-black tracking-tight text-slate-900 sm:text-3xl">Team</h1>
        </header>
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <div className="grid-bg mx-auto flex size-16 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 text-3xl">
            🔐
          </div>
          <h2 className="mt-5 text-xl font-bold tracking-tight text-slate-900">Admins only</h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-500">
            Ask an owner or admin of {session.org.name} to change who has access.
          </p>
          <Link href="/dashboard" className="mt-6 inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-2.5 text-sm font-semibold text-white">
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
