"use client";

import { useRouter } from "next/navigation";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import CircularProgress from "@mui/material/CircularProgress";
import Typography from "@mui/material/Typography";
import AccountBalanceWalletOutlinedIcon from "@mui/icons-material/AccountBalanceWalletOutlined";
import AutoAwesomeRoundedIcon from "@mui/icons-material/AutoAwesomeRounded";
import ExploreOutlinedIcon from "@mui/icons-material/ExploreOutlined";
import RedeemOutlinedIcon from "@mui/icons-material/RedeemOutlined";
import ShowChartRoundedIcon from "@mui/icons-material/ShowChartRounded";
import ChevronRightRoundedIcon from "@mui/icons-material/ChevronRightRounded";
import SwapHorizRoundedIcon from "@mui/icons-material/SwapHorizRounded";
import TrendingUpRoundedIcon from "@mui/icons-material/TrendingUpRounded";
import WarningAmberRoundedIcon from "@mui/icons-material/WarningAmberRounded";
import { usePortfolio, assetKey } from "@/portfolio/usePortfolio";
import { usePriceChanges } from "@/portfolio/useSeries";
import { useVaultList, vaultHref } from "@/components/earn/vaultData";
import { AUTOMATIONS_ENABLED, DISCOVER_ENABLED } from "@/lib/features";
import { formatUsd } from "@/lib/format";
import { useBalances } from "@/wallet/useBalances";
import { useWallet } from "@/wallet/WalletContext";

type InsightItem = {
  lead: string;
  accent: string;
  tail: string;
  note: string;
  href: string;
  icon: React.ReactNode;
};

function Section({ title, items, router }: { title: string; items: InsightItem[]; router: ReturnType<typeof useRouter> }) {
  if (!items.length) return null;
  return (
    <Box sx={{ mb: "1.25rem" }}>
      <Typography sx={{ px: "0.25rem", mb: "0.375rem", fontSize: "0.8125rem", fontWeight: 600, color: "grey.200" }}>{title}</Typography>
      <Box sx={{ display: "grid", gap: "0.125rem" }}>
        {items.map((item) => (
          <ButtonBase
            key={`${title}:${item.accent}:${item.href}`}
            onClick={() => router.push(item.href)}
            sx={{
              display: "grid",
              gridTemplateColumns: "1.5rem minmax(0,1fr) 1.25rem",
              width: "100%",
              justifyContent: "stretch",
              alignItems: "center",
              gap: "0.75rem",
              px: "0.5rem",
              py: "0.625rem",
              borderRadius: "0.75rem",
              textAlign: "left",
              transition: "background-color 220ms ease, transform 260ms cubic-bezier(.22,.9,.3,1), box-shadow 220ms ease",
              "&:hover, &:focus-visible": { backgroundColor: "rgba(255,255,255,.045)", transform: "translateY(-0.0625rem)", boxShadow: "0 0.375rem 1.125rem rgba(0,0,0,.16)" },
              "&:hover .insight-row-note, &:focus-visible .insight-row-note": { gridTemplateRows: "1fr", opacity: 1, transform: "translateY(0)", mt: "0.125rem" },
              "&:hover .insight-row-arrow, &:focus-visible .insight-row-arrow": { opacity: 1, transform: "translateX(0)" },
              "@media (hover: none)": {
                "& .insight-row-note": { gridTemplateRows: "1fr", opacity: 1, transform: "none", mt: "0.125rem" },
                "& .insight-row-arrow": { opacity: 0.8, transform: "none" },
              },
              "@media (prefers-reduced-motion: reduce)": {
                transition: "none",
                transform: "none",
                "& .insight-row-note, & .insight-row-arrow": { transition: "none", transform: "none" },
              },
            }}
          >
            <Box sx={{ display: "grid", placeItems: "center", width: "1.5rem", height: "1.5rem", flexShrink: 0, color: "grey.200", "& > svg": { fontSize: "1.25rem" } }}>{item.icon}</Box>
            <Box sx={{ minWidth: 0, flex: 1 }}>
              <Typography sx={{ fontSize: "0.9375rem", fontWeight: 500, lineHeight: 1.45, color: "common.black" }}>
                {item.lead}<Box component="span" sx={{ color: "green.main" }}>{item.accent}</Box>{item.tail}
              </Typography>
              {item.note && (
                <Box className="insight-row-note" sx={{ display: "grid", gridTemplateRows: "0fr", opacity: 0, transform: "translateY(-0.25rem)", mt: 0, transition: "grid-template-rows 300ms cubic-bezier(.22,.9,.3,1), opacity 220ms ease, transform 280ms cubic-bezier(.22,.9,.3,1), margin-top 220ms ease" }}>
                  <Box sx={{ minHeight: 0, overflow: "hidden" }}>
                    <Typography sx={{ fontSize: "0.75rem", lineHeight: 1.4, color: "grey.200" }}>{item.note}</Typography>
                  </Box>
                </Box>
              )}
            </Box>
            <ChevronRightRoundedIcon className="insight-row-arrow" sx={{ justifySelf: "end", fontSize: "1.25rem", color: "grey.200", opacity: 0.35, transform: "translateX(-0.25rem)", transition: "opacity 220ms ease, transform 260ms cubic-bezier(.22,.9,.3,1)" }} />
          </ButtonBase>
        ))}
      </Box>
    </Box>
  );
}

