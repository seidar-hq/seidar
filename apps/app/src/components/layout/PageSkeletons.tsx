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
        <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "1rem", px: { xs: "0.5rem", sm: "1rem" } }}>
          <Box sx={{ display: "flex", alignItems: "center", gap: "1rem" }}>
            <Skeleton variant="circular" width="5.5rem" height="5.5rem" />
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
        <Box sx={{ mt: "3.5rem", display: "flex", gap: "1.75rem", pb: "0.75rem", borderBottom: "0.0625rem solid", borderColor: "border.main1000" }}>
          <Skeleton variant="rounded" width="4.5rem" height="1.35rem" />
          <Skeleton variant="rounded" width="4.75rem" height="1.35rem" />
          <Skeleton variant="rounded" width="4rem" height="1.35rem" />
          <Skeleton variant="rounded" width="4.75rem" height="1.35rem" />
        </Box>

        {/* PortfolioBalance card skeleton */}
        <SkeletonCard sx={{ mt: "1.25rem", minHeight: "28rem" }}>
          <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "1rem" }}>
            <Box sx={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
              <Skeleton variant="rounded" width="10rem" height="2rem" />
              <Skeleton variant="rounded" width="7.5rem" height="1rem" />
            </Box>
            <Skeleton variant="rounded" width="15rem" height="2.25rem" sx={{ borderRadius: "999rem" }} />
          </Box>
          <Skeleton variant="rounded" width="100%" height="18rem" sx={{ borderRadius: "0.75rem" }} />
          <Box sx={{ display: "flex", gap: "0.5rem" }}>
            {[0, 1, 2, 3, 4].map((i) => (
              <Skeleton key={i} variant="rounded" width="3rem" height="1.75rem" sx={{ borderRadius: "999rem" }} />
            ))}
          </Box>
        </SkeletonCard>
      </Box>

      {/* Right column: Swap + News */}
      <Box sx={{ minWidth: 0, display: "flex", flexDirection: "column", gap: "1rem" }}>
        <SkeletonCard sx={{ height: "38.5rem", p: "1rem", justifyContent: "space-between" }}>
          <Skeleton variant="rounded" height="2.5rem" sx={{ borderRadius: "999rem" }} />
          <Skeleton variant="rounded" height="3rem" sx={{ borderRadius: "999rem" }} />
          <Skeleton variant="rounded" height="10.375rem" sx={{ borderRadius: "0.75rem" }} />
          <Skeleton variant="rounded" height="10.375rem" sx={{ borderRadius: "0.75rem" }} />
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

/** Matches Explore layout (ticker up top + 2-column hero/ranked highlights | Stellar Pulse + News). */
export function ExplorePageSkeleton() {
  return (
    <Box aria-label="Loading explore" sx={{ width: "100%", pb: "3rem", display: "flex", flexDirection: "column", gap: "1rem" }}>
      <Box sx={{ display: "flex", gap: "0.75rem", overflow: "hidden" }}>
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <Skeleton key={i} variant="rounded" width="9.5rem" height="2.75rem" sx={{ borderRadius: "1rem", flexShrink: 0 }} />
        ))}
      </Box>
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: "minmax(12.5rem, 1fr) 25rem",
          gap: "1rem",
          alignItems: "start",
          "@media (max-width: 54.25rem)": { gridTemplateColumns: "1fr" },
        }}
      >
        <Box sx={{ minWidth: 0, display: "flex", flexDirection: "column", gap: "2rem" }}>
          <SkeletonCard sx={{ height: { xs: "13rem", md: "14.75rem" }, justifyContent: "center", alignItems: "center" }}>
            <Skeleton variant="rounded" width="20rem" height="2.25rem" sx={{ maxWidth: "85%" }} />
            <Skeleton variant="rounded" width="14rem" height="1rem" sx={{ maxWidth: "70%" }} />
          </SkeletonCard>
          <Box sx={{ display: "flex", flexDirection: "column", gap: "0.875rem" }}>
            <Skeleton variant="rounded" width="7rem" height="1.5rem" />
            <Box sx={{ display: "flex", gap: "0.5rem", overflow: "hidden" }}>
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <Skeleton key={i} variant="rounded" width="4.5rem" height="2rem" sx={{ borderRadius: "999rem", flexShrink: 0 }} />
              ))}
            </Box>
            {[0, 1, 2, 3, 4].map((i) => (
              <Box key={i} sx={{ display: "flex", alignItems: "center", gap: "1rem", py: "0.65rem" }}>
                <Skeleton variant="text" width="1rem" height="1.25rem" />
                <Skeleton variant="rounded" width="2.75rem" height="2.75rem" sx={{ borderRadius: "0.625rem", flexShrink: 0 }} />
                <Box sx={{ flex: 1, display: "flex", flexDirection: "column", gap: "0.35rem" }}>
                  <Skeleton variant="rounded" width="55%" height="1.1rem" />
                  <Skeleton variant="rounded" width="35%" height="1.2rem" />
                </Box>
              </Box>
            ))}
          </Box>
        </Box>

        <Box sx={{ minWidth: 0, display: "flex", flexDirection: "column", gap: "1.5rem" }}>
          <SkeletonCard sx={{ gap: "1rem" }}>
            <Skeleton variant="rounded" width="8rem" height="1.25rem" />
            <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem" }}>
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} variant="rounded" height="3.75rem" sx={{ borderRadius: "0.75rem" }} />
              ))}
            </Box>
            <Skeleton variant="rounded" height="2.75rem" sx={{ borderRadius: "0.75rem" }} />
          </SkeletonCard>
          <Box sx={{ display: "flex", flexDirection: "column", gap: "0.65rem" }}>
            <Skeleton variant="rounded" width="9rem" height="1.25rem" />
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} variant="rounded" height="4.25rem" sx={{ borderRadius: "0.875rem" }} />
            ))}
          </Box>
        </Box>
      </Box>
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
        <SkeletonCard>
          <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "1rem" }}>
            <Box sx={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
              <Skeleton variant="circular" width="2.5rem" height="2.5rem" />
              <Box sx={{ display: "flex", flexDirection: "column", gap: "0.4rem" }}>
                <Skeleton variant="rounded" width="7rem" height="1.25rem" />
                <Skeleton variant="rounded" width="5rem" height="1.5rem" />
              </Box>
            </Box>
            <Skeleton variant="rounded" width="12rem" height="2rem" sx={{ borderRadius: "999rem" }} />
          </Box>
          <Skeleton variant="rounded" width="100%" height="22rem" sx={{ borderRadius: "0.75rem" }} />
        </SkeletonCard>

        <SkeletonCard>
          <Skeleton variant="rounded" width="7.5rem" height="1.25rem" />
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} variant="rounded" height="2.75rem" sx={{ borderRadius: "0.625rem" }} />
          ))}
        </SkeletonCard>
      </Box>

      <SkeletonCard sx={{ minHeight: "38.5rem", p: "1rem", justifyContent: "space-between" }}>
        <Skeleton variant="rounded" height="2.5rem" sx={{ borderRadius: "999rem" }} />
        <Skeleton variant="rounded" height="3rem" sx={{ borderRadius: "999rem" }} />
        <Skeleton variant="rounded" height="10.375rem" sx={{ borderRadius: "0.75rem" }} />
        <Skeleton variant="rounded" height="10.375rem" sx={{ borderRadius: "0.75rem" }} />
        <Skeleton variant="rounded" height="3rem" sx={{ borderRadius: "999rem" }} />
      </SkeletonCard>
    </Box>
  );
}

