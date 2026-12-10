import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { headers } from "next/headers";
import { ToastProvider } from "@/components/ui";
import { ScrollReveal } from "@/components/scroll-reveal";
import { ServiceWorkerRegister } from "@/components/pwa";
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
  themeColor: "#4f46e5",
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Reading the request makes every page render per request, which the
  // nonce-based Content-Security-Policy (src/proxy.ts) requires.
  await headers();
  return (
    <html lang="en">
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
