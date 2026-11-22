"use client";

import { useEffect, useState } from "react";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import CircularProgress from "@mui/material/CircularProgress";
import Typography from "@mui/material/Typography";
import { keyframes } from "@mui/system";
import ArrowBackRoundedIcon from "@mui/icons-material/ArrowBackRounded";
import ExpandMoreRoundedIcon from "@mui/icons-material/ExpandMoreRounded";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import OpenInNewRoundedIcon from "@mui/icons-material/OpenInNewRounded";
import ScheduleRoundedIcon from "@mui/icons-material/ScheduleRounded";
import PeriodButtons, { type Period } from "@/components/common/PeriodButtons";
import ZoomChart from "@/components/common/ZoomChart";
import { apiJson } from "@/lib/api";
import { formatAmount } from "@/lib/format";
import { PredictTradeTicket } from "./PredictTradeTicket";
import {
  fmtCents,
  fmtCompactUsd,
  fmtPct,
  type PredictEvent,
  type PredictHistoryPoint,
  type PredictMarket,
  type PredictOrderBook,
  type PredictPortfolio,
} from "./usePredict";

type HistRange = "1h" | "6h" | "1d" | "1w" | "1m" | "max";

const RANGE_PERIODS: Period<HistRange>[] = [
  { value: "1h", label: "1H" },
  { value: "6h", label: "6H" },
  { value: "1d", label: "24H" },
  { value: "1w", label: "7D" },
  { value: "1m", label: "30D" },
  { value: "max", label: "ALL" },
];

const fadeIn = keyframes`
  from { opacity: 0; transform: translateY(6px); }
  to { opacity: 1; transform: translateY(0); }
`;

