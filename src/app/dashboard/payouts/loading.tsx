import { PageSkeleton } from "@/components/page-skeleton";

export default function PayoutsLoading() {
  return (
    <PageSkeleton
      eyebrow="Billing"
      title="Payouts"
      description="Loading transfers, destinations and the email outbox"
      cards={4}
      variant="table"
      rows={7}
    />
  );
}
