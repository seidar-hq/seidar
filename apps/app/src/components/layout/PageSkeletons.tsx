"use client";

import { usePathname } from "next/navigation";
import Box from "@mui/material/Box";
import type { SxProps, Theme } from "@mui/material/styles";
import Skeleton from "@/components/common/Skeleton";
import { PREDICT_CATEGORIES, categoryFromPathname, isHubCategory } from "@/components/predict/predictCategories";
import {
  CryptoHubSkeleton,
  MarketCardSkeleton,
  PredictPositionsCardSkeleton,
  SpotlightHeroSkeleton,
} from "@/components/predict/PredictSkeletons";

function SkeletonCard({ children, sx }: { children?: React.ReactNode; sx?: SxProps<Theme> }) {
  return (
    <Box
      className="seidar-card"
      sx={[
        {
          backgroundColor: "surfaceBg.section",
          border: "0.0625rem solid",
          borderColor: "border.main1000",
          borderRadius: "24px",
          p: "1.25rem",
          display: "flex",
          flexDirection: "column",
          gap: "1rem",
          minWidth: 0,
        },
        ...(Array.isArray(sx) ? sx : sx ? [sx] : []),
      ]}
    >
      {children}
    </Box>
  );
}

/** Matches Portfolio / PublicProfile 2-column layout (header + tabs + chart card | swap + news). */
export function PortfolioPageSkeleton() {
  return (
    <Box
      aria-label="Loading portfolio"
      sx={{
        minHeight: "100vh",
        display: "grid",
        gap: "1rem",
        alignItems: "start",
        gridTemplateColumns: "minmax(12.5rem, 1fr) 25rem",
        "@media (max-width: 54.25rem)": { gridTemplateColumns: "1fr" },
      }}
    >
      <Box sx={{ minWidth: 0, display: "flex", flexDirection: "column" }}>
        {/* ProfileHeader skeleton */}
        <Box
          sx={{
            display: "flex",
            alignItems: { xs: "flex-start", sm: "center" },
            justifyContent: "space-between",
            flexDirection: { xs: "column", sm: "row" },
            flexWrap: "wrap",
            gap: "1rem",
            px: { xs: "0.25rem", sm: "1rem" },
          }}
        >
          <Box sx={{ display: "flex", alignItems: "center", gap: "1rem" }}>
            <Skeleton variant="circular" width="4.75rem" height="4.75rem" sx={{ flexShrink: 0 }} />
            <Box sx={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
              <Skeleton variant="rounded" width="8.5rem" height="1.5rem" />
              <Skeleton variant="rounded" width="6.5rem" height="1rem" />
            </Box>
          </Box>
          <Box sx={{ display: "flex", alignItems: "center", gap: "1.5rem" }}>
            {[0, 1, 2].map((i) => (
              <Box key={i} sx={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "0.35rem" }}>
                <Skeleton variant="rounded" width="4.25rem" height="1.35rem" />
                <Skeleton variant="rounded" width="3.5rem" height="0.8rem" />
              </Box>
            ))}
          </Box>
        </Box>

        {/* ProfileTabs skeleton */}
        <Box
          sx={{
            mt: { xs: "2rem", sm: "3.5rem" },
            display: "flex",
            gap: { xs: "1.25rem", sm: "1.75rem" },
            pb: "0.75rem",
            borderBottom: "0.0625rem solid",
            borderColor: "border.main1000",
          }}
        >
          <Skeleton variant="rounded" width="4.5rem" height="1.35rem" />
          <Skeleton variant="rounded" width="4.75rem" height="1.35rem" />
          <Skeleton variant="rounded" width="4rem" height="1.35rem" />
          <Skeleton variant="rounded" width="4.75rem" height="1.35rem" />
        </Box>

        {/* PortfolioBalance card skeleton (matches PANEL_HEIGHT 38.5rem) */}
        <SkeletonCard sx={{ mt: "1.25rem", minHeight: { xs: "28rem", sm: "38.5rem" }, justifyContent: "space-between" }}>
          <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "1rem" }}>
            <Box sx={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
              <Skeleton variant="rounded" width="11rem" height="2.25rem" />
              <Skeleton variant="rounded" width="7.5rem" height="1rem" />
            </Box>
            <Skeleton variant="rounded" width="14rem" height="2.25rem" sx={{ borderRadius: "999rem", maxWidth: "100%" }} />
          </Box>
          <Skeleton variant="rounded" width="100%" height="20rem" sx={{ borderRadius: "0.75rem" }} />
          <Box sx={{ display: "flex", gap: "0.5rem" }}>
            {[0, 1, 2, 3, 4].map((i) => (
              <Skeleton key={i} variant="rounded" width="3rem" height="1.75rem" sx={{ borderRadius: "999rem" }} />
            ))}
          </Box>
        </SkeletonCard>
      </Box>

      {/* Right column: SwapWidget + News */}
      <Box sx={{ minWidth: 0, display: "flex", flexDirection: "column", gap: "1rem" }}>
        <SkeletonCard sx={{ minHeight: "38.5rem", p: "1rem", justifyContent: "space-between" }}>
          <Skeleton variant="rounded" height="2.5rem" sx={{ borderRadius: "999rem" }} />
          <Box sx={{ display: "flex", gap: "1.25rem", px: "0.25rem" }}>
            <Skeleton variant="rounded" width="3.75rem" height="1.35rem" />
            <Skeleton variant="rounded" width="3rem" height="1.35rem" />
            <Skeleton variant="rounded" width="2.75rem" height="1.35rem" />
          </Box>
          <Skeleton variant="rounded" height="9.25rem" sx={{ borderRadius: "18px" }} />
          <Skeleton variant="rounded" height="9.25rem" sx={{ borderRadius: "18px" }} />
          <Box sx={{ display: "flex", justifyContent: "space-between" }}>
            <Skeleton variant="rounded" width="5.5rem" height="1rem" />
            <Skeleton variant="rounded" width="2.5rem" height="1rem" />
          </Box>
          <Skeleton variant="rounded" height="3rem" sx={{ borderRadius: "999rem" }} />
        </SkeletonCard>
        <SkeletonCard sx={{ p: "1rem" }}>
          <Skeleton variant="rounded" width="4.5rem" height="1.25rem" />
          {[0, 1, 2, 3].map((i) => (
            <Box key={i} sx={{ display: "flex", flexDirection: "column", gap: "0.4rem" }}>
              <Skeleton variant="rounded" width="6rem" height="0.75rem" />
              <Skeleton variant="rounded" width="95%" height="1rem" />
            </Box>
          ))}
        </SkeletonCard>
      </Box>
    </Box>
  );
}

