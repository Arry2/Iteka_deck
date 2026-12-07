"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, ApiClientError } from "@/lib/client";
import { btn, inputClass, Spinner } from "@/components/ui";

type Check = { valid: boolean; purpose?: "reset" | "invite"; email?: string; name?: string };

/** Handles both "forgot password" links and team invitation links. */
export function ResetPasswordForm({ token }: { token: string }) {
  const [check, setCheck] = useState<Check | null>(token ? null : { valid: false });
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  /** False when the account has 2FA: the user signs in again with password + code. */
  const [signedIn, setSignedIn] = useState(true);

  useEffect(() => {
    if (!token) return;
    api<Check>(`/api/auth/password?token=${encodeURIComponent(token)}`)
      .then((result) => {
        setCheck(result);
        if (result.name) setName(result.name);
      })
      .catch(() => setCheck({ valid: false }));
  }, [token]);

  useEffect(() => {
    if (!done || !signedIn) return;
    const timer = setTimeout(() => window.location.replace("/dashboard"), 900);
    return () => clearTimeout(timer);
  }, [done, signedIn]);

  async function submit() {
    if (password.length < 10) return setError("Use at least 10 characters.");
    if (password !== confirm) return setError("The two passwords don't match.");
    setSaving(true);
    setError(null);
    try {
      const result = await api<{ signedIn?: boolean }>("/api/auth/password", { method: "PUT", body: { token, password, name } });
      setSignedIn(result.signedIn !== false);
      setDone(true);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not save your password.");
    } finally {
      setSaving(false);
    }
  }

  if (!check) {
    return (
      <div className="flex flex-col items-center py-6 text-sm text-slate-500">
        <Spinner className="size-6 text-indigo-600" />
        <p className="mt-3">Checking your link…</p>
      </div>
    );
  }

  if (!check.valid) {
    return (
      <div className="text-center">
        <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-rose-50 text-2xl">⚠️</div>
        <h1 className="mt-5 text-lg font-bold tracking-tight text-slate-900">Link invalid or expired</h1>
        <p className="mt-1.5 text-sm text-slate-500">Links can be used once. Request a new one to continue.</p>
        <Link href="/forgot-password" className={`${btn.accent} mt-6 w-full`}>
          Send a new link
        </Link>
      </div>
    );
  }

  if (done) {
    return (
      <div className="text-center">
        <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-emerald-50 text-2xl">✓</div>
        <h1 className="mt-5 text-lg font-bold tracking-tight text-slate-900">Password saved</h1>
        {signedIn ? (
          <p className="mt-1.5 text-sm text-slate-500">Taking you to your dashboard…</p>
        ) : (
          <>
            <p className="mt-1.5 text-sm text-slate-500">
              Your account uses two-factor authentication, so sign in with your new password and your code.
            </p>
            <Link href="/login" className={`${btn.accent} mt-6 w-full`}>
              Sign in
            </Link>
          </>
        )}
      </div>
    );
  }

  const invite = check.purpose === "invite";
  return (
    <form
      method="post"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <h1 className="text-lg font-bold tracking-tight text-slate-900">
        {invite ? "Join your team on Itekadeck" : "Choose a new password"}
      </h1>
      <p className="mt-1.5 text-sm text-slate-500">
        {invite ? "Set a password to activate " : "Signing in as "}
        <span className="font-semibold text-slate-900">{check.email}</span>.
      </p>

      {invite ? (
        <>
          <label htmlFor="name" className="mt-6 mb-1.5 block text-xs font-semibold tracking-wide text-slate-700 uppercase">
            Your name
          </label>
          <input id="name" className={inputClass} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
        </>
      ) : null}

      <label htmlFor="password" className="mt-5 mb-1.5 block text-xs font-semibold tracking-wide text-slate-700 uppercase">
        New password
      </label>
      <input
        id="password"
        className={inputClass}
        type="password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        placeholder="At least 10 characters"
        autoComplete="new-password"
        required
      />
      <label htmlFor="confirm" className="mt-4 mb-1.5 block text-xs font-semibold tracking-wide text-slate-700 uppercase">
        Confirm password
      </label>
      <input
        id="confirm"
        className={inputClass}
        type="password"
        value={confirm}
        onChange={(e) => setConfirm(e.target.value)}
        autoComplete="new-password"
        required
      />
      {error ? (
        <p className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">{error}</p>
      ) : null}
      <button type="submit" className={`${btn.accent} mt-5 w-full`} disabled={saving}>
        {saving ? <Spinner /> : null}
        {invite ? "Activate my account" : "Save password"}
      </button>
    </form>
  );
}
