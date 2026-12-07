import { PageSkeleton } from "@/components/page-skeleton";

export default function TeamLoading() {
  return (
    <PageSkeleton
      eyebrow="Administration"
      title="Team & access"
      description="Loading seats, plans and access rights"
      cards={5}
      variant="table"
      rows={6}
    />
  );
}
