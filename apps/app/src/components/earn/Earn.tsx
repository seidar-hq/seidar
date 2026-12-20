"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import Box from "@mui/material/Box";
import LendBorrow from "./LendBorrow";
import Pools from "./Pools";
import Vaults from "./Vaults";

type EarnTab = "lending&borrow" | "pools" | "vaults";

const tabFromPath = (path: string): EarnTab =>
  path.startsWith("/earn/pools") ? "pools" : path.startsWith("/earn/vaults") ? "vaults" : "lending&borrow";

export default function Earn() {
  const pathname = usePathname();
  const [tab, setTab] = useState<EarnTab>(() => tabFromPath(pathname));

  useEffect(() => {
    const next = tabFromPath(decodeURIComponent(pathname));
    setTab(next);
    try {
      localStorage.setItem("earnActiveTab", next);
    } catch {}
  }, [pathname]);

  if (tab === "vaults") {
    return (
      <Box sx={{ minHeight: "100vh" }}>
        <Vaults />
      </Box>
    );
  }

  if (tab === "pools") {
    return (
      <Box sx={{ minHeight: "100vh" }}>
        <Pools />
      </Box>
    );
  }

  return (
    <Box sx={{ minHeight: "100vh" }}>
      <LendBorrow />
    </Box>
  );
}
