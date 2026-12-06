"use client";

import Box from "@mui/material/Box";
import HeroCarousel from "./HeroCarousel";
import Ticker from "./Ticker";
import ExploreSidebar from "./ExploreSidebar";
import {
  EarnHighlight,
  EcosystemHighlight,
  PredictionsHighlight,
  TokensHighlight,
} from "./ExploreHighlights";

/**
 * Explore: editorial overview of Stellar markets — scrolling token ticker up top, then a two-column
 * layout pairing our rotating HeroCarousel and ranked live highlight lists (Tokens, Predictions,
 * Earn, Protocols & Perps) on the left with Stellar Pulse & Live Stellar News on the right.
 * All figures are live; nothing here needs a wallet.
 */
export default function Explore() {
  return (
    <Box sx={{ width: "100%", pb: "3rem" }}>
      <Ticker />
      <Box
        sx={{
          mt: "1rem",
          display: "grid",
          gridTemplateColumns: "minmax(12.5rem, 1fr) 25rem",
          gap: "1rem",
          alignItems: "start",
          "@media (max-width: 54.25rem)": { gridTemplateColumns: "1fr" },
        }}
      >
        <Box sx={{ minWidth: 0, display: "flex", flexDirection: "column", gap: "2rem" }}>
          <HeroCarousel />
          <TokensHighlight />
          <PredictionsHighlight />
          <EarnHighlight />
          <EcosystemHighlight />
        </Box>
        <ExploreSidebar />
      </Box>
    </Box>
  );
}
