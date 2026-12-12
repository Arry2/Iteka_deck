import { getPageSessionFor } from "@/lib/page-session";
import { roleCan } from "@/lib/access";
import { listProofs, type SourceType } from "@/lib/balances";
import { aiEnabled } from "@/lib/ai";
import { PaymentChecksClient, type ProofRow } from "./payment-checks-client";

export const dynamic = "force-dynamic";

export default async function PaymentChecksPage() {
  const session = await getPageSessionFor({ products: ["sales", "shop", "logistics"], permissions: ["sales.write", "bookings.write"] });
  const role = session.org.role;
  const owner = session.user.role === "owner" || role === "owner" || role === "admin";
  const allowed: SourceType[] = [];
  if (owner || roleCan(role, "sales.write")) allowed.push("sale");
  if (owner || roleCan(role, "bookings.write")) allowed.push("booking");
  const proofs = await listProofs(session.org.id, "all", allowed);
  const ai = { enabled: aiEnabled(), included: session.entitlements.isOwner || session.entitlements.modules.ai };
  return <PaymentChecksClient initial={JSON.parse(JSON.stringify(proofs)) as ProofRow[]} ai={ai} />;
}
