"use client";

import { useEffect, useState } from "react";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Typography from "@mui/material/Typography";
import { keyframes } from "@mui/system";
import ArrowForwardRoundedIcon from "@mui/icons-material/ArrowForwardRounded";
import LocalFireDepartmentRoundedIcon from "@mui/icons-material/LocalFireDepartmentRounded";
import { fmtCents, fmtCompactUsd, fmtPct, type PredictEvent } from "./usePredict";

const SLIDE_MS = 7000;
const SEG_COLORS = ["#93B4FD", "#2AD0B3", "#F8908E", "#C79BFF", "#89C96E", "#32C5F4"];

const pulse = keyframes`
  0%, 100% { transform: scale(1); opacity: 1; }
  50% { transform: scale(1.45); opacity: 0.45; }
`;

function SlideContent({
  ev,
  onSelectEvent,
  onQuickOutcome,
}: {
  ev: PredictEvent;
  onSelectEvent: (slug: string) => void;
  onQuickOutcome: (ev: PredictEvent, outcomeIdx: 0 | 1) => void;
}) {
  const pm = ev.primaryMarket;
  if (!pm) return null;

  const yesProb = pm.outcomePrices[0] ?? 0.5;
  const noProb = pm.outcomePrices[1] ?? 1 - yesProb;
  const yesLabel = pm.outcomes[0] ?? "Yes";
  const noLabel = pm.outcomes[1] ?? "No";
  const isMulti = ev.markets.length > 1;
  const topContenders = ev.markets.slice(0, 3);
  const segMarkets = ev.markets.slice(0, 6);
  const segSum = Math.max(
    0.01,
    segMarkets.reduce((acc, m) => acc + Math.max(0.02, m.outcomePrices[0] ?? 0), 0),
  );

  return (
    <Box
      sx={{
        position: "relative",
        height: "100%",
        width: "100%",
        overflow: "hidden",
        backgroundColor: "surfaceBg.section",
        display: "grid",
        gridTemplateColumns: { xs: "1fr", md: "1.35fr 0.65fr" },
        alignItems: "stretch",
      }}
    >
      {/* Atmospheric background artwork + neutral dark scrim */}
      {ev.image && (
        <Box
          component="img"
          src={ev.image}
          alt={ev.title}
          sx={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            objectFit: "cover",
            opacity: 0.24,
            filter: "saturate(1.1) blur(1px)",
            transform: "scale(1.04)",
            pointerEvents: "none",
          }}
        />
      )}
      <Box
        sx={{
          position: "absolute",
          inset: 0,
          background:
            "linear-gradient(105deg, rgba(18,18,18,0.96) 0%, rgba(18,18,18,0.86) 54%, rgba(22,22,22,0.68) 100%)",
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
          <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
            <Box
              sx={{
                display: "inline-flex",
                alignItems: "center",
                gap: "0.4rem",
                px: "0.625rem",
                py: "0.25rem",
                borderRadius: "999rem",
                backgroundColor: "rgba(255,255,255,0.08)",
                border: "0.0625rem solid rgba(255,255,255,0.14)",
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
              <Typography sx={{ fontSize: "0.6875rem", fontWeight: 700, color: "#F5F5F5", letterSpacing: "0.04em" }}>
                SPOTLIGHT
              </Typography>
            </Box>

            <Box
              sx={{
                display: "inline-flex",
                alignItems: "center",
                gap: "0.3rem",
                px: "0.625rem",
                py: "0.25rem",
                borderRadius: "999rem",
                backgroundColor: "rgba(255,255,255,0.06)",
                border: "0.0625rem solid rgba(255,255,255,0.08)",
              }}
            >
              <LocalFireDepartmentRoundedIcon sx={{ fontSize: "0.875rem", color: "#FB923C" }} />
              <Typography sx={{ fontSize: "0.75rem", fontWeight: 600, color: "#E5E5E5" }}>
                {fmtCompactUsd(ev.volume24hr || ev.volume)} 24h Vol
              </Typography>
            </Box>

            {ev.category && (
              <Box
                sx={{
                  px: "0.625rem",
                  py: "0.25rem",
                  borderRadius: "999rem",
                  backgroundColor: "rgba(255,255,255,0.06)",
                  border: "0.0625rem solid rgba(255,255,255,0.08)",
                }}
              >
                <Typography sx={{ fontSize: "0.75rem", fontWeight: 600, color: "#D4D4D4" }}>
                  {ev.category}
                </Typography>
              </Box>
            )}
          </Box>

          <ButtonBase
            onClick={() => onSelectEvent(ev.slug)}
            sx={{ textAlign: "left", justifyContent: "flex-start", borderRadius: "0.5rem" }}
          >
            <Typography
              sx={{
                fontSize: { xs: "1.375rem", md: "1.875rem" },
                fontWeight: 700,
                lineHeight: 1.18,
                letterSpacing: "-0.02em",
                color: "#FAFAFA",
                transition: "color 180ms ease",
                "&:hover": { color: "#FFFFFF" },
              }}
            >
              {ev.title}
            </Typography>
          </ButtonBase>

          {ev.description && (
            <Typography
              sx={{
                fontSize: "0.875rem",
                color: "#A3A3A3",
                lineHeight: 1.5,
                maxWidth: "40rem",
                display: "-webkit-box",
                WebkitLineClamp: 2,
                WebkitBoxOrient: "vertical",
                overflow: "hidden",
              }}
            >
              {ev.description}
            </Typography>
          )}
        </Box>

        {/* Bottom Odds, Segmented Pill Bar & Quick Action Controls */}
        <Box sx={{ display: "flex", flexDirection: "column", gap: "0.875rem" }}>
          {!isMulti ? (
            <Box sx={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
              <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                <Typography sx={{ fontSize: "0.8125rem", fontWeight: 700, color: "#2AD0B3" }}>
                  {yesLabel} {fmtPct(yesProb)}
                </Typography>
                <Typography sx={{ fontSize: "0.8125rem", fontWeight: 700, color: "#F8908E" }}>
                  {noLabel} {fmtPct(noProb)}
                </Typography>
              </Box>
              <Box sx={{ display: "flex", alignItems: "center", gap: "0.25rem", height: "0.625rem" }}>
                <Box
                  sx={{
                    width: `${Math.max(5, Math.min(95, yesProb * 100))}%`,
                    height: "100%",
                    borderRadius: "0.3125rem",
                    backgroundColor: "#2AD0B3",
                    transition: "width 520ms cubic-bezier(0.22, 1, 0.36, 1)",
                  }}
                />
                <Box
                  sx={{
                    flex: 1,
                    minWidth: "5%",
                    height: "100%",
                    borderRadius: "0.3125rem",
                    backgroundColor: "#F8908E",
                    transition: "width 520ms cubic-bezier(0.22, 1, 0.36, 1)",
                  }}
                />
              </Box>
            </Box>
          ) : (
            <Box sx={{ display: "flex", flexDirection: "column", gap: "0.625rem" }}>
              <Box sx={{ display: "flex", alignItems: "center", gap: "0.25rem", height: "0.625rem" }}>
                {segMarkets.map((m, idx) => {
                  const weight = Math.max(0.02, m.outcomePrices[0] ?? 0) / segSum;
                  return (
                    <Box
                      key={m.id}
                      sx={{
                        width: `${(weight * 100).toFixed(2)}%`,
                        minWidth: "4%",
                        height: "100%",
                        borderRadius: "0.3125rem",
                        backgroundColor: SEG_COLORS[idx % SEG_COLORS.length],
                        transition: "width 520ms cubic-bezier(0.22, 1, 0.36, 1)",
                      }}
                    />
                  );
                })}
              </Box>
              <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(9.5rem, 1fr))", gap: "0.5rem" }}>
                {topContenders.map((m, idx) => (
                  <Box
                    key={m.id}
                    onClick={() => onSelectEvent(ev.slug)}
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
                    <Typography noWrap sx={{ fontSize: "0.8125rem", fontWeight: 600, color: "#E5E5E5" }}>
                      {m.groupItemTitle || m.question}
                    </Typography>
                    <Typography sx={{ fontSize: "0.875rem", fontWeight: 700, color: SEG_COLORS[idx % SEG_COLORS.length], flexShrink: 0 }}>
                      {fmtPct(m.outcomePrices[0] ?? 0.5)}
                    </Typography>
                  </Box>
                ))}
              </Box>
            </Box>
          )}

          <Box sx={{ display: "flex", alignItems: "center", gap: "0.625rem", flexWrap: "wrap" }}>
            <ButtonBase
              onClick={() => onQuickOutcome(ev, 0)}
              sx={{
                px: "1rem",
                height: "2.375rem",
                borderRadius: "0.75rem",
                backgroundColor: "rgba(42,208,179,0.16)",
                border: "0.0625rem solid rgba(42,208,179,0.4)",
                color: "#2AD0B3",
                fontSize: "0.8125rem",
                fontWeight: 700,
                transition: "transform 160ms ease, background-color 160ms ease",
                "&:hover": { transform: "translateY(-1px)", backgroundColor: "rgba(42,208,179,0.26)" },
              }}
            >
              Buy {yesLabel} {fmtCents(yesProb)}
            </ButtonBase>
            <ButtonBase
              onClick={() => onQuickOutcome(ev, 1)}
              sx={{
                px: "1rem",
                height: "2.375rem",
                borderRadius: "0.75rem",
                backgroundColor: "rgba(248,144,142,0.16)",
                border: "0.0625rem solid rgba(248,144,142,0.38)",
                color: "#F8908E",
                fontSize: "0.8125rem",
                fontWeight: 700,
                transition: "transform 160ms ease, background-color 160ms ease",
                "&:hover": { transform: "translateY(-1px)", backgroundColor: "rgba(248,144,142,0.26)" },
              }}
            >
              Buy {noLabel} {fmtCents(noProb)}
            </ButtonBase>
            <ButtonBase
              onClick={() => onSelectEvent(ev.slug)}
              sx={{
                px: "0.875rem",
                height: "2.375rem",
                borderRadius: "0.75rem",
                color: "#D4D4D4",
                fontSize: "0.8125rem",
                fontWeight: 600,
                gap: "0.35rem",
                "&:hover": { color: "#FFFFFF", backgroundColor: "rgba(255,255,255,0.08)" },
              }}
            >
              Trade <ArrowForwardRoundedIcon sx={{ fontSize: "1rem" }} />
            </ButtonBase>
          </Box>
        </Box>
      </Box>

      {/* Right Event Artwork Tile (clean image without text overlays) */}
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
          onClick={() => onSelectEvent(ev.slug)}
          sx={{
            position: "relative",
            width: "100%",
            height: { xs: "10rem", md: "100%" },
            borderRadius: "1rem",
            overflow: "hidden",
            cursor: "pointer",
            backgroundColor: "surfaceBg.softInset",
            border: "0.0625rem solid rgba(255,255,255,0.1)",
          }}
        >
          {ev.image && (
            <Box
              component="img"
              src={ev.image}
              alt={ev.title}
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
          )}
        </Box>
      </Box>
    </Box>
  );
}

/**
 * Explore-style horizontal sliding spotlight carousel with white expanding timer pills underneath.
 */
export function SpotlightHero({
  events,
  onSelectEvent,
  onQuickOutcome,
}: {
  events: PredictEvent[];
  onSelectEvent: (slug: string) => void;
  onQuickOutcome: (ev: PredictEvent, outcomeIdx: 0 | 1) => void;
}) {
  const featured = events.filter((e) => e.primaryMarket).slice(0, 5);
  const n = featured.length;
  const [pos, setPos] = useState(0);
  const [instant, setInstant] = useState(false);
  const active = n > 0 ? pos % n : 0;

  const go = (k: number) => {
    setInstant(false);
    setPos(k);
  };
  const next = () => go(pos + 1);
  const onSlid = () => {
    if (pos === n && n > 0) {
      setInstant(true);
      setPos(0);
    }
  };

  useEffect(() => {
    if (!instant) return;
    const f = requestAnimationFrame(() => requestAnimationFrame(() => setInstant(false)));
    return () => cancelAnimationFrame(f);
  }, [instant]);

  if (n === 0) return null;
  const track = n > 1 ? [...featured, featured[0]] : featured;

  return (
    <Box
      sx={{
        display: "flex",
        flexDirection: "column",
        minWidth: 0,
        "&:hover .predict-dot-fill, &:focus-within .predict-dot-fill": { animationPlayState: "paused" },
      }}
    >
      <Box
        sx={{
          position: "relative",
          borderRadius: "1.25rem",
          overflow: "hidden",
          height: { xs: "22rem", lg: "23.5rem" },
          backgroundColor: "surfaceBg.section",
          border: "0.0625rem solid",
          borderColor: "border.main1000",
        }}
      >
        <Box
          onTransitionEnd={(e) => e.target === e.currentTarget && onSlid()}
          sx={{
            display: "flex",
            height: "100%",
            transform: `translate3d(${-pos * 100}%, 0, 0)`,
            transition: instant ? "none" : "transform .7s cubic-bezier(.22,.61,.36,1)",
          }}
        >
          {track.map((ev, k) => (
            <Box key={`${ev.id}-${k}`} aria-hidden={k % n !== active || (n > 1 && k === n)} sx={{ flex: "0 0 100%", minWidth: 0, height: "100%" }}>
              <SlideContent ev={ev} onSelectEvent={onSelectEvent} onQuickOutcome={onQuickOutcome} />
            </Box>
          ))}
        </Box>
      </Box>

      {n > 1 && (
        <Box sx={{ display: "flex", justifyContent: "center", gap: "0.5rem", pt: "0.75rem" }}>
          {featured.map((item, k) => (
            <ButtonBase
              key={item.id}
              aria-label={`Go to slide ${k + 1}`}
              aria-current={k === active}
              onClick={() => go(k)}
              sx={{
                position: "relative",
                height: "0.5rem",
                width: k === active ? "2.5rem" : "0.5rem",
                borderRadius: "9999px",
                overflow: "hidden",
                bgcolor: "rgba(250,250,250,0.2)",
                transition: "width .3s",
              }}
            >
              {k === active && (
                <Box
                  key={active}
                  className="predict-dot-fill"
                  onAnimationEnd={next}
                  sx={{
                    position: "absolute",
                    inset: 0,
                    bgcolor: "#fafafa",
                    borderRadius: "9999px",
                    transformOrigin: "left",
                    animation: `predict-dot ${SLIDE_MS}ms linear forwards`,
                    "@keyframes predict-dot": { from: { transform: "scaleX(0)" }, to: { transform: "scaleX(1)" } },
                  }}
                />
              )}
            </ButtonBase>
          ))}
        </Box>
      )}
    </Box>
  );
}
