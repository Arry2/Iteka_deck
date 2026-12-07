"use client";

import Link from "next/link";
import { useState } from "react";
import { api, ApiClientError } from "@/lib/client";
import { btn, inputClass, Spinner } from "@/components/ui";

export function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setLoading(true);
    setError(null);
    try {
      await api("/api/auth/password", { method: "POST", body: { email: email.trim() } });
      setSent(true);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  if (sent) {
    return (
      <div className="text-center">
        <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-indigo-50 text-2xl">✉️</div>
        <h1 className="mt-5 text-lg font-bold tracking-tight text-slate-900">Check your email</h1>
        <p className="mt-1.5 text-sm text-slate-500">
          If an account exists for <span className="font-semibold text-slate-900">{email.trim()}</span>, a reset link is
          on its way. It expires in 1 hour.
        </p>
        <Link href="/login" className={`${btn.outline} mt-6 w-full`}>
          Back to sign in
        </Link>
      </div>
    );
  }

  return (
    <form
      method="post"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <h1 className="text-lg font-bold tracking-tight text-slate-900">Forgot your password?</h1>
      <p className="mt-1.5 text-sm text-slate-500">Enter your account email and we&apos;ll send you a reset link.</p>
      <label htmlFor="email" className="mt-6 mb-1.5 block text-xs font-semibold tracking-wide text-slate-700 uppercase">
        Email
      </label>
      <input
        id="email"
        className={inputClass}
        type="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        placeholder="you@company.com"
        autoComplete="email"
        required
      />
      {error ? (
        <p className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">{error}</p>
      ) : null}
      <button type="submit" className={`${btn.accent} mt-4 w-full`} disabled={loading || !email.trim()}>
        {loading ? <Spinner /> : null}
        Send reset link
      </button>
      <Link href="/login" className="mt-5 block text-center text-sm font-semibold text-indigo-600 hover:text-indigo-700">
        Back to sign in
      </Link>
    </form>
  );
}
