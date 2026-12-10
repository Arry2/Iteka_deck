"use client";

import { useEffect, useState } from "react";
import { LiquidBackground, LiquidLogo } from "@/components/liquid";
import { LogoMark } from "@/components/logo";

const DEFAULT_STEPS = [
  "Verifying your credentials",
  "Loading your catalogue",
  "Syncing stock levels",
  "Preparing your dashboard",
];

export function AuthTransition({
  name,
  heading = "Taking you to your workspace",
  steps = DEFAULT_STEPS,
}: {
  name?: string;
  heading?: string;
  steps?: string[];
}) {
  const [step, setStep] = useState(0);

  useEffect(() => {
    const interval = setInterval(() => {
      setStep((prev) => (prev + 1) % (steps.length + 1));
    }, 520);
    return () => clearInterval(interval);
  }, [steps.length]);

  const progress = Math.min(100, ((step + 1) / steps.length) * 100);

  return (
    <div className="flex min-h-screen">
      <LiquidBackground />
      {/* Brand panel */}
      <div className="relative hidden w-1/2 flex-col justify-between overflow-hidden bg-slate-900 p-10 text-white lg:flex">
        <div className="grid-bg absolute inset-0 opacity-[0.07]" aria-hidden />
        <div
          className="absolute -top-24 -left-20 size-96 rounded-full bg-indigo-600/25 blur-3xl"
          aria-hidden
        />
        <div
          className="absolute -right-24 bottom-0 size-96 rounded-full bg-violet-600/20 blur-3xl"
          aria-hidden
        />
        <div className="relative flex items-center gap-2.5">
          <LogoMark
            size={36}
            framed
            className="shrink-0 rounded-xl shadow-md shadow-indigo-900/20"
          />
          <span className="text-[17px] font-bold tracking-tight">
            Itekadeck
          </span>
        </div>
        <div className="relative max-w-md">
          <h2 className="text-3xl leading-tight font-black tracking-tight">
            {name
              ? `Welcome back, ${name.split(" ")[0]}.`
              : "One workspace for everything you sell."}
          </h2>
          <p className="mt-4 text-sm leading-relaxed text-slate-400">
            Your customers, products, invoices, purchase orders and stock
            movements are being loaded.
          </p>
        </div>
        <p className="relative text-xs text-slate-500">
          Secured workspace · encrypted session
        </p>
      </div>

      {/* Loading panel */}
      <div className="flex w-full flex-col items-center justify-center px-5 py-12 lg:w-1/2">
        <div className="w-full max-w-sm">
          <div className="flex flex-col items-center text-center">
            <LiquidLogo size={60} />
            <h1 className="mt-6 text-xl font-black tracking-tight text-slate-900">
              {heading}
            </h1>
            <p className="mt-1.5 text-sm text-slate-500">
              This will only take a moment.
            </p>
          </div>

          <div className="mt-8 h-2 w-full overflow-hidden rounded-full bg-white/60 shadow-inner ring-1 ring-white/70">
            <div
              className="route-bar h-full rounded-full transition-all duration-500 ease-out"
              style={{ width: `${progress}%` }}
            />
          </div>

          <ul className="mt-6 space-y-3">
            {steps.map((label, index) => {
              const done = index < step;
              const active = index === step;
              return (
                <li key={label} className="flex items-center gap-3">
                  <span
                    className={`flex size-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold transition ${
                      done
                        ? "bg-emerald-100 text-emerald-700"
                        : active
                          ? "bg-indigo-100 text-indigo-700"
                          : "bg-slate-100 text-slate-400"
                    }`}
                  >
                    {done ? (
                      "✓"
                    ) : active ? (
                      <span
                        className="spinner-ring inline-block size-3"
                        aria-hidden
                      />
                    ) : (
                      "—"
                    )}
                  </span>
                  <span
                    className={`text-sm transition ${
                      done
                        ? "text-slate-500"
                        : active
                          ? "font-semibold text-slate-900"
                          : "text-slate-400"
                    }`}
                  >
                    {label}
                  </span>
                </li>
              );
            })}
          </ul>

          <div className="mt-8 grid grid-cols-3 gap-2">
            {["Sales", "Stock", "Reports"].map((label) => (
              <div key={label} className="rounded-xl glass p-3 text-center">
                <div className="skeleton mx-auto h-5 w-12 rounded" />
                <p className="mt-2 text-[10px] font-bold tracking-wider text-slate-400 uppercase">
                  {label}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