/** Matches /trade/bridge 2-column layout (Bridge form card | Transaction Summary card). */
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
      <SkeletonCard sx={{ minHeight: "49.375rem", p: { xs: "1rem", sm: "1.5rem" }, gap: "1.5rem" }}>
        <Box sx={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
          <Skeleton variant="rounded" width="6rem" height="1.75rem" />
          <Skeleton variant="rounded" width="24rem" height="1rem" />
        </Box>
        <Box
          sx={{
            mx: "auto",
            mt: "1rem",
            width: "100%",
            maxWidth: "30rem",
            p: "1rem",
            borderRadius: "24px",
            border: "0.0625rem solid",
            borderColor: "border.main1000",
            display: "flex",
            flexDirection: "column",
            gap: "1rem",
          }}
        >
          <Skeleton variant="rounded" height="3rem" sx={{ borderRadius: "999rem" }} />
          <Skeleton variant="rounded" height="7.5rem" sx={{ borderRadius: "0.75rem" }} />
          <Skeleton variant="rounded" height="3rem" sx={{ borderRadius: "999rem" }} />
          <Skeleton variant="rounded" height="3.25rem" sx={{ borderRadius: "999rem" }} />
        </Box>
      </SkeletonCard>

      <SkeletonCard sx={{ minHeight: "34rem", p: "1rem", gap: "1.25rem" }}>
        <Skeleton variant="rounded" width="11rem" height="1.5rem" />
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <Skeleton key={i} variant="rounded" height="1.75rem" />
        ))}
      </SkeletonCard>
    </Box>
  );
}

