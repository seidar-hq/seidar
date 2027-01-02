"use client";

import { useMemo, useState } from "react";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import InputBase from "@mui/material/InputBase";
import Popover from "@mui/material/Popover";
import Typography from "@mui/material/Typography";
import { useTheme } from "@mui/material/styles";
import KeyboardArrowDownRoundedIcon from "@mui/icons-material/KeyboardArrowDownRounded";
import SearchRoundedIcon from "@mui/icons-material/SearchRounded";
import TokenLogo from "@/components/common/TokenLogo";
import { fmtPx, type PerpsMarket, type PerpsMarketSummary } from "./usePerps";

const PANEL_WIDTH = "23.75rem";
const COLUMNS = "minmax(0, 1fr) 7rem 4.75rem";

/** Market selector pill + searchable market list (MARKET / PRICE / 24H %), wired to live Zenex markets. */
export default function PerpsMarketSelect({
  market,
  markets,
  marketsLoading = false,
  selectedId,
  onSelect,
}: {
  market: PerpsMarket | null;
  markets: PerpsMarketSummary[];
  marketsLoading?: boolean;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const theme = useTheme();
  const dark = theme.palette.mode === "dark";
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);
  const [query, setQuery] = useState("");
  const open = !!anchorEl;

  const rows = useMemo(() => {
    const out = markets.map((m) =>
      m.id === market?.market.id
        ? {
            ...m,
            price: market.price?.mid ?? m.price,
            changePct: market.stats24h?.changePct ?? m.changePct,
          }
        : m,
    );
    if (market && !out.some((m) => m.id === market.market.id)) {
      out.push({
        id: market.market.id,
        symbol: market.market.symbol,
        chartSymbol: market.market.chartSymbol,
        price: market.price?.mid ?? null,
        changePct: market.stats24h?.changePct ?? null,
      });
    }
    return out;
  }, [markets, market]);

  const currentId = selectedId ?? market?.market.id ?? rows[0]?.id ?? null;
  const current = rows.find((r) => r.id === currentId) ?? rows[0] ?? null;
  const symbol = current?.symbol ?? market?.market.symbol ?? "XLM/USD";
  const baseCode = symbol.split("/")[0] || symbol;

  const needle = query.trim().toLowerCase();
  const filtered = needle
    ? rows.filter((r) => r.symbol.toLowerCase().includes(needle) || r.id.toLowerCase().includes(needle))
    : rows;

  const muted = dark ? "rgba(255,255,255,0.45)" : theme.palette.grey[600];
  const divider = dark ? "rgba(255,255,255,0.07)" : theme.palette.border.main1000;
  const headerSx = {
    fontSize: "0.6875rem",
    fontWeight: 500,
    letterSpacing: "0.04em",
    textTransform: "uppercase",
    color: muted,
    lineHeight: 1.2,
  } as const;

  return (
    <>
      <ButtonBase
        onClick={(e) => {
          setQuery("");
          setAnchorEl(e.currentTarget);
        }}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="Select market"
        sx={{
          display: "inline-flex",
          alignItems: "center",
          gap: { xs: "12px", sm: "0.5rem" },
          height: { xs: "auto", sm: "2.5rem" },
          py: { xs: "6px", sm: 0 },
          pl: { xs: "6px", sm: "0.5rem" },
          pr: { xs: "12px", sm: "0.625rem" },
          borderRadius: { xs: "20px", sm: "0.875rem" },
          backgroundColor: dark ? "#1B1B1B" : theme.palette.surfaceBg.softInset,
          border: `0.0625rem solid ${dark ? "rgba(255,255,255,0.08)" : theme.palette.border.main1000}`,
          color: "common.black",
          transition: "background-color 140ms ease, border-color 140ms ease",
          "&:hover": { backgroundColor: dark ? "#222222" : theme.palette.surfaceBg.softInsetStrong },
        }}
      >
        <TokenLogo code={baseCode} size={{ xs: "64px", sm: "1.75rem" }} />
        <Typography
          component="span"
          sx={{
            fontSize: { xs: "24px", sm: "0.9375rem" },
            fontWeight: { xs: 500, sm: 600 },
            letterSpacing: { xs: "-0.03em", sm: "normal" },
            color: "common.black",
            lineHeight: { xs: "28px", sm: 1.2 },
            whiteSpace: "nowrap",
            pl: { xs: 0, sm: "0.125rem" },
          }}
        >
          {symbol}
        </Typography>
        <KeyboardArrowDownRoundedIcon
          sx={{
            fontSize: { xs: "24px", sm: "1.25rem" },
            color: dark ? "rgba(255,255,255,0.7)" : theme.palette.grey[600],
            transform: open ? "rotate(180deg)" : "none",
            transition: "transform 150ms ease",
          }}
        />
      </ButtonBase>

      <Popover
        open={open}
        anchorEl={anchorEl}
        onClose={() => setAnchorEl(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
        transformOrigin={{ vertical: "top", horizontal: "left" }}
        slotProps={{
          paper: {
            elevation: 0,
            sx: {
              mt: "0.5rem",
              width: PANEL_WIDTH,
              maxWidth: "calc(100vw - 2rem)",
              backgroundColor: dark ? "#161616" : theme.palette.surfaceBg.section,
              backgroundImage: "none",
              border: `0.0625rem solid ${dark ? "rgba(255,255,255,0.09)" : theme.palette.border.main1000}`,
              borderRadius: "1rem",
              boxShadow: "0 1.25rem 3rem rgba(0,0,0,0.45)",
              overflow: "hidden",
            },
          },
        }}
      >
        <Box sx={{ p: "0.75rem" }}>
          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              gap: "0.5rem",
              height: "2.75rem",
              px: "0.75rem",
              borderRadius: "0.75rem",
              backgroundColor: dark ? "#1C1C1C" : theme.palette.surfaceBg.softInset,
              border: `0.0625rem solid ${dark ? "rgba(255,255,255,0.08)" : theme.palette.border.main1000}`,
              "&:focus-within": { borderColor: dark ? "rgba(255,255,255,0.2)" : theme.palette.border.main500 },
            }}
          >
            <SearchRoundedIcon sx={{ fontSize: "1.125rem", color: muted }} />
            <InputBase
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search markets..."
              inputProps={{ "aria-label": "Search markets" }}
              sx={{
                flex: 1,
                fontSize: "0.875rem",
                color: "common.black",
                "& input": { p: 0 },
                "& input::placeholder": { color: muted, opacity: 1 },
              }}
            />
          </Box>
        </Box>

        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: COLUMNS,
            alignItems: "center",
            gap: "0.75rem",
            px: "1rem",
            pb: "0.5rem",
            borderBottom: `1px solid ${divider}`,
          }}
        >
          <Typography sx={headerSx}>Market</Typography>
          <Typography sx={{ ...headerSx, textAlign: "right" }}>Price</Typography>
          <Typography sx={{ ...headerSx, textAlign: "right" }}>24H %</Typography>
        </Box>

        <Box role="listbox" aria-label="Markets" sx={{ maxHeight: "18.5rem", overflowY: "auto", py: "0.375rem" }}>
          {filtered.length === 0 ? (
            <Box sx={{ px: "1rem", py: "1.25rem", textAlign: "center" }}>
              <Typography sx={{ fontSize: "0.8125rem", color: muted }}>
                {marketsLoading && rows.length === 0 ? "Loading markets…" : "No markets found"}
              </Typography>
            </Box>
          ) : (
            filtered.map((m) => {
              const active = m.id === currentId;
              const code = m.symbol.split("/")[0] || m.symbol;
              const change = m.changePct;
              const positive = (change ?? 0) >= 0;
              const price = m.price != null && Number.isFinite(m.price) && m.price > 0 ? `$${fmtPx(m.price)}` : "—";
              const changeText = change != null && Number.isFinite(change) ? `${change > 0 ? "+" : ""}${change.toFixed(2)}%` : "—";
              return (
                <ButtonBase
                  key={m.id}
                  role="option"
                  aria-selected={active}
                  onClick={() => {
                    if (!active) onSelect(m.id);
                    setAnchorEl(null);
                  }}
                  sx={{
                    position: "relative",
                    width: "100%",
                    display: "grid",
                    gridTemplateColumns: COLUMNS,
                    alignItems: "center",
                    gap: "0.75rem",
                    px: "1rem",
                    py: "0.75rem",
                    textAlign: "left",
                    backgroundColor: active ? (dark ? "rgba(255,255,255,0.045)" : theme.palette.surfaceBg.softInset) : "transparent",
                    "&::before": active
                      ? {
                          content: '""',
                          position: "absolute",
                          left: 0,
                          top: "0.375rem",
                          bottom: "0.375rem",
                          width: "0.1875rem",
                          borderRadius: "0 2px 2px 0",
                          backgroundColor: theme.palette.green.main,
                        }
                      : undefined,
                    "&:hover": { backgroundColor: dark ? "rgba(255,255,255,0.05)" : theme.palette.surfaceBg.softInset },
                  }}
                >
                  <Box sx={{ display: "flex", alignItems: "center", gap: "0.625rem", minWidth: 0 }}>
                    <TokenLogo code={code} size="1.75rem" />
                    <Typography noWrap sx={{ fontSize: "0.9375rem", fontWeight: 600, color: "common.black", lineHeight: 1.2 }}>
                      {m.symbol}
                    </Typography>
                  </Box>
                  <Typography
                    sx={{
                      fontSize: "0.9375rem",
                      fontWeight: 600,
                      color: "common.black",
                      textAlign: "right",
                      fontVariantNumeric: "tabular-nums",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {price}
                  </Typography>
                  <Typography
                    sx={{
                      fontSize: "0.9375rem",
                      fontWeight: 600,
                      color: change == null || !Number.isFinite(change) ? muted : positive ? theme.palette.green.main : theme.palette.error.main,
                      textAlign: "right",
                      fontVariantNumeric: "tabular-nums",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {changeText}
                  </Typography>
                </ButtonBase>
              );
            })
          )}
        </Box>
      </Popover>
    </>
  );
}