/** Matches /explore layout: Hero card + Browse directory bar + 3 Benchmark rate cards + Opportunities strip + 2 Leaderboards + Stellar Markets table. */
export function ExplorePageSkeleton() {
  return (
    <Box aria-label="Loading explore" sx={{ width: "100%", pb: "3rem", display: "flex", flexDirection: "column", gap: "16px" }}>
      {/* 1. Full-width Hero card */}
      <SkeletonCard sx={{ borderRadius: "28px", p: { xs: "24px 20px", md: "38px 36px 28px" }, gap: "24px" }}>
        <Box
          sx={{
            display: "flex",
            alignItems: { xs: "flex-start", md: "flex-end" },
            justifyContent: "space-between",
            flexDirection: { xs: "column", md: "row" },
            gap: "20px",
          }}
        >
          <Box sx={{ display: "flex", flexDirection: "column", gap: "10px", width: "100%", maxWidth: "560px" }}>
            <Skeleton variant="rounded" width="92%" height="2.75rem" />
            <Skeleton variant="rounded" width="68%" height="2.75rem" />
          </Box>
          <Skeleton variant="rounded" width="150px" height="44px" sx={{ borderRadius: "9999px", flexShrink: 0 }} />
        </Box>

        {/* 3-col DISCOVER / UNDERSTAND / ACT */}
        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(3, minmax(0, 1fr))" }, gap: "16px" }}>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} variant="rounded" height="6.25rem" sx={{ borderRadius: "16px" }} />
          ))}
        </Box>

        {/* Bottom live proof row: protocol circles + 4 metrics */}
        <Box
          sx={{
            pt: "20px",
            borderTop: "1px solid rgba(255,255,255,0.07)",
            display: "grid",
            gridTemplateColumns: { xs: "1fr", lg: "1.15fr 1fr" },
            gap: "20px",
            alignItems: "center",
          }}
        >
          <Box sx={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            <Skeleton variant="rounded" width="16rem" height="1.15rem" sx={{ maxWidth: "100%" }} />
            <Box sx={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              {Array.from({ length: 10 }).map((_, i) => (
                <Skeleton key={i} variant="circular" width="30px" height="30px" />
              ))}
            </Box>
          </Box>
          <Box sx={{ display: "grid", gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", sm: "repeat(4, minmax(0, 1fr))" }, gap: "10px" }}>
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} variant="rounded" height="3.75rem" sx={{ borderRadius: "14px" }} />
            ))}
          </Box>
        </Box>
      </SkeletonCard>

      {/* 2. Browse directory bar (Asset types | Exposure | Directories) */}
      <SkeletonCard sx={{ p: 0, gap: 0, display: "grid", gridTemplateColumns: { xs: "1fr", lg: "1.65fr 1.1fr 0.8fr" } }}>
        <Box sx={{ p: "16px 18px", borderRight: { lg: "1px solid rgba(255,255,255,0.07)" }, borderBottom: { xs: "1px solid rgba(255,255,255,0.07)", lg: "none" } }}>
          <Skeleton variant="rounded" width="5rem" height="0.85rem" sx={{ mb: "10px" }} />
          <Box sx={{ display: "grid", gridTemplateColumns: { xs: "repeat(2, 1fr)", sm: "repeat(3, 1fr)" }, gap: "8px" }}>
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <Skeleton key={i} variant="rounded" height="2.4rem" sx={{ borderRadius: "12px" }} />
            ))}
          </Box>
        </Box>
        <Box sx={{ p: "16px 18px", borderRight: { lg: "1px solid rgba(255,255,255,0.07)" }, borderBottom: { xs: "1px solid rgba(255,255,255,0.07)", lg: "none" } }}>
          <Skeleton variant="rounded" width="4.5rem" height="0.85rem" sx={{ mb: "10px" }} />
          <Box sx={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: "8px" }}>
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} variant="rounded" height="2.4rem" sx={{ borderRadius: "12px" }} />
            ))}
          </Box>
        </Box>
        <Box sx={{ p: "16px 18px" }}>
          <Skeleton variant="rounded" width="5rem" height="0.85rem" sx={{ mb: "10px" }} />
          <Box sx={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            <Skeleton variant="rounded" height="2.4rem" sx={{ borderRadius: "12px" }} />
            <Skeleton variant="rounded" height="2.4rem" sx={{ borderRadius: "12px" }} />
          </Box>
        </Box>
      </SkeletonCard>

      {/* 3. Three Benchmark Rate Cards */}
      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(3, minmax(0, 1fr))" }, gap: "12px" }}>
        {[0, 1, 2].map((i) => (
          <SkeletonCard key={i} sx={{ borderRadius: "20px", p: "16px 18px", gap: "12px" }}>
            <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <Skeleton variant="rounded" width="7.5rem" height="1rem" />
              <Skeleton variant="rounded" width="4rem" height="1.5rem" />
            </Box>
            <Skeleton variant="rounded" width="100%" height="1.25rem" />
            <Skeleton variant="rounded" width="100%" height="0.625rem" sx={{ borderRadius: "9999px" }} />
          </SkeletonCard>
        ))}
      </Box>

      {/* 4. Trending / All opportunities horizontal strip */}
      <Box sx={{ display: "flex", flexDirection: "column", gap: "14px", mt: "4px" }}>
        <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px" }}>
          <Box sx={{ display: "flex", gap: "18px" }}>
            <Skeleton variant="rounded" width="6.5rem" height="1.75rem" />
            <Skeleton variant="rounded" width="9.5rem" height="1.75rem" />
          </Box>
          <Skeleton variant="rounded" width="8rem" height="2rem" sx={{ borderRadius: "9999px" }} />
        </Box>
        <Box sx={{ display: "flex", gap: "12px", overflow: "hidden" }}>
          {[0, 1, 2, 3].map((i) => (
            <SkeletonCard key={i} sx={{ flex: "0 0 272px", height: "204px", borderRadius: "20px", p: "16px", justifyContent: "space-between" }}>
              <Box sx={{ display: "flex", alignItems: "center", gap: "10px" }}>
                <Skeleton variant="circular" width="36px" height="36px" />
                <Box sx={{ flex: 1, display: "flex", flexDirection: "column", gap: "6px" }}>
                  <Skeleton variant="rounded" width="70%" height="1rem" />
                  <Skeleton variant="rounded" width="45%" height="0.8rem" />
                </Box>
              </Box>
              <Skeleton variant="rounded" width="55%" height="2rem" />
              <Skeleton variant="rounded" width="100%" height="2.25rem" sx={{ borderRadius: "10px" }} />
            </SkeletonCard>
          ))}
        </Box>
      </Box>

      {/* 5. Two Ranked Leaderboards */}
      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", xl: "repeat(2, minmax(0, 1fr))" }, gap: "16px" }}>
        {[0, 1].map((col) => (
          <SkeletonCard key={col} sx={{ p: { xs: "16px", sm: "22px" }, gap: "12px" }}>
            <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <Box sx={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                <Skeleton variant="rounded" width="10rem" height="1.35rem" />
                <Skeleton variant="rounded" width="14rem" height="0.85rem" />
              </Box>
              <Skeleton variant="rounded" width="5rem" height="2rem" sx={{ borderRadius: "9999px" }} />
            </Box>
            {[0, 1, 2, 3, 4].map((r) => (
              <Skeleton key={r} variant="rounded" height="3rem" sx={{ borderRadius: "10px" }} />
            ))}
          </SkeletonCard>
        ))}
      </Box>

      {/* 6. Live Stellar Markets table */}
      <SkeletonCard sx={{ p: { xs: "16px", sm: "22px" }, gap: "12px" }}>
        <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <Box sx={{ display: "flex", flexDirection: "column", gap: "6px" }}>
            <Skeleton variant="rounded" width="9rem" height="1.35rem" />
            <Skeleton variant="rounded" width="16rem" height="0.85rem" sx={{ maxWidth: "100%" }} />
          </Box>
          <Skeleton variant="rounded" width="6.5rem" height="2rem" sx={{ borderRadius: "9999px" }} />
        </Box>
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <Skeleton key={i} variant="rounded" height="2.75rem" sx={{ borderRadius: "10px" }} />
        ))}
      </SkeletonCard>
    </Box>
  );
}

/** Matches /trade and /trade/dex 2-column layout (PairChart + SwapHistory | SwapWidget). */
export function TradeSwapPageSkeleton() {
  return (
    <Box
      aria-label="Loading swap"
      sx={{
        display: "grid",
        gap: "1rem",
        gridTemplateColumns: "1fr 25rem",
        alignItems: "start",
        "@media (max-width: 70rem)": { gridTemplateColumns: "1fr" },
      }}
    >
      <Box sx={{ minWidth: 0, display: "flex", flexDirection: "column", gap: "1rem" }}>
        {/* PairChart card: pair header strip + TradingView canvas */}
        <SkeletonCard sx={{ p: 0, gap: 0, overflow: "hidden" }}>
          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "0.75rem",
              px: "1.25rem",
              py: "0.9375rem",
              borderBottom: "0.0625rem solid",
              borderColor: "border.main1000",
            }}
          >
            <Box sx={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
              <Box sx={{ display: "flex" }}>
                <Skeleton variant="circular" width="2.25rem" height="2.25rem" />
                <Skeleton variant="circular" width="2.25rem" height="2.25rem" sx={{ ml: "-0.5rem" }} />
              </Box>
              <Skeleton variant="rounded" width="6.5rem" height="1.25rem" />
              <Skeleton variant="rounded" width="4.75rem" height="1.25rem" />
              <Skeleton variant="rounded" width="3.5rem" height="1rem" />
            </Box>
          </Box>
          <Box sx={{ p: "1rem" }}>
            <Skeleton variant="rounded" width="100%" height="28rem" sx={{ height: { xs: "24rem", md: "34rem" }, borderRadius: "0.75rem" }} />
          </Box>
        </SkeletonCard>

        {/* SwapHistory card */}
        <SkeletonCard sx={{ p: "1.25rem" }}>
          <Skeleton variant="rounded" width="7.5rem" height="1.25rem" />
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} variant="rounded" height="2.75rem" sx={{ borderRadius: "0.625rem" }} />
          ))}
        </SkeletonCard>
      </Box>

      {/* SwapWidget card */}
      <SkeletonCard sx={{ minHeight: "38.5rem", p: "1rem", justifyContent: "space-between" }}>
        <Skeleton variant="rounded" height="2.5rem" sx={{ borderRadius: "999rem" }} />
        <Box sx={{ display: "flex", gap: "1.25rem", px: "0.25rem" }}>
          <Skeleton variant="rounded" width="3.75rem" height="1.35rem" />
          <Skeleton variant="rounded" width="3rem" height="1.35rem" />
          <Skeleton variant="rounded" width="2.75rem" height="1.35rem" />
        </Box>
        <Skeleton variant="rounded" height="9.25rem" sx={{ borderRadius: "18px" }} />
        <Skeleton variant="rounded" height="9.25rem" sx={{ borderRadius: "18px" }} />
        <Box sx={{ display: "flex", justifyContent: "space-between" }}>
          <Skeleton variant="rounded" width="5.5rem" height="1rem" />
          <Skeleton variant="rounded" width="2.5rem" height="1rem" />
        </Box>
        <Skeleton variant="rounded" height="3rem" sx={{ borderRadius: "999rem" }} />
      </SkeletonCard>
    </Box>
  );
}

