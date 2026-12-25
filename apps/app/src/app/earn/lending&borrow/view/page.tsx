import { Suspense } from "react";
import LendDetailShell from "@/components/earn/lending/LendDetailShell";
import { EarnDetailPageSkeleton } from "@/components/layout/PageSkeletons";

// The page reads its mode and pool/pair from the URL (useSearchParams), which static export needs inside Suspense.
export default function Page() {
  return (
    <Suspense fallback={<EarnDetailPageSkeleton />}>
      <LendDetailShell />
    </Suspense>
  );
}
