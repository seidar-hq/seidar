"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Collapse from "@mui/material/Collapse";
import KeyboardArrowDownRoundedIcon from "@mui/icons-material/KeyboardArrowDownRounded";
import Typography from "@mui/material/Typography";
import DataTable, { type Column } from "@/components/common/DataTable";
import Tabs from "@/components/common/Tabs";
import TokenLogo from "@/components/common/TokenLogo";
import TokenName from "@/components/common/TokenName";
import Shimmer from "@/components/common/Shimmer";
import TxDialog from "@/components/tx/TxDialog";
import { formatAmount, formatUsd } from "@/lib/format";
import { runBuilt, type TxStep } from "@/lib/tx";
import { useWallet, walletLabel } from "@/wallet/WalletContext";
import { EarnGrid } from "./EarnParts";
import { AssetStack, ProtocolChips, RowAction, SearchBox, StatusPill, TopList } from "./EarnUI";
import {
  LEND_PROTOCOLS,
  actionBlock,
  blndApr,
  compactUsd,
  groupPools,
  marketStatus,
  pct,
  poolHref,
  useBlndPrice,
  useLendMarkets,
  useLendPositions,
  type LendPool,
  type LendProtocol,
  type Market,
  type UserLeg,
} from "./lendData";

// Lend & Borrow index, pool first: each Blend pool / XOXNO hub opens to its assets, with rates, room
// to borrow, collateral factor, your position and Supply / Borrow buttons that open the pool's page
// with that asset and action picked. Also: your positions grouped by pool, BLND rewards to claim,
// and the best supply / borrow rates.

const Num = ({ children, color = "black.main100" }: { children: React.ReactNode; color?: string }) => (
  <Typography variant="body1" sx={{ color, fontSize: "1rem", whiteSpace: "nowrap" }}>
    {children}
  </Typography>
);

const healthColor = (h: number | null | undefined) => (h == null ? "grey.200" : h < 1.1 ? "error.main" : h < 1.5 ? "orange.main" : "green.main");

function PoolCell({ p, sub }: { p: LendPool; sub: string }) {
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: "0.875rem", minWidth: 0 }}>
      <AssetStack markets={p.markets} max={3} size="2rem" />
      <Box sx={{ minWidth: 0 }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
          <Typography sx={{ fontSize: "1rem", color: "common.black", whiteSpace: "nowrap" }}>{p.name}</Typography>
          <StatusPill info={marketStatus(p.status)} small />
        </Box>
        <Typography sx={{ fontSize: "0.75rem", color: "grey.200", textTransform: "uppercase", whiteSpace: "nowrap" }}>{sub}</Typography>
      </Box>
    </Box>
  );
}

type Mine = { net: number; health: number | null; debt: number } | null;
type AssetYou = { sup: number; bor: number };

// Asset table columns (md and up): asset · supply APY · borrow APY · available · max LTV · you · actions.
const ASSET_GRID = "minmax(0, 1.25fr) minmax(0, 1fr) minmax(0, 1fr) minmax(0, 0.9fr) minmax(0, 0.8fr) minmax(0, 1fr) 11.25rem";

/** An APY with the BLND emissions on top shown under it ("+1.2% BLND"). */
function Apy({ base, blnd, color }: { base: number | null; blnd: number | null; color: string }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography sx={{ fontSize: "0.9375rem", color: base == null ? "grey.200" : color, whiteSpace: "nowrap" }}>{pct(base)}</Typography>
      {blnd != null && <Typography sx={{ fontSize: "0.6875rem", color: "grey.200", whiteSpace: "nowrap" }}>+{pct(blnd)} BLND</Typography>}
    </Box>
  );
}

/** Small caption above a value on phones, where the asset table has no header row. */
const PhoneLabel = ({ children }: { children: React.ReactNode }) => (
  <Typography sx={{ display: { xs: "block", md: "none" }, fontSize: "0.6875rem", color: "grey.200", mb: "0.125rem" }}>{children}</Typography>
);

