"use client";

import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import { useTheme, type Theme } from "@mui/material/styles";

export type Period<T extends string = string> = { value: T; label: string };

const buttonSx = (theme: Theme, active: boolean, variant: "accent" | "neutral") => {
  const dark = theme.palette.mode === "dark";
  if (variant === "neutral") {
    return {
      minWidth: "fit-content",
      width: "1.75rem",
      height: "1.75rem",
      padding: "0.25rem 0.5rem",
      borderRadius: "6.25rem",
      fontWeight: active ? 600 : 400,
      fontSize: "0.75rem",
      textTransform: "none",
      minHeight: "auto",
      backgroundColor: active ? (dark ? "rgba(255,255,255,0.09)" : theme.palette.grey[200]) : "transparent",
      color: active ? (dark ? "#FAFAFA" : theme.palette.common.black) : dark ? "#8A8A8A" : theme.palette.grey[600],
      borderTop: "none",
      borderBottom: "none",
      boxShadow: "none",
      "&:hover": {
        backgroundColor: active ? (dark ? "rgba(255,255,255,0.12)" : theme.palette.grey[200]) : dark ? "rgba(255,255,255,0.05)" : theme.palette.grey[100],
        color: dark ? "#FAFAFA" : theme.palette.common.black,
        boxShadow: "none",
      },
    } as const;
  }
  return {
    minWidth: "fit-content",
    width: "1.75rem",
    height: "1.75rem",
    padding: "0.25rem 0.5rem",
    borderRadius: "6.25rem",
    fontWeight: 400,
    fontSize: "0.75rem",
    textTransform: "none",
    minHeight: "auto",
    backgroundColor: active ? theme.palette.sidebar.primary : "transparent",
    color: dark ? theme.palette.common.black : active ? theme.palette.common.white : theme.palette.common.black,
    borderTop: dark ? "none" : `0.0625rem solid ${theme.palette.border.main1000}`,
    borderBottom: dark ? "none" : `0.0625rem solid ${theme.palette.border.main1000}`,
    boxShadow: "none",
    "&:hover": {
      backgroundColor: active ? theme.palette.sidebar.primary : dark ? theme.palette.sidebar.black100 : theme.palette.grey[100],
      boxShadow: "none",
    },
  } as const;
};

/** Row of pill buttons for choosing a chart period (1d, 7d, 30d …). */
export default function PeriodButtons<T extends string>({
  periods,
  value,
  onChange,
  noTopMargin = false,
  variant = "accent",
}: {
  periods: Period<T>[];
  value: T;
  onChange: (v: T) => void;
  noTopMargin?: boolean;
  variant?: "accent" | "neutral";
}) {
  const theme = useTheme();
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: noTopMargin ? "nowrap" : "wrap", mt: noTopMargin ? 0 : "0.5rem" }}>
      {periods.map((p) => (
        <Button key={p.value} disableElevation onClick={() => onChange(p.value)} sx={buttonSx(theme, value === p.value, variant)}>
          {p.label}
        </Button>
      ))}
    </Box>
  );
}
