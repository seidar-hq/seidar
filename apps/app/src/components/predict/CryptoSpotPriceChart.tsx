"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { keyframes } from "@mui/system";
import ScheduleRoundedIcon from "@mui/icons-material/ScheduleRounded";
import PeriodButtons from "@/components/common/PeriodButtons";
import { apiJson } from "@/lib/api";
import { CoinIcon } from "./CryptoMarketsHub";
import type { ProbRange } from "./PredictProbabilityChart";
import { RollingText } from "./RollingNumber";
import { EventCountdown } from "./TeamLogoBadge";
import type { SpotCoinId } from "./predictTeams";
import { fmtCompactUsd } from "./usePredict";

type SpotCandle = {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
};

const COIN_NAME: Record<SpotCoinId, string> = {
  BTC: "Bitcoin",
  ETH: "Ethereum",
  SOL: "Solana",
  XRP: "XRP",
  BNB: "BNB",
  DOGE: "Dogecoin",
  HYPE: "Hyperliquid",
};

const RANGES: Array<{ value: ProbRange; label: string; caption: string }> = [
  { value: "1h", label: "1h", caption: "Past hour" },
  { value: "6h", label: "6h", caption: "Past 6 hours" },
  { value: "1d", label: "1d", caption: "Past 24 hours" },
  { value: "1w", label: "1w", caption: "Past week" },
  { value: "1m", label: "1m", caption: "Past month" },
  { value: "max", label: "All", caption: "All time" },
];

const pulseDot = keyframes`
  0%, 100% { transform: scale(1); opacity: 0.7; }
  50% { transform: scale(1.9); opacity: 0.1; }
`;

function toMs(t: number): number {
  return t < 1e12 ? t * 1000 : t;
}

function decimalsFor(asset: SpotCoinId, price: number | null): number {
  if (asset === "DOGE" || asset === "XRP") return 4;
  if (price != null && price > 0 && price < 2) return 4;
  return 2;
}

function fmtSpotUsd(p: number | null, asset: SpotCoinId): string {
  if (p == null || !Number.isFinite(p) || p <= 0) return "--";
  const dec = decimalsFor(asset, p);
  return `$${p.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec })}`;
}

function fmtAxisSpotUsd(p: number, asset: SpotCoinId): string {
  if (!Number.isFinite(p) || p <= 0) return "";
  if (p >= 1000) {
    return `$${Math.round(p).toLocaleString("en-US")}`;
  }
  const dec = decimalsFor(asset, p);
  return `$${p.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec })}`;
}

function fmtSignedUsd(diff: number, asset: SpotCoinId): string {
  const abs = Math.abs(diff);
  const dec = decimalsFor(asset, abs);
  return `${diff >= 0 ? "+" : "−"}$${abs.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec })}`;
}

