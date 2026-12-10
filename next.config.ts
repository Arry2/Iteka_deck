import { networkInterfaces } from "node:os";
import type { NextConfig } from "next";

const isProd = process.env.NODE_ENV === "production";

const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  { key: "X-Permitted-Cross-Domain-Policies", value: "none" },
  { key: "X-DNS-Prefetch-Control", value: "off" },
  { key: "Origin-Agent-Cluster", value: "?1" },
  // HSTS only makes sense (and is only honoured) over HTTPS in production.
  ...(isProd ? [{ key: "Strict-Transport-Security", value: "max-age=63072000" }] : []),
];

/**
 * In development Next.js blocks its live-reload connection for any host other
 * than localhost — and without it the page never becomes interactive (the
 * login button just reloads the page). Allow this machine's own LAN addresses
 * plus the usual private ranges so `http://192.168.x.x:3000` works too.
 */
function devOrigins() {
  const own = Object.values(networkInterfaces())
    .flat()
    .filter((i) => i && !i.internal && i.family === "IPv4")
    .map((i) => i!.address);
  return [...new Set([...own, "127.0.0.1", "192.168.*.*", "10.*.*.*", "172.*.*.*"])];
}

const nextConfig: NextConfig = {
  // Hide the Next.js dev badge ("N" / "Compiling…") in the corner during `npm run dev`.
  devIndicators: false,
  poweredByHeader: false,
  // Pin the project root so a stray package-lock.json in a parent folder
  // (e.g. the user's home directory) isn't mistaken for the workspace root.
  turbopack: { root: process.cwd() },
  allowedDevOrigins: isProd ? [] : devOrigins(),
  // What a visitor's browser can see: no source maps (the original code is never
  // shipped), and no console logging left in the minified bundles.
  productionBrowserSourceMaps: false,
  compiler: isProd ? { removeConsole: { exclude: ["error"] } } : {},
  // Database drivers are loaded natively on the server, never bundled.
  serverExternalPackages: ["pg", "mysql2", "nodemailer", "exceljs"],
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // The offline worker must be re-checked on every visit so a new release reaches devices.
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }, { key: "Content-Type", value: "application/javascript; charset=utf-8" }] },
    ];
  },
};

export default nextConfig;
