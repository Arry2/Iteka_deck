import { PageSkeleton } from "@/components/page-skeleton";

export default function DashboardLoading() {
  return (
    <PageSkeleton
      eyebrow="Overview"
      title="Welcome back"
      description="Loading your sales performance"
      cards={4}
      variant="chart"
      rows={6}
    />
  );
}
