import { Suspense } from "react";
import VaultDetail from "@/components/earn/VaultDetail";
import { EarnDetailPageSkeleton } from "@/components/layout/PageSkeletons";

// The page reads its market from the URL (useSearchParams), which static export needs inside Suspense.
export default function Page() {
  return (
    <Suspense fallback={<EarnDetailPageSkeleton />}>
      <VaultDetail />
    </Suspense>
  );
}
