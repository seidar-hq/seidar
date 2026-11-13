"use client";

import { Suspense } from "react";
import dynamic from "next/dynamic";

// The token page: its own page (not part of Home), reachable from any token name in the app.
// The asset comes from ?asset=CODE:ISSUER; useSearchParams needs Suspense.
const Asset = dynamic(() => import("@/components/asset/Asset"));

export default function Page() {
  return (
    <Suspense fallback={null}>
      <Asset />
    </Suspense>
  );
}
