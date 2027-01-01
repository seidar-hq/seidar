"use client";

import { useRouter } from "next/navigation";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import DataTable, { EmptyState, type Column } from "@/components/common/DataTable";
import { fmtCents, usePredictPortfolios, type PredictPosition } from "@/components/predict/usePredict";
import { formatAmount, formatUsd } from "@/lib/format";
import { useWallet, walletLabel } from "@/wallet/WalletContext";

type Row = PredictPosition & { wallet: string };

const T = ({ children, color = "common.black" }: { children: React.ReactNode; color?: string }) => (
  <Typography variant="body1" sx={{ color }}>
    {children}
  </Typography>
);

const pnlColor = (v: number) => (v > 0 ? "green.main" : v < 0 ? "error.main" : "common.black");

/** Prediction market positions for the wallets Portfolio covers. */
export default function PredictPositions({ addresses, fill = false }: { addresses: string[]; fill?: boolean }) {
  const router = useRouter();
  const { wallets } = useWallet();
  const { byAddress, loading } = usePredictPortfolios(addresses);
  if (!addresses.length) return <EmptyState message="Connect a wallet to view your prediction positions." />;

  const rows: Row[] = addresses.flatMap((a) => {
    const p = byAddress[`predict:acct:${a}`];
    if (!p?.ok) return [];
    return [...(p.claimable ?? []), ...(p.open ?? []), ...(p.resolving ?? [])].map((pos) => ({ ...pos, wallet: a }));
  });
  const multi = addresses.length > 1;
  const name = (a: string) => {
    const w = wallets.find((x) => x.address === a);
    return w ? walletLabel(w) : a.slice(0, 6);
  };

  const cols: Column<Row>[] = [
    {
      id: "market",
      header: "Market",
      cell: (r) => (
        <Box sx={{ display: "flex", alignItems: "center", gap: "0.625rem" }}>
          {r.image && (
            <Box
              component="img"
              src={r.image}
              alt=""
              sx={{ width: "2.25rem", height: "2.25rem", borderRadius: "0.5rem", objectFit: "cover", flexShrink: 0 }}
            />
          )}
          <Box sx={{ minWidth: 0 }}>
            <T>
              {r.title}{" "}
              <Box
                component="span"
                sx={{ color: r.outcome.toLowerCase().includes("no") ? "error.main" : "green.main", fontWeight: 700 }}
              >
                {r.outcome}
              </Box>
            </T>
            <Typography variant="caption" color="grey.200">
              {r.status === "claimable" ? "Won · Claimable" : "Polymarket"}
              {multi ? ` · ${name(r.wallet)}` : ""}
            </Typography>
          </Box>
        </Box>
      ),
    },
    { id: "shares", header: "Shares", cell: (r) => <T>{formatAmount(r.shares, 2)}</T> },
    { id: "value", header: "Value", cell: (r) => <T>{formatUsd(r.valueUsd)}</T>, sortValue: (r) => r.valueUsd },
    { id: "odds", header: "Entry / Now", cell: (r) => <T>{fmtCents(r.avgPrice)} / {fmtCents(r.curPrice)}</T> },
    {
      id: "pnl",
      header: "Net PnL",
      cell: (r) => (
        <T color={pnlColor(r.pnlUsd)}>
          {r.pnlUsd >= 0 ? "+" : ""}
          {formatUsd(r.pnlUsd)} ({r.pnlPct.toFixed(1)}%)
        </T>
      ),
      sortValue: (r) => r.pnlUsd,
    },
  ];

  return (
    <DataTable
      skeletonId="portfolio-predict"
      from="portfolio"
      fill={fill}
      columns={cols}
      rows={rows}
      isLoading={loading && rows.length === 0}
      emptyDataText="No open prediction positions"
      onRowClick={(r) => router.push(`/trade/predict?event=${encodeURIComponent(r.eventSlug)}`)}
      getRowId={(r) => `${r.wallet}:${r.tokenId}`}
    />
  );
}
