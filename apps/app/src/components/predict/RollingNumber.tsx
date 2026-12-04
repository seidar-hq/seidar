"use client";

import Box from "@mui/material/Box";
import type { SxProps, Theme } from "@mui/material/styles";

const DIGITS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"] as const;

/**
 * Single 0-9 vertical carousel column that glides to the active digit on change.
 */
function RollingDigit({ digit }: { digit: number }) {
  return (
    <Box
      component="span"
      sx={{
        display: "inline-block",
        height: "1.15em",
        lineHeight: "1.15em",
        overflow: "hidden",
        verticalAlign: "bottom",
        position: "relative",
      }}
    >
      <Box
        component="span"
        sx={{
          display: "flex",
          flexDirection: "column",
          transform: `translate3d(0, -${digit * 10}%, 0)`,
          transition: "transform 420ms cubic-bezier(0.22, 1, 0.36, 1)",
          "@media (prefers-reduced-motion: reduce)": {
            transition: "none",
          },
        }}
      >
        {DIGITS.map((d) => (
          <Box
            key={d}
            component="span"
            sx={{
              height: "1.15em",
              lineHeight: "1.15em",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {d}
          </Box>
        ))}
      </Box>
    </Box>
  );
}

/**
 * Vertical odometer / carousel number display.
 * Any 0-9 character in `value` smoothly rolls vertically when the value ticks;
 * symbols ($, ¢, %, ., ,, +, -) stay anchored in place.
 */
export function RollingText({
  value,
  sx,
}: {
  value: string;
  sx?: SxProps<Theme>;
}) {
  const chars = Array.from(value);
  // Key digits from the right (ones, tens, hundreds...) so adding/removing a leading digit
  // keeps existing decimal/place columns aligned for smooth rolling.
  const totalLen = chars.length;

  return (
    <Box
      component="span"
      sx={[
        {
          display: "inline-flex",
          alignItems: "baseline",
          fontVariantNumeric: "tabular-nums",
          lineHeight: "1.15em",
          whiteSpace: "nowrap",
        },
        ...(Array.isArray(sx) ? sx : sx ? [sx] : []),
      ]}
    >
      {chars.map((ch, idx) => {
        const code = ch.charCodeAt(0);
        const isDigit = code >= 48 && code <= 57;
        const posFromRight = totalLen - idx;
        if (isDigit) {
          return <RollingDigit key={`d-${posFromRight}`} digit={code - 48} />;
        }
        return (
          <Box
            key={`s-${posFromRight}-${ch}`}
            component="span"
            sx={{
              display: "inline-block",
              height: "1.15em",
              lineHeight: "1.15em",
              verticalAlign: "bottom",
            }}
          >
            {ch === " " ? "\u00A0" : ch}
          </Box>
        );
      })}
    </Box>
  );
}

export function parseStrikeLabel(
  raw: string,
  question?: string,
  eventTitle?: string,
): { dir: "up" | "down" | null; text: string } {
  const trimmed = raw.trim();
  const upMatch = /^(?:[↑▲↗]|up\s+to\b)\s*\$?(.+)$/i.exec(trimmed);
  if (upMatch) {
    return { dir: "up", text: upMatch[1].trim() };
  }
  const downMatch = /^(?:[↓▼↘]|down\s+to\b)\s*\$?(.+)$/i.exec(trimmed);
  if (downMatch) {
    return { dir: "down", text: downMatch[1].trim() };
  }
  if (eventTitle && /what price will .+ hit/i.test(eventTitle)) {
    const q = (question ?? "").toLowerCase();
    const cleanNum = trimmed.replace(/^\$/, "");
    if (/\bdip\b|\bdrop\b|\bfall\b|\bbelow\b|\blow\b/.test(q)) {
      return { dir: "down", text: cleanNum };
    }
    if (/\breach\b|\bhit\b|\babove\b|\bhigh\b/.test(q) && /^[\d,.]+[kmb]?$/i.test(cleanNum)) {
      return { dir: "up", text: cleanNum };
    }
  }
  // For "Bitcoin above ___ on [date]?" strip leading $ on pure numbers to match Polymarket's "54,000" display
  if (eventTitle && /\babove\b.*___/i.test(eventTitle) && /^\$[\d,.]+$/.test(trimmed)) {
    return { dir: null, text: trimmed.slice(1) };
  }
  return { dir: null, text: trimmed };
}

export function StrikeArrowIcon({
  dir,
  color = "grey.200",
}: {
  dir: "up" | "down";
  color?: string;
}) {
  return (
    <Box
      component="svg"
      viewBox="0 0 14 14"
      fill="none"
      sx={{
        width: "0.95em",
        height: "0.95em",
        flexShrink: 0,
        color,
        display: "inline-block",
      }}
    >
      {dir === "up" ? (
        <path
          d="M7 11.5V2.5M7 2.5L3.25 6.25M7 2.5L10.75 6.25"
          stroke="currentColor"
          strokeWidth="1.85"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : (
        <path
          d="M7 2.5V11.5M7 11.5L3.25 7.75M7 11.5L10.75 7.75"
          stroke="currentColor"
          strokeWidth="1.85"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </Box>
  );
}

