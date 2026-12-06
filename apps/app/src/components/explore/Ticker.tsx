"use client";

import { useEffect, useRef } from "react";
import Box from "@mui/material/Box";
import Link from "next/link";
import TrendingUpIcon from "@mui/icons-material/TrendingUp";
import TrendingDownIcon from "@mui/icons-material/TrendingDown";
import TokenLogo from "@/components/common/TokenLogo";
import { Measured } from "@/components/common/Skeleton";
import { SAMPLE_ASSETS, assetHref, priceText, useMarketAssets, type MarketAsset } from "@/components/market/marketData";
import { C, changeColor, changeText } from "./parts";

const SHOWN = 12;

/** Cruising speed, px per second (measured on the reference: ~79). */
const SPEED = 80;
/**
 * How quickly the speed eases toward its target (stopped on hover, cruising otherwise): it closes
 * the gap with a 200 ms time constant, so a hover brakes from full speed to a stop in under a second
 * (most of it in the first 300 ms) and leaving picks back up the same way, as the reference does.
 */
const EASE_MS = 200;

function Pill({ a }: { a: MarketAsset }) {
  const up = (a.change24h ?? 0) >= 0;
  const Arrow = up ? TrendingUpIcon : TrendingDownIcon;
  return (
    <Box
      component={Link}
      href={assetHref(a)}
      sx={{
        flexShrink: 0,
        display: "flex",
        alignItems: "center",
        gap: "0.625rem",
        borderRadius: "1rem",
        bgcolor: "surfaceBg.section",
        border: "0.0625rem solid",
        borderColor: "border.main1000",
        px: "1rem",
        py: "0.625rem",
        textDecoration: "none",
        color: C.text,
        fontSize: "0.8125rem",
        lineHeight: "1.25rem",
        transition: "background-color .2s, border-color .2s",
        "&:hover": { bgcolor: "surfaceBg.softInset", borderColor: "border.main900" },
      }}
    >
      <TokenLogo code={a.code} issuer={a.issuer} contract={a.contract} src={a.icon} size="1.5rem" />
      <Box component="span" sx={{ fontWeight: 500 }}>
        {a.code}
      </Box>
      <Box component="span">{priceText(a.price)}</Box>
      <Box component="span" sx={{ display: "flex", alignItems: "center", gap: "0.25rem", color: changeColor(a.change24h) }}>
        {changeText(a.change24h)}
        <Arrow sx={{ fontSize: "1rem" }} />
      </Box>
    </Box>
  );
}

/**
 * The price strip at the top: the largest Stellar assets by market cap, scrolling sideways on a loop
 * (the list is drawn twice; the track wraps after one copy). Hovering brakes it smoothly to a stop and
 * leaving eases it back up to speed. Each pill opens the asset.
 */
export default function Ticker() {
  const { assets, loading } = useMarketAssets();
  const live = assets.filter((a) => a.price != null && a.change24h != null).slice(0, SHOWN);
  const list = live.length > 0 ? live : SAMPLE_ASSETS.slice(0, SHOWN);
  const track = useRef<HTMLDivElement | null>(null);
  const firstCopy = useRef<HTMLDivElement | null>(null);
  const hovered = useRef(false);
  const xRef = useRef(0);
  const vRef = useRef(SPEED);
  const loopWidthRef = useRef(0);

  useEffect(() => {
    const copyEl = firstCopy.current;
    if (!copyEl) return;
    const measure = () => {
      const w = copyEl.offsetWidth;
      if (w > 0) {
        loopWidthRef.current = w;
        if (xRef.current <= -w) xRef.current %= w;
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(copyEl);
    return () => ro.disconnect();
  }, [list.length, loading]);

  useEffect(() => {
    const el = track.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let last = performance.now();
    let raf = 0;
    const frame = (now: number) => {
      // Clamp the step so a backgrounded tab doesn't jump on return.
      const dt = Math.min(now - last, 50);
      last = now;
      const target = hovered.current ? 0 : SPEED;
      let v = vRef.current;
      v += (target - v) * (1 - Math.exp(-dt / EASE_MS));
      if (Math.abs(v) < 0.05 && target === 0) v = 0;
      vRef.current = v;

      const loop = loopWidthRef.current;
      if (loop > 0 && v > 0) {
        let x = xRef.current - (v * dt) / 1000;
        if (-x >= loop) x += loop;
        xRef.current = x;
        el.style.transform = `translate3d(${x}px, 0, 0)`;
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <Measured loading={loading} id="explore-ticker">
      <Box
        onMouseEnter={() => (hovered.current = true)}
        onMouseLeave={() => (hovered.current = false)}
        sx={{
          overflow: "hidden",
          contain: "layout paint",
          maskImage: "linear-gradient(90deg, transparent 0, #000 1rem, #000 calc(100% - 1rem), transparent 100%)",
          WebkitMaskImage: "linear-gradient(90deg, transparent 0, #000 1rem, #000 calc(100% - 1rem), transparent 100%)",
        }}
      >
        <Box
          ref={track}
          sx={{
            display: "flex",
            width: "max-content",
            willChange: "transform",
            backfaceVisibility: "hidden",
            transform: "translate3d(0, 0, 0)",
          }}
        >
          <Box ref={firstCopy} sx={{ display: "flex", gap: "0.75rem", pr: "0.75rem", flexShrink: 0 }}>
            {list.map((a, i) => (
              <Pill key={`a-${a.id}-${i}`} a={a} />
            ))}
          </Box>
          <Box aria-hidden sx={{ display: "flex", gap: "0.75rem", pr: "0.75rem", flexShrink: 0 }}>
            {list.map((a, i) => (
              <Pill key={`b-${a.id}-${i}`} a={a} />
            ))}
          </Box>
        </Box>
      </Box>
    </Measured>
  );
}
