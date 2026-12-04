"use client";

import Box from "@mui/material/Box";
import Skeleton from "@/components/common/Skeleton";

/** Neutral structural card skeleton for SpotlightHero matching exact banner height (23.5rem). */
export function SpotlightHeroSkeleton() {
  return (
    <Box sx={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
      <Box
        sx={{
          borderRadius: "0.875rem",
          overflow: "hidden",
          height: { xs: "22rem", lg: "23.5rem" },
          backgroundColor: "surfaceBg.section",
          p: { xs: "1.25rem", md: "1.875rem" },
          display: "grid",
          gridTemplateColumns: { xs: "1fr", md: "1.35fr 0.65fr" },
          gap: "1.25rem",
          alignItems: "stretch",
        }}
      >
        <Box sx={{ display: "flex", flexDirection: "column", justifyContent: "space-between", gap: "1rem" }}>
          <Box sx={{ display: "flex", flexDirection: "column", gap: "0.875rem" }}>
            <Box sx={{ display: "flex", gap: "0.5rem" }}>
              <Skeleton variant="rounded" width="5.5rem" height="1.5rem" sx={{ borderRadius: "999rem" }} />
              <Skeleton variant="rounded" width="6.5rem" height="1.5rem" sx={{ borderRadius: "999rem" }} />
            </Box>
            <Skeleton variant="rounded" width="88%" height="2.25rem" />
            <Skeleton variant="rounded" width="72%" height="1rem" />
            <Skeleton variant="rounded" width="56%" height="1rem" />
          </Box>

          <Box sx={{ display: "flex", flexDirection: "column", gap: "0.875rem" }}>
            <Box sx={{ display: "flex", gap: "0.25rem" }}>
              <Skeleton variant="rounded" width="62%" height="0.625rem" sx={{ borderRadius: "0.3125rem" }} />
              <Skeleton variant="rounded" width="38%" height="0.625rem" sx={{ borderRadius: "0.3125rem" }} />
            </Box>
            <Box sx={{ display: "flex", gap: "0.625rem" }}>
              <Skeleton variant="rounded" width="7.5rem" height="2.375rem" sx={{ borderRadius: "0.75rem" }} />
              <Skeleton variant="rounded" width="7.5rem" height="2.375rem" sx={{ borderRadius: "0.75rem" }} />
            </Box>
          </Box>
        </Box>

        <Box sx={{ display: { xs: "none", md: "block" } }}>
          <Skeleton variant="rounded" width="100%" height="100%" sx={{ borderRadius: "1rem" }} />
        </Box>
      </Box>

      <Box sx={{ display: "flex", justifyContent: "center", gap: "0.5rem", pt: "0.75rem" }}>
        <Skeleton variant="rounded" width="2.5rem" height="0.5rem" sx={{ borderRadius: "9999px" }} />
        <Skeleton variant="circular" width="0.5rem" height="0.5rem" />
        <Skeleton variant="circular" width="0.5rem" height="0.5rem" />
      </Box>
    </Box>
  );
}

/** Neutral structural skeleton card for 5m/15m Fast Crypto Rounds. */
export function FastCryptoCardSkeleton() {
  return (
    <Box
      sx={{
        height: "8.75rem",
        borderRadius: "0.875rem",
        p: "0.9375rem",
        backgroundColor: "surfaceBg.section",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        gap: "0.75rem",
      }}
    >
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: "0.55rem" }}>
          <Skeleton variant="circular" width="1.875rem" height="1.875rem" />
          <Box sx={{ display: "flex", flexDirection: "column", gap: "0.3rem" }}>
            <Skeleton variant="rounded" width="5rem" height="0.9375rem" />
            <Skeleton variant="rounded" width="3.75rem" height="0.75rem" />
          </Box>
        </Box>
        <Skeleton variant="rounded" width="3.25rem" height="1.5rem" sx={{ borderRadius: "0.5rem" }} />
      </Box>
      <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem" }}>
        <Skeleton variant="rounded" width="100%" height="2.375rem" sx={{ borderRadius: "0.625rem" }} />
        <Skeleton variant="rounded" width="100%" height="2.375rem" sx={{ borderRadius: "0.625rem" }} />
      </Box>
    </Box>
  );
}

