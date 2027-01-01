"use client";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { int, usd } from "@/lib/format";
import type { Summary } from "@/lib/types";
import { Card, Loading } from "./ui";

function Cell({
  label,
  value,
  sub,
  loading,
  bordered,
}: {
  label: string;
  value: string;
  sub: string;
  loading: boolean;
  bordered?: boolean;
}) {
  return (
    <Box
      sx={{
        display: "flex",
        flexDirection: "column",
        gap: "0.3rem",
        pl: { lg: bordered ? "1.25rem" : 0 },
        borderLeft: { lg: bordered ? "1px solid rgba(255, 255, 255, 0.06)" : "none" },
        pt: { xs: bordered ? "0.875rem" : 0, sm: 0 },
        borderTop: { xs: bordered ? "1px solid rgba(255, 255, 255, 0.06)" : "none", sm: "none" },
        minWidth: 0,
      }}
    >
      <Typography sx={{ fontSize: "0.75rem", fontWeight: 500, color: "#8E8E93" }}>{label}</Typography>
      {loading ? (
        <Loading h="1.5rem" w="55%" />
      ) : (
        <Typography className="seidar-display" sx={{ fontSize: "1.375rem", color: "#F5F5F5", lineHeight: 1.15 }}>
          {value}
        </Typography>
      )}
      <Typography sx={{ fontSize: "0.71875rem", color: "#78787D" }} noWrap>
        {loading ? "" : sub}
      </Typography>
    </Box>
  );
}

/** Compact bottom strip showing live Stellar ecosystem liquidity reachable through Seidar. */
export default function Coverage({ data }: { data: Summary | null }) {
  const c = data?.coverage;
  const loading = !data;
  const n = (v: number | null | undefined) => (v == null ? "—" : int(v));
  const tvlParts = [c?.lendTvlUsd, c?.dexTvlUsd, c?.vaultTvlUsd].filter((v): v is number => v != null);
  const totalTvl = tvlParts.length ? tvlParts.reduce((a, b) => a + b, 0) : null;
  const dexVenues = c?.dexVenues ?? 6;

  return (
    <Card>
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "0.75rem",
          flexWrap: "wrap",
          pb: "0.875rem",
          mb: "1rem",
          borderBottom: "1px solid rgba(255, 255, 255, 0.06)",
        }}
      >
        <Typography sx={{ fontSize: "0.71875rem", fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", color: "#8E8E93" }}>
          Stellar Coverage
        </Typography>
        <Typography sx={{ fontSize: "0.75rem", color: "#78787D" }}>
          Live protocol liquidity reachable through one Seidar interface
        </Typography>
      </Box>

      <Box
        sx={{
          display: "grid",
          gap: { xs: "0.875rem", sm: "1.25rem" },
          gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr", lg: "repeat(4, 1fr)" },
        }}
      >
        <Cell
          loading={loading}
          label="Reachable Liquidity"
          value={usd(totalTvl)}
          sub="Lending + DEX pools + vaults"
        />
        <Cell
          loading={loading}
          bordered
          label="Lending Markets"
          value={n(c?.lendMarkets)}
          sub={`${n(c?.lendPools)} pools · ${usd(c?.lendTvlUsd)} supplied`}
        />
        <Cell
          loading={loading}
          bordered
          label="DEX Pools"
          value={n(c?.dexPools)}
          sub={`${usd(c?.dexTvlUsd)} TVL across ${dexVenues} DEXs`}
        />
        <Cell
          loading={loading}
          bordered
          label="Vaults & Perps"
          value={c?.vaults != null ? `${n(c.vaults)} vaults` : "—"}
          sub={`${usd(c?.vaultTvlUsd)} TVL · ${n(c?.perpsMarkets)} perp ${c?.perpsMarkets === 1 ? "market" : "markets"}`}
        />
      </Box>
    </Card>
  );
}
