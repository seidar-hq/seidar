"use client";

import { memo, useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import Box from "@mui/material/Box";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { useTheme } from "@mui/material/styles";
import { apiJson } from "@/lib/api";
import { formatAmount, formatUsd } from "@/lib/format";
import PerpsMarketSelect from "./PerpsMarketSelect";
import { fmtPx, type PerpsMarket, type PerpsMarketSummary } from "./usePerps";

export type TvBar = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
};

export type TvPeriodParams = {
  from: number;
  to: number;
  countBack?: number;
  firstDataRequest?: boolean;
};

export type TvFetchBarsResult = {
  bars: TvBar[];
  noData?: boolean;
};

type TvSymbolInfo = {
  name: string;
  ticker?: string;
  description: string;
  type: string;
  session: string;
  timezone: string;
  exchange: string;
  listed_exchange: string;
  minmov: number;
  pricescale: number;
  has_intraday: boolean;
  intraday_multipliers: string[];
  has_daily: boolean;
  daily_multipliers: string[];
  has_weekly_and_monthly: boolean;
  supported_resolutions: string[];
  visible_plots_set: "ohlc" | "ohlcv" | "c";
  volume_precision: number;
  data_status: "streaming";
  format: "price";
};

export type TvOrderLine = {
  id: string;
  price: number;
  text: string;
  quantity?: string;
  color: string;
  lineStyle?: 0 | 1 | 2;
  onMove?: (newPrice: number) => void;
};

type TvOrderLineAdapter = {
  setPrice: (p: number) => TvOrderLineAdapter;
  getPrice: () => number;
  setText: (t: string) => TvOrderLineAdapter;
  setQuantity: (q: string) => TvOrderLineAdapter;
  setTooltip?: (t: string) => TvOrderLineAdapter;
  setEditable?: (v: boolean) => TvOrderLineAdapter;
  setCancellable?: (v: boolean) => TvOrderLineAdapter;
  setLineColor: (c: string) => TvOrderLineAdapter;
  setLineStyle: (s: number) => TvOrderLineAdapter;
  setLineWidth: (w: number) => TvOrderLineAdapter;
  setLineLength: (l: number) => TvOrderLineAdapter;
  setExtendLeft: (e: boolean) => TvOrderLineAdapter;
  setBodyBackgroundColor: (c: string) => TvOrderLineAdapter;
  setBodyBorderColor: (c: string) => TvOrderLineAdapter;
  setBodyTextColor: (c: string) => TvOrderLineAdapter;
  setQuantityBackgroundColor: (c: string) => TvOrderLineAdapter;
  setQuantityBorderColor: (c: string) => TvOrderLineAdapter;
  setQuantityTextColor: (c: string) => TvOrderLineAdapter;
  onMove: (cb: () => void) => TvOrderLineAdapter;
  onMoving?: (cb: () => void) => TvOrderLineAdapter;
  remove: () => void;
};

type TvShapeApi = {
  getPoints?: () => { price: number; time: number }[];
  setPoints?: (pts: { price: number; time?: number }[]) => void;
  setProperties?: (props: Record<string, unknown>) => void;
};

type TvChartApi = {
  createOrderLine?: () => Promise<TvOrderLineAdapter> | TvOrderLineAdapter;
  createShape?: (point: { price: number; time?: number }, opts: Record<string, unknown>) => Promise<string | null> | string | null;
  getShapeById?: (entityId: string) => TvShapeApi | null;
  removeEntity?: (entityId: string) => void;
};

type TvWidgetInstance = {
  onChartReady: (cb: () => void) => void;
  activeChart?: () => TvChartApi;
  applyOverrides?: (overrides: Record<string, unknown>) => void;
  headerReady?: () => Promise<void>;
  subscribe?: (event: string, cb: (...args: unknown[]) => void) => void;
  unsubscribe?: (event: string, cb: (...args: unknown[]) => void) => void;
  remove: () => void;
};

type TvWidgetCtor = new (opts: Record<string, unknown>) => TvWidgetInstance;

declare global {
  interface Window {
    TradingView?: {
      widget?: TvWidgetCtor;
    };
  }
}

const TV_SCRIPT_SRC = "/charting_library/charting_library.standalone.js";
export const TV_SUPPORTED_RESOLUTIONS = ["1", "5", "15", "60", "240", "D", "1D"];
const TV_FAVORITE_INTERVALS = ["1", "5", "15", "60", "240", "D"];
const TV_TIME_FRAMES = [
  { text: "1d", resolution: "15", description: "1 Day", title: "1d" },
  { text: "5d", resolution: "60", description: "5 Days", title: "5d" },
  { text: "1m", resolution: "240", description: "1 Month", title: "1m" },
  { text: "3m", resolution: "1D", description: "3 Months", title: "3m" },
  { text: "6m", resolution: "1D", description: "6 Months", title: "6m" },
  { text: "1y", resolution: "1D", description: "1 Year", title: "1y" },
  { text: "5y", resolution: "1D", description: "All Available Data", title: "All" },
];

export const TV_CHART_OVERRIDES: Record<string, string | number | boolean> = {
  "paneProperties.background": "#0F0F0F",
  "paneProperties.backgroundType": "solid",
  "paneProperties.backgroundGradientStartColor": "#0F0F0F",
  "paneProperties.backgroundGradientEndColor": "#0F0F0F",
  "paneProperties.vertGridProperties.color": "#1C1C1C",
  "paneProperties.horzGridProperties.color": "#1C1C1C",
  "paneProperties.crossHairProperties.color": "#555555",
  "scalesProperties.backgroundColor": "#0F0F0F",
  "scalesProperties.textColor": "#9E9E9E",
  "scalesProperties.lineColor": "rgba(91, 91, 91, 0.28)",
  "mainSeriesProperties.candleStyle.upColor": "#01BA64",
  "mainSeriesProperties.candleStyle.downColor": "#FF2126",
  "mainSeriesProperties.candleStyle.borderUpColor": "#01BA64",
  "mainSeriesProperties.candleStyle.borderDownColor": "#FF2126",
  "mainSeriesProperties.candleStyle.wickUpColor": "#01BA64",
  "mainSeriesProperties.candleStyle.wickDownColor": "#FF2126",
  "mainSeriesProperties.priceAxisProperties.autoScale": true,
};

let tvScriptPromise: Promise<void> | null = null;

function clearTradingViewStorage(): void {
  if (typeof window === "undefined") return;
  try {
    for (const k of Object.keys(window.localStorage)) {
      if (k.startsWith("tradingview.")) window.localStorage.removeItem(k);
    }
  } catch {}
}

function loadTradingViewLibrary(): Promise<void> {
  if (typeof window === "undefined") return Promise.reject(new Error("window unavailable"));
  if (window.TradingView?.widget) return Promise.resolve();
  if (tvScriptPromise) return tvScriptPromise;
  tvScriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${TV_SCRIPT_SRC}"]`);
    if (existing) {
      if (window.TradingView?.widget) {
        resolve();
        return;
      }
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => {
        tvScriptPromise = null;
        reject(new Error("Failed to load TradingView library"));
      }, { once: true });
      return;
    }
    const script = document.createElement("script");
    script.src = TV_SCRIPT_SRC;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      tvScriptPromise = null;
      reject(new Error("Failed to load TradingView library"));
    };
    document.head.appendChild(script);
  });
  return tvScriptPromise;
}

export function tvApiRes(resolution: string): string {
  return resolution === "1D" ? "D" : resolution === "1W" ? "W" : resolution;
}

export function resolutionSeconds(resolution: string): number {
  if (resolution === "D" || resolution === "1D") return 86_400;
  if (resolution === "W" || resolution === "1W") return 7 * 86_400;
  const mins = Number(resolution);
  return Number.isFinite(mins) && mins > 0 ? mins * 60 : 3600;
}