/** Neutral structural skeleton card matching MarketCard geometry (13.5rem). */
export function MarketCardSkeleton() {
  return (
    <Box
      sx={{
        borderRadius: "0.875rem",
        p: "1rem",
        backgroundColor: "surfaceBg.section",
        minHeight: "13.5rem",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        gap: "0.875rem",
      }}
    >
      <Box sx={{ display: "flex", alignItems: "flex-start", gap: "0.875rem" }}>
        <Skeleton variant="rounded" width="3.25rem" height="3.25rem" sx={{ borderRadius: "0.75rem", flexShrink: 0 }} />
        <Box sx={{ flex: 1, display: "flex", flexDirection: "column", gap: "0.45rem", pt: "0.125rem" }}>
          <Skeleton variant="rounded" width="95%" height="1.05rem" />
          <Skeleton variant="rounded" width="68%" height="1.05rem" />
        </Box>
      </Box>

      <Box sx={{ display: "flex", flexDirection: "column", gap: "0.625rem" }}>
        <Box sx={{ display: "flex", gap: "0.2rem" }}>
          <Skeleton variant="rounded" width="64%" height="0.45rem" sx={{ borderRadius: "0.25rem" }} />
          <Skeleton variant="rounded" width="36%" height="0.45rem" sx={{ borderRadius: "0.25rem" }} />
        </Box>
        <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem" }}>
          <Skeleton variant="rounded" width="100%" height="2.6875rem" sx={{ borderRadius: "0.6875rem" }} />
          <Skeleton variant="rounded" width="100%" height="2.6875rem" sx={{ borderRadius: "0.6875rem" }} />
        </Box>
      </Box>

      <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", pt: "0.5rem", borderTop: "0.0625rem solid rgba(255,255,255,0.05)" }}>
        <Skeleton variant="rounded" width="4.75rem" height="0.8125rem" />
        <Skeleton variant="rounded" width="4.25rem" height="1.1875rem" sx={{ borderRadius: "0.375rem" }} />
      </Box>
    </Box>
  );
}

/** Structural skeleton matching CryptoMarketsHub (15rem sticky left sidebar + filter pills + 3-col market grid). */
export function CryptoHubSkeleton() {
  return (
    <Box
      sx={{
        display: "grid",
        gridTemplateColumns: { xs: "1fr", md: "15rem minmax(0, 1fr)" },
        gap: { xs: "1rem", md: "1.625rem" },
        alignItems: "start",
      }}
    >
      {/* Left Sidebar Skeleton: 10 Timeframes + Divider + CRYPTO header + 7 Coins */}
      <Box
        sx={{
          display: "flex",
          flexDirection: { xs: "row", md: "column" },
          gap: "0.25rem",
          overflow: "hidden",
        }}
      >
        {[4.25, 4.75, 5.25, 5, 5.5, 4.5, 5.25, 5.5, 4.75, 6.25].map((w, i) => (
          <Box
            key={`tf-${i}`}
            sx={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              height: "2.875rem",
              px: "0.875rem",
              borderRadius: "0.75rem",
              backgroundColor: i === 0 ? "rgba(255,255,255,0.07)" : "transparent",
              flexShrink: 0,
            }}
          >
            <Box sx={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
              <Skeleton variant="rounded" width="1.375rem" height="1.375rem" sx={{ borderRadius: "0.375rem" }} />
              <Skeleton variant="rounded" width={`${w}rem`} height="1rem" />
            </Box>
            {i < 3 && <Skeleton variant="rounded" width="1.5rem" height="0.875rem" />}
          </Box>
        ))}

        <Box
          sx={{
            display: { xs: "none", md: "block" },
            height: "0.0625rem",
            backgroundColor: "rgba(255,255,255,0.06)",
            my: "0.75rem",
          }}
        />
        <Box sx={{ display: { xs: "none", md: "block" }, px: "0.875rem", pb: "0.375rem" }}>
          <Skeleton variant="rounded" width="3.75rem" height="0.8125rem" />
        </Box>

        {[3.5, 4.75, 5.5, 5.75, 3.75, 4.5, 3.25].map((w, i) => (
          <Box
            key={`coin-${i}`}
            sx={{
              display: { xs: "none", md: "flex" },
              alignItems: "center",
              gap: "0.75rem",
              height: "2.875rem",
              px: "0.875rem",
              borderRadius: "0.75rem",
            }}
          >
            <Skeleton variant="circular" width="1.625rem" height="1.625rem" />
            <Skeleton variant="rounded" width={`${w}rem`} height="1rem" />
          </Box>
        ))}
      </Box>

      {/* Right Column Skeleton: "Crypto" heading + 5 Structure Filter Pills + 9 MarketCardSkeletons */}
      <Box sx={{ display: "flex", flexDirection: "column", gap: "1.125rem", minWidth: 0 }}>
        <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "0.625rem" }}>
          <Skeleton variant="rounded" width="5.5rem" height="1.875rem" sx={{ mr: "0.5rem" }} />
          {[3.5, 6.25, 7.25, 6.5, 5.75].map((w, i) => (
            <Skeleton
              key={`pill-${i}`}
              variant="rounded"
              width={`${w}rem`}
              height="2.625rem"
              sx={{ borderRadius: "999rem" }}
            />
          ))}
        </Box>

        <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(18.5rem, 1fr))", gap: "0.875rem" }}>
          {Array.from({ length: 9 }).map((_, i) => (
            <MarketCardSkeleton key={i} />
          ))}
        </Box>
      </Box>
    </Box>
  );
}

