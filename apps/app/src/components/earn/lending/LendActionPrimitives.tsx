"use client";

import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Collapse from "@mui/material/Collapse";
import Typography from "@mui/material/Typography";
import { styled } from "@mui/material/styles";
import KeyboardArrowDownRoundedIcon from "@mui/icons-material/KeyboardArrowDownRounded";
import { DetailRows, type DetailRow } from "../ActionCard";

export const GREEN = "#37AE7F";
export const ORANGE = "#D48655";
export const RED = "#E85B5B";
export const BLUE = "#75A5FF";

export const InputPanel = styled(Box)(({ theme }) => {
  const dark = theme.palette.mode === "dark";
  return {
    display: "flex",
    flexDirection: "column",
    gap: "0.625rem",
    width: "100%",
    padding: "1rem",
    borderRadius: "18px",
    backgroundColor: dark ? theme.palette.surfaceBg.softInset : theme.palette.grey[400],
    border: `1px solid ${dark ? theme.palette.surfaceBg.softInsetStrong : theme.palette.border.main600}`,
  };
});

export const SpaceRow = styled(Box)({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  width: "100%",
  gap: "0.5rem",
});

export const TokenPill = styled(ButtonBase)(({ theme }) => ({
  display: "inline-flex",
  alignItems: "center",
  gap: "0.45rem",
  flexShrink: 0,
  height: "2.4375rem",
  padding: "0.21875rem 0.625rem 0.21875rem 0.25rem",
  borderRadius: "6.25rem",
  backgroundColor: theme.palette.overlay.white08,
  border: `0.0625rem solid ${theme.palette.grey[300]}`,
  transition: "background-color 140ms ease",
  "&:hover": { backgroundColor: theme.palette.overlay.white20 },
  "&.Mui-disabled": { color: "inherit", opacity: 1 },
}));

export function WalletGlyph() {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ display: "block", flexShrink: 0 }}
    >
      <path d="M18 4.5H5.5a2 2 0 0 0 0 4h13a2.5 2.5 0 0 1 2.5 2.5v6.5a2.5 2.5 0 0 1-2.5 2.5H6a2.5 2.5 0 0 1-2.5-2.5V6.5" />
      <circle cx="16.75" cy="14" r="1.4" fill="currentColor" stroke="none" />
    </svg>
  );
}

function ShieldCheckGlyph({ color }: { color: string }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ display: "block", flexShrink: 0 }}
    >
      <path d="M12 3l7.5 3v5.5c0 5.1-3.2 8.7-7.5 10.5-4.3-1.8-7.5-5.4-7.5-10.5V6L12 3z" />
      <path d="M9.2 12.2l1.9 1.9 3.8-4.1" />
    </svg>
  );
}

