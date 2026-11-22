"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import SwapLockedWidget from "@/components/swap/SwapLockedWidget";
import SwapWidget from "@/components/swap/SwapWidget";
import type { SwapToken } from "@/components/swap/TokenSelectDialog";
import ActivityTable from "@/components/transactions/ActivityTable";
import { useActivity } from "@/components/transactions/useActivity";
import { useWallet } from "@/wallet/WalletContext";
import PairChart from "./PairChart";
import Perps from "./Perps";
import Bridge from "@/components/bridge/Bridge";
import Predict from "@/components/predict/Predict";
import { MarketLocked } from "./TradeLocked";

function SwapHistory() {
  const { address } = useWallet();
  const act = useActivity(address ? [address] : [], "swaps");
  return (
    <Box
      sx={{
        p: "1.25rem",
        borderRadius: "1.5rem",
        backgroundColor: "surfaceBg.section",
        border: (t) => `0.0625rem solid ${t.palette.border.main1000}`,
      }}
    >
      <Typography variant="subtitle2" color="common.black" sx={{ mb: "1rem" }}>
        Swap history
      </Typography>
      <ActivityTable items={act.items.slice(0, 20)} loading={act.loading} multi={false} />
    </Box>
  );
}

function SwapTab() {
  const { isConnected } = useWallet();
  const [pair, setPair] = useState<{ from: SwapToken | null; to: SwapToken | null }>({ from: null, to: null });
  return (
    <Box
      sx={{
        backgroundColor: "transparent",
        display: "grid",
        gap: "1rem",
        // Same width as the action card on Portfolio (25rem).
        gridTemplateColumns: "1fr 25rem",
        alignItems: "start",
        "@media (max-width: 70rem)": { gridTemplateColumns: "1fr" },
      }}
    >
      <Box sx={{ minWidth: 0, display: "flex", flexDirection: "column", gap: "1rem" }}>
        {isConnected ? (
          <>
            <PairChart base={pair.from} quote={pair.to} />
            <SwapHistory />
          </>
        ) : (
          <MarketLocked />
        )}
      </Box>
      <Box sx={{ minWidth: 0, display: "flex", flexDirection: "column", gap: "1rem" }}>
        {isConnected ? <SwapWidget showInsights={false} onPairChange={(from, to) => setPair({ from, to })} /> : <SwapLockedWidget />}
      </Box>
    </Box>
  );
}

const tabOf = (path: string) =>
  path.startsWith("/trade/predict") || path.startsWith("/trade-swap/predict")
    ? "predict"
    : path.startsWith("/trade/perps") || path.startsWith("/trade-swap/perps")
      ? "perps"
      : path.startsWith("/trade/bridge") || path.startsWith("/trade-swap/bridge")
        ? "bridge"
        : "dex";

export default function TradeSwap() {
  const pathname = usePathname();
  const [active, setActive] = useState(() => tabOf(pathname));
  useEffect(() => setActive(tabOf(pathname)), [pathname]);
  return (
    <Box>{active === "predict" ? <Predict /> : active === "perps" ? <Perps /> : active === "bridge" ? <Bridge /> : <SwapTab />}</Box>
  );
}
