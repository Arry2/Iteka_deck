import { PageSkeleton } from "@/components/page-skeleton";

export default function SalesLoading() {
  return (
    <PageSkeleton
      eyebrow="Transactions"
      title="Sales"
      description="Loading invoices and monthly performance"
      cards={4}
      variant="chart"
      rows={7}
    />
  );
}
