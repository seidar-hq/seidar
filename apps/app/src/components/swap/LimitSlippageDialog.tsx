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

/** Shared inline slippage button: `Max slippage 0.5%`, with dotted underline on the value. */
export function SlippageInlineTrigger({
  value,
  onClick,
  size = "sm",
  showValue = true,
}: {
  value: string;
  onClick: () => void;
  size?: "sm" | "md";
  showValue?: boolean;
}) {
  const fontSize = size === "md" ? "0.875rem" : "0.75rem";
  const label = `${value || "0.5"}%`;
  return (
    <ButtonBase
      onClick={onClick}
      aria-label="Edit slippage tolerance"
      sx={{
        display: "inline-flex",
        alignItems: "center",
        gap: "0.35rem",
        fontSize,
        fontWeight: 500,
        color: "grey.200",
        transition: "color 140ms ease",
        "&:hover": { color: "common.black" },
      }}
    >
      <Box component="span">Max slippage</Box>
      {showValue && (
        <Box
          component="span"
          sx={{
            color: "common.black",
            fontWeight: 600,
            borderBottom: "1px dotted currentColor",
            lineHeight: 1.2,
            pb: "1px",
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {label}
        </Box>
      )}
    </ButtonBase>
  );
}

type Props = {
  open: boolean;
  onClose: () => void;
  value: string;
  variant?: "limit" | "market";
  onChange: (val: string) => void;
};

export default function LimitSlippageDialog({
  open,
  onClose,
  value,
  variant = "limit",
  onChange,
}: Props) {
  const parsed = Number(value);
  const numericSlip = Number.isFinite(parsed) && parsed > 0 ? Math.min(50, parsed) : 0.5;
  const slipDisplay = `${Number(numericSlip.toFixed(2))}%`;
  const isPreset = PRESETS.includes(value as (typeof PRESETS)[number]);
  const isCustomEntered = !isPreset && value.length > 0;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      sx={{ "& .MuiBackdrop-root": { backgroundColor: "rgba(0, 0, 0, 0.55)" } }}
      PaperProps={{
        sx: (t) => ({
          width: "100%",
          maxWidth: "26rem",
          p: "1.5rem",
          borderRadius: "24px",
          backgroundColor: t.palette.mode === "dark" ? "#0F0F0F" : t.palette.surfaceBg.section,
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

      {/* Max Slippage label + single selection bar (presets + custom) */}
      <Box sx={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
        <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.375rem" }}>
          <Typography sx={{ fontSize: "0.875rem", fontWeight: 600, color: "grey.200" }}>
            Max Slippage
          </Typography>
          <Tooltip
            title={
              variant === "market"
                ? "Your swap reverts if the execution price moves against you by more than this percentage."
                : "Maximum price drop below your trigger price allowed when filling your order on-chain."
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
            backgroundColor: t.palette.mode === "dark" ? "#171717" : t.palette.grey[400],
            border: `0.0625rem solid ${t.palette.mode === "dark" ? "rgba(255, 255, 255, 0.08)" : t.palette.border.main1000}`,
          })}
        >
          {PRESETS.map((p) => {
            const active = value === p;
            return (
              <ButtonBase
                key={p}
                onClick={() => onChange(p)}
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
              flex: 1.25,
              minWidth: "5.25rem",
              display: "flex",
              alignItems: "center",
              justifyContent: "flex-end",
              gap: "0.2rem",
              px: "0.75rem",
              py: "0.3125rem",
              borderRadius: "999rem",
              backgroundColor: isCustomEntered
                ? "rgba(74, 222, 128, 0.12)"
                : t.palette.mode === "dark"
                  ? "#202020"
                  : t.palette.background.paper,
              border: isCustomEntered
                ? "0.0625rem solid rgba(74, 222, 128, 0.35)"
                : `0.0625rem solid ${t.palette.mode === "dark" ? "rgba(255, 255, 255, 0.08)" : t.palette.border.main1000}`,
            })}
          >
            <InputBase
              placeholder="Custom"
              value={isPreset ? "" : value}
              inputProps={{ inputMode: "decimal", "aria-label": "Custom slippage percentage" }}
              onChange={(e) => {
                const v = e.target.value;
                if (/^\d*\.?\d{0,2}$/.test(v) && Number(v || 0) <= 50) {
                  onChange(v);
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
          {variant === "market"
            ? `Your swap reverts if execution drops more than ${slipDisplay} below quote.`
            : `Allows fills up to ${slipDisplay} below your trigger price.`}
        </Typography>
      </Box>
    </Dialog>
  );
}