/** Matches /trade/bridge 2-column layout (Bridge Aggregator card | Transaction Summary card). */
export function TradeBridgePageSkeleton() {
  return (
    <Box
      aria-label="Loading bridge"
      sx={{
        display: "grid",
        gap: "1rem",
        gridTemplateColumns: "1fr 28.5625rem",
        mt: "0.4rem",
        alignItems: "stretch",
        "@media (max-width: 75rem)": { gridTemplateColumns: "1fr" },
      }}
    >
      <SkeletonCard sx={{ p: { xs: "1rem", sm: "1.5rem" }, gap: "1.5rem" }}>
        <Box sx={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
          <Skeleton variant="rounded" width="11rem" height="1.75rem" />
          <Skeleton variant="rounded" width="30rem" height="1rem" sx={{ maxWidth: "100%" }} />
        </Box>

        {/* Centered BridgeForm (maxWidth 43.75rem) */}
        <Box
          sx={{
            mx: "auto",
            width: "100%",
            maxWidth: "43.75rem",
            display: "flex",
            flexDirection: "column",
            gap: "1rem",
          }}
        >
          {/* Direction header + To/From toggle */}
          <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.75rem", flexWrap: "wrap" }}>
            <Skeleton variant="rounded" width="9rem" height="1.35rem" />
            <Skeleton variant="rounded" width="11.5rem" height="2.25rem" sx={{ borderRadius: "999rem" }} />
          </Box>

          {/* Select Network row */}
          <Box sx={{ display: "flex", flexDirection: "column", gap: "0.625rem" }}>
            <Skeleton variant="rounded" width="7rem" height="1rem" />
            <Box sx={{ display: "flex", flexDirection: { xs: "column", sm: "row" }, alignItems: "center", gap: "0.625rem" }}>
              <Skeleton variant="rounded" width="100%" height="3rem" sx={{ borderRadius: "1.75rem", flex: 1 }} />
              <Skeleton variant="circular" width="2.25rem" height="2.25rem" sx={{ flexShrink: 0 }} />
              <Skeleton variant="rounded" width="100%" height="3rem" sx={{ borderRadius: "1.75rem", flex: 1 }} />
            </Box>
          </Box>

          {/* You send & You receive boxes */}
          <Skeleton variant="rounded" height="6.5rem" sx={{ borderRadius: "1rem" }} />
          <Skeleton variant="rounded" height="7.5rem" sx={{ borderRadius: "1rem" }} />

          {/* Address fields */}
          <Skeleton variant="rounded" height="4.75rem" sx={{ borderRadius: "1rem" }} />
          <Skeleton variant="rounded" height="4.75rem" sx={{ borderRadius: "1rem" }} />

          {/* Submit CTA */}
          <Skeleton variant="rounded" height="3rem" sx={{ borderRadius: "999rem" }} />
        </Box>
      </SkeletonCard>

      {/* Transaction Summary card */}
      <SkeletonCard sx={{ p: { xs: "1rem", sm: "1.5rem" }, gap: "1.25rem" }}>
        <Skeleton variant="rounded" width="11.5rem" height="1.5rem" />
        <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
          <Skeleton variant="circular" width="1.5rem" height="1.5rem" />
          <Skeleton variant="rounded" width="8.5rem" height="1.15rem" />
        </Box>
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <Box key={i} sx={{ display: "flex", justifyContent: "space-between", gap: "1rem" }}>
            <Skeleton variant="rounded" width="5.5rem" height="1rem" />
            <Skeleton variant="rounded" width="7rem" height="1rem" />
          </Box>
        ))}
        <Skeleton variant="rounded" width="90%" height="2.25rem" sx={{ mt: "0.25rem" }} />
      </SkeletonCard>
    </Box>
  );
}

/** Matches /trade/perps layout: top 2-col (PerpsChart | OrderEntry + AccountCard) + full-width bottom PerpsTables. */
export function TradePerpsPageSkeleton() {
  return (
    <Box aria-label="Loading perps" sx={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
      <Box
        sx={{
          display: "grid",
          gap: "1rem",
          gridTemplateColumns: "minmax(0, 1fr) 27.375rem",
          alignItems: "start",
          "@media (max-width: 75rem)": { gridTemplateColumns: "minmax(0, 1fr)" },
        }}
      >
        {/* Left: PerpsChart card */}
        <SkeletonCard sx={{ p: 0, gap: 0, overflow: "hidden" }}>
          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "1rem",
              flexWrap: "wrap",
              px: "1.25rem",
              py: "0.9375rem",
              borderBottom: "0.0625rem solid",
              borderColor: "border.main1000",
            }}
          >
            <Box sx={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
              <Skeleton variant="circular" width="2.25rem" height="2.25rem" />
              <Skeleton variant="rounded" width="7.5rem" height="1.5rem" />
              <Skeleton variant="rounded" width="5.5rem" height="1.5rem" />
            </Box>
            <Box sx={{ display: "flex", gap: "1.25rem", flexWrap: "wrap" }}>
              {[0, 1, 2, 3].map((i) => (
                <Box key={i} sx={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
                  <Skeleton variant="rounded" width="3.5rem" height="0.7rem" />
                  <Skeleton variant="rounded" width="4.25rem" height="0.95rem" />
                </Box>
              ))}
            </Box>
          </Box>
          <Box sx={{ p: "1rem" }}>
            <Skeleton variant="rounded" width="100%" height="34rem" sx={{ height: { xs: "24rem", md: "38rem" }, borderRadius: "0.75rem" }} />
          </Box>
        </SkeletonCard>

        {/* Right: OrderEntry + AccountCard */}
        <Box sx={{ minWidth: 0, display: "flex", flexDirection: "column", gap: "1rem" }}>
          <SkeletonCard sx={{ p: "1.25rem", gap: "1rem" }}>
            <Box sx={{ display: "flex", gap: "0.5rem" }}>
              <Skeleton variant="rounded" width="5rem" height="2.25rem" sx={{ borderRadius: "999rem" }} />
              <Skeleton variant="rounded" width="5rem" height="2.25rem" sx={{ borderRadius: "999rem" }} />
            </Box>
            <Box sx={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "0.75rem" }}>
              <Skeleton variant="rounded" height="1.75rem" />
              <Skeleton variant="rounded" height="1.75rem" />
              <Skeleton variant="rounded" height="1.75rem" />
            </Box>
            <Skeleton variant="rounded" height="6.5rem" sx={{ borderRadius: "18px" }} />
            <Box sx={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
              <Box sx={{ display: "flex", justifyContent: "space-between" }}>
                <Skeleton variant="rounded" width="4.5rem" height="1rem" />
                <Skeleton variant="rounded" width="4.5rem" height="1.75rem" sx={{ borderRadius: "999rem" }} />
              </Box>
              <Skeleton variant="rounded" height="0.5rem" sx={{ borderRadius: "999rem" }} />
            </Box>
            {[0, 1, 2, 3].map((i) => (
              <Box key={i} sx={{ display: "flex", justifyContent: "space-between" }}>
                <Skeleton variant="rounded" width="7rem" height="0.9rem" />
                <Skeleton variant="rounded" width="4.5rem" height="0.9rem" />
              </Box>
            ))}
            <Skeleton variant="rounded" height="3.25rem" sx={{ borderRadius: "999rem" }} />
          </SkeletonCard>

          <SkeletonCard sx={{ p: "1.25rem", gap: "0.875rem" }}>
            <Skeleton variant="rounded" width="5.5rem" height="1.35rem" />
            {[0, 1, 2, 3, 4].map((i) => (
              <Box key={i} sx={{ display: "flex", justifyContent: "space-between" }}>
                <Skeleton variant="rounded" width="6.5rem" height="0.9rem" />
                <Skeleton variant="rounded" width="4.5rem" height="0.9rem" />
              </Box>
            ))}
          </SkeletonCard>
        </Box>
      </Box>

      {/* Bottom full-width PerpsTables card */}
      <SkeletonCard sx={{ p: "1.25rem", minHeight: { xs: "24rem", md: "26rem" } }}>
        <Box sx={{ display: "flex", gap: "0.5rem", overflow: "hidden" }}>
          {["5.5rem", "6.5rem", "7rem", "4.5rem", "4.5rem"].map((w, i) => (
            <Skeleton key={i} variant="rounded" width={w} height="2.25rem" sx={{ borderRadius: "999rem", flexShrink: 0 }} />
          ))}
        </Box>
        {[0, 1, 2, 3, 4].map((i) => (
          <Skeleton key={i} variant="rounded" height="2.75rem" sx={{ borderRadius: "0.625rem" }} />
        ))}
      </SkeletonCard>
    </Box>
  );
}

/** Matches /trade/predict and /trade/predict/[category] layout dynamically (Crypto hub vs Standard Spotlight + Grid). */
export function PredictPageSkeleton({ pathname }: { pathname?: string }) {
  const currentPathname = usePathname();
  const activePath = pathname ?? currentPathname ?? "/trade/predict";
  const category = categoryFromPathname(activePath);

  return (
    <Box aria-label="Loading predict" sx={{ display: "flex", flexDirection: "column", gap: "1.25rem", pb: "3rem" }}>
      {/* Dynamic Category Bar Skeleton derived directly from PREDICT_CATEGORIES */}
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          gap: { xs: "1.125rem", sm: "1.5rem" },
          borderBottom: "0.0625rem solid rgba(255,255,255,0.07)",
          height: "3.25rem",
          pt: "0.25rem",
          overflow: "hidden",
        }}
      >
        {PREDICT_CATEGORIES.map((c) => (
          <Box key={c.id} sx={{ display: "inline-flex", alignItems: "center", gap: { xs: "1.125rem", sm: "1.5rem" }, flexShrink: 0 }}>
            <Skeleton
              variant="rounded"
              width={`${Math.max(2.5, c.label.length * 0.52).toFixed(2)}rem`}
              height="1.25rem"
            />
            {c.dividerAfter && (
              <Box
                sx={{
                  width: "0.0625rem",
                  height: "1.125rem",
                  backgroundColor: "rgba(255,255,255,0.16)",
                  flexShrink: 0,
                }}
              />
            )}
          </Box>
        ))}
      </Box>

      {category === "crypto" || category === "sports" || isHubCategory(category) ? (
        <CryptoHubSkeleton />
      ) : (
        <>
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: { xs: "1fr", lg: "minmax(0, 1fr) 23.5rem" },
              gap: "1rem",
              alignItems: "start",
            }}
          >
            <SpotlightHeroSkeleton />
            <PredictPositionsCardSkeleton />
          </Box>

          <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(18.5rem, 1fr))", gap: "0.875rem" }}>
            {Array.from({ length: 8 }).map((_, i) => (
              <MarketCardSkeleton key={i} />
            ))}
          </Box>
        </>
      )}
    </Box>
  );
}

