"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Typography from "@mui/material/Typography";
import { keyframes } from "@mui/system";
import ArrowForwardRoundedIcon from "@mui/icons-material/ArrowForwardRounded";
import { apiJson } from "@/lib/api";
import { CoinIcon } from "./CryptoMarketsHub";
import { RollingText } from "./RollingNumber";
import { fmtCompactUsd } from "./usePredict";

type TickPt = { t: number; p: number };

const pulseDot = keyframes`
  0%, 100% { transform: scale(1); opacity: 0.7; }
  50% { transform: scale(1.9); opacity: 0.1; }
`;

function fmtSpotPrice(p: number | null, asset: string): string {
  if (p == null || !Number.isFinite(p) || p <= 0) return "--";
  if (asset === "XRP") return `$${p.toLocaleString("en-US", { minimumFractionDigits: 4, maximumFractionDigits: 4 })}`;
  return `$${p.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fmtDeltaPrice(diff: number, asset: string): string {
  const abs = Math.abs(diff);
  const dec = asset === "XRP" ? 4 : 2;
  return `${diff >= 0 ? "+" : "-"}$${abs.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec })}`;
}

function fmtClock(secLeft: number): string {
  const s = Math.max(0, Math.floor(secLeft));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, "0")}`;
}

function fmtShortTime(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
}

function fmtWindowSpan(startSec: number, endSec: number): string {
  const opts: Intl.DateTimeFormatOptions = { hour: "numeric", minute: "2-digit" };
  return `${new Date(startSec * 1000).toLocaleTimeString([], opts)} – ${new Date(endSec * 1000).toLocaleTimeString([], opts)}`;
}

/**
 * Dedicated constantly-moving live 5m / 15m spot price chart for Fast Crypto Up/Down rounds.
 * Renders an unboxed top title/countdown row outside the dark `#1A1A1A` chart card (which begins
 * cleanly at the live price row), with live WebSocket ticks and zero 1h/1d/1w/ALL selector buttons.
 */
