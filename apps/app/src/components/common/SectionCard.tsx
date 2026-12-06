import { forwardRef } from "react";
import Box from "@mui/material/Box";
import Grid, { type GridProps } from "@mui/material/Grid";
import { styled } from "@mui/material/styles";

/** Portals-style sticky rounded top-border cap: sits inside a `.seidar-card` container and pins the
 *  card's top border under the fixed header while interior content scrolls underneath. */
export function StickyCardCap() {
  return (
    <>
      <span aria-hidden="true" className="seidar-sticky-sentinel" />
      <span aria-hidden="true" className="seidar-sticky-cap-track">
        <span className="seidar-sticky-cap">
          <span className="seidar-sticky-cap-blur" />
          <span className="seidar-sticky-cap-frame" />
        </span>
      </span>
    </>
  );
}

// Shared card shells used by the dashboard widgets.

const SectionCardRoot = styled(Grid)(({ theme }) => ({
  width: "100%",
  backgroundColor: theme.palette.surfaceBg.section,
  border: `0.0625rem solid ${theme.palette.border.main1000}`,
  borderRadius: "1.5rem",
  padding: "1rem",
  display: "flex",
  flexDirection: "column",
  gap: "1rem",
}));

export const SectionCard = forwardRef<HTMLDivElement, GridProps>(function SectionCard(
  { className, children, ...props },
  ref,
) {
  return (
    <SectionCardRoot ref={ref} className={className ? `seidar-card ${className}` : "seidar-card"} {...props}>
      <StickyCardCap />
      {children}
    </SectionCardRoot>
  );
});

export const InsetCard = styled(Box)(({ theme }) => {
  const dark = theme.palette.mode === "dark";
  return {
    backgroundColor: theme.palette.surfaceBg.softInset,
    border: `0.0625rem solid ${dark ? theme.palette.surfaceBg.softInsetStrong : theme.palette.border.main1000}`,
    padding: "1rem",
    borderRadius: dark ? "1.125rem" : "0.75rem",
    ...(dark && { display: "flex", flexDirection: "column", gap: "1rem" }),
  };
});

export const SectionHeaderRow = styled(Box)(({ theme }) => ({
  display: "flex",
  flexDirection: "row",
  justifyContent: "space-between",
  alignItems: "center",
  marginBottom: "0.5rem",
  gap: 0,
  [theme.breakpoints.down("sm")]: { flexDirection: "column", alignItems: "flex-start", gap: "0.75rem" },
}));

export const SectionHeaderLeft = styled(Box)(({ theme }) => ({
  display: "flex",
  alignItems: "center",
  gap: "1rem",
  flexWrap: "wrap",
  [theme.breakpoints.down("sm")]: { gap: "0.5rem" },
}));

export const VerticalRule = styled(Box)(({ theme }) => ({
  height: "1.5rem",
  width: "0.0625rem",
  backgroundColor: theme.palette.divider,
  [theme.breakpoints.down("sm")]: { display: "none" },
}));

// KPI blocks ("All Portfolios" on the wallets page).
export const KpiSection = styled(Box)({ width: "100%", display: "flex", flexDirection: "column", gap: "1rem" });
export const KpiHeader = styled(Box)({ display: "flex", alignItems: "center", paddingLeft: "0.25rem" });

export const KpiCard = styled(Grid)(({ theme }) => {
  const dark = theme.palette.mode === "dark";
  return {
    backgroundColor: theme.palette.surfaceBg.softInset,
    border: `0.0625rem solid ${dark ? theme.palette.surfaceBg.softInsetStrong : theme.palette.border.main1000}`,
    height: "8.875rem",
    padding: "1rem",
    borderRadius: dark ? "1.125rem" : "0.75rem",
    display: "flex",
    flexDirection: "column",
    justifyContent: "space-between",
    gap: "1rem",
    overflow: "hidden",
  };
});

export const KpiTop = styled(Box)({
  display: "flex",
  flexDirection: "column",
  alignItems: "flex-start",
  gap: "0.375rem",
  width: "100%",
});
export const KpiValueRow = styled(Box)({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  width: "100%",
  gap: "0.5rem",
});
export const KpiFooterRow = styled(Box)({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  width: "100%",
  paddingTop: "0.5rem",
});

// Plain bordered card (dashboard wallet table, etc.).
const PlainCardRoot = styled(Grid)(({ theme }) => ({
  backgroundColor: theme.palette.surfaceBg.section,
  border: `0.0625rem solid ${theme.palette.border.main1000}`,
  borderRadius: "1.5rem",
}));

export const PlainCard = forwardRef<HTMLDivElement, GridProps>(function PlainCard(
  { className, children, ...props },
  ref,
) {
  return (
    <PlainCardRoot ref={ref} className={className ? `seidar-card ${className}` : "seidar-card"} {...props}>
      <StickyCardCap />
      {children}
    </PlainCardRoot>
  );
});

// Hairline border for the dashboard's portfolio cards (solid; it used to fade out towards the bottom).
export const fadedBorder = (theme: import("@mui/material/styles").Theme) => ({
  position: "relative" as const,
  border: `0.0625rem solid ${theme.palette.border.main1000}`,
});
