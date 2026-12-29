"use client";

import { useEffect, useState } from "react";
import Box from "@mui/material/Box";
import { styled } from "@mui/material/styles";
import { SectionCard, fadedBorder } from "@/components/common/SectionCard";
import { usePortfolio } from "@/portfolio/usePortfolio";
import { useWallet } from "@/wallet/WalletContext";
import AssetTables from "./AssetTables";
import PortfolioBalance from "./PortfolioBalance";
import PortfolioColumns from "./PortfolioColumns";
import PortfolioLocked from "./PortfolioLocked";
import ProfileHeader from "./ProfileHeader";
import ProfileTabs, { PANEL_HEIGHT, type ProfileTab } from "./ProfileTabs";
import Watchlist from "./watchlist/Watchlist";
import { HistoryCard } from "@/components/transactions/Transactions";
import WalletTableLocked from "./WalletTableLocked";

const PortfolioCard = styled(SectionCard)(({ theme }) => ({
  ...fadedBorder(theme),
  minHeight: PANEL_HEIGHT,
  [theme.breakpoints.down("sm")]: { minHeight: "auto" },
}));

const TAB_IN = {
  "@keyframes seidarTabIn": { from: { opacity: 0, transform: "translateY(8px)" }, to: { opacity: 1, transform: "none" } },
  animation: "seidarTabIn 450ms cubic-bezier(.22,.9,.3,1) both",
  "@media (prefers-reduced-motion: reduce)": { animation: "none" },
};

const TAB_KEY = "seidar:portfolio:tab";

const TABS_ALL: ProfileTab[] = ["overview", "positions", "activity", "watchlist"];

function ConnectedPortfolio() {
  const portfolio = usePortfolio();
  const [tab, setTab] = useState<ProfileTab>("overview");
  useEffect(() => {
    try {
      // A link like /portfolio?tab=activity (the old History page sends people here) wins over the last visit.
      const q = new URLSearchParams(window.location.search);
      const linked = q.get("tab") as ProfileTab | null;
      if (linked && TABS_ALL.includes(linked)) {
        setTab(linked);
        sessionStorage.setItem(TAB_KEY, linked);
        return;
      }
      const t = sessionStorage.getItem(TAB_KEY) as ProfileTab | null;
      if (t && TABS_ALL.includes(t)) setTab(t);
    } catch {
      /* default */
    }
  }, []);
  const pick = (t: ProfileTab) => {
    setTab(t);
    try {
      sessionStorage.setItem(TAB_KEY, t);
    } catch {
      /* this visit only */
    }
  };
  return (
    <>
      <ProfileHeader portfolio={portfolio} />
      <Box sx={{ mt: { xs: "20px", sm: "3.5rem" } }}>
        <ProfileTabs tab={tab} onTab={pick} />
      </Box>
      {tab === "overview" ? (
        <Box key="overview" sx={TAB_IN}>
          <PortfolioCard sx={{ mt: "1.25rem" }}>
            <PortfolioBalance portfolio={portfolio} />
          </PortfolioCard>
        </Box>
      ) : tab === "watchlist" ? (
        <Box key="watchlist" sx={TAB_IN}>
          <Watchlist height={PANEL_HEIGHT} />
        </Box>
      ) : tab === "activity" ? (
        // Swaps, transfers and protocol activity (what the History page used to show).
        <Box key="activity" sx={{ ...TAB_IN, mt: "0.25rem" }}>
          <HistoryCard height={PANEL_HEIGHT} />
        </Box>
      ) : (
        // Every holding and position (All / Assets / Supplied / Borrowed / Vaults / Perps).
        <Box key="positions" sx={{ ...TAB_IN, mt: "0.25rem" }}>
          <AssetTables portfolio={portfolio} height={PANEL_HEIGHT} />
        </Box>
      )}
    </>
  );
}

export default function Portfolio() {
  const { isConnected, signedIn } = useWallet();
  const unlocked = isConnected && signedIn;

  return (
    <PortfolioColumns actionsEnabled={unlocked}>
      {unlocked ? (
        <ConnectedPortfolio />
      ) : (
        <>
          <PortfolioLocked />
          <WalletTableLocked />
        </>
      )}
    </PortfolioColumns>
  );
}
