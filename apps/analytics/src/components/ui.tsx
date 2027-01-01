"use client";

import { forwardRef } from "react";
import Box, { type BoxProps } from "@mui/material/Box";
import Skeleton from "@mui/material/Skeleton";
import Typography from "@mui/material/Typography";
import { styled } from "@mui/material/styles";
import type { DeltaInfo } from "@/lib/format";

const CardRoot = styled(Box)(({ theme }) => ({
  position: "relative",
  padding: "1.25rem 1.375rem",
  minWidth: 0,
  [theme.breakpoints.down("sm")]: { padding: "1rem" },
}));

/** Obsidian card matching the main Seidar app (.seidar-card matte grain + top-lit #2A2A2A rim). */
export const Card = forwardRef<HTMLDivElement, BoxProps>(function Card({ className, ...props }, ref) {
  return <CardRoot ref={ref} className={className ? `seidar-card ${className}` : "seidar-card"} {...props} />;
});

export function CardTitle({ title, sub, right }: { title: string; sub?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <Box
      sx={{
        display: "flex",
        alignItems: "flex-start",
        justifyContent: "space-between",
        gap: "0.75rem",
        mb: "1rem",
        flexWrap: "wrap",
      }}
    >
      <Box sx={{ minWidth: 0 }}>
        <Typography sx={{ fontSize: "0.9375rem", fontWeight: 600, letterSpacing: "-0.01em", color: "#F5F5F5", lineHeight: 1.3 }}>
          {title}
        </Typography>
        {sub && (
          <Typography component="div" sx={{ fontSize: "0.75rem", color: "#8E8E93", mt: "0.2rem", lineHeight: 1.4 }}>
            {sub}
          </Typography>
        )}
      </Box>
      {right}
    </Box>
  );
}

/** Monochrome obsidian segmented control matching apps/app pill tabs. */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  size = "md",
}: {
  value: T;
  options: { id: T; label: string }[];
  onChange: (v: T) => void;
  size?: "sm" | "md";
}) {
  const sm = size === "sm";
  return (
    <Box
      sx={{
        display: "inline-flex",
        alignItems: "center",
        p: "0.1875rem",
        gap: "0.125rem",
        borderRadius: "9999px",
        backgroundColor: "#111111",
        border: "1px solid rgba(255, 255, 255, 0.075)",
        flexShrink: 0,
      }}
    >
      {options.map((o) => {
        const active = value === o.id;
        return (
          <Box
            key={o.id}
            component="button"
            type="button"
            onClick={() => onChange(o.id)}
            sx={{
              border: active ? "1px solid rgba(255, 255, 255, 0.12)" : "1px solid transparent",
              cursor: "pointer",
              px: sm ? "0.625rem" : "0.8125rem",
              height: sm ? "1.625rem" : "1.875rem",
              borderRadius: "9999px",
              fontFamily: "inherit",
              fontSize: sm ? "0.75rem" : "0.8125rem",
              fontWeight: active ? 600 : 500,
              letterSpacing: "-0.005em",
              backgroundColor: active ? "#1F1F1F" : "transparent",
              color: active ? "#FFFFFF" : "#8E8E93",
              transition: "color 120ms ease, background-color 120ms ease",
              whiteSpace: "nowrap",
              "&:hover": { color: "#FFFFFF" },
            }}
          >
            {o.label}
          </Box>
        );
      })}
    </Box>
  );
}

export function DeltaPill({ delta }: { delta: DeltaInfo | null }) {
  if (!delta) return null;
  const color = delta.neutral ? "#8E8E93" : delta.positive ? "#37AE7F" : "#E85B5B";
  const bg = delta.neutral ? "rgba(255,255,255,0.06)" : delta.positive ? "rgba(55, 174, 127, 0.12)" : "rgba(232, 91, 91, 0.12)";
  const border = delta.neutral ? "rgba(255,255,255,0.08)" : delta.positive ? "rgba(55, 174, 127, 0.25)" : "rgba(232, 91, 91, 0.25)";
  return (
    <Box
      component="span"
      sx={{
        display: "inline-flex",
        alignItems: "center",
        height: "1.375rem",
        px: "0.45rem",
        borderRadius: "9999px",
        fontSize: "0.71875rem",
        fontWeight: 600,
        fontVariantNumeric: "tabular-nums",
        color,
        backgroundColor: bg,
        border: `1px solid ${border}`,
        whiteSpace: "nowrap",
      }}
    >
      {delta.text}
    </Box>
  );
}

export function MetaPill({ text }: { text: string }) {
  return (
    <Box
      component="span"
      sx={{
        display: "inline-flex",
        alignItems: "center",
        height: "1.375rem",
        px: "0.5rem",
        borderRadius: "9999px",
        fontSize: "0.71875rem",
        fontWeight: 500,
        fontVariantNumeric: "tabular-nums",
        color: "#C7C7CC",
        backgroundColor: "#171717",
        border: "1px solid rgba(255, 255, 255, 0.08)",
        whiteSpace: "nowrap",
      }}
    >
      {text}
    </Box>
  );
}

export function Loading({ h = "1.5rem", w = "60%" }: { h?: string; w?: string }) {
  return <Skeleton variant="rounded" sx={{ height: h, width: w, bgcolor: "rgba(255, 255, 255, 0.06)", borderRadius: "0.5rem" }} />;
}

export function Empty({ text, h = "14rem" }: { text: string; h?: string }) {
  return (
    <Box sx={{ height: h, display: "flex", alignItems: "center", justifyContent: "center", textAlign: "center", px: "1rem" }}>
      <Typography sx={{ fontSize: "0.8125rem", color: "#8E8E93", maxWidth: "24rem" }}>{text}</Typography>
    </Box>
  );
}
