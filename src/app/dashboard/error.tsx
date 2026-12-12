"use client";

import { UiIcon } from "@/components/icons";
import { useEffect } from "react";

export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[dashboard]", error);
  }, [error]);

  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 text-center">
      <div className="flex size-12 items-center justify-center rounded-full bg-slate-100 text-slate-500">
<UiIcon name="alert" className="size-6" />
</div>
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-slate-900">Something went sideways</h2>
        <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-slate-500">
          We couldn&apos;t load this view. Your data is safe — try again, or head back to the overview.
        </p>
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={reset}
          className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm"
        >
          Try again
        </button>
        <a
          href="/dashboard"
          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700"
        >
          Back to overview
        </a>
      </div>
    </div>
  );
}
