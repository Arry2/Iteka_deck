import { PageSkeleton } from "@/components/page-skeleton";

export default function SettingsLoading() {
  return (
    <PageSkeleton
      eyebrow="Configuration"
      title="Settings"
      description="Loading your profile and workspace defaults"
      variant="settings"
    />
  );
}
