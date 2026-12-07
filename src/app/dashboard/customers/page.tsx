import { getPageSession } from "@/lib/page-session";
import { getCustomers, getPlanUsage } from "@/lib/queries";
import { CustomersClient } from "./customers-client";

export const dynamic = "force-dynamic";

export default async function CustomersPage() {
  const session = await getPageSession();
  const [customers, usage] = await Promise.all([getCustomers(session!.org.id), getPlanUsage(session!.org.id)]);
  const limits = session?.entitlements.limits ?? { products: 0, customers: 0, salesPerMonth: 0, users: 0 };

  return (
    <CustomersClient
      initialCustomers={customers}
      customersUsed={usage.customers}
      customersLimit={session?.entitlements.isOwner ? 100000 : limits.customers}
      canCreate={session?.entitlements.isOwner || usage.customers < limits.customers}
    />
  );
}
