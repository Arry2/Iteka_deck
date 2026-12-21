import type { Metadata } from "next";
import { getPageSession } from "@/lib/page-session";
import { roleCan } from "@/lib/access";
import { ExpensesClient } from "./expenses-client";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Expenses · Itekadeck" };

export default async function ExpensesPage() {
  const session = await getPageSession();
  if (!session || session.org.id <= 0) return null;
  const owner = session.user.role === "owner";
  return (
    <ExpensesClient
      currency={session.org.currency}
      canRecord={owner || roleCan(session.org.role, "expenses.write")}
      canVoid={owner || ["owner", "admin"].includes(session.org.role)}
    />
  );
}
