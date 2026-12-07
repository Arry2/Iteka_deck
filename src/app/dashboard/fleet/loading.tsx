import { PageSkeleton } from "@/components/page-skeleton";

export default function FleetLoading() {
  return <PageSkeleton eyebrow="Hire" title="Fleet" description="Loading your vehicles" cards={4} variant="cards" rows={6} />;
}
