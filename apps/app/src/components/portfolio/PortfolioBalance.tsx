"use client";

import { useMemo, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import Divider from "@mui/material/Divider";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import { Measured, MeasuredBlock } from "@/components/common/Skeleton";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { alpha, styled, useTheme } from "@mui/material/styles";
import CheckCircleRoundedIcon from "@mui/icons-material/CheckCircleRounded";
import KeyboardArrowDown from "@mui/icons-material/KeyboardArrowDown";
import {
  Bar,
  BarChart,
  Cell,
  LabelList,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip as ChartTooltip,
  XAxis,
  YAxis,
} from "recharts";
import ZoomChart from "@/components/common/ZoomChart";
import PeriodButtons, { type Period } from "@/components/common/PeriodButtons";
import { SectionHeaderLeft, SectionHeaderRow, VerticalRule } from "@/components/common/SectionCard";
import Tabs, { type TabItem } from "@/components/common/Tabs";
import TokenLogo from "@/components/common/TokenLogo";
import { formatUsd } from "@/lib/format";
import type { Portfolio } from "@/portfolio/usePortfolio";
import { usePerformance, usePortfolioSeries, usePriceChanges, type Range, type SeriesPoint } from "@/portfolio/useSeries";
import Shimmer from "@/components/common/Shimmer";

type View = "all" | "assets" | "positions";

const VIEW_LABEL: Record<View, string> = { all: "All Assets + Positions", assets: "Assets", positions: "Positions" };

const TABS: TabItem[] = [
  { id: "timeline", label: "Timeline" },
  { id: "allocation", label: "Allocation" },
  { id: "performer", label: "Performer" },
];

const TIMELINE_PERIODS: Period<Range>[] = [
  { value: "1d", label: "24h" },
  { value: "7d", label: "7d" },
  { value: "30d", label: "30d" },
  { value: "90d", label: "90d" },
  { value: "1y", label: "1y" },
];

const PERFORMER_PERIODS: Period<Range>[] = [
  { value: "1h", label: "1h" },
  { value: "1d", label: "24h" },
  { value: "7d", label: "7d" },
  { value: "14d", label: "14d" },
  { value: "30d", label: "30d" },
  { value: "1y", label: "1y" },
];

const RANGE_LABEL: Record<Range, string> = {
  "1h": "1h",
  "1d": "24h",
  "7d": "7d",
  "14d": "14d",
  "30d": "30d",
  "90d": "90d",
  "1y": "1y",
};

// Sits straight on the outer portfolio card (no inner card of its own).
const Panel = styled(Box)({ position: "relative", zIndex: 1, flex: 1, minHeight: 0, display: "flex", flexDirection: "column", gap: "1rem" });

const Empty = ({ text, minHeight = "24.5rem" }: { text: string; minHeight?: string }) => (
  <Box sx={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight, mt: "1rem" }}>
    <Typography variant="subtitle2" color="grey.200">
      {text}
    </Typography>
  </Box>
);

