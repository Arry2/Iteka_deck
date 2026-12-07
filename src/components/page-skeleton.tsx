const SKELETON = "skeleton";

function Ghost({ children, className = "" }: { children: string; className?: string }) {
  return (
    <span className={`${SKELETON} select-none rounded text-transparent ${className}`}>{children}</span>
  );
}

function Bar({ className = "" }: { className?: string }) {
  return <div className={`${SKELETON} rounded ${className}`} />;
}

function Row({ cells }: { cells: string[] }) {
  return (
    <div className="flex items-center gap-4 px-5 py-3.5">
      {cells.map((cell, i) => (
        <Bar key={i} className={cell} />
      ))}
    </div>
  );
}

/**
 * Route-level loading page. Renders a recognisable ghost of the page that is
 * streaming in so the shell never jumps.
 */
export function PageSkeleton({
  eyebrow,
  title,
  description = "Loading your data",
  cards = 0,
  rows = 6,
  variant = "table",
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  cards?: number;
  rows?: number;
  variant?: "table" | "chart" | "cards" | "settings" | "detail";
}) {
  return (
    <div className="animate-fade-in space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0 space-y-2">
          {eyebrow ? (
            <p className="text-xs font-bold tracking-widest text-indigo-600 uppercase">
              <Ghost className="px-1 text-xs font-bold tracking-widest uppercase">{eyebrow}</Ghost>
            </p>
          ) : null}
          <h1 className="text-2xl font-black tracking-tight text-slate-900 sm:text-3xl">
            <Ghost className="px-1 text-2xl font-black tracking-tight sm:text-3xl">{title}</Ghost>
          </h1>
          <p className="text-sm text-slate-400">
            <Ghost className="px-1 text-sm">{description}</Ghost>
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Bar className="h-9 w-28 rounded-lg" />
          <Bar className="h-9 w-36 rounded-lg" />
        </div>
      </div>

      {/* Stat cards */}
      {cards > 0 ? (
        <div
          className={`grid gap-4 ${
            cards >= 5 ? "sm:grid-cols-2 xl:grid-cols-5" : cards === 4 ? "sm:grid-cols-2 xl:grid-cols-4" : "sm:grid-cols-2 xl:grid-cols-3"
          }`}
        >
          {Array.from({ length: cards }).map((_, i) => (
            <div
              key={i}
              className="rounded-2xl glass p-5 shadow-sm shadow-slate-900/[0.03]"
            >
              <Bar className="h-3 w-24" />
              <Bar className="mt-3 h-7 w-32" />
              <Bar className="mt-3 h-3 w-20" />
            </div>
          ))}
        </div>
      ) : null}

      {/* Body */}
      {variant === "chart" ? (
        <div className="grid gap-6 xl:grid-cols-3">
          <div className="rounded-2xl glass p-5 shadow-sm xl:col-span-2">
            <Bar className="h-4 w-40" />
            <div className="mt-6 flex h-56 items-end gap-2 sm:gap-3">
              {Array.from({ length: 8 }).map((_, i) => (
                <div
                  key={i}
                  className={`${SKELETON} flex-1 rounded-t-lg`}
                  style={{ height: `${90 - i * 7}%`, animationDelay: `${i * 70}ms` }}
                />
              ))}
            </div>
            <div className="mt-6 grid grid-cols-2 gap-4 border-t border-slate-100 pt-5 sm:grid-cols-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="space-y-2">
                  <Bar className="h-3 w-10" />
                  <Bar className="h-4 w-20" />
                </div>
              ))}
            </div>
          </div>
          <div className="space-y-6">
            <div className="rounded-2xl glass p-5 shadow-sm">
              <Bar className="h-4 w-28" />
              <div className="mt-5 space-y-4">
                {Array.from({ length: 3 }).map((_, i) => (
                  <div key={i} className="space-y-2">
                    <Bar className="h-3 w-32" />
                    <Bar className="h-1.5 w-full rounded-full" />
                  </div>
                ))}
              </div>
              <Bar className="mt-5 h-9 w-full rounded-lg" />
            </div>
            <div className="rounded-2xl glass p-5 shadow-sm">
              <Bar className="h-4 w-32" />
              <div className="mt-5 space-y-3.5">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="flex items-center gap-3">
                    <Bar className="size-9 shrink-0 rounded-xl" />
                    <div className="flex-1 space-y-1.5">
                      <Bar className="h-3 w-4/5" />
                      <Bar className="h-2.5 w-2/5" />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {variant === "cards" ? (
        <div className="grid gap-5 lg:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div
              key={i}
              className="relative flex flex-col rounded-2xl glass p-6 shadow-sm"
            >
              <Bar className="h-5 w-24" />
              <Bar className="mt-3 h-3 w-40" />
              <Bar className="mt-5 h-10 w-32" />
              <div className="mt-6 flex-1 space-y-2.5">
                {Array.from({ length: 6 }).map((__, j) => (
                  <div key={j} className="flex items-center gap-2.5">
                    <Bar className="size-4 shrink-0 rounded-full" />
                    <Bar className="h-3 flex-1" />
                  </div>
                ))}
              </div>
              <Bar className="mt-6 h-10 w-full rounded-xl" />
            </div>
          ))}
        </div>
      ) : null}

      {variant === "settings" ? (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="rounded-2xl glass p-5 shadow-sm lg:col-span-2">
            <Bar className="h-4 w-36" />
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="space-y-2">
                  <Bar className="h-2.5 w-20" />
                  <Bar className="h-9 w-full rounded-lg" />
                </div>
              ))}
            </div>
            <div className="mt-5 flex justify-end">
              <Bar className="h-9 w-36 rounded-lg" />
            </div>
          </div>
          <div className="rounded-2xl glass p-5 shadow-sm">
            <Bar className="h-4 w-24" />
            <div className="mt-5 space-y-4">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="flex items-center justify-between gap-3">
                  <Bar className="h-3 w-24" />
                  <Bar className="h-3 w-20" />
                </div>
              ))}
            </div>
            <Bar className="mt-5 h-24 w-full rounded-xl" />
            <Bar className="mt-4 h-9 w-full rounded-lg" />
          </div>
        </div>
      ) : null}

      {variant === "table" || variant === "detail" ? (
        <div className="rounded-2xl glass">
          <div className="flex flex-wrap items-center gap-2.5 border-b border-slate-100 px-5 py-4">
            <Bar className="h-9 min-w-[220px] flex-1 rounded-lg" />
            <Bar className="h-9 w-36 rounded-lg" />
            <Bar className="h-9 w-28 rounded-lg" />
          </div>
          {variant === "table" ? (
            <>
              <div className="flex items-center gap-4 border-b border-slate-100 bg-slate-50/60 px-5 py-3">
                {Array.from({ length: 6 }).map((_, i) => (
                  <Bar key={i} className={`h-2.5 ${i === 0 ? "w-32" : i === 5 ? "ml-auto w-16" : "w-20"}`} />
                ))}
              </div>
              <div className="divide-y divide-slate-100">
                {Array.from({ length: rows }).map((_, i) => (
                  <Row
                    key={i}
                    cells={["h-3.5 w-40", "h-3.5 w-24", "h-3.5 w-16", "h-3.5 w-20", "h-3.5 ml-auto w-16", "h-3.5 w-14"]}
                  />
                ))}
              </div>
            </>
          ) : (
            <div className="divide-y divide-slate-100">
              {Array.from({ length: rows }).map((_, i) => (
                <Row key={i} cells={["h-3.5 w-20", "h-3.5 w-48", "h-3.5 ml-auto w-24", "h-3.5 w-16"]} />
              ))}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
