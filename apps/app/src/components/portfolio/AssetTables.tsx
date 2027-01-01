"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Box from "@mui/material/Box";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { styled } from "@mui/material/styles";
import DataTable, { type Column } from "@/components/common/DataTable";
import { PlainCard } from "@/components/common/SectionCard";
import Shimmer from "@/components/common/Shimmer";
import Tabs, { type TabItem } from "@/components/common/Tabs";
import TokenComponent from "@/components/common/TokenComponent";
import TokenName from "@/components/common/TokenName";
import TokenLogo, { PairLogos } from "@/components/common/TokenLogo";
import { usePerpsAccounts } from "@/components/trade/perps/usePerps";
import { LEND_PROTOCOLS, poolHref as lendHref, type LendProtocol } from "@/components/earn/lendData";
import { poolHref as lpHref, venueMeta } from "@/components/earn/poolData";
import { vaultHref, vaultProtocol } from "@/components/earn/vaultData";
import { formatAmount, formatUsd, shortAddress } from "@/lib/format";
import { PREDICT_ENABLED } from "@/lib/features";
import type { BorrowRow, Portfolio, SupplyRow, VaultRow } from "@/portfolio/usePortfolio";
import { usePriceChanges } from "@/portfolio/useSeries";
import type { TokenBalance } from "@/wallet/useBalances";
import { displayMeta } from "@/lib/wallets";
import { useWallet, walletLabel, type LinkedWallet } from "@/wallet/WalletContext";
import { WalletAvatar } from "@/components/wallet/WalletParts";
import PerpsPositions from "./PerpsPositions";
import PredictPositions from "./PredictPositions";
import { fmtCents, usePredictPortfolios } from "@/components/predict/usePredict";

const Root = styled(PlainCard)({ position: "relative" });

const TABS: TabItem[] = [
  { id: "all", label: "All" },
  { id: "assets", label: "Assets" },
  { id: "supplied", label: "Supplied" },
  { id: "borrowed", label: "Borrowed" },
  { id: "vaults", label: "Vaults" },
  { id: "perps", label: "Perps" },
  ...(PREDICT_ENABLED ? [{ id: "predict", label: "Predict" }] : []),
];

/** `busy`: updating after a transaction, so the figure shows the loading shimmer instead. */
const Num = ({ children, tip, color = "black.main100", busy = false }: { children: React.ReactNode; tip?: string; color?: string; busy?: boolean }) =>
  busy ? (
    <Shimmer on width="4.5rem" />
  ) : (
    <Tooltip placement="top" arrow title={tip ?? ""}>
      <Typography variant="body1" color={color} sx={{ display: "inline-block", cursor: "default" }}>
        {children}
      </Typography>
    </Tooltip>
  );

const pctText = (v: number) => `${v.toFixed(2)}%`;

/** Logo for a protocol id (lending, LP venue, vault curator, Zenex); null when unknown. */
const protocolLogo = (id: string): string | null =>
  LEND_PROTOCOLS[id as LendProtocol]?.logo || venueMeta(id).logo || vaultProtocol(id).logo || (id === "zenex" ? "/protocols/zenex.png" : null);

/** Protocol name with its logo in front, about the height of the text. */
function ProtocolCell({ id, name }: { id: string; name: string }) {
  const logo = protocolLogo(id);
  return (
    <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.5rem" }}>
      {logo && <Box component="img" src={logo} alt="" sx={{ width: "1.125rem", height: "1.125rem", borderRadius: "50%", objectFit: "cover", flexShrink: 0 }} />}
      <Num>{name}</Num>
    </Box>
  );
}

/** The wallet apps behind `addresses` (Varial, LOBSTR, ...), one entry per app. */
function walletApps(addresses: string[], wallets: LinkedWallet[]) {
  const apps = new Map<string, LinkedWallet>();
  for (const a of addresses) {
    const w = wallets.find((x) => x.address === a);
    if (!w) continue;
    const name = displayMeta(w.walletId, w.peer)?.name ?? "Wallet";
    if (!apps.has(name)) apps.set(name, w);
  }
  return [...apps.entries()].map(([name, w]) => ({ name, wallet: w }));
}

/** Wallet holdings: "Wallet", with the logo of the wallet app(s) holding the token. */
function WalletAppCell({ apps }: { apps: ReturnType<typeof walletApps> }) {
  if (!apps.length) return <Num>Wallet</Num>;
  return (
    <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.5rem" }}>
      <Box sx={{ display: "inline-flex", "& > *:not(:first-of-type)": { ml: "-0.25rem" } }}>
        {apps.map((a) => (
          <WalletAvatar key={a.name} walletId={a.wallet.walletId} peer={a.wallet.peer} size="1.125rem" />
        ))}
      </Box>
      <Num>Wallet</Num>
    </Box>
  );
}

const lendLink = (r: { protocol: string; pool: string; contract?: string; code: string; account?: string }, mode: "withdraw" | "repay") =>
  r.protocol === "blend" || r.protocol === "xoxno" || r.protocol === "precept"
    ? lendHref({ protocol: r.protocol as LendProtocol, pool: r.pool }, { asset: r.contract ?? r.code, mode, account: r.account })
    : null;
const supplyLink = (r: SupplyRow) => (r.kind === "lp" ? lpHref({ protocol: r.protocol as never, address: r.pool }, "withdraw") : lendLink(r, "withdraw"));

