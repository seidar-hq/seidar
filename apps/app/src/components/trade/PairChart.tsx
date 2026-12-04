"use client";

import { memo, useCallback, useEffect, useMemo, useRef } from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { styled } from "@mui/material/styles";
import TokenLogo from "@/components/common/TokenLogo";
import {
  TradingViewCanvas,
  resolutionSeconds,
  tvApiRes,
  type TvBar,
  type TvFetchBarsResult,
  type TvOrderLine,
  type TvPeriodParams,
} from "@/components/trade/perps/PerpsChart";
import { apiJson } from "@/lib/api";
import { formatAmount } from "@/lib/format";
import { useShared } from "@/lib/useShared";
import type { SwapToken } from "@/components/swap/TokenSelectDialog";

const Card = styled(Box)(({ theme }) => ({
  display: "flex",
  flexDirection: "column",
  borderRadius: "0.875rem",
  backgroundColor: theme.palette.surfaceBg.section,
  border: `0.0625rem solid ${theme.palette.border.main1000}`,
  overflow: "hidden",
}));

const PAIR_CHART_HEIGHT = { xs: "28.5rem", md: "36.5rem" } as const;

const USD_STABLES = new Set(["USDC", "PYUSD", "USDT0", "USDGLO"]);

const RANGE_FALLBACKS: Record<string, string[]> = {
  "1": ["1h", "1d", "7d"],
  "5": ["1h", "1d", "7d"],
  "15": ["1d", "7d"],
  "60": ["30d", "7d", "1d"],
  "240": ["30d", "7d", "1d"],
  D: ["1y", "90d", "30d", "7d"],
  "1D": ["1y", "90d", "30d", "7d"],
};

type ZenexCandleResp = {
  ok?: boolean;
  candles?: { t: number; o: number; h: number; l: number; c: number; v?: number }[];
};

type PriceChartResp = {
  ok?: boolean;
  points?: { t: number; px: number }[];
  change?: number | null;
};

const assetRef = (t: SwapToken) =>
  !t.issuer && t.code === "XLM" ? "native" : t.issuer ? `${t.code}:${t.issuer}` : null;

function pointsToOhlcBars(points: { t: number; px: number }[], resolution: string): TvBar[] {
  if (!points.length) return [];
  const bucketMs = resolutionSeconds(resolution) * 1000;
  const sorted = points
    .map((p) => ({ t: p.t < 1e12 ? p.t * 1000 : p.t, px: p.px }))
    .filter((p) => Number.isFinite(p.t) && Number.isFinite(p.px) && p.px > 0)
    .sort((a, b) => a.t - b.t);
  if (!sorted.length) return [];

  const buckets = new Map<number, number[]>();
  for (const p of sorted) {
    const key = Math.floor(p.t / bucketMs) * bucketMs;
    const arr = buckets.get(key);
    if (arr) arr.push(p.px);
    else buckets.set(key, [p.px]);
  }

  const out: TvBar[] = [];
  let prevClose: number | null = null;
  for (const [time, vals] of [...buckets.entries()].sort((a, b) => a[0] - b[0])) {
    const open = prevClose ?? vals[0];
    const close = vals[vals.length - 1];
    out.push({
      time,
      open,
      high: Math.max(open, ...vals),
      low: Math.min(open, ...vals),
      close,
      volume: 0,
    });
    prevClose = close;
  }
  return out;
}

function synthesizeLiveBars(livePrice: number | null, resolution: string): TvBar[] {
  if (!livePrice || !Number.isFinite(livePrice) || livePrice <= 0) return [];
  const bucketMs = resolutionSeconds(resolution) * 1000;
  const nowBucket = Math.floor(Date.now() / bucketMs) * bucketMs;
  return Array.from({ length: 24 }, (_, i) => ({
    time: nowBucket - (23 - i) * bucketMs,
    open: livePrice,
    high: livePrice,
    low: livePrice,
    close: livePrice,
    volume: 0,
  }));
}

/**
 * Full TradingView candlestick chart for the active Swap pair (`base / quote`) with
 * live market ticks and interactive order lines (Market execution/slippage floor,
 * Limit TP/SL/Trailing/OCO/Bracket, and DCA price range).
 */
