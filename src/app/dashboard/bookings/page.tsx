import { getPageSessionFor } from "@/lib/page-session";
import { getBookingsBoard } from "@/lib/fleet-queries";
import { BookingsClient } from "./bookings-client";

/** When this request was rendered — sent to the browser so its first render matches the HTML. */
const requestTime = () => Date.now();

export const dynamic = "force-dynamic";

export default async function BookingsPage({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
  const session = await getPageSessionFor({ products: ["logistics"], permissions: ["bookings.write", "fleet.write"] });
  const [board, params] = await Promise.all([getBookingsBoard(session.org.id), searchParams]);
  const preselect = Number(params.new);
  return <BookingsClient board={board} serverNow={requestTime()} openForVehicle={Number.isInteger(preselect) && preselect > 0 ? preselect : null} />;
}