export function dedupeTvBars(raw: TvBar[]): TvBar[] {
  const sorted = raw.slice().sort((a, b) => a.time - b.time);
  const out: TvBar[] = [];
  for (const k of sorted) {
    if (out.length && out[out.length - 1].time === k.time) {
      const prev = out[out.length - 1];
      out[out.length - 1] = {
        time: k.time,
        open: k.open,
        high: Math.max(prev.high, k.high),
        low: Math.min(prev.low, k.low),
        close: k.close,
        volume: Math.max(prev.volume ?? 0, k.volume ?? 0),
      };
    } else {
      out.push({ time: k.time, open: k.open, high: k.high, low: k.low, close: k.close, volume: k.volume ?? 0 });
    }
  }
  return out;
}

function priceScaleFor(price: number | null): number {
  if (!price || !Number.isFinite(price)) return 100_000;
  if (price < 1) return 100_000;
  if (price < 10) return 10_000;
  if (price < 1_000) return 1_000;
  return 100;
}

function compactUsd2(v: number | null | undefined): string {
  const n = Number(v ?? 0);
  if (!Number.isFinite(n)) return "--";
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (abs < 1_000) return `${sign}$${abs.toFixed(2)}`;
  if (abs < 1_000_000) return `${sign}$${(abs / 1_000).toFixed(2)}K`;
  if (abs < 1_000_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
  return `${sign}$${(abs / 1_000_000_000).toFixed(2)}B`;
}

function signedPct(v: number, digits = 4): string {
  if (!Number.isFinite(v)) return "--";
  const prefix = v > 0 ? "+" : v < 0 ? "-" : "";
  return `${prefix}${Math.abs(v).toFixed(digits)}%`;
}

function traderRatePct1h(perSec: string | undefined): number {
  if (!perSec) return 0;
  const v = -(Number(perSec) / 1e18) * 3600 * 100;
  return Number.isFinite(v) ? v : 0;
}

function mergeCandleWithLive(bar: TvBar, prev: TvBar | null, livePrice: number | null, updatedWithLive: boolean): TvBar {
  let out = bar;
  if (prev && prev.time === bar.time) {
    out = {
      time: bar.time,
      open: prev.open || bar.open,
      high: Math.max(bar.high, prev.high),
      low: Math.min(bar.low, prev.low),
      close: bar.close,
      volume: Math.max(bar.volume ?? 0, prev.volume ?? 0),
    };
  }
  if (livePrice && Number.isFinite(livePrice) && livePrice > 0 && updatedWithLive) {
    out = {
      ...out,
      high: Math.max(out.high, livePrice),
      low: Math.min(out.low, livePrice),
      close: livePrice,
    };
  }
  return out;
}

type CandleResp = {
  ok?: boolean;
  candles?: { t: number; o: number; h: number; l: number; c: number; v?: number }[];
};

function isIframeScrollOverflow(v: string): boolean {
  return v === "auto" || v === "scroll" || v === "overlay";
}

function isIframeScrollable(target: EventTarget | null, doc: Document, dx: number, dy: number): boolean {
  if (dx === 0 && dy === 0) return false;
  const view = doc.defaultView ?? window;
  const node = target && typeof target === "object" && "nodeType" in target ? (target as Node) : null;
  let el: HTMLElement | null = node?.nodeType === 1 ? (node as HTMLElement) : node?.parentElement ?? null;
  const horiz = Math.abs(dx) > Math.abs(dy);
  while (el && el !== doc.body && el !== doc.documentElement) {
    const cs = view.getComputedStyle(el);
    if (horiz) {
      if (el.scrollWidth > el.clientWidth + 2 && isIframeScrollOverflow(cs.overflowX)) {
        const can = dx > 0 ? el.scrollLeft + el.clientWidth < el.scrollWidth - 2 : el.scrollLeft > 2;
        if (can) return true;
      }
    } else if (el.scrollHeight > el.clientHeight + 2 && isIframeScrollOverflow(cs.overflowY)) {
      const can = dy > 0 ? el.scrollTop + el.clientHeight < el.scrollHeight - 2 : el.scrollTop > 2;
      if (can) return true;
    }
    el = el.parentElement;
  }
  return false;
}

type SubscriberEntry = {
  symbol: string;
  resolution: string;
  bucketMs: number;
  onTick: (bar: TvBar) => void;
  lastBar: TvBar | null;
  timer: ReturnType<typeof setInterval>;
};

const DEFAULT_TV_HEIGHT = { xs: "25rem", md: "33.5rem" } as const;

type OrderLineEntry = {
  kind: "orderLine" | "shape";
  adapter?: TvOrderLineAdapter;
  entityId?: string;
  draggable: boolean;
  lastPrice: number;
  lastText: string;
  lastQuantity: string;
  lastColor: string;
  lastLineStyle: number;
};

export const TradingViewCanvas = memo(function TradingViewCanvas({
  symbolKey,
  displaySymbol,
  description,
  exchange = "SEIDAR",
  exchangeDesc = "Seidar Market Data",
  height = DEFAULT_TV_HEIGHT,
  livePriceRef,
  registerTickSink,
  fetchBars,
  fetchLatestBars,
  pollMs = 3_000,
  orderLines,
}: {
  symbolKey: string;
  displaySymbol: string;
  description: string;
  exchange?: string;
  exchangeDesc?: string;
  height?: string | number | Record<string, string>;
  livePriceRef: { current: number | null };
  registerTickSink: (fn: ((price: number) => void) | null) => void;
  fetchBars: (resolution: string, periodParams: TvPeriodParams) => Promise<TvFetchBarsResult>;
  fetchLatestBars?: (resolution: string) => Promise<TvBar[]>;
  pollMs?: number;
  orderLines?: TvOrderLine[];
}) {
  const containerId = useId().replace(/:/g, "_");
  const holderRef = useRef<HTMLDivElement | null>(null);
  const widgetRef = useRef<TvWidgetInstance | null>(null);
  const linesRef = useRef<Map<string, OrderLineEntry>>(new Map());
  const entityToLineIdRef = useRef<Map<string, string>>(new Map());
  const orderLineUnsupportedRef = useRef(false);
  const pendingIdsRef = useRef<Set<string>>(new Set());
  const latestSpecsRef = useRef<Map<string, TvOrderLine>>(new Map());
  const draggingIdRef = useRef<string | null>(null);
  const moveHandlersRef = useRef<Map<string, ((newPrice: number) => void) | undefined>>(new Map());
  const readyRef = useRef(false);
  const fetchBarsRef = useRef(fetchBars);
  const fetchLatestBarsRef = useRef(fetchLatestBars);
  fetchBarsRef.current = fetchBars;
  fetchLatestBarsRef.current = fetchLatestBars;
  const [ready, setReady] = useState(false);
  const [loadErr, setLoadErr] = useState<string | null>(null);

  useEffect(() => {
    let disposed = false;
    let widget: TvWidgetInstance | null = null;
    const subscribers = new Map<string, SubscriberEntry>();
    const latestBarByRes = new Map<string, TvBar>();
    const linesMap = linesRef.current;
    const moveHandlersMap = moveHandlersRef.current;
    let liveTouchedAt = 0;
    let idleId: number | null = null;
    let fallbackIdleTimer: ReturnType<typeof setTimeout> | null = null;
    let revealSafetyTimer: ReturnType<typeof setTimeout> | null = null;
    let boundDoc: Document | null = null;
    let boundIframe: HTMLIFrameElement | null = null;
    let mo: MutationObserver | null = null;

    readyRef.current = false;
    if (holderRef.current) holderRef.current.style.pointerEvents = "none";

    let touchStartX = 0;
    let touchStartY = 0;
    let touchLastY = 0;
    let touchAxis: "none" | "x" | "y" = "none";

    const emitParentTouchScroll = (phase: "start" | "move" | "end", deltaY = 0) => {
      window.dispatchEvent(new CustomEvent("seidar:iframe-touch-scroll", { detail: { phase, deltaY } }));
    };

    const onIframeTouchStart = (e: TouchEvent) => {
      if (disposed) return;
      if (!e.touches || e.touches.length !== 1) {
        if (touchAxis === "y") emitParentTouchScroll("end");
        touchAxis = "x";
        return;
      }
      const t = e.touches[0];
      const iframeW = boundIframe?.clientWidth ?? 0;
      const inRightScale = iframeW > 140 && t.clientX > iframeW - 76;
      const interactive =
        e.target instanceof Element &&
        !!e.target.closest("button, a, input, select, [role='button'], [role='menuitem'], [role='dialog']");
      touchStartX = t.clientX;
      touchStartY = t.clientY;
      touchLastY = t.clientY;
      touchAxis = inRightScale || interactive ? "x" : "none";
    };

    const onIframeTouchMove = (e: TouchEvent) => {
      if (disposed || touchAxis === "x") return;
      if (!e.touches || e.touches.length !== 1) {
        if (touchAxis === "y") emitParentTouchScroll("end");
        touchAxis = "x";
        return;
      }
      const t = e.touches[0];
      const totalDx = touchStartX - t.clientX;
      const totalDy = touchStartY - t.clientY;
      if (touchAxis === "none") {
        if (Math.hypot(totalDx, totalDy) < 6) return;
        const doc = boundIframe?.contentDocument;
        if (Math.abs(totalDy) > Math.abs(totalDx) * 1.15 && !(doc && isIframeScrollable(e.target, doc, totalDx, totalDy))) {
          touchAxis = "y";
          touchLastY = t.clientY;
          emitParentTouchScroll("start");
        } else {
          touchAxis = "x";
          return;
        }
      }
      const stepDy = touchLastY - t.clientY;
      touchLastY = t.clientY;
      if (e.cancelable) e.preventDefault();
      e.stopPropagation();
      if (stepDy !== 0) {
        emitParentTouchScroll("move", stepDy);
      }
    };

    const onIframeTouchEnd = () => {
      if (touchAxis === "y") {
        emitParentTouchScroll("end");
      }
      touchAxis = "none";
    };

    const onIframeWheel = (e: WheelEvent) => {
      if (disposed || e.ctrlKey) return;
      const doc = boundIframe?.contentDocument;
      if (doc && isIframeScrollable(e.target, doc, e.deltaX, e.deltaY)) return;
      e.preventDefault();
      e.stopPropagation();
      const mult = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1;
      window.scrollBy({ left: e.deltaX * mult, top: e.deltaY * mult, behavior: "auto" });
    };

    const detachIframeWheel = () => {
      if (boundDoc) {
        try {
          boundDoc.removeEventListener("wheel", onIframeWheel, { capture: true });
          boundDoc.removeEventListener("touchstart", onIframeTouchStart, { capture: true });
          boundDoc.removeEventListener("touchmove", onIframeTouchMove, { capture: true });
          boundDoc.removeEventListener("touchend", onIframeTouchEnd, { capture: true });
          boundDoc.removeEventListener("touchcancel", onIframeTouchEnd, { capture: true });
        } catch {}
        boundDoc = null;
      }
      if (boundIframe) {
        boundIframe.removeEventListener("load", attachIframeWheel);
        boundIframe = null;
      }
    };

    function attachIframeWheel() {
      if (disposed) return;
      const iframe = holderRef.current?.querySelector("iframe");
      if (!iframe) return;
      try {
        const doc = iframe.contentDocument;
        if (!doc) {
          if (boundIframe !== iframe) {
            detachIframeWheel();
            boundIframe = iframe;
            iframe.addEventListener("load", attachIframeWheel);
          }
          return;
        }
        // Check contentDocument (not contentWindow): WindowProxy keeps the same identity from about:blank
        // through TradingView HTML navigation, whereas contentDocument changes when the chart document loads.
        if (boundIframe === iframe && boundDoc === doc) return;
        detachIframeWheel();
        boundIframe = iframe;
        boundDoc = doc;
        iframe.addEventListener("load", attachIframeWheel);
        doc.addEventListener("wheel", onIframeWheel, { passive: false, capture: true });
        doc.addEventListener("touchstart", onIframeTouchStart, { passive: true, capture: true });
        doc.addEventListener("touchmove", onIframeTouchMove, { passive: false, capture: true });
        doc.addEventListener("touchend", onIframeTouchEnd, { passive: true, capture: true });
        doc.addEventListener("touchcancel", onIframeTouchEnd, { passive: true, capture: true });
      } catch {}
    }

    if (holderRef.current && typeof MutationObserver !== "undefined") {
      mo = new MutationObserver(() => attachIframeWheel());
      mo.observe(holderRef.current, { childList: true });
    }

    const markReady = () => {
      if (disposed || readyRef.current) return;
      readyRef.current = true;
      if (revealSafetyTimer) {
        clearTimeout(revealSafetyTimer);
        revealSafetyTimer = null;
      }
      if (holderRef.current) {
        holderRef.current.style.pointerEvents = "auto";
      }
      attachIframeWheel();
      if (boundDoc) mo?.disconnect();
      setReady(true);
    };

    const pushLivePrice = (price: number) => {
      if (!Number.isFinite(price) || price <= 0) return;
      liveTouchedAt = Date.now();
      const nowMs = Date.now();
      for (const sub of subscribers.values()) {
        if (!sub.lastBar) continue;
        const bucketTime = Math.floor(nowMs / sub.bucketMs) * sub.bucketMs;
        if (bucketTime > sub.lastBar.time) {
          const open = sub.lastBar.close;
          const nextBar: TvBar = {
            time: bucketTime,
            open,
            high: Math.max(open, price),
            low: Math.min(open, price),
            close: price,
            volume: 0,
          };
          sub.lastBar = nextBar;
          latestBarByRes.set(sub.resolution, nextBar);
          sub.onTick(nextBar);
        } else if (bucketTime === sub.lastBar.time) {
          const updated: TvBar = {
            ...sub.lastBar,
            high: Math.max(sub.lastBar.high, price),
            low: Math.min(sub.lastBar.low, price),
            close: price,
          };
          sub.lastBar = updated;
          latestBarByRes.set(sub.resolution, updated);
          sub.onTick(updated);
        }
      }
    };

    registerTickSink(pushLivePrice);

    const datafeed = {
      onReady: (cb: (cfg: Record<string, unknown>) => void) => {
        setTimeout(() => {
          if (!disposed) {
            cb({
              supported_resolutions: TV_SUPPORTED_RESOLUTIONS,
              exchanges: [{ value: exchange, name: exchange, desc: exchangeDesc }],
              symbols_types: [{ name: "crypto", value: "crypto" }],
              supports_marks: false,
              supports_timescale_marks: false,
              supports_time: true,
            });
          }
        }, 0);
      },
      searchSymbols: (
        _userInput: string,
        _exchange: string,
        _symbolType: string,
        onResult: (items: unknown[]) => void,
      ) => {
        onResult([
          {
            symbol: displaySymbol,
            full_name: `${exchange}:${displaySymbol}`,
            description,
            exchange,
            ticker: symbolKey,
            type: "crypto",
          },
        ]);
      },
      resolveSymbol: (
        _symbolName: string,
        onResolve: (info: TvSymbolInfo) => void,
      ) => {
        const info: TvSymbolInfo = {
          name: displaySymbol,
          ticker: symbolKey,
          description,
          type: "crypto",
          session: "24x7",
          timezone: "Etc/UTC",
          exchange,
          listed_exchange: exchange,
          minmov: 1,
          pricescale: priceScaleFor(livePriceRef.current),
          has_intraday: true,
          intraday_multipliers: ["1", "5", "15", "60", "240"],
          has_daily: true,
          daily_multipliers: ["1"],
          has_weekly_and_monthly: false,
          supported_resolutions: TV_SUPPORTED_RESOLUTIONS,
          visible_plots_set: "ohlc",
          volume_precision: 2,
          data_status: "streaming",
          format: "price",
        };
        setTimeout(() => {
          if (!disposed) onResolve(info);
        }, 0);
      },
      getBars: async (
        _symbolInfo: TvSymbolInfo,
        resolution: string,
        periodParams: TvPeriodParams,
        onResult: (bars: TvBar[], meta?: { noData?: boolean }) => void,
        onError: (reason: string) => void,
      ) => {
        try {
          const result = await fetchBarsRef.current(resolution, periodParams);
          if (disposed) return;
          const deduped = dedupeTvBars(result.bars);
          if (!deduped.length) {
            onResult([], { noData: result.noData ?? true });
            return;
          }
          if (periodParams.firstDataRequest) {
            const live = livePriceRef.current;
            const bucketMs = resolutionSeconds(resolution) * 1000;
            const currentBucket = Math.floor(Date.now() / bucketMs) * bucketMs;
            const last = deduped[deduped.length - 1];
            if (live && live > 0) {
              if (currentBucket === last.time) {
                deduped[deduped.length - 1] = mergeCandleWithLive(last, last, live, true);
              } else if (currentBucket > last.time) {
                deduped.push({
                  time: currentBucket,
                  open: last.close,
                  high: Math.max(last.close, live),
                  low: Math.min(last.close, live),
                  close: live,
                  volume: 0,
                });
              }
            }
            const latestBar = deduped[deduped.length - 1];
            latestBarByRes.set(resolution, latestBar);
            for (const sub of subscribers.values()) {
              if (sub.resolution === resolution) {
                sub.lastBar = latestBar;
              }
            }
          }
          onResult(deduped, { noData: result.noData ?? false });
        } catch (e) {
          if (!disposed) onError(e instanceof Error ? e.message : "Failed to load chart bars");
        }
      },
      subscribeBars: (
        symbolInfo: TvSymbolInfo,
        resolution: string,
        onRealtimeCallback: (bar: TvBar) => void,
        subscriberUID: string,
      ) => {
        const ticker = symbolInfo.ticker || symbolKey;
        const secPerBar = resolutionSeconds(resolution);
        const bucketMs = secPerBar * 1000;

        const pollLatest = async () => {
          if (disposed || !fetchLatestBarsRef.current || (typeof document !== "undefined" && document.hidden)) return;
          const entry = subscribers.get(subscriberUID);
          if (!entry) return;
          const reqStarted = Date.now();
          try {
            const rawBars = await fetchLatestBarsRef.current(resolution);
            if (disposed || !subscribers.has(subscriberUID)) return;
            const bars = dedupeTvBars(rawBars);
            if (!bars.length) return;
            const live = livePriceRef.current;
            const keepLive = live != null && live > 0 && liveTouchedAt >= reqStarted - 4_000;
            for (const incoming of bars) {
              if (!entry.lastBar || incoming.time > entry.lastBar.time) {
                const isLatest = incoming === bars[bars.length - 1];
                const bar = mergeCandleWithLive(incoming, entry.lastBar, live, isLatest && keepLive);
                entry.lastBar = bar;
                latestBarByRes.set(resolution, bar);
                entry.onTick(bar);
              } else if (incoming.time === entry.lastBar.time) {
                const bar = mergeCandleWithLive(incoming, entry.lastBar, live, keepLive);
                entry.lastBar = bar;
                latestBarByRes.set(resolution, bar);
                entry.onTick(bar);
              }
            }
          } catch {
            // Live mark-price ticks keep the bar moving if a poll fails transiently.
          }
        };

        const timer = setInterval(() => void pollLatest(), pollMs);
        subscribers.set(subscriberUID, {
          symbol: ticker,
          resolution,
          bucketMs,
          onTick: onRealtimeCallback,
          lastBar: latestBarByRes.get(resolution) ?? null,
          timer,
        });
        if (fetchLatestBarsRef.current) void pollLatest();
      },
      unsubscribeBars: (subscriberUID: string) => {
        const entry = subscribers.get(subscriberUID);
        if (entry) {
          clearInterval(entry.timer);
          subscribers.delete(subscriberUID);
        }
      },
      getServerTime: (cb: (unixSec: number) => void) => {
        cb(Math.floor(Date.now() / 1000));
      },
    };

    const onVisible = () => {
      if (typeof document !== "undefined" && !document.hidden && livePriceRef.current) {
        pushLivePrice(livePriceRef.current);
      }
    };
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVisible);
    }

    setReady(false);
    setLoadErr(null);

    const bootChart = () => {
      if (disposed) return;
      clearTradingViewStorage();
      loadTradingViewLibrary()
        .then(() => {
          if (disposed || !holderRef.current || !window.TradingView?.widget) return;
          // Keep paneProperties.background 100% opaque (#0F0F0F) so TradingView's 2D canvases
          // never incur full-frame alpha-blending compositing lag on crosshair movement.
          const chartOverrides = { ...TV_CHART_OVERRIDES };
          widget = new window.TradingView.widget({
            container: holderRef.current,
            symbol: displaySymbol,
            interval: "60",
            library_path: "/charting_library/",
            custom_css_url: "/tradingview-custom.css?v=5",
            custom_font_family: '"Seidar Grotesk", -apple-system, BlinkMacSystemFont, sans-serif',
            locale: "en",
            datafeed,
            autosize: true,
            theme: "dark",
            timezone: "Etc/UTC",
            time_frames: TV_TIME_FRAMES,
            favorites: {
              intervals: TV_FAVORITE_INTERVALS,
            },
            disabled_features: [
              "header_symbol_search",
              "symbol_search_hot_key",
              "header_compare",
              "header_saveload",
              "create_volume_indicator_by_default",
              "mouse_wheel_scale",
              "mouse_wheel_scroll",
              "use_localstorage_for_settings",
              "popup_hints",
            ],
            enabled_features: [
              "display_market_status",
            ],
            loading_screen: {
              backgroundColor: "#0F0F0F",
              foregroundColor: "#AEBFFF",
            },
            overrides: chartOverrides,
            studies_overrides: {
              "volume.volume.color.0": "rgba(255, 33, 38, 0.28)",
              "volume.volume.color.1": "rgba(1, 186, 100, 0.28)",
            },
          });
          widgetRef.current = widget;
          revealSafetyTimer = setTimeout(markReady, 4_000);
          const onDrawingEvent = (idArg: unknown, typeArg: unknown) => {
            if (disposed || typeof idArg !== "string") return;
            const evType = String(typeArg ?? "");
            if (evType !== "move" && evType !== "points_changed" && evType !== "properties_changed") return;
            const lineId = entityToLineIdRef.current.get(idArg);
            if (!lineId) return;
            const fn = moveHandlersRef.current.get(lineId);
            if (!fn) return;
            try {
              const pts = widget?.activeChart?.()?.getShapeById?.(idArg)?.getPoints?.();
              const p = pts?.[0]?.price;
              if (typeof p === "number" && Number.isFinite(p) && p > 0) {
                const entry = linesRef.current.get(lineId);
                if (entry) entry.lastPrice = p;
                fn(p);
              }
            } catch {}
          };
          widget.onChartReady(() => {
            try {
              widget?.applyOverrides?.(chartOverrides);
            } catch {}
            try {
              widget?.subscribe?.("drawing_event", onDrawingEvent);
            } catch {}
            markReady();
          });
        })
        .catch((e) => {
          if (!disposed) setLoadErr(e instanceof Error ? e.message : "Failed to initialize chart");
        });
    };

    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof win.requestIdleCallback === "function") {
      idleId = win.requestIdleCallback(bootChart, { timeout: 120 });
    } else {
      fallbackIdleTimer = setTimeout(bootChart, 50);
    }

    return () => {
      disposed = true;
      readyRef.current = false;
      registerTickSink(null);
      if (idleId != null) win.cancelIdleCallback?.(idleId);
      if (fallbackIdleTimer) clearTimeout(fallbackIdleTimer);
      if (revealSafetyTimer) clearTimeout(revealSafetyTimer);
      mo?.disconnect();
      detachIframeWheel();
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisible);
      }
      for (const sub of subscribers.values()) {
        clearInterval(sub.timer);
      }
      subscribers.clear();
      linesMap.clear();
      entityToLineIdRef.current.clear();
      pendingIdsRef.current.clear();
      latestSpecsRef.current.clear();
      draggingIdRef.current = null;
      moveHandlersMap.clear();
      widgetRef.current = null;
      try {
        widget?.remove();
      } catch {}
    };
    // Re-initialize TradingView only when the chart identity changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbolKey, displaySymbol, exchange, description, pollMs]);

  useEffect(() => {
    if (!ready || !widgetRef.current) return;
    let chart: TvChartApi | null = null;
    try {
      chart = widgetRef.current.activeChart?.() ?? null;
    } catch {
      chart = null;
    }
    if (!chart || (!chart.createOrderLine && !chart.createShape)) return;

    const activeChart = chart;
    const shapeLabel = (text: string, qty: string) => (qty ? `${text} · ${qty}` : text);
    const removeEntry = (entry: OrderLineEntry) => {
      try {
        if (entry.kind === "orderLine") {
          entry.adapter?.remove();
        } else if (entry.entityId) {
          entityToLineIdRef.current.delete(entry.entityId);
          activeChart.removeEntity?.(entry.entityId);
        }
      } catch {}
    };

    const valid = (orderLines ?? []).filter((l) => Number.isFinite(l.price) && l.price > 0);
    const validById = new Map(valid.map((l) => [l.id, l]));
    latestSpecsRef.current = validById;

    // Remove lines that are no longer present or whose draggability changed.
    for (const [id, entry] of linesRef.current.entries()) {
      const next = validById.get(id);
      const nextDraggable = Boolean(next?.onMove);
      if (!next || entry.draggable !== nextDraggable) {
        removeEntry(entry);
        linesRef.current.delete(id);
        moveHandlersRef.current.delete(id);
      }
    }

    const applyUpdates = (entry: OrderLineEntry, spec: TvOrderLine) => {
      const qty = spec.quantity ?? "";
      const style = spec.lineStyle ?? 0;
      const isDraggingThis = draggingIdRef.current === spec.id;
      try {
        if (entry.kind === "shape" && entry.entityId) {
          const shape = activeChart.getShapeById?.(entry.entityId);
          if (!shape) return;
          if (!isDraggingThis) {
            const curPrice = shape.getPoints?.()?.[0]?.price ?? entry.lastPrice;
            const relDiff = Math.abs(curPrice - spec.price) / Math.max(spec.price, 1e-12);
            if (relDiff > 1e-6) {
              shape.setPoints?.([{ price: spec.price, time: Math.floor(Date.now() / 1000) }]);
              entry.lastPrice = spec.price;
            }
          }
          if (entry.lastText !== spec.text || entry.lastQuantity !== qty || entry.lastColor !== spec.color || entry.lastLineStyle !== style) {
            shape.setProperties?.({
              linecolor: spec.color,
              linestyle: style,
              text: shapeLabel(spec.text, qty),
              textcolor: spec.color,
            });
            entry.lastText = spec.text;
            entry.lastQuantity = qty;
            entry.lastColor = spec.color;
            entry.lastLineStyle = style;
          }
          return;
        }
        const adapter = entry.adapter;
        if (!adapter) return;
        if (!isDraggingThis) {
          let curPrice = entry.lastPrice;
          try {
            curPrice = adapter.getPrice();
          } catch {}
          const relDiff = Math.abs(curPrice - spec.price) / Math.max(spec.price, 1e-12);
          if (relDiff > 1e-6) {
            adapter.setPrice(spec.price);
            entry.lastPrice = spec.price;
          }
        }
        if (entry.lastText !== spec.text) {
          adapter.setText(spec.text);
          entry.lastText = spec.text;
        }
        if (entry.lastQuantity !== qty) {
          adapter.setQuantity(qty);
          entry.lastQuantity = qty;
        }
        if (entry.lastLineStyle !== style) {
          adapter.setLineStyle(style);
          entry.lastLineStyle = style;
        }
        if (entry.lastColor !== spec.color) {
          adapter
            .setLineColor(spec.color)
            .setBodyBorderColor(spec.color)
            .setBodyTextColor(spec.color)
            .setQuantityBackgroundColor(spec.color)
            .setQuantityBorderColor(spec.color);
          entry.lastColor = spec.color;
        }
      } catch {
        // Ignore transient chart teardown errors while switching symbols.
      }
    };

    const createHorizontalShape = (lineId: string) => {
      if (typeof activeChart.createShape !== "function") {
        pendingIdsRef.current.delete(lineId);
        return;
      }
      const initial = latestSpecsRef.current.get(lineId);
      if (!initial) {
        pendingIdsRef.current.delete(lineId);
        return;
      }
      const draggable = Boolean(initial.onMove);
      const qty = initial.quantity ?? "";
      const style = initial.lineStyle ?? 0;
      let created: Promise<string | null> | string | null = null;
      try {
        created = activeChart.createShape(
          { price: initial.price, time: Math.floor(Date.now() / 1000) },
          {
            shape: "horizontal_line",
            lock: !draggable,
            disableSelection: !draggable,
            disableSave: true,
            disableUndo: true,
            overrides: {
              linecolor: initial.color,
              linestyle: style,
              linewidth: 1.5,
              showLabel: true,
              text: shapeLabel(initial.text, qty),
              textcolor: initial.color,
              horzLabelsAlign: "right",
              vertLabelsAlign: "middle",
              fontsize: 12,
              bold: true,
            },
          },
        );
      } catch {
        pendingIdsRef.current.delete(lineId);
        return;
      }
      Promise.resolve(created)
        .then((entityId) => {
          pendingIdsRef.current.delete(lineId);
          if (!entityId) return;
          const latest = latestSpecsRef.current.get(lineId);
          if (!latest || !readyRef.current || !widgetRef.current) {
            try {
              activeChart.removeEntity?.(entityId);
            } catch {}
            return;
          }
          const dup = linesRef.current.get(lineId);
          if (dup) removeEntry(dup);
          const nextEntry: OrderLineEntry = {
            kind: "shape",
            entityId,
            draggable: Boolean(latest.onMove),
            lastPrice: initial.price,
            lastText: initial.text,
            lastQuantity: qty,
            lastColor: initial.color,
            lastLineStyle: style,
          };
          entityToLineIdRef.current.set(entityId, lineId);
          linesRef.current.set(lineId, nextEntry);
          applyUpdates(nextEntry, latest);
        })
        .catch(() => {
          pendingIdsRef.current.delete(lineId);
        });
    };

    for (const spec of valid) {
      moveHandlersRef.current.set(spec.id, spec.onMove);
      const existing = linesRef.current.get(spec.id);
      if (existing) {
        applyUpdates(existing, spec);
        continue;
      }
      if (pendingIdsRef.current.has(spec.id)) continue;
      pendingIdsRef.current.add(spec.id);

      const lineId = spec.id;

      if (orderLineUnsupportedRef.current || typeof activeChart.createOrderLine !== "function") {
        createHorizontalShape(lineId);
        continue;
      }

      let orderLineResult: Promise<TvOrderLineAdapter> | TvOrderLineAdapter;
      try {
        orderLineResult = activeChart.createOrderLine();
      } catch {
        orderLineUnsupportedRef.current = true;
        createHorizontalShape(lineId);
        continue;
      }

      Promise.resolve(orderLineResult)
        .then((line) => {
          pendingIdsRef.current.delete(lineId);
          const latest = latestSpecsRef.current.get(lineId);
          if (!latest || !readyRef.current || !widgetRef.current) {
            try {
              line.remove();
            } catch {}
            return;
          }
          const dup = linesRef.current.get(lineId);
          if (dup) removeEntry(dup);
          const draggable = Boolean(latest.onMove);
          const qty = latest.quantity ?? "";
          const style = latest.lineStyle ?? 0;
          moveHandlersRef.current.set(lineId, latest.onMove);
          line
            .setPrice(latest.price)
            .setText(latest.text)
            .setQuantity(qty)
            .setLineColor(latest.color)
            .setLineStyle(style)
            .setLineWidth(1.5)
            .setLineLength(25)
            .setExtendLeft(true)
            .setBodyBackgroundColor("#0F0F0F")
            .setBodyBorderColor(latest.color)
            .setBodyTextColor(latest.color)
            .setQuantityBackgroundColor(latest.color)
            .setQuantityBorderColor(latest.color)
            .setQuantityTextColor("#0E0E0E");
          line.setCancellable?.(false);
          line.setEditable?.(draggable);
          if (draggable) {
            line.setTooltip?.("Drag line to adjust price");
            let rafId: number | null = null;
            const emitPrice = () => {
              const fn = moveHandlersRef.current.get(lineId);
              if (!fn) return;
              try {
                const p = line.getPrice();
                if (Number.isFinite(p) && p > 0) fn(p);
              } catch {}
            };
            line.onMoving?.(() => {
              draggingIdRef.current = lineId;
              if (rafId != null) return;
              rafId = requestAnimationFrame(() => {
                rafId = null;
                emitPrice();
              });
            });
            line.onMove(() => {
              if (rafId != null) {
                cancelAnimationFrame(rafId);
                rafId = null;
              }
              draggingIdRef.current = null;
              emitPrice();
            });
          }
          linesRef.current.set(lineId, {
            kind: "orderLine",
            adapter: line,
            draggable,
            lastPrice: latest.price,
            lastText: latest.text,
            lastQuantity: qty,
            lastColor: latest.color,
            lastLineStyle: style,
          });
        })
        .catch(() => {
          orderLineUnsupportedRef.current = true;
          createHorizontalShape(lineId);
        });
    }
  }, [ready, orderLines]);

  return (
    <Box
      sx={{
        position: "relative",
        width: "100%",
        height,
        backgroundColor: "#0F0F0F",
        overflow: "hidden",
      }}
    >
      <Box
        id={containerId}
        ref={holderRef}
        className={ready ? "tv-wheel-ready" : undefined}
        sx={{ width: "100%", height: "100%", pointerEvents: ready ? "auto" : "none" }}
      />
      {!ready && (
        <Box
          sx={{
            position: "absolute",
            inset: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: "#0F0F0F",
            pointerEvents: loadErr ? "auto" : "none",
          }}
        >
          {loadErr ? (
            <Typography sx={{ color: "grey.200", fontSize: "0.8125rem" }}>{loadErr}</Typography>
          ) : (
            <Box
              sx={{
                width: "8.5rem",
                height: "0.375rem",
                borderRadius: "999px",
                backgroundColor: "#1C1C1C",
              }}
            />
          )}
        </Box>
      )}
    </Box>
  );
});

