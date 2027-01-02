"use client";

import { useState } from "react";
import Box from "@mui/material/Box";
import { EarnDetailMobileBar } from "@/components/earn/EarnMobileChrome";
import { useWallet } from "@/wallet/WalletContext";
import OrderEntry, { type PerpsSide } from "./perps/OrderEntry";
import PerpsTables, { AccountCard } from "./perps/PerpsAccount";
import PerpsChart from "./perps/PerpsChart";
import { usePerpsAccounts, usePerpsMarket, usePerpsMarkets, zenexAcctKey } from "./perps/usePerps";

// Zenex perps (XLM/USD, settled in USDC): live chart, order entry, account and history.
export default function Perps() {
  const { activeWallet } = useWallet();
  const [selectedMarketId, setSelectedMarketId] = useState<string | null>(null);
  const [side, setSide] = useState<PerpsSide>("long");
  const [mobileOrderOpen, setMobileOrderOpen] = useState(false);
  const { markets, loading: marketsLoading } = usePerpsMarkets();
  const { market } = usePerpsMarket(selectedMarketId);
  const me = activeWallet?.address ?? null;
  const { byAddress, loading } = usePerpsAccounts(me ? [me] : [], selectedMarketId);
  const account = me ? (byAddress[zenexAcctKey(me, selectedMarketId)] ?? null) : null;
  const acct = account?.ok ? account : null;
  const marketId = selectedMarketId ?? market?.market.id ?? null;
  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "1rem", pb: { xs: "6rem", md: 0 } }}>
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
          <Box sx={{ display: { xs: "none", md: "block" } }}>
            <OrderEntry
              market={market}
              marketId={marketId}
              account={acct}
              side={side}
              onSideChange={setSide}
            />
          </Box>
          <AccountCard account={acct} marketId={marketId} loading={!!me && loading} />
        </Box>
      </Box>
      <PerpsTables account={acct} market={market} marketId={marketId} loading={!!me && loading} />

      {/* Mobile floating bottom Search + Long / Short bar (matching Token / Vault / Pool / Lending detail pages) */}
      <EarnDetailMobileBar
        primaryLabel="Long"
        secondaryLabel="Short"
        onPrimary={() => {
          setSide("long");
          setMobileOrderOpen(true);
        }}
        onSecondary={() => {
          setSide("short");
          setMobileOrderOpen(true);
        }}
        sheetOpen={mobileOrderOpen}
        onCloseSheet={() => setMobileOrderOpen(false)}
      >
        {mobileOrderOpen && (
          <OrderEntry
            market={market}
            marketId={marketId}
            account={acct}
            side={side}
            onSideChange={setSide}
          />
        )}
      </EarnDetailMobileBar>
    </Box>
  );
}