export function LtvHealthBar({
  ltvPct,
  maxLtvPct,
  liqThresholdPct,
  ticks = 42,
}: {
  ltvPct: number;
  maxLtvPct: number;
  liqThresholdPct?: number;
  ticks?: number;
}) {
  const safeMaxLtv = Math.max(1, maxLtvPct);
  const clampedLtv = Math.max(0, Math.min(100, Number.isFinite(ltvPct) ? ltvPct : 0));
  const warnStart = safeMaxLtv * 0.78;
  const dangerEnd = Math.max(safeMaxLtv + 5, liqThresholdPct ?? 100, 100);

  const status =
    clampedLtv >= safeMaxLtv * 0.96
      ? { label: "At Risk", color: RED }
      : clampedLtv >= warnStart
        ? { label: "Caution", color: ORANGE }
        : { label: "Healthy", color: GREEN };

  const ltvText =
    clampedLtv <= 0.05
      ? "0%"
      : clampedLtv < 10
        ? `${clampedLtv.toFixed(1)}%`
        : `${Math.round(clampedLtv)}%`;

  // 3 segmented zones matching the reference geometry: ~64% green, ~18% amber, ~18% red.
  const greenCount = Math.max(12, Math.round(ticks * 0.64));
  const amberCount = Math.max(4, Math.round(ticks * 0.18));
  const redCount = Math.max(4, ticks - greenCount - amberCount);

  let filledTicks = 0;
  if (clampedLtv > 0.05) {
    if (clampedLtv <= warnStart) {
      filledTicks = Math.max(1, Math.round((clampedLtv / Math.max(1, warnStart)) * greenCount));
    } else if (clampedLtv <= safeMaxLtv) {
      const f = (clampedLtv - warnStart) / Math.max(1, safeMaxLtv - warnStart);
      filledTicks = greenCount + Math.max(1, Math.round(f * amberCount));
    } else {
      const f = Math.min(1, (clampedLtv - safeMaxLtv) / Math.max(1, dangerEnd - safeMaxLtv));
      filledTicks = greenCount + amberCount + Math.max(1, Math.round(f * redCount));
    }
  }

  const zones = [
    { key: "green", count: greenCount, offset: 0, active: GREEN, dim: "rgba(55, 174, 127, 0.34)" },
    { key: "amber", count: amberCount, offset: greenCount, active: ORANGE, dim: "rgba(212, 134, 85, 0.42)" },
    { key: "red", count: redCount, offset: greenCount + amberCount, active: RED, dim: "rgba(232, 91, 91, 0.40)" },
  ];

  return (
    <Box
      sx={(theme) => ({
        display: "flex",
        flexDirection: "column",
        gap: "12px",
        width: "100%",
        px: "14px",
        py: "12px",
        borderRadius: "16px",
        backgroundColor: theme.palette.mode === "dark" ? theme.palette.surfaceBg.softInset : theme.palette.grey[400],
        border: `1px solid ${theme.palette.mode === "dark" ? theme.palette.surfaceBg.softInsetStrong : theme.palette.border.main600}`,
      })}
    >
      <SpaceRow>
        <Box sx={{ display: "inline-flex", alignItems: "center", gap: "7px", minWidth: 0 }}>
          <ShieldCheckGlyph color={status.color} />
          <Typography
            sx={{
              fontSize: "13.5px",
              fontWeight: 600,
              lineHeight: 1.2,
              color: status.color,
            }}
          >
            {status.label}
          </Typography>
          <Box
            component="span"
            sx={{
              width: "1px",
              height: "13px",
              backgroundColor: "rgba(255, 255, 255, 0.16)",
              mx: "1px",
              flexShrink: 0,
            }}
          />
          <Typography
            sx={{
              fontSize: "13.5px",
              fontWeight: 600,
              lineHeight: 1.2,
              color: status.color,
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {ltvText}
          </Typography>
        </Box>
        <Box sx={{ display: "inline-flex", alignItems: "baseline", gap: "5px", flexShrink: 0 }}>
          <Typography sx={{ fontSize: "13px", fontWeight: 500, color: "rgba(255, 255, 255, 0.52)", lineHeight: 1.2 }}>
            Max LTV
          </Typography>
          <Typography
            sx={{
              fontSize: "13px",
              fontWeight: 700,
              color: "#FFFFFF",
              lineHeight: 1.2,
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {Math.round(safeMaxLtv)}%
          </Typography>
        </Box>
      </SpaceRow>

      <Box
        role="meter"
        aria-label="Loan-to-value health"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(clampedLtv)}
        sx={{
          display: "flex",
          alignItems: "center",
          width: "100%",
          gap: "7px",
        }}
      >
        {zones.map((z) => (
          <Box
            key={z.key}
            sx={{
              flex: z.count,
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "2px",
              minWidth: 0,
            }}
          >
            {Array.from({ length: z.count }, (_, idx) => {
              const globalIdx = z.offset + idx;
              const isFilled = globalIdx < filledTicks;
              return (
                <Box
                  key={idx}
                  sx={{
                    width: "2.5px",
                    height: "14px",
                    borderRadius: "9999px",
                    backgroundColor: isFilled ? z.active : z.dim,
                    boxShadow: isFilled ? `0 0 6px ${z.active}66` : "none",
                    transition: "background-color 160ms ease, box-shadow 160ms ease",
                  }}
                />
              );
            })}
          </Box>
        ))}
      </Box>
    </Box>
  );
}

export function CollapsibleDetails({
  open,
  onToggle,
  summary,
  rows,
  extra,
}: {
  open: boolean;
  onToggle: () => void;
  summary?: string;
  rows: DetailRow[];
  extra?: React.ReactNode;
}) {
  return (
    <Box sx={{ display: "flex", flexDirection: "column" }}>
      <ButtonBase
        type="button"
        onClick={onToggle}
        sx={{
          width: "100%",
          justifyContent: "space-between",
          py: "0.25rem",
        }}
      >
        <Typography variant="subtitle3" color="common.black">
          Details
        </Typography>
        <Box sx={{ display: "flex", alignItems: "center", gap: "0.25rem" }}>
          {summary && (
            <Typography variant="subtitle3" color="grey.200" sx={{ fontVariantNumeric: "tabular-nums" }}>
              {summary}
            </Typography>
          )}
          <KeyboardArrowDownRoundedIcon
            sx={{
              fontSize: "1.125rem",
              color: "grey.200",
              transform: open ? "rotate(180deg)" : "none",
              transition: "transform .2s",
            }}
          />
        </Box>
      </ButtonBase>
      <Collapse in={open}>
        <Box sx={{ pt: "0.625rem", display: "flex", flexDirection: "column", gap: "8px" }}>
          <DetailRows rows={rows} />
          {extra}
        </Box>
      </Collapse>
    </Box>
  );
}
