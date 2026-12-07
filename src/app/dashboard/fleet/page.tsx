import { getPageSessionFor } from "@/lib/page-session";
import { getFleet } from "@/lib/fleet-queries";
import { FleetClient } from "./fleet-client";
import { mediaFor } from "@/lib/media";

export const dynamic = "force-dynamic";

export default async function FleetPage() {
  const session = await getPageSessionFor({ products: ["logistics"], permissions: ["bookings.write", "fleet.write"] });
  const fleet = await getFleet(session.org.id);
  const photos = await mediaFor(session.org.id, "vehicle", fleet.map((v) => v.id));
  const limit = session.entitlements.isOwner ? 100000 : session.entitlements.limits.vehicles;
  return <FleetClient initialVehicles={fleet} vehicleLimit={limit} initialPhotos={Object.fromEntries(photos)} />;
}
