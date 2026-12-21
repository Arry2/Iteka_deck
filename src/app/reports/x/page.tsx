import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getPageSession } from "@/lib/page-session";
import { cashExpected, currentPeriod, zLabel } from "@/lib/day-close";
import { DayReportDocument, companyHeader, paperFrom } from "../report-document";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "X report", robots: { index: false } };

/** Live X report: what the next Z report would show right now. Nothing is saved. */
export default async function XReportPage({ searchParams }: { searchParams: Promise<{ w?: string; size?: string }> }) {
  const session = await getPageSession();
  const orgId = session.org.id;
  if (!orgId) notFound();
  const { totals, nextNumber, now } = await currentPeriod(orgId);
  return (
    <DayReportDocument
      kind="X"
      number={zLabel(nextNumber)}
      company={await companyHeader(orgId)}
      totals={totals}
      cash={{ openingFloatCents: 0, expectedCents: cashExpected(totals, 0), countedCents: null, differenceCents: null }}
      closedAt={now}
      closedBy={session.user.name}
      paper={paperFrom(await searchParams)}
      links={{ base: "/reports/x" }}
    />
  );
}
