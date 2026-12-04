"use client";

import { useEffect } from "react";
import dynamic from "next/dynamic";
import { ExplorePageSkeleton } from "@/components/layout/PageSkeletons";

// Explore is on trial (lib/features.ts): with it off it isn't built at all and the URL goes to "/".
const Explore =
  process.env.NEXT_PUBLIC_ENABLE_EXPLORE === "1"
    ? dynamic(() => import("@/components/explore/Explore"), { loading: () => <ExplorePageSkeleton /> })
    : null;

function ToHome() {
  useEffect(() => {
    window.location.replace("/");
  }, []);
  return null;
}

export default function Page() {
  return Explore ? <Explore /> : <ToHome />;
}