function WalletCell({ address }: { address: string }) {
  const { wallets } = useWallet();
  const w = wallets.find((x) => x.address === address);
  return (
    <Tooltip placement="top" arrow title={address}>
      <Typography variant="body3" color="black.main100" sx={{ cursor: "default" }}>
        {w ? walletLabel(w) : shortAddress(address)}
      </Typography>
    </Tooltip>
  );
}

const token = (code: string, issuer: string | null, subtitle?: string) => (
  <TokenComponent
    header={code}
    subtitle={subtitle ?? (issuer ? shortAddress(issuer) : code === "XLM" ? "Stellar Lumens" : "")}
    token={{ code: code, issuer: issuer }}
    linked
    isTooltip
    maxTextWidth="11rem"
  />
);

/** One line of the "All" tab: anything the portfolio holds, owes or has open. */
type AllRow = {
  id: string;
  kind: "Wallet" | "Supplied" | "Liquidity" | "Vault" | "Borrowed" | "Perps" | "Predict";
  asset: React.ReactNode;
  protocol: string;
  /** Wallet rows: the wallet apps holding the token (shown instead of a protocol logo). */
  apps?: ReturnType<typeof walletApps>;
  /** Protocol id, for the logo. */
  protocolId: string;
  /** Where clicking the row goes (the position's page); null for wallet holdings. */
  href: string | null;
  amount: string;
  amountTip?: string;
  /** Signed: debt counts against the portfolio. Null when the token has no reliable price. */
  usd: number | null;
  wallet: string;
};

const KIND_COLOR: Record<AllRow["kind"], string> = {
  Wallet: "grey.200",
  Supplied: "green.main",
  Liquidity: "green.main",
  Vault: "green.main",
  Borrowed: "error.main",
  Perps: "orange.main",
  Predict: "primary.main",
};

const MOBILE_LABEL_SX = {
  fontSize: "11.5px",
  lineHeight: "14px",
  fontWeight: 500,
  color: "grey.200",
  mb: "3px",
} as const;

const MOBILE_VAL_SX = {
  fontSize: "13px",
  lineHeight: "18px",
  fontWeight: 600,
  fontVariantNumeric: "tabular-nums",
} as const;

function MobileBadge({ label, color }: { label: string; color: string }) {
  return (
    <Box
      component="span"
      sx={{
        display: "inline-flex",
        alignItems: "center",
        px: "7px",
        py: "1.5px",
        borderRadius: "9999px",
        border: "1px solid rgba(255, 255, 255, 0.12)",
        backgroundColor: "rgba(255, 255, 255, 0.03)",
        fontSize: "11px",
        lineHeight: "14px",
        fontWeight: 600,
        color,
        whiteSpace: "nowrap",
      }}
    >
      {label}
    </Box>
  );
}

function MobileProtocol({ id, name, apps }: { id?: string; name: string; apps?: ReturnType<typeof walletApps> }) {
  if (apps && apps.length > 0) {
    return (
      <Box sx={{ display: "inline-flex", alignItems: "center", gap: "6px", maxWidth: "100%", minWidth: 0 }}>
        <Box sx={{ display: "inline-flex", flexShrink: 0, "& > *:not(:first-of-type)": { ml: "-4px" } }}>
          {apps.map((a) => (
            <WalletAvatar key={a.name} walletId={a.wallet.walletId} peer={a.wallet.peer} size="16px" />
          ))}
        </Box>
        <Typography sx={{ ...MOBILE_VAL_SX, color: "common.black" }} noWrap>
          Wallet
        </Typography>
      </Box>
    );
  }
  const logo = id ? protocolLogo(id) : null;
  return (
    <Box sx={{ display: "inline-flex", alignItems: "center", gap: "6px", maxWidth: "100%", minWidth: 0 }}>
      {logo && <Box component="img" src={logo} alt="" sx={{ width: "16px", height: "16px", borderRadius: "50%", objectFit: "cover", flexShrink: 0 }} />}
      <Typography sx={{ ...MOBILE_VAL_SX, color: "common.black" }} noWrap>
        {name}
      </Typography>
    </Box>
  );
}

function MobileMetric({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Box sx={{ minWidth: 0, display: "flex", flexDirection: "column" }}>
      <Typography sx={MOBILE_LABEL_SX} noWrap>
        {label}
      </Typography>
      <Box sx={{ minWidth: 0, overflow: "hidden" }}>{children}</Box>
    </Box>
  );
}