/** Matches /trade/perps 2-column layout (PerpsChart + Positions table | OrderEntry + AccountCard). */
export function TradePerpsPageSkeleton() {
  return (
    <Box
      aria-label="Loading perps"
      sx={{
        display: "grid",
        gap: "1rem",
        gridTemplateColumns: "minmax(0, 1fr) 24.5rem",
        alignItems: "start",
        "@media (max-width: 75rem)": { gridTemplateColumns: "minmax(0, 1fr)" },
      }}
    >
      <Box sx={{ minWidth: 0, display: "flex", flexDirection: "column", gap: "1rem" }}>
        <SkeletonCard>
          <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "1rem", flexWrap: "wrap" }}>
            <Skeleton variant="rounded" width="12rem" height="2rem" />
            <Skeleton variant="rounded" width="14rem" height="1.5rem" />
          </Box>
          <Skeleton variant="rounded" width="100%" height="26rem" sx={{ borderRadius: "0.75rem" }} />
        </SkeletonCard>
        <SkeletonCard sx={{ minHeight: "22rem" }}>
          <Skeleton variant="rounded" width="18rem" height="2.25rem" sx={{ borderRadius: "999rem" }} />
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} variant="rounded" height="2.5rem" />
          ))}
        </SkeletonCard>
      </Box>

      <Box sx={{ minWidth: 0, display: "flex", flexDirection: "column", gap: "1rem" }}>
        <SkeletonCard>
          <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem" }}>
            <Skeleton variant="rounded" height="2.75rem" sx={{ borderRadius: "999rem" }} />
            <Skeleton variant="rounded" height="2.75rem" sx={{ borderRadius: "999rem" }} />
          </Box>
          <Skeleton variant="rounded" height="5rem" sx={{ borderRadius: "24px" }} />
          <Skeleton variant="rounded" height="4rem" sx={{ borderRadius: "24px" }} />
          <Skeleton variant="rounded" height="3rem" sx={{ borderRadius: "999rem" }} />
        </SkeletonCard>
        <SkeletonCard>
          <Skeleton variant="rounded" width="7rem" height="1.25rem" />
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} variant="rounded" height="1.5rem" />
          ))}
        </SkeletonCard>
      </Box>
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

/** Matches /earn index layout (main markets/pools/vaults card | top list card). */
export function EarnPageSkeleton() {
  return (
    <Box
      aria-label="Loading earn"
      sx={{
        display: "grid",
        gap: "1rem",
        gridTemplateColumns: "minmax(0, 1fr) 28.5625rem",
        mt: "0.4rem",
        alignItems: "start",
        "@media (max-width: 75rem)": { gridTemplateColumns: "minmax(0, 1fr)" },
      }}
    >
      <SkeletonCard sx={{ minHeight: "42rem" }}>
        <Skeleton variant="rounded" width="18rem" height="2.5rem" sx={{ borderRadius: "999rem" }} />
        <Box sx={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "0.75rem" }}>
          <Skeleton variant="rounded" width="18rem" height="2.25rem" sx={{ borderRadius: "999rem" }} />
          <Skeleton variant="rounded" width="16rem" height="2.75rem" sx={{ borderRadius: "999rem" }} />
        </Box>
        {[0, 1, 2, 3, 4, 5, 6].map((i) => (
          <Skeleton key={i} variant="rounded" height="3.25rem" sx={{ borderRadius: "0.625rem" }} />
        ))}
      </SkeletonCard>

      <SkeletonCard>
        <Skeleton variant="rounded" width="9rem" height="1.5rem" />
        {[0, 1, 2, 3, 4].map((i) => (
          <Skeleton key={i} variant="rounded" height="3.75rem" sx={{ borderRadius: "0.75rem" }} />
        ))}
      </SkeletonCard>
    </Box>
  );
}

