"use client";

import { useState } from "react";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Typography from "@mui/material/Typography";
import ScheduleRoundedIcon from "@mui/icons-material/ScheduleRounded";
import ShowChartRoundedIcon from "@mui/icons-material/ShowChartRounded";
import { fmtCents, fmtCompactUsd, fmtPct, type PredictEvent } from "./usePredict";

/** Animated semi-circular SVG probability arc for binary YES/NO markets. */
function ProbabilityGauge({ prob }: { prob: number }) {
  const clamped = Math.max(0.01, Math.min(0.99, prob));
  const radius = 26;
  const arcLen = Math.PI * radius;
  const dashOffset = arcLen * (1 - clamped);
  const color = clamped >= 0.5 ? "#2AD0B3" : "#F8908E";

  return (
    <Box sx={{ position: "relative", width: "4.25rem", height: "2.5rem", flexShrink: 0, display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
      <svg width="68" height="40" viewBox="0 0 68 40" fill="none" style={{ overflow: "visible" }}>
        <path
          d="M 8 34 A 26 26 0 0 1 60 34"
          stroke="rgba(255,255,255,0.1)"
          strokeWidth="5"
          strokeLinecap="round"
        />
        <path
          d="M 8 34 A 26 26 0 0 1 60 34"
          stroke={color}
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray={arcLen}
          strokeDashoffset={dashOffset}
          style={{ transition: "stroke-dashoffset 600ms cubic-bezier(0.22, 1, 0.36, 1), stroke 250ms ease" }}
        />
      </svg>
      <Typography
        sx={{
          position: "absolute",
          bottom: 0,
          fontSize: "0.875rem",
          fontWeight: 800,
          color: "common.black",
          lineHeight: 1,
          fontVariantNumeric: "tabular-nums",
        }}
      >
        {fmtPct(clamped)}
      </Typography>
    </Box>
  );
}

function formatEndLabel(endDate: string | null): string | null {
  if (!endDate) return null;
  const ms = Date.parse(endDate) - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const hrs = ms / 3_600_000;
  if (hrs < 24) return `${Math.max(1, Math.round(hrs))}h left`;
  const days = Math.round(hrs / 24);
  if (days <= 60) return `${days}d left`;
  return new Date(endDate).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function MarketCard({
  event,
  onSelect,
  onQuickOutcome,
}: {
  event: PredictEvent;
  onSelect: (slug: string, marketId?: string) => void;
  onQuickOutcome: (event: PredictEvent, outcomeIdx: 0 | 1) => void;
}) {
  const [imgErr, setImgErr] = useState(false);
  const pm = event.primaryMarket;
  if (!pm) return null;

  const isMulti = event.markets.length > 1;
  const totalCount = event.marketCount ?? event.markets.length;
  const yesProb = pm.outcomePrices[0] ?? 0.5;
  const noProb = pm.outcomePrices[1] ?? 1 - yesProb;
  const yesLabel = pm.outcomes[0] ?? "Yes";
  const noLabel = pm.outcomes[1] ?? "No";
  const endLabel = formatEndLabel(event.endDate ?? pm.endDate);

  return (
    <Box
      onClick={() => onSelect(event.slug)}
      sx={{
        position: "relative",
        borderRadius: "1.125rem",
        p: "1rem",
        backgroundColor: "surfaceBg.section",
        border: "0.0625rem solid",
        borderColor: "border.main1000",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        gap: "0.875rem",
        minHeight: "13.5rem",
        cursor: "pointer",
        overflow: "hidden",
        transition: "transform 220ms cubic-bezier(0.22, 1, 0.36, 1), border-color 220ms ease, box-shadow 220ms ease",
        "&:hover": {
          transform: "translateY(-3px)",
          borderColor: "border.main700",
          boxShadow: "0 16px 36px rgba(0,0,0,0.4)",
        },
        "&:hover .predict-card-thumb": {
          transform: "scale(1.07)",
        },
      }}
    >
      {/* Top row: artwork + title + binary gauge */}
      <Box sx={{ display: "flex", alignItems: "flex-start", gap: "0.75rem" }}>
        <Box
          sx={{
            width: "3rem",
            height: "3rem",
            borderRadius: "0.75rem",
            overflow: "hidden",
            flexShrink: 0,
            backgroundColor: "surfaceBg.softInset",
            border: "0.0625rem solid",
            borderColor: "border.main1000",
            display: "grid",
            placeItems: "center",
          }}
        >
          {event.image && !imgErr ? (
            <Box
              component="img"
              src={event.image}
              alt={event.title}
              className="predict-card-thumb"
              onError={() => setImgErr(true)}
              sx={{
                width: "100%",
                height: "100%",
                objectFit: "cover",
                transition: "transform 340ms ease",
              }}
            />
          ) : (
            <ShowChartRoundedIcon sx={{ color: "grey.200", fontSize: "1.375rem" }} />
          )}
        </Box>

        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography
            sx={{
              fontSize: "0.9375rem",
              fontWeight: 700,
              color: "common.black",
              lineHeight: 1.32,
              display: "-webkit-box",
              WebkitLineClamp: 2,
              WebkitBoxOrient: "vertical",
              overflow: "hidden",
            }}
          >
            {event.title}
          </Typography>
        </Box>

        {!isMulti && <ProbabilityGauge prob={yesProb} />}
      </Box>

      {/* Middle: Binary segmented pill bar + Yes/No buttons OR Multi-outcome contender bars */}
      {!isMulti ? (
        <Box sx={{ display: "flex", flexDirection: "column", gap: "0.55rem" }}>
          <Box sx={{ display: "flex", alignItems: "center", gap: "0.2rem", height: "0.45rem" }}>
            <Box
              sx={{
                width: `${Math.max(5, Math.min(95, yesProb * 100))}%`,
                height: "100%",
                borderRadius: "0.25rem",
                backgroundColor: "#2AD0B3",
                transition: "width 480ms cubic-bezier(0.22, 1, 0.36, 1)",
              }}
            />
            <Box
              sx={{
                flex: 1,
                minWidth: "5%",
                height: "100%",
                borderRadius: "0.25rem",
                backgroundColor: "#F8908E",
                transition: "width 480ms cubic-bezier(0.22, 1, 0.36, 1)",
              }}
            />
          </Box>
          <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem" }}>
            <ButtonBase
              onClick={(e) => {
                e.stopPropagation();
                onQuickOutcome(event, 0);
              }}
              sx={{
                height: "2.5rem",
                px: "0.75rem",
                borderRadius: "0.75rem",
                backgroundColor: "rgba(42,208,179,0.13)",
                border: "0.0625rem solid rgba(42,208,179,0.3)",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                color: "#2AD0B3",
                transition: "background-color 160ms ease, transform 160ms ease",
                "&:hover": { backgroundColor: "rgba(42,208,179,0.24)", transform: "translateY(-1px)" },
              }}
            >
              <Typography noWrap sx={{ fontSize: "0.8125rem", fontWeight: 700 }}>
                {yesLabel}
              </Typography>
              <Typography sx={{ fontSize: "0.875rem", fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>
                {fmtCents(yesProb)}
              </Typography>
            </ButtonBase>

            <ButtonBase
              onClick={(e) => {
                e.stopPropagation();
                onQuickOutcome(event, 1);
              }}
              sx={{
                height: "2.5rem",
                px: "0.75rem",
                borderRadius: "0.75rem",
                backgroundColor: "rgba(248,144,142,0.13)",
                border: "0.0625rem solid rgba(248,144,142,0.28)",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                color: "#F8908E",
                transition: "background-color 160ms ease, transform 160ms ease",
                "&:hover": { backgroundColor: "rgba(248,144,142,0.24)", transform: "translateY(-1px)" },
              }}
            >
              <Typography noWrap sx={{ fontSize: "0.8125rem", fontWeight: 700 }}>
                {noLabel}
              </Typography>
              <Typography sx={{ fontSize: "0.875rem", fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>
                {fmtCents(noProb)}
              </Typography>
            </ButtonBase>
          </Box>
        </Box>
      ) : (
        <Box sx={{ display: "flex", flexDirection: "column", gap: "0.375rem" }}>
          {event.markets.slice(0, 3).map((m) => {
            const p = m.outcomePrices[0] ?? 0.5;
            return (
              <Box
                key={m.id}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelect(event.slug, m.id);
                }}
                sx={{
                  position: "relative",
                  px: "0.625rem",
                  py: "0.375rem",
                  borderRadius: "0.5rem",
                  backgroundColor: "surfaceBg.softInset",
                  overflow: "hidden",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "0.5rem",
                  "&:hover": { backgroundColor: "surfaceBg.pill" },
                }}
              >
                <Box
                  sx={{
                    position: "absolute",
                    left: 0,
                    top: 0,
                    bottom: 0,
                    width: `${Math.max(2, Math.min(100, p * 100))}%`,
                    backgroundColor: "rgba(255,255,255,0.06)",
                    pointerEvents: "none",
                  }}
                />
                <Typography noWrap sx={{ position: "relative", fontSize: "0.78125rem", fontWeight: 600, color: "common.black" }}>
                  {m.groupItemTitle || m.question}
                </Typography>
                <Typography sx={{ position: "relative", fontSize: "0.8125rem", fontWeight: 800, color: "#E5E5E5", fontVariantNumeric: "tabular-nums" }}>
                  {fmtPct(p)}
                </Typography>
              </Box>
            );
          })}
          {totalCount > 3 && (
            <Typography sx={{ fontSize: "0.6875rem", color: "grey.200", px: "0.25rem" }}>
              +{totalCount - 3} more outcomes
            </Typography>
          )}
        </Box>
      )}

      {/* Footer metadata */}
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", pt: "0.5rem", borderTop: "0.0625rem solid", borderColor: "border.main1000" }}>
        <Typography sx={{ fontSize: "0.75rem", fontWeight: 600, color: "grey.200" }}>
          {fmtCompactUsd(event.volume24hr || event.volume)} Vol
        </Typography>
        <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
          {endLabel && (
            <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.25rem", color: "grey.200" }}>
              <ScheduleRoundedIcon sx={{ fontSize: "0.85rem" }} />
              <Typography sx={{ fontSize: "0.75rem", fontWeight: 500 }}>{endLabel}</Typography>
            </Box>
          )}
          <Typography
            sx={{
              fontSize: "0.6875rem",
              fontWeight: 600,
              color: "grey.200",
              px: "0.45rem",
              py: "0.125rem",
              borderRadius: "0.375rem",
              backgroundColor: "surfaceBg.softInset",
            }}
          >
            {event.category}
          </Typography>
        </Box>
      </Box>
    </Box>
  );
}
