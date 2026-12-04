"use client";

import { useEffect, useState } from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import ScheduleRoundedIcon from "@mui/icons-material/ScheduleRounded";

function badgeInkColor(hex: string): "#FFFFFF" | "#111111" {
  const clean = hex.trim().replace(/^#/, "");
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return "#FFFFFF";
  const n = Number.parseInt(full, 16);
  const channels = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const lum = 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  return lum > 0.42 ? "#111111" : "#FFFFFF";
}

/**
 * Renders an official team logo/badge image with automatic fallback to an alternate
 * crest URL and then a crisp colored 2-3 letter team abbreviation badge.
 */
export function TeamLogoBadge({
  logo,
  fallbackLogo,
  abbr,
  bg,
  size = "2.5rem",
  fontSize,
  framed = false,
}: {
  logo?: string | null;
  fallbackLogo?: string | null;
  abbr: string;
  bg: string;
  size?: string;
  fontSize?: string;
  framed?: boolean;
}) {
  const sources = [logo, fallbackLogo].filter((s): s is string => Boolean(s));
  const [srcIdx, setSrcIdx] = useState(0);

  useEffect(() => {
    setSrcIdx(0);
  }, [logo, fallbackLogo]);

  const activeSrc = sources[srcIdx] ?? null;
  const showImg = Boolean(activeSrc);
  const derivedFontSize =
    fontSize ??
    (size.startsWith("4") || size.startsWith("3.")
      ? "1.375rem"
      : size.startsWith("1.7")
        ? "0.6875rem"
        : size.startsWith("1.2") || size.startsWith("1.3")
          ? "0.5625rem"
          : size.startsWith("1.1")
            ? "0.5rem"
            : "0.75rem");
  const radius = size.startsWith("4") || size.startsWith("3.") ? "0.875rem" : "0.4375rem";
  const ink = badgeInkColor(bg);

  return (
    <Box
      sx={{
        width: size,
        height: size,
        borderRadius: radius,
        backgroundColor: showImg ? "transparent" : bg,
        boxShadow: framed ? "0 0 0 1px rgba(255,255,255,0.22)" : undefined,
        display: "grid",
        placeItems: "center",
        flexShrink: 0,
        overflow: "hidden",
        p: 0,
      }}
    >
      {showImg ? (
        <Box
          component="img"
          src={activeSrc!}
          alt={abbr}
          onError={() => setSrcIdx((prev) => prev + 1)}
          sx={{
            width: "100%",
            height: "100%",
            objectFit: "contain",
            display: "block",
          }}
        />
      ) : (
        <Typography
          sx={{
            fontSize: derivedFontSize,
            fontWeight: 800,
            color: ink,
            lineHeight: 1,
            letterSpacing: "0.02em",
          }}
        >
          {abbr}
        </Typography>
      )}
    </Box>
  );
}

function formatRemaining(msLeft: number): string {
  const totalSec = Math.max(0, Math.floor(msLeft / 1000));
  const days = Math.floor(totalSec / 86_400);
  const hrs = Math.floor((totalSec % 86_400) / 3_600);
  const mins = Math.floor((totalSec % 3_600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  if (days > 0) return `${days}d ${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
  if (hrs > 0) return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
  return `${pad(mins)}:${pad(secs)}`;
}

/**
 * SSR-safe live 1-second ticking countdown badge for markets that have not started yet.
 */
export function EventCountdown({
  targetMs,
  prefix = "Starts in",
  compact = false,
}: {
  targetMs: number;
  prefix?: string;
  compact?: boolean;
}) {
  const [mounted, setMounted] = useState(false);
  const [nowMs, setNowMs] = useState(0);

  useEffect(() => {
    setMounted(true);
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [targetMs]);

  if (!mounted || !Number.isFinite(targetMs) || nowMs >= targetMs) {
    return null;
  }

  return (
    <Box
      sx={{
        display: "inline-flex",
        alignItems: "center",
        gap: "0.35rem",
        px: compact ? "0.55rem" : "0.75rem",
        py: compact ? "0.2rem" : "0.35rem",
        borderRadius: "0.5rem",
        backgroundColor: "rgba(56,189,248,0.12)",
        color: "#38BDF8",
        fontVariantNumeric: "tabular-nums",
      }}
    >
      <ScheduleRoundedIcon sx={{ fontSize: compact ? "0.85rem" : "0.95rem" }} />
      <Typography sx={{ fontSize: compact ? "0.72rem" : "0.78125rem", fontWeight: 700, lineHeight: 1 }}>
        {prefix ? `${prefix} ` : ""}
        {formatRemaining(targetMs - nowMs)}
      </Typography>
    </Box>
  );
}
