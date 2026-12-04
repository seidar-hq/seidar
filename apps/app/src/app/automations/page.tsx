"use client";

import { Suspense, useEffect } from "react";
import dynamic from "next/dynamic";
import { AutomationsPageSkeleton } from "@/components/layout/PageSkeletons";

// Automations are dev-only until the audited contracts are deployed (lib/features.ts). The env check
// is inline so production builds drop the import and never ship its code; there the URL goes to "/".
const Automations =
  process.env.NEXT_PUBLIC_ENABLE_AUTOMATIONS === "1"
    ? dynamic(() => import("@/components/automations/Automations"), { loading: () => <AutomationsPageSkeleton /> })
    : null;

function ToHome() {
  useEffect(() => {
    window.location.replace("/");
  }, []);
  return null;
}

export default function Page() {
  return <Suspense fallback={<AutomationsPageSkeleton />}>{Automations ? <Automations /> : <ToHome />}</Suspense>;
}
