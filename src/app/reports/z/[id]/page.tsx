import type { Metadata } from "next";
import { and, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { db } from "@/db";
import { dayClosings } from "@/db/schema";
import { getPageSession } from "@/lib/page-session";
import { readZTotals, zLabel } from "@/lib/day-close";
import { DayReportDocument, companyHeader, paperFrom } from "../../report-document";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Z report", robots: { index: false } };

export default async function ZReportPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ w?: string; size?: string }> }) {
  const session = await getPageSession();
  const orgId = session.org.id;
  if (!orgId) notFound();
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const [row] = await db.select().from(dayClosings).where(and(eq(dayClosings.id, id), eq(dayClosings.organizationId, orgId))).limit(1);
  if (!row) notFound();
  const z = readZTotals(row);
  return (
    <DayReportDocument
      kind="Z"
      number={zLabel(row.number)}
      company={await companyHeader(orgId)}
      totals={z}
      cash={{ openingFloatCents: z.openingFloatCents, expectedCents: z.cashExpectedCents, countedCents: z.cashCountedCents, differenceCents: z.differenceCents }}
      closedAt={row.closedAt}
      closedBy={row.closedByName}
      note={row.note}
      paper={paperFrom(await searchParams)}
      links={{ base: `/reports/z/${id}` }}
    />
  );
}
