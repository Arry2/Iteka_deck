import { PageSkeleton } from "@/components/page-skeleton";

export default function ProductsLoading() {
  return (
    <PageSkeleton
      eyebrow="Catalogue"
      title="Products"
      description="Loading SKUs, margins and stock levels"
      cards={3}
      variant="table"
      rows={8}
    />
  );
}