function fmtAxisTime(ms: number, intraday: boolean): string {
  const d = new Date(ms);
  if (intraday) {
    return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function fmtHoverTime(ms: number): string {
  const d = new Date(ms);
  return `${d.toLocaleDateString("en-US", { month: "short", day: "numeric" })}, ${d.toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  })}`;
}

/**
 * Crypto spot price market header + tall live chart card + Vol/Liq stat bar:
 * - Unboxed 56x56 square icon + Crypto / Asset / Ends / live countdown + title above the card
 * - Tall chart card with price label, live/hover horizontal & vertical crosshair + axis labels, and bottom-left range pills
 * - Prominent Vol & Liq strip positioned cleanly between the chart card and Outcomes card
 */
export function CryptoSpotPriceChart({
  asset,
  defaultRange,
  title,
  category,
  liquidity,
  volume,
  endDate,
  image,
  countdownTargetMs,
}: {
  asset: SpotCoinId;
  chartColor?: string;
  defaultRange: ProbRange;
  title: string;
  category: string;
  liquidity: number;
  volume: number;
  endDate?: string | null;
  image?: string | null;
  countdownTargetMs?: number | null;
}) {
  const height = 276;
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(660);
  const [range, setRange] = useState<ProbRange>(defaultRange);
  const [candles, setCandles] = useState<SpotCandle[]>([]);
  const [liveTickPrice, setLiveTickPrice] = useState<number | null>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  useEffect(() => {
    setRange(defaultRange);
  }, [defaultRange]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const measure = () => {
      if (el.clientWidth > 0) setWidth(el.clientWidth);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Fetch spot series for the selected window
  useEffect(() => {
    let alive = true;

    const pull = () => {
      apiJson<{
        ok?: boolean;
        currentPrice?: number | null;
        candles?: SpotCandle[];
      }>(`/api/predict/crypto-chart?asset=${encodeURIComponent(asset)}&range=${range}`)
        .then((r) => {
          if (!alive || !r?.ok) return;
          if (Array.isArray(r.candles) && r.candles.length > 0) {
            setCandles(r.candles);
          }
          if (r.currentPrice != null && r.currentPrice > 0) {
            setLiveTickPrice((prev) => prev ?? r.currentPrice ?? null);
          }
        })
        .catch(() => {});
    };

    pull();
    const poll = setInterval(pull, range === "1h" ? 12_000 : 25_000);
    return () => {
      alive = false;
      clearInterval(poll);
    };
  }, [asset, range]);

  // Live streaming spot ticks (Binance WS -> Coinbase WS fallback; backend poll covers HYPE)
  useEffect(() => {
    setLiveTickPrice(null);
    if (asset === "HYPE") return;

    let closed = false;
    let binanceWs: WebSocket | null = null;
    let coinbaseWs: WebSocket | null = null;
    let gotTick = false;

    const onPrice = (px: number) => {
      if (!Number.isFinite(px) || px <= 0) return;
      gotTick = true;
      setLiveTickPrice(px);
    };

    const startCoinbase = () => {
      if (closed || coinbaseWs || asset === "BNB") return;
      try {
        coinbaseWs = new WebSocket("wss://ws-feed.exchange.coinbase.com");
        coinbaseWs.onopen = () => {
          coinbaseWs?.send(
            JSON.stringify({
              type: "subscribe",
              product_ids: [`${asset}-USD`],
              channels: ["ticker"],
            }),
          );
        };
        coinbaseWs.onmessage = (ev) => {
          try {
            const msg = JSON.parse(String(ev.data)) as { type?: string; price?: string };
            if (msg.type === "ticker" && msg.price) {
              onPrice(Number(msg.price));
            }
          } catch {
            /* ignore */
          }
        };
      } catch {
        /* backend poll continues updating */
      }
    };

    try {
      binanceWs = new WebSocket(`wss://stream.binance.com:9443/ws/${asset.toLowerCase()}usdt@trade`);
      binanceWs.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as { p?: string };
          if (msg.p) onPrice(Number(msg.p));
        } catch {
          /* ignore */
        }
      };
      binanceWs.onerror = () => {
        binanceWs?.close();
        startCoinbase();
      };
      binanceWs.onclose = () => {
        if (!closed && !gotTick) startCoinbase();
      };
    } catch {
      startCoinbase();
    }

    const watchdog = setTimeout(() => {
      if (!closed && !gotTick) {
        try {
          binanceWs?.close();
        } catch {
          /* ignore */
        }
        startCoinbase();
      }
    }, 2_500);

    return () => {
      closed = true;
      clearTimeout(watchdog);
      try {
        binanceWs?.close();
      } catch {
        /* ignore */
      }
      try {
        coinbaseWs?.close();
      } catch {
        /* ignore */
      }
    };
  }, [asset]);

  const points = useMemo(() => {
    if (candles.length === 0) return [];
    const mapped = candles.map((c) => ({ t: toMs(c.t), p: c.c }));
    if (liveTickPrice != null && liveTickPrice > 0 && mapped.length > 0) {
      mapped[mapped.length - 1] = {
        t: mapped[mapped.length - 1].t,
        p: liveTickPrice,
      };
    }
    return mapped;
  }, [candles, liveTickPrice]);

  const latestPrice = points[points.length - 1]?.p ?? liveTickPrice ?? null;
  const openPrice = candles[0]?.o ?? points[0]?.p ?? latestPrice;
  const hoveredPt =
    hoverIdx != null && hoverIdx >= 0 && hoverIdx < points.length ? points[hoverIdx] : null;
  const displayPrice = hoveredPt ? hoveredPt.p : latestPrice;

  const deltaUsd = displayPrice != null && openPrice != null ? displayPrice - openPrice : null;
  const deltaPct =
    deltaUsd != null && openPrice != null && openPrice > 0 ? (deltaUsd / openPrice) * 100 : null;
  const isUp = (deltaUsd ?? 0) >= 0;
  const lineColor = isUp ? "#22C55E" : "#EF4444";

  // Slim right price gutter + clean breathing gap between latest dot and right-axis price pill
  const PAD_L = 4;
  const PAD_R = width < 440 ? 60 : 68;
  const PAD_T = 14;
  const PAD_B = 22;
  const TIP_GAP = 22;
  const plotW = Math.max(120, width - PAD_L - PAD_R);
  const curveW = Math.max(100, plotW - TIP_GAP);
  const plotH = Math.max(130, height - PAD_T - PAD_B);

  const { minP, maxP } = useMemo(() => {
    if (points.length === 0) return { minP: 0, maxP: 100 };
    let lo = Infinity;
    let hi = -Infinity;
    for (const pt of points) {
      if (pt.p < lo) lo = pt.p;
      if (pt.p > hi) hi = pt.p;
    }
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) return { minP: 0, maxP: 100 };
    const span = Math.max(hi - lo, (hi || 1) * 0.001, 0.0002);
    const pad = span * 0.16;
    return { minP: lo - pad, maxP: hi + pad };
  }, [points]);

  const count = points.length;
  const xAtIdx = (idx: number) =>
    count <= 1 ? PAD_L + curveW / 2 : PAD_L + (idx / (count - 1)) * curveW;
  const yOf = (p: number) => PAD_T + (1 - (p - minP) / Math.max(1e-9, maxP - minP)) * plotH;
  const priceAtY = (f: number) => maxP - f * (maxP - minP);

  const intraday = range === "1h" || range === "6h" || range === "1d";
  const xTickIndices = useMemo(() => {
    if (count < 2) return [];
    return [0.06, 0.35, 0.65, 0.93].map((f) =>
      Math.min(count - 1, Math.max(0, Math.round(f * (count - 1)))),
    );
  }, [count]);

  const lineD =
    count >= 2
      ? points.map((pt, i) => `${i === 0 ? "M" : "L"}${xAtIdx(i).toFixed(1)},${yOf(pt.p).toFixed(1)}`).join(" ")
      : "";
  const areaD =
    count >= 2
      ? `${lineD} L${xAtIdx(count - 1).toFixed(1)},${(PAD_T + plotH).toFixed(1)} L${xAtIdx(0).toFixed(1)},${(PAD_T + plotH).toFixed(1)} Z`
      : "";

  const tipPt = count > 0 ? points[count - 1] : null;
  const tipX = count > 0 ? xAtIdx(count - 1) : PAD_L + curveW;
  const tipY = tipPt ? yOf(tipPt.p) : PAD_T + plotH / 2;
  const gradId = `spot-clean-grad-${asset}`;
  const gridFractions = [0.16, 0.5, 0.84];

  const coinLabel = COIN_NAME[asset] ?? asset;
  const sectionLabel =
    !category ||
    category.trim().toLowerCase() === coinLabel.toLowerCase() ||
    category.trim().toUpperCase() === asset
      ? "Crypto"
      : category;
  const rangeCaption = RANGES.find((r) => r.value === range)?.caption ?? "Past 24 hours";

  const parsedEndMs = endDate ? Date.parse(endDate) : NaN;
  const effectiveCountdownMs = Number.isFinite(parsedEndMs)
    ? parsedEndMs
    : countdownTargetMs != null && Number.isFinite(countdownTargetMs)
      ? countdownTargetMs
      : null;

  const activePillPrice = hoveredPt ? hoveredPt.p : tipPt ? tipPt.p : null;
  const activePillY = hoveredPt ? yOf(hoveredPt.p) : tipY;
  const clampedPillY = Math.max(PAD_T + 10, Math.min(PAD_T + plotH - 10, activePillY));
  const pillW = PAD_R - 4;

  const hoverX = hoverIdx != null ? xAtIdx(hoverIdx) : 0;
  const timePillW = 92;
  const clampedTimePillX = Math.max(
    PAD_L + timePillW / 2,
    Math.min(PAD_L + plotW - timePillW / 2, hoverX),
  );

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "0.875rem", width: "100%" }}>
      {/* Unboxed Top Header: 56x56 icon + Crypto · Coin · Ends · Countdown + Title */}
      <Box sx={{ display: "flex", alignItems: "center", gap: "0.875rem", width: "100%", minWidth: 0 }}>
        <CoinIcon id={asset} src={image} size="3.5rem" square />
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap", mb: "0.25rem" }}>
            <Typography
              sx={{
                fontSize: "0.75rem",
                fontWeight: 700,
                color: "common.black",
                px: "0.5rem",
                py: "0.125rem",
                borderRadius: "0.375rem",
                backgroundColor: "surfaceBg.section",
              }}
            >
              {sectionLabel}
            </Typography>
            <Typography sx={{ fontSize: "0.8125rem", fontWeight: 700, color: "common.black" }}>
              {coinLabel}
            </Typography>
            {endDate && (
              <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.25rem", color: "grey.200" }}>
                <ScheduleRoundedIcon sx={{ fontSize: "0.85rem" }} />
                <Typography sx={{ fontSize: "0.75rem", fontWeight: 500 }}>
                  Ends{" "}
                  {new Date(endDate).toLocaleDateString("en-US", {
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                  })}
                </Typography>
              </Box>
            )}
            {effectiveCountdownMs != null && (
              <EventCountdown targetMs={effectiveCountdownMs} prefix="" compact />
            )}
          </Box>
          <Typography
            sx={{
              fontSize: { xs: "1.25rem", sm: "1.5rem" },
              fontWeight: 800,
              color: "common.black",
              lineHeight: 1.24,
            }}
          >
            {title}
          </Typography>
        </Box>
      </Box>

      {/* Main Chart Card: labeled live price, taller SVG with horizontal/vertical crosshair labels, bottom-left ranges */}
      <Box
        sx={{
          borderRadius: "0.875rem",
          p: { xs: "1.125rem 1rem 0.95rem", sm: "1.375rem 1.375rem 1rem" },
          backgroundColor: "surfaceBg.section",
          display: "flex",
          flexDirection: "column",
          gap: "0.625rem",
        }}
      >
        <Box sx={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: "0.2rem" }}>
          <Typography
            component="div"
            sx={{
              fontSize: { xs: "1.875rem", sm: "2.25rem" },
              fontWeight: 800,
              color: "common.black",
              lineHeight: 1.08,
              fontVariantNumeric: "tabular-nums",
            }}
          >
            <RollingText value={fmtSpotUsd(displayPrice, asset)} />
          </Typography>

          {deltaUsd != null && deltaPct != null && (
            <Box sx={{ display: "flex", alignItems: "baseline", gap: "0.5rem", flexWrap: "wrap" }}>
              <Typography
                component="div"
                sx={{
                  fontSize: "0.875rem",
                  fontWeight: 700,
                  color: isUp ? "#4ADE80" : "#F87171",
                  fontVariantNumeric: "tabular-nums",
                  display: "inline-flex",
                  alignItems: "baseline",
                }}
              >
                <RollingText
                  value={`${fmtSignedUsd(deltaUsd, asset)} (${isUp ? "+" : "−"}${Math.abs(deltaPct).toFixed(2)}%)`}
                />
              </Typography>
              <Typography sx={{ fontSize: "0.75rem", fontWeight: 500, color: "grey.200" }}>
                {rangeCaption}
              </Typography>
            </Box>
          )}
        </Box>

        <Box
          ref={wrapRef}
          sx={{
            position: "relative",
            width: "100%",
            height: `${height}px`,
            color: "grey.200",
            userSelect: "none",
            "& .spot-beacon-ring": {
              transformBox: "fill-box",
              transformOrigin: "center",
              animation: `${pulseDot} 1.4s ease-in-out infinite`,
              "@media (prefers-reduced-motion: reduce)": { animation: "none" },
            },
          }}
        >
          <svg
            width="100%"
            height={height}
            viewBox={`0 0 ${width} ${height}`}
            style={{ display: "block", overflow: "visible", cursor: "crosshair" }}
            onPointerMove={(e) => {
              if (count === 0) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const relX = e.clientX - rect.left;
              if (relX < PAD_L || relX > PAD_L + plotW) setHoverIdx(null);
              else {
                const frac = Math.max(0, Math.min(1, (relX - PAD_L) / curveW));
                setHoverIdx(Math.round(frac * (count - 1)));
              }
            }}
            onPointerLeave={() => setHoverIdx(null)}
          >
            <defs>
              <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={lineColor} stopOpacity={0.28} />
                <stop offset="100%" stopColor={lineColor} stopOpacity={0} />
              </linearGradient>
            </defs>

            {gridFractions.map((f) => {
              const y = PAD_T + f * plotH;
              const tickPrice = priceAtY(f);
              const overlapsPill = activePillPrice != null && Math.abs(y - clampedPillY) < 13;
              return (
                <g key={f}>
                  <line
                    x1={PAD_L}
                    x2={PAD_L + plotW}
                    y1={y}
                    y2={y}
                    stroke="rgba(255,255,255,0.05)"
                    strokeWidth={1}
                  />
                  {count > 0 && !overlapsPill && (
                    <text
                      x={width - 2}
                      y={y + 3.5}
                      textAnchor="end"
                      fill="currentColor"
                      opacity={0.72}
                      fontSize={10}
                      fontWeight={500}
                      style={{ fontVariantNumeric: "tabular-nums" }}
                    >
                      {fmtAxisSpotUsd(tickPrice, asset)}
                    </text>
                  )}
                </g>
              );
            })}

            {areaD && <path d={areaD} fill={`url(#${gradId})`} />}
            {lineD && (
              <path
                d={lineD}
                fill="none"
                stroke={lineColor}
                strokeWidth={2.25}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {/* Idle live horizontal price reference line + right-axis live price pill */}
            {tipPt && hoverIdx == null && (
              <g>
                <line
                  x1={PAD_L}
                  x2={PAD_L + plotW}
                  y1={tipY}
                  y2={tipY}
                  stroke={lineColor}
                  strokeOpacity={0.35}
                  strokeWidth={1}
                  strokeDasharray="3 3"
                />
                <circle className="spot-beacon-ring" cx={tipX} cy={tipY} r={7.5} fill={lineColor} />
                <circle cx={tipX} cy={tipY} r={4} fill={lineColor} stroke="#141414" strokeWidth={1.5} />
                <rect
                  x={PAD_L + plotW + 3}
                  y={clampedPillY - 9}
                  width={pillW}
                  height={18}
                  rx={4}
                  fill={lineColor}
                />
                <text
                  x={PAD_L + plotW + 3 + pillW / 2}
                  y={clampedPillY + 3.5}
                  textAnchor="middle"
                  fill="#0B0B0B"
                  fontSize={10}
                  fontWeight={800}
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {fmtAxisSpotUsd(tipPt.p, asset)}
                </text>
              </g>
            )}

            {/* Active Crosshair: vertical + horizontal dashed lines, right price pill, bottom time pill */}
            {hoveredPt && hoverIdx != null && (
              <g>
                <line
                  x1={hoverX}
                  x2={hoverX}
                  y1={PAD_T}
                  y2={PAD_T + plotH}
                  stroke="rgba(255,255,255,0.28)"
                  strokeWidth={1}
                  strokeDasharray="3 3"
                />
                <line
                  x1={PAD_L}
                  x2={PAD_L + plotW}
                  y1={activePillY}
                  y2={activePillY}
                  stroke="rgba(255,255,255,0.28)"
                  strokeWidth={1}
                  strokeDasharray="3 3"
                />
                <circle
                  cx={hoverX}
                  cy={activePillY}
                  r={4.5}
                  fill={lineColor}
                  stroke="#141414"
                  strokeWidth={1.5}
                />
                {/* Crosshair right-axis price label */}
                <rect
                  x={PAD_L + plotW + 3}
                  y={clampedPillY - 9}
                  width={pillW}
                  height={18}
                  rx={4}
                  fill="#E5E5E5"
                />
                <text
                  x={PAD_L + plotW + 3 + pillW / 2}
                  y={clampedPillY + 3.5}
                  textAnchor="middle"
                  fill="#0B0B09"
                  fontSize={10}
                  fontWeight={800}
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {fmtAxisSpotUsd(hoveredPt.p, asset)}
                </text>
                {/* Crosshair bottom-axis time label */}
                <rect
                  x={clampedTimePillX - timePillW / 2}
                  y={PAD_T + plotH + 3}
                  width={timePillW}
                  height={17}
                  rx={4}
                  fill="#262626"
                  stroke="rgba(255,255,255,0.16)"
                  strokeWidth={0.75}
                />
                <text
                  x={clampedTimePillX}
                  y={PAD_T + plotH + 14.5}
                  textAnchor="middle"
                  fill="#FAFAFA"
                  fontSize={9.5}
                  fontWeight={700}
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {fmtHoverTime(hoveredPt.t)}
                </text>
              </g>
            )}

            {/* Slim bottom time ticks (hidden underneath active crosshair time pill) */}
            {hoverIdx == null &&
              xTickIndices.map((ptIdx, idx) => {
                const pt = points[ptIdx];
                if (!pt) return null;
                return (
                  <text
                    key={`${idx}-${ptIdx}`}
                    x={xAtIdx(ptIdx)}
                    y={height - 3}
                    textAnchor="middle"
                    fill="currentColor"
                    opacity={0.68}
                    fontSize={10}
                    fontWeight={500}
                    style={{ fontVariantNumeric: "tabular-nums" }}
                  >
                    {fmtAxisTime(pt.t, intraday)}
                  </text>
                );
              })}
          </svg>
        </Box>

        {/* Bottom bar: Vol & Liq on the left, neutral period pills on the right */}
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "0.75rem",
            pt: "0.75rem",
          }}
        >
          <Box sx={{ display: "flex", alignItems: "center", gap: "1rem", flexWrap: "wrap" }}>
            {volume > 0 && (
              <Box sx={{ display: "inline-flex", alignItems: "baseline", gap: "0.3rem" }}>
                <Typography
                  sx={{
                    fontSize: "0.9375rem",
                    fontWeight: 800,
                    color: "common.black",
                    fontVariantNumeric: "tabular-nums",
                  }}
                >
                  {fmtCompactUsd(volume)}
                </Typography>
                <Typography sx={{ fontSize: "0.8125rem", fontWeight: 600, color: "grey.200" }}>
                  Vol
                </Typography>
              </Box>
            )}
            {liquidity > 0 && (
              <Box sx={{ display: "inline-flex", alignItems: "baseline", gap: "0.3rem" }}>
                <Typography
                  sx={{
                    fontSize: "0.9375rem",
                    fontWeight: 800,
                    color: "common.black",
                    fontVariantNumeric: "tabular-nums",
                  }}
                >
                  {fmtCompactUsd(liquidity)}
                </Typography>
                <Typography sx={{ fontSize: "0.8125rem", fontWeight: 600, color: "grey.200" }}>
                  Liq
                </Typography>
              </Box>
            )}
          </Box>

          <PeriodButtons periods={RANGES} value={range} onChange={setRange} noTopMargin variant="neutral" />
        </Box>
      </Box>
    </Box>
  );
}