/** One asset of a pool: its rates, room to borrow, collateral factor, your position, Supply and Borrow. */
function AssetRow({ m, you, blndPx, onAct, first }: { m: Market; you: AssetYou | null; blndPx: number | null; onAct: (mode: "supply" | "borrow") => void; first?: boolean }) {
  const supBlock = actionBlock(m, "supply");
  const borBlock = actionBlock(m, "borrow");
  return (
    <Box
      sx={{
        display: "grid",
        gridTemplateColumns: { xs: "minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr)", md: ASSET_GRID },
        gap: { xs: "0.75rem 0.5rem", md: "0.75rem" },
        alignItems: "center",
        p: "0.75rem 0.5rem",
        borderTop: (t) => `0.0625rem solid ${t.palette.border.table}`,
        // Phones have no column header, so the first row needs no divider above it.
        "&.first": { "@media (max-width: 899.95px)": { borderTop: "none" } },
      }}
      className={first ? "first" : undefined}
    >
      <Box sx={{ display: "flex", alignItems: "center", gap: "0.625rem", minWidth: 0 }}>
        <TokenLogo code={m.code} issuer={m.issuer} contract={m.contract} size="1.75rem" />
        <Box sx={{ minWidth: 0 }}>
          <Typography sx={{ fontSize: "0.9375rem", color: "common.black" }} noWrap>
            <TokenName code={m.code} issuer={m.issuer} contract={m.contract} />
          </Typography>
          <Typography sx={{ fontSize: "0.6875rem", color: "grey.200" }} noWrap>
            {compactUsd(m.suppliedUsd)} supplied
          </Typography>
        </Box>
      </Box>
      <Box>
        <PhoneLabel>Supply APY</PhoneLabel>
        <Apy base={m.supplyApy} blnd={blndApr(m, "supply", blndPx)} color="green.main" />
      </Box>
      <Box>
        <PhoneLabel>Borrow APY</PhoneLabel>
        {m.canBorrow ? (
          <Apy base={m.borrowApy} blnd={blndApr(m, "borrow", blndPx)} color="common.black" />
        ) : (
          <Typography sx={{ fontSize: "0.875rem", color: "grey.200" }}>—</Typography>
        )}
      </Box>
      <Box sx={{ display: { xs: "none", md: "block" } }}>
        <Num color="common.black">{m.canBorrow ? compactUsd(m.availableUsd) : "—"}</Num>
      </Box>
      <Box sx={{ display: { xs: "none", md: "block" } }}>
        <Num color={m.canCollateral ? "common.black" : "grey.200"}>{m.canCollateral && m.ltvPct != null ? `${m.ltvPct.toFixed(0)}%` : "No"}</Num>
      </Box>
      <Box sx={{ display: { xs: you ? "block" : "none", md: "block" }, gridColumn: { xs: "1 / -1", md: "auto" }, minWidth: 0 }}>
        {you ? (
          <Typography sx={{ fontSize: "0.8125rem", color: "common.black", whiteSpace: "nowrap" }}>
            {you.sup > 0.005 && (
              <Box component="span" sx={{ color: "green.main" }}>
                {formatUsd(you.sup)} in
              </Box>
            )}
            {you.sup > 0.005 && you.bor > 0.005 && " · "}
            {you.bor > 0.005 && (
              <Box component="span" sx={{ color: "orange.main" }}>
                {formatUsd(you.bor)} owed
              </Box>
            )}
          </Typography>
        ) : (
          <Typography sx={{ fontSize: "0.875rem", color: "grey.200" }}>—</Typography>
        )}
      </Box>
      <Box sx={{ display: "flex", gap: "0.5rem", justifyContent: { xs: "flex-start", md: "flex-end" }, gridColumn: { xs: "1 / -1", md: "auto" } }}>
        <RowAction small label="Supply" disabled={!!supBlock} tip={supBlock} onClick={() => onAct("supply")} />
        {m.canBorrow ? (
          <RowAction small label="Borrow" disabled={!!borBlock} tip={borBlock} onClick={() => onAct("borrow")} />
        ) : (
          <Box sx={{ width: "5.25rem", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <Typography sx={{ fontSize: "0.6875rem", color: "grey.200", textAlign: "center", lineHeight: 1.2 }}>Supply only</Typography>
          </Box>
        )}
      </Box>
    </Box>
  );
}

/** Asset logos over a caption ("Collateral assets" / "Debt assets"), as on the earlier pool rows. */
function AssetsCol({ list, caption, empty = "None" }: { list: Market[]; caption: string; empty?: string }) {
  return (
    <Box sx={{ display: { xs: "none", md: "flex" }, flexDirection: "column", gap: "0.375rem", alignItems: "flex-start", minWidth: 0, width: "9.5rem", flexShrink: 0 }}>
      {list.length ? <AssetStack markets={list} max={4} size="1.5rem" /> : <Typography sx={{ fontSize: "0.875rem", color: "grey.200", lineHeight: "1.5rem" }}>{empty}</Typography>}
      <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }}>{caption}</Typography>
    </Box>
  );
}

