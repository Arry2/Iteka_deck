import { PageSkeleton } from "@/components/page-skeleton";

export default function PurchasesLoading() {
  return (
    <PageSkeleton
      eyebrow="Supply"
      title="Purchase orders"
      description="Loading supplier orders and landed costs"
      cards={3}
      variant="table"
      rows={7}
    />
  );
}
