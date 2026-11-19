"use client";

// Portfolio Feed tab body (right-hand column): Fomo-inspired live activity stream across Stellar DeFi.
// Supports WalletHoverCard on any wallet avatar/name trigger (with white underline hover + click-to-profile),
// compact trade/lending/perps lines, and nested inset metric cards for liquidations, rate shifts, depegs & whales.

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Collapse from "@mui/material/Collapse";
import Menu from "@mui/material/Menu";
import Typography from "@mui/material/Typography";
import ArticleOutlinedIcon from "@mui/icons-material/ArticleOutlined";
import CheckRoundedIcon from "@mui/icons-material/CheckRounded";
import FilterAltOutlinedIcon from "@mui/icons-material/FilterAltOutlined";
import KeyboardArrowDownRoundedIcon from "@mui/icons-material/KeyboardArrowDownRounded";
import KeyboardArrowUpRoundedIcon from "@mui/icons-material/KeyboardArrowUpRounded";
import LocalFireDepartmentRoundedIcon from "@mui/icons-material/LocalFireDepartmentRounded";
import PushPinRoundedIcon from "@mui/icons-material/PushPinRounded";
import SettingsOutlinedIcon from "@mui/icons-material/SettingsOutlined";
import TrendingUpRoundedIcon from "@mui/icons-material/TrendingUpRounded";
import VerifiedRoundedIcon from "@mui/icons-material/VerifiedRounded";
import WarningAmberRoundedIcon from "@mui/icons-material/WarningAmberRounded";
import { WalletHoverCard } from "@/components/asset/WalletSummaryDrawer";
import Shimmer from "@/components/common/Shimmer";
import TokenLogo from "@/components/common/TokenLogo";
import { useSavedWallets } from "@/components/discover/discoverData";
import { assetHref, compactUsd, priceText, useMarketAssets, type MarketAsset } from "@/components/market/marketData";
import Avatar from "@/components/portfolio/Avatar";
import { fmtPx } from "@/components/trade/perps/usePerps";
import { shortAddress } from "@/lib/format";
import { useTokenWatchlist } from "@/lib/tokenWatchlist";
import { FEED_KINDS, useFeed, type FeedItem, type FeedKind, type Scope, type Swap } from "./useFeed";

const UP = "#01BA64";
const DOWN = "#FF2D55";
const AMBER = "#F5B83D";
const BLUE = "#7CA4FF";
const G_ADDR = /^G[A-Z2-7]{55}$/;

const SCOPES: { id: Scope; label: string; hint: string }[] = [
  { id: "latest", label: "Latest", hint: "Everything, newest first" },
  { id: "top", label: "Top", hint: "Ranked by significance and freshness" },
  { id: "watching", label: "Watching", hint: "Only your starred tokens and watched wallets" },
];

const FILTER_KEY = "seidar:feed:kinds:v2";
const SCOPE_KEY = "seidar:feed:scope";

function ago(t: number, now: number): string {
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 5) return "now";
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

function useClock(ms = 10_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

function Ago({ t }: { t: number }) {
  const now = useClock();
  return <>{ago(t, now)}</>;
}

const fmtAmt = (v: number) => {
  const a = Math.abs(v);
  if (a >= 1_000_000) return `${(a / 1_000_000).toFixed(2).replace(/\.00$/, "")}M`;
  if (a >= 10_000) return `${(a / 1_000).toFixed(1).replace(/\.0$/, "")}K`;
  if (a >= 1_000) return a.toLocaleString(undefined, { maximumFractionDigits: 0 });
  if (a >= 1) return a.toLocaleString(undefined, { maximumFractionDigits: 2 });
  return a.toLocaleString(undefined, { maximumSignificantDigits: 3 });
};

const Pill = ({ children, color, bg }: { children: React.ReactNode; color: string; bg: string }) => (
  <Box
    component="span"
    sx={{
      display: "inline-flex",
      alignItems: "center",
      height: "1.3125rem",
      px: "0.4375rem",
      borderRadius: "0.375rem",
      fontSize: "0.6875rem",
      fontWeight: 700,
      lineHeight: 1,
      color,
      backgroundColor: bg,
      whiteSpace: "nowrap",
      flexShrink: 0,
    }}
  >
    {children}
  </Box>
);

type HoverHandlers = {
  onEnter: (el: HTMLElement, address: string, label: string | null) => void;
  onLeave: () => void;
  onProfile: (address: string) => void;
};

/** Hoverable wallet avatar + dotted-underline name/handle trigger (hover opens WalletHoverCard; click opens profile). */
function WalletTrigger({
  address,
  label,
  size = "2.125rem",
  showAvatar = true,
  hover,
}: {
  address: string;
  label?: string | null;
  size?: string;
  showAvatar?: boolean;
  hover: HoverHandlers;
}) {
  const canHover = G_ADDR.test(address);
  const text = label || shortAddress(address, 4, 4);
  return (
    <Box
      component="span"
      onMouseEnter={canHover ? (e) => hover.onEnter(e.currentTarget, address, label ?? null) : undefined}
      onMouseLeave={canHover ? hover.onLeave : undefined}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (canHover) hover.onProfile(address);
      }}
      sx={{
        display: "inline-flex",
        alignItems: "center",
        gap: "0.5rem",
        minWidth: 0,
        verticalAlign: "middle",
        cursor: canHover ? "pointer" : "default",
        "& .seidar-feed-wallet": {
          fontSize: "0.9375rem",
          fontWeight: 700,
          color: "common.black",
          borderBottom: canHover ? "1px dotted rgba(255, 255, 255, 0.32)" : "none",
          transition: "color 140ms ease, border-bottom-color 140ms ease",
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        },
        ...(canHover && {
          "&:hover .seidar-feed-wallet": {
            color: "#FFFFFF",
            borderBottomColor: "#FFFFFF",
          },
        }),
      }}
    >
      {showAvatar && <Avatar address={address} size={size} animated={false} />}
      <span className="seidar-feed-wallet">{text}</span>
    </Box>
  );
}

/** Nested dark inset detail card inside a high-value feed row (Fomo Thesis/Position aesthetic). */
function InsetCard({
  icon,
  sublabel,
  title,
  value,
  valueColor = "common.black",
  subvalue,
  subvalueColor = "grey.200",
}: {
  icon: React.ReactNode;
  sublabel: string;
  title: React.ReactNode;
  value: React.ReactNode;
  valueColor?: string;
  subvalue?: React.ReactNode;
  subvalueColor?: string;
}) {
  return (
    <Box
      sx={(t) => ({
        mt: "0.5rem",
        p: "0.625rem 0.75rem",
        borderRadius: "0.75rem",
        backgroundColor: "surfaceBg.softInset",
        border: `0.0625rem solid ${t.palette.overlay.white08}`,
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "0.75rem",
      })}
    >
      <Box sx={{ display: "flex", alignItems: "center", gap: "0.625rem", minWidth: 0 }}>
        {icon}
        <Box sx={{ minWidth: 0 }}>
          <Typography sx={{ fontSize: "0.6875rem", color: "grey.200", lineHeight: 1.25 }} noWrap>
            {sublabel}
          </Typography>
          <Typography sx={{ fontSize: "0.875rem", fontWeight: 700, color: "common.black", lineHeight: 1.3 }} noWrap>
            {title}
          </Typography>
        </Box>
      </Box>
      <Box sx={{ textAlign: "right", flexShrink: 0 }}>
        <Typography sx={{ fontSize: "0.9375rem", fontWeight: 700, color: valueColor, fontVariantNumeric: "tabular-nums", lineHeight: 1.25 }}>
          {value}
        </Typography>
        {subvalue != null && (
          <Typography sx={{ fontSize: "0.75rem", fontWeight: 600, color: subvalueColor, fontVariantNumeric: "tabular-nums", lineHeight: 1.3 }}>
            {subvalue}
          </Typography>
        )}
      </Box>
    </Box>
  );
}

