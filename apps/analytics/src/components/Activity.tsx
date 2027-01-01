"use client";

import { useMemo, useState } from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { Area, Bar, CartesianGrid, ComposedChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { int, shortDay, usd } from "@/lib/format";
import type { Summary, WindowId } from "@/lib/types";
import { Card, Empty, Loading, Segmented } from "./ui";

type View = "volume" | "txs" | "wallets";
type Mode = "daily" | "cumulative";

const BLUE = "#5C84FF";
const EMERALD = "#37AE7F";
const GRID = "rgba(255, 255, 255, 0.05)";
const AXIS = { fill: "#78787D", fontSize: 11 };

type ChartRow = {
  x: string;
  txs: number;
  volumeUsd: number;
  newWallets: number;
  returningWallets: number;
  totalWallets: number;
  cumVolume: number;
  cumTxs: number;
};

function TooltipBox({
  active,
  payload,
  label,
  view,
  fmtX,
}: {
  active?: boolean;
  payload?: { name: string; value: number; color: string }[];
  label?: string;
  view: View;
  fmtX: (x: string) => string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <Box
      sx={{
        backgroundColor: "#141414",
        border: "1px solid #2A2A2A",
        borderRadius: "0.75rem",
        p: "0.625rem 0.75rem",
        boxShadow: "0 12px 28px rgba(0, 0, 0, 0.5)",
      }}
    >
      <Typography sx={{ fontSize: "0.71875rem", color: "#8E8E93", mb: "0.25rem" }}>
        {label ? fmtX(label) : ""}
      </Typography>
      {payload.map((p) => (
        <Box key={p.name} sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.875rem", mt: "0.2rem" }}>
          <Box sx={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
            <Box sx={{ width: "0.4375rem", height: "0.4375rem", borderRadius: "50%", backgroundColor: p.color }} />
            <Typography sx={{ fontSize: "0.78125rem", color: "#C7C7CC" }}>{p.name}</Typography>
          </Box>
          <Typography className="seidar-display" sx={{ fontSize: "0.8125rem", color: "#FFFFFF" }}>
            {view === "volume" ? usd(p.value, false) : int(p.value)}
          </Typography>
        </Box>
      ))}
    </Box>
  );
}

const hourLabel = (h: string) => `${h.slice(11, 13)}:00`;

function aggregateWeekly(
  days: { x: string; txs: number; volumeUsd: number; newWallets: number; returningWallets: number; totalWallets: number }[],
) {
  const out: typeof days = [];
  for (let i = 0; i < days.length; i += 7) {
    const slice = days.slice(i, i + 7);
    const last = slice[slice.length - 1];
    out.push({
      x: slice[0].x,
      txs: slice.reduce((s, d) => s + d.txs, 0),
      volumeUsd: slice.reduce((s, d) => s + d.volumeUsd, 0),
      newWallets: slice.reduce((s, d) => s + d.newWallets, 0),
      returningWallets: Math.max(...slice.map((d) => d.returningWallets)),
      totalWallets: last.totalWallets,
    });
  }
  return out;
}

/** Primary activity chart following the global time window (24h = hourly, 7d/30d = daily, long all-time = weekly). */
export default function Activity({ data, win }: { data: Summary | null; win: WindowId }) {
  const [pick, setView] = useState<View>("volume");
  const [mode, setMode] = useState<Mode>("daily");
  const hourly = win === "24h";
  const view: View = hourly && pick === "wallets" ? "volume" : pick;

  const { rows, weekly } = useMemo((): { rows: ChartRow[]; weekly: boolean } => {
    if (!data) return { rows: [], weekly: false };
    let isWeekly = false;
    let base: { x: string; txs: number; volumeUsd: number; newWallets: number; returningWallets: number; totalWallets: number }[];
    if (hourly) {
      base = data.hourly.map((h) => ({
        x: h.hour,
        txs: h.txs,
        volumeUsd: h.volumeUsd,
        newWallets: 0,
        returningWallets: 0,
        totalWallets: 0,
      }));
    } else {
      const d = data.daily.map((p) => ({
        x: p.day,
        txs: p.txs,
        volumeUsd: p.volumeUsd,
        newWallets: p.newWallets,
        returningWallets: Math.max(0, p.activeWallets - p.newWallets),
        totalWallets: p.totalWallets,
      }));
      if (win === "30d") base = d.slice(-30);
      else if (win === "7d") base = d.slice(-7);
      else {
        const first = data.daily.findIndex((p) => p.txs > 0 || p.newWallets > 0 || p.activeWallets > 0);
        base = d.slice(first < 0 ? -30 : Math.min(first, Math.max(0, d.length - 14)));
        if (base.length > 110) {
          base = aggregateWeekly(base);
          isWeekly = true;
        }
      }
    }

    const all = data.windows?.all;
    let v = (all?.volumeUsd ?? 0) - base.reduce((s, r) => s + r.volumeUsd, 0);
    let t = (all?.txs ?? 0) - base.reduce((s, r) => s + r.txs, 0);
    return {
      weekly: isWeekly,
      rows: base.map((r) => {
        v += r.volumeUsd;
        t += r.txs;
        return { ...r, cumVolume: Math.max(0, v), cumTxs: Math.max(0, t) };
      }),
    };
  }, [data, win, hourly]);

  const empty =
    view === "wallets"
      ? rows.every((r) => r.totalWallets === 0 && r.newWallets === 0 && r.returningWallets === 0)
      : rows.every((r) => r.txs === 0 && r.volumeUsd === 0);
  const fmtY = (v: number) => (view === "volume" ? usd(v) : int(v, true));
  const fmtX = hourly ? hourLabel : shortDay;
  const tickEvery = Math.max(1, Math.round(rows.length / 6));
  const periodLabel = hourly ? "Hourly" : weekly ? "Weekly" : "Daily";

  return (
    <Card sx={{ display: "flex", flexDirection: "column" }}>
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "0.75rem",
          flexWrap: "wrap",
          mb: "0.5rem",
        }}
      >
        <Segmented<View>
          value={view}
          onChange={setView}
          size="sm"
          options={[
            { id: "volume", label: "Volume" },
            { id: "txs", label: "Transactions" },
            ...(hourly ? [] : [{ id: "wallets" as const, label: "Wallets" }]),
          ]}
        />
        <Segmented<Mode>
          value={mode}
          onChange={setMode}
          size="sm"
          options={[
            { id: "daily", label: periodLabel },
            { id: "cumulative", label: "Cumulative" },
          ]}
        />
      </Box>

      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.75rem", flexWrap: "wrap", mb: "1rem" }}>
        <Typography sx={{ fontSize: "0.75rem", color: "#8E8E93" }}>
          {view === "wallets"
            ? mode === "daily"
              ? `${periodLabel} active wallets split by new vs returning (UTC)`
              : "Running total of unique wallets connected to Seidar (UTC)"
            : view === "volume"
              ? `${mode === "daily" ? periodLabel : "Cumulative"} USD value routed through Seidar (UTC)`
              : `${mode === "daily" ? periodLabel : "Cumulative"} confirmed mainnet transactions (UTC)`}
        </Typography>

        {view === "wallets" && mode === "daily" && (
          <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.875rem" }}>
            <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.35rem" }}>
              <Box sx={{ width: "0.5rem", height: "0.5rem", borderRadius: "2px", backgroundColor: EMERALD }} />
              <Typography sx={{ fontSize: "0.71875rem", color: "#8E8E93" }}>Returning</Typography>
            </Box>
            <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.35rem" }}>
              <Box sx={{ width: "0.5rem", height: "0.5rem", borderRadius: "2px", backgroundColor: BLUE }} />
              <Typography sx={{ fontSize: "0.71875rem", color: "#8E8E93" }}>New</Typography>
            </Box>
          </Box>
        )}
      </Box>

      <Box sx={{ position: "relative", height: { xs: "15.5rem", md: "19.5rem" }, width: "100%", mt: "auto" }}>
        {!data ? (
          <Loading h="100%" w="100%" />
        ) : empty ? (
          <Empty h="100%" text="No activity recorded in this window yet. Confirmed transactions appear here within minutes." />
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={rows} margin={{ top: 6, right: 6, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="seidarFillBlue" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={BLUE} stopOpacity={0.34} />
                  <stop offset="100%" stopColor={BLUE} stopOpacity={0.01} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke={GRID} vertical={false} />
              <XAxis dataKey="x" tick={AXIS} tickLine={false} axisLine={false} interval={tickEvery - 1} tickFormatter={fmtX} />
              <YAxis tick={AXIS} tickLine={false} axisLine={false} width={52} tickFormatter={fmtY} allowDecimals={false} />
              <Tooltip cursor={{ fill: "rgba(255, 255, 255, 0.035)" }} content={<TooltipBox view={view} fmtX={fmtX} />} />
              {view === "volume" &&
                (mode === "daily" ? (
                  <Bar dataKey="volumeUsd" name="Volume" fill={BLUE} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
                ) : (
                  <Area dataKey="cumVolume" name="Cumulative volume" stroke={BLUE} strokeWidth={2} fill="url(#seidarFillBlue)" type="monotone" isAnimationActive={false} />
                ))}
              {view === "txs" &&
                (mode === "daily" ? (
                  <Bar dataKey="txs" name="Transactions" fill={BLUE} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
                ) : (
                  <Area dataKey="cumTxs" name="Cumulative txs" stroke={BLUE} strokeWidth={2} fill="url(#seidarFillBlue)" type="monotone" isAnimationActive={false} />
                ))}
              {/* Avoid React.Fragment inside Recharts 2 (react-is 18 incompatibility with React 19). */}
              {view === "wallets" && mode === "daily" && (
                <Bar dataKey="returningWallets" stackId="w" name="Returning" fill={EMERALD} radius={[0, 0, 0, 0]} maxBarSize={22} isAnimationActive={false} />
              )}
              {view === "wallets" && mode === "daily" && (
                <Bar dataKey="newWallets" stackId="w" name="New" fill={BLUE} radius={[4, 4, 0, 0]} maxBarSize={22} isAnimationActive={false} />
              )}
              {view === "wallets" && mode === "cumulative" && (
                <Area dataKey="totalWallets" name="Total wallets" stroke={BLUE} strokeWidth={2} fill="url(#seidarFillBlue)" type="monotone" isAnimationActive={false} />
              )}
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </Box>
    </Card>
  );
}
