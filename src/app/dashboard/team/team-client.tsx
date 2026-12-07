"use client";

import { useMemo, useState } from "react";
import { useWorkspace } from "@/components/currency";
import { ASSIGNABLE_ROLES, ROLES, roleFitsProducts, roleLabel, type RoleKey } from "@/lib/access";
import Link from "next/link";
import { formatDate, initials, titleize } from "@/lib/format";
import { api, ApiClientError } from "@/lib/client";
import type { TeamMember } from "@/lib/queries";
import {
  Badge,
  btn,
  Card,
  ConfirmDialog,
  EmptyState,
  Field,
  inputClass,
  Modal,
  SearchInput,
  Spinner,
  useToast,
} from "@/components/ui";

const ROLE_TONE: Record<string, "violet" | "indigo" | "slate" | "amber" | "sky"> = { owner: "violet", admin: "indigo", staff: "slate", dispatcher: "amber", shop_manager: "sky" };

export function TeamClient({
  initialMembers,
  currentUserId,
  orgName,
  isOwner,
  canInvite,
  seatLimit,
  planName,
}: {
  initialMembers: TeamMember[];
  currentUserId: number;
  orgName: string;
  isOwner: boolean;
  canInvite: boolean;
  seatLimit: number | null;
  planName: string;
}) {
  const toast = useToast();
  const [members, setMembers] = useState(initialMembers);
  const [query, setQuery] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [invite, setInvite] = useState({ name: "", email: "", role: "staff" });
  const [inviting, setInviting] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<TeamMember | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return members;
    return members.filter((m) => [m.name, m.email, m.role].some((f) => f.toLowerCase().includes(q)));
  }, [members, query]);

  const seatsFull = seatLimit !== null && members.length >= seatLimit;
  const { products = [] } = useWorkspace();
  const roleOptions = ASSIGNABLE_ROLES.filter(
    (r) => (r !== "admin" || isOwner) && roleFitsProducts(r, products),
  );
  const canManageRole = (role: string) => role !== "owner" && (isOwner || role !== "admin");

  async function sendInvite() {
    setInviting(true);
    setInviteError(null);
    try {
      const result = await api<{ member: TeamMember; mailStatus: string }>("/api/team", {
        method: "POST",
        body: { ...invite, role: (roleOptions as readonly string[]).includes(invite.role) ? invite.role : roleOptions[0] },
      });
      setMembers((prev) => [...prev, { ...result.member, joinedAt: new Date(result.member.joinedAt) }]);
      setInviteOpen(false);
      setInvite({ name: "", email: "", role: "staff" });
      toast.push({
        title: `${result.member.email} added`,
        description:
          result.mailStatus === "sent"
            ? "We emailed them a link to join."
            : result.mailStatus === "captured"
              ? "Email isn't configured, so the invite was saved to the platform outbox."
              : "The invite email could not be sent — use Resend later.",
        tone: result.mailStatus === "failed" ? "error" : "success",
      });
    } catch (error) {
      setInviteError(error instanceof ApiClientError ? error.message : "Could not add this person.");
    } finally {
      setInviting(false);
    }
  }

  async function changeRole(member: TeamMember, role: string) {
    setBusyId(member.id);
    const snapshot = members;
    setMembers((prev) => prev.map((m) => (m.id === member.id ? { ...m, role } : m)));
    try {
      await api("/api/team", { method: "PATCH", body: { userId: member.id, role } });
      toast.push({ title: `${member.name} is now ${titleize(role)}`, tone: "success" });
    } catch (error) {
      setMembers(snapshot);
      toast.push({ title: "Could not change role", description: error instanceof Error ? error.message : undefined, tone: "error" });
    } finally {
      setBusyId(null);
    }
  }

  async function resend(member: TeamMember) {
    setBusyId(member.id);
    try {
      await api("/api/team", { method: "PATCH", body: { userId: member.id, action: "resend" } });
      toast.push({ title: `Invitation re-sent to ${member.email}`, tone: "success" });
    } catch (error) {
      toast.push({ title: "Could not resend", description: error instanceof Error ? error.message : undefined, tone: "error" });
    } finally {
      setBusyId(null);
    }
  }

  async function remove() {
    if (!removing) return;
    setBusyId(removing.id);
    try {
      await api(`/api/team?userId=${removing.id}`, { method: "DELETE" });
      setMembers((prev) => prev.filter((m) => m.id !== removing.id));
      toast.push({ title: `${removing.name} removed from ${orgName}`, tone: "success" });
      setRemoving(null);
    } catch (error) {
      toast.push({ title: "Could not remove", description: error instanceof Error ? error.message : undefined, tone: "error" });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold tracking-widest text-indigo-600 uppercase">Organisation</p>
          <h1 className="mt-1 text-2xl font-black tracking-tight text-slate-900 sm:text-3xl">Team</h1>
          <p className="mt-1.5 text-sm text-slate-500">
            Who can work in {orgName}
            {seatLimit !== null ? ` · ${members.length} of ${seatLimit} seats used` : ""}.
          </p>
        </div>
        {canInvite ? (
          <button
            type="button"
            className={btn.accent}
            onClick={() => setInviteOpen(true)}
            disabled={seatsFull}
            title={seatsFull ? "All seats on your plan are in use" : undefined}
          >
            Add team member
          </button>
        ) : null}
      </header>

      {!canInvite ? (
        <Card className="border-indigo-200 bg-indigo-50/50">
          <p className="text-sm text-slate-700">
            The {planName} plan is for one person. Upgrade to Pro to add teammates with their own logins.
          </p>
          <Link href="/dashboard/subscription" className={`${btn.accent} mt-3`}>
            See plans
          </Link>
        </Card>
      ) : seatsFull ? (
        <Card className="border-amber-200 bg-amber-50/60">
          <p className="text-sm text-amber-800">
            All {seatLimit} seats on the {planName} plan are in use. Remove someone or{" "}
            <Link href="/dashboard/subscription" className="font-semibold underline">
              upgrade
            </Link>{" "}
            to add more.
          </p>
        </Card>
      ) : null}

      <Card padded={false}>
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-5 py-4">
          <SearchInput value={query} onChange={setQuery} placeholder="Search name, email or role…" className="min-w-[240px] flex-1" />
        </div>

        {filtered.length === 0 ? (
          <EmptyState icon="👥" title="No team members match" description="Try another search term." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead>
                <tr className="bg-slate-50/60 text-[11px] font-bold tracking-wider text-slate-500 uppercase">
                  <th className="px-5 py-3">Member</th>
                  <th className="px-3 py-3">Role</th>
                  <th className="px-3 py-3">Status</th>
                  <th className="px-3 py-3 text-right">Sales</th>
                  <th className="px-3 py-3">Joined</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((member) => {
                  const busy = busyId === member.id;
                  const self = member.id === currentUserId;
                  const editable = !self && canManageRole(member.role);
                  return (
                    <tr key={member.id} className={`transition hover:bg-slate-50/80 ${busy ? "opacity-60" : ""}`}>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 to-violet-500 text-xs font-bold text-white">
                            {busy ? <Spinner className="size-3.5" /> : initials(member.name)}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-slate-900">
                              {member.name}
                              {self ? <span className="ml-1.5 text-[11px] font-medium text-slate-400">(you)</span> : null}
                            </p>
                            <p className="truncate text-xs text-slate-400">{member.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3.5">
                        {editable ? (
                          <select
                            aria-label={`Role for ${member.name}`}
                            className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-700"
                            value={member.role}
                            disabled={busy}
                            onChange={(e) => void changeRole(member, e.target.value)}
                          >
                            {roleOptions.map((r) => (
                              <option key={r} value={r}>
                                {roleLabel(r)}
                              </option>
                            ))}
                            {!roleOptions.includes(member.role as never) ? <option value={member.role}>{roleLabel(member.role)}</option> : null}
                          </select>
                        ) : (
                          <Badge tone={ROLE_TONE[member.role] ?? "slate"}>{roleLabel(member.role)}</Badge>
                        )}
                      </td>
                      <td className="px-3 py-3.5">
                        {member.isBlocked ? (
                          <Badge tone="rose">Suspended</Badge>
                        ) : member.pending ? (
                          <Badge tone="amber">Invited</Badge>
                        ) : (
                          <Badge tone="emerald">Active</Badge>
                        )}
                      </td>
                      <td className="px-3 py-3.5 text-right font-semibold text-slate-700">{member.salesCount}</td>
                      <td className="px-3 py-3.5 text-slate-500">{formatDate(member.joinedAt)}</td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="flex justify-end gap-1">
                          {member.pending && editable ? (
                            <button type="button" className={btn.tiny} disabled={busy} onClick={() => void resend(member)}>
                              Resend invite
                            </button>
                          ) : null}
                          {editable ? (
                            <button type="button" className={btn.tinyDanger} disabled={busy} onClick={() => setRemoving(member)}>
                              Remove
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card>
        <h2 className="text-sm font-semibold text-slate-900">What each role can do</h2>
        <ul className="mt-3 grid gap-3 text-sm text-slate-600 sm:grid-cols-2 lg:grid-cols-3">
          {(["owner", ...roleOptions.filter((r) => r !== "admin" || true)] as RoleKey[]).filter((r, i, a) => a.indexOf(r) === i).map((r) => (
            <li key={r} className="rounded-xl bg-white/60 p-3 ring-1 ring-slate-200/70">
              <Badge tone={ROLE_TONE[r] ?? "slate"}>{ROLES[r].label}</Badge>
              <p className="mt-1.5 text-xs leading-relaxed">{ROLES[r].description}</p>
            </li>
          ))}
        </ul>
      </Card>

      <Modal
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        title="Add a team member"
        description={`They'll get an email to join ${orgName}. People new to Itekadeck choose their own password.`}
        footer={
          <>
            <button type="button" className={btn.ghost} onClick={() => setInviteOpen(false)}>
              Cancel
            </button>
            <button
              type="button"
              className={btn.accent}
              disabled={inviting || !invite.email.trim()}
              onClick={() => void sendInvite()}
            >
              {inviting ? <Spinner /> : null}
              Send invitation
            </button>
          </>
        }
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void sendInvite();
          }}
        >
          <Field label="Email">
            <input
              className={inputClass}
              type="email"
              value={invite.email}
              onChange={(e) => setInvite({ ...invite, email: e.target.value })}
              placeholder="teammate@company.com"
              required
            />
          </Field>
          <Field label="Name" hint="Optional — they can change it when they join.">
            <input className={inputClass} value={invite.name} onChange={(e) => setInvite({ ...invite, name: e.target.value })} />
          </Field>
          <Field label="Role">
            <select className={inputClass} value={(roleOptions as readonly string[]).includes(invite.role) ? invite.role : roleOptions[0]} onChange={(e) => setInvite({ ...invite, role: e.target.value })}>
              {roleOptions.map((r) => (
                <option key={r} value={r}>
                  {roleLabel(r)} — {ROLES[r].description}
                </option>
              ))}
            </select>
          </Field>
          {inviteError ? (
            <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">{inviteError}</p>
          ) : null}
        </form>
      </Modal>

      <ConfirmDialog
        open={removing !== null}
        title="Remove team member?"
        message={removing ? `${removing.name} will lose access to ${orgName}. Their past sales stay on record.` : ""}
        confirmLabel="Remove"
        busy={busyId === removing?.id}
        onCancel={() => setRemoving(null)}
        onConfirm={() => void remove()}
      />
    </div>
  );
}
