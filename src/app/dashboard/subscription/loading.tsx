import { PageSkeleton } from "@/components/page-skeleton";

export default function SubscriptionLoading() {
  return (
    <PageSkeleton
      eyebrow="Billing"
      title="Plan & billing"
      description="Loading your plan, usage and receipts"
      cards={3}
      variant="cards"
      rows={5}
    />
  );
}