/**
 * A pool as one collapsible unit: header (protocol, name, status, size, your position, chevron), then
 * its assets as rows with Supply / Borrow, which open the pool's page with that asset and action picked.
 */
function PoolBlock({
  p,
  rows,
  open,
  onToggle,
  mine,
  you,
  blndPx,
  hint,
  onAct,
}: {
  p: LendPool;
  rows: Market[];
  open: boolean;
  onToggle: () => void;
  mine: Mine;
  you: (m: Market) => AssetYou | null;
  blndPx: number | null;
  hint?: string;
  onAct: (m: Market, mode: "supply" | "borrow") => void;
}) {
  const meta = LEND_PROTOCOLS[p.protocol];
  // Best supply rate with BLND included, so it agrees with the asset rows and "Best rates".
  const rates = p.markets.filter((m) => m.supplyApy != null).map((m) => (m.supplyApy ?? 0) + (blndApr(m, "supply", blndPx) ?? 0));
  const best = rates.length ? Math.max(...rates) : null;
  return (
    <Box sx={{ my: "0.75rem", backgroundColor: "grey.400", p: { xs: "1rem", sm: "1.25rem" }, borderRadius: "1.25rem" }}>
      <ButtonBase
        component="div"
        onClick={onToggle}
        aria-expanded={open}
        sx={{
          display: "flex",
          alignItems: "center",
          gap: "0.75rem",
          width: "100%",
          p: "0.25rem 0.5rem",
          textAlign: "left",
          borderRadius: "0.75rem",
        }}
      >
        <Box component="img" src={meta.logo} alt="" sx={{ width: "2.25rem", height: "2.25rem", borderRadius: "50%", objectFit: "cover", flexShrink: 0 }} />
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
            <Typography variant="h6" sx={{ fontWeight: 500, fontSize: { xs: "1.125rem", sm: "1.375rem" }, color: "common.black", lineHeight: 1.2 }} noWrap>
              {p.name}
            </Typography>
            <StatusPill info={marketStatus(p.status)} small />
            {mine && (
              <Box
                component="span"
                sx={{ display: "inline-flex", alignItems: "center", height: "1.375rem", px: "0.5rem", borderRadius: "999rem", fontSize: "0.6875rem", fontWeight: 500, color: "green.main", backgroundColor: "rgba(1, 186, 100, 0.12)" }}
              >
                Your position
              </Box>
            )}
          </Box>
          <Typography sx={{ fontSize: "0.8125rem", color: "grey.200", whiteSpace: { xs: "normal", sm: "nowrap" }, overflow: "hidden", textOverflow: "ellipsis" }}>
            {meta.name} · {hint ?? `${p.markets.length} asset${p.markets.length === 1 ? "" : "s"}`} · TVL {compactUsd(p.suppliedUsd)}
            {p.borrowedUsd > 0 ? ` · Borrowed ${compactUsd(p.borrowedUsd)}` : ""}
            {best != null ? ` · Up to ${pct(best)} supply` : ""}
          </Typography>
          {mine && (
            <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }} noWrap>
              You:{" "}
              <Box component="span" sx={{ color: "common.black" }}>
                {formatUsd(mine.net)}
              </Box>
              {mine.debt > 0.01 && (
                <>
                  {" · Safety "}
                  <Box component="span" sx={{ color: healthColor(mine.health) }}>
                    {mine.health != null ? `${(mine.health * 100).toFixed(0)}%` : "N/A"}
                  </Box>
                </>
              )}
            </Typography>
          )}
        </Box>
        <AssetsCol list={p.collaterals} caption="Collateral assets" />
        <AssetsCol list={p.borrowables} caption="Debt assets" />
        <Box sx={{ width: "2.25rem", height: "2.25rem", borderRadius: "50%", display: "grid", placeItems: "center", backgroundColor: "overlay.white08", flexShrink: 0, "&:hover": { backgroundColor: "overlay.white20" } }}>
          <KeyboardArrowDownRoundedIcon sx={{ fontSize: "1.25rem", color: "common.black", transform: open ? "rotate(180deg)" : "none", transition: "transform 180ms ease" }} />
        </Box>
      </ButtonBase>
      <Collapse in={open} unmountOnExit>
        <Box sx={{ mt: "1rem", backgroundColor: "surfaceBg.section", border: (t) => `0.0625rem solid ${t.palette.border.main1000}`, borderRadius: "1.25rem", p: { xs: "0.5rem 0.75rem", sm: "0.75rem 1.25rem" } }}>
          <Box sx={{ display: { xs: "none", md: "grid" }, gridTemplateColumns: ASSET_GRID, gap: "0.75rem", px: "0.5rem", py: "0.5rem" }}>
            {["Asset", "Supply APY", "Borrow APY", "Available", "Max LTV", "You", ""].map((h, i) => (
              <Typography key={i} sx={{ fontSize: "0.75rem", color: "grey.200", textAlign: i === 6 ? "right" : "left" }}>
                {h}
              </Typography>
            ))}
          </Box>
          {rows.map((m, i) => (
            <AssetRow key={m.key} m={m} first={i === 0} you={you(m)} blndPx={blndPx} onAct={(mode) => onAct(m, mode)} />
          ))}
        </Box>
      </Collapse>
    </Box>
  );
}