const ZenexTvChart = memo(function ZenexTvChart({
  chartSymbol,
  displaySymbol,
  livePriceRef,
  registerTickSink,
}: {
  chartSymbol: string;
  displaySymbol: string;
  livePriceRef: { current: number | null };
  registerTickSink: (fn: ((price: number) => void) | null) => void;
}) {
  const fetchBars = useCallback(
    async (resolution: string, periodParams: TvPeriodParams): Promise<TvFetchBarsResult> => {
      const apiRes = tvApiRes(resolution);
      const cbParam = periodParams.countBack ? `&countback=${periodParams.countBack}` : "";
      const resp = await apiJson<CandleResp>(
        `/api/zenex/candles?symbol=${encodeURIComponent(chartSymbol)}&resolution=${encodeURIComponent(apiRes)}&from=${periodParams.from}&to=${periodParams.to}${cbParam}`,
      );
      const bars: TvBar[] = (resp?.candles ?? []).map((k) => ({
        time: k.t,
        open: k.o,
        high: k.h,
        low: k.l,
        close: k.c,
        volume: k.v ?? 0,
      }));
      return { bars, noData: bars.length === 0 };
    },
    [chartSymbol],
  );

  const fetchLatestBars = useCallback(
    async (resolution: string): Promise<TvBar[]> => {
      const apiRes = tvApiRes(resolution);
      const secPerBar = resolutionSeconds(resolution);
      const nowSec = Math.floor(Date.now() / 1000);
      const resp = await apiJson<CandleResp>(
        `/api/zenex/candles?symbol=${encodeURIComponent(chartSymbol)}&resolution=${encodeURIComponent(apiRes)}&from=${nowSec - secPerBar * 3}&to=${nowSec}&countback=3`,
      );
      return (resp?.candles ?? []).map((k) => ({
        time: k.t,
        open: k.o,
        high: k.h,
        low: k.l,
        close: k.c,
        volume: k.v ?? 0,
      }));
    },
    [chartSymbol],
  );

  return (
    <TradingViewCanvas
      symbolKey={chartSymbol}
      displaySymbol={displaySymbol}
      description={`${displaySymbol} Perpetual`}
      exchange="ZENEX"
      exchangeDesc="Zenex Perps"
      height={DEFAULT_TV_HEIGHT}
      livePriceRef={livePriceRef}
      registerTickSink={registerTickSink}
      fetchBars={fetchBars}
      fetchLatestBars={fetchLatestBars}
      pollMs={3_000}
    />
  );
});

