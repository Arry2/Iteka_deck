"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { api, ApiClientError } from "@/lib/client";
import { btn, inputClass, Spinner } from "@/components/ui";

type Phase = "verifying" | "success" | "error";

export function VerifyEmailClient() {
  const params = useSearchParams();
  const token = params.get("token") ?? "";
  const [phase, setPhase] = useState<Phase>(token ? "verifying" : "error");
  const [message, setMessage] = useState<string>(
    token ? "" : "This link is missing its verification token.",
  );
  const [email, setEmail] = useState("");
  const [resending, setResending] = useState(false);
  const [resendNote, setResendNote] = useState<string | null>(null);

  // Tokens are single-use, so guard against React running the effect twice.
  const started = useRef(false);
  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    api<{ email: string; name: string }>("/api/verify-email", { method: "POST", body: { token } })
      .then((result) => {
        setEmail(result.email);
        setPhase("success");
      })
      .catch((error: unknown) => {
        setMessage(error instanceof ApiClientError ? error.message : "We could not verify that link.");
        setPhase("error");
      });
  }, [token]);

  async function resend() {
    if (!email.trim()) return;
    setResending(true);
    setResendNote(null);
    try {
      await api("/api/verify-email", { method: "PUT", body: { email: email.trim() } });
      setResendNote(`A new verification link is on its way to ${email.trim()}.`);
    } catch (error) {
      setResendNote(error instanceof Error ? error.message : "Could not resend the email.");
    } finally {
      setResending(false);
    }
  }

  if (phase === "verifying") {
    return (
      <div className="w-full max-w-sm rounded-2xl glass p-8 text-center shadow-sm">
        <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-indigo-50">
          <Spinner className="size-6 text-indigo-600" />
        </div>
        <h1 className="mt-5 text-lg font-bold tracking-tight text-slate-900">Verifying your email</h1>
        <p className="mt-1.5 text-sm text-slate-500">Checking your verification link…</p>
      </div>
    );
  }

  if (phase === "success") {
    return (
      <div className="w-full max-w-sm rounded-2xl glass p-8 text-center shadow-sm">
        <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-emerald-50 text-2xl">✓</div>
        <h1 className="mt-5 text-lg font-bold tracking-tight text-slate-900">Email verified</h1>
        <p className="mt-1.5 text-sm text-slate-500">
          {email} is confirmed. Your account is active — you can sign in now.
        </p>
        <Link href="/login" className={`${btn.accent} mt-6 w-full`}>
          Sign in
        </Link>
      </div>
    );
  }

  return (
    <div className="w-full max-w-sm rounded-2xl glass p-8 shadow-sm">
      <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-rose-50 text-2xl">⚠️</div>
      <h1 className="mt-5 text-center text-lg font-bold tracking-tight text-slate-900">
        Link invalid or expired
      </h1>
      <p className="mt-1.5 text-center text-sm text-slate-500">{message}</p>

      <div className="mt-7 border-t border-slate-100 pt-6">
        <label className="mb-1.5 block text-xs font-semibold tracking-wide text-slate-700 uppercase">
          Send a fresh link
        </label>
        <input
          className={inputClass}
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@company.com"
        />
        <button
          type="button"
          className={`${btn.accent} mt-3 w-full`}
          onClick={() => void resend()}
          disabled={resending || !email.trim()}
        >
          {resending ? <Spinner /> : null}
          Resend verification email
        </button>
        {resendNote ? (
          <p className="mt-3 rounded-lg border border-indigo-100 bg-indigo-50 px-3 py-2 text-xs text-indigo-700">
            {resendNote}
          </p>
        ) : null}
      </div>

      <Link href="/login" className="mt-5 block text-center text-sm font-semibold text-indigo-600 hover:text-indigo-700">
        Back to sign in
      </Link>
    </div>
  );
}
