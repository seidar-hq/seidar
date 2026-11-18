"use client";

// Automations (dev-only until the audited contracts are deployed: lib/features.ts
// AUTOMATIONS_ENABLED, and the API's /automation/config.enabled). A Seidar smart account holds the
// position; the owner signs keeper rules that the on-chain guard bounds (contracts/automation);
// the keeper acts only inside them. Left: the account, the market it acts in, and the strategies.
// Right: what runs, and the rules read back from chain.

import { useEffect, useMemo, useState } from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import InsightsOutlinedIcon from "@mui/icons-material/InsightsOutlined";
import TxDialog from "@/components/tx/TxDialog";
import { ConnectPill } from "@/components/trade/TradeLocked";
import { useWallet } from "@/wallet/WalletContext";
import { apiFetch } from "@/lib/api";
import { DEV_TESTNET } from "@/lib/wallets";
import { codeOf, pct, useAccountLabels, useAutomation, useOnChainRules, usePositionView, useTokens } from "@/lib/automation";
import { AccountPanel, LendFromAccount } from "./AccountPanel";
import { ActivePanel } from "./ActivePanel";
import { Inset, Panel, PanelTitle, Pick, Segment, Stat, useFlow } from "./parts";
import { ClosePanel, DcaPanel, LeveragePanel, LimitPanel, LpPanel, PricePanel, ProtectionPanel, SwitchPanel, type StrategyCtx } from "./Strategies";

const STATUS: Record<number, string> = { 0: "Active", 1: "Active", 2: "On ice", 3: "On ice", 4: "Frozen", 5: "Frozen", 6: "In setup" };

type Tab = "protection" | "leverage" | "price" | "close" | "switch" | "limit" | "dca" | "lp";
const TABS: { value: Tab; label: string }[] = [
  { value: "protection", label: "Protection" },
  { value: "leverage", label: "Leverage" },
  { value: "price", label: "On price" },
  { value: "close", label: "Stop / take profit" },
  { value: "switch", label: "Switch" },
  { value: "limit", label: "Limit order" },
  { value: "dca", label: "DCA" },
  { value: "lp", label: "Aqua LP" },
];

