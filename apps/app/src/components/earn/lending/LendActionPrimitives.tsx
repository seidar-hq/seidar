"use client";

import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Collapse from "@mui/material/Collapse";
import Typography from "@mui/material/Typography";
import { styled } from "@mui/material/styles";
import KeyboardArrowDownRoundedIcon from "@mui/icons-material/KeyboardArrowDownRounded";
import { DetailRows, type DetailRow } from "../ActionCard";

export const GREEN = "#37AE7F";
export const ORANGE = "#D48655";
export const RED = "#E85B5B";
export const BLUE = "#75A5FF";

export const InputPanel = styled(Box)(({ theme }) => {
  const dark = theme.palette.mode === "dark";
  return {
    display: "flex",
    flexDirection: "column",
    gap: "0.625rem",
    width: "100%",
    padding: "1rem",
    borderRadius: "18px",
    backgroundColor: dark ? theme.palette.surfaceBg.softInset : theme.palette.grey[400],
    border: `1px solid ${dark ? theme.palette.surfaceBg.softInsetStrong : theme.palette.border.main600}`,
  };
});

export const SpaceRow = styled(Box)({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  width: "100%",
  gap: "0.5rem",
});

export const TokenPill = styled(ButtonBase)(({ theme }) => ({
  display: "inline-flex",
  alignItems: "center",
  gap: "0.45rem",
  flexShrink: 0,
  height: "2.4375rem",
  padding: "0.21875rem 0.625rem 0.21875rem 0.25rem",
  borderRadius: "6.25rem",
  backgroundColor: theme.palette.overlay.white08,
  border: `0.0625rem solid ${theme.palette.grey[300]}`,
  transition: "background-color 140ms ease",
  "&:hover": { backgroundColor: theme.palette.overlay.white20 },
  "&.Mui-disabled": { color: "inherit", opacity: 1 },
}));

export function WalletGlyph() {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ display: "block", flexShrink: 0 }}
    >
      <path d="M18 4.5H5.5a2 2 0 0 0 0 4h13a2.5 2.5 0 0 1 2.5 2.5v6.5a2.5 2.5 0 0 1-2.5 2.5H6a2.5 2.5 0 0 1-2.5-2.5V6.5" />
      <circle cx="16.75" cy="14" r="1.4" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function CollapsibleDetails({
  open,
  onToggle,
  summary,
  rows,
  extra,
}: {
  open: boolean;
  onToggle: () => void;
  summary?: string;
  rows: DetailRow[];
  extra?: React.ReactNode;
}) {
  return (
    <Box sx={{ display: "flex", flexDirection: "column" }}>
      <ButtonBase
        type="button"
        onClick={onToggle}
        sx={{
          width: "100%",
          justifyContent: "space-between",
          py: "0.25rem",
        }}
      >
        <Typography variant="subtitle3" color="common.black">
          Details
        </Typography>
        <Box sx={{ display: "flex", alignItems: "center", gap: "0.25rem" }}>
          {summary && (
            <Typography variant="subtitle3" color="grey.200" sx={{ fontVariantNumeric: "tabular-nums" }}>
              {summary}
            </Typography>
          )}
          <KeyboardArrowDownRoundedIcon
            sx={{
              fontSize: "1.125rem",
              color: "grey.200",
              transform: open ? "rotate(180deg)" : "none",
              transition: "transform .2s",
            }}
          />
        </Box>
      </ButtonBase>
      <Collapse in={open}>
        <Box sx={{ pt: "0.625rem", display: "flex", flexDirection: "column", gap: "8px" }}>
          <DetailRows rows={rows} />
          {extra}
        </Box>
      </Collapse>
    </Box>
  );
}
