"use client";

import { useEffect } from "react";

export default function Page() {
  useEffect(() => {
    window.location.replace("/trade/predict" + window.location.search);
  }, []);
  return null;
}
