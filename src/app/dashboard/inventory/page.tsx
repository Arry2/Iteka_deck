import { getPageSessionFor } from "@/lib/page-session";
import { getStockData } from "@/lib/queries";
import { InventoryClient } from "./inventory-client";

export const dynamic = "force-dynamic";

export default async function InventoryPage() {
  const session = await getPageSessionFor({ products: ["sales"], permissions: ["stock.write"] });
  const { items, adjustments } = await getStockData(session!.org.id);
  const canAdjust =
    Boolean(session?.entitlements.modules.stockAdjustments) || session?.user.role === "owner";

  return (
    <InventoryClient
      initialItems={items}
      initialAdjustments={adjustments}
      canAdjust={canAdjust}
      planName={session?.entitlements.planName ?? "Starter"}
    />
  );
}
