"use client";

import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Dialog from "@mui/material/Dialog";
import IconButton from "@mui/material/IconButton";
import InputBase from "@mui/material/InputBase";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import { MODAL } from "@/components/common/GlassDialog";

const PRESETS = ["0", "1", "5"] as const;

export function SlippagePersonIcon({ size = 14 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      style={{ display: "block", flexShrink: 0 }}
    >
      <circle cx="14.5" cy="4.2" r="2.2" />
      <path d="M12.9 7.4c-.7-.3-1.6-.2-2.2.3L7.8 10.2c-.5.4-.5 1.1-.1 1.6.4.5 1.1.5 1.6.1l2.1-1.8-.9 3.6-2.9 2.9c-.4.4-.4 1.1 0 1.6.4.4 1.1.4 1.6 0l3.3-3.3c.2-.2.3-.4.4-.7l.3-1.2 2.2 2.4c.4.5 1.1.5 1.6.1.5-.4.5-1.1.1-1.6l-3.1-3.4.6-2.3 1.5 1.3c.5.4 1.2.3 1.6-.1.4-.5.3-1.2-.1-1.6l-2.8-2.4c-.2-.2-.5-.4-.9-.5z" />
      <path d="M4 20.5h16a1 1 0 1 0 0-2H4a1 1 0 1 0 0 2z" opacity="0.55" />
    </svg>
  );
}

type Props = {
  open: boolean;
  onClose: () => void;
  mode: "auto" | "custom";
  customValue: string;
  autoPct: number;
  onSelectAuto: () => void;
  onSelectCustom: (val: string) => void;
};

