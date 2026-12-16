import type { Metadata } from "next";
import { getPageSession } from "@/lib/page-session";
import { listRates } from "@/lib/fx";
import { RatesClient } from "./rates-client";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Exchange rates · Itekadeck" };

export default async function ExchangeRatesPage() {
  const session = await getPageSession();
  if (!session || session.org.id <= 0) return null;
  const rows = await listRates(session.org.id);
  return (
    <RatesClient
      base={session.org.currency}
      canEdit={["owner", "admin"].includes(session.org.role) || session.user.role === "owner"}
      initial={rows
        .sort((a, b) => a.currency.localeCompare(b.currency))
        .map((r) => ({ currency: r.currency, rate: r.rate, source: r.source, updatedAt: r.updatedAt.toISOString() }))}
    />
  );
}
