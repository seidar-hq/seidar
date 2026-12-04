"use client";

import { memo, useState } from "react";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Typography from "@mui/material/Typography";
import ScheduleRoundedIcon from "@mui/icons-material/ScheduleRounded";
import ShowChartRoundedIcon from "@mui/icons-material/ShowChartRounded";
import { StrikeArrowIcon, parseStrikeLabel } from "./RollingNumber";
import { fmtCents, fmtCompactUsd, fmtPct, type PredictEvent } from "./usePredict";

/** Animated semi-circular SVG probability arc for binary YES/NO markets. */
function ProbabilityGauge({ prob }: { prob: number }) {
  const clamped = Math.max(0.01, Math.min(0.99, prob));
  const radius = 26;
  const arcLen = Math.PI * radius;
  const dashOffset = arcLen * (1 - clamped);
  const color = clamped >= 0.5 ? "#22C55E" : "#EF4444";

  return (
    <Box sx={{ position: "relative", width: "4.5rem", height: "2.75rem", flexShrink: 0, display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
      <svg width="70" height="42" viewBox="0 0 68 40" fill="none" style={{ overflow: "visible" }}>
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
        />
      </svg>
      <Typography
        sx={{
          position: "absolute",
          bottom: 0,
          fontSize: "0.96875rem",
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

export const MarketCard = memo(function MarketCard({
  event,
  onSelect,
  onQuickOutcome,
}: {
  event: PredictEvent;
  onSelect: (slug: string, marketId?: string, outcomeIdx?: 0 | 1) => void;
  onQuickOutcome: (event: PredictEvent, outcomeIdx: 0 | 1) => void;
}) {
  const [imgErr, setImgErr] = useState(false);
  const pm = event.primaryMarket;
  if (!pm) return null;

  const yesProb = pm.outcomePrices[0] ?? 0.5;
  const noProb = pm.outcomePrices[1] ?? 1 - yesProb;
  const yesLabel = pm.outcomes[0] ?? "Yes";
  const noLabel = pm.outcomes[1] ?? "No";
  const isYesNoPrimary =
    yesLabel.trim().toLowerCase() === "yes" && noLabel.trim().toLowerCase() === "no";
  const isMulti = event.markets.length > 1 && isYesNoPrimary;
  const totalCount = event.marketCount ?? event.markets.length;
  const endLabel = formatEndLabel(event.endDate ?? pm.endDate);

  return (
    <Box
      onClick={() => onSelect(event.slug)}
      sx={{
        position: "relative",
        borderRadius: "0.875rem",
        p: "1rem",
        backgroundColor: "surfaceBg.section",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        gap: "0.875rem",
        minHeight: "13.5rem",
        cursor: "pointer",
        overflow: "hidden",
        transition: "background-color 160ms ease",
        "&:hover": {
          backgroundColor: "surfaceBg.tableHeader",
        },
      }}
    >
      {/* Top row: artwork + title + binary gauge */}
      <Box sx={{ display: "flex", alignItems: "flex-start", gap: "0.875rem" }}>
        <Box
          sx={{
            width: "3.25rem",
            height: "3.25rem",
            borderRadius: "0.75rem",
            overflow: "hidden",
            flexShrink: 0,
            backgroundColor: "surfaceBg.softInset",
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
            <ShowChartRoundedIcon sx={{ color: "grey.200", fontSize: "1.5rem" }} />
          )}
        </Box>

        <Box sx={{ flex: 1, minWidth: 0, pt: "0.0625rem" }}>
          <Typography
            sx={{
              fontSize: "1.0625rem",
              fontWeight: 700,
              color: "common.black",
              lineHeight: 1.3,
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
                backgroundColor: "#22C55E",
                transition: "width 480ms cubic-bezier(0.22, 1, 0.36, 1)",
              }}
            />
            <Box
              sx={{
                flex: 1,
                minWidth: "5%",
                height: "100%",
                borderRadius: "0.25rem",
                backgroundColor: "#EF4444",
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
                height: "2.6875rem",
                px: "0.8125rem",
                borderRadius: "0.6875rem",
                backgroundColor: "rgba(34,197,94,0.14)",
                border: "0.0625rem solid rgba(34,197,94,0.32)",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                color: "#4ADE80",
                transition: "background-color 160ms ease, transform 160ms ease",
                "&:hover": { backgroundColor: "rgba(34,197,94,0.25)", transform: "translateY(-1px)" },
              }}
            >
              <Typography noWrap sx={{ fontSize: "0.9375rem", fontWeight: 700 }}>
                {yesLabel}
              </Typography>
              <Typography sx={{ fontSize: "0.9375rem", fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>
                {fmtCents(yesProb)}
              </Typography>
            </ButtonBase>

            <ButtonBase
              onClick={(e) => {
                e.stopPropagation();
                onQuickOutcome(event, 1);
              }}
              sx={{
                height: "2.6875rem",
                px: "0.8125rem",
                borderRadius: "0.6875rem",
                backgroundColor: "rgba(239,68,68,0.14)",
                border: "0.0625rem solid rgba(239,68,68,0.32)",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                color: "#F87171",
                transition: "background-color 160ms ease",
                "&:hover": { backgroundColor: "rgba(239,68,68,0.25)" },
              }}
            >
              <Typography noWrap sx={{ fontSize: "0.9375rem", fontWeight: 700 }}>
                {noLabel}
              </Typography>
              <Typography sx={{ fontSize: "0.9375rem", fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>
                {fmtCents(noProb)}
              </Typography>
            </ButtonBase>
          </Box>
        </Box>
      ) : (
        <Box sx={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
          {event.markets.slice(0, 2).map((m) => {
            const p = m.outcomePrices[0] ?? 0.5;
            const strike = parseStrikeLabel(m.groupItemTitle || m.question, m.question, event.title);
            return (
              <Box
                key={m.id}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelect(event.slug, m.id, 0);
                }}
                sx={{
                  py: "0.25rem",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "0.625rem",
                }}
              >
                <Box sx={{ display: "flex", alignItems: "center", gap: "0.375rem", flex: 1, minWidth: 0 }}>
                  {strike.dir && <StrikeArrowIcon dir={strike.dir} />}
                  <Typography noWrap sx={{ fontSize: "0.96875rem", fontWeight: 600, color: "common.black" }}>
                    {strike.text}
                  </Typography>
                </Box>
                <Box sx={{ display: "flex", alignItems: "center", gap: "0.4375rem", flexShrink: 0 }}>
                  <Typography sx={{ fontSize: "1.0625rem", fontWeight: 800, color: "common.black", fontVariantNumeric: "tabular-nums", mr: "0.25rem" }}>
                    {fmtPct(p)}
                  </Typography>
                  <ButtonBase
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelect(event.slug, m.id, 0);
                    }}
                    sx={{
                      px: "0.6875rem",
                      height: "1.9375rem",
                      borderRadius: "0.4375rem",
                      backgroundColor: "rgba(34,197,94,0.16)",
                      color: "#4ADE80",
                      fontSize: "0.84375rem",
                      fontWeight: 700,
                      "&:hover": { backgroundColor: "rgba(34,197,94,0.28)" },
                    }}
                  >
                    Yes
                  </ButtonBase>
                  <ButtonBase
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelect(event.slug, m.id, 1);
                    }}
                    sx={{
                      px: "0.6875rem",
                      height: "1.9375rem",
                      borderRadius: "0.4375rem",
                      backgroundColor: "rgba(239,68,68,0.16)",
                      color: "#F87171",
                      fontSize: "0.84375rem",
                      fontWeight: 700,
                      "&:hover": { backgroundColor: "rgba(239,68,68,0.28)" },
                    }}
                  >
                    No
                  </ButtonBase>
                </Box>
              </Box>
            );
          })}
          {totalCount > 2 && (
            <Typography sx={{ fontSize: "0.8125rem", fontWeight: 600, color: "grey.200" }}>
              +{totalCount - 2} more outcomes
            </Typography>
          )}
        </Box>
      )}

      {/* Footer metadata */}
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", pt: "0.5rem", borderTop: "0.0625rem solid rgba(255,255,255,0.05)" }}>
        <Typography sx={{ fontSize: "0.8125rem", fontWeight: 600, color: "grey.200" }}>
          {fmtCompactUsd(event.volume24hr || event.volume)} Vol.
        </Typography>
        <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
          {endLabel && (
            <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.25rem", color: "grey.200" }}>
              <ScheduleRoundedIcon sx={{ fontSize: "0.9rem" }} />
              <Typography sx={{ fontSize: "0.8125rem", fontWeight: 500 }}>{endLabel}</Typography>
            </Box>
          )}
          <Typography
            sx={{
              fontSize: "0.75rem",
              fontWeight: 600,
              color: "grey.200",
              px: "0.5rem",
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
});
