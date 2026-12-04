"use client";

import { Suspense } from "react";
import dynamic from "next/dynamic";
import { AssetPageSkeleton } from "@/components/layout/PageSkeletons";

// The token page: its own page (not part of Home), reachable from any token name in the app.
// The token comes from ?token=CODE:ISSUER; useSearchParams needs Suspense.
const Asset = dynamic(() => import("@/components/asset/Asset"), { loading: () => <AssetPageSkeleton /> });

export default function Page() {
  return (
    <Suspense fallback={<AssetPageSkeleton />}>
      <Asset />
    </Suspense>
  );
}