const rowShellSx = (fresh: boolean) =>
  ({
    display: "block",
    px: "0.875rem",
    py: "0.75rem",
    textDecoration: "none",
    color: "inherit",
    borderBottom: (t: import("@mui/material/styles").Theme) => `0.0625rem solid ${t.palette.overlay.white08}`,
    transition: "background-color 140ms ease",
    animation: fresh ? "seidarFeedIn 1.4s ease-out" : "none",
    "@keyframes seidarFeedIn": { "0%": { backgroundColor: "rgba(1, 186, 100, 0.16)" }, "100%": { backgroundColor: "transparent" } },
    "&:hover": { backgroundColor: "overlay.white04" },
  }) as const;

const RowHeader = ({
  left,
  badge,
  meta,
  time,
}: {
  left: React.ReactNode;
  badge: React.ReactNode;
  meta?: string;
  time: number;
}) => (
  <Box sx={{ display: "flex", alignItems: "center", gap: "0.4375rem", minWidth: 0 }}>
    <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.4375rem", minWidth: 0, flexShrink: 1 }}>
      {left}
      {badge}
    </Box>
    <Typography sx={{ ml: "auto", pl: "0.375rem", fontSize: "0.75rem", color: "grey.200", flexShrink: 0, fontVariantNumeric: "tabular-nums" }}>
      <Ago t={time} />
      {meta ? ` · ${meta}` : ""}
    </Typography>
  </Box>
);

function pickSwapFocusAsset(s: Swap, assetByCode: Map<string, MarketAsset>): MarketAsset | null {
  const nonStable = s.legs.find((l) => !["USDC", "PYUSD", "USDX", "USDGLO"].includes(l.code.toUpperCase()) && l.code.toUpperCase() !== "XLM");
  const leg = nonStable ?? s.legs.find((l) => l.code.toUpperCase() !== "USDC") ?? s.legs[0];
  return leg ? assetByCode.get(leg.code.toUpperCase()) ?? null : null;
}

