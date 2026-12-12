import { getPageSessionFor } from "@/lib/page-session";
import { roleCan } from "@/lib/access";
import { aiAllowance, aiEnabled } from "@/lib/ai";
import { AssistantClient } from "./assistant-client";

export const dynamic = "force-dynamic";

export default async function AssistantPage() {
  const session = await getPageSessionFor({ products: ["sales", "shop", "logistics"] });
  const owner = session.entitlements.isOwner;
  const included = owner || session.entitlements.modules.ai;
  const role = session.org.role;
  const products = session.org.products;
  const sales = (owner || roleCan(role, "sales.write")) && (products.includes("sales") || products.includes("shop"));
  const hire = (owner || roleCan(role, "bookings.write")) && products.includes("logistics");
  return (
    <AssistantClient
      enabled={aiEnabled()}
      included={included}
      isPlatformOwner={owner}
      planName={session.entitlements.planName}
      canUpgrade={owner || role === "owner" || role === "admin"}
      firstName={(session.user.name || "").split(/\s+/)[0] || ""}
      sides={{ sales, hire }}
      allowance={included && !owner ? await aiAllowance(session.org.id, session.entitlements.plan) : null}
    />
  );
}
