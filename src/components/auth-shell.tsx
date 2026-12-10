import Link from "next/link";
import { LiquidBackground } from "@/components/liquid";
import type { ReactNode } from "react";
import { LogoMark } from "@/components/logo";

/** Centered card layout shared by the small auth pages. */
export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center px-5 py-12">
      <LiquidBackground />
      <Link href="/" className="mb-8 flex items-center gap-2.5">
        <span className="liquid-fill flex size-9 items-center justify-center rounded-xl shadow-lg shadow-indigo-600/30">
          <LogoMark size={36} className="relative z-10" />
        </span>
        <span className="text-[17px] font-bold tracking-tight">Itekadeck</span>
      </Link>
      <div className="w-full max-w-sm animate-spring-in rounded-3xl glass p-8 shadow-sm">
        {children}
      </div>
    </div>
  );
}
