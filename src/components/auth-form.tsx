"use client";

import Link from "next/link";
import { PRODUCT_KEYS, PRODUCTS, type ProductKey } from "@/lib/access";
import { LiquidBackground } from "@/components/liquid";
import { useEffect, useState } from "react";
import { api, ApiClientError } from "@/lib/client";
import { btn, inputClass, Spinner } from "@/components/ui";
import { AuthTransition } from "@/components/auth-transition";
import { LogoMark } from "@/components/logo";

type DemoAccount = { email: string; label: string };

export function AuthForm({
  mode,
  demoAccounts = [],
  demoPassword,
}: {
  mode: "login" | "register";
  /** Only passed when demo data is enabled on this server. */
  demoAccounts?: readonly DemoAccount[];
  demoPassword?: string;
}) {
  const [name, setName] = useState("");
  const [company, setCompany] = useState("");
  const [phone, setPhone] = useState("");
  // Registration starts by asking what the company will use Itekadeck for.
  const [step, setStep] = useState<"products" | "details">("products");
  const [products, setProducts] = useState<ProductKey[]>([]);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<{ message: string; code: string } | null>(
    null,
  );
  const [loading, setLoading] = useState(false);
  const [redirecting, setRedirecting] = useState(false);
  const [needsVerification, setNeedsVerification] = useState<string | null>(
    null,
  );
  const [verificationMode, setVerificationMode] = useState<
    "sent" | "captured" | "failed"
  >("failed");
  const [resendNote, setResendNote] = useState<string | null>(null);
  const [challenge, setChallenge] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [useRecovery, setUseRecovery] = useState(false);

  // Once credentials are accepted, drop straight into the system with a
  // full-page load so server components pick up the fresh session cookie.
  useEffect(() => {
    if (!redirecting) return;
    const timer = setTimeout(() => {
      window.location.replace("/dashboard");
    }, 850);
    return () => clearTimeout(timer);
  }, [redirecting]);

  async function submit(overrideEmail?: string, overridePassword?: string) {
    setError(null);
    setResendNote(null);
    setLoading(true);
    try {
      const result = await api<{
        ok: boolean;
        verificationRequired?: boolean;
        email?: string;
        mailMode?: "sent" | "captured" | "failed";
        mfaRequired?: boolean;
        challenge?: string;
      }>(mode === "login" ? "/api/auth/login" : "/api/auth/register", {
        method: "POST",
        body: {
          name: mode === "register" ? name : undefined,
          company: mode === "register" ? company : undefined,
          phone: mode === "register" ? phone : undefined,
          products: mode === "register" ? products : undefined,
          email: overrideEmail ?? email,
          password: overridePassword ?? password,
        },
      });

      setLoading(false);
      if (mode === "register") {
        setVerificationMode(result.mailMode ?? "failed");
        setNeedsVerification(result.email ?? email);
        return;
      }
      if (result.mfaRequired && result.challenge) {
        setChallenge(result.challenge);
        setCode("");
        return;
      }
      setRedirecting(true);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? { message: err.message, code: err.code }
          : {
              message: "Something went wrong. Please try again.",
              code: "error",
            },
      );
      setLoading(false);
    }
  }

  async function resendVerification(address: string) {
    setResendNote(null);
    try {
      await api("/api/verify-email", {
        method: "PUT",
        body: { email: address },
      });
      setResendNote(
        "If that account still needs verifying, a fresh link is on its way.",
      );
    } catch (err) {
      setResendNote(
        err instanceof ApiClientError
          ? err.message
          : "Could not resend the email.",
      );
    }
  }

  if (needsVerification) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-5 py-12">
        <div className="w-full max-w-md rounded-2xl glass p-8 text-center shadow-sm">
          <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-indigo-50 text-2xl">
            ✉️
          </div>
          <h1 className="mt-5 text-xl font-black tracking-tight text-slate-900">
            Check your email
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-500">
            Verify{" "}
            <span className="font-semibold text-slate-900">
              {needsVerification}
            </span>{" "}
            to activate your workspace. The link expires in 24 hours.
          </p>
          {verificationMode === "sent" ? (
            <p className="mt-3 text-sm text-emerald-700">
              The email is on its way. Check your inbox and spam folder.
            </p>
          ) : null}
          {verificationMode === "captured" ? (
            <p className="mt-3 text-sm text-amber-700">
              Email delivery isn&apos;t configured on this server, so the link
              was saved to the platform email outbox.
            </p>
          ) : null}
          {verificationMode === "failed" ? (
            <p className="mt-3 text-sm text-rose-700">
              We couldn&apos;t send the email. Try resending in a minute.
            </p>
          ) : null}
          <button
            type="button"
            className={`${btn.outline} mt-6 w-full`}
            onClick={() => void resendVerification(needsVerification)}
          >
            Resend verification email
          </button>
          {resendNote ? (
            <p className="mt-3 text-xs text-slate-500">{resendNote}</p>
          ) : null}
          <Link href="/login" className={`${btn.primary} mt-3 w-full`}>
            Back to sign in
          </Link>
        </div>
      </div>
    );
  }

  async function submitCode() {
    if (!challenge) return;
    setError(null);
    setLoading(true);
    try {
      await api("/api/auth/mfa", { method: "POST", body: { challenge, code } });
      setRedirecting(true);
    } catch (err) {
      const apiErr = err instanceof ApiClientError ? err : null;
      if (apiErr?.code === "mfa_expired") {
        setChallenge(null);
        setPassword("");
      }
      setError({
        message: apiErr?.message ?? "Something went wrong. Please try again.",
        code: apiErr?.code ?? "error",
      });
    } finally {
      setLoading(false);
    }
  }

  if (challenge && !redirecting) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-5 py-12">
        <form
          method="post"
          className="w-full max-w-sm rounded-2xl glass p-8 shadow-sm"
          onSubmit={(e) => {
            e.preventDefault();
            void submitCode();
          }}
        >
          <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-indigo-50 text-2xl">
            🔐
          </div>
          <h1 className="mt-5 text-center text-lg font-bold tracking-tight text-slate-900">
            Two-factor authentication
          </h1>
          <p className="mt-1.5 text-center text-sm text-slate-500">
            {useRecovery
              ? "Enter one of your recovery codes. Each code works only once."
              : "Enter the 6-digit code from your authenticator app."}
          </p>
          <label htmlFor="code" className="sr-only">
            {useRecovery ? "Recovery code" : "Authentication code"}
          </label>
          <input
            id="code"
            className={`${inputClass} mt-6 text-center font-mono text-lg tracking-[0.3em]`}
            value={code}
            onChange={(e) =>
              setCode(
                useRecovery
                  ? e.target.value.toUpperCase()
                  : e.target.value.replace(/\D/g, "").slice(0, 6),
              )
            }
            placeholder={useRecovery ? "XXXX-XXXX" : "123456"}
            inputMode={useRecovery ? "text" : "numeric"}
            autoComplete="one-time-code"
            autoFocus
            required
          />
          {error ? (
            <p
              role="alert"
              className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700"
            >
              {error.message}
            </p>
          ) : null}
          <button
            type="submit"
            className={`${btn.primary} mt-4 w-full`}
            disabled={
              loading ||
              (useRecovery
                ? code.replace(/[^A-Z0-9]/g, "").length < 8
                : code.length !== 6)
            }
          >
            {loading ? <Spinner /> : null}
            Verify and sign in
          </button>
          <button
            type="button"
            className="mt-4 block w-full text-center text-xs font-semibold text-indigo-600 hover:text-indigo-700"
            onClick={() => {
              setUseRecovery((v) => !v);
              setCode("");
              setError(null);
            }}
          >
            {useRecovery
              ? "Use my authenticator app instead"
              : "Lost your phone? Use a recovery code"}
          </button>
          <button
            type="button"
            className="mt-2 block w-full text-center text-xs text-slate-500 hover:text-slate-700"
            onClick={() => {
              setChallenge(null);
              setPassword("");
              setError(null);
            }}
          >
            Back to sign in
          </button>
        </form>
      </div>
    );
  }

  if (redirecting) {
    return (
      <AuthTransition
        name={name || email.split("@")[0]}
        heading={
          mode === "login" ? "Signing you in" : "Setting up your workspace"
        }
      />
    );
  }

  return (
    <div className="flex min-h-screen">
      {/* Left brand panel */}
      <div className="relative hidden w-1/2 flex-col justify-between overflow-hidden bg-slate-900 p-10 text-white lg:flex">
        <div className="grid-bg absolute inset-0 opacity-[0.07]" aria-hidden />
        <div
          className="absolute -top-20 -left-16 size-96 rounded-full bg-indigo-600/25 blur-3xl"
          aria-hidden
        />
        <div
          className="absolute -right-24 bottom-0 size-96 rounded-full bg-violet-600/20 blur-3xl"
          aria-hidden
        />
        <Link href="/" className="relative flex items-center gap-2.5">
          <LogoMark
            size={36}
            framed
            className="shrink-0 rounded-xl shadow-md shadow-indigo-900/20"
          />
          <span className="text-[17px] font-bold tracking-tight">
            Itekadeck
          </span>
        </Link>
        <div className="relative max-w-md">
          <h2 className="text-3xl leading-tight font-black tracking-tight">
            One platform for your sales, your fleet and your online shop.
          </h2>
          <ul className="mt-8 space-y-3.5 text-sm text-slate-300">
            {[
              "Choose only what you need: Sales, Logistics, Shop — or all three",
              "Your own branded website where customers order, book and sign in",
              "Roles for every job: admins, sales staff, dispatchers, shop managers",
              "Each company's data, customers and website kept completely separate",
            ].map((item) => (
              <li key={item} className="flex items-start gap-3">
                <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-indigo-500/20 text-[11px] font-bold text-indigo-200">
                  ✓
                </span>
                {item}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-slate-500">
          Multi-company workspaces with isolated data, roles and plans.
        </p>
      </div>

      {/* Form */}
      <div className="relative flex w-full flex-col justify-center overflow-hidden px-5 py-12 lg:w-1/2">
        <LiquidBackground />
        <div className="glass animate-spring-in mx-auto w-full max-w-sm rounded-3xl p-7 sm:p-8">
          <Link href="/" className="mb-8 flex items-center gap-2.5 lg:hidden">
            <LogoMark
              size={36}
              framed
              className="shrink-0 rounded-xl shadow-md shadow-indigo-900/20"
            />
            <span className="text-[17px] font-bold tracking-tight">
              Itekadeck
            </span>
          </Link>

          <h1 className="text-2xl font-black tracking-tight text-slate-900">
            {mode === "login"
              ? "Sign in to Itekadeck"
              : "Create your workspace"}
          </h1>
          <p className="mt-2 text-sm text-slate-500">
            {mode === "login"
              ? demoAccounts.length > 0
                ? "Use a demo account below or your own credentials."
                : "Welcome back. Sign in to your workspace."
              : "You'll start on the free Starter plan — upgrade any time."}
          </p>

          {mode === "register" && step === "products" ? (
            <div className="mt-7 space-y-3">
              <p className="text-sm font-semibold text-slate-900">
                What will you use Itekadeck for?
              </p>
              <p className="-mt-2 text-xs text-slate-500">
                Pick one or more — you only see what you choose, and can add
                more later.
              </p>
              <div className="stagger space-y-2.5">
                {PRODUCT_KEYS.map((key) => {
                  const p = PRODUCTS[key];
                  const on = products.includes(key);
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() =>
                        setProducts((list) =>
                          on ? list.filter((k) => k !== key) : [...list, key],
                        )
                      }
                      aria-pressed={on}
                      className={`press group relative flex w-full items-start gap-3 rounded-2xl p-3.5 text-left ring-1 transition-all duration-300 ${
                        on
                          ? "bg-indigo-50/90 shadow-lg shadow-indigo-500/15 ring-2 ring-indigo-500"
                          : "bg-white/70 ring-slate-200 hover:bg-white hover:ring-indigo-200"
                      }`}
                    >
                      <span
                        className={`flex size-11 shrink-0 items-center justify-center rounded-xl text-2xl transition-transform duration-300 ${on ? "scale-110 bg-white shadow" : "bg-slate-100 group-hover:scale-105"}`}
                      >
                        {p.icon}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-bold text-slate-900">
                          {p.name}
                        </span>
                        <span className="block text-xs text-slate-600">
                          {p.tagline}
                        </span>
                        <span className="mt-0.5 block text-[11px] font-medium text-indigo-600">
                          {p.for}
                        </span>
                      </span>
                      <span
                        className={`mt-1 flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] font-black text-white transition-all duration-300 ${on ? "scale-100 bg-indigo-600" : "scale-75 bg-slate-200"}`}
                        aria-hidden
                      >
                        {on ? "✓" : ""}
                      </span>
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                className={`${btn.primary} mt-2 w-full py-2.5`}
                disabled={products.length === 0}
                onClick={() => setStep("details")}
              >
                Continue
                {products.length
                  ? ` with ${products.map((k) => PRODUCTS[k].short).join(" + ")}`
                  : ""}
              </button>
            </div>
          ) : null}

          {mode === "register" && step === "details" ? (
            <button
              type="button"
              onClick={() => setStep("products")}
              className="mt-5 flex w-full items-center justify-between rounded-xl bg-indigo-50/80 px-3 py-2 text-left text-xs ring-1 ring-indigo-100 transition hover:bg-indigo-50"
            >
              <span>
                <span className="font-semibold text-indigo-900">
                  Your platform:{" "}
                </span>
                <span className="text-indigo-700">
                  {products.map((k) => PRODUCTS[k].name).join(" · ")}
                </span>
              </span>
              <span className="font-semibold text-indigo-600">Change</span>
            </button>
          ) : null}

          <form
            method="post"
            hidden={mode === "register" && step === "products"}
            className="mt-7 space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            {mode === "register" ? (
              <div>
                <label
                  htmlFor="name"
                  className="mb-1.5 block text-xs font-semibold tracking-wide text-slate-700 uppercase"
                >
                  Full name
                </label>
                <input
                  id="name"
                  className={inputClass}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Jordan Mensah"
                  autoComplete="name"
                  required
                />
              </div>
            ) : null}
            {mode === "register" ? (
              <div>
                <label
                  htmlFor="company"
                  className="mb-1.5 block text-xs font-semibold tracking-wide text-slate-700 uppercase"
                >
                  Company name{" "}
                  <span className="font-normal text-slate-400 normal-case">
                    (optional)
                  </span>
                </label>
                <input
                  id="company"
                  className={inputClass}
                  value={company}
                  onChange={(e) => setCompany(e.target.value)}
                  placeholder="Mensah Electronics"
                  autoComplete="organization"
                />
              </div>
            ) : null}
            {mode === "register" ? (
              <div>
                <label
                  htmlFor="phone"
                  className="mb-1.5 block text-xs font-semibold tracking-wide text-slate-700 uppercase"
                >
                  Phone number
                </label>
                <input
                  id="phone"
                  className={inputClass}
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="0785193454"
                  autoComplete="tel"
                  pattern="\+?[\d\s().\-]{7,20}"
                  title="Digits only, e.g. 0785193454"
                  required
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Your phone and email become your company&apos;s contact
                  details. You can change them any time in Settings.
                </p>
              </div>
            ) : null}
            <div>
              <label
                htmlFor="email"
                className="mb-1.5 block text-xs font-semibold tracking-wide text-slate-700 uppercase"
              >
                Work email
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
            </div>
            <div>
              <label
                htmlFor="password"
                className="mb-1.5 block text-xs font-semibold tracking-wide text-slate-700 uppercase"
              >
                Password
              </label>
              <input
                id="password"
                className={inputClass}
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={
                  mode === "login" ? "Your password" : "At least 10 characters"
                }
                autoComplete={
                  mode === "login" ? "current-password" : "new-password"
                }
                minLength={mode === "register" ? 10 : undefined}
                required
              />
              {mode === "login" ? (
                <Link
                  href="/forgot-password"
                  className="mt-1.5 inline-block text-xs font-semibold text-indigo-600 hover:text-indigo-700"
                >
                  Forgot your password?
                </Link>
              ) : null}
            </div>

            {error ? (
              <div
                role="alert"
                className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm font-medium text-rose-700"
              >
                {error.message}
                {error.code === "email_unverified" ? (
                  <button
                    type="button"
                    className="mt-2 block text-xs font-semibold text-rose-800 underline"
                    onClick={() => void resendVerification(email)}
                  >
                    Resend verification email
                  </button>
                ) : null}
              </div>
            ) : null}
            {resendNote ? (
              <p className="text-xs text-slate-500">{resendNote}</p>
            ) : null}

            <button
              type="submit"
              className={`${btn.primary} w-full py-2.5`}
              disabled={loading}
            >
              {loading ? <Spinner /> : null}
              {mode === "login" ? "Sign in" : "Create workspace"}
            </button>
            {mode === "register" ? (
              <p className="text-center text-xs text-slate-500">
                By creating an account you agree to the{" "}
                <Link
                  href="/terms"
                  target="_blank"
                  className="font-semibold text-indigo-600 underline"
                >
                  Terms of Service
                </Link>{" "}
                and{" "}
                <Link
                  href="/privacy"
                  target="_blank"
                  className="font-semibold text-indigo-600 underline"
                >
                  Privacy Policy
                </Link>
                .
              </p>
            ) : null}
          </form>

          <p className="mt-5 text-center text-sm text-slate-500">
            {mode === "login" ? (
              <>
                New here?{" "}
                <Link
                  href="/register"
                  className="font-semibold text-indigo-600 hover:text-indigo-700"
                >
                  Create an account
                </Link>
              </>
            ) : (
              <>
                Already have an account?{" "}
                <Link
                  href="/login"
                  className="font-semibold text-indigo-600 hover:text-indigo-700"
                >
                  Sign in
                </Link>
              </>
            )}
          </p>

          {mode === "login" && demoAccounts.length > 0 && demoPassword ? (
            <div className="mt-8 rounded-xl glass p-4">
              <p className="text-xs font-bold tracking-wide text-slate-500 uppercase">
                One-click demo accounts
              </p>
              <div className="mt-3 space-y-2">
                {demoAccounts.map((account) => (
                  <button
                    key={account.email}
                    type="button"
                    disabled={loading}
                    onClick={() => {
                      setEmail(account.email);
                      setPassword(demoPassword);
                      void submit(account.email, demoPassword);
                    }}
                    className="flex w-full items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2 text-left transition hover:border-indigo-300 hover:bg-indigo-50/50 disabled:opacity-50"
                  >
                    <span className="font-mono text-xs font-semibold text-slate-700">
                      {account.email}
                    </span>
                    <span className="text-[11px] font-medium text-slate-400">
                      {account.label}
                    </span>
                  </button>
                ))}
              </div>
              <p className="mt-3 text-[11px] text-slate-400">
                Password for every demo account is{" "}
                <span className="font-mono">{demoPassword}</span>.
              </p>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
