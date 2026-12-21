import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { settings } from "@/db/schema";
import { getPageSession } from "@/lib/page-session";
import { DevicesClient } from "./devices-client";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Devices · Itekadeck" };

export default async function DevicesPage() {
  const session = await getPageSession();
  if (!session || session.org.id <= 0) return null;
  const [s] = await db
    .select({ name: settings.companyName, address: settings.address, phone: settings.phone, tin: settings.taxId })
    .from(settings)
    .where(eq(settings.organizationId, session.org.id))
    .limit(1);
  return <DevicesClient currency={session.org.currency} company={s ?? { name: session.org.name, address: null, phone: null, tin: null }} />;
}