/** Matches /earn, /earn/vaults, /earn/pools, /earn/lending&borrow index layout (open hero + metric tiles | lg-only Top 5 card + full-width directory card). */
export function EarnPageSkeleton() {
  return (
    <Box
      aria-label="Loading earn"
      sx={{
        display: "flex",
        flexDirection: "column",
        gap: "12px",
        width: "100%",
        pb: { xs: "5.5rem", sm: "2rem" },
      }}
    >
      {/* Top Row: Left Hero + Metric Tiles | Right Top-5 Card (lg+) */}
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr", lg: "minmax(0, 1fr) 23.5rem" },
          gap: "12px",
          alignItems: "stretch",
        }}
      >
        {/* Left Main Column: unboxed Hero + Mobile 2-col strip / Desktop 2-tile chart row */}
        <Box sx={{ display: "flex", flexDirection: "column", gap: "16px", minWidth: 0 }}>
          {/* Unboxed Hero Header */}
          <Box
            sx={{
              px: "4px",
              pt: "2px",
              display: "grid",
              gridTemplateColumns: { xs: "minmax(0, 1fr)", sm: "auto minmax(0, 1fr)" },
              gridTemplateAreas: {
                xs: '"icon" "title" "subrow"',
                sm: '"icon title" "icon subrow"',
              },
              columnGap: { xs: "12px", sm: "16px" },
              rowGap: { xs: "10px", sm: "6px" },
              alignItems: "center",
            }}
          >
            <Skeleton variant="circular" width="72px" height="72px" sx={{ gridArea: "icon", flexShrink: 0 }} />
            <Skeleton
              variant="rounded"
              width="12.5rem"
              height="32px"
              sx={{ gridArea: "title", height: { xs: "28px", sm: "34px" }, maxWidth: "100%" }}
            />
            <Box sx={{ gridArea: "subrow", display: "flex", flexWrap: "wrap", alignItems: "center", gap: "6px" }}>
              <Skeleton variant="rounded" width="6.5rem" height="24px" sx={{ borderRadius: "9999px" }} />
              <Skeleton variant="rounded" width="5rem" height="18px" />
              <Skeleton variant="rounded" width="6rem" height="24px" sx={{ borderRadius: "9999px" }} />
              <Skeleton variant="rounded" width="5.5rem" height="24px" sx={{ borderRadius: "9999px" }} />
            </Box>
          </Box>

          {/* Mobile compact 2-card metric strip (xs only) */}
          <Box
            sx={{
              display: { xs: "grid", sm: "none" },
              gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
              gap: "8px",
            }}
          >
            {[0, 1].map((i) => (
              <SkeletonCard key={i} sx={{ borderRadius: "20px", p: "12px 14px", gap: "8px" }}>
                <Skeleton variant="rounded" width="5rem" height="14px" />
                <Skeleton variant="rounded" width="4.5rem" height="22px" />
                <Skeleton variant="rounded" width="100%" height="26px" sx={{ borderRadius: "8px" }} />
              </SkeletonCard>
            ))}
          </Box>

          {/* Desktop 2-tile row: Tracked TVL (2.35fr) + Weighted APY (1fr) */}
          <Box
            sx={{
              flex: 1,
              display: { xs: "none", sm: "grid" },
              gridTemplateColumns: "minmax(0, 2.35fr) minmax(14rem, 1fr)",
              gap: "8px",
              alignItems: "stretch",
            }}
          >
            <SkeletonCard sx={{ borderRadius: "20px", p: "16px 18px", minHeight: "14rem", justifyContent: "space-between" }}>
              <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                <Box sx={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                  <Skeleton variant="rounded" width="5.5rem" height="14px" />
                  <Skeleton variant="rounded" width="7rem" height="26px" />
                </Box>
                <Skeleton variant="rounded" width="7.5rem" height="24px" sx={{ borderRadius: "9999px" }} />
              </Box>
              <Skeleton variant="rounded" width="100%" height="7.5rem" sx={{ borderRadius: "10px" }} />
            </SkeletonCard>

            <SkeletonCard sx={{ borderRadius: "20px", p: "16px 18px", minHeight: "14rem", justifyContent: "space-between" }}>
              <Box sx={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                <Skeleton variant="rounded" width="6.5rem" height="14px" />
                <Skeleton variant="rounded" width="5rem" height="26px" />
              </Box>
              <Box sx={{ display: "flex", alignItems: "flex-end", gap: "6px", height: "6.5rem" }}>
                {[38, 62, 85, 100, 72, 54, 42, 30].map((pct, i) => (
                  <Skeleton key={i} variant="rounded" width="100%" height={`${pct}%`} sx={{ flex: 1, borderRadius: "6px" }} />
                ))}
              </Box>
            </SkeletonCard>
          </Box>
        </Box>

        {/* Right Top-5 Card (desktop lg+ only) */}
        <SkeletonCard sx={{ display: { xs: "none", lg: "flex" }, p: "16px", gap: "10px" }}>
          <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <Skeleton variant="rounded" width="6.5rem" height="18px" />
            <Skeleton variant="rounded" width="2.25rem" height="14px" />
          </Box>
          <Box sx={{ display: "flex", flexDirection: "column", flex: 1 }}>
            {[0, 1, 2, 3, 4].map((i) => (
              <Box
                key={i}
                sx={{
                  height: "3.375rem",
                  borderBottom: i < 4 ? "1px solid rgba(255, 255, 255, 0.06)" : "none",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "10px",
                  px: "6px",
                }}
              >
                <Box sx={{ display: "flex", alignItems: "center", gap: "10px", flex: 1, minWidth: 0 }}>
                  <Skeleton variant="circular" width="32px" height="32px" sx={{ flexShrink: 0 }} />
                  <Box sx={{ display: "flex", flexDirection: "column", gap: "5px", flex: 1 }}>
                    <Skeleton variant="rounded" width="68%" height="14px" />
                    <Skeleton variant="rounded" width="42%" height="11px" />
                  </Box>
                </Box>
                <Skeleton variant="rounded" width="3.5rem" height="16px" />
              </Box>
            ))}
          </Box>
        </SkeletonCard>
      </Box>

      {/* Bottom Full-Width Directory Card */}
      <SkeletonCard sx={{ p: 0, gap: 0 }}>
        {/* Directory toolbar */}
        <Box
          sx={{
            p: "14px 16px",
            borderBottom: "1px solid rgba(255, 255, 255, 0.07)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "10px",
            flexWrap: "wrap",
          }}
        >
          <Box sx={{ display: "flex", alignItems: "center", gap: "8px", overflow: "hidden" }}>
            <Skeleton variant="rounded" width="11rem" height="34px" sx={{ borderRadius: "9999px", flexShrink: 0 }} />
            <Skeleton variant="rounded" width="5.5rem" height="32px" sx={{ borderRadius: "9999px", flexShrink: 0 }} />
            <Skeleton variant="rounded" width="5rem" height="32px" sx={{ borderRadius: "9999px", flexShrink: 0 }} />
          </Box>
          <Skeleton
            variant="rounded"
            width="16rem"
            height="36px"
            sx={{ display: { xs: "none", md: "block" }, borderRadius: "9999px" }}
          />
        </Box>

        {/* Mobile stacked market cards (< md) */}
        <Box sx={{ display: { xs: "flex", md: "none" }, flexDirection: "column" }}>
          {[0, 1, 2, 3, 4].map((i) => (
            <Box
              key={i}
              sx={{
                display: "flex",
                flexDirection: "column",
                gap: "12px",
                px: "14px",
                py: "16px",
                borderBottom: i < 4 ? "1px solid rgba(255, 255, 255, 0.07)" : "none",
              }}
            >
              <Box sx={{ display: "flex", alignItems: "center", gap: "12px" }}>
                <Skeleton variant="circular" width="40px" height="40px" sx={{ flexShrink: 0 }} />
                <Box sx={{ display: "flex", flexDirection: "column", gap: "6px", flex: 1 }}>
                  <Skeleton variant="rounded" width="58%" height="18px" />
                  <Skeleton variant="rounded" width="4.5rem" height="18px" sx={{ borderRadius: "9999px" }} />
                </Box>
              </Box>
              <Box sx={{ display: "flex", alignItems: "center", gap: "6px" }}>
                <Skeleton variant="circular" width="18px" height="18px" />
                <Skeleton variant="rounded" width="3.5rem" height="14px" />
              </Box>
              <Box sx={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: "8px" }}>
                {[0, 1, 2, 3].map((c) => (
                  <Box key={c} sx={{ display: "flex", flexDirection: "column", gap: "5px" }}>
                    <Skeleton variant="rounded" width="60%" height="11px" />
                    <Skeleton variant="rounded" width="80%" height="15px" />
                  </Box>
                ))}
              </Box>
            </Box>
          ))}
        </Box>

        {/* Desktop table rows (md+) */}
        <Box sx={{ display: { xs: "none", md: "flex" }, flexDirection: "column" }}>
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: "minmax(14rem, 1.8fr) 0.9fr 0.8fr 0.9fr 0.9fr 0.9fr",
              gap: "12px",
              px: "16px",
              py: "12px",
              borderBottom: "1px solid rgba(255, 255, 255, 0.06)",
            }}
          >
            {["6rem", "4rem", "3.5rem", "4.5rem", "4.5rem", "4.5rem"].map((w, i) => (
              <Skeleton key={i} variant="rounded" width={w} height="13px" sx={{ ml: i >= 2 ? "auto" : 0 }} />
            ))}
          </Box>
          {[0, 1, 2, 3, 4, 5, 6].map((i) => (
            <Box
              key={i}
              sx={{
                display: "grid",
                gridTemplateColumns: "minmax(14rem, 1.8fr) 0.9fr 0.8fr 0.9fr 0.9fr 0.9fr",
                alignItems: "center",
                gap: "12px",
                px: "16px",
                py: "13px",
                borderBottom: i < 6 ? "1px solid rgba(255, 255, 255, 0.06)" : "none",
              }}
            >
              <Box sx={{ display: "flex", alignItems: "center", gap: "12px", minWidth: 0 }}>
                <Skeleton variant="circular" width="40px" height="40px" sx={{ flexShrink: 0 }} />
                <Box sx={{ display: "flex", flexDirection: "column", gap: "5px", flex: 1 }}>
                  <Skeleton variant="rounded" width="68%" height="15px" />
                  <Skeleton variant="rounded" width="44%" height="12px" />
                </Box>
              </Box>
              <Box sx={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <Skeleton variant="circular" width="24px" height="24px" />
                <Skeleton variant="rounded" width="3.5rem" height="15px" />
              </Box>
              <Skeleton variant="rounded" width="4rem" height="16px" sx={{ ml: "auto" }} />
              <Skeleton variant="rounded" width="4.5rem" height="16px" sx={{ ml: "auto" }} />
              <Skeleton variant="rounded" width="4rem" height="16px" sx={{ ml: "auto" }} />
              <Skeleton variant="rounded" width="3.5rem" height="16px" sx={{ ml: "auto" }} />
            </Box>
          ))}
        </Box>
      </SkeletonCard>
    </Box>
  );
}

