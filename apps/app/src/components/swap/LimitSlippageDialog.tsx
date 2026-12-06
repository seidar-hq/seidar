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

const PRESETS = ["0.1", "0.5", "1"] as const;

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

/** Shared inline slippage button: `[icon] Slippage Auto` (or custom %), with dotted underline on the value. */
export function SlippageInlineTrigger({
  mode,
  customValue,
  onClick,
  size = "sm",
}: {
  mode: "auto" | "custom";
  customValue: string;
  onClick: () => void;
  size?: "sm" | "md";
}) {
  const fontSize = size === "md" ? "0.875rem" : "0.75rem";
  const iconSize = size === "md" ? 15 : 13;
  const label = mode === "auto" ? "Auto" : `${customValue || "0.5"}%`;
  return (
    <ButtonBase
      onClick={onClick}
      aria-label="Edit slippage tolerance"
      sx={{
        display: "inline-flex",
        alignItems: "center",
        gap: "0.3rem",
        fontSize,
        fontWeight: 500,
        color: "grey.200",
        transition: "color 140ms ease",
        "&:hover": { color: "common.black" },
      }}
    >
      <SlippagePersonIcon size={iconSize} />
      <Box component="span">Slippage</Box>
      <Box
        component="span"
        sx={{
          color: "common.black",
          fontWeight: 600,
          borderBottom: "1px dotted currentColor",
          lineHeight: 1.2,
          pb: "1px",
        }}
      >
        {label}
      </Box>
    </ButtonBase>
  );
}

type Props = {
  open: boolean;
  onClose: () => void;
  mode: "auto" | "custom";
  customValue: string;
  autoPct: number;
  variant?: "limit" | "market";
  onSelectAuto: () => void;
  onSelectCustom: (val: string) => void;
};

