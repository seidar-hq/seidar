"use client";

import { useEffect, useState } from "react";
import CallMadeRoundedIcon from "@mui/icons-material/CallMadeRounded";
import CallReceivedRoundedIcon from "@mui/icons-material/CallReceivedRounded";
import DownloadRoundedIcon from "@mui/icons-material/DownloadRounded";
import KeyboardArrowDownRoundedIcon from "@mui/icons-material/KeyboardArrowDownRounded";
import TrendingUpRoundedIcon from "@mui/icons-material/TrendingUpRounded";
import UploadRoundedIcon from "@mui/icons-material/UploadRounded";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import InputBase from "@mui/material/InputBase";
import SwipeableDrawer from "@mui/material/SwipeableDrawer";
import useMediaQuery from "@mui/material/useMediaQuery";
import Typography from "@mui/material/Typography";
import Tabs, { GHOST_VARIANT } from "@/components/common/Tabs";
import Shimmer from "@/components/common/Shimmer";
import TokenLogo from "@/components/common/TokenLogo";
import { formatAmount, formatUsd } from "@/lib/format";
import type { TokenRef } from "@/lib/tokens";

// Right-column action card on market / vault / pool pages:
// action tabs, an amount box with balance + USD, detail rows and one full-width button.
// Below DOCK_BELOW (where those pages stack into one column) the card leaves the page: a floating
// dock at the bottom of the screen has one button per action, and each opens the card in a
// bottom sheet on that action.

/** Same width at which the market and vault pages drop to one column. */
const DOCK_BELOW = "75rem";
const DOCK_MEDIA = `(max-width: ${DOCK_BELOW})`;

/** Content shown only inside the mobile sheet (e.g. a position summary that is off-screen there). */
export const sheetOnly = {
  [`@media (min-width: calc(${DOCK_BELOW} + 0.0625rem))`]: { display: "none" },
} as const;

const TAB_ICONS: Record<string, React.ElementType> = {
  supply: DownloadRoundedIcon,
  deposit: DownloadRoundedIcon,
  withdraw: UploadRoundedIcon,
  borrow: CallReceivedRoundedIcon,
  repay: CallMadeRoundedIcon,
  leverage: TrendingUpRoundedIcon,
};

export type ActionTab = { id: string; label: string; blocked?: string | null };
export type DetailRow = {
  label: string;
  value: React.ReactNode;
  color?: string;
};

/** Digits and one decimal point; a comma (phone keyboards in many locales) counts as the point. */
export const sanitizeAmount = (raw: string) => {
  const v = raw.replace(/,/g, ".").replace(/\s/g, "");
  // At most 12 whole digits (a trillion tokens): nothing real is larger, and longer input only breaks layouts.
  return /^\d{0,12}(\.\d*)?$/.test(v) ? v : null;
};

export function AmountBox({
  label,
  token,
  amount,
  onAmount,
  balance,
  balanceLabel = "Balance",
  balanceLoading = false,
  balanceNote,
  price,
  onMax,
  readOnly,
  onTokenClick,
}: {
  label: string;
  token: TokenRef;
  amount: string;
  onAmount?: (v: string) => void;
  balance: number | null;
  /** Shown in place of the balance (e.g. "Connect a wallet"). */
  balanceNote?: string;
  balanceLabel?: string;
  /** Balance still loading, or updating after a transaction: shimmer instead of a number. */
  balanceLoading?: boolean;
  price: number | null;
  onMax?: () => void;
  readOnly?: boolean;
  /** Makes the token chip a picker button (opens the caller's asset menu at that element). */
  onTokenClick?: (el: HTMLElement) => void;
}) {
  const n = Number(amount || 0);
  const over = balance != null && n > balance + 1e-12;
  return (
    <Box
      sx={{
        borderRadius: "1.5rem",
        border: (t) =>
          `0.0625rem solid ${over ? t.palette.error.main : t.palette.overlay.white08}`,
        backgroundColor: "overlay.white04",
        padding: "1rem",
        display: "flex",
        flexDirection: "column",
        gap: "0.75rem",
      }}
    >
      <Typography
        sx={{ fontSize: "0.8125rem", fontWeight: 500, color: "common.black" }}
      >
        {label}
      </Typography>
      <Box sx={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
        <InputBase
          placeholder="0.00"
          value={amount}
          readOnly={readOnly}
          onChange={(e) => {
            const v = sanitizeAmount(e.target.value);
            if (v != null) onAmount?.(v);
          }}
          inputProps={{ inputMode: "decimal", "aria-label": label }}
          sx={{
            flex: 1,
            minWidth: 0,
            fontSize: "1.75rem",
            fontWeight: 600,
            color: "common.black",
          }}
        />
        <ButtonBase
          disabled={!onTokenClick}
          onClick={(e) => onTokenClick?.(e.currentTarget)}
          aria-label={onTokenClick ? `Change asset (${token.code})` : undefined}
          sx={{
            display: "inline-flex",
            alignItems: "center",
            gap: "0.45rem",
            flexShrink: 0,
            pl: "0.3rem",
            pr: onTokenClick ? "0.625rem" : "0.75rem",
            py: "0.25rem",
            height: "2.375rem",
            borderRadius: "9999px",
            backgroundColor: "overlay.white08",
            border: (t) => `1px solid ${t.palette.grey[300]}`,
            transition: "background-color 140ms ease",
            "&:hover": onTokenClick
              ? { backgroundColor: "overlay.white20" }
              : {},
            "&.Mui-disabled": { color: "inherit", opacity: 1 },
          }}
        >
          <TokenLogo
            code={token.code}
            issuer={token.issuer}
            contract={token.contract}
            size="1.75rem"
          />
          <Typography
            sx={{
              fontSize: "0.9375rem",
              fontWeight: 600,
              color: "common.black",
            }}
          >
            {token.code}
          </Typography>
          {onTokenClick && (
            <KeyboardArrowDownRoundedIcon
              sx={{ fontSize: "1.125rem", color: "grey.200" }}
            />
          )}
        </ButtonBase>
      </Box>
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "0.5rem",
        }}
      >
        <ButtonBase
          disabled={!onMax || !balance || balanceLoading}
          onClick={onMax}
          sx={{
            height: "1.75rem",
            px: "0.75rem",
            borderRadius: "999rem",
            backgroundColor: "overlay.white08",
            fontSize: "0.75rem",
            color: over ? "error.main" : "grey.200",
          }}
        >
          {balanceNote ?? (
            <>
              {balanceLabel}:&nbsp;
              <Shimmer on={balanceLoading} width="3.5rem" height="0.875rem">
                {balance == null ? "N/A" : formatAmount(balance, 6)}
              </Shimmer>
              &nbsp;{token.code}
              {onMax && !!balance && !balanceLoading && (
                <Box
                  component="span"
                  sx={{ ml: "0.5rem", color: "primary.main", fontWeight: 600 }}
                >
                  MAX
                </Box>
              )}
            </>
          )}
        </ButtonBase>
        <Typography
          noWrap
          sx={{ minWidth: 0, fontSize: "0.8125rem", color: "grey.200" }}
        >
          {price != null ? `≈${formatUsd(n * price)}` : "No price"}
        </Typography>
      </Box>
    </Box>
  );
}