function StatCell({
  label,
  tooltip,
  children,
}: {
  label: string;
  tooltip?: ReactNode;
  children: ReactNode;
}) {
  const labelNode = (
    <Typography
      component="span"
      sx={{
        fontSize: { xs: "12px", sm: "0.6875rem" },
        fontWeight: 500,
        lineHeight: 1.2,
        color: "grey.200",
        whiteSpace: "nowrap",
        ...(tooltip
          ? {
              borderBottom: "1px dashed rgba(158, 158, 158, 0.45)",
              pb: "0.0625rem",
              cursor: "help",
            }
          : {}),
      }}
    >
      {label}
    </Typography>
  );

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "0.25rem", minWidth: 0 }}>
      <Box sx={{ display: "flex", alignItems: "center" }}>
        {tooltip ? (
          <Tooltip title={tooltip} placement="bottom-start" enterTouchDelay={0}>
            {labelNode}
          </Tooltip>
        ) : (
          labelNode
        )}
      </Box>
      {children}
    </Box>
  );
}

function TipRow({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <Box sx={{ display: "flex", justifyContent: "space-between", gap: "1.25rem", fontSize: "0.75rem", lineHeight: 1.5 }}>
      <Box component="span" sx={{ color: "grey.200" }}>{label}</Box>
      <Box component="span" sx={{ fontWeight: 600, fontVariantNumeric: "tabular-nums", color: color ?? "#FFFFFF" }}>
        {value}
      </Box>
    </Box>
  );
}

