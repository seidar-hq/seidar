"use client";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { ago, deltaPct, int, pct, ratio, usd } from "@/lib/format";
import type { Summary, WindowId } from "@/lib/types";
import { Card, DeltaPill, Loading, MetaPill, Segmented } from "./ui";

export const WINDOWS: { id: WindowId; label: string; short: string; phrase: string }[] = [
  { id: "all", label: "All time", short: "all time", phrase: "all time" },
  { id: "30d", label: "30D", short: "30d", phrase: "in the last 30d" },
  { id: "7d", label: "7D", short: "7d", phrase: "in the last 7d" },
  { id: "24h", label: "24H", short: "24h", phrase: "in the last 24h" },
];

/** Top page hero bar: title, live status, and global time-window selector. */
export function HeroBar({
  data,
  error,
  win,
  onWin,
}: {
  data: Summary | null;
  error: string | null;
  win: WindowId;
  onWin: (w: WindowId) => void;
}) {
  const dot = error ? "#E85B5B" : "#37AE7F";
  return (
    <Box
      sx={{
        display: "flex",
        alignItems: { xs: "flex-start", md: "flex-end" },
        justifyContent: "space-between",
        flexDirection: { xs: "column", md: "row" },
        gap: "1rem",
        mb: "1.25rem",
      }}
    >
      <Box sx={{ minWidth: 0 }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
          <Typography
            component="h1"
            sx={{
              fontSize: { xs: "1.5rem", sm: "1.75rem" },
              fontWeight: 600,
              letterSpacing: "-0.03em",
              lineHeight: 1.15,
              color: "#FFFFFF",
            }}
          >
            Protocol Activity
          </Typography>
          <Box
            sx={{
              display: "inline-flex",
              alignItems: "center",
              gap: "0.4rem",
              px: "0.625rem",
              height: "1.625rem",
              borderRadius: "9999px",
              backgroundColor: "#111111",
              border: "1px solid rgba(255, 255, 255, 0.08)",
            }}
          >
            <Box sx={{ width: "0.4rem", height: "0.4rem", borderRadius: "50%", backgroundColor: dot, boxShadow: `0 0 0.45rem ${dot}` }} />
            <Typography sx={{ fontSize: "0.75rem", fontWeight: 500, color: "#C7C7CC" }}>
              {error ? "Unavailable" : data ? `Live · ${ago(data.generatedAt)}` : "Loading…"}
            </Typography>
          </Box>
        </Box>
        <Typography sx={{ fontSize: "0.84375rem", color: "#8E8E93", mt: "0.35rem", lineHeight: 1.45 }}>
          Verified Stellar mainnet volume, transactions, and wallet activity routed through Seidar.
        </Typography>
      </Box>

      <Segmented<WindowId>
        value={win}
        onChange={onWin}
        options={WINDOWS.map((w) => ({ id: w.id, label: w.label }))}
      />
    </Box>
  );
}

function KpiTile({
  label,
  value,
  sub,
  badge,
  accentDot,
  loading,
}: {
  label: string;
  value: string;
  sub: string;
  badge?: React.ReactNode;
  accentDot?: string;
  loading: boolean;
}) {
  return (
    <Card sx={{ display: "flex", flexDirection: "column", justifyContent: "space-between", gap: "0.75rem" }}>
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem" }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: "0.45rem", minWidth: 0 }}>
          {accentDot && <Box sx={{ width: "0.4375rem", height: "0.4375rem", borderRadius: "50%", backgroundColor: accentDot, flexShrink: 0 }} />}
          <Typography sx={{ fontSize: "0.8125rem", fontWeight: 500, color: "#8E8E93" }} noWrap>
            {label}
          </Typography>
        </Box>
        {!loading && badge}
      </Box>

      {loading ? (
        <Loading h="2.125rem" w="60%" />
      ) : (
        <Typography
          className="seidar-display"
          sx={{
            fontSize: { xs: "1.75rem", md: "2.125rem" },
            lineHeight: 1.08,
            color: "#FFFFFF",
          }}
        >
          {value}
        </Typography>
      )}

      <Typography sx={{ fontSize: "0.75rem", color: "#78787D", minHeight: "1.05rem" }} noWrap>
        {loading ? "" : sub}
      </Typography>
    </Card>
  );
}

export function Kpis({ data, win }: { data: Summary | null; win: WindowId }) {
  const w = data?.windows?.[win];
  const prev = w?.prev;
  const meta = WINDOWS.find((x) => x.id === win) ?? WINDOWS[0];
  const loading = !w;

  const avgTx = w && w.txs > 0 ? usd(w.volumeUsd / w.txs) : null;
  const txPerWallet = w ? ratio(w.txs, w.transactingWallets) : null;
  const conversion = w && w.activeWallets > 0 ? pct(w.transactingWallets, w.activeWallets) : null;

  return (
    <Box
      sx={{
        display: "grid",
        gap: "0.875rem",
        gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr", lg: "repeat(4, 1fr)" },
      }}
    >
      <KpiTile
        loading={loading}
        accentDot="#5C84FF"
        label="Volume"
        value={usd(w?.volumeUsd)}
        badge={<DeltaPill delta={deltaPct(w?.volumeUsd, prev?.volumeUsd)} />}
        sub={`USD routed ${meta.phrase}`}
      />
      <KpiTile
        loading={loading}
        label="Transactions"
        value={int(w?.txs)}
        badge={<DeltaPill delta={deltaPct(w?.txs, prev?.txs)} />}
        sub={avgTx ? `Avg ${avgTx} per tx` : `Confirmed on mainnet ${meta.phrase}`}
      />
      <KpiTile
        loading={loading}
        label="Active Wallets"
        value={int(w?.activeWallets)}
        badge={<DeltaPill delta={deltaPct(w?.activeWallets, prev?.activeWallets)} />}
        sub={
          win === "all"
            ? "Total unique wallets seen"
            : `${int(w?.newWallets)} new · ${int(data?.totals.wallets)} total`
        }
      />
      <KpiTile
        loading={loading}
        label="Transacting Wallets"
        value={int(w?.transactingWallets)}
        badge={conversion ? <MetaPill text={`${conversion} of active`} /> : null}
        sub={txPerWallet ? `${txPerWallet} txs / signing wallet` : `Unique signers ${meta.phrase}`}
      />
    </Box>
  );
}