function useReserves(pool: string | null, xoxno: boolean) {
  const [list, setList] = useState<string[]>([]);
  useEffect(() => {
    setList([]);
    if (!pool) return;
    let dead = false;
    apiFetch(`/api/automation/reserves?pool=${pool}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => !dead && d?.ok && setList((d.reserves as { asset: string }[]).map((x) => x.asset)))
      .catch(() => {});
    return () => {
      dead = true;
    };
  }, [pool, xoxno]);
  return list;
}

export default function Automations() {
  const { activeWallet, openConnectModal } = useWallet();
  const owner = activeWallet?.address ?? null;
  const signer = activeWallet ? { address: activeWallet.address, walletId: activeWallet.walletId } : null;
  const { cfg, accounts, automations, runs, reload } = useAutomation(owner);
  const tokens = useTokens();
  const { labels, setLabel } = useAccountLabels();
  const [sel, setSel] = useState<string | null>(null);
  const account = sel && accounts.some((a) => a.address === sel) ? sel : (accounts[0]?.address ?? sel);
  const controller = cfg?.xoxno?.supported ? cfg.xoxno.controller : null;
  const markets = useMemo(
    () => [
      ...(cfg?.blendPools ?? []).map((p) => ({ value: p.address, label: `Blend · ${p.name}${p.status != null && p.status > 1 ? ` (${STATUS[p.status] ?? "paused"})` : ""}` })),
      ...(controller ? [{ value: controller, label: "XOXNO lending" }] : []),
    ],
    [cfg, controller],
  );
  const [market, setMarket] = useState("");
  const pool = markets.some((m) => m.value === market) ? market : (cfg?.supportedPools[0] ?? markets[0]?.value ?? null);
  const isX = !!pool && pool === controller;
  const [xAcct, setXAcct] = useState("");
  const { pos, xoxnoAccounts, loaded: posLoaded, refresh: refreshPos } = usePositionView(account, pool, isX ? xAcct || null : null);
  const xoxno = isX && pos?.accountId ? { accountId: String(pos.accountId), hubId: xoxnoAccounts.find((x) => x.accountId === pos.accountId)?.hubId ?? 1 } : null;
  const reserves = useReserves(pool, isX);
  const { rules, refresh: refreshRules } = useOnChainRules(account);
  const flow = useFlow(() => {
    reload();
    refreshPos();
    refreshRules();
  });
  const [tab, setTab] = useState<Tab>("protection");
  const activeTab: Tab = TABS.some((t) => t.value === tab) ? tab : "protection";
  const poolStatus = cfg?.blendPools.find((p) => p.address === pool)?.status ?? null;
  const watched = useMemo(() => {
    const base = tokens.filter((t) => t.code === "XLM" || t.code === "USDC").map((t) => t.contract);
    return [...new Set([...base, ...reserves])].slice(0, 8);
  }, [tokens, reserves]);
  const testnet = DEV_TESTNET || cfg?.network === "testnet";
  // Watch-only wallets still build every transaction (the dialog shows it unsigned).
  const disabled = !cfg ? "Loading…" : !cfg.enabled ? "Not live on this network yet: the automation contracts aren't deployed." : null;

  if (!owner) {
    return (
      <Panel sx={{ alignItems: "flex-start", gap: "1.25rem" }}>
        <PanelTitle title="Automations" subtitle="Connect a wallet to create a smart account and let Seidar's keeper protect, rebalance or trade it within rules you sign." />
        <ConnectPill onClick={openConnectModal} />
      </Panel>
    );
  }

  const ctx: StrategyCtx | null =
    account && pool
      ? {
          account,
          pool,
          poolStatus,
          xoxno,
          pos,
          posLoaded,
          tokens,
          reserves,
          signer,
          disabled,
          run: flow.run,
          ledger: cfg?.ledger ?? null,
          network: testnet ? "testnet" : "mainnet",
        }
      : null;

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "1rem", pb: "2rem" }}>
      <Box sx={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: "1rem", flexWrap: "wrap" }}>
        <Box>
          <Typography variant="h5" sx={{ color: "common.black", fontWeight: 600 }}>
            Automations
          </Typography>
          <Typography sx={{ fontSize: "0.875rem", color: "grey.200", mt: "0.25rem", maxWidth: "44rem" }}>
            Hands-off protection, rebalancing and orders on a smart account you own. An on-chain guard bounds every keeper move — at worst, the keeper can do nothing.
          </Typography>
        </Box>
        <Box sx={{ display: "flex", gap: "0.5rem" }}>
          {testnet && <Chip tone="warning.main">Testnet</Chip>}
          {cfg && !cfg.enabled && <Chip tone="grey.200">Preview — not deployed</Chip>}
        </Box>
      </Box>

      <Box
        sx={{
          display: "grid",
          gap: "1rem",
          gridTemplateColumns: "minmax(0, 1fr) 27rem",
          alignItems: "start",
          "@media (max-width: 75rem)": { gridTemplateColumns: "minmax(0, 1fr)" },
        }}
      >
        <Box sx={{ display: "flex", flexDirection: "column", gap: "1rem", minWidth: 0 }}>
          <AccountPanel
            accounts={accounts}
            active={account}
            onSelect={setSel}
            labels={labels}
            setLabel={setLabel}
            signer={signer}
            disabled={disabled}
            run={flow.run}
            tokens={tokens}
            watched={watched}
          />
          {account && (
            <Panel>
              <PanelTitle icon={<InsightsOutlinedIcon />} title="Position" subtitle="The market the automations act in, as the guard prices it (the market's own oracle)." />
              <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: isX && xoxnoAccounts.length > 1 ? "1fr 1fr" : "1fr" }, gap: "0.75rem" }}>
                <Pick label="Market" value={pool ?? ""} onChange={setMarket} options={markets} />
                {isX && xoxnoAccounts.length > 1 && (
                  <Pick label="XOXNO account" value={pos?.accountId ?? ""} onChange={setXAcct} options={xoxnoAccounts.map((x) => ({ value: x.accountId, label: `#${x.accountId}${x.hasDebt ? " · borrowing" : ""}` }))} />
                )}
              </Box>
              <Inset>
                {!posLoaded ? (
                  <Typography sx={{ fontSize: "0.8125rem", color: "grey.200" }}>Reading the position…</Typography>
                ) : !pos || pos.legs.every((l) => l.collateral <= 0 && l.debt <= 0) ? (
                  <Typography sx={{ fontSize: "0.8125rem", color: "grey.200" }}>
                    No position in this market yet.{isX ? " Open an XOXNO position from the smart account first." : " Supply collateral (and borrow) below to start one."}
                  </Typography>
                ) : (
                  <>
                    <Box sx={{ display: "flex", gap: "1.5rem", flexWrap: "wrap" }}>
                      <Stat label="Safety ratio" value={pct(pos.health)} color={pos.health != null && pos.health < 1.2 ? "error.main" : undefined} />
                      <Stat label="Collateral" value={`$${pos.collateralUsd.toLocaleString("en-US", { maximumFractionDigits: 2 })}`} />
                      <Stat label="Debt" value={`$${pos.debtUsd.toLocaleString("en-US", { maximumFractionDigits: 2 })}`} />
                      {pos.accountId && <Stat label="XOXNO account" value={`#${pos.accountId}`} />}
                    </Box>
                    {pos.legs
                      .filter((l) => l.collateral > 0 || l.debt > 0)
                      .map((l) => (
                        <Typography key={l.asset} sx={{ fontSize: "0.75rem", color: "grey.200" }}>
                          {codeOf(tokens, l.asset)}: {l.collateral > 0 ? `${l.collateral.toLocaleString("en-US", { maximumFractionDigits: 4 })} collateral` : ""}
                          {l.collateral > 0 && l.debt > 0 ? " · " : ""}
                          {l.debt > 0 ? `${l.debt.toLocaleString("en-US", { maximumFractionDigits: 4 })} debt` : ""} · ${l.priceUsd.toLocaleString("en-US", { maximumFractionDigits: 4 })}
                        </Typography>
                      ))}
                  </>
                )}
              </Inset>
              {!isX && pool && (
                <LendFromAccount account={account} pool={pool} pos={pos} tokens={tokens} reserves={reserves} signer={signer} disabled={disabled} run={flow.run} after={refreshPos} />
              )}
            </Panel>
          )}
          {ctx && (
            <>
              <Segment value={activeTab} onChange={setTab} options={TABS} />
              {activeTab === "protection" && <ProtectionPanel ctx={ctx} />}
              {activeTab === "leverage" && <LeveragePanel ctx={ctx} />}
              {activeTab === "price" && <PricePanel ctx={ctx} />}
              {activeTab === "close" && <ClosePanel ctx={ctx} />}
              {activeTab === "switch" && <SwitchPanel ctx={ctx} />}
              {activeTab === "limit" && <LimitPanel ctx={ctx} />}
              {activeTab === "dca" && <DcaPanel ctx={ctx} />}
              {activeTab === "lp" && <LpPanel ctx={ctx} />}
            </>
          )}
        </Box>
        <Box sx={{ display: "flex", flexDirection: "column", gap: "1rem", minWidth: 0 }}>
          {account ? (
            <ActivePanel
              account={account}
              automations={automations.filter((a) => a.account === account)}
              runs={runs}
              rules={rules}
              tokens={tokens}
              signer={signer}
              disabled={disabled}
              run={flow.run}
            />
          ) : (
            <Panel>
              <PanelTitle title="How it works" />
              {[
                "1. Create a smart account (your wallet owns it) and move funds in.",
                "2. Open a position from it, then pick a strategy: each one is a few keeper rules you sign.",
                "3. Seidar's keeper watches and acts; the on-chain guard checks every move against your rules — what it may sell, when, how much, and the worst price.",
                "4. Disable any time: removing the rules is a transaction only your wallet can sign.",
              ].map((t) => (
                <Typography key={t} sx={{ fontSize: "0.8125rem", color: "grey.200" }}>
                  {t}
                </Typography>
              ))}
            </Panel>
          )}
        </Box>
      </Box>
      <TxDialog open={flow.open} title={flow.title} steps={flow.steps} error={flow.error} onClose={flow.close} />
    </Box>
  );
}

function Chip({ children, tone }: { children: React.ReactNode; tone: string }) {
  return (
    <Box sx={{ height: "1.75rem", px: "0.75rem", display: "inline-flex", alignItems: "center", borderRadius: "999rem", border: "0.0625rem solid", borderColor: tone, color: tone, fontSize: "0.75rem", fontWeight: 500 }}>
      {children}
    </Box>
  );
}
