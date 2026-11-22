"use client";

import { useEffect, useState } from "react";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Chip from "@mui/material/Chip";
import Typography from "@mui/material/Typography";
import { keyframes } from "@mui/system";
import ArrowForwardRoundedIcon from "@mui/icons-material/ArrowForwardRounded";
import LocalFireDepartmentRoundedIcon from "@mui/icons-material/LocalFireDepartmentRounded";
import VerifiedRoundedIcon from "@mui/icons-material/VerifiedRounded";
import { fmtCents, fmtCompactUsd, fmtPct, type PredictEvent } from "./usePredict";

const pulse = keyframes`
  0%, 100% { transform: scale(1); opacity: 1; }
  50% { transform: scale(1.45); opacity: 0.45; }
`;

const shimmerBorder = keyframes`
  0% { background-position: 0% 50%; }
  50% { background-position: 100% 50%; }
  100% { background-position: 0% 50%; }
`;

export function SpotlightHero({
  events,
  onSelectEvent,
  onQuickOutcome,
}: {
  events: PredictEvent[];
  onSelectEvent: (slug: string) => void;
  onQuickOutcome: (ev: PredictEvent, outcomeIdx: 0 | 1) => void;
}) {
  const featured = events.slice(0, 5);
  const [idx, setIdx] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused || featured.length <= 1) return;
    const t = setInterval(() => setIdx((i) => (i + 1) % featured.length), 6500);
    return () => clearInterval(t);
  }, [paused, featured.length]);

  const active = featured[idx] ?? featured[0];
  if (!active || !active.primaryMarket) return null;

  const pm = active.primaryMarket;
  const yesProb = pm.outcomePrices[0] ?? 0.5;
  const noProb = pm.outcomePrices[1] ?? 1 - yesProb;
  const yesLabel = pm.outcomes[0] ?? "Yes";
  const noLabel = pm.outcomes[1] ?? "No";
  const isMulti = active.markets.length > 1;
  const topContenders = active.markets.slice(0, 3);

  return (
    <Box
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      sx={{
        position: "relative",
        borderRadius: "1.25rem",
        overflow: "hidden",
        minHeight: { xs: "21rem", md: "20.5rem" },
        backgroundColor: "#14161B",
        border: "0.0625rem solid rgba(255,255,255,0.09)",
        boxShadow: "0 20px 55px rgba(0,0,0,0.45)",
        display: "grid",
        gridTemplateColumns: { xs: "1fr", md: "1.25fr 0.75fr" },
        alignItems: "stretch",
        transition: "border-color 280ms ease, transform 280ms ease",
        "&:hover": { borderColor: "rgba(52,108,255,0.4)" },
      }}
    >
      {/* Atmospheric background artwork + editorial scrim */}
      {active.image && (
        <Box
          component="img"
          key={active.slug}
          src={active.image}
          alt={active.title}
          sx={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            objectFit: "cover",
            opacity: 0.24,
            filter: "saturate(1.2) blur(1px)",
            transform: "scale(1.04)",
            transition: "opacity 500ms ease",
            pointerEvents: "none",
          }}
        />
      )}
      <Box
        sx={{
          position: "absolute",
          inset: 0,
          background:
            "linear-gradient(105deg, rgba(16,18,24,0.97) 0%, rgba(16,18,24,0.88) 54%, rgba(18,22,32,0.72) 100%)",
          pointerEvents: "none",
        }}
      />
      {/* Subtle animated cobalt glow orb */}
      <Box
        sx={{
          position: "absolute",
          top: "-5rem",
          right: "-3rem",
          width: "22rem",
          height: "22rem",
          borderRadius: "50%",
          background: "radial-gradient(circle, rgba(52,108,255,0.22) 0%, rgba(16,185,129,0.08) 45%, transparent 72%)",
          pointerEvents: "none",
        }}
      />

      {/* Left Editorial Column */}
      <Box
        sx={{
          position: "relative",
          zIndex: 1,
          p: { xs: "1.25rem", md: "1.875rem" },
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          gap: "1.25rem",
        }}
      >
        <Box sx={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
          <Box sx={{ display: "flex", alignItems: "center", gap: "0.625rem", flexWrap: "wrap" }}>
            <Box
              sx={{
                display: "inline-flex",
                alignItems: "center",
                gap: "0.45rem",
                px: "0.625rem",
                py: "0.25rem",
                borderRadius: "999rem",
                backgroundColor: "rgba(16,185,129,0.12)",
                border: "0.0625rem solid rgba(16,185,129,0.35)",
              }}
            >
              <Box
                sx={{
                  width: "0.45rem",
                  height: "0.45rem",
                  borderRadius: "50%",
                  backgroundColor: "#10B981",
                  animation: `${pulse} 1.8s ease-in-out infinite`,
                  "@media (prefers-reduced-motion: reduce)": { animation: "none" },
                }}
              />
              <Typography sx={{ fontSize: "0.6875rem", fontWeight: 700, color: "#34D399", letterSpacing: "0.04em" }}>
                SPOTLIGHT MARKET
              </Typography>
            </Box>
            <Chip
              size="small"
              icon={<LocalFireDepartmentRoundedIcon sx={{ fontSize: "0.875rem !important", color: "#FB923C !important" }} />}
              label={`${fmtCompactUsd(active.volume24hr || active.volume)} 24h Vol`}
              sx={{
                height: "1.5rem",
                backgroundColor: "rgba(255,255,255,0.06)",
                color: "#E3E8F0",
                fontSize: "0.75rem",
                fontWeight: 600,
              }}
            />
            {active.category && (
              <Chip
                size="small"
                label={active.category}
                sx={{
                  height: "1.5rem",
                  backgroundColor: "rgba(52,108,255,0.16)",
                  color: "#8AB4FF",
                  fontSize: "0.75rem",
                  fontWeight: 600,
                }}
              />
            )}
          </Box>

          <ButtonBase
            onClick={() => onSelectEvent(active.slug)}
            sx={{ textAlign: "left", justifyContent: "flex-start", borderRadius: "0.5rem" }}
          >
            <Typography
              sx={{
                fontSize: { xs: "1.375rem", md: "1.875rem" },
                fontWeight: 700,
                lineHeight: 1.18,
                letterSpacing: "-0.02em",
                color: "#F8FAFC",
                transition: "color 180ms ease",
                "&:hover": { color: "#93C5FD" },
              }}
            >
              {active.title}
            </Typography>
          </ButtonBase>

          {active.description && (
            <Typography
              sx={{
                fontSize: "0.875rem",
                color: "#9CA3AF",
                lineHeight: 1.5,
                maxWidth: "42rem",
                display: "-webkit-box",
                WebkitLineClamp: 2,
                WebkitBoxOrient: "vertical",
                overflow: "hidden",
              }}
            >
              {active.description}
            </Typography>
          )}
        </Box>

        {/* Bottom Interactive Bar */}
        <Box sx={{ display: "flex", flexDirection: "column", gap: "0.875rem" }}>
          {!isMulti ? (
            <Box sx={{ display: "flex", flexDirection: "column", gap: "0.625rem" }}>
              <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                <Typography sx={{ fontSize: "0.8125rem", fontWeight: 700, color: "#34D399" }}>
                  {yesLabel} {fmtPct(yesProb)}
                </Typography>
                <Typography sx={{ fontSize: "0.8125rem", fontWeight: 700, color: "#FB7185" }}>
                  {noLabel} {fmtPct(noProb)}
                </Typography>
              </Box>
              <Box
                sx={{
                  height: "0.5rem",
                  borderRadius: "999rem",
                  backgroundColor: "rgba(244,63,94,0.35)",
                  overflow: "hidden",
                  display: "flex",
                }}
              >
                <Box
                  sx={{
                    width: `${Math.max(4, Math.min(96, yesProb * 100))}%`,
                    height: "100%",
                    background: "linear-gradient(90deg, #059669 0%, #34D399 100%)",
                    transition: "width 520ms cubic-bezier(0.22, 1, 0.36, 1)",
                  }}
                />
              </Box>
            </Box>
          ) : (
            <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(10.5rem, 1fr))", gap: "0.5rem" }}>
              {topContenders.map((m) => (
                <Box
                  key={m.id}
                  onClick={() => onSelectEvent(active.slug)}
                  sx={{
                    px: "0.75rem",
                    py: "0.5rem",
                    borderRadius: "0.625rem",
                    backgroundColor: "rgba(255,255,255,0.05)",
                    border: "0.0625rem solid rgba(255,255,255,0.08)",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "0.5rem",
                    cursor: "pointer",
                    "&:hover": { backgroundColor: "rgba(255,255,255,0.09)" },
                  }}
                >
                  <Typography noWrap sx={{ fontSize: "0.8125rem", fontWeight: 600, color: "#E5E7EB" }}>
                    {m.groupItemTitle || m.question}
                  </Typography>
                  <Typography sx={{ fontSize: "0.875rem", fontWeight: 700, color: "#34D399", flexShrink: 0 }}>
                    {fmtPct(m.outcomePrices[0] ?? 0.5)}
                  </Typography>
                </Box>
              ))}
            </Box>
          )}

          <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.75rem", flexWrap: "wrap" }}>
            <Box sx={{ display: "flex", alignItems: "center", gap: "0.625rem", flexWrap: "wrap" }}>
              <ButtonBase
                onClick={() => onQuickOutcome(active, 0)}
                sx={{
                  px: "1.125rem",
                  height: "2.5rem",
                  borderRadius: "0.75rem",
                  background: "linear-gradient(135deg, rgba(16,185,129,0.22) 0%, rgba(16,185,129,0.12) 100%)",
                  border: "0.0625rem solid rgba(16,185,129,0.45)",
                  color: "#34D399",
                  fontSize: "0.875rem",
                  fontWeight: 700,
                  gap: "0.5rem",
                  transition: "transform 160ms ease, background 160ms ease",
                  "&:hover": {
                    transform: "translateY(-1px)",
                    background: "linear-gradient(135deg, rgba(16,185,129,0.34) 0%, rgba(16,185,129,0.2) 100%)",
                  },
                }}
              >
                Buy {yesLabel} {fmtCents(yesProb)}
              </ButtonBase>
              <ButtonBase
                onClick={() => onQuickOutcome(active, 1)}
                sx={{
                  px: "1.125rem",
                  height: "2.5rem",
                  borderRadius: "0.75rem",
                  background: "linear-gradient(135deg, rgba(244,63,94,0.2) 0%, rgba(244,63,94,0.1) 100%)",
                  border: "0.0625rem solid rgba(244,63,94,0.42)",
                  color: "#FDA4AF",
                  fontSize: "0.875rem",
                  fontWeight: 700,
                  gap: "0.5rem",
                  transition: "transform 160ms ease, background 160ms ease",
                  "&:hover": {
                    transform: "translateY(-1px)",
                    background: "linear-gradient(135deg, rgba(244,63,94,0.32) 0%, rgba(244,63,94,0.18) 100%)",
                  },
                }}
              >
                Buy {noLabel} {fmtCents(noProb)}
              </ButtonBase>
              <ButtonBase
                onClick={() => onSelectEvent(active.slug)}
                sx={{
                  px: "0.875rem",
                  height: "2.5rem",
                  borderRadius: "0.75rem",
                  color: "#CBD5E1",
                  fontSize: "0.8125rem",
                  fontWeight: 600,
                  gap: "0.375rem",
                  "&:hover": { color: "#FFFFFF", backgroundColor: "rgba(255,255,255,0.06)" },
                }}
              >
                Trade Desk <ArrowForwardRoundedIcon sx={{ fontSize: "1rem" }} />
              </ButtonBase>
            </Box>

            {/* Carousel dots */}
            {featured.length > 1 && (
              <Box sx={{ display: "flex", alignItems: "center", gap: "0.375rem" }}>
                {featured.map((item, i) => (
                  <ButtonBase
                    key={item.id}
                    aria-label={`Spotlight ${i + 1}`}
                    onClick={() => setIdx(i)}
                    sx={{
                      width: i === idx ? "1.5rem" : "0.45rem",
                      height: "0.45rem",
                      borderRadius: "999rem",
                      backgroundColor: i === idx ? "#346CFF" : "rgba(255,255,255,0.24)",
                      transition: "width 240ms ease, background-color 240ms ease",
                    }}
                  />
                ))}
              </Box>
            )}
          </Box>
        </Box>
      </Box>

      {/* Right Visual Showcase Tile */}
      <Box
        sx={{
          position: "relative",
          zIndex: 1,
          p: { xs: "0 1.25rem 1.25rem", md: "1.5rem 1.5rem 1.5rem 0" },
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Box
          onClick={() => onSelectEvent(active.slug)}
          sx={{
            position: "relative",
            width: "100%",
            height: { xs: "11rem", md: "100%" },
            minHeight: { md: "15rem" },
            borderRadius: "1rem",
            overflow: "hidden",
            cursor: "pointer",
            p: "0.0625rem",
            background: "linear-gradient(125deg, rgba(52,108,255,0.55), rgba(16,185,129,0.4), rgba(255,255,255,0.12))",
            backgroundSize: "200% 200%",
            animation: `${shimmerBorder} 6s ease infinite`,
            "@media (prefers-reduced-motion: reduce)": { animation: "none" },
          }}
        >
          <Box
            sx={{
              position: "relative",
              width: "100%",
              height: "100%",
              borderRadius: "0.95rem",
              overflow: "hidden",
              backgroundColor: "#181B22",
              display: "flex",
              alignItems: "flex-end",
            }}
          >
            {active.image ? (
              <Box
                component="img"
                src={active.image}
                alt={active.title}
                sx={{
                  position: "absolute",
                  inset: 0,
                  width: "100%",
                  height: "100%",
                  objectFit: "cover",
                  transition: "transform 480ms cubic-bezier(0.22, 1, 0.36, 1)",
                  "&:hover": { transform: "scale(1.06)" },
                }}
              />
            ) : null}
            <Box
              sx={{
                position: "relative",
                zIndex: 1,
                width: "100%",
                p: "0.875rem 1rem",
                background: "linear-gradient(180deg, transparent 0%, rgba(12,14,18,0.92) 75%)",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <Box sx={{ display: "flex", alignItems: "center", gap: "0.375rem" }}>
                <VerifiedRoundedIcon sx={{ fontSize: "1rem", color: "#60A5FA" }} />
                <Typography sx={{ fontSize: "0.75rem", fontWeight: 600, color: "#E2E8F0" }}>
                  Settled with Stellar USDC
                </Typography>
              </Box>
              <Typography sx={{ fontSize: "0.75rem", fontWeight: 700, color: "#34D399" }}>
                Liq {fmtCompactUsd(active.liquidity)}
              </Typography>
            </Box>
          </Box>
        </Box>
      </Box>
    </Box>
  );
}
