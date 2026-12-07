import { PageSkeleton } from "@/components/page-skeleton";

export default function ShopLoading() {
  return <PageSkeleton eyebrow="Sell" title="Online shop" description="Loading your storefront" cards={4} variant="table" rows={6} />;
}