export default memo(function PairChart({
  base,
  quote,
  liveRate,
  orderLines,
}: {
  base: SwapToken | null;
  quote: SwapToken | null;
  liveRate?: number | null;
  orderLines?: TvOrderLine[];
}) {
  const a = base ? assetRef(base) : null;
  const b = quote ? assetRef(quote) : null;
  const sameToken = Boolean(base && quote && base.contract === quote.contract);
  const validPair = Boolean(base && quote && !sameToken);

  const isXlmUsd = Boolean(
    base &&
      quote &&
      base.code.toUpperCase() === "XLM" &&
      !base.issuer &&
      USD_STABLES.has(quote.code.toUpperCase()),
  );
  const isUsdXlm = Boolean(
    base &&
      quote &&
      USD_STABLES.has(base.code.toUpperCase()) &&
      quote.code.toUpperCase() === "XLM" &&
      !quote.issuer,
  );

  // Fetch 24h summary (last price + 24h % change) for the header strip
  const summaryKey = a && b && !sameToken ? `pair-summary:${a}:${b}` : null;
  const { value: summary } = useShared<PriceChartResp | null>(
    summaryKey,
    async () => {
      const r = await apiJson<PriceChartResp>(
        `/api/prices/chart?asset=${encodeURIComponent(a!)}&counter=${encodeURIComponent(b!)}&range=1d`,
      );
      return r?.ok ? r : null;
    },
    60_000,
  );

  const spotFromTokens = useMemo(() => {
    if (!base || !quote) return null;
    if (base.price && quote.price && quote.price > 0) return base.price / quote.price;
    return null;
  }, [base, quote]);

  const summaryLast = summary?.points?.length ? summary.points[summary.points.length - 1]?.px : null;
  const effectiveLivePrice =
    liveRate && Number.isFinite(liveRate) && liveRate > 0
      ? liveRate
      : spotFromTokens ?? summaryLast ?? null;

  const change = summary?.change ?? null;
  const up = (change ?? 0) >= 0;

  const livePriceRef = useRef<number | null>(effectiveLivePrice);
  const tickSinkRef = useRef<((price: number) => void) | null>(null);
  const cacheRef = useRef<Map<string, { at: number; bars: TvBar[] }>>(new Map());
  const zenexActiveRef = useRef(false);

  livePriceRef.current = effectiveLivePrice;

  const registerTickSink = useCallback((fn: ((price: number) => void) | null) => {
    tickSinkRef.current = fn;
  }, []);

  useEffect(() => {
    cacheRef.current.clear();
    zenexActiveRef.current = false;
  }, [a, b, base?.contract, quote?.contract]);

  useEffect(() => {
    if (effectiveLivePrice && Number.isFinite(effectiveLivePrice) && effectiveLivePrice > 0) {
      tickSinkRef.current?.(effectiveLivePrice);
    }
  }, [effectiveLivePrice]);

  const loadPairSeries = useCallback(
    async (resolution: string): Promise<TvBar[]> => {
      const extendToNow = (bars: TvBar[]): TvBar[] => {
        if (!bars.length) return bars;
        const bucketMs = resolutionSeconds(resolution) * 1000;
        const nowBucket = Math.floor(Date.now() / bucketMs) * bucketMs;
        const out = bars.slice();
        let last = out[out.length - 1];
        const fillPx = livePriceRef.current && livePriceRef.current > 0 ? livePriceRef.current : last.close;
        let added = 0;
        while (last.time < nowBucket && added < 96) {
          const nextTime = last.time + bucketMs;
          const next: TvBar = {
            time: nextTime,
            open: last.close,
            high: Math.max(last.close, fillPx),
            low: Math.min(last.close, fillPx),
            close: fillPx,
            volume: 0,
          };
          out.push(next);
          last = next;
          added++;
        }
        return out;
      };

      if (!a || !b) return extendToNow(synthesizeLiveBars(livePriceRef.current, resolution));
      const cacheKey = `${a}:${b}:${resolution}`;
      const cached = cacheRef.current.get(cacheKey);
      if (cached && Date.now() - cached.at < 60_000) return extendToNow(cached.bars);

      const candidates = RANGE_FALLBACKS[resolution] ?? ["30d", "7d", "1d"];
      let coarsePts: { t: number; px: number }[] | null = null;
      let pickedRange = "";
      for (const range of candidates) {
        const resp = await apiJson<PriceChartResp>(
          `/api/prices/chart?asset=${encodeURIComponent(a)}&counter=${encodeURIComponent(b)}&range=${encodeURIComponent(range)}`,
        ).catch(() => null);
        if (resp?.ok && Array.isArray(resp.points) && resp.points.length >= 2) {
          coarsePts = resp.points;
          pickedRange = range;
          break;
        }
      }

      if (coarsePts) {
        let merged = coarsePts;
        if ((resolution === "60" || resolution === "240") && pickedRange !== "1d") {
          const dayResp = await apiJson<PriceChartResp>(
            `/api/prices/chart?asset=${encodeURIComponent(a)}&counter=${encodeURIComponent(b)}&range=1d`,
          ).catch(() => null);
          if (dayResp?.ok && Array.isArray(dayResp.points) && dayResp.points.length >= 2) {
            const norm = (p: { t: number; px: number }) => ({ t: p.t < 1e12 ? p.t * 1000 : p.t, px: p.px });
            const dayNorm = dayResp.points.map(norm);
            const dayStart = Math.min(...dayNorm.map((p) => p.t));
            merged = [...coarsePts.map(norm).filter((p) => p.t < dayStart), ...dayNorm];
          }
        }
        const bars = extendToNow(pointsToOhlcBars(merged, resolution));
        if (bars.length) {
          cacheRef.current.set(cacheKey, { at: Date.now(), bars });
          return bars;
        }
      }

      return extendToNow(synthesizeLiveBars(livePriceRef.current, resolution));
    },
    [a, b],
  );

  const invertBar = (k: { t: number; o: number; h: number; l: number; c: number; v?: number }): TvBar => ({
    time: k.t,
    open: k.o > 0 ? 1 / k.o : 0,
    high: k.l > 0 ? 1 / k.l : 0,
    low: k.h > 0 ? 1 / k.h : 0,
    close: k.c > 0 ? 1 / k.c : 0,
    volume: k.v ?? 0,
  });

  const fetchBars = useCallback(
    async (resolution: string, periodParams: TvPeriodParams): Promise<TvFetchBarsResult> => {
      if ((isXlmUsd || isUsdXlm) && (periodParams.firstDataRequest || zenexActiveRef.current)) {
        const apiRes = tvApiRes(resolution);
        const cbParam = periodParams.countBack ? `&countback=${periodParams.countBack}` : "";
        const resp = await apiJson<ZenexCandleResp>(
          `/api/zenex/candles?symbol=XLMUSD&resolution=${encodeURIComponent(apiRes)}&from=${periodParams.from}&to=${periodParams.to}${cbParam}`,
        ).catch(() => null);
        const zenexBars: TvBar[] = (resp?.candles ?? []).map((k) =>
          isUsdXlm
            ? invertBar(k)
            : { time: k.t, open: k.o, high: k.h, low: k.l, close: k.c, volume: k.v ?? 0 },
        );
        if (zenexBars.length) {
          zenexActiveRef.current = true;
          return { bars: zenexBars, noData: false };
        }
        if (!periodParams.firstDataRequest && zenexActiveRef.current) {
          return { bars: [], noData: true };
        }
      }

      const series = await loadPairSeries(resolution);
      if (!series.length) return { bars: [], noData: true };
      if (periodParams.firstDataRequest) return { bars: series, noData: false };
      const fromMs = periodParams.from * 1000;
      const toMs = periodParams.to * 1000;
      const slice = series.filter((bar) => bar.time >= fromMs && bar.time < toMs);
      return { bars: slice, noData: slice.length === 0 };
    },
    [isXlmUsd, isUsdXlm, loadPairSeries],
  );

  const fetchLatestBars = useCallback(
    async (resolution: string): Promise<TvBar[]> => {
      if ((isXlmUsd || isUsdXlm) && zenexActiveRef.current) {
        const apiRes = tvApiRes(resolution);
        const secPerBar = resolutionSeconds(resolution);
        const nowSec = Math.floor(Date.now() / 1000);
        const resp = await apiJson<ZenexCandleResp>(
          `/api/zenex/candles?symbol=XLMUSD&resolution=${encodeURIComponent(apiRes)}&from=${nowSec - secPerBar * 3}&to=${nowSec}&countback=3`,
        ).catch(() => null);
        return (resp?.candles ?? []).map((k) =>
          isUsdXlm
            ? invertBar(k)
            : { time: k.t, open: k.o, high: k.h, low: k.l, close: k.c, volume: k.v ?? 0 },
        );
      }
      if (!a || !b) return [];
      const range = resolution === "1" || resolution === "5" ? "1h" : "1d";
      const resp = await apiJson<PriceChartResp>(
        `/api/prices/chart?asset=${encodeURIComponent(a)}&counter=${encodeURIComponent(b)}&range=${range}`,
      ).catch(() => null);
      if (!resp?.ok || !Array.isArray(resp.points) || !resp.points.length) return [];
      return pointsToOhlcBars(resp.points, resolution).slice(-2);
    },
    [isXlmUsd, isUsdXlm, a, b],
  );

  const symbolKey = validPair ? `${base!.contract}:${quote!.contract}` : "empty";
  const displaySymbol = validPair ? `${base!.code.toUpperCase()}/${quote!.code.toUpperCase()}` : "XLM/USDC";
  const activeLinesCount = (orderLines ?? []).filter((l) => Number.isFinite(l.price) && l.price > 0).length;

  return (
    <Card>
      {/* Header strip: Pair logos, symbol, live price, 24h change, and active order overlay indicator */}
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: "0.75rem",
          px: "1.25rem",
          py: "0.9375rem",
          borderBottom: (t) => `0.0625rem solid ${t.palette.border.main1000}`,
        }}
      >
        <Box sx={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
          {base && quote && (
            <Box sx={{ display: "flex" }}>
              <TokenLogo code={base.code} issuer={base.issuer} size="2.25rem" />
              <Box sx={{ ml: "-0.5rem" }}>
                <TokenLogo code={quote.code} issuer={quote.issuer} size="2.25rem" />
              </Box>
            </Box>
          )}
          <Box sx={{ display: "flex", alignItems: "baseline", gap: "0.625rem", flexWrap: "wrap" }}>
            <Typography variant="subtitle2" color="common.black" sx={{ fontWeight: 700 }}>
              {base && quote ? `${base.code} / ${quote.code}` : "Select a pair"}
            </Typography>
            {effectiveLivePrice != null && (
              <Typography sx={{ fontSize: "1.0625rem", fontWeight: 700, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
                {formatAmount(effectiveLivePrice, 6)}
              </Typography>
            )}
            {change != null && (
              <Typography
                sx={{
                  fontSize: "0.8125rem",
                  fontWeight: 600,
                  color: up ? "green.main" : "error.main",
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {up ? "+" : ""}
                {change.toFixed(2)}%
              </Typography>
            )}
          </Box>
        </Box>

        {activeLinesCount > 0 && (
          <Box
            sx={{
              display: "inline-flex",
              alignItems: "center",
              gap: "0.375rem",
              px: "0.625rem",
              py: "0.25rem",
              borderRadius: "999rem",
              backgroundColor: "overlay.white05",
              border: "0.0625rem solid",
              borderColor: "overlay.white08",
            }}
          >
            <Box
              sx={{
                width: "0.4375rem",
                height: "0.4375rem",
                borderRadius: "50%",
                backgroundColor: "primary.main",
              }}
            />
            <Typography sx={{ fontSize: "0.75rem", fontWeight: 600, color: "grey.200" }}>
              {activeLinesCount} order {activeLinesCount === 1 ? "line" : "lines"} on chart
            </Typography>
          </Box>
        )}
      </Box>

      {/* TradingView Chart Canvas */}
      {!validPair ? (
        <Box
          sx={{
            height: { xs: "28.5rem", md: "36.5rem" },
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: "#11100E",
          }}
        >
          <Typography variant="subtitle2" color="grey.200">
            Pick two different tokens to view the live TradingView chart.
          </Typography>
        </Box>
      ) : (
        <TradingViewCanvas
          symbolKey={symbolKey}
          displaySymbol={displaySymbol}
          description={`${base!.code.toUpperCase()} / ${quote!.code.toUpperCase()}`}
          exchange="STELLAR"
          exchangeDesc="Stellar Market"
          height={PAIR_CHART_HEIGHT}
          livePriceRef={livePriceRef}
          registerTickSink={registerTickSink}
          fetchBars={fetchBars}
          fetchLatestBars={fetchLatestBars}
          pollMs={isXlmUsd || isUsdXlm ? 3_000 : 30_000}
          orderLines={orderLines}
        />
      )}
    </Card>
  );
});