export default function LimitSlippageDialog({
  open,
  onClose,
  mode,
  customValue,
  autoPct,
  variant = "limit",
  onSelectAuto,
  onSelectCustom,
}: Props) {
  const safeAuto = Math.max(0.1, Number.isFinite(autoPct) ? autoPct : 0.5);
  const parsedCustom = Number(customValue);
  const numericSlip =
    mode === "auto"
      ? safeAuto
      : Number.isFinite(parsedCustom) && parsedCustom > 0
        ? Math.min(50, parsedCustom)
        : safeAuto;

  const exampleTrigger = 100;
  const exampleWorst = Math.max(0, exampleTrigger * (1 - numericSlip / 100));
  const worstLabel = Number.isInteger(exampleWorst) ? `$${exampleWorst}` : `$${exampleWorst.toFixed(2)}`;
  const slipDisplay = `${Number(numericSlip.toFixed(2))}%`;

  const bandHeight = Math.round(18 + Math.min(numericSlip, 10) * 2.6);
  const triggerY = 44;
  const worstY = triggerY + bandHeight;

  const isCustomEntered = mode === "custom" && !PRESETS.includes(customValue as (typeof PRESETS)[number]);

  return (
    <Dialog
      open={open}
      onClose={onClose}
      sx={{ "& .MuiBackdrop-root": { backgroundColor: "rgba(0, 0, 0, 0.55)" } }}
      PaperProps={{
        sx: (t) => ({
          width: "100%",
          maxWidth: "28.5rem",
          p: "1.5rem",
          borderRadius: "1.5rem",
          backgroundColor: t.palette.mode === "dark" ? "#11100E" : t.palette.surfaceBg.section,
          backgroundImage: "none",
          border: `0.0625rem solid ${t.palette.mode === "dark" ? "rgba(255, 255, 255, 0.10)" : t.palette.border.main1000}`,
          boxShadow: "0 1.25rem 3.5rem rgba(0, 0, 0, 0.55)",
          display: "flex",
          flexDirection: "column",
          gap: "1.25rem",
          color: t.palette.common.black,
        }),
      }}
    >
      {/* Header */}
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.75rem" }}>
        <Typography sx={{ fontSize: "1.125rem", fontWeight: 700, color: "common.black" }}>
          Edit Slippage Tolerance
        </Typography>
        <IconButton
          size="small"
          onClick={onClose}
          aria-label="Close slippage settings"
          sx={{
            color: "grey.200",
            "&:hover": { color: "common.black", backgroundColor: "rgba(255, 255, 255, 0.06)" },
          }}
        >
          <CloseRoundedIcon fontSize="small" />
        </IconButton>
      </Box>

      {/* Max Slippage label + segmented bar */}
      <Box sx={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
        <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.375rem" }}>
          <Typography sx={{ fontSize: "0.875rem", fontWeight: 600, color: "grey.200" }}>
            Max Slippage
          </Typography>
          <Tooltip
            title={
              variant === "market"
                ? "Your swap reverts if the execution price moves against you by more than this percentage."
                : "Maximum price drop below your trigger price that the keeper is allowed to accept when filling your order on-chain."
            }
            arrow
            placement="top"
          >
            <InfoOutlinedIcon sx={{ fontSize: "1rem", color: "grey.200", cursor: "help" }} />
          </Tooltip>
        </Box>

        <Box
          sx={(t) => ({
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "0.25rem",
            p: "0.25rem",
            borderRadius: "999rem",
            backgroundColor: t.palette.mode === "dark" ? "#191815" : t.palette.grey[400],
            border: `0.0625rem solid ${t.palette.mode === "dark" ? "rgba(255, 255, 255, 0.08)" : t.palette.border.main1000}`,
          })}
        >
          <ButtonBase
            onClick={onSelectAuto}
            sx={(t) => ({
              flex: 1,
              py: "0.4375rem",
              px: "0.75rem",
              borderRadius: "999rem",
              fontSize: "0.875rem",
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
                  flex: 1,
                  py: "0.4375rem",
                  px: "0.625rem",
                  borderRadius: "999rem",
                  fontSize: "0.875rem",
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
              width: "4.5rem",
              flexShrink: 0,
              display: "flex",
              alignItems: "center",
              justifyContent: "flex-end",
              gap: "0.2rem",
              px: "0.625rem",
              py: "0.3125rem",
              borderRadius: "999rem",
              backgroundColor: isCustomEntered
                ? "rgba(74, 222, 128, 0.12)"
                : t.palette.mode === "dark"
                  ? "#22201C"
                  : t.palette.background.paper,
              border: isCustomEntered
                ? "0.0625rem solid rgba(74, 222, 128, 0.35)"
                : `0.0625rem solid ${t.palette.mode === "dark" ? "rgba(255, 255, 255, 0.08)" : t.palette.border.main1000}`,
            })}
          >
            <InputBase
              placeholder="0.5"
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
                fontSize: "0.875rem",
                fontWeight: 600,
                color: "common.black",
                fontVariantNumeric: "tabular-nums",
                "& input": { p: 0, textAlign: "right" },
                "& input::placeholder": { color: "grey.200", opacity: 0.7 },
              }}
            />
            <Typography sx={{ fontSize: "0.875rem", fontWeight: 600, color: "grey.200" }}>%</Typography>
          </Box>
        </Box>

        <Typography sx={{ fontSize: "0.8125rem", color: "grey.200", lineHeight: 1.5 }}>
          {mode === "auto"
            ? variant === "market"
              ? `Auto Slippage: ${slipDisplay} is applied based on pair type and current route depth.`
              : `Auto Slippage: ${slipDisplay} is applied automatically so the keeper can fill reliably without over-slipping.`
            : variant === "market"
              ? `Custom Slippage: Your swap will revert if output drops more than ${slipDisplay} below quote.`
              : `Custom Slippage: The on-chain guard allows fills up to ${slipDisplay} below your trigger price.`}
        </Typography>
      </Box>

      {/* Slippage Visual Guide */}
      <Box
        sx={(t) => ({
          p: "1.125rem",
          borderRadius: "1.125rem",
          backgroundColor: t.palette.mode === "dark" ? "#191815" : t.palette.grey[400],
          border: `0.0625rem solid ${t.palette.mode === "dark" ? "rgba(255, 255, 255, 0.08)" : t.palette.border.main1000}`,
          display: "flex",
          flexDirection: "column",
          gap: "0.875rem",
        })}
      >
        <Typography sx={{ fontSize: "0.9375rem", fontWeight: 700, color: "common.black" }}>
          {variant === "market" ? "Slippage Visual Guide" : "LO Slippage Visual Guide"}
        </Typography>

        <Box sx={{ width: "100%", overflow: "hidden" }}>
          <svg viewBox="0 0 380 156" width="100%" height="auto" style={{ display: "block" }}>
            <defs>
              <pattern id="seidarSlipHatch" width="8" height="8" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
                <line x1="0" y1="0" x2="0" y2="8" stroke="rgba(255, 255, 255, 0.14)" strokeWidth="2" />
              </pattern>
            </defs>

            {/* Hatched slippage zone */}
            <rect x="8" y={triggerY} width="364" height={bandHeight} fill="url(#seidarSlipHatch)" />
            <line x1="8" y1={triggerY} x2="372" y2={triggerY} stroke="rgba(255,255,255,0.28)" strokeDasharray="4 4" strokeWidth="1" />
            <line x1="8" y1={worstY} x2="372" y2={worstY} stroke="rgba(255,255,255,0.28)" strokeDasharray="4 4" strokeWidth="1" />

            {/* Market Price baseline */}
            <line x1="8" y1="118" x2="288" y2="118" stroke="rgba(255,255,255,0.22)" strokeWidth="1" />
            <text x="370" y="122" textAnchor="end" fill="#A1A1AA" fontSize="12" fontWeight="500">
              Market Price
            </text>

            {/* Price curve before X */}
            <polyline
              points="16,142 62,98 92,118"
              fill="none"
              stroke="#A1A1AA"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Projected path from X to Y */}
            <polyline
              points={`92,118 150,78 176,92 214,${triggerY} 234,${Math.max(16, triggerY - 16)}`}
              fill="none"
              stroke="#4ADE80"
              strokeWidth="2"
              strokeDasharray="4 3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* X dot (Current Price) */}
            <circle cx="92" cy="118" r="5" fill="#F4F4F5" />
            <text x="92" y="139" textAnchor="middle" fill="#E4E4E7" fontSize="12.5" fontWeight="600">
              X
            </text>

            {/* Y dot (Trigger / Quoted Price) */}
            <circle cx="214" cy={triggerY} r="5" fill="#4ADE80" />
            <text x="214" y={triggerY + 19} textAnchor="middle" fill="#4ADE80" fontSize="12.5" fontWeight="700">
              Y
            </text>

            {/* Left band label */}
            <text x="14" y={triggerY + Math.min(bandHeight / 2 + 4, bandHeight - 4)} fill="#E4E4E7" fontSize="12" fontWeight="600">
              SLIPPAGE: {slipDisplay}
            </text>

            {/* Right trigger & worst fill labels */}
            <text x="370" y={triggerY - 7} textAnchor="end" fill="#E4E4E7" fontSize="11.5" fontWeight="600">
              {variant === "market" ? "QUOTED PRICE: $100" : "TRIGGER PRICE: $100"}
            </text>
            <text x="370" y={worstY + 15} textAnchor="end" fill="#4ADE80" fontSize="11.5" fontWeight="700">
              WORST FILLED PRICE: {worstLabel}
            </text>
          </svg>
        </Box>

        {/* Legend */}
        <Box sx={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "1.5rem", flexWrap: "wrap" }}>
          <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.4375rem" }}>
            <Box sx={{ width: 9, height: 9, borderRadius: "50%", bgcolor: "#F4F4F5" }} />
            <Typography sx={{ fontSize: "0.8125rem", color: "common.black", fontWeight: 500 }}>
              X - Current Price
            </Typography>
          </Box>
          <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.4375rem" }}>
            <Box sx={{ width: 9, height: 9, borderRadius: "50%", bgcolor: "#4ADE80" }} />
            <Typography sx={{ fontSize: "0.8125rem", color: "common.black", fontWeight: 500 }}>
              {variant === "market" ? "Y - Execution Price" : "Y - Trigger Price"}
            </Typography>
          </Box>
        </Box>

        <Typography sx={{ fontSize: "0.8125rem", color: "grey.200", lineHeight: 1.5 }}>
          {variant === "market"
            ? "For volatile tokens or deeper routes, slightly higher slippage reduces the chance of a reverted swap."
            : "For strategies like Stop Loss or Take Profit, higher slippage increases chance of fill."}
        </Typography>
      </Box>
    </Dialog>
  );
}
