"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api, ApiClientError } from "@/lib/client";
import { formatDate, formatZoned } from "@/lib/format";
import {
  Badge,
  btn,
  Card,
  Field,
  inputClass,
  Modal,
  SectionHeader,
  Spinner,
  useToast,
} from "@/components/ui";

type Status = {
  enabled: boolean;
  enabledAt: string | null;
  recoveryCodesLeft: number;
};
type Setup = { secret: string; qr: string };
type SessionRow = {
  current: boolean;
  device: string;
  ip: string | null;
  createdAt: string;
};
type EventRow = {
  id: number;
  outcome: string;
  method: string;
  ip: string | null;
  device: string;
  createdAt: string;
};

const OUTCOME: Record<
  string,
  { label: string; tone: "emerald" | "rose" | "amber" | "slate" }
> = {
  success: { label: "Signed in", tone: "emerald" },
  bad_password: { label: "Wrong password", tone: "rose" },
  mfa_failed: { label: "Wrong 2FA code", tone: "rose" },
  blocked: { label: "Blocked", tone: "rose" },
  rate_limited: { label: "Too many attempts", tone: "amber" },
  unverified: { label: "Email not verified", tone: "amber" },
  password_reset: { label: "Password reset", tone: "slate" },
};

const METHOD: Record<string, string> = {
  password: "password",
  totp: "password + authenticator",
  recovery_code: "password + recovery code",
  reset_link: "reset link",
  invite_link: "invite link",
};

function errorText(error: unknown, fallback: string) {
  return error instanceof ApiClientError ? error.message : fallback;
}

function when(value: string) {
  const date = new Date(value);
  return `${formatDate(date)} ${formatZoned(date, { hour: "2-digit", minute: "2-digit" })}`;
}