export function FastCryptoLiveChart({
  asset,
  intervalSec,
  intervalLabel,
  startTime,
  endTime,
  eventPriceToBeat,
  volume,
  image,
  onOpenNextRound,
}: {
  asset: "BTC" | "ETH" | "SOL" | "XRP";
  intervalSec: 300 | 900;
  intervalLabel: "5m" | "15m";
  startTime: number;
  endTime: number;
  eventPriceToBeat?: number | null;
  volume: number;
  image?: string | null;
  onOpenNextRound?: (nextSlug: string) => void;
}) {
  const startMs = startTime * 1000;
  const endMs = endTime * 1000;
  const height = 276;

  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(660);
  const [points, setPoints] = useState<TickPt[]>([]);
  const [priceToBeat, setPriceToBeat] = useState<number | null>(
    eventPriceToBeat != null && eventPriceToBeat > 0 ? eventPriceToBeat : null,
  );
  const [mounted, setMounted] = useState(false);
  const [nowMs, setNowMs] = useState(startMs);
  const [hoverX, setHoverX] = useState<number | null>(null);

  const ticksRef = useRef<TickPt[]>([]);
  const lastLiveTickMsRef = useRef(0);
  const dirtyRef = useRef(false);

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

  // Reset round state cleanly on round change
  useEffect(() => {
    ticksRef.current = [];
    setPoints([]);
    setPriceToBeat(eventPriceToBeat != null && eventPriceToBeat > 0 ? eventPriceToBeat : null);
    lastLiveTickMsRef.current = 0;
  }, [asset, startTime, intervalSec, eventPriceToBeat]);

  // Seed historical round curve + Price to Beat from backend
  useEffect(() => {
    let alive = true;
    const pullSeed = () => {
      apiJson<{
        ok?: boolean;
        priceToBeat?: number | null;
        currentPrice?: number | null;
        points?: TickPt[];
      }>(
        `/api/predict/crypto-live?asset=${encodeURIComponent(asset)}&startTime=${startTime}&intervalSec=${intervalSec}`,
      )
        .then((r) => {
          if (!alive || !r?.ok) return;
          if (r.priceToBeat != null && r.priceToBeat > 0) {
            setPriceToBeat((prev) => prev ?? r.priceToBeat ?? null);
          }
          if (Array.isArray(r.points) && r.points.length > 0) {
            const incoming = r.points.filter((pt) => Number.isFinite(pt.t) && Number.isFinite(pt.p) && pt.p > 0);
            const cur = ticksRef.current;
            if (cur.length === 0) {
              ticksRef.current = incoming;
              dirtyRef.current = true;
            } else {
              const firstCur = cur[0].t;
              const prefix = incoming.filter((pt) => pt.t < firstCur);
              const newest = incoming[incoming.length - 1];
              const lastCur = cur[cur.length - 1].t;
              const merged = [...prefix, ...cur];
              if (newest && newest.t > lastCur) merged.push(newest);
              ticksRef.current = merged.slice(-900);
              dirtyRef.current = true;
            }
          }
        })
        .catch(() => {});
    };

    pullSeed();
    const fallbackPoll = setInterval(() => {
      if (Date.now() - lastLiveTickMsRef.current > 3_500) {
        pullSeed();
      }
    }, 3_000);
    return () => {
      alive = false;
      clearInterval(fallbackPoll);
    };
  }, [asset, startTime, intervalSec]);

  // Live trade WebSocket: Binance primary, automatic Coinbase fallback
  useEffect(() => {
    let closed = false;
    let binanceWs: WebSocket | null = null;
    let coinbaseWs: WebSocket | null = null;
    let watchdog: ReturnType<typeof setTimeout> | null = null;

    const pushTick = (px: number, tsMs: number) => {
      if (!Number.isFinite(px) || px <= 0) return;
      const arr = ticksRef.current;
      const clampedTs = Math.max(tsMs, arr[arr.length - 1]?.t ?? 0);
      lastLiveTickMsRef.current = Date.now();
      if (clampedTs >= startMs && clampedTs <= endMs + 2000) {
        setPriceToBeat((prev) => prev ?? px);
      }
      if (arr.length > 0 && clampedTs - arr[arr.length - 1].t < 200) {
        arr[arr.length - 1] = { t: clampedTs, p: px };
      } else {
        ticksRef.current = [...arr.slice(-899), { t: clampedTs, p: px }];
      }
      dirtyRef.current = true;
    };

    const startCoinbaseFallback = () => {
      if (closed || coinbaseWs) return;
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
            const msg = JSON.parse(String(ev.data)) as { type?: string; price?: string; time?: string };
            if (msg.type === "ticker" && msg.price) {
              const t = msg.time ? Date.parse(msg.time) : Date.now();
              pushTick(Number(msg.price), Number.isFinite(t) ? t : Date.now());
            }
          } catch {
            /* ignore */
          }
        };
      } catch {
        /* fallback poll handles ticks */
      }
    };

    try {
      binanceWs = new WebSocket(`wss://stream.binance.com:9443/ws/${asset.toLowerCase()}usdt@trade`);
      binanceWs.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as { p?: string; T?: number; E?: number };
          if (msg.p) {
            pushTick(Number(msg.p), Number(msg.T ?? msg.E ?? Date.now()));
          }
        } catch {
          /* ignore */
        }
      };
      binanceWs.onerror = () => {
        binanceWs?.close();
        startCoinbaseFallback();
      };
      binanceWs.onclose = () => {
        if (!closed && lastLiveTickMsRef.current === 0) startCoinbaseFallback();
      };
    } catch {
      startCoinbaseFallback();
    }

    watchdog = setTimeout(() => {
      if (!closed && lastLiveTickMsRef.current === 0) {
        try {
          binanceWs?.close();
        } catch {
          /* ignore */
        }
        startCoinbaseFallback();
      }
    }, 2_500);

    return () => {
      closed = true;
      if (watchdog) clearTimeout(watchdog);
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
  }, [asset, startMs, endMs]);

  // Smooth 250ms animation cadence advancing countdown + live tip
  useEffect(() => {
    setMounted(true);
    setNowMs(Date.now());
    const id = setInterval(() => {
      setNowMs(Date.now());
      if (dirtyRef.current) {
        dirtyRef.current = false;
        setPoints([...ticksRef.current]);
      }
    }, 250);
    return () => clearInterval(id);
  }, []);

  const hasStarted = nowMs >= startMs;
  const isEnded = mounted && nowMs >= endMs;
  const secLeft = mounted ? Math.max(0, Math.ceil((endMs - nowMs) / 1000)) : intervalSec;
  const startLeft = mounted ? Math.max(0, Math.ceil((startMs - nowMs) / 1000)) : 0;
  const endingSoon = mounted && hasStarted && !isEnded && secLeft <= 45;

  const currentPrice = points[points.length - 1]?.p ?? priceToBeat ?? null;
  const target = priceToBeat ?? currentPrice;
  const deltaUsd = currentPrice != null && target != null ? currentPrice - target : 0;
  const isUp = deltaUsd >= 0;
  const lineColor = isUp ? "#22C55E" : "#EF4444";

  const PAD_L = 12;
  const PAD_R = width < 440 ? 74 : 88;
  const PAD_T = 20;
  const PAD_B = 26;
  const plotW = Math.max(120, width - PAD_L - PAD_R);
  const plotH = Math.max(120, height - PAD_T - PAD_B);

  const windowStartMs = hasStarted ? startMs : nowMs - 60_000;
  const windowEndMs = hasStarted ? endMs : nowMs + 5_000;
  const visibleEndMs = hasStarted ? Math.min(nowMs, endMs) : nowMs;

  const plotted = useMemo(() => {
    const inWin = points.filter((pt) => pt.t >= windowStartMs - 15_000 && pt.t <= windowEndMs);
    if (inWin.length === 0 && currentPrice != null) {
      return [{ t: windowStartMs, p: target ?? currentPrice }, { t: visibleEndMs, p: currentPrice }];
    }
    if (inWin.length > 0 && visibleEndMs > inWin[inWin.length - 1].t && !isEnded) {
      return [...inWin, { t: visibleEndMs, p: inWin[inWin.length - 1].p }];
    }
    return inWin;
  }, [points, windowStartMs, windowEndMs, visibleEndMs, currentPrice, target, isEnded]);

  const { minP, maxP } = useMemo(() => {
    let lo = Infinity;
    let hi = -Infinity;
    for (const pt of plotted) {
      if (pt.p < lo) lo = pt.p;
      if (pt.p > hi) hi = pt.p;
    }
    if (target != null && target > 0) {
      lo = Math.min(lo, target);
      hi = Math.max(hi, target);
    }
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
      return { minP: 0, maxP: 100 };
    }
    const baseSpan = Math.max(hi - lo, (target || hi) * 0.0005, 0.0002);
    const pad = baseSpan * 0.25;
    return { minP: lo - pad, maxP: hi + pad };
  }, [plotted, target]);

  const xOf = (ms: number) => PAD_L + ((ms - windowStartMs) / Math.max(1, windowEndMs - windowStartMs)) * plotW;
  const yOf = (p: number) => PAD_T + (1 - (p - minP) / Math.max(1e-9, maxP - minP)) * plotH;

  const lineD =
    plotted.length >= 2
      ? plotted.map((pt, i) => `${i === 0 ? "M" : "L"}${xOf(pt.t).toFixed(1)},${yOf(pt.p).toFixed(1)}`).join(" ")
      : "";
  const areaD =
    plotted.length >= 2
      ? `${lineD} L${xOf(plotted[plotted.length - 1].t).toFixed(1)},${(PAD_T + plotH).toFixed(1)} L${xOf(plotted[0].t).toFixed(1)},${(PAD_T + plotH).toFixed(1)} Z`
      : "";

  const tipPt = plotted[plotted.length - 1] ?? null;
  const tipX = tipPt ? xOf(tipPt.t) : PAD_L;
  const tipY = tipPt ? yOf(tipPt.p) : PAD_T + plotH / 2;
  const targetY = target != null ? yOf(target) : null;

  const hoverPoint = useMemo(() => {
    if (hoverX == null || plotted.length === 0) return null;
    const frac = Math.max(0, Math.min(1, (hoverX - PAD_L) / plotW));
    const tMs = windowStartMs + frac * (windowEndMs - windowStartMs);
    let best = plotted[0];
    let bestDiff = Math.abs(plotted[0].t - tMs);
    for (const pt of plotted) {
      const d = Math.abs(pt.t - tMs);
      if (d < bestDiff) {
        best = pt;
        bestDiff = d;
      }
    }
    return best;
  }, [hoverX, plotted, plotW, windowStartMs, windowEndMs]);

  const gradId = `fast-live-grad-${asset}-${startTime}`;
  const xTicks = [0.05, 0.35, 0.65, 0.95].map((f) => windowStartMs + (windowEndMs - windowStartMs) * f);
  const nextSlug = `${asset.toLowerCase()}-updown-${intervalLabel}-${endTime}`;

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "0.875rem", width: "100%" }}>
      {/* Unboxed Top Title & Countdown Strip directly on the page background */}
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "0.875rem" }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: "0.875rem" }}>
          <CoinIcon id={asset} src={image} size="3.5rem" square />
          <Box>
            <Box sx={{ display: "flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
              <Typography sx={{ fontSize: { xs: "1.25rem", sm: "1.5rem" }, fontWeight: 800, color: "common.black" }}>
                {asset} Up or Down · {intervalLabel.toUpperCase()}
              </Typography>
              <Box
                sx={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "0.3rem",
                  px: "0.5rem",
                  py: "0.15rem",
                  borderRadius: "999rem",
                  backgroundColor: isEnded
                    ? "rgba(255,255,255,0.07)"
                    : !hasStarted
                      ? "rgba(56,189,248,0.14)"
                      : "rgba(34,197,94,0.14)",
                }}
              >
                {hasStarted && !isEnded && (
                  <Box
                    sx={{
                      width: "0.4rem",
                      height: "0.4rem",
                      borderRadius: "50%",
                      backgroundColor: "#22C55E",
                    }}
                  />
                )}
                <Typography
                  sx={{
                    fontSize: "0.6875rem",
                    fontWeight: 700,
                    color: isEnded ? "#A3A3A3" : !hasStarted ? "#38BDF8" : "#4ADE80",
                  }}
                >
                  {isEnded ? "SETTLED" : !hasStarted ? "UPCOMING" : "LIVE"}
                </Typography>
              </Box>
            </Box>
            <Typography sx={{ fontSize: "0.75rem", color: "grey.200", fontWeight: 600 }}>
              {fmtWindowSpan(startTime, endTime)} · {fmtCompactUsd(volume)} Vol
            </Typography>
          </Box>
        </Box>

        <Box
          sx={{
            px: "0.75rem",
            py: "0.375rem",
            borderRadius: "0.625rem",
            backgroundColor: endingSoon
              ? "rgba(245,158,11,0.14)"
              : !hasStarted
                ? "rgba(56,189,248,0.12)"
                : "surfaceBg.section",
            display: "flex",
            alignItems: "center",
            gap: "0.45rem",
            fontVariantNumeric: "tabular-nums",
          }}
        >
          <Typography sx={{ fontSize: "0.6875rem", fontWeight: 600, color: !hasStarted ? "#38BDF8" : "grey.200" }}>
            {!hasStarted ? "Starts in" : isEnded ? "Round" : "Ends in"}
          </Typography>
          <Typography
            sx={{
              fontSize: "0.9375rem",
              fontWeight: 800,
              color: endingSoon ? "#FBBF24" : !hasStarted ? "#38BDF8" : "common.black",
            }}
          >
            {isEnded ? "Ended" : !hasStarted ? fmtClock(startLeft) : fmtClock(secLeft)}
          </Typography>
        </Box>
      </Box>

      {/* Main Chart Card starts directly from the Live Price Row */}
      <Box
        sx={{
          borderRadius: "0.875rem",
          p: { xs: "1rem", sm: "1.375rem" },
          backgroundColor: "surfaceBg.section",
          display: "flex",
          flexDirection: "column",
          gap: "1rem",
        }}
      >
        <Box sx={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: "0.5rem" }}>
          <Typography
            component="div"
            sx={{
              fontSize: { xs: "1.875rem", sm: "2.25rem" },
              fontWeight: 800,
              color: "common.black",
              lineHeight: 1.05,
              fontVariantNumeric: "tabular-nums",
            }}
          >
            <RollingText value={fmtSpotPrice(hoverPoint?.p ?? currentPrice, asset)} />
          </Typography>
          <Box sx={{ display: "flex", alignItems: "center", gap: "0.625rem", flexWrap: "wrap" }}>
            {target != null && (hoverPoint?.p ?? currentPrice) != null && (
              <Typography
                component="div"
                sx={{
                  fontSize: "0.9375rem",
                  fontWeight: 700,
                  color: (hoverPoint?.p ?? currentPrice ?? 0) >= target ? "#4ADE80" : "#F87171",
                  fontVariantNumeric: "tabular-nums",
                  display: "inline-flex",
                  alignItems: "baseline",
                  gap: "0.3rem",
                }}
              >
                <RollingText value={fmtDeltaPrice((hoverPoint?.p ?? currentPrice ?? 0) - target, asset)} />
                <span>vs beat</span>
              </Typography>
            )}
            {priceToBeat != null && (
              <Box sx={{ px: "0.625rem", py: "0.225rem", borderRadius: "0.5rem", backgroundColor: "surfaceBg.softInset" }}>
                <Typography sx={{ fontSize: "0.8125rem", fontWeight: 600, color: "grey.200", fontVariantNumeric: "tabular-nums" }}>
                  Target: <Box component="span" sx={{ color: "common.black", fontWeight: 700 }}>{fmtSpotPrice(priceToBeat, asset)}</Box>
                </Typography>
              </Box>
            )}
          </Box>
        </Box>

        {/* Constantly Moving Live SVG Spot Chart */}
        <Box
          ref={wrapRef}
          sx={{
            position: "relative",
            width: "100%",
            height: `${height}px`,
            userSelect: "none",
            "& .fast-beacon-ring": {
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
              const rect = e.currentTarget.getBoundingClientRect();
              const relX = e.clientX - rect.left;
              if (relX < PAD_L || relX > PAD_L + plotW) setHoverX(null);
              else setHoverX(relX);
            }}
            onPointerLeave={() => setHoverX(null)}
          >
            <defs>
              <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={lineColor} stopOpacity={0.28} />
                <stop offset="100%" stopColor={lineColor} stopOpacity={0} />
              </linearGradient>
            </defs>

            {[0.2, 0.5, 0.8].map((f) => {
              const y = PAD_T + f * plotH;
              return (
                <line
                  key={f}
                  x1={PAD_L}
                  x2={PAD_L + plotW}
                  y1={y}
                  y2={y}
                  stroke="rgba(255,255,255,0.05)"
                  strokeWidth={1}
                />
              );
            })}

            {targetY != null && target != null && (
              <g>
                <line
                  x1={PAD_L}
                  x2={PAD_L + plotW}
                  y1={targetY}
                  y2={targetY}
                  stroke="rgba(255,255,255,0.28)"
                  strokeWidth={1.25}
                  strokeDasharray="4 4"
                />
                <rect
                  x={PAD_L + plotW + 6}
                  y={targetY - 10}
                  width={PAD_R - 8}
                  height={20}
                  rx={5}
                  fill="#262626"
                />
                <text
                  x={PAD_L + plotW + (PAD_R - 2) / 2}
                  y={targetY + 3.5}
                  textAnchor="middle"
                  fill="#D4D4D4"
                  fontSize="10.5"
                  fontWeight={700}
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {fmtSpotPrice(target, asset)}
                </text>
              </g>
            )}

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

            {hoverPoint && (
              <g>
                <line
                  x1={xOf(hoverPoint.t)}
                  x2={xOf(hoverPoint.t)}
                  y1={PAD_T}
                  y2={PAD_T + plotH}
                  stroke="rgba(255,255,255,0.22)"
                  strokeDasharray="3 3"
                />
                <circle cx={xOf(hoverPoint.t)} cy={yOf(hoverPoint.p)} r={4.5} fill={lineColor} stroke="#141414" strokeWidth={1.5} />
                <rect
                  x={Math.max(PAD_L, Math.min(PAD_L + plotW - 64, xOf(hoverPoint.t) - 32))}
                  y={PAD_T + plotH + 4}
                  width={64}
                  height={18}
                  rx={4}
                  fill="#262626"
                />
                <text
                  x={Math.max(PAD_L + 32, Math.min(PAD_L + plotW - 32, xOf(hoverPoint.t)))}
                  y={PAD_T + plotH + 16}
                  textAnchor="middle"
                  fill="#FAFAFA"
                  fontSize="10"
                  fontWeight={600}
                >
                  {fmtShortTime(hoverPoint.t)}
                </text>
              </g>
            )}

            {tipPt && (
              <g>
                {!isEnded && <circle className="fast-beacon-ring" cx={tipX} cy={tipY} r={7.5} fill={lineColor} />}
                <circle cx={tipX} cy={tipY} r={4} fill={lineColor} stroke="#141414" strokeWidth={1.5} />
                <rect
                  x={PAD_L + plotW + 6}
                  y={Math.max(PAD_T, Math.min(PAD_T + plotH - 20, tipY - 10))}
                  width={PAD_R - 8}
                  height={20}
                  rx={5}
                  fill={lineColor}
                />
                <text
                  x={PAD_L + plotW + (PAD_R - 2) / 2}
                  y={Math.max(PAD_T, Math.min(PAD_T + plotH - 20, tipY - 10)) + 13.5}
                  textAnchor="middle"
                  fill="#0A0A0A"
                  fontSize="10.5"
                  fontWeight={800}
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {fmtSpotPrice(tipPt.p, asset)}
                </text>
              </g>
            )}

            {xTicks.map((ms, idx) => (
              <text key={idx} x={xOf(ms)} y={height - 6} textAnchor="middle" fill="#7A7A7A" fontSize="10.5" fontWeight={500}>
                {fmtShortTime(ms)}
              </text>
            ))}
          </svg>
        </Box>

        {/* Next Round Rollover CTA when round has ended */}
        {isEnded && onOpenNextRound && (
          <ButtonBase
            onClick={() => onOpenNextRound(nextSlug)}
            sx={{
              p: "0.625rem 0.875rem",
              borderRadius: "0.75rem",
              backgroundColor: "rgba(34,197,94,0.14)",
              color: "#4ADE80",
              justifyContent: "space-between",
              width: "100%",
              "&:hover": { backgroundColor: "rgba(34,197,94,0.22)" },
            }}
          >
            <Typography sx={{ fontSize: "0.8125rem", fontWeight: 700 }}>
              This {intervalLabel} round has closed
            </Typography>
            <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.3rem", fontSize: "0.8125rem", fontWeight: 800 }}>
              Jump to live next round <ArrowForwardRoundedIcon sx={{ fontSize: "1rem" }} />
            </Box>
          </ButtonBase>
        )}
      </Box>
    </Box>
  );
}
