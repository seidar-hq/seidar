"use client";

import { useState } from "react";
import Box from "@mui/material/Box";
import { useWallet } from "@/wallet/WalletContext";
import { PerpsLocked } from "./TradeLocked";
import OrderEntry from "./perps/OrderEntry";
import PerpsTables, { AccountCard } from "./perps/PerpsAccount";
import PerpsChart from "./perps/PerpsChart";
import { usePerpsAccounts, usePerpsMarket, usePerpsMarkets, zenexAcctKey } from "./perps/usePerps";

// Zenex perps (XLM/USD, settled in USDC): live chart, order entry, account and history.
// Without a wallet the page shows the locked layout instead.
export default function Perps() {
  const { isConnected } = useWallet();
  return isConnected ? <PerpsTrading /> : <PerpsLocked />;
}

function PerpsTrading() {
  const { activeWallet } = useWallet();
  const [selectedMarketId, setSelectedMarketId] = useState<string | null>(null);
  const { markets, loading: marketsLoading } = usePerpsMarkets();
  const { market } = usePerpsMarket(selectedMarketId);
  const me = activeWallet?.address ?? null;
  const { byAddress, loading } = usePerpsAccounts(me ? [me] : [], selectedMarketId);
  const account = me ? (byAddress[zenexAcctKey(me, selectedMarketId)] ?? null) : null;
  const acct = account?.ok ? account : null;
  const marketId = selectedMarketId ?? market?.market.id ?? null;
  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
      <Box
        sx={{
          display: "grid",
          gap: "1rem",
          gridTemplateColumns: "minmax(0, 1fr) 27.375rem",
          "@media (max-width: 75rem)": { gridTemplateColumns: "minmax(0, 1fr)" },
        }}
      >
        <Box sx={{ minWidth: 0, display: "flex", flexDirection: "column", gap: "1rem" }}>
          <PerpsChart
            market={market}
            markets={markets}
            marketsLoading={marketsLoading}
            selectedMarketId={selectedMarketId}
            onSelectMarket={setSelectedMarketId}
          />
        </Box>
        <Box sx={{ minWidth: 0, display: "flex", flexDirection: "column", gap: "1rem" }}>
          <OrderEntry market={market} marketId={marketId} account={acct} />
          <AccountCard account={acct} marketId={marketId} loading={!!me && loading} />
        </Box>
      </Box>
      <PerpsTables account={acct} market={market} marketId={marketId} loading={!!me && loading} />
    </Box>
  );
}