/** Shared open hero + chart + bento + md-only sticky action + full-width bottom Activity shell for Vault/Lend/Pool details. */
function DetailPageSkeleton({
  label,
  pairIcon,
  twoInputs,
}: {
  label: string;
  pairIcon?: boolean;
  twoInputs?: boolean;
}) {
  return (
    <Box
      aria-label={label}
      sx={{
        display: "flex",
        flexDirection: "column",
        gap: "0.875rem",
        width: "100%",
        pb: { xs: "6rem", md: "3rem" },
      }}
    >
      {/* Breadcrumbs */}
      <Box sx={{ display: "flex", alignItems: "center", gap: "8px", px: "4px" }}>
        <Skeleton variant="rounded" width="4.5rem" height="16px" />
        <Skeleton variant="rounded" width="0.5rem" height="14px" />
        <Skeleton variant="rounded" width="4rem" height="16px" />
        <Skeleton variant="rounded" width="0.5rem" height="14px" />
        <Skeleton variant="rounded" width="7rem" height="16px" />
      </Box>

      {/* Main 2-column layout (matches minmax(0, 1fr) 25rem, stacks at 75rem) */}
      <Box
        sx={{
          display: "grid",
          gap: "1rem",
          gridTemplateColumns: "minmax(0, 1fr) 25rem",
          alignItems: "start",
          "@media (max-width: 75rem)": { gridTemplateColumns: "minmax(0, 1fr)" },
        }}
      >
        {/* Left main column */}
        <Box sx={{ display: "flex", flexDirection: "column", gap: "10px", minWidth: 0 }}>
          {/* Unboxed Open Hero Header */}
          <Box
            sx={{
              px: "6px",
              pt: "4px",
              pb: "12px",
              display: "grid",
              gridTemplateColumns: { xs: "auto minmax(0, 1fr)", sm: "auto minmax(0, 1fr) auto" },
              gridTemplateAreas: {
                xs: '"icon actions" "title title" "subrow subrow"',
                sm: '"icon title actions" "icon subrow subrow"',
              },
              columnGap: { xs: "12px", sm: "16px" },
              rowGap: { xs: "8px", sm: "6px" },
              alignItems: "center",
            }}
          >
            <Box sx={{ gridArea: "icon", display: "inline-flex", alignItems: "center", flexShrink: 0 }}>
              <Skeleton variant="circular" width="64px" height="64px" />
              {pairIcon && <Skeleton variant="circular" width="64px" height="64px" sx={{ ml: "-18px" }} />}
            </Box>

            <Skeleton
              variant="rounded"
              width="16rem"
              height="34px"
              sx={{ gridArea: "title", height: { xs: "28px", sm: "34px" }, maxWidth: "100%" }}
            />

            <Box sx={{ gridArea: "actions", justifySelf: "end", display: "inline-flex", gap: "6px" }}>
              <Skeleton variant="circular" width="30px" height="30px" />
              <Skeleton variant="circular" width="30px" height="30px" />
              <Skeleton variant="circular" width="30px" height="30px" />
            </Box>

            <Box
              sx={{
                gridArea: "subrow",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                flexWrap: "wrap",
                gap: "8px",
              }}
            >
              <Box sx={{ display: "inline-flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                <Skeleton variant="rounded" width="6rem" height="18px" />
                <Skeleton variant="rounded" width="4.75rem" height="24px" sx={{ borderRadius: "9999px" }} />
                <Skeleton variant="rounded" width="4.5rem" height="24px" sx={{ borderRadius: "9999px" }} />
              </Box>
              <Skeleton variant="rounded" width="5rem" height="28px" sx={{ borderRadius: "9999px" }} />
            </Box>
          </Box>

          {/* Card 1: Chart & Metric Tabs Card */}
          <SkeletonCard sx={{ p: "16px", gap: "14px" }}>
            <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", flexWrap: "wrap" }}>
              <Box sx={{ display: "flex", gap: "6px" }}>
                {["4.25rem", "4rem", "4.5rem", "5rem"].map((w, i) => (
                  <Skeleton key={i} variant="rounded" width={w} height="32px" sx={{ borderRadius: "10px" }} />
                ))}
              </Box>
              <Box sx={{ display: "flex", gap: "4px" }}>
                {["2.25rem", "2.25rem", "2.5rem", "2.5rem"].map((w, i) => (
                  <Skeleton key={i} variant="rounded" width={w} height="26px" sx={{ borderRadius: "9999px" }} />
                ))}
              </Box>
            </Box>
            <Box sx={{ display: "flex", flexDirection: "column", gap: "6px" }}>
              <Skeleton variant="rounded" width="8.5rem" height="2.25rem" />
              <Skeleton variant="rounded" width="12rem" height="1rem" />
            </Box>
            <Skeleton variant="rounded" width="100%" height="18rem" sx={{ height: { xs: "14rem", sm: "18rem" }, borderRadius: "12px" }} />
          </SkeletonCard>

          {/* Card 2: 8-column Bento Overview Card */}
          <SkeletonCard sx={{ p: "16px", gap: "16px" }}>
            <Box sx={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              <Skeleton variant="rounded" width="6.5rem" height="32px" sx={{ borderRadius: "9999px" }} />
              <Skeleton variant="rounded" width="5.5rem" height="32px" sx={{ borderRadius: "9999px" }} />
              <Skeleton variant="rounded" width="5rem" height="32px" sx={{ borderRadius: "9999px" }} />
            </Box>
            <Box
              sx={{
                display: "grid",
                gridTemplateColumns: { xs: "1fr", sm: "repeat(4, minmax(0, 1fr))", md: "repeat(8, minmax(0, 1fr))" },
                gap: "8px",
              }}
            >
              <Skeleton variant="rounded" height="11.5rem" sx={{ gridColumn: { xs: "span 1", sm: "span 4", md: "span 4" }, borderRadius: "20px" }} />
              <Skeleton variant="rounded" height="11.5rem" sx={{ gridColumn: { xs: "span 1", sm: "span 2", md: "span 2" }, borderRadius: "20px" }} />
              <Skeleton variant="rounded" height="11.5rem" sx={{ gridColumn: { xs: "span 1", sm: "span 2", md: "span 2" }, borderRadius: "20px" }} />
              <Skeleton variant="rounded" height="11.5rem" sx={{ gridColumn: { xs: "span 1", sm: "span 4", md: "span 4" }, borderRadius: "20px" }} />
              <Skeleton variant="rounded" height="11.5rem" sx={{ gridColumn: { xs: "span 1", sm: "span 3", md: "span 3" }, borderRadius: "20px" }} />
              <Skeleton variant="rounded" height="11.5rem" sx={{ gridColumn: { xs: "span 1", sm: "span 1", md: "span 1" }, borderRadius: "20px" }} />
            </Box>
          </SkeletonCard>
        </Box>

        {/* Right Sticky Action Card — hidden on mobile (opened from floating bottom bar) */}
        <SkeletonCard sx={{ display: { xs: "none", md: "flex" }, p: "16px", gap: "1rem" }}>
          <Skeleton variant="rounded" height="2.75rem" sx={{ borderRadius: "9999px" }} />
          <Skeleton variant="rounded" height="7.5rem" sx={{ borderRadius: "18px" }} />
          {twoInputs && <Skeleton variant="rounded" height="7.5rem" sx={{ borderRadius: "18px" }} />}
          {[0, 1, 2].map((i) => (
            <Box key={i} sx={{ display: "flex", justifyContent: "space-between" }}>
              <Skeleton variant="rounded" width="6rem" height="0.95rem" />
              <Skeleton variant="rounded" width="4.5rem" height="0.95rem" />
            </Box>
          ))}
          <Skeleton variant="rounded" height="3.125rem" sx={{ borderRadius: "9999px" }} />
        </SkeletonCard>
      </Box>

      {/* Full-width bottom Activity / Holders card */}
      <SkeletonCard sx={{ p: "16px", minHeight: "18rem", gap: "12px" }}>
        <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "8px" }}>
          <Box sx={{ display: "flex", gap: "8px" }}>
            <Skeleton variant="rounded" width="5.5rem" height="36px" sx={{ borderRadius: "10px" }} />
            <Skeleton variant="rounded" width="5.5rem" height="36px" sx={{ borderRadius: "10px" }} />
          </Box>
          <Skeleton variant="rounded" width="8.5rem" height="32px" sx={{ borderRadius: "9999px" }} />
        </Box>
        {[0, 1, 2, 3, 4].map((i) => (
          <Skeleton key={i} variant="rounded" height="2.75rem" sx={{ borderRadius: "10px" }} />
        ))}
      </SkeletonCard>
    </Box>
  );
}

/** Matches /earn/lending&borrow/view and /earn/vaults/view 2-column detail layout. */
export function EarnDetailPageSkeleton() {
  return <DetailPageSkeleton label="Loading earn detail" />;
}

/** Matches /earn/pools/view 2-column detail layout (pair logo + 2-input liquidity panel + full-width bottom Activity). */
export function PoolDetailPageSkeleton() {
  return <DetailPageSkeleton label="Loading pool" pairIcon twoInputs />;
}

/** Matches /token?token=... 2-column layout (unboxed TokenHead + ChartCard + Underline Tabs + Card | md-only AssetTrade + NewsCard). */
export function AssetPageSkeleton() {
  return (
    <Box
      aria-label="Loading asset"
      sx={{
        minHeight: "100vh",
        mt: "0.4rem",
        pb: { xs: "6rem", md: "2rem" },
        display: "grid",
        gap: "1rem",
        alignItems: "start",
        gridTemplateColumns: "1fr",
        "@media (min-width: 56.25rem)": { gridTemplateColumns: "minmax(0, 1fr) minmax(23rem, 26rem)" },
      }}
    >
      {/* Left main column */}
      <Box sx={{ minWidth: 0, display: "flex", flexDirection: "column", gap: "1rem" }}>
        {/* Unboxed TokenHead */}
        <Box
          sx={{
            px: "4px",
            display: "flex",
            flexDirection: "column",
            gap: "0.75rem",
          }}
        >
          <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "0.875rem" }}>
            <Box sx={{ display: "flex", alignItems: "center", gap: "0.875rem" }}>
              <Skeleton variant="circular" width="3rem" height="3rem" sx={{ flexShrink: 0 }} />
              <Box sx={{ display: "flex", flexDirection: "column", gap: "0.4rem" }}>
                <Skeleton variant="rounded" width="10.5rem" height="1.65rem" />
                <Skeleton variant="rounded" width="6.5rem" height="1rem" />
              </Box>
            </Box>
            <Box sx={{ display: "flex", alignItems: "baseline", gap: "0.625rem" }}>
              <Skeleton variant="rounded" width="6.5rem" height="1.85rem" />
              <Skeleton variant="rounded" width="3.75rem" height="1.25rem" sx={{ borderRadius: "9999px" }} />
            </Box>
          </Box>
          <Box sx={{ display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
            <Skeleton variant="rounded" width="7rem" height="1.5rem" sx={{ borderRadius: "9999px" }} />
            <Skeleton variant="rounded" width="6.5rem" height="1.5rem" sx={{ borderRadius: "9999px" }} />
            <Skeleton variant="rounded" width="6.5rem" height="1.5rem" sx={{ borderRadius: "9999px" }} />
          </Box>
        </Box>

        {/* ChartCard */}
        <SkeletonCard sx={{ p: "1rem", gap: "0.875rem" }}>
          <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <Skeleton variant="rounded" width="11rem" height="1.5rem" />
            <Skeleton variant="rounded" width="9rem" height="1.75rem" sx={{ borderRadius: "9999px" }} />
          </Box>
          <Skeleton variant="rounded" height="24rem" sx={{ height: { xs: "20rem", sm: "26rem" }, borderRadius: "0.75rem" }} />
        </SkeletonCard>

        {/* Underline AssetTabs + Lower Overview Card */}
        <Box sx={{ mt: "0.5rem" }}>
          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              gap: { xs: "1rem", sm: "1.75rem" },
              height: "3rem",
              borderBottom: "0.0625rem solid rgba(255,255,255,0.08)",
              overflow: "hidden",
            }}
          >
            {["4.75rem", "4.5rem", "4.25rem", "3.75rem", "3rem", "5.5rem"].map((w, i) => (
              <Skeleton key={i} variant="rounded" width={w} height="1.15rem" sx={{ flexShrink: 0 }} />
            ))}
          </Box>

          <SkeletonCard sx={{ mt: "1.25rem", p: 0, gap: 0, minHeight: "28rem" }}>
            <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(3, 1fr)" } }}>
              {[0, 1, 2].map((col) => (
                <Box
                  key={col}
                  sx={{
                    p: "1.375rem",
                    display: "flex",
                    flexDirection: "column",
                    gap: "0.875rem",
                    borderBottom: { xs: col < 2 ? "1px solid rgba(255,255,255,0.08)" : "none", md: "none" },
                    borderRight: { xs: "none", md: col < 2 ? "1px solid rgba(255,255,255,0.08)" : "none" },
                  }}
                >
                  <Skeleton variant="rounded" width="6.5rem" height="1.25rem" />
                  {[0, 1, 2, 3].map((r) => (
                    <Box key={r} sx={{ display: "flex", justifyContent: "space-between" }}>
                      <Skeleton variant="rounded" width="5rem" height="0.9rem" />
                      <Skeleton variant="rounded" width="4rem" height="0.9rem" />
                    </Box>
                  ))}
                </Box>
              ))}
            </Box>
            <Box
              sx={{
                display: "grid",
                gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" },
                borderTop: "1px solid rgba(255,255,255,0.08)",
              }}
            >
              <Box sx={{ p: "1.375rem", display: "flex", flexDirection: "column", gap: "0.75rem", borderRight: { md: "1px solid rgba(255,255,255,0.08)" } }}>
                <Skeleton variant="rounded" width="7.5rem" height="1.25rem" />
                <Skeleton variant="rounded" width="100%" height="4.5rem" />
              </Box>
              <Box sx={{ p: "1.375rem", display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
                {[0, 1, 2, 3].map((i) => (
                  <Skeleton key={i} variant="rounded" height="4.75rem" sx={{ borderRadius: "0.75rem" }} />
                ))}
              </Box>
            </Box>
          </SkeletonCard>
        </Box>
      </Box>

      {/* Right column: AssetTrade (desktop md+ only; mobile uses floating bottom bar) + NewsCard */}
      <Box sx={{ minWidth: 0, display: "flex", flexDirection: "column", gap: "1rem" }}>
        <SkeletonCard sx={{ display: { xs: "none", md: "flex" }, minHeight: "30rem", p: "1rem", justifyContent: "space-between" }}>
          <Box sx={{ display: "flex", gap: "0.5rem" }}>
            <Skeleton variant="rounded" width="4.5rem" height="2.25rem" sx={{ borderRadius: "999rem" }} />
            <Skeleton variant="rounded" width="4.5rem" height="2.25rem" sx={{ borderRadius: "999rem" }} />
          </Box>
          <Skeleton variant="rounded" height="8.5rem" sx={{ borderRadius: "18px" }} />
          <Skeleton variant="rounded" height="8.5rem" sx={{ borderRadius: "18px" }} />
          <Skeleton variant="rounded" height="3rem" sx={{ borderRadius: "999rem" }} />
        </SkeletonCard>

        <SkeletonCard sx={{ p: "1rem" }}>
          <Skeleton variant="rounded" width="6.5rem" height="1.25rem" />
          {[0, 1, 2, 3].map((i) => (
            <Box key={i} sx={{ display: "flex", flexDirection: "column", gap: "0.35rem" }}>
              <Skeleton variant="rounded" width="6rem" height="0.75rem" />
              <Skeleton variant="rounded" width="95%" height="1rem" />
            </Box>
          ))}
        </SkeletonCard>
      </Box>
    </Box>
  );
}

/** Matches /discover layout (Hero card with search + 3 steps, then Featured wallets card grid). */
export function DiscoverPageSkeleton() {
  return (
    <Box aria-label="Loading discover" sx={{ display: "flex", flexDirection: "column", gap: "1rem", minHeight: "100vh" }}>
      <SkeletonCard sx={{ p: { xs: "1.5rem 1rem", sm: "2.5rem 2rem" }, gap: "1.5rem" }}>
        <Box sx={{ maxWidth: "40rem", display: "flex", flexDirection: "column", gap: "0.75rem" }}>
          <Skeleton variant="rounded" width="88%" height="2.5rem" />
          <Skeleton variant="rounded" width="72%" height="1.15rem" />
        </Box>
        <Skeleton variant="rounded" width="40rem" height="3.25rem" sx={{ borderRadius: "999rem", maxWidth: "100%" }} />
        <Box sx={{ display: "grid", gap: "0.75rem", gridTemplateColumns: { xs: "1fr", md: "repeat(3, 1fr)" }, mt: "0.25rem" }}>
          {[0, 1, 2].map((i) => (
            <Box key={i} sx={{ display: "flex", gap: "0.75rem", alignItems: "flex-start" }}>
              <Skeleton variant="rounded" width="2.25rem" height="2.25rem" sx={{ borderRadius: "0.75rem", flexShrink: 0 }} />
              <Box sx={{ flex: 1, display: "flex", flexDirection: "column", gap: "0.35rem" }}>
                <Skeleton variant="rounded" width="60%" height="0.95rem" />
                <Skeleton variant="rounded" width="92%" height="0.8rem" />
              </Box>
            </Box>
          ))}
        </Box>
      </SkeletonCard>

      <SkeletonCard sx={{ p: "1.25rem", gap: "1rem" }}>
        <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.75rem" }}>
          <Box sx={{ display: "flex", flexDirection: "column", gap: "0.35rem" }}>
            <Skeleton variant="rounded" width="10rem" height="1.35rem" />
            <Skeleton variant="rounded" width="16rem" height="0.85rem" sx={{ maxWidth: "100%" }} />
          </Box>
          <Skeleton variant="rounded" width="12rem" height="2.25rem" sx={{ borderRadius: "999rem" }} />
        </Box>
        <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(18.5rem, 1fr))", gap: "0.875rem" }}>
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <Box
              key={i}
              sx={{
                p: "1rem",
                borderRadius: "1rem",
                backgroundColor: "surfaceBg.softInset",
                border: "0.0625rem solid rgba(255,255,255,0.08)",
                display: "flex",
                flexDirection: "column",
                gap: "0.875rem",
              }}
            >
              <Box sx={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
                <Skeleton variant="circular" width="2.5rem" height="2.5rem" sx={{ flexShrink: 0 }} />
                <Box sx={{ flex: 1, display: "flex", flexDirection: "column", gap: "0.35rem" }}>
                  <Skeleton variant="rounded" width="60%" height="1rem" />
                  <Skeleton variant="rounded" width="42%" height="0.75rem" />
                </Box>
              </Box>
              <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end" }}>
                <Skeleton variant="rounded" width="5rem" height="1.5rem" />
                <Box sx={{ display: "flex" }}>
                  {[0, 1, 2].map((t) => (
                    <Skeleton key={t} variant="circular" width="1.5rem" height="1.5rem" sx={{ ml: t ? "-0.375rem" : 0 }} />
                  ))}
                </Box>
              </Box>
              <Skeleton variant="rounded" width="100%" height="0.375rem" sx={{ borderRadius: "999rem" }} />
              <Box sx={{ display: "flex", gap: "0.375rem" }}>
                <Skeleton variant="rounded" width="4.5rem" height="1.25rem" sx={{ borderRadius: "999rem" }} />
                <Skeleton variant="rounded" width="5rem" height="1.25rem" sx={{ borderRadius: "999rem" }} />
              </Box>
            </Box>
          ))}
        </Box>
      </SkeletonCard>
    </Box>
  );
}