const FeedRow = memo(function FeedRow({
  it,
  fresh,
  names,
  assetByCode,
  hover,
}: {
  it: FeedItem;
  fresh: boolean;
  names: Map<string, string>;
  assetByCode: Map<string, MarketAsset>;
  hover: HoverHandlers;
}) {
  const walletName = (addr: string, serverLabel?: string | null) => serverLabel ?? names.get(addr) ?? null;

  if (it.kind === "perps") {
    const actionLabel = it.action === "liquidated" ? "Liquidated" : it.action === "close" ? "Closed" : "Opened";
    const actionBg = it.action === "liquidated" ? "rgba(255, 45, 85, 0.2)" : it.action === "close" ? "rgba(255, 255, 255, 0.1)" : "rgba(52, 108, 255, 0.22)";
    const actionFg = it.action === "liquidated" ? DOWN : it.action === "close" ? "#E0E0E0" : BLUE;
    const isLong = it.side === "long";
    const label = it.account ? walletName(it.account, it.accountLabel) : null;

    return (
      <Box component="a" href={it.tx ? `https://stellar.expert/explorer/public/tx/${it.tx}` : "/trade-swap/perps"} target={it.tx ? "_blank" : undefined} rel={it.tx ? "noreferrer" : undefined} sx={rowShellSx(fresh)}>
        <RowHeader
          left={
            it.account ? (
              <WalletTrigger address={it.account} label={label} hover={hover} />
            ) : (
              <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.5rem" }}>
                <Box component="img" src="/protocols/zenex.png" alt="" sx={{ width: "2.125rem", height: "2.125rem", borderRadius: "50%", backgroundColor: "surfaceBg.softInset" }} />
                <Typography sx={{ fontSize: "0.9375rem", fontWeight: 700, color: "common.black" }}>Zenex Trader</Typography>
              </Box>
            )
          }
          badge={<Pill color={actionFg} bg={actionBg}>{actionLabel}</Pill>}
          time={it.time}
        />
        <Box sx={{ display: "flex", alignItems: "center", gap: "0.4375rem", mt: "0.4375rem", pl: "2.625rem", flexWrap: "wrap" }}>
          <TokenLogo code={it.code} size="1.25rem" />
          <Typography component="span" sx={{ fontSize: "0.875rem", fontWeight: 700, color: "common.black" }}>
            {it.code}
          </Typography>
          <Pill color={isLong ? UP : DOWN} bg={isLong ? "rgba(1, 186, 100, 0.16)" : "rgba(255, 45, 85, 0.16)"}>
            {isLong ? "Long" : "Short"}
          </Pill>
          <Typography component="span" sx={{ fontSize: "0.875rem", fontWeight: 700, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
            {compactUsd(it.notional)}
          </Typography>
          <Typography component="span" sx={{ fontSize: "0.8125rem", color: "grey.200" }}>
            at
          </Typography>
          <Typography component="span" sx={{ fontSize: "0.875rem", fontWeight: 700, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
            ${fmtPx(it.price)}
          </Typography>
          {it.pnl != null && Math.abs(it.pnl) >= 0.01 && (
            <Typography component="span" sx={{ fontSize: "0.75rem", fontWeight: 600, color: it.pnl >= 0 ? UP : DOWN }}>
              ({it.pnl >= 0 ? "+" : "-"}{compactUsd(Math.abs(it.pnl))})
            </Typography>
          )}
        </Box>
      </Box>
    );
  }

  if (it.kind === "liquidation") {
    const label = walletName(it.borrower, it.borrowerLabel);
    const fillerLabel = it.filler ? walletName(it.filler, it.fillerLabel) : null;
    const filled = it.status === "filled";
    return (
      <Box component="a" href={it.tx ? `https://stellar.expert/explorer/public/tx/${it.tx}` : `/earn/lending&borrow/view?protocol=blend&pool=${it.pool}`} target={it.tx ? "_blank" : undefined} rel={it.tx ? "noreferrer" : undefined} sx={rowShellSx(fresh)}>
        <RowHeader
          left={<WalletTrigger address={it.borrower} label={label} hover={hover} />}
          badge={<Pill color={filled ? AMBER : DOWN} bg={filled ? "rgba(245, 184, 61, 0.16)" : "rgba(255, 45, 85, 0.16)"}>{filled ? "Auction Filled" : "Liquidation"}</Pill>}
          time={it.time}
        />
        <Box sx={{ pl: "2.625rem" }}>
          <Typography sx={{ mt: "0.3125rem", fontSize: "0.8125rem", color: "grey.100", lineHeight: 1.4 }}>
            {filled && it.filler ? (
              <>
                Filled {it.fillPct != null ? `${it.fillPct}%` : ""} by{" "}
                <WalletTrigger address={it.filler} label={fillerLabel} showAvatar={false} hover={hover} />
              </>
            ) : (
              `Blend ${it.auctionType.replace("_", " ")} auction opened${it.startLedger ? ` · ledger ${it.startLedger}` : ""}`
            )}
          </Typography>
          <InsetCard
            icon={<TokenLogo code={it.lotCode} size="1.75rem" />}
            sublabel={`${it.poolName} · Collateral lot`}
            title={`${fmtAmt(it.lotAmount)} ${it.lotCode}${it.lotUsd != null ? ` (${compactUsd(it.lotUsd)})` : ""}`}
            value={it.bidUsd != null ? compactUsd(it.bidUsd) : `${fmtAmt(it.bidAmount)} ${it.bidCode}`}
            subvalue={
              it.discountPct != null && Number.isFinite(it.discountPct)
                ? `${it.discountPct >= 0 ? `${it.discountPct.toFixed(1)}% discount` : `+${Math.abs(it.discountPct).toFixed(1)}% vs oracle`}`
                : it.impliedPrice != null
                  ? `Fill $${fmtPx(it.impliedPrice)}`
                  : `${it.bidCode} bid`
            }
            subvalueColor={it.discountPct != null && it.discountPct > 0 ? UP : AMBER}
          />
        </Box>
      </Box>
    );
  }

  if (it.kind === "lend") {
    const label = walletName(it.account, it.accountLabel);
    const actMap = {
      supply: { text: it.large ? "Whale Supply" : "Supply", color: UP, bg: "rgba(1, 186, 100, 0.16)" },
      borrow: { text: it.large ? "Whale Borrow" : "Borrow", color: AMBER, bg: "rgba(245, 184, 61, 0.16)" },
      repay: { text: "Repay", color: BLUE, bg: "rgba(52, 108, 255, 0.18)" },
      withdraw: { text: "Withdraw", color: "#D0D0D0", bg: "rgba(255, 255, 255, 0.1)" },
    } as const;
    const pill = actMap[it.action];
    const sizeText = it.usd != null ? compactUsd(it.usd) : `${fmtAmt(it.amount)} ${it.code}`;

    if (it.large) {
      return (
        <Box component="a" href={it.tx ? `https://stellar.expert/explorer/public/tx/${it.tx}` : `/earn/lending&borrow/view?protocol=blend&pool=${it.pool}`} target={it.tx ? "_blank" : undefined} rel={it.tx ? "noreferrer" : undefined} sx={rowShellSx(fresh)}>
          <RowHeader left={<WalletTrigger address={it.account} label={label} hover={hover} />} badge={<Pill color={pill.color} bg={pill.bg}>{pill.text}</Pill>} time={it.time} />
          <Box sx={{ pl: "2.625rem" }}>
            <Typography sx={{ mt: "0.3125rem", fontSize: "0.875rem", color: "common.black", lineHeight: 1.4 }}>
              {it.action === "supply" ? "Supplied" : it.action === "borrow" ? "Borrowed" : it.action === "repay" ? "Repaid" : "Withdrew"} {fmtAmt(it.amount)} {it.code} in {it.poolName}
            </Typography>
            <InsetCard
              icon={<TokenLogo code={it.code} size="1.75rem" />}
              sublabel={`Blend · ${it.poolName}`}
              title={`${it.code}${it.rateApy != null ? ` · ${it.rateApy.toFixed(1)}% APR` : ""}`}
              value={sizeText}
              valueColor={it.action === "supply" ? UP : "common.black"}
              subvalue={
                it.poolSharePct != null
                  ? `${it.poolSharePct.toFixed(1)}% of pool TVL${it.utilPct != null ? ` · ${it.utilPct.toFixed(0)}% util` : ""}`
                  : it.utilPct != null
                    ? `${it.utilPct.toFixed(0)}% util`
                    : undefined
              }
              subvalueColor={AMBER}
            />
          </Box>
        </Box>
      );
    }

    return (
      <Box component="a" href={it.tx ? `https://stellar.expert/explorer/public/tx/${it.tx}` : `/earn/lending&borrow/view?protocol=blend&pool=${it.pool}`} target={it.tx ? "_blank" : undefined} rel={it.tx ? "noreferrer" : undefined} sx={rowShellSx(fresh)}>
        <RowHeader left={<WalletTrigger address={it.account} label={label} hover={hover} />} badge={<Pill color={pill.color} bg={pill.bg}>{pill.text}</Pill>} time={it.time} />
        <Box sx={{ display: "flex", alignItems: "center", gap: "0.4375rem", mt: "0.4375rem", pl: "2.625rem", flexWrap: "wrap" }}>
          <TokenLogo code={it.code} size="1.25rem" />
          <Typography component="span" sx={{ fontSize: "0.875rem", fontWeight: 700, color: "common.black" }}>
            {it.code}
          </Typography>
          <Typography component="span" sx={{ fontSize: "0.875rem", fontWeight: 700, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
            {sizeText}
          </Typography>
          <Typography component="span" sx={{ fontSize: "0.8125rem", color: "grey.200" }}>
            in
          </Typography>
          <Typography component="span" sx={{ fontSize: "0.8125rem", fontWeight: 600, color: "common.black" }}>
            {it.poolName}
          </Typography>
          {it.rateApy != null && (
            <Typography component="span" sx={{ fontSize: "0.75rem", color: UP, fontWeight: 600 }}>
              {it.rateApy.toFixed(1)}% APR
            </Typography>
          )}
        </Box>
      </Box>
    );
  }

  if (it.kind === "rate_shift") {
    const metricLabel = it.metric === "borrow_apr" ? "Borrow APR" : it.metric === "supply_apy" ? "Supply APY" : "Utilization";
    const headline =
      it.prevRate != null
        ? `${it.code} ${metricLabel.toLowerCase()} ${it.prevRate.toFixed(1)}% → ${it.nextRate.toFixed(1)}%${it.utilPct != null && it.metric !== "utilization" ? `, utilization ${it.utilPct.toFixed(0)}%` : ""}`
        : `${it.code} utilization running high at ${it.nextRate.toFixed(0)}%${it.borrowApy != null ? ` · borrow APR ${it.borrowApy.toFixed(1)}%` : ""}`;
    const up = it.prevRate == null ? true : it.nextRate >= it.prevRate;

    return (
      <Box component="a" href={`/earn/lending&borrow/view?protocol=${it.protocol}&pool=${it.pool}`} sx={rowShellSx(fresh)}>
        <RowHeader
          left={
            <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.5rem" }}>
              <Box component="img" src={`/protocols/${it.protocol}.png`} alt="" sx={{ width: "2.125rem", height: "2.125rem", borderRadius: "50%" }} />
              <Typography sx={{ fontSize: "0.9375rem", fontWeight: 700, color: "common.black" }} noWrap>
                {it.poolName}
              </Typography>
            </Box>
          }
          badge={<Pill color={AMBER} bg="rgba(245, 184, 61, 0.16)">Rate Shift</Pill>}
          time={it.time}
        />
        <Box sx={{ pl: "2.625rem" }}>
          <Typography sx={{ mt: "0.3125rem", fontSize: "0.875rem", color: "common.black", lineHeight: 1.4 }}>{headline}</Typography>
          <InsetCard
            icon={<TokenLogo code={it.code} size="1.75rem" />}
            sublabel={`${it.protocol.toUpperCase()} · ${metricLabel}`}
            title={`${it.code} Reserve`}
            value={`${it.nextRate.toFixed(1)}%`}
            valueColor={up ? AMBER : UP}
            subvalue={it.supplyApy != null ? `Supply ${it.supplyApy.toFixed(1)}% APY` : it.suppliedUsd != null ? `${compactUsd(it.suppliedUsd)} supplied` : undefined}
            subvalueColor="grey.200"
          />
        </Box>
      </Box>
    );
  }

  if (it.kind === "depeg") {
    return (
      <Box component="a" href={it.pool ? `/earn/lending&borrow/view?protocol=blend&pool=${it.pool}` : `/asset?code=${it.code}`} sx={rowShellSx(fresh)}>
        <RowHeader
          left={
            <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.5rem" }}>
              <Box sx={{ width: "2.125rem", height: "2.125rem", borderRadius: "50%", display: "grid", placeItems: "center", backgroundColor: "rgba(255, 45, 85, 0.16)" }}>
                <WarningAmberRoundedIcon sx={{ color: DOWN, fontSize: "1.125rem" }} />
              </Box>
              <Typography sx={{ fontSize: "0.9375rem", fontWeight: 700, color: "common.black" }}>
                {it.mode === "stable_peg" ? "Peg Deviation" : "Oracle Divergence"}
              </Typography>
            </Box>
          }
          badge={<Pill color={DOWN} bg="rgba(255, 45, 85, 0.16)">Depeg Alert</Pill>}
          time={it.time}
        />
        <Box sx={{ pl: "2.625rem" }}>
          <Typography sx={{ mt: "0.3125rem", fontSize: "0.875rem", color: "common.black", lineHeight: 1.4 }}>
            {it.code} pricing {Math.abs(it.devPct).toFixed(2)}% {it.devPct >= 0 ? "above" : "below"} {it.mode === "stable_peg" ? "$1.00 peg" : `spot ($${fmtPx(it.refPrice)})`}
          </Typography>
          <InsetCard
            icon={<TokenLogo code={it.code} size="1.75rem" />}
            sublabel={it.venue}
            title={it.code}
            value={`$${fmtPx(it.price)}`}
            valueColor={DOWN}
            subvalue={`${it.devPct >= 0 ? "+" : ""}${it.devPct.toFixed(2)}%`}
            subvalueColor={DOWN}
          />
        </Box>
      </Box>
    );
  }

  if (it.kind === "vault") {
    const isShift = it.action === "share_price" || it.action === "tvl_shift";
    const badgeColor = it.action === "deposit" ? UP : it.action === "share_price" ? BLUE : it.action === "tvl_shift" ? AMBER : "#D0D0D0";
    const badgeBg =
      it.action === "deposit"
        ? "rgba(1, 186, 100, 0.16)"
        : it.action === "share_price"
          ? "rgba(52, 108, 255, 0.18)"
          : it.action === "tvl_shift"
            ? "rgba(245, 184, 61, 0.16)"
            : "rgba(255, 255, 255, 0.1)";
    const badgeLabel =
      it.action === "share_price" ? "Share Price" : it.action === "tvl_shift" ? "Vault TVL" : it.action === "deposit" ? (it.large ? "Whale Deposit" : "Deposit") : "Withdraw";

    if (isShift || it.large) {
      return (
        <Box component="a" href={`/earn/vaults/view?address=${it.vault}`} sx={rowShellSx(fresh)}>
          <RowHeader
            left={
              it.account ? (
                <WalletTrigger address={it.account} label={walletName(it.account, it.accountLabel)} hover={hover} />
              ) : (
                <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.5rem" }}>
                  <TokenLogo code={it.code} size="2.125rem" />
                  <Typography sx={{ fontSize: "0.9375rem", fontWeight: 700, color: "common.black" }} noWrap>
                    {it.vaultName}
                  </Typography>
                </Box>
              )
            }
            badge={<Pill color={badgeColor} bg={badgeBg}>{badgeLabel}</Pill>}
            time={it.time}
          />
          <Box sx={{ pl: "2.625rem" }}>
            <InsetCard
              icon={<TokenLogo code={it.code} size="1.75rem" />}
              sublabel={`${it.protocol} vault`}
              title={it.vaultName}
              value={
                it.action === "share_price" && it.deltaPct != null
                  ? `${it.deltaPct >= 0 ? "+" : ""}${it.deltaPct.toFixed(2)}%`
                  : it.usd != null
                    ? `${it.action === "tvl_shift" && it.usd >= 0 ? "+" : ""}${compactUsd(it.usd)}`
                    : it.amount != null
                      ? `${fmtAmt(it.amount)} ${it.code}`
                      : "—"
              }
              valueColor={it.action === "deposit" || (it.deltaPct ?? 0) > 0 ? UP : (it.deltaPct ?? 0) < 0 ? DOWN : "common.black"}
              subvalue={
                it.tvlSharePct != null
                  ? `${it.tvlSharePct.toFixed(1)}% of vault TVL`
                  : it.vaultTvlUsd != null
                    ? `${compactUsd(it.vaultTvlUsd)} TVL`
                    : undefined
              }
            />
          </Box>
        </Box>
      );
    }

    const label = it.account ? walletName(it.account, it.accountLabel) : null;
    return (
      <Box component="a" href={it.tx ? `https://stellar.expert/explorer/public/tx/${it.tx}` : `/earn/vaults/view?address=${it.vault}`} target={it.tx ? "_blank" : undefined} rel={it.tx ? "noreferrer" : undefined} sx={rowShellSx(fresh)}>
        <RowHeader
          left={it.account ? <WalletTrigger address={it.account} label={label} hover={hover} /> : <Typography sx={{ fontSize: "0.9375rem", fontWeight: 700 }}>{it.vaultName}</Typography>}
          badge={<Pill color={badgeColor} bg={badgeBg}>{badgeLabel}</Pill>}
          time={it.time}
        />
        <Box sx={{ display: "flex", alignItems: "center", gap: "0.4375rem", mt: "0.4375rem", pl: "2.625rem", flexWrap: "wrap" }}>
          <TokenLogo code={it.code} size="1.25rem" />
          <Typography component="span" sx={{ fontSize: "0.875rem", fontWeight: 700, color: "common.black" }}>
            {it.code}
          </Typography>
          <Typography component="span" sx={{ fontSize: "0.875rem", fontWeight: 700, color: "common.black" }}>
            {it.usd != null ? compactUsd(it.usd) : it.amount != null ? `${fmtAmt(it.amount)} ${it.code}` : ""}
          </Typography>
          <Typography component="span" sx={{ fontSize: "0.8125rem", color: "grey.200" }}>
            in
          </Typography>
          <Typography component="span" sx={{ fontSize: "0.8125rem", fontWeight: 600, color: "common.black" }} noWrap>
            {it.vaultName}
          </Typography>
        </Box>
      </Box>
    );
  }

  if (it.kind === "config") {
    return (
      <Box component="a" href={it.tx ? `https://stellar.expert/explorer/public/tx/${it.tx}` : `/earn/lending&borrow/view?protocol=blend&pool=${it.pool}`} target={it.tx ? "_blank" : undefined} rel={it.tx ? "noreferrer" : undefined} sx={rowShellSx(fresh)}>
        <RowHeader
          left={
            <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.5rem" }}>
              <Box sx={{ width: "2.125rem", height: "2.125rem", borderRadius: "50%", display: "grid", placeItems: "center", backgroundColor: "overlay.white08" }}>
                <SettingsOutlinedIcon sx={{ color: BLUE, fontSize: "1.125rem" }} />
              </Box>
              <Typography sx={{ fontSize: "0.9375rem", fontWeight: 700, color: "common.black" }}>{it.poolName}</Typography>
            </Box>
          }
          badge={<Pill color={BLUE} bg="rgba(52, 108, 255, 0.18)">Config</Pill>}
          time={it.time}
        />
        <Box sx={{ pl: "2.625rem" }}>
          <Typography sx={{ mt: "0.3125rem", fontSize: "0.875rem", fontWeight: 600, color: "common.black" }}>{it.summary}</Typography>
          <Typography sx={{ mt: "0.1875rem", fontSize: "0.75rem", color: "grey.200" }}>{it.detail}</Typography>
        </Box>
      </Box>
    );
  }

  if (it.kind === "at_risk") {
    return (
      <Box component="a" href={it.venue === "zenex" ? "/trade-swap/perps" : `/earn/lending&borrow/view?protocol=blend&pool=${it.pool}`} sx={rowShellSx(fresh)}>
        <RowHeader
          left={
            <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.5rem" }}>
              <Box sx={{ width: "2.125rem", height: "2.125rem", borderRadius: "50%", display: "grid", placeItems: "center", backgroundColor: "rgba(245, 184, 61, 0.14)" }}>
                <WarningAmberRoundedIcon sx={{ color: AMBER, fontSize: "1.125rem" }} />
              </Box>
              <Typography sx={{ fontSize: "0.9375rem", fontWeight: 700, color: "common.black" }}>{it.poolName}</Typography>
            </Box>
          }
          badge={<Pill color={AMBER} bg="rgba(245, 184, 61, 0.16)">At Risk</Pill>}
          time={it.time}
        />
        <Box sx={{ pl: "2.625rem" }}>
          <Typography sx={{ mt: "0.3125rem", fontSize: "0.875rem", color: "common.black", lineHeight: 1.4 }}>{it.summary}</Typography>
          <Typography sx={{ mt: "0.1875rem", fontSize: "0.75rem", color: "grey.200" }}>{it.detail}</Typography>
        </Box>
      </Box>
    );
  }

  if (it.kind === "swap" || it.kind === "whale") {
    const s = it.swap;
    const whale = it.kind === "whale";
    const focus = pickSwapFocusAsset(s, assetByCode);
    const label = s.account ? walletName(s.account) : null;
    const [a, b] = s.legs;

    return (
      <Box component="a" href={`https://stellar.expert/explorer/public/tx/${s.tx}`} target="_blank" rel="noreferrer" sx={rowShellSx(fresh)}>
        <RowHeader
          left={
            s.account ? (
              <WalletTrigger address={s.account} label={label} hover={hover} />
            ) : (
              <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.5rem" }}>
                <Box component="img" src="/protocols/aqua.png" alt="" sx={{ width: "2.125rem", height: "2.125rem", borderRadius: "50%" }} />
                <Typography sx={{ fontSize: "0.9375rem", fontWeight: 700, color: "common.black" }}>Aquarius Trader</Typography>
              </Box>
            )
          }
          badge={
            whale ? (
              <Pill color={AMBER} bg="rgba(245, 184, 61, 0.18)">
                Whale Swap
              </Pill>
            ) : (
              <Pill color={BLUE} bg="rgba(52, 108, 255, 0.18)">
                Swap
              </Pill>
            )
          }
          time={s.time}
        />
        <Box sx={{ display: "flex", alignItems: "center", gap: "0.375rem", mt: "0.4375rem", pl: "2.625rem", flexWrap: "wrap" }}>
          <TokenLogo code={focus?.code ?? a?.code ?? s.pair.split("/")[0]} issuer={focus?.issuer} contract={focus?.contract} src={focus?.icon} size="1.25rem" />
          <Typography component="span" sx={{ fontSize: "0.875rem", fontWeight: 700, color: "common.black" }}>
            {focus?.code ?? s.pair}
          </Typography>
          {s.usd != null && (
            <Typography component="span" sx={{ fontSize: "0.875rem", fontWeight: 700, color: whale ? AMBER : "common.black", fontVariantNumeric: "tabular-nums" }}>
              {compactUsd(s.usd)}
            </Typography>
          )}
          {focus?.marketCap != null ? (
            <Typography component="span" sx={{ fontSize: "0.8125rem", color: "grey.200" }}>
              at <Box component="span" sx={{ color: "common.black", fontWeight: 600 }}>{compactUsd(focus.marketCap)}</Box> MC
            </Typography>
          ) : (
            a &&
            b && (
              <Typography component="span" sx={{ fontSize: "0.8125rem", color: "grey.200" }}>
                ({fmtAmt(a.amount)} {a.code} ⇄ {fmtAmt(b.amount)} {b.code})
              </Typography>
            )
          )}
        </Box>
      </Box>
    );
  }

  if (it.kind === "busy") {
    return (
      <Box sx={rowShellSx(fresh)}>
        <RowHeader
          left={
            <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.5rem" }}>
              <Box sx={{ width: "2.125rem", height: "2.125rem", borderRadius: "50%", display: "grid", placeItems: "center", backgroundColor: "rgba(245, 101, 36, 0.14)" }}>
                <LocalFireDepartmentRoundedIcon sx={{ color: "#F56524", fontSize: "1.1875rem" }} />
              </Box>
              <Typography sx={{ fontSize: "0.9375rem", fontWeight: 700, color: "common.black" }}>{it.pair}</Typography>
            </Box>
          }
          badge={<Pill color="#F56524" bg="rgba(245, 101, 36, 0.16)">Busy Pool</Pill>}
          time={it.time}
        />
        <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem", mt: "0.4375rem", pl: "2.625rem" }}>
          <Box sx={{ display: "flex" }}>
            {it.accounts.slice(0, 4).map((a, i) => (
              <Box key={a} sx={{ ml: i ? "-0.375rem" : 0, borderRadius: "50%", border: (t) => `0.125rem solid ${t.palette.surfaceBg.section}`, lineHeight: 0 }}>
                <Avatar address={a} size="1.25rem" animated={false} />
              </Box>
            ))}
          </Box>
          <Typography sx={{ fontSize: "0.8125rem", color: "grey.100" }}>
            <b>{it.traders}</b> traders · {it.swaps} swaps · <b>{compactUsd(it.usd)}</b> on Aquarius
          </Typography>
        </Box>
      </Box>
    );
  }

  if (it.kind === "spike" || it.kind === "move") {
    const up = it.kind === "spike" ? it.changePct >= 0 : it.change >= 0;
    const pct = it.kind === "spike" ? it.changePct : it.change;
    const code = it.kind === "spike" ? it.code : it.asset.code;
    const px = it.kind === "spike" ? it.price : it.asset.price;
    const mc = it.kind === "spike" ? it.marketCap : it.asset.marketCap;
    const href = it.kind === "spike" ? `/asset?code=${encodeURIComponent(it.code)}${it.issuer ? `&issuer=${encodeURIComponent(it.issuer)}` : it.contract ? `&contract=${encodeURIComponent(it.contract)}` : ""}` : assetHref(it.asset);

    return (
      <Box component="a" href={href} sx={rowShellSx(fresh)}>
        <RowHeader
          left={
            <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.5rem" }}>
              <TokenLogo
                code={code}
                issuer={it.kind === "spike" ? it.issuer : it.asset.issuer}
                contract={it.kind === "spike" ? it.contract : it.asset.contract}
                src={it.kind === "spike" ? it.icon : it.asset.icon}
                size="2.125rem"
              />
              <Typography sx={{ fontSize: "0.9375rem", fontWeight: 700, color: "common.black" }}>{code}</Typography>
            </Box>
          }
          badge={
            <Pill color={up ? UP : DOWN} bg={up ? "rgba(1, 186, 100, 0.16)" : "rgba(255, 45, 85, 0.16)"}>
              {it.kind === "spike" ? `${up ? "Spike" : "Drop"} ${it.windowMin}m` : up ? "Pumping" : "Dropping"}
            </Pill>
          }
          time={it.time}
        />
        <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem", mt: "0.4375rem", pl: "2.625rem" }}>
          <TrendingUpRoundedIcon sx={{ fontSize: "1rem", color: up ? UP : DOWN }} />
          <Typography sx={{ fontSize: "0.875rem", fontWeight: 700, color: "common.black", fontVariantNumeric: "tabular-nums" }}>{priceText(px)}</Typography>
          <Typography sx={{ fontSize: "0.875rem", fontWeight: 700, color: up ? UP : DOWN, fontVariantNumeric: "tabular-nums" }}>
            {up ? "▲" : "▼"} {Math.abs(pct).toFixed(2)}%
          </Typography>
          {mc != null && <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }}>{compactUsd(mc)} MC</Typography>}
        </Box>
      </Box>
    );
  }

  if (it.kind !== "news") return null;
  return (
    <Box component="a" href={it.link} target="_blank" rel="noreferrer" sx={rowShellSx(fresh)}>
      <RowHeader
        left={
          <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.5rem" }}>
            <Box sx={{ width: "2.125rem", height: "2.125rem", borderRadius: "50%", display: "grid", placeItems: "center", backgroundColor: "overlay.white08" }}>
              <ArticleOutlinedIcon sx={{ color: "grey.200", fontSize: "1.125rem" }} />
            </Box>
            <Typography sx={{ fontSize: "0.9375rem", fontWeight: 700, color: "common.black" }}>Lumen Loop</Typography>
          </Box>
        }
        badge={<Pill color="#BDBDBD" bg="rgba(255, 255, 255, 0.08)">News</Pill>}
        time={it.time}
      />
      <Typography sx={{ mt: "0.375rem", pl: "2.625rem", fontSize: "0.8125rem", color: "common.black", lineHeight: 1.45, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
        {it.title}
      </Typography>
    </Box>
  );
});

function Recap({ recap }: { recap: { date: Date; lines: string[] } }) {
  const [open, setOpen] = useState(true);
  const [more, setMore] = useState(false);
  const shown = more ? recap.lines : recap.lines.slice(0, 3);
  return (
    <Box sx={{ px: "0.875rem", py: "0.75rem", borderBottom: (t) => `0.0625rem solid ${t.palette.overlay.white08}` }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
        <Box component="img" src="/assets/favicon.svg" alt="" sx={{ width: "2.125rem", height: "2.125rem", borderRadius: "50%", backgroundColor: "#1d1d1d", p: "0.35rem", boxSizing: "border-box" }} />
        <Typography sx={{ fontSize: "0.9375rem", fontWeight: 700, color: "common.black" }}>Seidar</Typography>
        <VerifiedRoundedIcon sx={{ fontSize: "1rem", color: "primary.main" }} />
        <ButtonBase onClick={() => setOpen((o) => !o)} sx={{ ml: "auto", gap: "0.25rem", px: "0.5rem", height: "1.625rem", borderRadius: "0.5rem", fontSize: "0.75rem", color: "grey.200", "&:hover": { color: "common.black", backgroundColor: "overlay.white08" } }}>
          <PushPinRoundedIcon sx={{ fontSize: "0.875rem", transform: "rotate(30deg)" }} />
          Pinned
          {open ? <KeyboardArrowUpRoundedIcon sx={{ fontSize: "1rem" }} /> : <KeyboardArrowDownRoundedIcon sx={{ fontSize: "1rem" }} />}
        </ButtonBase>
      </Box>
      <Collapse in={open} timeout={240}>
        <Box sx={{ mt: "0.5rem", ml: "2.625rem", borderRadius: "0.75rem", backgroundColor: "surfaceBg.softInset", border: (t) => `0.0625rem solid ${t.palette.overlay.white08}`, overflow: "hidden" }}>
          <Typography sx={{ px: "0.75rem", py: "0.4375rem", fontSize: "0.75rem", fontWeight: 700, color: "common.black", borderBottom: (t) => `0.0625rem solid ${t.palette.overlay.white08}` }}>
            Pulse · {recap.date.toLocaleDateString([], { month: "short", day: "numeric" })}
          </Typography>
          <Box component="ul" sx={{ m: 0, px: "0.75rem", py: "0.5rem", pl: "1.5rem", display: "grid", gap: "0.3125rem" }}>
            {shown.map((l, i) => (
              <Typography component="li" key={i} sx={{ fontSize: "0.8125rem", color: "grey.100", lineHeight: 1.4 }}>
                {l}
              </Typography>
            ))}
          </Box>
          {recap.lines.length > 3 && (
            <ButtonBase onClick={() => setMore((m) => !m)} sx={{ px: "0.75rem", pb: "0.5rem", fontSize: "0.75rem", color: "grey.200", "&:hover": { color: "common.black" } }}>
              {more ? "Show less" : "Show more"}
            </ButtonBase>
          )}
        </Box>
      </Collapse>
    </Box>
  );
}

function readSet(): Set<FeedKind> {
  try {
    const v = JSON.parse(localStorage.getItem(FILTER_KEY) ?? "null");
    if (Array.isArray(v)) return new Set(v.filter((x) => FEED_KINDS.some((k) => k.id === x)));
  } catch {
    /* default */
  }
  return new Set(FEED_KINDS.map((k) => k.id));
}

export default function Feed() {
  const router = useRouter();
  const { assets } = useMarketAssets();
  const [kinds, setKinds] = useState<Set<FeedKind>>(() => new Set(FEED_KINDS.map((k) => k.id)));
  const [scope, setScope] = useState<Scope>("latest");

  useEffect(() => {
    setKinds(readSet());
    try {
      const s = localStorage.getItem(SCOPE_KEY) as Scope | null;
      if (s && SCOPES.some((x) => x.id === s)) setScope(s);
    } catch {
      /* default */
    }
  }, []);

  const saveKinds = (next: Set<FeedKind>) => {
    setKinds(next);
    try {
      localStorage.setItem(FILTER_KEY, JSON.stringify([...next]));
    } catch {}
  };
  const pickScope = (s: Scope) => {
    setScope(s);
    try {
      localStorage.setItem(SCOPE_KEY, s);
    } catch {}
  };

  const watch = useTokenWatchlist();
  const saved = useSavedWallets();
  const watchTokens = useMemo(
    () => new Set([...watch.ids, ...watch.groups.flatMap((g) => g.tokens)].map((id) => (id.includes(":") ? id.split(":")[0] : id).toUpperCase())),
    [watch.ids, watch.groups],
  );
  const watchWallets = useMemo(() => new Set(saved.watch.map((w) => w.address)), [saved.watch]);
  const names = useMemo(() => new Map(saved.watch.filter((w) => w.name).map((w) => [w.address, w.name!])), [saved.watch]);
  const assetByCode = useMemo(() => {
    const m = new Map<string, MarketAsset>();
    for (const a of assets) {
      const k = a.code.toUpperCase();
      if (!m.has(k) || (a.marketCap ?? 0) > (m.get(k)?.marketCap ?? 0)) m.set(k, a);
    }
    return m;
  }, [assets]);

  const { items, recap, loading, failed } = useFeed({ kinds, scope, watchTokens, watchWallets });

  // WalletHoverCard shared state (one Popper card, triggered strictly on wallet name or avatar).
  const [hover, setHover] = useState<{ el: HTMLElement; address: string; label: string | null } | null>(null);
  const openTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearHoverTimers = useCallback(() => {
    if (openTimer.current) {
      clearTimeout(openTimer.current);
      openTimer.current = null;
    }
    if (closeTimer.current) {
      clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  }, []);

  useEffect(() => clearHoverTimers, [clearHoverTimers]);

  const hoverHandlers = useMemo<HoverHandlers>(
    () => ({
      onEnter: (el, address, label) => {
        clearHoverTimers();
        if (hover) {
          setHover({ el, address, label });
          return;
        }
        openTimer.current = setTimeout(() => setHover({ el, address, label }), 180);
      },
      onLeave: () => {
        clearHoverTimers();
        closeTimer.current = setTimeout(() => setHover(null), 180);
      },
      onProfile: (address) => router.push(`/profile?address=${encodeURIComponent(address)}`),
    }),
    [clearHoverTimers, hover, router],
  );

  const keepHover = useCallback(() => {
    clearHoverTimers();
  }, [clearHoverTimers]);

  const scheduleClose = useCallback(() => {
    clearHoverTimers();
    closeTimer.current = setTimeout(() => setHover(null), 180);
  }, [clearHoverTimers]);

  const seen = useRef<Set<string> | null>(null);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [unread, setUnread] = useState(0);
  const list = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!items.length) return;
    if (!seen.current) {
      seen.current = new Set(items.map((i) => i.id));
      return;
    }
    const added = items.filter((i) => !seen.current!.has(i.id)).map((i) => i.id);
    if (!added.length) return;
    added.forEach((id) => seen.current!.add(id));
    setFresh(new Set(added));
    if ((list.current?.scrollTop ?? 0) > 40 && scope === "latest") setUnread((n) => n + added.length);
  }, [items, scope]);

  const [scopeEl, setScopeEl] = useState<HTMLElement | null>(null);
  const [filterEl, setFilterEl] = useState<HTMLElement | null>(null);
  const allOn = kinds.size === FEED_KINDS.length;
  const menuPaper = {
    elevation: 0,
    sx: (t: import("@mui/material/styles").Theme) => ({
      mt: "0.5rem",
      p: "0.375rem",
      minWidth: "15.5rem",
      borderRadius: "1rem",
      backgroundColor: t.palette.surfaceBg.section,
      backgroundImage: "none",
      border: `0.0625rem solid ${t.palette.overlay.white16}`,
      boxShadow: "0 1rem 2.5rem rgba(0,0,0,0.45)",
    }),
  };

  return (
    <Box sx={{ display: "flex", flexDirection: "column", height: "100%", position: "relative" }}>
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", px: "0.875rem", py: "0.625rem", borderBottom: (t) => `0.0625rem solid ${t.palette.overlay.white08}`, flexShrink: 0 }}>
        <ButtonBase
          onClick={(e) => setScopeEl(e.currentTarget)}
          sx={{ gap: "0.25rem", pl: "0.75rem", pr: "0.5rem", height: "2rem", borderRadius: "0.625rem", fontSize: "0.875rem", fontWeight: 600, color: "common.black", backgroundColor: "surfaceBg.softInset", border: (t) => `0.0625rem solid ${t.palette.overlay.white08}`, "&:hover": { backgroundColor: "overlay.white08" } }}
        >
          {SCOPES.find((s) => s.id === scope)?.label}
          <KeyboardArrowDownRoundedIcon sx={{ fontSize: "1.125rem", color: "grey.200", transition: "transform 160ms ease", transform: scopeEl ? "rotate(180deg)" : "none" }} />
        </ButtonBase>
        <Box sx={{ display: "flex", alignItems: "center", gap: "0.375rem" }}>
          <Box sx={{ width: "0.4375rem", height: "0.4375rem", borderRadius: "50%", backgroundColor: failed ? DOWN : UP, animation: failed ? "none" : "seidarLive 1.6s ease-in-out infinite", "@keyframes seidarLive": { "0%,100%": { opacity: 1 }, "50%": { opacity: 0.3 } } }} />
          <Typography sx={{ fontSize: "0.75rem", color: "grey.200", mr: "0.375rem" }}>{failed ? "Offline" : "Live"}</Typography>
          <ButtonBase
            onClick={(e) => setFilterEl(e.currentTarget)}
            sx={{ gap: "0.25rem", px: "0.5rem", height: "2rem", borderRadius: "0.625rem", fontSize: "0.875rem", color: allOn ? "grey.200" : "primary.main", "&:hover": { color: "common.black", backgroundColor: "overlay.white08" } }}
          >
            <FilterAltOutlinedIcon sx={{ fontSize: "1.125rem" }} />
            Filter{allOn ? "" : ` (${kinds.size})`}
          </ButtonBase>
        </Box>
      </Box>

      <Menu anchorEl={scopeEl} open={!!scopeEl} onClose={() => setScopeEl(null)} slotProps={{ paper: menuPaper }} transitionDuration={180}>
        {SCOPES.map((s) => (
          <ButtonBase
            key={s.id}
            onClick={() => {
              pickScope(s.id);
              setScopeEl(null);
              list.current?.scrollTo({ top: 0 });
            }}
            sx={{ display: "flex", alignItems: "center", gap: "0.75rem", width: "100%", textAlign: "left", px: "0.75rem", py: "0.625rem", borderRadius: "0.625rem", "&:hover": { backgroundColor: "overlay.white08" } }}
          >
            <Box sx={{ flex: 1 }}>
              <Typography sx={{ fontSize: "0.9375rem", fontWeight: 600, color: "common.black" }}>{s.label}</Typography>
              <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }}>{s.hint}</Typography>
            </Box>
            {scope === s.id && <CheckRoundedIcon sx={{ fontSize: "1.125rem", color: "primary.main" }} />}
          </ButtonBase>
        ))}
      </Menu>

      <Menu anchorEl={filterEl} open={!!filterEl} onClose={() => setFilterEl(null)} anchorOrigin={{ vertical: "bottom", horizontal: "right" }} transformOrigin={{ vertical: "top", horizontal: "right" }} slotProps={{ paper: menuPaper }} transitionDuration={180}>
        <ButtonBase
          onClick={() => saveKinds(allOn ? new Set() : new Set(FEED_KINDS.map((k) => k.id)))}
          sx={{ width: "100%", justifyContent: "flex-start", px: "0.75rem", py: "0.5rem", borderRadius: "0.625rem", fontSize: "0.9375rem", fontWeight: 600, color: "primary.main", "&:hover": { backgroundColor: "overlay.white08" } }}
        >
          {allOn ? "Deselect all" : "Select all"}
        </ButtonBase>
        <Box sx={{ height: "0.0625rem", my: "0.25rem", mx: "0.5rem", backgroundColor: "overlay.white08" }} />
        {FEED_KINDS.map((k) => {
          const on = kinds.has(k.id);
          return (
            <ButtonBase
              key={k.id}
              onClick={() => {
                const n = new Set(kinds);
                if (on) n.delete(k.id);
                else n.add(k.id);
                saveKinds(n);
              }}
              sx={{ display: "flex", alignItems: "center", gap: "0.75rem", width: "100%", textAlign: "left", px: "0.75rem", py: "0.5rem", borderRadius: "0.625rem", "&:hover": { backgroundColor: "overlay.white08" } }}
            >
              <Box sx={{ flex: 1 }}>
                <Typography sx={{ fontSize: "0.9375rem", color: "common.black" }}>{k.label}</Typography>
                <Typography sx={{ fontSize: "0.6875rem", color: "grey.200" }}>{k.hint}</Typography>
              </Box>
              <Box
                sx={{
                  width: "1.25rem",
                  height: "1.25rem",
                  borderRadius: "0.375rem",
                  display: "grid",
                  placeItems: "center",
                  flexShrink: 0,
                  transition: "background-color 140ms ease, border-color 140ms ease",
                  backgroundColor: on ? "primary.main" : "transparent",
                  border: (t) => `0.125rem solid ${on ? t.palette.primary.main : t.palette.overlay.white40}`,
                }}
              >
                {on && <CheckRoundedIcon sx={{ fontSize: "0.9375rem", color: "#fff" }} />}
              </Box>
            </ButtonBase>
          );
        })}
      </Menu>

      {unread > 0 && (
        <ButtonBase
          onClick={() => {
            list.current?.scrollTo({ top: 0, behavior: "smooth" });
            setUnread(0);
          }}
          sx={{
            position: "absolute",
            top: "3.5rem",
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 3,
            px: "0.875rem",
            height: "1.875rem",
            borderRadius: "999rem",
            fontSize: "0.8125rem",
            fontWeight: 600,
            color: "#fff",
            backgroundColor: "primary.main",
            boxShadow: "0 0.5rem 1.25rem rgba(0,0,0,0.35)",
            "@keyframes seidarPillIn": { from: { opacity: 0, transform: "translate(-50%, -0.5rem)" }, to: { opacity: 1, transform: "translate(-50%, 0)" } },
            animation: "seidarPillIn 240ms ease-out",
          }}
        >
          ↑ {unread} new
        </ButtonBase>
      )}

      <Box
        ref={list}
        onScroll={(e) => {
          setHover(null);
          if ((e.currentTarget.scrollTop ?? 0) < 20 && unread) setUnread(0);
        }}
        sx={{ flex: 1, minHeight: 0, overflowY: "auto", overscrollBehaviorY: "contain", contain: "content", pb: "0.5rem", scrollbarWidth: "thin" }}
      >
        {recap && scope !== "watching" && <Recap recap={recap} />}
        {loading && !items.length ? (
          <Box sx={{ p: "0.75rem", display: "grid", gap: "0.75rem" }}>
            {Array.from({ length: 7 }, (_, i) => (
              <Shimmer key={i} on width="100%" height="3.75rem" />
            ))}
          </Box>
        ) : !items.length ? (
          <Box sx={{ p: "2.5rem 1.25rem", textAlign: "center" }}>
            <Typography sx={{ fontSize: "0.9375rem", color: "common.black", fontWeight: 600 }}>
              {failed ? "The feed didn't load" : scope === "watching" ? "Nothing about your watchlist yet" : kinds.size ? "Quiet right now" : "Everything is filtered out"}
            </Typography>
            <Typography sx={{ mt: "0.375rem", fontSize: "0.8125rem", color: "grey.200" }}>
              {failed
                ? "Retrying every 20 seconds."
                : scope === "watching"
                  ? "Star tokens or watch wallets, and their activity shows here."
                  : kinds.size
                    ? "New activity appears here as it happens."
                    : "Turn some kinds back on in Filter."}
            </Typography>
          </Box>
        ) : (
          items.map((it) => (
            <FeedRow key={it.id} it={it} fresh={fresh.has(it.id)} names={names} assetByCode={assetByCode} hover={hoverHandlers} />
          ))
        )}
      </Box>

      <WalletHoverCard
        open={!!hover}
        anchorEl={hover?.el ?? null}
        address={hover?.address ?? null}
        label={hover?.label ?? null}
        marketAssets={assets}
        placement="left-start"
        onCardEnter={keepHover}
        onCardLeave={scheduleClose}
      />
    </Box>
  );
}
