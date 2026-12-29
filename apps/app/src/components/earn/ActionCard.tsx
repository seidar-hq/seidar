"use client";

import KeyboardArrowDownRoundedIcon from "@mui/icons-material/KeyboardArrowDownRounded";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import InputBase from "@mui/material/InputBase";
import Typography from "@mui/material/Typography";
import Tabs, { GHOST_VARIANT } from "@/components/common/Tabs";
import Shimmer from "@/components/common/Shimmer";
import TokenLogo from "@/components/common/TokenLogo";
import { formatAmount, formatUsd } from "@/lib/format";
import type { TokenRef } from "@/lib/tokens";

// Action card on market / vault / pool pages:
// action tabs, an amount box with balance + USD, detail rows and one full-width button.

const DOCK_BELOW = "75rem";

/** Content shown only inside narrow/sheet viewports (e.g. a position summary that is off-screen there). */
export const sheetOnly = {
  [`@media (min-width: calc(${DOCK_BELOW} + 0.0625rem))`]: { display: "none" },
} as const;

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
            pl: "0.25rem",
            pr: onTokenClick ? "0.625rem" : "0.75rem",
            py: "0.21875rem",
            height: "2.4375rem",
            borderRadius: "6.25rem",
            backgroundColor: "overlay.white08",
            border: (t) => `0.0625rem solid ${t.palette.grey[300]}`,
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
            size="2rem"
          />
          <Typography sx={{ fontSize: "0.96875rem", fontWeight: 600, color: "common.black" }}>
            {token.code}
          </Typography>
          {onTokenClick && (
            <KeyboardArrowDownRoundedIcon
              sx={{ fontSize: "1.0625rem", color: "grey.200" }}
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
  /** Deprecated legacy prop kept optional for backwards compatibility. */
  openSignal?: number;
  /** Portals-matched 24px obsidian card chrome (used by VaultDetail). */
  portalsStyle?: boolean;
  /** Optional content rendered below the primary button (e.g. collapsible Details). */
  footer?: React.ReactNode;
}) {
  const tab = tabs.find((t) => t.id === active);
  const reason = tab?.blocked ?? blocker;
  return (
    <Box
      className="seidar-card"
      sx={{
        display: "flex",
        flexDirection: "column",
        gap: "1rem",
        ...(portalsStyle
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
            onClick={onSubmit}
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
}