/** Matches /automations layout (header + 2-column grid: Account & Strategies | Active rules). */
export function AutomationsPageSkeleton() {
  return (
    <Box aria-label="Loading automations" sx={{ display: "flex", flexDirection: "column", gap: "1rem", pb: "2rem" }}>
      <Box sx={{ display: "flex", flexDirection: "column", gap: "0.4rem" }}>
        <Skeleton variant="rounded" width="9rem" height="1.75rem" />
        <Skeleton variant="rounded" width="32rem" height="1rem" sx={{ maxWidth: "100%" }} />
      </Box>
      <Box
        sx={{
          display: "grid",
          gap: "1rem",
          gridTemplateColumns: "minmax(0, 1fr) 27rem",
          alignItems: "start",
          "@media (max-width: 75rem)": { gridTemplateColumns: "minmax(0, 1fr)" },
        }}
      >
        <Box sx={{ display: "flex", flexDirection: "column", gap: "1rem", minWidth: 0 }}>
          <SkeletonCard sx={{ minHeight: "10rem" }}>
            <Skeleton variant="rounded" width="11rem" height="1.35rem" />
            <Skeleton variant="rounded" height="4.5rem" sx={{ borderRadius: "0.75rem" }} />
          </SkeletonCard>
          <SkeletonCard sx={{ minHeight: "24rem" }}>
            <Skeleton variant="rounded" width="13rem" height="1.5rem" />
            <Skeleton variant="rounded" height="6rem" sx={{ borderRadius: "0.75rem" }} />
            <Skeleton variant="rounded" height="10rem" sx={{ borderRadius: "0.75rem" }} />
            <Skeleton variant="rounded" height="3rem" sx={{ borderRadius: "999rem" }} />
          </SkeletonCard>
        </Box>
        <SkeletonCard sx={{ minHeight: "26rem" }}>
          <Skeleton variant="rounded" width="10rem" height="1.5rem" />
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} variant="rounded" height="4rem" sx={{ borderRadius: "0.75rem" }} />
          ))}
        </SkeletonCard>
      </Box>
    </Box>
  );
}

