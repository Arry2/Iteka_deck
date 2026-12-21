import type { Metadata } from "next";
import { getPageSession } from "@/lib/page-session";
import { roleCan } from "@/lib/access";
import { companyBrand } from "@/lib/notify";
import { CreditClient } from "./credit-client";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Customer credit · Itekadeck" };

export default async function CreditPage() {
  const session = await getPageSession();
  if (!session || session.org.id <= 0) return null;
  const brand = await companyBrand(session.org.id);
  return (
    <CreditClient
      currency={session.org.currency}
      companyName={brand?.name ?? session.org.name}
      canReceive={session.user.role === "owner" || roleCan(session.org.role, "customers.write")}
    />
  );
}