export default function AssetTables({ portfolio, height, readOnly }: { portfolio: Portfolio; /** Fixed card height; tables scroll inside. */ height?: string; /** Someone else's portfolio: show the rows, no actions. */ readOnly?: boolean }) {
  const [tab, setTab] = useState("all");
  const router = useRouter();
  const { wallets } = useWallet();
  // Opens a position's page.
  const open = (href: string | null) => {
    if (!href || readOnly) return;
    router.push(href);
  };
  const perps = usePerpsAccounts(portfolio.addresses);
  const predict = usePredictPortfolios(PREDICT_ENABLED ? portfolio.addresses : []);
  const { changes } = usePriceChanges(portfolio.exposures, "1d");
  const multi = portfolio.addresses.length > 1;
  // Which figures are updating after a transaction.
  const busyOf = (kind: AllRow["kind"]) =>
    kind === "Wallet"
      ? portfolio.assetsRefreshing
      : kind === "Vault"
        ? portfolio.vaultsRefreshing
        : kind === "Liquidity"
          ? portfolio.lpRefreshing
          : kind === "Perps" || kind === "Predict"
            ? false
            : portfolio.lendingRefreshing;

  const supplyAssetCell = (r: SupplyRow) =>
    r.kind === "lp" ? (
      <Box sx={{ display: "flex", alignItems: "center", gap: "0.625rem" }}>
        <PairLogos legs={r.legs ?? []} />
        <Typography variant="body3" color="common.black">
          {r.code}
        </Typography>
      </Box>
    ) : (
      token(r.code, r.issuer)
    );

  // Assets: one row per token per wallet, so a multi-wallet portfolio shows where each holding sits.
  const assetRows: (TokenBalance & { wallet: string })[] = [];
  for (const t of portfolio.assets) assetRows.push({ ...t, wallet: "" });

  // All: every category in one list, largest value first.
  const allRows: AllRow[] = [
    ...portfolio.assets.map((r): AllRow => {
      const apps = walletApps(r.holders ?? [], wallets);
      return {
        id: `a:${r.code}:${r.issuer}`,
        kind: "Wallet",
        asset: token(r.code, r.issuer),
        protocol: "Wallet",
        apps,
        protocolId: "",
        href: null,
        amount: `${formatAmount(r.amount)} ${r.code}`,
        amountTip: String(r.amount),
        usd: r.listed && r.price != null ? r.usd : null,
        wallet: "",
      };
    }),
    ...portfolio.supplied.map((r, i): AllRow => ({
      id: `s:${r.wallet}:${r.pool}:${r.code}:${i}`,
      kind: r.kind === "lp" ? "Liquidity" : "Supplied",
      asset: supplyAssetCell(r),
      protocol: r.kind === "lp" ? `${r.label} pool` : r.label,
      protocolId: r.protocol,
      href: supplyLink(r),
      amount:
        r.kind === "lp"
          ? (r.legs ?? []).map((l) => `${formatAmount(l.amount, 4)} ${l.code}`).join(" + ")
          : r.amount != null
            ? `${formatAmount(r.amount)} ${r.code}`
            : "—",
      usd: r.usd,
      wallet: r.wallet,
    })),
    ...portfolio.vaults.map((r): AllRow => ({
      id: `v:${r.wallet}:${r.vault}`,
      kind: "Vault",
      asset: token(r.underlying[0]?.code ?? "V", r.underlying[0]?.issuer ?? null, r.name),
      protocol: vaultProtocol(r.protocol).name,
      protocolId: r.protocol,
      href: vaultHref(r.vault, "withdraw"),
      amount: r.underlying.map((u) => `${formatAmount(u.amount, 4)} ${u.code}`).join(" + ") || "—",
      usd: r.usd,
      wallet: r.wallet,
    })),
    ...portfolio.borrowed.map((r, i): AllRow => ({
      id: `b:${r.wallet}:${r.pool}:${r.code}:${i}`,
      kind: "Borrowed",
      asset: token(r.code, r.issuer),
      protocol: r.protocol === "blend" ? "Blend" : r.protocol === "precept" ? "Precept" : "XOXNO",
      protocolId: r.protocol,
      href: lendLink(r, "repay"),
      amount: r.amount != null ? `${formatAmount(r.amount)} ${r.code}` : "—",
      usd: -r.usd,
      wallet: r.wallet,
    })),
    ...portfolio.addresses.flatMap((a) =>
      (perps.byAddress[`zenex:acct:${a}`]?.positions ?? []).map(
        (p): AllRow => ({
          id: `p:${a}:${p.side}`,
          kind: "Perps",
          asset: (
            <Box sx={{ display: "flex", alignItems: "center", gap: "0.625rem" }}>
              <TokenLogo code="XLM" size="2.25rem" />
              <Typography variant="body3" color="common.black">
                XLM/USD{" "}
                <Box component="span" sx={{ color: p.side === "long" ? "green.main" : "error.main", textTransform: "capitalize" }}>
                  {p.side}
                </Box>
              </Typography>
            </Box>
          ),
          protocol: "Zenex",
          protocolId: "zenex",
          href: "/trade/perps",
          amount: `${formatAmount(p.size, 2)} XLM · ${p.leverage.toFixed(1)}x`,
          // What the position is worth to the wallet: its margin plus unrealized PnL.
          usd: p.margin + p.netPnl,
          wallet: a,
        }),
      ),
    ),
    ...(PREDICT_ENABLED
      ? portfolio.addresses.flatMap((a) => {
          const pred = predict.byAddress[`predict:acct:${a}`];
          if (!pred?.ok) return [];
          const rows = [...(pred.claimable ?? []), ...(pred.open ?? []), ...(pred.resolving ?? [])].map(
            (pos): AllRow => ({
              id: `pr:${a}:${pos.tokenId}`,
              kind: "Predict",
              asset: (
                <Box sx={{ display: "flex", alignItems: "center", gap: "0.625rem" }}>
                  {pos.image && (
                    <Box
                      component="img"
                      src={pos.image}
                      alt=""
                      sx={{ width: "2.25rem", height: "2.25rem", borderRadius: "0.5rem", objectFit: "cover", flexShrink: 0 }}
                    />
                  )}
                  <Typography variant="body3" color="common.black" noWrap sx={{ maxWidth: "15rem" }}>
                    {pos.title}{" "}
                    <Box component="span" sx={{ color: pos.outcome.toLowerCase().includes("no") ? "error.main" : "green.main", fontWeight: 700 }}>
                      {pos.outcome}
                    </Box>
                  </Typography>
                </Box>
              ),
              protocol: "Polymarket",
              protocolId: "polymarket",
              href: `/trade/predict?event=${encodeURIComponent(pos.eventSlug)}`,
              amount: `${formatAmount(pos.shares, 1)} @ ${fmtCents(pos.curPrice)}`,
              usd: pos.valueUsd,
              wallet: a,
            }),
          );
          if ((pred.cash?.totalCashUsd ?? 0) >= 0.5) {
            rows.push({
              id: `pr-cash:${a}`,
              kind: "Predict",
              asset: (
                <Typography variant="body3" color="common.black">
                  Predict Credit (Polygon Safe)
                </Typography>
              ),
              protocol: "Polymarket",
              protocolId: "polymarket",
              href: "/trade/predict",
              amount: `${formatAmount(pred.cash.totalCashUsd, 2)} USDC`,
              usd: pred.cash.totalCashUsd,
              wallet: a,
            });
          }
          return rows;
        })
      : []),
  ];

  // Overall gross positive portfolio balance so every asset/position share reflects % of total balance.
  const grossPositiveUsd = allRows.reduce((s, r) => s + (r.usd != null && r.usd > 0 ? r.usd : 0), 0);
  const overallTotal = grossPositiveUsd > 0 ? grossPositiveUsd : Math.max(0, portfolio.totals.totalUsd);
  const allocPct = (usd: number | null | undefined) =>
    usd != null && Number.isFinite(usd) && overallTotal > 0 ? (Math.abs(usd) / overallTotal) * 100 : null;

  const assetCols: Column<TokenBalance & { wallet: string }>[] = [
    { id: "token", header: "Token", cell: (r) => token(r.code, r.issuer) },
    { id: "balance", header: "Actual Balance", cell: (r) => <Num tip={String(r.amount)} busy={portfolio.assetsRefreshing}>{formatAmount(r.amount)}</Num> },
    {
      id: "usd",
      header: "USD Balance",
      cell: (r) => (
        <Num color="common.black" tip={r.listed ? undefined : "Unlisted token: no reliable price"} busy={portfolio.assetsRefreshing}>
          {r.listed && r.price != null ? formatUsd(r.usd) : "—"}
        </Num>
      ),
    },
    {
      id: "change",
      header: "Change 24h",
      cell: (r) => {
        const c = changes[!r.issuer && r.code === "XLM" ? "native" : `${r.code}:${r.issuer}`];
        if (c == null) return <Num>—</Num>;
        return (
          <Num color={c >= 0 ? "green.main" : "error.main"} tip={`${c.toFixed(4)}%`}>
            {c > 0 ? "+" : ""}
            {pctText(c)}
          </Num>
        );
      },
    },
    {
      id: "alloc",
      header: "Allocation",
      cell: (r) => {
        const p = allocPct(r.listed && r.price != null ? r.usd : null);
        return <Num busy={portfolio.assetsRefreshing}>{p == null ? "—" : pctText(p)}</Num>;
      },
      sortValue: (r) => allocPct(r.listed && r.price != null ? r.usd : null) ?? -1,
    },
  ];

  const supplyCols: Column<SupplyRow>[] = [
    {
      id: "token",
      header: "Asset",
      cell: supplyAssetCell,
    },
    { id: "protocol", header: "Protocol", cell: (r) => <ProtocolCell id={r.protocol} name={r.kind === "lp" ? `${r.label} pool` : r.label} /> },
    {
      id: "amount",
      header: "Amount",
      cell: (r) =>
        r.kind === "lp" ? (
          <Num busy={portfolio.lpRefreshing}>{(r.legs ?? []).map((l) => `${formatAmount(l.amount, 4)} ${l.code}`).join(" + ")}</Num>
        ) : (
          <Num busy={portfolio.lendingRefreshing}>
            {r.amount != null ? (
              <>
                {formatAmount(r.amount)} <TokenName code={r.code} issuer={r.issuer} contract={r.contract} />
              </>
            ) : (
              "—"
            )}
          </Num>
        ),
    },
    {
      id: "usd",
      header: "USD Value",
      cell: (r) => (
        <Num color="common.black" busy={r.kind === "lp" ? portfolio.lpRefreshing : portfolio.lendingRefreshing}>
          {formatUsd(r.usd)}
        </Num>
      ),
    },
    {
      id: "alloc",
      header: "Allocation",
      cell: (r) => {
        const p = allocPct(r.usd);
        return <Num busy={r.kind === "lp" ? portfolio.lpRefreshing : portfolio.lendingRefreshing}>{p == null ? "—" : pctText(p)}</Num>;
      },
      sortValue: (r) => allocPct(r.usd) ?? -1,
    },
    ...(multi ? [{ id: "wallet", header: "Wallet", cell: (r: SupplyRow) => <WalletCell address={r.wallet} /> }] : []),
  ];

  const borrowCols: Column<BorrowRow>[] = [
    { id: "token", header: "Asset", cell: (r) => token(r.code, r.issuer) },
    { id: "protocol", header: "Protocol", cell: (r) => <ProtocolCell id={r.protocol} name={r.protocol === "blend" ? "Blend" : r.protocol === "precept" ? "Precept" : "XOXNO"} /> },
    { id: "amount", header: "Debt", cell: (r) => <Num busy={portfolio.lendingRefreshing}>{r.amount != null ? `${formatAmount(r.amount)} ${r.code}` : "—"}</Num> },
    { id: "usd", header: "USD Value", cell: (r) => <Num color="error.main" busy={portfolio.lendingRefreshing}>{formatUsd(r.usd)}</Num> },
    {
      id: "alloc",
      header: "Allocation",
      cell: (r) => {
        const p = allocPct(r.usd);
        return (
          <Num color="error.main" busy={portfolio.lendingRefreshing}>
            {p == null ? "—" : pctText(p)}
          </Num>
        );
      },
      sortValue: (r) => allocPct(r.usd) ?? -1,
    },
    ...(multi ? [{ id: "wallet", header: "Wallet", cell: (r: BorrowRow) => <WalletCell address={r.wallet} /> }] : []),
  ];

  const vaultCols: Column<VaultRow>[] = [
    {
      id: "vault",
      header: "Vault",
      cell: (r) => token(r.underlying[0]?.code ?? "V", r.underlying[0]?.issuer ?? null, r.protocol),
    },
    { id: "name", header: "Name", cell: (r) => <Num color="common.black">{r.name}</Num> },
    { id: "protocol", header: "Protocol", cell: (r) => <ProtocolCell id={r.protocol} name={vaultProtocol(r.protocol).name} /> },
    {
      id: "underlying",
      header: "Underlying",
      cell: (r) => <Num busy={portfolio.vaultsRefreshing}>{r.underlying.map((u) => `${formatAmount(u.amount, 4)} ${u.code}`).join(" + ") || "—"}</Num>,
    },
    { id: "usd", header: "USD Value", cell: (r) => <Num color="common.black" busy={portfolio.vaultsRefreshing}>{formatUsd(r.usd)}</Num> },
    {
      id: "alloc",
      header: "Allocation",
      cell: (r) => {
        const p = allocPct(r.usd);
        return <Num busy={portfolio.vaultsRefreshing}>{p == null ? "—" : pctText(p)}</Num>;
      },
      sortValue: (r) => allocPct(r.usd) ?? -1,
    },
    ...(multi ? [{ id: "wallet", header: "Wallet", cell: (r: VaultRow) => <WalletCell address={r.wallet} /> }] : []),
  ];

  const allCols: Column<AllRow>[] = [
    { id: "asset", header: "Asset", cell: (r) => r.asset },
    {
      id: "kind",
      header: "Type",
      cell: (r) => <Num color={KIND_COLOR[r.kind]}>{r.kind}</Num>,
      sortValue: (r) => r.kind,
    },
    { id: "protocol", header: "Protocol", cell: (r) => (r.apps ? <WalletAppCell apps={r.apps} /> : <ProtocolCell id={r.protocolId} name={r.protocol} />), sortValue: (r) => r.protocol },
    { id: "amount", header: "Amount", cell: (r) => <Num tip={r.amountTip} busy={busyOf(r.kind)}>{r.amount}</Num> },
    {
      id: "usd",
      header: "USD Value",
      cell: (r) =>
        r.usd == null ? (
          <Num tip="Unlisted token: no reliable price">—</Num>
        ) : (
          <Num color={r.usd < 0 ? "error.main" : "common.black"} tip={r.kind === "Perps" ? "Margin plus unrealized PnL" : undefined} busy={busyOf(r.kind)}>
            {r.usd < 0 ? `-${formatUsd(-r.usd)}` : formatUsd(r.usd)}
          </Num>
        ),
      sortValue: (r) => r.usd ?? -Infinity,
    },
    {
      id: "alloc",
      header: "Allocation",
      cell: (r) => {
        const p = allocPct(r.usd);
        return (
          <Num color={r.usd != null && r.usd < 0 ? "error.main" : "black.main100"} busy={busyOf(r.kind)}>
            {p == null ? "—" : pctText(p)}
          </Num>
        );
      },
      sortValue: (r) => allocPct(r.usd) ?? -1,
    },
    ...(multi ? [{ id: "wallet", header: "Wallet", cell: (r: AllRow) => (r.wallet ? <WalletCell address={r.wallet} /> : <Num>All wallets</Num>) }] : []),
  ];
  const allLoading =
    allRows.length === 0 &&
    (portfolio.assetsLoading ||
      portfolio.positionsLoading ||
      portfolio.lendingLoading ||
      portfolio.vaultsLoading ||
      perps.loading ||
      (PREDICT_ENABLED && predict.loading));

  const cardSx = (isLast: boolean, clickable: boolean) => ({
    display: "flex",
    flexDirection: "column",
    gap: "12px",
    px: "6px",
    py: "14px",
    minWidth: 0,
    cursor: clickable ? "pointer" : "default",
    borderBottom: isLast ? "none" : "1px solid rgba(255, 255, 255, 0.07)",
    transition: "background-color 120ms ease",
    ...(clickable && { "&:active": { backgroundColor: "rgba(255, 255, 255, 0.035)" } }),
  });

  const renderAllMobile = (r: AllRow, _i: number, isLast: boolean) => {
    const busy = busyOf(r.kind);
    const p = allocPct(r.usd);
    const clickable = !readOnly && !!r.href;
    return (
      <Box onClick={clickable ? () => open(r.href) : undefined} sx={cardSx(isLast, clickable)}>
        <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", minWidth: 0 }}>
          <Box sx={{ minWidth: 0, flex: 1, overflow: "hidden" }}>{r.asset}</Box>
          <Box sx={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: "4px", flexShrink: 0 }}>
            {busy ? (
              <Shimmer on width="4rem" />
            ) : (
              <Typography sx={{ fontSize: "14.5px", lineHeight: "19px", fontWeight: 600, fontVariantNumeric: "tabular-nums", color: r.usd != null && r.usd < 0 ? "error.main" : "common.black" }} noWrap>
                {r.usd == null ? "—" : r.usd < 0 ? `-${formatUsd(-r.usd)}` : formatUsd(r.usd)}
              </Typography>
            )}
            <MobileBadge label={r.kind} color={KIND_COLOR[r.kind]} />
          </Box>
        </Box>
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: multi ? "repeat(2, minmax(0, 1fr))" : "minmax(0, 0.85fr) minmax(0, 1.45fr) minmax(0, 0.7fr)",
            columnGap: "10px",
            rowGap: "10px",
          }}
        >
          <MobileMetric label="Protocol">
            <MobileProtocol id={r.protocolId} name={r.protocol} apps={r.apps} />
          </MobileMetric>
          <MobileMetric label="Amount">
            {busy ? (
              <Shimmer on width="4rem" />
            ) : (
              <Typography sx={{ ...MOBILE_VAL_SX, color: "common.black" }} noWrap title={r.amountTip ?? r.amount}>
                {r.amount}
              </Typography>
            )}
          </MobileMetric>
          <MobileMetric label="Allocation">
            {busy ? (
              <Shimmer on width="3rem" />
            ) : (
              <Typography sx={{ ...MOBILE_VAL_SX, color: r.usd != null && r.usd < 0 ? "error.main" : "common.black" }} noWrap>
                {p == null ? "—" : pctText(p)}
              </Typography>
            )}
          </MobileMetric>
          {multi && (
            <MobileMetric label="Wallet">
              {r.wallet ? <WalletCell address={r.wallet} /> : <Typography sx={{ ...MOBILE_VAL_SX, color: "grey.200" }} noWrap>All wallets</Typography>}
            </MobileMetric>
          )}
        </Box>
      </Box>
    );
  };

  const renderAssetMobile = (r: TokenBalance & { wallet: string }, _i: number, isLast: boolean) => {
    const c = changes[!r.issuer && r.code === "XLM" ? "native" : `${r.code}:${r.issuer}`];
    const p = allocPct(r.listed && r.price != null ? r.usd : null);
    return (
      <Box sx={cardSx(isLast, false)}>
        <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", minWidth: 0 }}>
          <Box sx={{ minWidth: 0, flex: 1, overflow: "hidden" }}>{token(r.code, r.issuer)}</Box>
          <Box sx={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: "2px", flexShrink: 0 }}>
            {portfolio.assetsRefreshing ? (
              <Shimmer on width="4rem" />
            ) : (
              <Typography sx={{ fontSize: "14.5px", lineHeight: "19px", fontWeight: 600, fontVariantNumeric: "tabular-nums", color: "common.black" }} noWrap>
                {r.listed && r.price != null ? formatUsd(r.usd) : "—"}
              </Typography>
            )}
            <Typography
              sx={{
                fontSize: "12px",
                lineHeight: "16px",
                fontWeight: 500,
                fontVariantNumeric: "tabular-nums",
                color: c == null ? "grey.200" : c >= 0 ? "green.main" : "error.main",
              }}
              noWrap
            >
              {c == null ? "—" : `${c > 0 ? "+" : ""}${pctText(c)}`}
            </Typography>
          </Box>
        </Box>
        <Box sx={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "10px" }}>
          <MobileMetric label="Balance">
            {portfolio.assetsRefreshing ? (
              <Shimmer on width="3.5rem" />
            ) : (
              <Typography sx={{ ...MOBILE_VAL_SX, color: "common.black" }} noWrap>
                {formatAmount(r.amount)}
              </Typography>
            )}
          </MobileMetric>
          <MobileMetric label="Change 24h">
            <Typography sx={{ ...MOBILE_VAL_SX, color: c == null ? "grey.200" : c >= 0 ? "green.main" : "error.main" }} noWrap>
              {c == null ? "—" : `${c > 0 ? "+" : ""}${pctText(c)}`}
            </Typography>
          </MobileMetric>
          <MobileMetric label="Allocation">
            {portfolio.assetsRefreshing ? (
              <Shimmer on width="3rem" />
            ) : (
              <Typography sx={{ ...MOBILE_VAL_SX, color: "common.black" }} noWrap>
                {p == null ? "—" : pctText(p)}
              </Typography>
            )}
          </MobileMetric>
        </Box>
      </Box>
    );
  };

  const renderSupplyMobile = (r: SupplyRow, _i: number, isLast: boolean) => {
    const busy = r.kind === "lp" ? portfolio.lpRefreshing : portfolio.lendingRefreshing;
    const p = allocPct(r.usd);
    const href = supplyLink(r);
    const clickable = !readOnly && !!href;
    return (
      <Box onClick={clickable ? () => open(href) : undefined} sx={cardSx(isLast, clickable)}>
        <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", minWidth: 0 }}>
          <Box sx={{ minWidth: 0, flex: 1, overflow: "hidden" }}>{supplyAssetCell(r)}</Box>
          <Box sx={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: "4px", flexShrink: 0 }}>
            {busy ? (
              <Shimmer on width="4rem" />
            ) : (
              <Typography sx={{ fontSize: "14.5px", lineHeight: "19px", fontWeight: 600, fontVariantNumeric: "tabular-nums", color: "common.black" }} noWrap>
                {formatUsd(r.usd)}
              </Typography>
            )}
            <MobileBadge label={r.kind === "lp" ? "Liquidity" : "Supplied"} color="green.main" />
          </Box>
        </Box>
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: multi ? "repeat(2, minmax(0, 1fr))" : "minmax(0, 0.85fr) minmax(0, 1.45fr) minmax(0, 0.7fr)",
            columnGap: "10px",
            rowGap: "10px",
          }}
        >
          <MobileMetric label="Protocol">
            <MobileProtocol id={r.protocol} name={r.kind === "lp" ? `${r.label} pool` : r.label} />
          </MobileMetric>
          <MobileMetric label="Amount">
            {busy ? (
              <Shimmer on width="4rem" />
            ) : (
              <Typography sx={{ ...MOBILE_VAL_SX, color: "common.black" }} noWrap>
                {r.kind === "lp"
                  ? (r.legs ?? []).map((l) => `${formatAmount(l.amount, 4)} ${l.code}`).join(" + ")
                  : r.amount != null
                    ? (
                      <>
                        {formatAmount(r.amount)} <TokenName code={r.code} issuer={r.issuer} contract={r.contract} />
                      </>
                    )
                    : "—"}
              </Typography>
            )}
          </MobileMetric>
          <MobileMetric label="Allocation">
            {busy ? (
              <Shimmer on width="3rem" />
            ) : (
              <Typography sx={{ ...MOBILE_VAL_SX, color: "common.black" }} noWrap>
                {p == null ? "—" : pctText(p)}
              </Typography>
            )}
          </MobileMetric>
          {multi && (
            <MobileMetric label="Wallet">
              <WalletCell address={r.wallet} />
            </MobileMetric>
          )}
        </Box>
      </Box>
    );
  };

  const renderBorrowMobile = (r: BorrowRow, _i: number, isLast: boolean) => {
    const busy = portfolio.lendingRefreshing;
    const p = allocPct(r.usd);
    const href = lendLink(r, "repay");
    const clickable = !readOnly && !!href;
    const protoName = r.protocol === "blend" ? "Blend" : r.protocol === "precept" ? "Precept" : "XOXNO";
    return (
      <Box onClick={clickable ? () => open(href) : undefined} sx={cardSx(isLast, clickable)}>
        <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", minWidth: 0 }}>
          <Box sx={{ minWidth: 0, flex: 1, overflow: "hidden" }}>{token(r.code, r.issuer)}</Box>
          <Box sx={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: "4px", flexShrink: 0 }}>
            {busy ? (
              <Shimmer on width="4rem" />
            ) : (
              <Typography sx={{ fontSize: "14.5px", lineHeight: "19px", fontWeight: 600, fontVariantNumeric: "tabular-nums", color: "error.main" }} noWrap>
                {formatUsd(r.usd)}
              </Typography>
            )}
            <MobileBadge label="Borrowed" color="error.main" />
          </Box>
        </Box>
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: multi ? "repeat(2, minmax(0, 1fr))" : "minmax(0, 0.85fr) minmax(0, 1.45fr) minmax(0, 0.7fr)",
            columnGap: "10px",
            rowGap: "10px",
          }}
        >
          <MobileMetric label="Protocol">
            <MobileProtocol id={r.protocol} name={protoName} />
          </MobileMetric>
          <MobileMetric label="Debt">
            {busy ? (
              <Shimmer on width="4rem" />
            ) : (
              <Typography sx={{ ...MOBILE_VAL_SX, color: "common.black" }} noWrap>
                {r.amount != null ? `${formatAmount(r.amount)} ${r.code}` : "—"}
              </Typography>
            )}
          </MobileMetric>
          <MobileMetric label="Allocation">
            {busy ? (
              <Shimmer on width="3rem" />
            ) : (
              <Typography sx={{ ...MOBILE_VAL_SX, color: "error.main" }} noWrap>
                {p == null ? "—" : pctText(p)}
              </Typography>
            )}
          </MobileMetric>
          {multi && (
            <MobileMetric label="Wallet">
              <WalletCell address={r.wallet} />
            </MobileMetric>
          )}
        </Box>
      </Box>
    );
  };

  const renderVaultMobile = (r: VaultRow, _i: number, isLast: boolean) => {
    const busy = portfolio.vaultsRefreshing;
    const p = allocPct(r.usd);
    const href = vaultHref(r.vault, "withdraw");
    const clickable = !readOnly;
    return (
      <Box onClick={clickable ? () => open(href) : undefined} sx={cardSx(isLast, clickable)}>
        <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", minWidth: 0 }}>
          <Box sx={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0, flex: 1 }}>
            <TokenLogo code={r.underlying[0]?.code ?? "V"} issuer={r.underlying[0]?.issuer ?? null} size="36px" />
            <Box sx={{ minWidth: 0, flex: 1 }}>
              <Typography sx={{ fontSize: "14.5px", lineHeight: "19px", fontWeight: 600, color: "common.black" }} noWrap>
                {r.name}
              </Typography>
              <Typography sx={{ fontSize: "12px", lineHeight: "16px", color: "grey.200" }} noWrap>
                {vaultProtocol(r.protocol).name}
              </Typography>
            </Box>
          </Box>
          <Box sx={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: "4px", flexShrink: 0 }}>
            {busy ? (
              <Shimmer on width="4rem" />
            ) : (
              <Typography sx={{ fontSize: "14.5px", lineHeight: "19px", fontWeight: 600, fontVariantNumeric: "tabular-nums", color: "common.black" }} noWrap>
                {formatUsd(r.usd)}
              </Typography>
            )}
            <MobileBadge label="Vault" color="green.main" />
          </Box>
        </Box>
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: multi ? "repeat(2, minmax(0, 1fr))" : "minmax(0, 0.85fr) minmax(0, 1.45fr) minmax(0, 0.7fr)",
            columnGap: "10px",
            rowGap: "10px",
          }}
        >
          <MobileMetric label="Protocol">
            <MobileProtocol id={r.protocol} name={vaultProtocol(r.protocol).name} />
          </MobileMetric>
          <MobileMetric label="Underlying">
            {busy ? (
              <Shimmer on width="4rem" />
            ) : (
              <Typography sx={{ ...MOBILE_VAL_SX, color: "common.black" }} noWrap>
                {r.underlying.map((u) => `${formatAmount(u.amount, 4)} ${u.code}`).join(" + ") || "—"}
              </Typography>
            )}
          </MobileMetric>
          <MobileMetric label="Allocation">
            {busy ? (
              <Shimmer on width="3rem" />
            ) : (
              <Typography sx={{ ...MOBILE_VAL_SX, color: "common.black" }} noWrap>
                {p == null ? "—" : pctText(p)}
              </Typography>
            )}
          </MobileMetric>
          {multi && (
            <MobileMetric label="Wallet">
              <WalletCell address={r.wallet} />
            </MobileMetric>
          )}
        </Box>
      </Box>
    );
  };

  return (
    <Root
      padding={2}
      mt="1rem"
      width="100%"
      sx={{
        ...(height
          ? {
              height: { xs: "min(70dvh, 42rem)", md: height },
              maxHeight: { xs: "min(70dvh, 42rem)", md: height },
              overflow: "hidden",
              display: "flex",
              flexDirection: "column",
              flexWrap: "nowrap",
            }
          : {}),
      }}
    >
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: "0.75rem", justifyContent: "space-between", alignItems: "center", mb: "1rem", flexShrink: 0, minWidth: 0 }}>
        <Box sx={{ maxWidth: "100%", overflowX: "auto", scrollbarWidth: "none", "&::-webkit-scrollbar": { display: "none" } }}>
          <Tabs tabs={TABS} activeTab={tab} setActiveTab={setTab} isPathProvided={false} />
        </Box>
        {portfolio.healthFactor != null && (tab === "borrowed" || (tab === "all" && portfolio.borrowed.length > 0)) && (
          <Typography variant="subtitle1" color="grey.200">
            Health factor{" "}
            <Box component="span" sx={{ color: portfolio.healthFactor < 1.2 ? "error.main" : "green.main" }}>
              {portfolio.healthFactor.toFixed(2)}
            </Box>
          </Typography>
        )}
      </Box>
      {tab === "all" && (
        <DataTable
          skeletonId="portfolio-all"
          columns={allCols}
          rows={allRows}
          isLoading={allLoading}
          emptyDataText="Nothing in this portfolio yet"
          from="portfolio"
          fill={!!height}
          getRowId={(r) => r.id}
          onRowClick={readOnly ? undefined : (r) => open(r.href)}
          defaultSort={{ id: "usd", dir: "desc" }}
          renderMobileRow={renderAllMobile}
        />
      )}
      {tab === "assets" && (
        <DataTable
          skeletonId="portfolio-assets"
          columns={assetCols}
          rows={assetRows}
          isLoading={portfolio.assetsLoading}
          emptyDataText="No assets in this portfolio"
          from="portfolio"
          fill={!!height}
          getRowId={(r) => `${r.code}:${r.issuer}`}
          renderMobileRow={renderAssetMobile}
        />
      )}
      {tab === "supplied" && (
        <DataTable
          skeletonId="portfolio-supplied"
          columns={supplyCols}
          rows={portfolio.supplied}
          isLoading={portfolio.positionsLoading && portfolio.supplied.length === 0}
          emptyDataText="Nothing supplied to lending markets or pools"
          from="portfolio"
          fill={!!height}
          onRowClick={readOnly ? undefined : (r) => open(supplyLink(r))}
          getRowId={(r, i) => `${r.wallet}:${r.pool}:${r.code}:${i}`}
          renderMobileRow={renderSupplyMobile}
        />
      )}
      {tab === "borrowed" && (
        <DataTable
          skeletonId="portfolio-borrowed"
          columns={borrowCols}
          rows={portfolio.borrowed}
          isLoading={portfolio.lendingLoading && portfolio.borrowed.length === 0}
          emptyDataText="No open borrows"
          from="portfolio"
          fill={!!height}
          onRowClick={readOnly ? undefined : (r) => open(lendLink(r, "repay"))}
          getRowId={(r, i) => `${r.wallet}:${r.pool}:${r.code}:${i}`}
          renderMobileRow={renderBorrowMobile}
        />
      )}
      {tab === "vaults" && (
        <DataTable
          skeletonId="portfolio-vaults"
          columns={vaultCols}
          rows={portfolio.vaults}
          isLoading={portfolio.vaultsLoading && portfolio.vaults.length === 0}
          emptyDataText="No vault deposits"
          from="portfolio"
          fill={!!height}
          onRowClick={readOnly ? undefined : (r) => open(vaultHref(r.vault, "withdraw"))}
          getRowId={(r) => `${r.wallet}:${r.vault}`}
          renderMobileRow={renderVaultMobile}
        />
      )}
      {tab === "perps" && (
        <Box sx={height ? { flex: "1 1 0%", minHeight: 0, overflow: "hidden", display: "flex", flexDirection: "column" } : undefined}>
          <PerpsPositions addresses={portfolio.addresses} fill={!!height} />
        </Box>
      )}
      {PREDICT_ENABLED && tab === "predict" && (
        <Box sx={height ? { flex: "1 1 0%", minHeight: 0, overflow: "hidden", display: "flex", flexDirection: "column" } : undefined}>
          <PredictPositions addresses={portfolio.addresses} fill={!!height} />
        </Box>
      )}
    </Root>
  );
}
