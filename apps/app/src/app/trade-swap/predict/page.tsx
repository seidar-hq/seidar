"use client";

import { useEffect } from "react";
import { PREDICT_ENABLED } from "@/lib/features";

export default function Page() {
  useEffect(() => {
    window.location.replace(PREDICT_ENABLED ? "/trade/predict" + window.location.search : "/trade/dex");
  }, []);
  return null;
}