const compactUsd = (v: number) => {
  const a = Math.abs(v);
  if (a >= 1e9) return `$${(v / 1e9).toFixed(1)}B`;
  if (a >= 1e6) return `$${(v / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `$${(v / 1e3).toFixed(1)}K`;
  if (a >= 0.01) return `$${v.toFixed(a >= 100 ? 0 : 2)}`;
  if (a === 0) return "$0.00";
  return `$${v.toPrecision(2)}`;
};

const valueOf = (p: { assets: number; positions: number }, view: View) =>
  view === "assets" ? p.assets : view === "positions" ? p.positions : p.assets + p.positions;

function Timeline({
  view,
  range,
  onRangeChange,
  series,
  loading,
  dataLoading,
}: {
  view: View;
  range: Range;
  onRangeChange: (r: Range) => void;
  series: SeriesPoint[];
  loading: boolean;
  dataLoading: boolean;
}) {
  const theme = useTheme();
  // Wait for both the active view's balances/positions and chart history so the chart never goes live before the headline total.
  const busy = dataLoading || (series.length === 0 && loading);
  // One line for the chosen view (assets + positions together, assets only, or positions only),
  // green when it ends the period above where it started and red when below.
  const points = series.map((p) => ({ t: p.time, v: valueOf(p, view) }));
  const up = points.length < 2 || points[points.length - 1].v >= points[0].v;
  const color = up ? theme.palette.green.main : theme.palette.error.main;
  const label = VIEW_LABEL[view];

  let body: React.ReactNode;
  if (busy) body = null;
  else if (series.length === 0) body = <Empty text="No price history available for these assets yet." />;
  else
    body = (
      <ZoomChart
        height="24.5rem"
        scales="shared"
        fixed
        fadeAfterCrosshair
        format={compactUsd}
        intraday={range === "1d" || range === "7d"}
        fitKey={`${range}:${view}`}
        series={[{ id: view, label, color, kind: "area" as const, points }]}
      />
    );

  return (
    <Box>
      <Box sx={{ position: "relative" }}>
        <MeasuredBlock loading={busy} height="24.5rem">
          {body}
        </MeasuredBlock>
        {!dataLoading && loading && series.length > 0 && (
          <Box sx={{ position: "absolute", top: "0.5rem", right: "0.5rem" }}>
            <CircularProgress size={16} />
          </Box>
        )}
      </Box>
      <PeriodButtons periods={TIMELINE_PERIODS} value={range} onChange={onRangeChange} />
    </Box>
  );
}

type Slice = { key: string; name: string; code: string; issuer: string | null; usd: number; pct: number; others?: Slice[] };

/** Stand-in slices drawn while the allocation first loads, so its skeleton has the real layout. */
const SAMPLE_SLICES: Slice[] = [40, 25, 15, 12, 8].map((pct, i) => ({ key: `sample-${i}`, name: "Sample", code: "SAMPLE", issuer: null, usd: pct * 100, pct }));

function Allocation({ portfolio, view, dataLoading }: { portfolio: Portfolio; view: View; dataLoading: boolean }) {
  const theme = useTheme();
  const colors = view === "positions" ? theme.palette.chart.yieldPie : theme.palette.chart.pie;

  const slices = useMemo<Slice[]>(() => {
    const rows: Omit<Slice, "pct">[] = [];
    if (view !== "positions")
      for (const t of portfolio.assets)
        if (t.usd > 0) rows.push({ key: `a:${t.code}:${t.issuer}`, name: t.code, code: t.code, issuer: t.issuer, usd: t.usd });
    if (view !== "assets") {
      for (const r of portfolio.supplied)
        rows.push({
          key: `s:${r.wallet}:${r.pool}:${r.code}`,
          name: r.kind === "lp" ? `${r.code} LP` : `${r.code} · ${r.label}`,
          code: r.kind === "lp" ? (r.legs?.[0]?.code ?? r.code) : r.code,
          issuer: r.kind === "lp" ? (r.legs?.[0]?.issuer ?? null) : r.issuer,
          usd: r.usd,
        });
      for (const v of portfolio.vaults)
        rows.push({
          key: `v:${v.wallet}:${v.vault}`,
          name: v.name,
          code: v.underlying[0]?.code ?? "V",
          issuer: v.underlying[0]?.issuer ?? null,
          usd: v.usd,
        });
    }
    const total = rows.reduce((s, r) => s + r.usd, 0);
    if (total <= 0) return [];
    const all = rows.map((r) => ({ ...r, pct: (r.usd / total) * 100 })).sort((a, b) => b.usd - a.usd);
    const big = all.filter((r) => r.pct >= 1);
    const small = all.filter((r) => r.pct < 1);
    if (small.length)
      big.push({
        key: "other",
        name: "Other",
        code: "…",
        issuer: null,
        usd: small.reduce((s, r) => s + r.usd, 0),
        pct: small.reduce((s, r) => s + r.pct, 0),
        others: small,
      });
    return big;
  }, [portfolio.assets, portfolio.supplied, portfolio.vaults, view]);

  // Keep the placeholder active until the view's assets/positions have finished loading.
  const first = dataLoading;
  if (!first && slices.length === 0)
    return <Empty text={view === "positions" ? "No open positions in this portfolio." : "No assets available in your wallet."} minHeight="19.85rem" />;
  const shown = first ? SAMPLE_SLICES : slices;

  return (
    <Measured loading={first} id={`portfolio-allocation-${view}`}>
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          gap: "2rem",
          mt: "1rem",
          minHeight: "19.85rem",
          [theme.breakpoints.down("md")]: { flexDirection: "column" },
        }}
      >
        <Box skullet-block="" sx={{ width: "15rem", minWidth: "15rem", height: "15rem", borderRadius: "50%" }}>
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={shown}
                dataKey="usd"
                nameKey="name"
                innerRadius="48%"
                outerRadius="96%"
                paddingAngle={0.5}
                cornerRadius={4}
                stroke="none"
                isAnimationActive={false}
              >
                {shown.map((s, i) => (
                  <Cell key={s.key} fill={colors[i % colors.length]} />
                ))}
              </Pie>
              <ChartTooltip
                content={({ active, payload }) => {
                  const s = active ? (payload?.[0]?.payload as Slice | undefined) : undefined;
                  if (!s) return null;
                  return (
                    <Box sx={{ p: "0.75rem", borderRadius: "0.75rem", backgroundColor: "surfaceBg.main", minWidth: "12rem" }}>
                      <Box sx={{ display: "flex", justifyContent: "space-between", gap: "1rem" }}>
                        <Typography variant="subtitle1" color="common.black">
                          {s.name}
                        </Typography>
                        <Typography variant="subtitle1" color="primary.main">
                          {s.pct.toFixed(2)}%
                        </Typography>
                      </Box>
                      {s.others?.map((o) => (
                        <Box key={o.key} sx={{ display: "flex", justifyContent: "space-between", gap: "1rem", mt: "0.25rem" }}>
                          <Typography variant="caption" color="grey.200">
                            {o.name}
                          </Typography>
                          <Typography variant="caption" color="primary.main">
                            {o.pct.toFixed(2)}%
                          </Typography>
                        </Box>
                      ))}
                    </Box>
                  );
                }}
              />
            </PieChart>
          </ResponsiveContainer>
        </Box>
        <Box
          sx={{
            flex: 1,
            minWidth: 0,
            maxHeight: "19rem",
            overflowY: "auto",
            display: "grid",
            gridTemplateColumns: { xs: "1fr", lg: "1fr 1fr" },
            columnGap: "2.5rem",
            width: "100%",
          }}
        >
          {shown.map((s, i) => (
            <Box key={s.key}>
              <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.75rem" }}>
                <Box sx={{ display: "flex", alignItems: "center", gap: "0.625rem", minWidth: 0 }}>
                  <Box sx={{ width: "0.5rem", height: "0.5rem", borderRadius: "50%", flexShrink: 0, backgroundColor: colors[i % colors.length] }} />
                  {s.key !== "other" && <TokenLogo code={s.code} issuer={s.issuer} size="2.25rem" />}
                  <Typography variant="body3" color="common.black" noWrap>
                    {s.name}
                  </Typography>
                </Box>
                <Box sx={{ display: "flex", flexDirection: "column", alignItems: "flex-end" }}>
                  <Typography variant="body1" sx={{ fontWeight: 500, color: "primary.main" }}>
                    {s.pct.toFixed(2)}%
                  </Typography>
                  <Typography variant="caption" color="grey.200">
                    {formatUsd(s.usd)}
                  </Typography>
                </Box>
              </Box>
              <Divider sx={{ opacity: 0.5, my: "0.75rem" }} />
            </Box>
          ))}
        </Box>
      </Box>
    </Measured>
  );
}

const Rule = ({ flip }: { flip?: boolean }) => {
  const theme = useTheme();
  return (
    <Box
      sx={{
        flex: 1,
        height: "0.0625rem",
        background: `linear-gradient(${flip ? "90deg" : "270deg"}, ${theme.palette.overlay.white20}, transparent)`,
      }}
    />
  );
};

type Mover = { key: string; code: string; issuer: string | null; usd: number; change: number; usdChange: number; label: string };

/** Stand-in movers drawn while performance first loads. */
const SAMPLE_MOVERS: Mover[] = [5, 4, 3, 2, 1].map((v, i) => ({ key: `sample-${i}`, code: "SAMPLE", issuer: null, usd: v * 100, change: v, usdChange: v * 10, label: "+$00.00" }));

function MoverChart({ rows, good }: { rows: Mover[]; good: boolean }) {
  const theme = useTheme();
  const color = good ? theme.palette.green.main : theme.palette.error.main;
  const max = Math.max(...rows.map((r) => Math.abs(r.usdChange)), 0) * 1.05;
  const data = rows.map((r) => ({ ...r, bar: Math.abs(r.usdChange) }));
  return (
    <ResponsiveContainer width="100%" height={rows.length * 40 + 20}>
      <BarChart data={data} layout="vertical" margin={{ top: 10, right: 80, bottom: 10, left: 0 }}>
        <XAxis type="number" domain={[0, max || 1]} hide />
        <YAxis
          type="category"
          dataKey="key"
          width={110}
          axisLine={{ stroke: theme.palette.border.main600 }}
          tickLine={false}
          tick={({ x, y, payload }: { x: number; y: number; payload: { value: string } }) => {
            const r = rows.find((m) => m.key === payload.value);
            if (!r) return <g />;
            return (
              <g transform={`translate(${x},${y})`}>
                <foreignObject x={-106} y={-16} width={102} height={32}>
                  <Box sx={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: "0.5rem", height: "100%", pr: "0.25rem" }}>
                    <Typography variant="body3" color="common.black" noWrap>
                      {r.code}
                    </Typography>
                    <TokenLogo code={r.code} issuer={r.issuer} size="2rem" />
                  </Box>
                </foreignObject>
              </g>
            );
          }}
        />
        <ChartTooltip
          cursor={{ fill: alpha(theme.palette.common.white, 0.05) }}
          content={({ active, payload }) => {
            const r = active ? (payload?.[0]?.payload as Mover | undefined) : undefined;
            if (!r) return null;
            return (
              <Box sx={{ p: "0.5rem", borderRadius: "0.5rem", backgroundColor: "surfaceBg.main", minWidth: "8.75rem" }}>
                <Typography variant="subtitle2">{r.code}</Typography>
                <Typography variant="subtitle4" color={r.change >= 0 ? "success.main" : "error.main"}>
                  {r.change >= 0 ? "+" : ""}
                  {r.change.toFixed(2)}%
                </Typography>
              </Box>
            );
          }}
        />
        <Bar dataKey="bar" barSize={16} minPointSize={1} isAnimationActive={false}>
          {data.map((r, i) => (
            <Cell key={r.key} fill={alpha(color, Math.max(0.1, 1 - i * 0.25))} />
          ))}
          <LabelList dataKey="label" position="right" style={{ fill: theme.palette.grey[200], fontSize: "0.875rem", fontWeight: 500 }} />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

function Performer({ portfolio, range, onRangeChange, dataLoading }: { portfolio: Portfolio; range: Range; onRangeChange: (r: Range) => void; dataLoading: boolean }) {
  const { changes, loading } = usePriceChanges(portfolio.exposures, range);

  const { best, worst } = useMemo(() => {
    const movers: Mover[] = [];
    for (const e of portfolio.exposures) {
      const usd = (e.assets + e.positions) * e.price;
      const c = changes[e.key];
      if (c == null || c === 0 || usd <= 0) continue;
      const usdChange = (usd * c) / 100;
      movers.push({
        key: e.key,
        code: e.code,
        issuer: e.issuer,
        usd,
        change: c,
        usdChange,
        label: `${usdChange >= 0 ? "+" : "-"}${formatUsd(Math.abs(usdChange))}`,
      });
    }
    return {
      best: movers.filter((m) => m.change > 0).sort((a, b) => b.usdChange - a.usdChange).slice(0, 5),
      worst: movers.filter((m) => m.change < 0).sort((a, b) => a.usdChange - b.usdChange).slice(0, 5),
    };
  }, [portfolio.exposures, changes]);

  // First load: both columns drawn from stand-in movers for skullet to measure.
  const first = dataLoading || (loading && !best.length && !worst.length);

  const column = (title: string, rows: Mover[], good: boolean) => (
    <Box sx={{ pb: "1.25rem" }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: "1rem", mb: "1rem" }}>
        <Rule />
        <Typography variant="subtitle5" sx={{ color: "common.black", textTransform: "uppercase", whiteSpace: "nowrap" }}>
          {title}
        </Typography>
        <Rule flip />
      </Box>
      {rows.length === 0 ? (
        <Empty text={`No ${good ? "best" : "worst"} performers available`} minHeight="13.75rem" />
      ) : (
        <MoverChart rows={rows} good={good} />
      )}
    </Box>
  );

  return (
    <Box sx={{ pt: "1rem" }}>
      <Measured loading={first} id="portfolio-performers">
        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" }, gap: "1.5rem", minHeight: "16.75rem" }}>
          {column("Best Performer", first ? SAMPLE_MOVERS : best, true)}
          {column("Worst Performer", first ? SAMPLE_MOVERS : worst, false)}
        </Box>
      </Measured>
      <PeriodButtons periods={PERFORMER_PERIODS} value={range} onChange={onRangeChange} />
    </Box>
  );
}

/** Portfolio Balance card: timeline, allocation and best/worst performers for the selected portfolio. */
export default function PortfolioBalance({ portfolio }: { portfolio: Portfolio }) {
  const theme = useTheme();
  const [tab, setTab] = useState("timeline");
  const [view, setView] = useState<View>("all");
  const [timelineRange, setTimelineRange] = useState<Range>("1d");
  const [performerRange, setPerformerRange] = useState<Range>("1d");
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const activeRange = tab === "performer" ? performerRange : timelineRange;
  const { series: timelineSeries, loading: seriesLoading } = usePortfolioSeries(
    portfolio.exposures,
    timelineRange,
    portfolio.totals,
  );
  const fallbackPerf = usePerformance(portfolio.exposures, activeRange, tab === "performer" ? "all" : view);
  const perf = useMemo(() => {
    if (tab !== "performer" && timelineSeries.length >= 2) {
      const base = valueOf(timelineSeries[0], view);
      const end = valueOf(timelineSeries[timelineSeries.length - 1], view);
      const delta = end - base;
      const pct = base > 0 ? (delta / base) * 100 : 0;
      return { base, delta, pct, loading: false };
    }
    return fallbackPerf;
  }, [tab, timelineSeries, view, fallbackPerf]);
  const activeView: View = tab === "performer" ? "all" : view;
  const dataLoading = activeView === "positions" ? portfolio.positionsLoading : portfolio.assetsLoading;
  const headlineUsd =
    activeView === "assets"
      ? portfolio.totals.assetsUsd
      : activeView === "positions"
        ? portfolio.totals.positionsUsd
        : portfolio.totals.totalUsd;

  return (
    <Panel>
      <SectionHeaderRow sx={{ alignItems: "flex-start" }}>
        <SectionHeaderLeft sx={{ alignItems: "flex-start" }}>
          {/* Net worth and its move over the active period, in place of a title. */}
          <Box>
            <Typography component="div" sx={{ fontSize: { xs: "1.5rem", sm: "1.75rem" }, fontWeight: 700, color: "common.black", lineHeight: 1.15, letterSpacing: "-0.02em" }}>
              <Shimmer on={dataLoading} width="10rem" height="2rem">
                {formatUsd(headlineUsd)}
              </Shimmer>
            </Typography>
            {!dataLoading && !perf.loading && perf.base > 0 && (
              <Typography sx={{ mt: "0.125rem", fontSize: "0.875rem", whiteSpace: "nowrap" }}>
                <Box component="span" sx={{ color: perf.delta >= 0 ? "green.main" : "error.main" }}>
                  {perf.delta >= 0 ? "+" : "−"}
                  {formatUsd(Math.abs(perf.delta))} ({perf.pct >= 0 ? "+" : "−"}
                  {Math.abs(perf.pct).toFixed(2)}%)
                </Box>
                <Box component="span" sx={{ color: "grey.200", ml: "0.5rem" }}>
                  {RANGE_LABEL[activeRange]}
                </Box>
              </Typography>
            )}
          </Box>
          {tab !== "performer" && (
            <>
              <VerticalRule sx={{ mt: "0.25rem" }} />
              <Tooltip
                arrow
                placement="top"
                title="Assets are tokens in your wallets. Positions are funds deployed in protocols: lending supply, pool liquidity and vaults, minus borrowing."
              >
                <Button
                  onClick={(e) => setAnchor(e.currentTarget)}
                  sx={{ gap: "0.5rem", p: 0, minWidth: 0, height: "2rem", textTransform: "none", "&:hover": { backgroundColor: "transparent" } }}
                >
                  <Typography variant="body1" sx={{ color: "primary.main", whiteSpace: "nowrap", fontSize: "0.875rem" }}>
                    {VIEW_LABEL[view]}
                  </Typography>
                  <KeyboardArrowDown sx={{ fontSize: "1.25rem", color: "primary.main" }} />
                </Button>
              </Tooltip>
              <Menu
                anchorEl={anchor}
                open={!!anchor}
                onClose={() => setAnchor(null)}
                slotProps={{
                  paper: {
                    elevation: 0,
                    sx: {
                      mt: "0.5rem",
                      width: "16rem",
                      p: "0.5rem",
                      backgroundColor: theme.palette.overlay.white08,
                      backgroundImage: "none",
                      border: `0.0625rem solid ${theme.palette.overlay.white08}`,
                      borderRadius: "1.25rem",
                      backdropFilter: "blur(2.6875rem)",
                      boxShadow: `0 0 1.25rem ${theme.palette.shadow.heavy}`,
                    },
                  },
                  list: { sx: { p: 0, display: "flex", flexDirection: "column", gap: "0.5rem" } },
                }}
              >
                {(Object.keys(VIEW_LABEL) as View[]).map((v) => (
                  <MenuItem
                    key={v}
                    selected={view === v}
                    onClick={() => {
                      setView(v);
                      setAnchor(null);
                    }}
                    sx={{
                      display: "flex",
                      justifyContent: "space-between",
                      height: "3rem",
                      borderRadius: "0.5rem",
                      px: "0.75rem",
                      "&.Mui-selected, &.Mui-selected:hover": { backgroundColor: "grey.800" },
                    }}
                  >
                    <Typography variant="subtitle1" sx={{ color: "sidebar.heading" }}>
                      {VIEW_LABEL[v]}
                    </Typography>
                    {view === v ? (
                      <CheckCircleRoundedIcon sx={{ fontSize: "1rem", color: "primary.main" }} />
                    ) : (
                      <Box sx={{ width: "1rem", height: "1rem", borderRadius: "50%", border: `0.0625rem solid ${theme.palette.overlay.white20}` }} />
                    )}
                  </MenuItem>
                ))}
              </Menu>
            </>
          )}
        </SectionHeaderLeft>
        <Tabs tabs={TABS} activeTab={tab} setActiveTab={setTab} isPathProvided={false} />
      </SectionHeaderRow>
      {tab === "timeline" && (
        <Timeline
          view={view}
          range={timelineRange}
          onRangeChange={setTimelineRange}
          series={timelineSeries}
          loading={seriesLoading || (view === "all" && portfolio.positionsLoading)}
          dataLoading={dataLoading}
        />
      )}
      {tab === "allocation" && <Allocation portfolio={portfolio} view={view} dataLoading={dataLoading} />}
      {tab === "performer" && <Performer portfolio={portfolio} range={performerRange} onRangeChange={setPerformerRange} dataLoading={dataLoading} />}
    </Panel>
  );
}
