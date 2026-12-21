import type { Metadata } from "next";
import { getPageSession } from "@/lib/page-session";
import { ReportsClient } from "./reports-client";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Day closing & reports · Itekadeck" };

export default async function ReportsPage() {
  const session = await getPageSession();
  if (!session || session.org.id <= 0) return null;
  return (
    <ReportsClient
      currency={session.org.currency}
      canManage={["owner", "admin"].includes(session.org.role) || session.user.role === "owner"}
    />
  );
}