/** Matches /settings split-pane layout (left 232px nav rail + right settings pane with grouped rows). */
export function SettingsPageSkeleton() {
  return (
    <Box aria-label="Loading settings" sx={{ minHeight: "100vh", pt: "0.5rem" }}>
      <SkeletonCard
        sx={{
          p: 0,
          gap: 0,
          overflow: "hidden",
          flexDirection: { xs: "column", md: "row" },
          minHeight: { md: "490px" },
        }}
      >
        {/* Left rail */}
        <Box
          sx={{
            width: { xs: "100%", md: "232px" },
            flexShrink: 0,
            borderRight: { md: "0.0625rem solid rgba(255,255,255,0.08)" },
            borderBottom: { xs: "0.0625rem solid rgba(255,255,255,0.08)", md: "none" },
            p: { xs: "20px 16px 16px", md: "26px 16px" },
            display: "flex",
            flexDirection: "column",
            gap: "20px",
          }}
        >
          <Box sx={{ px: "6px", display: "flex", flexDirection: "column", gap: "6px" }}>
            <Skeleton variant="rounded" width="5.5rem" height="1.4rem" />
            <Skeleton variant="rounded" width="9.5rem" height="0.85rem" />
          </Box>
          <Box sx={{ display: "flex", flexDirection: { xs: "row", md: "column" }, gap: { xs: "8px", md: "6px" } }}>
            <Skeleton variant="rounded" height="44px" sx={{ flex: { xs: 1, md: "0 0 auto" }, borderRadius: "10px" }} />
            <Skeleton variant="rounded" height="44px" sx={{ flex: { xs: 1, md: "0 0 auto" }, borderRadius: "10px" }} />
          </Box>
        </Box>

        {/* Right pane */}
        <Box sx={{ flex: 1, minWidth: 0, p: { xs: "20px 16px 28px", md: "26px 34px" }, display: "flex", flexDirection: "column", gap: "24px" }}>
          <Box sx={{ display: "flex", flexDirection: "column", gap: "6px" }}>
            <Skeleton variant="rounded" width="6rem" height="1.6rem" />
            <Skeleton variant="rounded" width="18rem" height="0.95rem" sx={{ maxWidth: "100%" }} />
          </Box>

          <Box sx={{ display: "flex", flexDirection: "column", gap: "14px" }}>
            <Box sx={{ display: "flex", flexDirection: "column", gap: "6px" }}>
              <Skeleton variant="rounded" width="11rem" height="1.25rem" />
              <Skeleton variant="rounded" width="22rem" height="0.95rem" sx={{ maxWidth: "100%" }} />
            </Box>

            <Box
              sx={{
                borderRadius: "14px",
                border: "0.0625rem solid rgba(255,255,255,0.08)",
                backgroundColor: "surfaceBg.softInset",
                overflow: "hidden",
              }}
            >
              {[0, 1, 2].map((i) => (
                <Box
                  key={i}
                  sx={{
                    display: "flex",
                    alignItems: { xs: "flex-start", sm: "center" },
                    justifyContent: "space-between",
                    flexDirection: { xs: "column", sm: "row" },
                    gap: "16px",
                    px: "22px",
                    py: "20px",
                    borderBottom: i < 2 ? "0.0625rem solid rgba(255,255,255,0.07)" : "none",
                  }}
                >
                  <Box sx={{ display: "flex", flexDirection: "column", gap: "6px", flex: 1 }}>
                    <Skeleton variant="rounded" width="8.5rem" height="1.1rem" />
                    <Skeleton variant="rounded" width="19rem" height="0.9rem" sx={{ maxWidth: "100%" }} />
                  </Box>
                  <Skeleton variant="rounded" width="6.5rem" height="38px" sx={{ borderRadius: "9999px", flexShrink: 0 }} />
                </Box>
              ))}
            </Box>
          </Box>
        </Box>
      </SkeletonCard>
    </Box>
  );
}

