"use client";

import { useEffect, useState } from "react";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Typography from "@mui/material/Typography";
import { keyframes } from "@mui/system";
import BoltRoundedIcon from "@mui/icons-material/BoltRounded";
import SouthEastRoundedIcon from "@mui/icons-material/SouthEastRounded";
import NorthEastRoundedIcon from "@mui/icons-material/NorthEastRounded";
import TokenLogo from "@/components/common/TokenLogo";
import { fmtCents, fmtCompactUsd, fmtPct, type FastRound } from "./usePredict";

const blinkDot = keyframes`
  0%, 100% { opacity: 1; }
  50% { opacity: 0.35; }
`;

function formatCountdown(leftSec: number): string {
  const clamped = Math.max(0, Math.floor(leftSec));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function FastCryptoStrip({
  rounds,
  loading,
  onSelectRound,
}: {
  rounds: FastRound[];
  loading: boolean;
  onSelectRound: (round: FastRound, outcomeIdx?: 0 | 1) => void;
}) {
  const [filter, setFilter] = useState<"all" | "5m" | "15m">("all");
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));

  useEffect(() => {
    const t = setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(t);
  }, []);

  const visible = rounds.filter((r) => filter === "all" || r.intervalLabel === filter);
  if (!loading && rounds.length === 0) return null;

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.75rem", flexWrap: "wrap" }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
          <Box
            sx={{
              width: "1.625rem",
              height: "1.625rem",
              borderRadius: "0.5rem",
              background: "linear-gradient(135deg, rgba(52,108,255,0.28) 0%, rgba(16,185,129,0.25) 100%)",
              border: "0.0625rem solid rgba(52,108,255,0.45)",
              display: "grid",
              placeItems: "center",
            }}
          >
            <BoltRoundedIcon sx={{ fontSize: "1rem", color: "#60A5FA" }} />
          </Box>
          <Box>
            <Box sx={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
              <Typography sx={{ fontSize: "1rem", fontWeight: 700, color: "common.black" }}>
                Fast Crypto Rounds
              </Typography>
              <Box
                sx={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "0.3rem",
                  px: "0.5rem",
                  py: "0.125rem",
                  borderRadius: "999rem",
                  backgroundColor: "rgba(16,185,129,0.12)",
                  border: "0.0625rem solid rgba(16,185,129,0.28)",
                }}
              >
                <Box
                  sx={{
                    width: "0.4rem",
                    height: "0.4rem",
                    borderRadius: "50%",
                    backgroundColor: "#10B981",
                    animation: `${blinkDot} 1.4s ease-in-out infinite`,
                    "@media (prefers-reduced-motion: reduce)": { animation: "none" },
                  }}
                />
                <Typography sx={{ fontSize: "0.6875rem", fontWeight: 700, color: "#34D399" }}>LIVE</Typography>
              </Box>
            </Box>
            <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }}>
              Rapid 5m &amp; 15m Up/Down contracts — instant &lt;1s execution with Predict Credit
            </Typography>
          </Box>
        </Box>

        <Box
          sx={{
            display: "inline-flex",
            gap: "0.25rem",
            p: "0.2rem",
            borderRadius: "999rem",
            backgroundColor: "surfaceBg.softInset",
            border: "0.0625rem solid rgba(255,255,255,0.08)",
          }}
        >
          {(["all", "5m", "15m"] as const).map((tab) => (
            <ButtonBase
              key={tab}
              onClick={() => setFilter(tab)}
              sx={{
                px: "0.75rem",
                height: "1.75rem",
                borderRadius: "999rem",
                fontSize: "0.75rem",
                fontWeight: 700,
                textTransform: "uppercase",
                color: filter === tab ? "#FFFFFF" : "#9CA3AF",
                backgroundColor: filter === tab ? "#346CFF" : "transparent",
                transition: "all 180ms ease",
              }}
            >
              {tab === "all" ? "All" : tab}
            </ButtonBase>
          ))}
        </Box>
      </Box>

      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(16.25rem, 1fr))",
          gap: "0.75rem",
        }}
      >
        {loading && visible.length === 0
          ? Array.from({ length: 4 }).map((_, i) => (
              <Box
                key={i}
                sx={{
                  height: "8.25rem",
                  borderRadius: "1rem",
                  backgroundColor: "surfaceBg.section",
                  border: "0.0625rem solid rgba(255,255,255,0.06)",
                  opacity: 0.6,
                }}
              />
            ))
          : visible.map((r) => {
              const left = Math.max(0, r.endTime - nowSec);
              const pctRemaining = Math.max(0, Math.min(100, (left / r.intervalSec) * 100));
              const endingSoon = left > 0 && left <= 45;
              return (
                <Box
                  key={r.slug}
                  onClick={() => onSelectRound(r)}
                  sx={{
                    position: "relative",
                    borderRadius: "1rem",
                    p: "0.9375rem",
                    background: "linear-gradient(160deg, rgba(28,31,39,0.95) 0%, rgba(20,22,28,0.98) 100%)",
                    border: "0.0625rem solid rgba(255,255,255,0.08)",
                    cursor: "pointer",
                    overflow: "hidden",
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "space-between",
                    gap: "0.75rem",
                    transition: "transform 200ms ease, border-color 200ms ease, box-shadow 200ms ease",
                    "&:hover": {
                      transform: "translateY(-2px)",
                      borderColor: "rgba(52,108,255,0.45)",
                      boxShadow: "0 12px 28px rgba(0,0,0,0.35)",
                    },
                  }}
                >
                  {/* Top progress bar reflecting live countdown */}
                  <Box
                    sx={{
                      position: "absolute",
                      top: 0,
                      left: 0,
                      right: 0,
                      height: "0.15rem",
                      backgroundColor: "rgba(255,255,255,0.06)",
                    }}
                  >
                    <Box
                      sx={{
                        width: `${pctRemaining}%`,
                        height: "100%",
                        backgroundColor: endingSoon ? "#F59E0B" : "#346CFF",
                        transition: "width 950ms linear, background-color 250ms ease",
                      }}
                    />
                  </Box>

                  <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem" }}>
                    <Box sx={{ display: "flex", alignItems: "center", gap: "0.55rem", minWidth: 0 }}>
                      <TokenLogo code={r.asset} size="1.875rem" />
                      <Box sx={{ minWidth: 0 }}>
                        <Box sx={{ display: "flex", alignItems: "center", gap: "0.375rem" }}>
                          <Typography sx={{ fontSize: "0.9375rem", fontWeight: 700, color: "#F8FAFC" }}>
                            {r.asset} {r.intervalLabel.toUpperCase()}
                          </Typography>
                          <Typography
                            sx={{
                              fontSize: "0.6875rem",
                              fontWeight: 700,
                              px: "0.375rem",
                              py: "0.0625rem",
                              borderRadius: "0.375rem",
                              backgroundColor: "rgba(255,255,255,0.07)",
                              color: "#9CA3AF",
                            }}
                          >
                            {fmtCompactUsd(r.volume)}
                          </Typography>
                        </Box>
                        <Typography noWrap sx={{ fontSize: "0.75rem", color: "#9CA3AF" }}>
                          Up or Down
                        </Typography>
                      </Box>
                    </Box>

                    <Box
                      sx={{
                        px: "0.55rem",
                        py: "0.25rem",
                        borderRadius: "0.5rem",
                        backgroundColor: endingSoon ? "rgba(245,158,11,0.14)" : "rgba(52,108,255,0.14)",
                        border: `0.0625rem solid ${endingSoon ? "rgba(245,158,11,0.4)" : "rgba(52,108,255,0.3)"}`,
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      <Typography
                        sx={{
                          fontSize: "0.8125rem",
                          fontWeight: 800,
                          color: endingSoon ? "#FBBF24" : "#93C5FD",
                        }}
                      >
                        {formatCountdown(left)}
                      </Typography>
                    </Box>
                  </Box>

                  <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem" }}>
                    <ButtonBase
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectRound(r, 0);
                      }}
                      sx={{
                        height: "2.375rem",
                        px: "0.625rem",
                        borderRadius: "0.625rem",
                        backgroundColor: "rgba(16,185,129,0.14)",
                        border: "0.0625rem solid rgba(16,185,129,0.32)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        color: "#34D399",
                        "&:hover": { backgroundColor: "rgba(16,185,129,0.24)" },
                      }}
                    >
                      <Box sx={{ display: "flex", alignItems: "center", gap: "0.25rem", fontSize: "0.75rem", fontWeight: 700 }}>
                        <NorthEastRoundedIcon sx={{ fontSize: "0.95rem" }} />
                        Up
                      </Box>
                      <Typography sx={{ fontSize: "0.8125rem", fontWeight: 800 }}>{fmtCents(r.upPrice)}</Typography>
                    </ButtonBase>

                    <ButtonBase
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectRound(r, 1);
                      }}
                      sx={{
                        height: "2.375rem",
                        px: "0.625rem",
                        borderRadius: "0.625rem",
                        backgroundColor: "rgba(244,63,94,0.13)",
                        border: "0.0625rem solid rgba(244,63,94,0.3)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        color: "#FB7185",
                        "&:hover": { backgroundColor: "rgba(244,63,94,0.23)" },
                      }}
                    >
                      <Box sx={{ display: "flex", alignItems: "center", gap: "0.25rem", fontSize: "0.75rem", fontWeight: 700 }}>
                        <SouthEastRoundedIcon sx={{ fontSize: "0.95rem" }} />
                        Down
                      </Box>
                      <Typography sx={{ fontSize: "0.8125rem", fontWeight: 800 }}>{fmtCents(r.downPrice)}</Typography>
                    </ButtonBase>
                  </Box>
                  <Typography sx={{ fontSize: "0.6875rem", color: "#6B7280", textAlign: "center" }}>
                    Implied {fmtPct(r.upPrice)} Up · {fmtPct(r.downPrice)} Down
                  </Typography>
                </Box>
              );
            })}
      </Box>
    </Box>
  );
}