export function DetailRows({ rows }: { rows: DetailRow[] }) {
  if (!rows.length) return null;
  return (
    <Box
      sx={{
        display: "flex",
        flexDirection: "column",
        gap: "0.625rem",
        px: "0.25rem",
      }}
    >
      {rows.map((r) => (
        <Box
          key={r.label}
          sx={{ display: "flex", justifyContent: "space-between", gap: "1rem" }}
        >
          <Typography sx={{ fontSize: "0.8125rem", color: "grey.200" }}>
            {r.label}
          </Typography>
          <Typography
            sx={{
              fontSize: "0.8125rem",
              color: r.color ?? "common.black",
              textAlign: "right",
              whiteSpace: "nowrap",
            }}
          >
            {r.value}
          </Typography>
        </Box>
      ))}
    </Box>
  );
}

export default function ActionCard({
  tabs,
  active,
  onTab,
  children,
  cta,
  blocker,
  onSubmit,
  busy,
  openSignal,
  portalsStyle,
  footer,
}: {
  tabs: ActionTab[];
  active: string;
  onTab: (id: string) => void;
  children: React.ReactNode;
  cta: string;
  /** Reason the button is disabled (shown as its label). */
  blocker: string | null;
  onSubmit: () => void;
  busy?: boolean;
  /** Changing this number opens the phone sheet (e.g. a table row's Supply / Borrow button). */
  openSignal?: number;
  /** Portals-matched 24px obsidian card chrome (used by VaultDetail). */
  portalsStyle?: boolean;
  /** Optional content rendered below the primary button (e.g. collapsible Details). */
  footer?: React.ReactNode;
}) {
  const docked = useMediaQuery(DOCK_MEDIA, { noSsr: true });
  const [sheet, setSheet] = useState(false);
  useEffect(() => {
    if (openSignal && docked) setSheet(true);
    // Only a new signal opens the sheet.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openSignal]);
  // Keep the page's last lines clear of the dock.
  useEffect(() => {
    if (!docked) return;
    const prev = document.body.style.paddingBottom;
    document.body.style.paddingBottom = "6rem";
    return () => {
      document.body.style.paddingBottom = prev;
    };
  }, [docked]);
  useEffect(() => {
    if (!docked) setSheet(false);
  }, [docked]);

  const tab = tabs.find((t) => t.id === active);
  const reason = tab?.blocked ?? blocker;
  const card = (
    <Box
      sx={{
        display: "flex",
        flexDirection: "column",
        gap: "1rem",
        ...(docked
          ? { px: "1.25rem", pb: "calc(1.25rem + env(safe-area-inset-bottom))" }
          : portalsStyle
            ? {
                borderRadius: "24px",
                border: (t) => `1px solid ${t.palette.border.main1000}`,
                backgroundColor: "surfaceBg.section",
                padding: "16px",
              }
            : {
                borderRadius: "0.875rem",
                border: (t) => `0.0625rem solid ${t.palette.border.main1000}`,
                backgroundColor: "surfaceBg.section",
                padding: "1.25rem",
              }),
      }}
    >
      {tabs.length > 1 && (
        <Tabs
          tabs={tabs.map((t) => ({
            id: t.id,
            label: t.label,
            padding: portalsStyle ? "8px 12px" : "0 0.5rem",
          }))}
          activeTab={active}
          setActiveTab={onTab}
          isPathProvided={false}
          fullWidth={!portalsStyle}
          variant={portalsStyle ? GHOST_VARIANT : undefined}
        />
      )}
      {children}
      <Box>
        <span>
          <Button
            variant="solid"
            color="primary"
            fullWidth
            disabled={!!reason || busy}
            onClick={() => {
              // The transaction dialog takes over from the sheet.
              setSheet(false);
              onSubmit();
            }}
            sx={{
              height: "3.25rem",
              borderRadius: "999rem",
              fontSize: "0.9375rem",
              fontWeight: 600,
              textTransform: "uppercase",
            }}
          >
            {busy
              ? "Working…"
              : reason
                ? reason.length > 28
                  ? "Unavailable"
                  : reason
                : cta}
          </Button>
        </span>
      </Box>
      {/* A reason too long for the button is spelled out under it (a hover tooltip never reaches phones). */}
      {reason && reason.length > 28 && (
        <Typography
          sx={{
            fontSize: "0.8125rem",
            color: "grey.200",
            textAlign: "center",
            mt: "-0.25rem",
          }}
        >
          {reason}
        </Typography>
      )}
      {footer}
    </Box>
  );
  if (!docked) return card;

  return (
    <>
      <Box
        component="nav"
        aria-label="Actions"
        sx={{
          position: "fixed",
          zIndex: 1100,
          // Page padding (AppShell: 0.75rem on phones, 1rem above) + the page card's 1.5rem.
          left: { xs: "2.25rem", sm: "2.5rem" },
          right: { xs: "2.25rem", sm: "2.5rem" },
          bottom: "calc(1rem + env(safe-area-inset-bottom))",
          display: "flex",
          gap: "0.25rem",
          p: "0.375rem",
          borderRadius: "999rem",
          // The stat cards' colour (a 5% white tint over the page card), made opaque so nothing
          // underneath shows through.
          background: (t) =>
            `linear-gradient(${t.palette.grey[400]}, ${t.palette.grey[400]}), ${t.palette.surfaceBg.section}`,
          border: (t) => `0.0625rem solid ${t.palette.overlay.white08}`,
          boxShadow: "0 0.5rem 1.5rem rgba(0, 0, 0, 0.45)",
        }}
      >
        {tabs.map((t) => {
          const Icon = TAB_ICONS[t.id] ?? DownloadRoundedIcon;
          const on = sheet && t.id === active;
          return (
            <ButtonBase
              key={t.id}
              onClick={() => {
                onTab(t.id);
                setSheet(true);
              }}
              sx={{
                flex: 1,
                minWidth: 0,
                display: "flex",
                flexDirection: "column",
                gap: "0.25rem",
                py: "0.375rem",
                borderRadius: "2.5rem",
                opacity: t.blocked ? 0.45 : 1,
                backgroundColor: on ? "overlay.white08" : "transparent",
                transition: "background-color 150ms",
              }}
            >
              <Box
                sx={{
                  width: "2rem",
                  height: "2rem",
                  borderRadius: "50%",
                  display: "grid",
                  placeItems: "center",
                  backgroundColor: on ? "primary.main" : "overlay.white08",
                  color: on ? "common.white" : "common.black",
                  transition: "background-color 150ms",
                }}
              >
                <Icon sx={{ fontSize: "1rem" }} />
              </Box>
              <Typography
                noWrap
                sx={{
                  fontSize: "0.6875rem",
                  fontWeight: 600,
                  color: "common.black",
                  maxWidth: "100%",
                }}
              >
                {t.label}
              </Typography>
            </ButtonBase>
          );
        })}
      </Box>
      <SwipeableDrawer
        anchor="bottom"
        open={sheet}
        onOpen={() => setSheet(true)}
        onClose={() => setSheet(false)}
        disableSwipeToOpen
        PaperProps={{
          // Lenis smooth scrolling must leave the sheet's own scroll alone.
          ...({ "data-lenis-prevent": true } as object),
          sx: {
            maxHeight: "90dvh",
            maxWidth: "36rem",
            mx: "auto",
            borderTopLeftRadius: "1.5rem",
            borderTopRightRadius: "1.5rem",
            backgroundColor: "surfaceBg.section",
            backgroundImage: "none",
            borderTop: (t) => `0.0625rem solid ${t.palette.overlay.white08}`,
          },
        }}
      >
        <Box
          sx={{
            display: "flex",
            justifyContent: "center",
            pt: "0.625rem",
            pb: "0.75rem",
          }}
        >
          <Box
            sx={{
              width: "2.5rem",
              height: "0.3125rem",
              borderRadius: "999rem",
              backgroundColor: "overlay.white20",
            }}
          />
        </Box>
        {card}
      </SwipeableDrawer>
    </>
  );
}
