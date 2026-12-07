import { PageSkeleton } from "@/components/page-skeleton";

export default function AdminLoading() {
  return (
    <PageSkeleton
      eyebrow="Platform"
      title="Admin console"
      description="Loading organisations, usage and revenue"
      cards={4}
      variant="table"
      rows={6}
    />
  );
}
