"use client";

// Someone else's profile: the Portfolio page's profile header and tabs, read-only and for one
// wallet. Overview, Positions, PnL and Activity are public; Watchlist stays private to its owner,
// and the owner-only sections (automations, alerts) are not shown.

import { useMemo, useState } from "react";
import Box from "@mui/material/Box";
import { styled } from "@mui/material/styles";
import { SectionCard, fadedBorder } from "@/components/common/SectionCard";
import { usePortfolio } from "@/portfolio/usePortfolio";
import AssetTables from "./AssetTables";
import PortfolioBalance from "./PortfolioBalance";
import PortfolioColumns from "./PortfolioColumns";
import ProfileHeader from "./ProfileHeader";
import ProfileTabs, { PANEL_HEIGHT, type ProfileTab } from "./ProfileTabs";
import { HistoryCard } from "@/components/transactions/Transactions";

const ProfileCard = styled(SectionCard)(({ theme }) => ({
  ...fadedBorder(theme),
  minHeight: PANEL_HEIGHT,
  [theme.breakpoints.down("sm")]: { minHeight: "auto" },
}));

const TAB_IN = {
  "@keyframes seidarPublicTabIn": { from: { opacity: 0, transform: "translateY(8px)" }, to: { opacity: 1, transform: "none" } },
  animation: "seidarPublicTabIn 450ms cubic-bezier(.22,.9,.3,1) both",
  "@media (prefers-reduced-motion: reduce)": { animation: "none" },
};

export default function PublicProfile({ address }: { address: string }) {
  const addresses = useMemo(() => [address], [address]);
  const portfolio = usePortfolio(addresses);
  const [tab, setTab] = useState<ProfileTab>("overview");

  return (
    <PortfolioColumns>
      <ProfileHeader portfolio={portfolio} publicAddress={address} />
      <Box sx={{ mt: { xs: "20px", sm: "3.5rem" } }}>
        <ProfileTabs tab={tab} onTab={setTab} publicView />
      </Box>
      {tab === "overview" ? (
        <Box key="overview" sx={TAB_IN}>
          <ProfileCard sx={{ mt: "1.25rem" }}>
            <PortfolioBalance portfolio={portfolio} />
          </ProfileCard>
        </Box>
      ) : tab === "positions" ? (
        <Box key="positions" sx={{ ...TAB_IN, mt: "0.25rem" }}>
          <AssetTables portfolio={portfolio} height={PANEL_HEIGHT} readOnly />
        </Box>
      ) : (
        <Box key="activity" sx={{ ...TAB_IN, mt: "0.25rem" }}>
          <HistoryCard height={PANEL_HEIGHT} addresses={addresses} />
        </Box>
      )}
    </PortfolioColumns>
  );
}
