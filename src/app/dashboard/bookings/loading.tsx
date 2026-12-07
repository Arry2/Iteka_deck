import { PageSkeleton } from "@/components/page-skeleton";

export default function BookingsLoading() {
  return <PageSkeleton eyebrow="Hire" title="Bookings" description="Loading the calendar" cards={4} variant="chart" rows={6} />;
}