/** Matches /earn/lending&borrow/view and /earn/vaults/view 2-column detail layout. */
export function EarnDetailPageSkeleton() {
  return (
    <Box
      aria-label="Loading earn detail"
      sx={{
        display: "grid",
        gap: "1rem",
        gridTemplateColumns: "minmax(0, 1fr) 27rem",
        alignItems: "start",
        mt: "0.4rem",
        "@media (max-width: 75rem)": { gridTemplateColumns: "minmax(0, 1fr)" },
      }}
    >
      <SkeletonCard sx={{ p: "1.5rem", gap: "1.5rem" }}>
        <Skeleton variant="rounded" width="16rem" height="2rem" />
        <Skeleton variant="rounded" width="20rem" height="2.25rem" />
        <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(10rem, 1fr))", gap: "0.75rem" }}>
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} variant="rounded" height="6.5rem" sx={{ borderRadius: "0.75rem" }} />
          ))}
        </Box>
        <Skeleton variant="rounded" height="18rem" sx={{ borderRadius: "0.75rem" }} />
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} variant="rounded" height="3rem" />
        ))}
      </SkeletonCard>

      <SkeletonCard>
        <Skeleton variant="rounded" height="2.75rem" sx={{ borderRadius: "999rem" }} />
        <Skeleton variant="rounded" height="8rem" sx={{ borderRadius: "24px" }} />
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} variant="rounded" height="1.5rem" />
        ))}
        <Skeleton variant="rounded" height="3.25rem" sx={{ borderRadius: "999rem" }} />
      </SkeletonCard>
    </Box>
  );
}

/** Matches /earn/pools/view 2-column detail layout (same 25rem sticky action column as VaultDetail). */
export function PoolDetailPageSkeleton() {
  return (
    <Box
      aria-label="Loading pool"
      sx={{
        display: "grid",
        gap: "1rem",
        gridTemplateColumns: "minmax(0, 1fr) 25rem",
        alignItems: "start",
        mt: "0.4rem",
        "@media (max-width: 75rem)": { gridTemplateColumns: "minmax(0, 1fr)" },
      }}
    >
      <SkeletonCard sx={{ p: "1.5rem", gap: "1.5rem" }}>
        <Skeleton variant="rounded" width="16rem" height="2rem" />
        <Skeleton variant="rounded" width="18rem" height="2.25rem" />
        <Skeleton variant="rounded" height="18rem" sx={{ borderRadius: "0.75rem" }} />
        <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(10rem, 1fr))", gap: "0.75rem" }}>
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} variant="rounded" height="6.5rem" sx={{ borderRadius: "0.75rem" }} />
          ))}
        </Box>
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} variant="rounded" height="3rem" />
        ))}
      </SkeletonCard>

      <SkeletonCard>
        <Skeleton variant="rounded" height="2.75rem" sx={{ borderRadius: "999rem" }} />
        <Skeleton variant="rounded" height="7.5rem" sx={{ borderRadius: "18px" }} />
        <Skeleton variant="rounded" height="7.5rem" sx={{ borderRadius: "18px" }} />
        <Skeleton variant="rounded" height="3.25rem" sx={{ borderRadius: "999rem" }} />
      </SkeletonCard>
    </Box>
  );
}

