import Link from "next/link";
import { LiquidBackground, LiquidLogo } from "@/components/liquid";
import { btn } from "@/components/styles";

/** A friendly "not found" screen with a clear way back, instead of a bare 404. */
export function NotFoundCard({
  title,
  message,
  actions,
}: {
  title: string;
  message: string;
  actions: Array<{ href: string; label: string; primary?: boolean }>;
}) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-5 py-12">
      <LiquidBackground />
      <div className="glass glass-strong animate-spring-in w-full max-w-md rounded-3xl px-8 py-9 text-center">
        <div className="flex justify-center">
          <LiquidLogo size={52} />
        </div>
        <p className="mt-5 text-xs font-bold tracking-[0.2em] text-slate-400 uppercase">Not found</p>
        <h1 className="mt-2 text-2xl font-black tracking-tight text-slate-900">{title}</h1>
        <p className="mt-3 text-sm leading-relaxed text-slate-600">{message}</p>
        <div className="mt-7 flex flex-wrap justify-center gap-2">
          {actions.map((a) => (
            <Link key={a.href} href={a.href} className={a.primary ? btn.primary : btn.outline}>
              {a.label}
            </Link>
          ))}
        </div>
      </div>
    </main>
  );
}
