import { LiquidBackground, LiquidLoader, LiquidLogo } from "@/components/liquid";

export default function RootLoading() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-6 px-5">
      <LiquidBackground />
      <div className="glass animate-spring-in flex flex-col items-center gap-5 rounded-3xl px-10 py-9">
        <LiquidLogo size={60} />
        <div className="text-center">
          <p className="text-sm font-bold tracking-tight text-slate-900">Loading Itekadeck</p>
          <p className="mt-1 text-xs text-slate-500">Checking your session and preparing the workspace…</p>
        </div>
        <LiquidLoader size={72} />
      </div>
    </div>
  );
}