export default function LimitSlippageDialog({
  open,
  onClose,
  mode,
  customValue,
  autoPct,
  onSelectAuto,
  onSelectCustom,
}: Props) {
  const numericSlip = mode === "auto" ? autoPct : Math.min(50, Math.max(0, Number(customValue) || 0));
  const exampleTrigger = 100;
  const exampleWorst = Math.max(0, exampleTrigger * (1 - numericSlip / 100));
  const worstLabel = Number.isInteger(exampleWorst) ? `$${exampleWorst}` : `$${exampleWorst.toFixed(2)}`;
  const slipDisplay = Number.isInteger(numericSlip) ? `${numericSlip}%` : `${numericSlip.toFixed(1)}%`;

  // Band height in the visual guide scales gently with slippage (14px at 0%, up to 44px at 10%+)
  const bandHeight = Math.round(12 + Math.min(numericSlip, 12) * 2.6);
  const triggerY = 44;
  const worstY = triggerY + bandHeight;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      PaperProps={{
        sx: {
          ...MODAL,
          width: "100%",
          maxWidth: "27.5rem",
          p: "1.25rem",
          borderRadius: "1.5rem",
          display: "flex",
          flexDirection: "column",
          gap: "1rem",
        },
      }}
    >
      {/* Header */}
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.75rem" }}>
        <Typography sx={{ fontSize: "1.0625rem", fontWeight: 700, color: "common.black" }}>
          Edit Slippage Tolerance
        </Typography>
        <IconButton
          size="small"
          onClick={onClose}
          aria-label="Close slippage settings"
          sx={{ color: "grey.200", "&:hover": { color: "common.black" } }}
        >
          <CloseRoundedIcon fontSize="small" />
        </IconButton>
      </Box>

      {/* Max Slippage label + segmented bar */}
      <Box sx={{ display: "flex", flexDirection: "column", gap: "0.625rem" }}>
        <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.35rem" }}>
          <Typography sx={{ fontSize: "0.8125rem", fontWeight: 600, color: "grey.200" }}>
            Max Slippage
          </Typography>
          <Tooltip
            title="Maximum price drop below your trigger price that the keeper is allowed to accept when filling your order on-chain."
            arrow
            placement="top"
          >
            <InfoOutlinedIcon sx={{ fontSize: "0.9375rem", color: "grey.200", cursor: "help" }} />
          </Tooltip>
        </Box>

        <Box
          sx={(t) => ({
            display: "flex",
            alignItems: "center",
            gap: "0.25rem",
            p: "0.25rem",
            borderRadius: "999rem",
            backgroundColor: t.palette.mode === "dark" ? "rgba(255,255,255,0.04)" : t.palette.grey[400],
            border: `0.0625rem solid ${t.palette.overlay.white08}`,
          })}
        >
          <ButtonBase
            onClick={onSelectAuto}
            sx={(t) => ({
              px: "0.875rem",
              py: "0.375rem",
              borderRadius: "999rem",
              fontSize: "0.8125rem",
              fontWeight: 700,
              color: mode === "auto" ? "#4ADE80" : t.palette.grey[200],
              backgroundColor: mode === "auto" ? "rgba(74, 222, 128, 0.14)" : "transparent",
              transition: "all 140ms ease",
              "&:hover": { color: mode === "auto" ? "#4ADE80" : t.palette.common.black },
            })}
          >
            Auto
          </ButtonBase>

          {PRESETS.map((p) => {
            const active = mode === "custom" && customValue === p;
            return (
              <ButtonBase
                key={p}
                onClick={() => onSelectCustom(p)}
                sx={(t) => ({
                  px: "0.75rem",
                  py: "0.375rem",
                  borderRadius: "999rem",
                  fontSize: "0.8125rem",
                  fontWeight: active ? 700 : 600,
                  color: active ? "#4ADE80" : t.palette.grey[200],
                  backgroundColor: active ? "rgba(74, 222, 128, 0.14)" : "transparent",
                  transition: "all 140ms ease",
                  "&:hover": { color: active ? "#4ADE80" : t.palette.common.black },
                })}
              >
                {p}%
              </ButtonBase>
            );
          })}

          <Box
            sx={(t) => ({
              flex: 1,
              minWidth: "4.25rem",
              display: "flex",
              alignItems: "center",
              justifyContent: "flex-end",
              gap: "0.2rem",
              px: "0.625rem",
              py: "0.25rem",
              borderRadius: "999rem",
              backgroundColor:
                mode === "custom" && !PRESETS.includes(customValue as (typeof PRESETS)[number])
                  ? "rgba(74, 222, 128, 0.12)"
                  : t.palette.mode === "dark"
                    ? "rgba(255,255,255,0.05)"
                    : t.palette.background.paper,
              border:
                mode === "custom" && !PRESETS.includes(customValue as (typeof PRESETS)[number])
                  ? "0.0625rem solid rgba(74, 222, 128, 0.35)"
                  : `0.0625rem solid ${t.palette.overlay.white08}`,
            })}
          >
            <InputBase
              placeholder="0"
              value={mode === "custom" ? customValue : ""}
              inputProps={{ inputMode: "decimal", "aria-label": "Custom slippage percentage" }}
              onChange={(e) => {
                const v = e.target.value;
                if (/^\d*\.?\d{0,2}$/.test(v) && Number(v || 0) <= 50) {
                  onSelectCustom(v);
                }
              }}
              sx={{
                width: "100%",
                fontSize: "0.8125rem",
                fontWeight: 600,
                color: "common.black",
                fontVariantNumeric: "tabular-nums",
                "& input": { p: 0, textAlign: "right" },
              }}
            />
            <Typography sx={{ fontSize: "0.8125rem", fontWeight: 600, color: "grey.200" }}>%</Typography>
          </Box>
        </Box>

        <Typography sx={{ fontSize: "0.75rem", color: "grey.200", lineHeight: 1.45 }}>
          {mode === "auto"
            ? `Auto Slippage: ${slipDisplay} is applied automatically for this order type so the keeper can fill reliably without over-slipping.`
            : `Custom Slippage: The on-chain guard allows fills up to ${slipDisplay} below your trigger price.`}
        </Typography>
      </Box>

      {/* LO Slippage Visual Guide */}
      <Box
        sx={(t) => ({
          p: "1rem",
          borderRadius: "1.125rem",
          backgroundColor: t.palette.mode === "dark" ? "rgba(255,255,255,0.035)" : t.palette.grey[400],
          border: `0.0625rem solid ${t.palette.overlay.white08}`,
          display: "flex",
          flexDirection: "column",
          gap: "0.75rem",
        })}
      >
        <Typography sx={{ fontSize: "0.8125rem", fontWeight: 700, color: "common.black" }}>
          LO Slippage Visual Guide
        </Typography>

        <Box sx={{ width: "100%", overflow: "hidden" }}>
          <svg viewBox="0 0 380 148" width="100%" height="auto" style={{ display: "block" }}>
            <defs>
              <pattern id="seidarSlipHatch" width="8" height="8" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
                <line x1="0" y1="0" x2="0" y2="8" stroke="rgba(148, 163, 184, 0.22)" strokeWidth="2" />
              </pattern>
            </defs>

            {/* Hatched slippage zone */}
            <rect x="8" y={triggerY} width="364" height={bandHeight} fill="url(#seidarSlipHatch)" />
            <line x1="8" y1={triggerY} x2="372" y2={triggerY} stroke="rgba(148,163,184,0.35)" strokeDasharray="4 4" strokeWidth="1" />
            <line x1="8" y1={worstY} x2="372" y2={worstY} stroke="rgba(148,163,184,0.35)" strokeDasharray="4 4" strokeWidth="1" />

            {/* Market Price baseline */}
            <line x1="8" y1="112" x2="300" y2="112" stroke="rgba(148,163,184,0.32)" strokeWidth="1" />
            <text x="370" y="115" textAnchor="end" fill="#94A3B8" fontSize="10.5" fontWeight="500">
              Market Price
            </text>

            {/* Price curve before X */}
            <polyline
              points="16,134 62,92 92,112"
              fill="none"
              stroke="#94A3B8"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Projected path from X to Y */}
            <polyline
              points={`92,112 150,74 176,88 214,${triggerY} 234,${Math.max(16, triggerY - 16)}`}
              fill="none"
              stroke="#A3E635"
              strokeWidth="1.75"
              strokeDasharray="3.5 3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* X dot (Current Price) */}
            <circle cx="92" cy="112" r="4.5" fill="#E2E8F0" />
            <text x="92" y="131" textAnchor="middle" fill="#CBD5E1" fontSize="11" fontWeight="600">
              X
            </text>

            {/* Y dot (Trigger Price) */}
            <circle cx="214" cy={triggerY} r="4.5" fill="#A3E635" />
            <text x="214" y={triggerY + 17} textAnchor="middle" fill="#A3E635" fontSize="11" fontWeight="700">
              Y
            </text>

            {/* Left band label */}
            <text x="14" y={triggerY + Math.min(bandHeight / 2 + 4, bandHeight - 3)} fill="#CBD5E1" fontSize="10.5" fontWeight="600">
              SLIPPAGE: {slipDisplay}
            </text>

            {/* Right trigger & worst fill labels */}
            <text x="370" y={triggerY - 5} textAnchor="end" fill="#CBD5E1" fontSize="10" fontWeight="600">
              TRIGGER PRICE: $100
            </text>
            <text x="370" y={worstY + 13} textAnchor="end" fill="#A3E635" fontSize="10" fontWeight="700">
              WORST FILLED PRICE: {worstLabel}
            </text>
          </svg>
        </Box>

        {/* Legend */}
        <Box sx={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "1.25rem", flexWrap: "wrap" }}>
          <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.375rem" }}>
            <Box sx={{ width: 8, height: 8, borderRadius: "50%", bgcolor: "#E2E8F0" }} />
            <Typography sx={{ fontSize: "0.75rem", color: "common.black", fontWeight: 500 }}>
              X - Current Price
            </Typography>
          </Box>
          <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.375rem" }}>
            <Box sx={{ width: 8, height: 8, borderRadius: "50%", bgcolor: "#A3E635" }} />
            <Typography sx={{ fontSize: "0.75rem", color: "common.black", fontWeight: 500 }}>
              Y - Trigger Price
            </Typography>
          </Box>
        </Box>

        <Typography sx={{ fontSize: "0.75rem", color: "grey.200", lineHeight: 1.45 }}>
          For strategies like Stop Loss or Take Profit, higher slippage increases chance of fill.
        </Typography>
      </Box>
    </Dialog>
  );
}
