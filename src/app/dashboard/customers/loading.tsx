import { PageSkeleton } from "@/components/page-skeleton";

export default function CustomersLoading() {
  return (
    <PageSkeleton
      eyebrow="CRM"
      title="Customers"
      description="Loading contacts and lifetime value"
      cards={3}
      variant="table"
      rows={8}
    />
  );
}