const PerpsChart = memo(function PerpsChart({
  market,
  markets,
  marketsLoading = false,
  selectedMarketId,
  onSelectMarket,
}: {
  market: PerpsMarket | null;
  markets: PerpsMarketSummary[];
  marketsLoading?: boolean;
  selectedMarketId: string | null;
  onSelectMarket: (id: string) => void;
}) {
  const theme = useTheme();
  const s = market?.stats24h;
  const markPrice = market?.price?.mid ?? null;
  const livePriceRef = useRef<number | null>(markPrice);
  const tickSinkRef = useRef<((price: number) => void) | null>(null);
  const registerTickSink = useCallback((fn: ((price: number) => void) | null) => {
    tickSinkRef.current = fn;
  }, []);

  livePriceRef.current = markPrice;

  useEffect(() => {
    if (markPrice && Number.isFinite(markPrice) && markPrice > 0) {
      tickSinkRef.current?.(markPrice);
    }
  }, [markPrice]);

  const oiLong = market?.openInterest?.long ?? 0;
  const oiShort = market?.openInterest?.short ?? 0;
  const oiTotal = oiLong + oiShort;
  const oiLongPct = oiTotal > 0 ? Math.max(0, Math.min(100, (oiLong / oiTotal) * 100)) : 50;
  const maxOi = market?.openInterest?.max ?? 0;

  const availLong = market?.liquidity?.long ?? market?.limits?.capacityLong ?? 0;
  const availShort = market?.liquidity?.short ?? market?.limits?.capacityShort ?? 0;

  const curRates = market?.rates?.current;
  const longFund1h = market?.netRate1h?.long.funding ?? traderRatePct1h(curRates?.long.fundingPerSec);
  const longBorrow1h = market?.netRate1h?.long.borrow ?? traderRatePct1h(curRates?.long.borrowingPerSec);
  const longNet1h = market?.netRate1h?.long.net ?? longFund1h + longBorrow1h;
  const shortFund1h = market?.netRate1h?.short.funding ?? traderRatePct1h(curRates?.short.fundingPerSec);
  const shortBorrow1h = market?.netRate1h?.short.borrow ?? traderRatePct1h(curRates?.short.borrowingPerSec);
  const shortNet1h = market?.netRate1h?.short.net ?? shortFund1h + shortBorrow1h;

  const changePct = s?.changePct ?? null;
  const changePositive = (changePct ?? 0) >= 0;
  const selectedSummary = markets.find((m) => m.id === selectedMarketId) ?? null;
  const symbol = market?.market.symbol ?? selectedSummary?.symbol ?? "XLM/USD";
  const baseCode = symbol.split("/")[0] || "XLM";
  const chartSymbol = market?.market.chartSymbol ?? selectedSummary?.chartSymbol ?? "XLMUSD";

  const changeTooltip = (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "0.25rem", minWidth: "11rem" }}>
      <TipRow label="24H High" value={s?.high != null ? `$${fmtPx(s.high)}` : "--"} />
      <TipRow label="24H Low" value={s?.low != null ? `$${fmtPx(s.low)}` : "--"} />
      <TipRow label="24H Volume" value={s?.volume != null ? compactUsd2(s.volume) : "--"} />
    </Box>
  );

  const oiTooltip = (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "0.3rem", minWidth: "15rem" }}>
      <Typography sx={{ fontSize: "0.75rem", fontWeight: 700, color: "#FFFFFF", mb: "0.125rem" }}>
        Open Interest (Mark-to-Market)
      </Typography>
      <TipRow
        label="Longs"
        value={
          market?.openInterest?.longTokens != null
            ? `${formatAmount(market.openInterest.longTokens, 0)} ${baseCode} (${formatUsd(oiLong)})`
            : formatUsd(oiLong)
        }
        color={theme.palette.green.main}
      />
      <TipRow
        label="Shorts"
        value={
          market?.openInterest?.shortTokens != null
            ? `${formatAmount(market.openInterest.shortTokens, 0)} ${baseCode} (${formatUsd(oiShort)})`
            : formatUsd(oiShort)
        }
        color={theme.palette.error.main}
      />
      <TipRow label="Total OI" value={formatUsd(oiTotal)} />
      {maxOi > 0 && <TipRow label="Side OI Cap" value={formatUsd(maxOi)} />}
    </Box>
  );

  const liquidityTooltip = (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "0.3rem", minWidth: "15rem" }}>
      <Typography sx={{ fontSize: "0.75rem", fontWeight: 700, color: "#FFFFFF", mb: "0.125rem" }}>
        Available Liquidity
      </Typography>
      <TipRow label="Longs Available" value={formatUsd(availLong)} color={theme.palette.green.main} />
      <TipRow label="Shorts Available" value={formatUsd(availShort)} color={theme.palette.error.main} />
      {market?.liquidity && market.liquidity.reserveLimit > 0 && (
        <>
          <TipRow label="Reserve Limit / Side" value={formatUsd(market.liquidity.reserveLimit)} />
          <TipRow label="Vault TVL" value={formatUsd(market.liquidity.vaultTotalUsd)} />
        </>
      )}
      {maxOi > 0 && <TipRow label="Max OI / Side" value={formatUsd(maxOi)} />}
    </Box>
  );

  const rateColor = (v: number) => (v >= 0 ? theme.palette.green.main : theme.palette.error.main);

  const netRateTooltip = (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "0.5rem", minWidth: "17.5rem" }}>
      <Box>
        <Typography sx={{ fontSize: "0.75rem", fontWeight: 700, color: "#FFFFFF", mb: "0.125rem" }}>
          Longs ({signedPct(longNet1h)} / 1h)
        </Typography>
        <TipRow label="Funding / 1h" value={signedPct(longFund1h)} color={rateColor(longFund1h)} />
        <TipRow label="Borrowing / 1h" value={signedPct(longBorrow1h)} color={rateColor(longBorrow1h)} />
        <TipRow label="Net / 8h" value={signedPct(longNet1h * 8)} color={rateColor(longNet1h)} />
        <TipRow label="Net / 24h" value={signedPct(longNet1h * 24, 3)} color={rateColor(longNet1h)} />
        <TipRow label="Net / 1Y (APR)" value={signedPct(longNet1h * 24 * 365, 2)} color={rateColor(longNet1h)} />
      </Box>
      <Box sx={{ borderTop: "1px solid rgba(255,255,255,0.08)", pt: "0.375rem" }}>
        <Typography sx={{ fontSize: "0.75rem", fontWeight: 700, color: "#FFFFFF", mb: "0.125rem" }}>
          Shorts ({signedPct(shortNet1h)} / 1h)
        </Typography>
        <TipRow label="Funding / 1h" value={signedPct(shortFund1h)} color={rateColor(shortFund1h)} />
        <TipRow label="Borrowing / 1h" value={signedPct(shortBorrow1h)} color={rateColor(shortBorrow1h)} />
        <TipRow label="Net / 8h" value={signedPct(shortNet1h * 8)} color={rateColor(shortNet1h)} />
        <TipRow label="Net / 24h" value={signedPct(shortNet1h * 24, 3)} color={rateColor(shortNet1h)} />
        <TipRow label="Net / 1Y (APR)" value={signedPct(shortNet1h * 24 * 365, 2)} color={rateColor(shortNet1h)} />
      </Box>
    </Box>
  );

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "0.875rem" }}>
      {/* Market header row (unboxed, matching the Token/Asset page header) */}
      <Box
        sx={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: { xs: "0.875rem 1.25rem", lg: "0.75rem 1.5rem" },
          px: "0.25rem",
        }}
      >
        {/* Market selector */}
        <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem", flexShrink: 0 }}>
          <PerpsMarketSelect
            market={market}
            markets={markets}
            marketsLoading={marketsLoading}
            selectedId={selectedMarketId}
            onSelect={onSelectMarket}
          />
          {market && market.market.status !== 0 && (
            <Box
              component="span"
              sx={{
                px: "0.4rem",
                py: "0.1rem",
                borderRadius: "0.375rem",
                fontSize: "0.6875rem",
                fontWeight: 600,
                backgroundColor: "rgba(255, 33, 38, 0.14)",
                color: "error.main",
                lineHeight: 1.35,
              }}
            >
              {market.market.statusLabel}
            </Box>
          )}
        </Box>

        {/* Live Zenex v4 market stats */}
        <Box
          sx={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            width: { xs: "100%", sm: "auto" },
            gap: { xs: "12px 18px", sm: "0.875rem 1.25rem", lg: "0.75rem 1.75rem" },
          }}
        >
          {/* Mark Price */}
          <StatCell label="Mark Price">
            <Typography
              sx={{
                fontSize: { xs: "15px", sm: "0.9375rem" },
                fontWeight: 700,
                color: "common.black",
                fontVariantNumeric: "tabular-nums",
                lineHeight: 1.25,
              }}
            >
              {markPrice != null ? `$${fmtPx(markPrice)}` : "--"}
            </Typography>
          </StatCell>

          {/* 24H Change */}
          <StatCell label="24H Change" tooltip={changeTooltip}>
            <Typography
              sx={{
                display: "inline-flex",
                alignItems: "center",
                gap: "0.25rem",
                fontSize: { xs: "13.5px", sm: "0.8125rem" },
                fontWeight: 600,
                color: changePct == null ? "grey.200" : changePositive ? "green.main" : "error.main",
                fontVariantNumeric: "tabular-nums",
                lineHeight: 1.25,
                whiteSpace: "nowrap",
              }}
            >
              {changePct != null ? (
                <>
                  <Box component="span" sx={{ fontSize: { xs: "10px", sm: "0.625rem" }, lineHeight: 1 }}>
                    {changePositive ? "▲" : "▼"}
                  </Box>
                  {`${Math.abs(changePct).toFixed(2)}%`}
                </>
              ) : (
                "--"
              )}
            </Typography>
          </StatCell>

          {/* Open Interest */}
          <StatCell label="Open Interest" tooltip={oiTooltip}>
            <Box sx={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
              <Box
                sx={{
                  display: "flex",
                  alignItems: "center",
                  gap: "0.3rem",
                  fontSize: { xs: "13.5px", sm: "0.8125rem" },
                  fontWeight: 600,
                  fontVariantNumeric: "tabular-nums",
                  lineHeight: 1.25,
                  whiteSpace: "nowrap",
                }}
              >
                <Box component="span" sx={{ color: "green.main", display: "inline-flex", alignItems: "center" }}>
                  <Box component="span" sx={{ fontSize: { xs: "10px", sm: "0.625rem" }, mr: "0.2rem" }}>▲</Box>
                  {market ? compactUsd2(oiLong) : "--"}
                </Box>
                <Box component="span" sx={{ color: "rgba(158, 158, 158, 0.55)" }}>/</Box>
                <Box component="span" sx={{ color: "error.main", display: "inline-flex", alignItems: "center" }}>
                  <Box component="span" sx={{ fontSize: { xs: "10px", sm: "0.625rem" }, mr: "0.2rem" }}>▼</Box>
                  {market ? compactUsd2(oiShort) : "--"}
                </Box>
              </Box>
              <Box
                sx={{
                  height: "0.1875rem",
                  width: "100%",
                  minWidth: "7rem",
                  borderRadius: "999px",
                  backgroundColor: "#1C1C1C",
                  overflow: "hidden",
                  display: "flex",
                }}
              >
                <Box sx={{ width: `${oiLongPct}%`, backgroundColor: "green.main", transition: "width 250ms ease" }} />
                <Box sx={{ width: `${100 - oiLongPct}%`, backgroundColor: "error.main", transition: "width 250ms ease" }} />
              </Box>
            </Box>
          </StatCell>

          {/* Available Liquidity */}
          <StatCell label="Available Liquidity" tooltip={liquidityTooltip}>
            <Box
              sx={{
                display: "flex",
                alignItems: "center",
                gap: "0.3rem",
                fontSize: { xs: "13.5px", sm: "0.8125rem" },
                fontWeight: 600,
                fontVariantNumeric: "tabular-nums",
                lineHeight: 1.25,
                whiteSpace: "nowrap",
              }}
            >
              <Box component="span" sx={{ color: "green.main", display: "inline-flex", alignItems: "center" }}>
                <Box component="span" sx={{ fontSize: { xs: "10px", sm: "0.625rem" }, mr: "0.2rem" }}>▲</Box>
                {market ? compactUsd2(availLong) : "--"}
              </Box>
              <Box component="span" sx={{ color: "rgba(158, 158, 158, 0.55)" }}>/</Box>
              <Box component="span" sx={{ color: "error.main", display: "inline-flex", alignItems: "center" }}>
                <Box component="span" sx={{ fontSize: { xs: "10px", sm: "0.625rem" }, mr: "0.2rem" }}>▼</Box>
                {market ? compactUsd2(availShort) : "--"}
              </Box>
            </Box>
          </StatCell>

          {/* Net Rate / 1H */}
          <StatCell label="Net Rate / 1H" tooltip={netRateTooltip}>
            <Box
              sx={{
                display: "flex",
                alignItems: "center",
                gap: "0.3rem",
                fontSize: { xs: "13.5px", sm: "0.8125rem" },
                fontWeight: 600,
                fontVariantNumeric: "tabular-nums",
                lineHeight: 1.25,
                whiteSpace: "nowrap",
              }}
            >
              <Box component="span" sx={{ color: market ? rateColor(longNet1h) : "grey.200", display: "inline-flex", alignItems: "center" }}>
                <Box component="span" sx={{ fontSize: { xs: "10px", sm: "0.625rem" }, mr: "0.2rem" }}>▲</Box>
                {market ? signedPct(longNet1h, 4) : "--"}
              </Box>
              <Box component="span" sx={{ color: "rgba(158, 158, 158, 0.55)" }}>/</Box>
              <Box component="span" sx={{ color: market ? rateColor(shortNet1h) : "grey.200", display: "inline-flex", alignItems: "center" }}>
                <Box component="span" sx={{ fontSize: { xs: "10px", sm: "0.625rem" }, mr: "0.2rem" }}>▼</Box>
                {market ? signedPct(shortNet1h, 4) : "--"}
              </Box>
            </Box>
          </StatCell>
        </Box>
      </Box>

      {/* TradingView Advanced Chart Card */}
      <Box
        sx={{
          borderRadius: "1.5rem",
          backgroundColor: "surfaceBg.section",
          border: (t) => `0.0625rem solid ${t.palette.overlay.white08}`,
          overflow: "hidden",
        }}
      >
        <ZenexTvChart
          chartSymbol={chartSymbol}
          displaySymbol={symbol}
          livePriceRef={livePriceRef}
          registerTickSink={registerTickSink}
        />
      </Box>
    </Box>
  );
});

export default PerpsChart;
