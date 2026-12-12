import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { cookies, headers } from "next/headers";
import { parseTheme, THEME_COOKIE } from "@/lib/theme";
import { ToastProvider } from "@/components/ui";
import { ScrollReveal } from "@/components/scroll-reveal";
import { ServiceWorkerRegister } from "@/components/pwa";
import "@fontsource-variable/instrument-sans";
import "./globals.css";

export const metadata: Metadata = {
  title: "Itekadeck — Sales & Product Management",
  description:
    "Track customers, products, sales, purchases and stock in one polished workspace. Free and paid plans for teams of any size.",
  applicationName: "Itekadeck",
  appleWebApp: { capable: true, title: "Itekadeck", statusBarStyle: "default" },
  icons: { icon: "/icon.svg", apple: "/icons/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  themeColor: "#0f766e",
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Reading the request makes every page render per request, which the
  // nonce-based Content-Security-Policy (src/proxy.ts) requires.
  await headers();
  const theme = parseTheme((await cookies()).get(THEME_COOKIE)?.value);
  return (
    <html lang="en" data-theme={theme} suppressHydrationWarning>
      <body className="min-h-screen bg-slate-50 font-sans text-slate-900 antialiased">
        <ToastProvider>
          {children}
          <ScrollReveal />
          <ServiceWorkerRegister />
        </ToastProvider>
      </body>
    </html>
  );
}