/** Neutral structural skeleton card matching PredictPositionsCard beside SpotlightHero. */
export function PredictPositionsCardSkeleton() {
  return (
    <Box
      sx={{
        height: { xs: "auto", lg: "23.5rem" },
        borderRadius: "0.875rem",
        p: "1.25rem",
        backgroundColor: "surfaceBg.section",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        gap: "0.875rem",
        minWidth: 0,
      }}
    >
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <Skeleton variant="rounded" width="7.5rem" height="1.25rem" />
        <Skeleton variant="rounded" width="4.75rem" height="1.75rem" sx={{ borderRadius: "999rem" }} />
      </Box>
      <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem" }}>
        <Skeleton variant="rounded" height="4.5rem" sx={{ borderRadius: "0.75rem" }} />
        <Skeleton variant="rounded" height="4.5rem" sx={{ borderRadius: "0.75rem" }} />
      </Box>
      <Box sx={{ display: "flex", flexDirection: "column", gap: "0.45rem" }}>
        <Skeleton variant="rounded" height="3.125rem" sx={{ borderRadius: "0.75rem" }} />
        <Skeleton variant="rounded" height="3.125rem" sx={{ borderRadius: "0.75rem" }} />
        <Skeleton variant="rounded" height="3.125rem" sx={{ borderRadius: "0.75rem" }} />
      </Box>
    </Box>
  );
}

/** Structural skeleton matching MarketDetailView (chart + order book + execution ticket). */
export function MarketDetailSkeleton() {
  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <Skeleton variant="rounded" width="7.25rem" height="2.25rem" sx={{ borderRadius: "999rem" }} />
      </Box>
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr", lg: "minmax(0, 1fr) 25.5rem" },
          gap: "1rem",
          alignItems: "start",
        }}
      >
        <Box sx={{ display: "flex", flexDirection: "column", gap: "1rem", minWidth: 0 }}>
          <Box sx={{ display: "flex", gap: "0.875rem", alignItems: "center" }}>
            <Skeleton variant="rounded" width="3.5rem" height="3.5rem" sx={{ borderRadius: "0.75rem", flexShrink: 0 }} />
            <Box sx={{ flex: 1, display: "flex", flexDirection: "column", gap: "0.45rem" }}>
              <Skeleton variant="rounded" width="11rem" height="0.95rem" />
              <Skeleton variant="rounded" width="76%" height="1.65rem" />
            </Box>
          </Box>
          <Box
            sx={{
              borderRadius: "0.875rem",
              p: { xs: "1rem", sm: "1.375rem" },
              backgroundColor: "surfaceBg.section",
              display: "flex",
              flexDirection: "column",
              gap: "1.125rem",
            }}
          >
            <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
              <Box sx={{ display: "flex", flexDirection: "column", gap: "0.45rem" }}>
                <Skeleton variant="rounded" width="9.5rem" height="2.125rem" />
                <Skeleton variant="rounded" width="8rem" height="1rem" />
              </Box>
              <Skeleton variant="rounded" width="4.5rem" height="2.125rem" sx={{ borderRadius: "0.625rem" }} />
            </Box>
            <Skeleton variant="rounded" width="100%" height="18.5rem" sx={{ borderRadius: "0.75rem" }} />
          </Box>
          <Box
            sx={{
              borderRadius: "0.875rem",
              p: "1rem 1.25rem",
              backgroundColor: "surfaceBg.section",
              display: "flex",
              flexDirection: "column",
              gap: "0.75rem",
            }}
          >
            <Skeleton variant="rounded" width="10rem" height="1.25rem" />
            <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: "0.875rem" }}>
              <Box sx={{ display: "flex", flexDirection: "column", gap: "0.35rem" }}>
                <Skeleton variant="rounded" height="1.75rem" />
                <Skeleton variant="rounded" height="1.75rem" />
                <Skeleton variant="rounded" height="1.75rem" />
                <Skeleton variant="rounded" height="1.75rem" />
              </Box>
              <Box sx={{ display: "flex", flexDirection: "column", gap: "0.35rem" }}>
                <Skeleton variant="rounded" height="1.75rem" />
                <Skeleton variant="rounded" height="1.75rem" />
                <Skeleton variant="rounded" height="1.75rem" />
                <Skeleton variant="rounded" height="1.75rem" />
              </Box>
            </Box>
          </Box>
        </Box>
        <Box
          sx={{
            borderRadius: "0.875rem",
            p: "1.25rem",
            backgroundColor: "surfaceBg.section",
            display: "flex",
            flexDirection: "column",
            gap: "1rem",
          }}
        >
          <Skeleton variant="rounded" height="2.875rem" sx={{ borderRadius: "0.875rem" }} />
          <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.625rem" }}>
            <Skeleton variant="rounded" height="4.25rem" sx={{ borderRadius: "0.875rem" }} />
            <Skeleton variant="rounded" height="4.25rem" sx={{ borderRadius: "0.875rem" }} />
          </Box>
          <Skeleton variant="rounded" height="8.5rem" sx={{ borderRadius: "0.875rem" }} />
          <Skeleton variant="rounded" height="5.5rem" sx={{ borderRadius: "0.875rem" }} />
          <Skeleton variant="rounded" height="3rem" sx={{ borderRadius: "0.875rem" }} />
        </Box>
      </Box>
    </Box>
  );
}