function Coin() {
  return (
    <Box aria-hidden sx={{ position: "relative", width: "4rem", height: "4rem", flexShrink: 0, "@keyframes coinPop": { "0%": { transform: "scale(.86) rotate(-8deg)", opacity: 0 }, "70%": { transform: "scale(1.06) rotate(2deg)", opacity: 1 }, "100%": { transform: "scale(1) rotate(0)", opacity: 1 } }, "@keyframes coinGlow": { "0%,100%": { opacity: 0.38, transform: "scale(.94)" }, "50%": { opacity: 0.7, transform: "scale(1.08)" } }, "@media (prefers-reduced-motion: reduce)": { "& img": { animation: "none !important" } } }}>
      <Box component="img" src="/assets/insights-coin.svg" alt="" sx={{ position: "absolute", inset: "-0.5rem", width: "5rem", height: "5rem", filter: "blur(0.75rem)", opacity: 0.5, animation: "coinGlow 3.2s ease-in-out infinite" }} />
      <Box component="img" src="/assets/insights-coin.svg" alt="" sx={{ position: "relative", display: "block", width: "4rem", height: "4rem", animation: "coinPop 520ms cubic-bezier(.22,.9,.3,1) both" }} />
    </Box>
  );
}

export default function InsightsTab() {
  const router = useRouter();
  const { activeWallet, openConnectModal } = useWallet();
  const address = activeWallet?.address ?? null;
  // Insights deliberately follows the active signer only, not the combined portfolio view.
  const portfolio = usePortfolio(address ? [address] : []);
  const balances = useBalances(address ? [address] : []);
  const walletBalance = address ? balances.byAddress[address] : null;
  const { changes } = usePriceChanges(portfolio.exposures, "1d");
  const { rows: vaultRows, loading: vaultsLoading } = useVaultList();

  const usableAssets = portfolio.assets.filter((token) => {
    if (!token.listed) return false;
    const spendable = token.spendable ?? (token.code.toUpperCase() === "XLM" && !token.issuer ? Math.max(0, token.amount - 1) : token.amount);
    return spendable > 0 && (token.price == null || spendable * token.price >= 1);
  });
  const hasPositions = portfolio.supplied.some((p) => p.usd > 1) || portfolio.borrowed.some((p) => p.usd > 1) || portfolio.vaults.some((v) => v.usd > 1);
  const busy = !!activeWallet && (portfolio.assetsLoading || portfolio.positionsLoading || !!walletBalance?.loading || balances.refreshing);
  const balanceError = !!walletBalance?.error && !walletBalance.loading;
  const isEmpty = usableAssets.length === 0 && !hasPositions;

  const staticActions: InsightItem[] = [
    ...(!isEmpty ? [{ lead: "Explore ", accent: "Spot markets", tail: " on Stellar", note: "Swap among Stellar assets from this card.", href: "/trade-swap/dex", icon: <SwapHorizRoundedIcon /> }] : []),
    ...(AUTOMATIONS_ENABLED ? [{ lead: "Set up a weekly ", accent: "DCA", tail: "", note: "Automate recurring buys from your smart account.", href: "/automations", icon: <SwapHorizRoundedIcon /> }] : []),
    { lead: "Trade the move with ", accent: "Perps", tail: "", note: "Open the Stellar perpetuals market.", href: "/trade-swap/perps", icon: <ShowChartRoundedIcon /> },
    { lead: "Explore ", accent: "yield markets", tail: " on Stellar", note: "Compare lending, pools and vaults.", href: "/earn", icon: <AccountBalanceWalletOutlinedIcon /> },
  ];

  const attentionItems: InsightItem[] = [];
  if (portfolio.healthFactor != null && portfolio.healthFactor < 1.5) {
    attentionItems.push({ lead: "Review your ", accent: "Blend health factor", tail: "", note: `Current health factor: ${portfolio.healthFactor.toFixed(2)}. Lower values leave less room for price moves.`, href: "/earn/lending&borrow", icon: <WarningAmberRoundedIcon /> });
  }

  const claimItems: InsightItem[] = portfolio.totals.rewardsUsd >= 1
    ? [{ lead: "Check ", accent: `${formatUsd(portfolio.totals.rewardsUsd)} in rewards`, tail: " from your positions", note: "Estimated claimable rewards reported by connected protocols.", href: "/earn", icon: <RedeemOutlinedIcon /> }]
    : [];

  const idleAssets = usableAssets
    .map((token) => {
      const spendable = token.spendable ?? (token.code.toUpperCase() === "XLM" && !token.issuer ? Math.max(0, token.amount - 1) : token.amount);
      const exposure = portfolio.exposures.find((e) => e.key === assetKey(token.code, token.issuer));
      // Some lending indexers omit the token amount but still return its USD value; account for
      // that supplied balance so the same dollars are not recommended as both idle and invested.
      const impliedLendAmount = token.price
        ? portfolio.supplied.filter((p) => p.kind === "lend" && p.amount == null && p.code === token.code && p.issuer === token.issuer).reduce((sum, p) => sum + p.usd / token.price!, 0)
        : 0;
      const deployedAmount = Math.max(0, exposure?.positions ?? 0) + impliedLendAmount;
      const idleAmount = Math.max(0, spendable - deployedAmount);
      return { token, idleAmount, idleUsd: idleAmount * (token.price ?? 0) };
    })
    .filter((row) => row.idleUsd >= 10)
    .sort((a, b) => b.idleUsd - a.idleUsd);

  const matchingVaults = idleAssets.flatMap(({ token, idleUsd }) =>
    vaultRows
      .filter((vault) => vault.assetCode.toUpperCase() === token.code.toUpperCase() && !vault.paused && vault.apyPct != null && vault.apyPct > 0 && vault.tvlUsd >= 1_000)
      .map((vault) => ({ token, idleUsd, vault, score: Math.log10(Math.max(vault.tvlUsd, 1_000)) + Math.min(vault.apyPct ?? 0, 25) / 10 })),
  ).sort((a, b) => b.score - a.score);
  const bestVault = matchingVaults[0];
  const earnItems: InsightItem[] = bestVault
    ? [{
        lead: "Put idle ", accent: `${bestVault.token.code} to work`, tail: "",
        note: `${formatUsd(bestVault.idleUsd)} available · ${bestVault.vault.apyPct!.toFixed(2)}% ${bestVault.vault.apySource === "advertised" ? "advertised " : "current "}APY at ${bestVault.vault.name}. Rates can change.`,
        href: vaultHref(bestVault.vault.address), icon: <TrendingUpRoundedIcon />,
      }]
    : idleAssets.length
      ? [{ lead: "Compare ", accent: "earning options", tail: ` for ${idleAssets[0].token.code}`, note: `${formatUsd(idleAssets[0].idleUsd)} of this asset is outside tracked positions.`, href: "/earn", icon: <TrendingUpRoundedIcon /> }]
      : [];

  const largestPosition = [
    ...portfolio.supplied.map((p) => ({ label: p.label, sub: p.kind === "lp" ? p.code : p.pool, usd: p.usd })),
    ...portfolio.vaults.map((v) => ({ label: v.name, sub: v.protocol, usd: v.usd })),
  ].filter((p) => p.usd > 1).sort((a, b) => b.usd - a.usd)[0];
  const mover = portfolio.exposures
    .map((exposure) => ({ exposure, change: changes[exposure.key], usd: Math.max(0, (exposure.assets + exposure.positions) * exposure.price) }))
    .filter((row): row is typeof row & { change: number } => row.change != null && row.usd >= 5 && Math.abs(row.change) >= 0.25)
    .sort((a, b) => Math.abs(b.change * b.usd) - Math.abs(a.change * a.usd))[0];
  const positionItems: InsightItem[] = [];
  if (largestPosition) {
    positionItems.push({ lead: "Your largest position is ", accent: largestPosition.label, tail: "", note: `${formatUsd(largestPosition.usd)}${largestPosition.sub ? ` · ${largestPosition.sub}` : ""}`, href: "/earn", icon: <AccountBalanceWalletOutlinedIcon /> });
  }
  if (mover) {
    const direction = mover.change >= 0 ? "up" : "down";
    positionItems.push({ lead: `${mover.exposure.code} is `, accent: `${direction} ${Math.abs(mover.change).toFixed(2)}%`, tail: " today", note: `24-hour move across about ${formatUsd(mover.usd)} of your exposure.`, href: "/trade-swap", icon: <TrendingUpRoundedIcon /> });
  }

  const startItems: InsightItem[] = isEmpty
    ? [{ lead: "", accent: "Explore", tail: " tokens on Spot", note: "Browse Stellar assets to make your first move.", href: DISCOVER_ENABLED ? "/discover" : "/trade-swap/dex", icon: <ExploreOutlinedIcon /> }]
    : [];

  return (
    <Box sx={{ minHeight: "34rem", display: "flex", flexDirection: "column" }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem", px: "1rem", pt: "1.125rem", pb: "0.625rem", flexShrink: 0 }}>
        <AutoAwesomeRoundedIcon sx={{ color: "grey.200", fontSize: "1.125rem" }} />
        <Typography sx={{ fontSize: "1rem", lineHeight: 1.5, fontWeight: 600, color: "common.black", flex: 1 }}>Insights</Typography>
        {activeWallet && <Typography sx={{ maxWidth: "9rem", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: "0.75rem", color: "grey.200" }}>{activeWallet.name}</Typography>}
      </Box>

      <Box sx={{ px: "1rem", pb: "1rem" }}>
        <Box sx={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "1rem", minHeight: "6.25rem", mb: "1.125rem", p: "1rem 1.125rem", borderRadius: "0.875rem", background: "linear-gradient(125deg, rgba(140,230,60,.13) 0%, rgba(28,28,28,.88) 45%, #1a1a1a 100%)", border: "1px solid rgba(255,255,255,.055)", overflow: "hidden" }}>
          <Box sx={{ position: "relative", zIndex: 1, minWidth: 0 }}>
            <Typography sx={{ fontSize: "0.9375rem", fontWeight: 600, lineHeight: 1.4, color: "common.black" }}>{!activeWallet ? "Make your wallet your own" : busy ? "Reading your wallet" : balanceError ? "Wallet data needs a refresh" : isEmpty ? "A fresh start" : "Your wallet, at a glance"}</Typography>
            <Typography sx={{ mt: "0.25rem", maxWidth: "19rem", fontSize: "0.8125rem", lineHeight: 1.45, color: "grey.200" }}>
              {!activeWallet ? "Connect a wallet to see ideas based on your assets and positions." : busy ? "Checking current balances and positions…" : balanceError ? "Balances could not be refreshed, so recommendations are paused." : isEmpty ? "No spendable assets or active positions yet. Here are a few ways to get started." : `${formatUsd(portfolio.totals.totalUsd)} across this wallet's assets and positions.`}
            </Typography>
          </Box>
          <Coin />
        </Box>

        {!activeWallet ? (
          <Button variant="solid" fullWidth onClick={() => void openConnectModal()}>Connect wallet</Button>
        ) : busy ? (
          <Box sx={{ display: "flex", alignItems: "center", gap: "0.625rem", px: "0.5rem", py: "0.75rem" }}><CircularProgress size={16} sx={{ color: "green.main" }} /><Typography sx={{ fontSize: "0.8125rem", color: "grey.200" }}>Personalizing recommendations…</Typography></Box>
        ) : balanceError ? (
          <Typography sx={{ px: "0.5rem", py: "0.75rem", fontSize: "0.8125rem", lineHeight: 1.5, color: "grey.200" }}>Reload this page once your wallet balance service is available.</Typography>
        ) : (
          <>
            <Section title={isEmpty ? "Get Started" : "Wallet Health"} items={isEmpty ? startItems : attentionItems} router={router} />
            {!isEmpty && <Section title="Claim" items={claimItems} router={router} />}
            {!isEmpty && <Section title="Earn" items={earnItems} router={router} />}
            {!isEmpty && <Section title="Your Positions" items={positionItems} router={router} />}
            <Section title="You May Be Interested In" items={staticActions} router={router} />
            {vaultsLoading && !earnItems.length && <Typography sx={{ px: "0.5rem", pb: "0.5rem", fontSize: "0.75rem", color: "grey.200" }}>Checking live yield markets…</Typography>}
          </>
        )}
      </Box>
    </Box>
  );
}