type PoolPos = {
  key: string;
  wallet: string;
  pool: LendPool | null;
  protocol: LendProtocol;
  poolId: string;
  accountId?: string;
  legs: UserLeg[];
  supUsd: number;
  debtUsd: number;
  health: number | null;
  netApy: number | null;
  blnd: number;
};

export default function LendBorrow({ tabs }: { tabs: React.ReactNode }) {
  const router = useRouter();
  const { activeWallet, portfolioAddresses, portfolioWallets } = useWallet();
  const { markets, loading } = useLendMarkets();
  const positions = useLendPositions(portfolioAddresses);
  const blndPx = useBlndPrice();
  const posBusy = positions.refreshing;
  const posFirstLoad = positions.loading && positions.legs.length === 0 && portfolioAddresses.length > 0;
  const [proto, setProto] = useState<string>("all");
  const [mode, setMode] = useState<string>("markets");
  const [q, setQ] = useState("");
  const [claim, setClaim] = useState<{ steps: TxStep[]; error: string | null; open: boolean }>({ steps: [], error: null, open: false });

  const pools = useMemo(() => groupPools(markets).filter((p) => p.suppliedUsd >= 1 || (p.status ?? 0) < 6), [markets]);
  const multi = portfolioWallets.length > 1 && portfolioAddresses.length > 1;
  const walletName = (a: string) => {
    const w = portfolioWallets.find((x) => x.address === a);
    return w ? walletLabel(w) : a.slice(0, 6);
  };
  const query = q.trim().toLowerCase();
  const matchingAssets = (p: LendPool) => (query ? p.markets.filter((m) => m.code.toLowerCase().includes(query)) : []);
  const matches = (p: LendPool) => !query || p.name.toLowerCase().includes(query) || matchingAssets(p).length > 0;
  const go = (p: { protocol: LendProtocol; pool: string }, opts: Parameters<typeof poolHref>[1] = {}) => {
    router.push(poolHref(p, opts));
  };

  // ---- your positions, one row per wallet x pool (x XOXNO account) ----
  const mine = useMemo<PoolPos[]>(() => {
    const by = new Map<string, PoolPos>();
    for (const l of positions.legs) {
      if (l.suppliedUsd <= 0.01 && l.borrowedUsd <= 0.01 && l.supplied <= 0 && l.borrowed <= 0) continue;
      const key = `${l.wallet}|${l.protocol}|${l.pool}|${l.xoxno?.accountId ?? ""}`;
      let r = by.get(key);
      if (!r) {
        const p = pools.find((x) => x.protocol === l.protocol && x.pool === l.pool) ?? null;
        r = {
          key,
          wallet: l.wallet,
          pool: p,
          protocol: l.protocol,
          poolId: l.pool,
          accountId: l.xoxno?.accountId,
          legs: [],
          supUsd: 0,
          debtUsd: 0,
          health:
            l.protocol === "blend" || l.protocol === "precept"
              ? (positions.pools[l.wallet]?.[l.pool]?.healthFactor ?? null)
              : (positions.xoxnoHealth[l.wallet] ?? null),
          netApy: null,
          blnd: l.protocol === "blend" ? (positions.pools[l.wallet]?.[l.pool]?.claimableBlnd ?? 0) : 0,
        };
        by.set(key, r);
      }
      r.legs.push(l);
      r.supUsd += l.suppliedUsd;
      r.debtUsd += l.borrowedUsd;
    }
    for (const r of by.values()) {
      const mk = (c: string) => r.pool?.markets.find((m) => m.contract === c);
      const earn = r.legs.reduce((a, l) => a + l.suppliedUsd * (mk(l.contract)?.supplyApy ?? 0) - l.borrowedUsd * (mk(l.contract)?.borrowApy ?? 0), 0);
      const net = r.supUsd - r.debtUsd;
      r.netApy = net > 0.01 ? earn / net : null;
    }
    return [...by.values()].sort((a, b) => b.supUsd - a.supUsd);
  }, [positions.legs, positions.pools, positions.xoxnoHealth, pools]);

  // ---- BLND rewards across the portfolio's wallets ----
  const rewards = useMemo(() => {
    const out: { wallet: string; pool: string; name: string; blnd: number }[] = [];
    for (const [wallet, byPool] of Object.entries(positions.pools))
      for (const [pool, info] of Object.entries(byPool))
        if (info.claimableBlnd > 0.0001) out.push({ wallet, pool, name: pools.find((p) => p.pool === pool)?.name ?? `${pool.slice(0, 6)}…`, blnd: info.claimableBlnd });
    return out.sort((a, b) => b.blnd - a.blnd);
  }, [positions.pools, pools]);
  const totalBlnd = rewards.reduce((s, r) => s + r.blnd, 0);

  const runClaim = async (_wallet: string, pool: string) => {
    if (!activeWallet) return;
    setClaim({ steps: [{ key: "s0", label: "Claim BLND rewards", status: "building" }], error: null, open: true });
    try {
      await runBuilt("/api/lending/claim", { from: activeWallet.address, pool }, activeWallet, (steps) => setClaim((c) => ({ ...c, steps })));
    } catch (e) {
      setClaim((c) => ({ ...c, error: e instanceof Error ? e.message : String(e) }));
    }
  };

  // ---- your supply / debt per pool asset, across the portfolio's wallets ----
  const youByAsset = useMemo(() => {
    const by = new Map<string, AssetYou>();
    for (const l of positions.legs) {
      const k = `${l.protocol}|${l.pool}|${l.contract}`;
      const r = by.get(k) ?? { sup: 0, bor: 0 };
      r.sup += l.suppliedUsd;
      r.bor += l.borrowedUsd;
      by.set(k, r);
    }
    return by;
  }, [positions.legs]);
  const youOf = (m: Market) => {
    const r = youByAsset.get(`${m.protocol}|${m.pool}|${m.contract}`);
    return r && (r.sup > 0.005 || r.bor > 0.005) ? r : null;
  };

  // Pools open by default: those you're in; with none, the largest. A click overrides.
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const defaultOpen = useMemo(() => {
    const set = new Set<string>();
    for (const r of mine) if (r.pool) set.add(r.pool.key);
    if (set.size === 0 && pools[0]) set.add(pools[0].key);
    return set;
  }, [mine, pools]);
  // A search for an asset opens every pool that has it.
  const isOpen = (p: LendPool) => (query && matchingAssets(p).length > 0 ? true : (toggled[p.key] ?? defaultOpen.has(p.key)));

  // ---- columns ----
  const myPos = (p: LendPool) => mine.filter((r) => r.protocol === p.protocol && r.poolId === p.pool);
  const posCols: Column<PoolPos>[] = [
    {
      id: "pool",
      header: "Pool",
      cell: (r) =>
        r.pool ? (
          <PoolCell p={r.pool} sub={[LEND_PROTOCOLS[r.protocol].name, r.accountId ? `Position #${r.accountId}` : null, multi ? walletName(r.wallet) : null].filter(Boolean).join(" · ")} />
        ) : (
          <Num>{r.poolId.slice(0, 8)}…</Num>
        ),
    },
    {
      id: "supplied",
      header: "Supplied",
      cell: (r) => {
        const legs = r.legs.filter((l) => l.supplied > 0);
        return (
          <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            {legs.length > 0 && <AssetStack markets={legs.map((l) => ({ code: l.code, contract: l.contract, issuer: null }))} max={3} size="1.25rem" />}
            <Num color="common.black">
              <Shimmer on={posBusy} width="4rem">{legs.length ? formatUsd(r.supUsd) : "$0.00"}</Shimmer>
            </Num>
          </Box>
        );
      },
      sortValue: (r) => r.supUsd,
    },
    {
      id: "borrowed",
      header: "Borrowed",
      cell: (r) => {
        const legs = r.legs.filter((l) => l.borrowed > 0);
        return (
          <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            {legs.length > 0 && <AssetStack markets={legs.map((l) => ({ code: l.code, contract: l.contract, issuer: null }))} max={3} size="1.25rem" />}
            <Num color="common.black">
              <Shimmer on={posBusy} width="4rem">{legs.length ? formatUsd(r.debtUsd) : "No debt"}</Shimmer>
            </Num>
          </Box>
        );
      },
      sortValue: (r) => r.debtUsd,
    },
    { id: "net", header: "Net APY", cell: (r) => <Num color={r.netApy != null && r.netApy < 0 ? "error.main" : "green.main"}>{pct(r.netApy)}</Num>, sortValue: (r) => r.netApy },
    {
      id: "health",
      header: "Safety ratio",
      cell: (r) => (
        <Box
          component="span"
          sx={{
            display: "inline-flex",
            px: "0.625rem",
            py: "0.25rem",
            borderRadius: "999rem",
            fontSize: "0.8125rem",
            fontWeight: 600,
            color: r.debtUsd > 0.01 ? healthColor(r.health) : "grey.200",
            backgroundColor: "overlay.white08",
          }}
        >
          <Shimmer on={posBusy} width="3rem">{r.debtUsd > 0.01 ? (r.health != null ? `${(r.health * 100).toFixed(2)}%` : "N/A") : "No debt"}</Shimmer>
        </Box>
      ),
      sortValue: (r) => r.health,
    },
    {
      id: "rewards",
      header: "Rewards",
      cell: (r) => <Num color={r.blnd > 0 ? "green.main" : "grey.200"}>{r.protocol === "blend" ? (r.blnd > 0 ? `${formatAmount(r.blnd, 2)} BLND` : "None") : "In APY"}</Num>,
      sortValue: (r) => r.blnd,
    },
    {
      id: "action",
      header: "",
      align: "center",
      cell: (r) => <RowAction label="Manage" onClick={() => go({ protocol: r.protocol, pool: r.poolId }, { account: r.accountId })} />,
    },
  ];

  const yours = (x: LendPool): Mine => {
    const rs = myPos(x);
    if (!rs.length) return null;
    const h = rs.map((r) => r.health).filter((v): v is number => v != null);
    return { net: rs.reduce((s, r) => s + r.supUsd - r.debtUsd, 0), debt: rs.reduce((s, r) => s + r.debtUsd, 0), health: h.length ? Math.min(...h) : null };
  };
  const inProto = (p: LendProtocol) => proto === "all" || proto === p;
  const shownPools = pools.filter((x) => inProto(x.protocol) && matches(x));
  const shownPositions = mine.filter((r) => inProto(r.protocol) && (!query || (r.pool && matches(r.pool))));

  const poolList =
    loading && !pools.length ? (
      [0, 1, 2].map((i) => (
        <Box key={i} sx={{ my: "0.75rem", backgroundColor: "grey.400", p: "1.25rem", borderRadius: "1.25rem" }}>
          <Shimmer on width="100%" height="3rem" />
        </Box>
      ))
    ) : shownPools.length ? (
      shownPools.map((x) => {
        const hit = matchingAssets(x);
        // Searching an asset narrows the rows to it; otherwise every asset, largest first.
        const rows = (hit.length && !x.name.toLowerCase().includes(query) ? hit : x.markets).slice().sort((a, b) => b.suppliedUsd - a.suppliedUsd);
        return (
          <PoolBlock
            key={x.key}
            p={x}
            rows={rows}
            open={isOpen(x)}
            onToggle={() => setToggled((t) => ({ ...t, [x.key]: !isOpen(x) }))}
            mine={yours(x)}
            you={youOf}
            blndPx={blndPx}
            hint={hit.length ? `Has ${hit.map((m) => m.code).slice(0, 3).join(", ")}` : undefined}
            onAct={(m, mode) => go(x, { asset: m.contract ?? m.code, mode })}
          />
        );
      })
    ) : (
      <Typography sx={{ color: "grey.200", fontSize: "0.875rem", p: "2rem", textAlign: "center" }}>
        {query ? "No pool has that asset or name" : "Lending markets didn't load: reload to retry"}
      </Typography>
    );

  // Best rates: highest supply APY (BLND included), or cheapest borrow (BLND earned counted off).
  const [rateSide, setRateSide] = useState<"supply" | "borrow">("supply");
  const top = useMemo(() => {
    const rate = (m: Market) =>
      rateSide === "supply" ? (m.supplyApy ?? 0) + (blndApr(m, "supply", blndPx) ?? 0) : (m.borrowApy ?? 0) - (blndApr(m, "borrow", blndPx) ?? 0);
    return [...markets]
      .filter((m) =>
        rateSide === "supply"
          ? m.suppliedUsd >= 50_000 && m.supplyApy != null && !actionBlock(m, "supply")
          : m.availableUsd >= 10_000 && m.borrowApy != null && !actionBlock(m, "borrow"),
      )
      .map((m) => ({ m, rate: rate(m) }))
      .sort((a, b) => (rateSide === "supply" ? b.rate - a.rate : a.rate - b.rate))
      .slice(0, 6);
  }, [markets, blndPx, rateSide]);

  const main = (
    <>
      <ProtocolChips items={(["blend", "xoxno", "precept"] as LendProtocol[]).map((p) => ({ id: p, label: LEND_PROTOCOLS[p].name, logo: LEND_PROTOCOLS[p].logo }))} value={proto} onChange={setProto} />
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "1rem", flexWrap: "wrap", mt: "1.25rem", mb: "0.25rem" }}>
        <Tabs
          tabs={[
            { id: "markets", label: "Markets", padding: "0 1rem" },
            { id: "positions", label: `Your positions${mine.length ? ` (${mine.length})` : ""}`, padding: "0 1rem" },
          ]}
          activeTab={mode}
          setActiveTab={setMode}
          isPathProvided={false}
        />
        <SearchBox value={q} onChange={setQ} placeholder="Search pool or asset" />
      </Box>
      {mode === "markets" ? (
        poolList
      ) : (
        <Box sx={{ mt: "0.75rem" }}>
          <DataTable
            skeletonId="lend-positions"
            variant="inset"
            columns={posCols}
            rows={shownPositions}
            isLoading={posFirstLoad}
            emptyDataText={portfolioAddresses.length ? "No lending positions in this portfolio" : "Connect a wallet to see your positions"}
            emptyMinHeight="10rem"
            getRowId={(r) => r.key}
            onRowClick={(r) => go({ protocol: r.protocol, pool: r.poolId }, { account: r.accountId })}
            defaultSort={{ id: "supplied", dir: "desc" }}
          />
        </Box>
      )}
    </>
  );

  const side = (
    <>
      {portfolioAddresses.length > 0 && (
        <Box
          sx={{
            borderRadius: "1.25rem",
            border: (t) => `0.0625rem solid ${t.palette.border.main1000}`,
            backgroundColor: "surfaceBg.section",
            p: "1.25rem",
            display: "flex",
            flexDirection: "column",
            gap: "0.875rem",
          }}
        >
          <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.75rem" }}>
            <Box sx={{ display: "flex", alignItems: "center", gap: "0.625rem" }}>
              <TokenLogo code="BLND" size="1.75rem" />
              <Typography sx={{ fontSize: "1.25rem", fontWeight: 600, color: "common.black" }}>Your Rewards</Typography>
            </Box>
            <Box sx={{ textAlign: "right" }}>
              <Typography sx={{ fontSize: "1rem", fontWeight: 600, color: totalBlnd > 0 ? "green.main" : "common.black" }}>
                <Shimmer on={posFirstLoad || posBusy} width="4rem">{`${formatAmount(totalBlnd, 2)} BLND`}</Shimmer>
              </Typography>
              {totalBlnd > 0 && blndPx && <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }}>≈ {formatUsd(totalBlnd * blndPx)}</Typography>}
            </Box>
          </Box>
          {rewards.length === 0 ? (
            <Typography sx={{ fontSize: "0.8125rem", color: "grey.200" }}>
              {posFirstLoad ? "Checking your pools…" : "Blend pays BLND on supply and borrows in many pools. Rewards you earn show here, ready to claim."}
            </Typography>
          ) : (
            rewards.map((r) => (
              <Box
                key={`${r.wallet}${r.pool}`}
                sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.75rem", p: "0.75rem 1rem", borderRadius: "1rem", backgroundColor: "overlay.white04", border: (t) => `0.0625rem solid ${t.palette.overlay.white08}` }}
              >
                <Box sx={{ minWidth: 0 }}>
                  <Typography sx={{ fontSize: "0.9375rem", color: "common.black" }} noWrap>
                    {formatAmount(r.blnd, 4)} BLND
                  </Typography>
                  <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }} noWrap>
                    {r.name}
                    {multi ? ` · ${walletName(r.wallet)}` : ""}
                    {blndPx ? ` · ${formatUsd(r.blnd * blndPx)}` : ""}
                  </Typography>
                </Box>
                <RowAction label="Claim" tip={null} onClick={() => void runClaim(r.wallet, r.pool)} />
              </Box>
            ))
          )}
        </Box>
      )}
      <TopList
        title="Best rates"
        nameLabel="Markets"
        valueLabel={rateSide === "supply" ? "Supply APY" : "Borrow APY"}
        emptyText="No market qualifies right now."
        loading={loading}
        action={
          <Box sx={{ display: "flex", gap: "0.25rem", p: "0.25rem", borderRadius: "999rem", backgroundColor: "overlay.white08" }}>
            {(["supply", "borrow"] as const).map((k) => (
              <ButtonBase
                key={k}
                onClick={() => setRateSide(k)}
                aria-pressed={rateSide === k}
                sx={{
                  px: "0.75rem",
                  height: "1.75rem",
                  borderRadius: "999rem",
                  fontSize: "0.75rem",
                  fontWeight: 500,
                  color: rateSide === k ? "common.white" : "grey.200",
                  backgroundColor: rateSide === k ? "primary.main" : "transparent",
                }}
              >
                {k === "supply" ? "Supply" : "Borrow"}
              </ButtonBase>
            ))}
          </Box>
        }
        items={top.map(({ m, rate }) => ({
          key: m.key,
          icon: <TokenLogo code={m.code} issuer={m.issuer} contract={m.contract} size="2.75rem" />,
          title: m.code,
          subtitle: m.poolName,
          badge: { name: LEND_PROTOCOLS[m.protocol].name, logo: LEND_PROTOCOLS[m.protocol].logo },
          value: pct(rate),
          onClick: () => go(m, { asset: m.contract ?? m.code, mode: rateSide }),
        }))}
      />
    </>
  );

  return (
    <>
      <EarnGrid tabs={tabs} main={main} side={side} pinned />
      <TxDialog open={claim.open} title="Claim rewards" steps={claim.steps} error={claim.error} onClose={() => setClaim((c) => ({ ...c, open: false }))} />
    </>
  );
}