/** Selects the exact page card skeleton matching the current route. */
export function PageLoadingSkeleton({ pathname }: { pathname: string }) {
  if (pathname.startsWith("/trade/predict") || pathname.startsWith("/trade-swap/predict")) {
    return <PredictPageSkeleton pathname={pathname} />;
  }
  if (pathname.startsWith("/trade/perps") || pathname.startsWith("/trade-swap/perps")) {
    return <TradePerpsPageSkeleton />;
  }
  if (
    pathname.startsWith("/trade/bridge") ||
    pathname.startsWith("/trade-swap/bridge") ||
    pathname.startsWith("/bridge")
  ) {
    return <TradeBridgePageSkeleton />;
  }
  if (pathname.startsWith("/trade") || pathname.startsWith("/trade-swap")) {
    return <TradeSwapPageSkeleton />;
  }
  if (pathname.startsWith("/explore")) {
    return <ExplorePageSkeleton />;
  }
  if (pathname.startsWith("/earn/lending&borrow/view") || pathname.startsWith("/earn/vaults/view")) {
    return <EarnDetailPageSkeleton />;
  }
  if (pathname.startsWith("/earn/pools/view")) {
    return <PoolDetailPageSkeleton />;
  }
  if (pathname.startsWith("/earn")) {
    return <EarnPageSkeleton />;
  }
  if (pathname.startsWith("/token") || pathname.startsWith("/asset")) {
    return <AssetPageSkeleton />;
  }
  if (pathname.startsWith("/discover")) {
    return <DiscoverPageSkeleton />;
  }
  if (pathname.startsWith("/automations")) {
    return <AutomationsPageSkeleton />;
  }
  if (pathname.startsWith("/settings") || pathname.startsWith("/wallets")) {
    return <SettingsPageSkeleton />;
  }
  return <PortfolioPageSkeleton />;
}