export function MarketDetailView({
  event,
  book,
  initialHistory,
  selectedMarketId,
  initialOutcomeIdx,
  portfolio,
  geoblocked,
  onBack,
  onSelectMarket,
  onRefreshPortfolio,
}: {
  event: PredictEvent;
  book: PredictOrderBook | null;
  initialHistory: PredictHistoryPoint[];
  selectedMarketId: string | null;
  initialOutcomeIdx: 0 | 1;
  portfolio: PredictPortfolio;
  geoblocked: boolean;
  onBack: () => void;
  onSelectMarket: (market: PredictMarket, outcomeIdx?: 0 | 1) => void;
  onRefreshPortfolio: () => void;
}) {
  const activeMarket =
    event.markets.find((m) => m.id === selectedMarketId) ?? event.primaryMarket ?? event.markets[0];
  const [outcomeIdx, setOutcomeIdx] = useState<0 | 1>(initialOutcomeIdx);
  const [range, setRange] = useState<HistRange>("1d");
  const [history, setHistory] = useState<PredictHistoryPoint[]>(initialHistory);
  const [histLoading, setHistLoading] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [bookOpen, setBookOpen] = useState(true);

  useEffect(() => {
    setOutcomeIdx(initialOutcomeIdx);
  }, [initialOutcomeIdx, activeMarket?.id]);

  const activeTokenId = activeMarket?.clobTokenIds?.[outcomeIdx] ?? activeMarket?.clobTokenIds?.[0] ?? "";

  useEffect(() => {
    if (!activeTokenId) return;
    if (range === "1d" && outcomeIdx === 0 && initialHistory.length > 0 && activeMarket?.id === event.primaryMarket?.id) {
      setHistory(initialHistory);
      return;
    }
    let live = true;
    setHistLoading(true);
    apiJson<{ ok?: boolean; history?: PredictHistoryPoint[] }>(
      `/api/predict/history?tokenId=${encodeURIComponent(activeTokenId)}&interval=${range}`,
    )
      .then((r) => {
        if (live && r?.ok && Array.isArray(r.history)) setHistory(r.history);
      })
      .catch(() => {})
      .finally(() => {
        if (live) setHistLoading(false);
      });
    return () => {
      live = false;
    };
  }, [activeTokenId, range, outcomeIdx, initialHistory, activeMarket?.id, event.primaryMarket?.id]);

  if (!activeMarket) return null;

  const prob = activeMarket.outcomePrices[outcomeIdx] ?? 0.5;
  const delta = activeMarket.oneDayPriceChange;
  const chartColor = outcomeIdx === 0 ? "#10B981" : "#F43F5E";
  const seriesPoints =
    history.length > 0
      ? history.map((h) => ({ t: h.t, v: h.p }))
      : [{ t: Math.floor(Date.now() / 1000) - 3600, v: prob }, { t: Math.floor(Date.now() / 1000), v: prob }];

  const bids = book?.bids.slice(0, 6) ?? [];
  const asks = book?.asks.slice(0, 6) ?? [];
  const maxDepth = Math.max(
    1,
    ...bids.map((b) => b.size),
    ...asks.map((a) => a.size),
  );

  return (
    <Box
      sx={{
        display: "flex",
        flexDirection: "column",
        gap: "1rem",
        animation: `${fadeIn} 260ms ease`,
        "@media (prefers-reduced-motion: reduce)": { animation: "none" },
      }}
    >
      {/* Back breadcrumb & external verify link */}
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "0.75rem" }}>
        <ButtonBase
          onClick={onBack}
          sx={{
            display: "inline-flex",
            alignItems: "center",
            gap: "0.45rem",
            px: "0.875rem",
            height: "2.25rem",
            borderRadius: "999rem",
            backgroundColor: "surfaceBg.section",
            border: "0.0625rem solid",
            borderColor: "border.main1000",
            color: "common.black",
            fontSize: "0.8125rem",
            fontWeight: 600,
            "&:hover": { borderColor: "border.main700", backgroundColor: "surfaceBg.pill" },
          }}
        >
          <ArrowBackRoundedIcon sx={{ fontSize: "1rem" }} />
          All Markets
        </ButtonBase>

        <ButtonBase
          component="a"
          href={`https://polymarket.com/event/${event.slug}`}
          target="_blank"
          rel="noopener noreferrer"
          sx={{
            display: "inline-flex",
            alignItems: "center",
            gap: "0.375rem",
            px: "0.75rem",
            height: "2rem",
            borderRadius: "999rem",
            color: "grey.200",
            fontSize: "0.75rem",
            fontWeight: 600,
            "&:hover": { color: "common.black", backgroundColor: "surfaceBg.pill" },
          }}
        >
          Verify on Polymarket <OpenInNewRoundedIcon sx={{ fontSize: "0.85rem" }} />
        </ButtonBase>
      </Box>

      {/* Main 2-column split trading workspace */}
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr", lg: "minmax(0, 1fr) 25.5rem" },
          gap: "1rem",
          alignItems: "start",
        }}
      >
        {/* Left Analytics & Book Column */}
        <Box sx={{ display: "flex", flexDirection: "column", gap: "1rem", minWidth: 0 }}>
          {/* Event Header & Live Probability Chart */}
          <Box
            sx={{
              borderRadius: "1.25rem",
              p: { xs: "1rem", sm: "1.375rem" },
              backgroundColor: "surfaceBg.section",
              border: "0.0625rem solid",
              borderColor: "border.main1000",
              display: "flex",
              flexDirection: "column",
              gap: "1.125rem",
            }}
          >
            <Box sx={{ display: "flex", alignItems: "flex-start", gap: "0.875rem" }}>
              {event.image && (
                <Box
                  component="img"
                  src={event.image}
                  alt={event.title}
                  sx={{
                    width: "3.75rem",
                    height: "3.75rem",
                    borderRadius: "0.875rem",
                    objectFit: "cover",
                    flexShrink: 0,
                    border: "0.0625rem solid",
                    borderColor: "border.main1000",
                  }}
                />
              )}
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap", mb: "0.35rem" }}>
                  <Typography
                    sx={{
                      fontSize: "0.75rem",
                      fontWeight: 700,
                      color: "common.black",
                      px: "0.5rem",
                      py: "0.125rem",
                      borderRadius: "0.375rem",
                      backgroundColor: "surfaceBg.softInset",
                    }}
                  >
                    {event.category}
                  </Typography>
                  <Typography sx={{ fontSize: "0.75rem", color: "grey.200", fontWeight: 600 }}>
                    {fmtCompactUsd(event.volume)} Total Vol · {fmtCompactUsd(event.liquidity)} Liq
                  </Typography>
                  {event.endDate && (
                    <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.25rem", color: "grey.200" }}>
                      <ScheduleRoundedIcon sx={{ fontSize: "0.85rem" }} />
                      <Typography sx={{ fontSize: "0.75rem" }}>
                        Ends {new Date(event.endDate).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}
                      </Typography>
                    </Box>
                  )}
                </Box>
                <Typography sx={{ fontSize: { xs: "1.25rem", sm: "1.5rem" }, fontWeight: 800, color: "common.black", lineHeight: 1.24 }}>
                  {event.title}
                </Typography>
                {event.markets.length > 1 && (
                  <Typography sx={{ fontSize: "0.875rem", color: "grey.200", fontWeight: 600, mt: "0.25rem" }}>
                    Active contract: {activeMarket.groupItemTitle || activeMarket.question}
                  </Typography>
                )}
              </Box>
            </Box>

            {/* Big Odds + Range Switcher */}
            <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "0.75rem" }}>
              <Box sx={{ display: "flex", alignItems: "baseline", gap: "0.625rem" }}>
                <Typography sx={{ fontSize: "2.125rem", fontWeight: 800, color: chartColor, lineHeight: 1, fontVariantNumeric: "tabular-nums" }}>
                  {fmtPct(prob)}
                </Typography>
                <Typography sx={{ fontSize: "0.875rem", fontWeight: 700, color: "grey.200" }}>
                  chance ({activeMarket.outcomes[outcomeIdx] ?? (outcomeIdx === 0 ? "Yes" : "No")})
                </Typography>
                {delta != null && Number.isFinite(delta) && (
                  <Typography
                    sx={{
                      fontSize: "0.8125rem",
                      fontWeight: 700,
                      color: delta >= 0 ? "#34D399" : "#FB7185",
                    }}
                  >
                    {delta >= 0 ? "+" : ""}
                    {(delta * 100).toFixed(1)}% 24h
                  </Typography>
                )}
              </Box>

              <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                {histLoading && <CircularProgress size={16} />}
                <PeriodButtons value={range} periods={RANGE_PERIODS} onChange={(r) => setRange(r as HistRange)} noTopMargin />
              </Box>
            </Box>

            {/* TradingView Lightweight Chart */}
            <ZoomChart
              series={[
                {
                  id: `${activeTokenId}-${outcomeIdx}`,
                  label: activeMarket.outcomes[outcomeIdx] ?? "Probability",
                  color: chartColor,
                  points: seriesPoints,
                  kind: "area",
                },
              ]}
              height="18.5rem"
              format={(v) => `${(v * 100).toFixed(1)}%`}
              intraday={range === "1h" || range === "6h" || range === "1d"}
              fitKey={`${activeTokenId}:${range}`}
              fadeAfterCrosshair
            />
          </Box>

          {/* Multi-Outcome Switcher */}
          {event.markets.length > 1 && (
            <Box
              sx={{
                borderRadius: "1.125rem",
                p: "1rem 1.25rem",
                backgroundColor: "surfaceBg.section",
                border: "0.0625rem solid",
                borderColor: "border.main1000",
                display: "flex",
                flexDirection: "column",
                gap: "0.625rem",
              }}
            >
              <Typography sx={{ fontSize: "0.9375rem", fontWeight: 700, color: "common.black" }}>
                Outcomes ({event.markets.length})
              </Typography>
              <Box sx={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
                {event.markets.map((m) => {
                  const isSel = m.id === activeMarket.id;
                  const yP = m.outcomePrices[0] ?? 0.5;
                  const nP = m.outcomePrices[1] ?? 1 - yP;
                  return (
                    <Box
                      key={m.id}
                      onClick={() => onSelectMarket(m, 0)}
                      sx={{
                        p: "0.75rem 0.875rem",
                        borderRadius: "0.75rem",
                        backgroundColor: isSel ? "surfaceBg.pill" : "surfaceBg.softInset",
                        border: "0.0625rem solid",
                        borderColor: isSel ? "border.main700" : "border.main1000",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: "0.75rem",
                        flexWrap: "wrap",
                        cursor: "pointer",
                        transition: "background-color 160ms ease, border-color 160ms ease",
                        "&:hover": { backgroundColor: "surfaceBg.pill" },
                      }}
                    >
                      <Box sx={{ flex: 1, minWidth: "10rem" }}>
                        <Typography sx={{ fontSize: "0.875rem", fontWeight: 700, color: "common.black" }}>
                          {m.groupItemTitle || m.question}
                        </Typography>
                        <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }}>
                          {fmtCompactUsd(m.volumeNum)} Vol
                        </Typography>
                      </Box>

                      <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                        <Typography sx={{ fontSize: "1rem", fontWeight: 800, color: "common.black", mr: "0.375rem", fontVariantNumeric: "tabular-nums" }}>
                          {fmtPct(yP)}
                        </Typography>
                        <ButtonBase
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectMarket(m, 0);
                          }}
                          sx={{
                            px: "0.625rem",
                            height: "2rem",
                            borderRadius: "0.5rem",
                            backgroundColor: "rgba(16,185,129,0.16)",
                            border: "0.0625rem solid rgba(16,185,129,0.35)",
                            color: "#34D399",
                            fontSize: "0.75rem",
                            fontWeight: 700,
                          }}
                        >
                          Yes {fmtCents(yP)}
                        </ButtonBase>
                        <ButtonBase
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectMarket(m, 1);
                          }}
                          sx={{
                            px: "0.625rem",
                            height: "2rem",
                            borderRadius: "0.5rem",
                            backgroundColor: "rgba(244,63,94,0.14)",
                            border: "0.0625rem solid rgba(244,63,94,0.3)",
                            color: "#FB7185",
                            fontSize: "0.75rem",
                            fontWeight: 700,
                          }}
                        >
                          No {fmtCents(nP)}
                        </ButtonBase>
                      </Box>
                    </Box>
                  );
                })}
              </Box>
            </Box>
          )}

          {/* Live CLOB Order Book */}
          <Box
            sx={{
              borderRadius: "1.125rem",
              p: "1rem 1.25rem",
              backgroundColor: "surfaceBg.section",
              border: "0.0625rem solid",
              borderColor: "border.main1000",
            }}
          >
            <ButtonBase
              onClick={() => setBookOpen((v) => !v)}
              sx={{ width: "100%", justifyContent: "space-between", py: "0.25rem" }}
            >
              <Box sx={{ display: "flex", alignItems: "center", gap: "0.625rem" }}>
                <Typography sx={{ fontSize: "0.9375rem", fontWeight: 700, color: "common.black" }}>
                  Live Order Book ({activeMarket.outcomes[outcomeIdx] ?? "Yes"})
                </Typography>
                {book?.spread != null && (
                  <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }}>
                    Spread {(book.spread * 100).toFixed(1)}¢
                  </Typography>
                )}
              </Box>
              <ExpandMoreRoundedIcon
                sx={{
                  color: "grey.200",
                  transform: bookOpen ? "rotate(180deg)" : "none",
                  transition: "transform 200ms ease",
                }}
              />
            </ButtonBase>

            {bookOpen && (
              <Box sx={{ mt: "0.875rem", display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: "0.875rem" }}>
                <Box>
                  <Box sx={{ display: "flex", justifyContent: "space-between", mb: "0.375rem" }}>
                    <Typography sx={{ fontSize: "0.75rem", fontWeight: 700, color: "#34D399" }}>BIDS</Typography>
                    <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }}>SHARES</Typography>
                  </Box>
                  <Box sx={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
                    {bids.length === 0 ? (
                      <Typography sx={{ fontSize: "0.8125rem", color: "grey.200", py: "0.5rem" }}>No active bids</Typography>
                    ) : (
                      bids.map((b, i) => (
                        <Box
                          key={i}
                          sx={{
                            position: "relative",
                            px: "0.5rem",
                            py: "0.3rem",
                            borderRadius: "0.375rem",
                            display: "flex",
                            justifyContent: "space-between",
                            overflow: "hidden",
                            fontVariantNumeric: "tabular-nums",
                          }}
                        >
                          <Box
                            sx={{
                              position: "absolute",
                              right: 0,
                              top: 0,
                              bottom: 0,
                              width: `${(b.size / maxDepth) * 100}%`,
                              backgroundColor: "rgba(16,185,129,0.14)",
                              pointerEvents: "none",
                            }}
                          />
                          <Typography sx={{ position: "relative", fontSize: "0.8125rem", fontWeight: 700, color: "#34D399" }}>
                            {(b.price * 100).toFixed(1)}¢
                          </Typography>
                          <Typography sx={{ position: "relative", fontSize: "0.8125rem", color: "common.black" }}>
                            {formatAmount(b.size, 1)}
                          </Typography>
                        </Box>
                      ))
                    )}
                  </Box>
                </Box>

                <Box>
                  <Box sx={{ display: "flex", justifyContent: "space-between", mb: "0.375rem" }}>
                    <Typography sx={{ fontSize: "0.75rem", fontWeight: 700, color: "#FB7185" }}>ASKS</Typography>
                    <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }}>SHARES</Typography>
                  </Box>
                  <Box sx={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
                    {asks.length === 0 ? (
                      <Typography sx={{ fontSize: "0.8125rem", color: "grey.200", py: "0.5rem" }}>No active asks</Typography>
                    ) : (
                      asks.map((a, i) => (
                        <Box
                          key={i}
                          sx={{
                            position: "relative",
                            px: "0.5rem",
                            py: "0.3rem",
                            borderRadius: "0.375rem",
                            display: "flex",
                            justifyContent: "space-between",
                            overflow: "hidden",
                            fontVariantNumeric: "tabular-nums",
                          }}
                        >
                          <Box
                            sx={{
                              position: "absolute",
                              right: 0,
                              top: 0,
                              bottom: 0,
                              width: `${(a.size / maxDepth) * 100}%`,
                              backgroundColor: "rgba(244,63,94,0.13)",
                              pointerEvents: "none",
                            }}
                          />
                          <Typography sx={{ position: "relative", fontSize: "0.8125rem", fontWeight: 700, color: "#FB7185" }}>
                            {(a.price * 100).toFixed(1)}¢
                          </Typography>
                          <Typography sx={{ position: "relative", fontSize: "0.8125rem", color: "common.black" }}>
                            {formatAmount(a.size, 1)}
                          </Typography>
                        </Box>
                      ))
                    )}
                  </Box>
                </Box>
              </Box>
            )}
          </Box>

          {/* Resolution Rules */}
          <Box
            sx={{
              borderRadius: "1.125rem",
              p: "1rem 1.25rem",
              backgroundColor: "surfaceBg.section",
              border: "0.0625rem solid",
              borderColor: "border.main1000",
            }}
          >
            <ButtonBase
              onClick={() => setRulesOpen((v) => !v)}
              sx={{ width: "100%", justifyContent: "space-between", py: "0.25rem" }}
            >
              <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                <InfoOutlinedIcon sx={{ fontSize: "1.05rem", color: "grey.200" }} />
                <Typography sx={{ fontSize: "0.9375rem", fontWeight: 700, color: "common.black" }}>
                  Resolution Rules
                </Typography>
              </Box>
              <ExpandMoreRoundedIcon
                sx={{
                  color: "grey.200",
                  transform: rulesOpen ? "rotate(180deg)" : "none",
                  transition: "transform 200ms ease",
                }}
              />
            </ButtonBase>
            {rulesOpen && (
              <Typography sx={{ mt: "0.75rem", fontSize: "0.84375rem", lineHeight: 1.6, color: "grey.200", whiteSpace: "pre-line" }}>
                {event.description || "Settled via Polymarket UMA Optimistic Oracle on Polygon PoS using official primary-source outcomes."}
              </Typography>
            )}
          </Box>
        </Box>

        {/* Right Sticky Execution Ticket */}
        <Box sx={{ position: { lg: "sticky" }, top: { lg: "5.5rem" } }}>
          <PredictTradeTicket
            event={event}
            market={activeMarket}
            book={book}
            outcomeIdx={outcomeIdx}
            onOutcomeChange={setOutcomeIdx}
            portfolio={portfolio}
            geoblocked={geoblocked}
            onCompleted={onRefreshPortfolio}
          />
        </Box>
      </Box>
    </Box>
  );
}
