import { PageSkeleton } from "@/components/page-skeleton";

export default function InventoryLoading() {
  return (
    <PageSkeleton
      eyebrow="Warehouse"
      title="Stock control"
      description="Loading stock levels and adjustment history"
      cards={4}
      variant="table"
      rows={8}
    />
  );
}
