"use client";

import { useEffect } from "react";

export default function Page() {
  useEffect(() => {
    window.location.replace("/trade/dex" + window.location.search);
  }, []);
  return null;
}