/** Matches /token?token=... 2-column token terminal layout. */
export function AssetPageSkeleton() {
  return (
    <Box
      aria-label="Loading asset"
      sx={{
        minHeight: "100vh",
        mt: "0.4rem",
        display: "grid",
        gap: "1rem",
        alignItems: "start",
        gridTemplateColumns: { xs: "1fr", lg: "minmax(0, 1fr) minmax(23rem, 26rem)" },
      }}
    >
      <Box sx={{ minWidth: 0, display: "flex", flexDirection: "column", gap: "1rem" }}>
        <SkeletonCard>
          <Box sx={{ display: "flex", alignItems: "center", gap: "0.875rem" }}>
            <Skeleton variant="circular" width="3rem" height="3rem" />
            <Box sx={{ display: "flex", flexDirection: "column", gap: "0.4rem" }}>
              <Skeleton variant="rounded" width="10rem" height="1.5rem" />
              <Skeleton variant="rounded" width="7rem" height="1rem" />
            </Box>
          </Box>
        </SkeletonCard>
        <SkeletonCard>
          <Skeleton variant="rounded" width="10rem" height="2rem" />
          <Skeleton variant="rounded" height="22rem" sx={{ borderRadius: "0.75rem" }} />
        </SkeletonCard>
        <SkeletonCard>
          <Skeleton variant="rounded" width="16rem" height="2rem" />
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} variant="rounded" height="2.75rem" />
          ))}
        </SkeletonCard>
      </Box>

      <Box sx={{ minWidth: 0, display: "flex", flexDirection: "column", gap: "1rem" }}>
        <SkeletonCard sx={{ minHeight: "30rem", justifyContent: "space-between" }}>
          <Skeleton variant="rounded" height="2.5rem" sx={{ borderRadius: "999rem" }} />
          <Skeleton variant="rounded" height="8.5rem" sx={{ borderRadius: "0.75rem" }} />
          <Skeleton variant="rounded" height="8.5rem" sx={{ borderRadius: "0.75rem" }} />
          <Skeleton variant="rounded" height="3rem" sx={{ borderRadius: "999rem" }} />
        </SkeletonCard>
        <SkeletonCard>
          <Skeleton variant="rounded" width="6rem" height="1.25rem" />
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} variant="rounded" height="2.5rem" />
          ))}
        </SkeletonCard>
      </Box>
    </Box>
  );
}

/** Matches /discover layout (hero search card + wallet card grid). */
export function DiscoverPageSkeleton() {
  return (
    <Box aria-label="Loading discover" sx={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
      <SkeletonCard sx={{ p: { xs: "1.5rem 1rem", sm: "2.5rem 2rem" }, gap: "1.25rem" }}>
        <Skeleton variant="rounded" width="60%" height="2.5rem" />
        <Skeleton variant="rounded" width="48%" height="1.25rem" />
        <Skeleton variant="rounded" width="40rem" height="3.25rem" sx={{ borderRadius: "999rem", maxWidth: "100%" }} />
      </SkeletonCard>
      <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(19rem, 1fr))", gap: "1rem" }}>
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <SkeletonCard key={i} sx={{ height: "12rem", justifyContent: "space-between" }}>
            <Skeleton variant="rounded" width="65%" height="1.5rem" />
            <Skeleton variant="rounded" width="100%" height="3.5rem" />
          </SkeletonCard>
        ))}
      </Box>
    </Box>
  );
}

/** Matches /automations 2-column layout (account/strategies | active/rules). */
export function AutomationsPageSkeleton() {
  return (
    <Box
      aria-label="Loading automations"
      sx={{
        display: "grid",
        gap: "1rem",
        gridTemplateColumns: "minmax(0, 1fr) 27rem",
        alignItems: "start",
        "@media (max-width: 75rem)": { gridTemplateColumns: "minmax(0, 1fr)" },
      }}
    >
      <SkeletonCard sx={{ minHeight: "32rem" }}>
        <Skeleton variant="rounded" width="14rem" height="1.75rem" />
        <Skeleton variant="rounded" height="6rem" sx={{ borderRadius: "0.75rem" }} />
        <Skeleton variant="rounded" height="14rem" sx={{ borderRadius: "0.75rem" }} />
        <Skeleton variant="rounded" height="3rem" sx={{ borderRadius: "999rem" }} />
      </SkeletonCard>
      <SkeletonCard sx={{ minHeight: "26rem" }}>
        <Skeleton variant="rounded" width="12rem" height="1.5rem" />
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} variant="rounded" height="4rem" sx={{ borderRadius: "0.75rem" }} />
        ))}
      </SkeletonCard>
    </Box>
  );
}

/** Matches /settings full-width card layout. */
export function SettingsPageSkeleton() {
  return (
    <Box aria-label="Loading settings" sx={{ pt: "0.5rem" }}>
      <SkeletonCard>
        <Skeleton variant="rounded" width="8rem" height="2rem" />
        <Skeleton variant="rounded" width="28rem" height="1rem" sx={{ maxWidth: "100%" }} />
        <Skeleton variant="rounded" width="6rem" height="2.25rem" sx={{ borderRadius: "999rem" }} />
        <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(18rem, 1fr))", gap: "1rem" }}>
          <Skeleton variant="rounded" height="11rem" sx={{ borderRadius: "24px" }} />
          <Skeleton variant="rounded" height="11rem" sx={{ borderRadius: "24px" }} />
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