/** Two-factor authentication, active sessions and sign-in history. */
export function SecurityPanel() {
  const toast = useToast();
  const [status, setStatus] = useState<Status | null>(null);
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [events, setEvents] = useState<EventRow[]>([]);

  // Setup / disable / regenerate dialogs
  const [mode, setMode] = useState<
    "start" | "scan" | "codes" | "disable" | "regenerate" | null
  >(null);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [setup, setSetup] = useState<Setup | null>(null);
  const [codes, setCodes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const router = useRouter();
  /** Closing the recovery codes re-renders the app, lifting any "2FA required" gate. */
  function closeCodes() {
    setMode(null);
    router.refresh();
  }

  async function refresh() {
    const [s, activity] = await Promise.all([
      api<Status>("/api/account/two-factor"),
      api<{ sessions: SessionRow[]; events: EventRow[] }>(
        "/api/account/sessions",
      ),
    ]);
    setStatus(s);
    setSessions(activity.sessions);
    setEvents(activity.events);
  }

  useEffect(() => {
    Promise.all([
      api<Status>("/api/account/two-factor"),
      api<{ sessions: SessionRow[]; events: EventRow[] }>(
        "/api/account/sessions",
      ),
    ])
      .then(([s, activity]) => {
        setStatus(s);
        setSessions(activity.sessions);
        setEvents(activity.events);
      })
      .catch(() =>
        setStatus({ enabled: false, enabledAt: null, recoveryCodesLeft: 0 }),
      );
  }, []);

  function open(next: typeof mode) {
    setMode(next);
    setPassword("");
    setCode("");
    setError(null);
  }

  async function run(action: () => Promise<void>, fallback: string) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(errorText(err, fallback));
    } finally {
      setBusy(false);
    }
  }

  const start = () =>
    run(async () => {
      const result = await api<Setup>("/api/account/two-factor", {
        method: "POST",
        body: { action: "start", password },
      });
      setSetup(result);
      setCode("");
      setMode("scan");
    }, "Could not start setup.");

  const confirm = () =>
    run(async () => {
      const result = await api<{ recoveryCodes: string[] }>(
        "/api/account/two-factor",
        {
          method: "POST",
          body: { action: "confirm", code },
        },
      );
      setCodes(result.recoveryCodes);
      setSetup(null);
      setMode("codes");
      await refresh();
    }, "Could not verify the code.");

  const disable = () =>
    run(async () => {
      await api("/api/account/two-factor", {
        method: "DELETE",
        body: { password, code },
      });
      setMode(null);
      toast.push({
        title: "Two-factor authentication turned off",
        tone: "success",
      });
      await refresh();
    }, "Could not turn it off.");

  const regenerate = () =>
    run(async () => {
      const result = await api<{ recoveryCodes: string[] }>(
        "/api/account/two-factor",
        {
          method: "POST",
          body: { action: "regenerate", password, code },
        },
      );
      setCodes(result.recoveryCodes);
      setMode("codes");
      await refresh();
    }, "Could not create new codes.");

  async function signOutOthers() {
    try {
      await api("/api/account/sessions", { method: "DELETE" });
      toast.push({ title: "Signed out of all other devices", tone: "success" });
      await refresh();
    } catch (err) {
      toast.push({
        title: "Could not sign out other devices",
        description: errorText(err, ""),
        tone: "error",
      });
    }
  }

  function downloadCodes() {
    const blob = new Blob(
      [
        `Itekadeck recovery codes\nEach code can be used once.\n\n${codes.join("\n")}\n`,
      ],
      { type: "text/plain" },
    );
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "itekadeck-recovery-codes.txt";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const others = sessions.filter((s) => !s.current).length;

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <SectionHeader
            title="Two-factor authentication"
            description="Ask for a code from your phone, in addition to your password, every time you sign in."
          />
          {status ? (
            <Badge tone={status.enabled ? "emerald" : "amber"}>
              {status.enabled ? "On" : "Off"}
            </Badge>
          ) : (
            <Spinner className="size-4 text-slate-400" />
          )}
        </div>
        {status?.enabled ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-slate-600">
              On since{" "}
              {status.enabledAt ? formatDate(new Date(status.enabledAt)) : "—"}{" "}
              ·{" "}
              <span
                className={
                  status.recoveryCodesLeft <= 3
                    ? "font-semibold text-amber-700"
                    : ""
                }
              >
                {status.recoveryCodesLeft} recovery code
                {status.recoveryCodesLeft === 1 ? "" : "s"} left
              </span>
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                className={btn.outline}
                onClick={() => open("regenerate")}
              >
                New recovery codes
              </button>
              <button
                type="button"
                className={btn.outline}
                onClick={() => open("disable")}
              >
                Turn off
              </button>
            </div>
          </div>
        ) : status ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <p className="max-w-xl text-sm text-slate-600">
              Works with Google Authenticator, Microsoft Authenticator,
              1Password, Authy and similar apps.
            </p>
            <button
              type="button"
              className={btn.accent}
              onClick={() => open("start")}
            >
              Turn on
            </button>
          </div>
        ) : null}
      </Card>

      <Card>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <SectionHeader
            title="Where you're signed in"
            description="Sessions last 30 days unless you sign out."
          />
          {others > 0 ? (
            <button
              type="button"
              className={btn.outline}
              onClick={() => void signOutOthers()}
            >
              Sign out {others} other device{others === 1 ? "" : "s"}
            </button>
          ) : null}
        </div>
        <ul className="mt-4 divide-y divide-slate-100 text-sm">
          {sessions.map((s, i) => (
            <li
              key={i}
              className="flex items-center justify-between gap-3 py-2.5"
            >
              <div>
                <p className="font-semibold text-slate-900">
                  {s.device}
                  {s.current ? (
                    <Badge tone="emerald" className="ml-2">
                      This device
                    </Badge>
                  ) : null}
                </p>
                <p className="text-xs text-slate-400">{s.ip ?? "unknown IP"}</p>
              </div>
              <p className="text-xs text-slate-500">
                Since {when(s.createdAt)}
              </p>
            </li>
          ))}
          {sessions.length === 0 ? (
            <li className="py-2.5 text-slate-400">Loading…</li>
          ) : null}
        </ul>
      </Card>

      <Card>
        <SectionHeader
          title="Recent sign-in activity"
          description="If you see something you don't recognise, change your password and turn on two-factor authentication."
        />
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead>
              <tr className="text-[11px] font-bold tracking-wider text-slate-500 uppercase">
                <th className="py-2 pr-3">When</th>
                <th className="py-2 pr-3">Result</th>
                <th className="py-2 pr-3">Device</th>
                <th className="py-2">IP address</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {events.map((e) => {
                const outcome = OUTCOME[e.outcome] ?? {
                  label: e.outcome,
                  tone: "slate" as const,
                };
                return (
                  <tr key={e.id}>
                    <td className="py-2 pr-3 text-slate-600">
                      {when(e.createdAt)}
                    </td>
                    <td className="py-2 pr-3">
                      <Badge tone={outcome.tone}>{outcome.label}</Badge>
                      {e.outcome === "success" ? (
                        <span className="ml-2 text-xs text-slate-400">
                          via {METHOD[e.method] ?? e.method}
                        </span>
                      ) : null}
                    </td>
                    <td className="py-2 pr-3 text-slate-600">{e.device}</td>
                    <td className="py-2 font-mono text-xs text-slate-500">
                      {e.ip}
                    </td>
                  </tr>
                );
              })}
              {events.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-3 text-slate-400">
                    No sign-ins recorded yet.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </Card>

      {/* ---------- Dialogs ---------- */}
      <Modal
        open={mode === "start"}
        onClose={() => setMode(null)}
        title="Turn on two-factor authentication"
        description="Confirm your password to continue."
        footer={
          <>
            <button
              type="button"
              className={btn.ghost}
              onClick={() => setMode(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className={btn.accent}
              disabled={busy || !password}
              onClick={() => void start()}
            >
              {busy ? <Spinner /> : null}
              Continue
            </button>
          </>
        }
      >
        <Field label="Password">
          <input
            className={inputClass}
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            autoFocus
          />
        </Field>
        {error ? (
          <p className="mt-3 text-sm font-medium text-rose-700">{error}</p>
        ) : null}
      </Modal>

      <Modal
        open={mode === "scan"}
        onClose={() => setMode(null)}
        title="Scan with your authenticator app"
        description="Then enter the 6-digit code it shows to finish."
        footer={
          <>
            <button
              type="button"
              className={btn.ghost}
              onClick={() => setMode(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className={btn.accent}
              disabled={busy || code.length !== 6}
              onClick={() => void confirm()}
            >
              {busy ? <Spinner /> : null}
              Turn on
            </button>
          </>
        }
      >
        {setup ? (
          <div className="flex flex-col items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element -- data: URL QR code */}
            <img
              src={setup.qr}
              alt="QR code for your authenticator app"
              width={200}
              height={200}
              className="rounded-lg border border-slate-200"
            />
            <p className="text-center text-xs text-slate-500">
              Can&apos;t scan? Enter this key manually:
              <br />
              <span className="font-mono text-sm font-semibold tracking-wider text-slate-800 select-all">
                {setup.secret}
              </span>
            </p>
          </div>
        ) : null}
        <div className="mt-5">
          <Field label="6-digit code">
            <input
              className={`${inputClass} text-center font-mono text-lg tracking-[0.3em]`}
              value={code}
              onChange={(e) =>
                setCode(e.target.value.replace(/\D/g, "").slice(0, 6))
              }
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="123456"
            />
          </Field>
        </div>
        {error ? (
          <p className="mt-3 text-sm font-medium text-rose-700">{error}</p>
        ) : null}
      </Modal>

      <Modal
        open={mode === "codes"}
        onClose={closeCodes}
        title="Save your recovery codes"
        description="If you lose your phone, each of these codes lets you sign in once. They won't be shown again."
        footer={
          <>
            <button
              type="button"
              className={btn.outline}
              onClick={downloadCodes}
            >
              Download
            </button>
            <button
              type="button"
              className={btn.accent}
              onClick={closeCodes}
            >
              I&apos;ve saved them
            </button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-4 font-mono text-sm font-semibold text-slate-800">
          {codes.map((c) => (
            <span key={c} className="select-all">
              {c}
            </span>
          ))}
        </div>
      </Modal>

      <Modal
        open={mode === "disable" || mode === "regenerate"}
        onClose={() => setMode(null)}
        title={
          mode === "disable"
            ? "Turn off two-factor authentication?"
            : "Create new recovery codes"
        }
        description={
          mode === "disable"
            ? "Your account will be protected by your password only."
            : "Your old recovery codes will stop working."
        }
        footer={
          <>
            <button
              type="button"
              className={btn.ghost}
              onClick={() => setMode(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className={mode === "disable" ? btn.danger : btn.accent}
              disabled={busy || !password || !code}
              onClick={() =>
                void (mode === "disable" ? disable() : regenerate())
              }
            >
              {busy ? <Spinner /> : null}
              {mode === "disable" ? "Turn off" : "Create codes"}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="Password">
            <input
              className={inputClass}
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
            />
          </Field>
          <Field
            label={
              mode === "disable"
                ? "Authenticator code or recovery code"
                : "Authenticator code"
            }
          >
            <input
              className={`${inputClass} font-mono`}
              value={code}
              onChange={(e) => setCode(e.target.value.trim())}
              autoComplete="one-time-code"
            />
          </Field>
          {error ? (
            <p className="text-sm font-medium text-rose-700">{error}</p>
          ) : null}
        </div>
      </Modal>
    </div>
  );
}
