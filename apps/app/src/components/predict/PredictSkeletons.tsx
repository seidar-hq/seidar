"use client";

import Box from "@mui/material/Box";
import Skeleton from "@/components/common/Skeleton";

/** Neutral structural card skeleton for SpotlightHero matching exact banner height (23.5rem). */
export function SpotlightHeroSkeleton() {
  return (
    <Box sx={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
      <Box
        sx={{
          borderRadius: "1.25rem",
          overflow: "hidden",
          height: { xs: "22rem", lg: "23.5rem" },
          backgroundColor: "surfaceBg.section",
          border: "0.0625rem solid",
          borderColor: "border.main1000",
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
        borderRadius: "1rem",
        p: "0.9375rem",
        backgroundColor: "surfaceBg.section",
        border: "0.0625rem solid",
        borderColor: "border.main1000",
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
        borderRadius: "1.125rem",
        p: "1rem",
        backgroundColor: "surfaceBg.section",
        border: "0.0625rem solid",
        borderColor: "border.main1000",
        minHeight: "13.5rem",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        gap: "0.875rem",
      }}
    >
      <Box sx={{ display: "flex", alignItems: "flex-start", gap: "0.75rem" }}>
        <Skeleton variant="rounded" width="3rem" height="3rem" sx={{ borderRadius: "0.75rem", flexShrink: 0 }} />
        <Box sx={{ flex: 1, display: "flex", flexDirection: "column", gap: "0.4rem" }}>
          <Skeleton variant="rounded" width="95%" height="0.95rem" />
          <Skeleton variant="rounded" width="68%" height="0.95rem" />
        </Box>
      </Box>

      <Box sx={{ display: "flex", flexDirection: "column", gap: "0.625rem" }}>
        <Box sx={{ display: "flex", gap: "0.2rem" }}>
          <Skeleton variant="rounded" width="64%" height="0.45rem" sx={{ borderRadius: "0.25rem" }} />
          <Skeleton variant="rounded" width="36%" height="0.45rem" sx={{ borderRadius: "0.25rem" }} />
        </Box>
        <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem" }}>
          <Skeleton variant="rounded" width="100%" height="2.625rem" sx={{ borderRadius: "0.75rem" }} />
          <Skeleton variant="rounded" width="100%" height="2.625rem" sx={{ borderRadius: "0.75rem" }} />
        </Box>
      </Box>

      <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", pt: "0.5rem", borderTop: "0.0625rem solid", borderColor: "border.main1000" }}>
        <Skeleton variant="rounded" width="4.5rem" height="0.75rem" />
        <Skeleton variant="rounded" width="4rem" height="1.125rem" sx={{ borderRadius: "0.375rem" }} />
      </Box>
    </Box>
  );
}
