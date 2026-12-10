import { LogoMark } from "@/components/logo";
export default function RegisterLoading() {
  return (
    <div className="flex min-h-screen bg-slate-50">
      <div className="relative hidden w-1/2 flex-col justify-between overflow-hidden bg-slate-900 p-10 text-white lg:flex">
        <div className="grid-bg absolute inset-0 opacity-[0.07]" aria-hidden />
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
        <div className="relative max-w-md space-y-3">
          <div className="skeleton h-8 w-4/5 rounded bg-white/10" />
          <div className="skeleton h-8 w-2/3 rounded bg-white/10" />
        </div>
        <p className="relative text-xs text-slate-500">
          Free Starter plan — upgrade any time.
        </p>
      </div>
      <div className="flex w-full flex-col justify-center px-5 py-12 lg:w-1/2">
        <div className="mx-auto w-full max-w-sm">
          <div className="space-y-2">
            <div className="skeleton h-7 w-56 rounded" />
            <div className="skeleton h-3.5 w-60 rounded" />
          </div>
          <div className="mt-7 space-y-4">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="space-y-2">
                <div className="skeleton h-2.5 w-20 rounded" />
                <div className="skeleton h-9 w-full rounded-lg" />
              </div>
            ))}
            <div className="skeleton h-10 w-full rounded-lg" />
          </div>
        </div>
      </div>
    </div>
  );
}
