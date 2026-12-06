"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Typography from "@mui/material/Typography";
import DataTable, { type Column } from "@/components/common/DataTable";
import { StickyCardCap } from "@/components/common/SectionCard";
import TokenLogo from "@/components/common/TokenLogo";
import Shimmer from "@/components/common/Shimmer";
import { formatAmount, formatUsd } from "@/lib/format";
import { usePortfolio, useTokenCatalogue, type VaultRow } from "@/portfolio/usePortfolio";
import { useWallet, walletLabel } from "@/wallet/WalletContext";
import { RowAction } from "./EarnUI";
import { compactUsd } from "./lendData";
import {
  VAULT_PROTOCOLS,
  apyText,
  useVaultList,
  vaultHref,
  vaultProtocol,
  withdrawalText,
  type VaultListRow,
} from "./vaultData";

// Portals type/vaults.html typography tokens (exact sizes & medium 500 weight).
const TYPE_TITLE_XS = {
  fontSize: "24px",
  lineHeight: 1,
  fontWeight: 500,
  letterSpacing: "-0.03em",
  fontVariantNumeric: "tabular-nums",
} as const;

const TYPE_BODY_S = {
  fontSize: "15px",
  lineHeight: "20px",
  fontWeight: 500,
  letterSpacing: "0.011em",
} as const;

const TYPE_BODY_XS = {
  fontSize: "13px",
  lineHeight: "18px",
  fontWeight: 500,
  letterSpacing: 0,
} as const;

const Num = ({ children, color = "black.main100" }: { children: React.ReactNode; color?: string }) => (
  <Typography variant="body1" sx={{ ...TYPE_BODY_S, color, fontVariantNumeric: "tabular-nums" }}>
    {children}
  </Typography>
);

function VaultCell({
  code,
  issuer,
  contract,
  title,
  sub,
}: {
  code: string;
  issuer?: string | null;
  contract?: string | null;
  title: string;
  sub: string;
}) {
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
      <TokenLogo code={code} issuer={issuer} contract={contract} size="2.25rem" />
      <Box sx={{ minWidth: 0 }}>
        <Typography
          sx={{
            ...TYPE_BODY_S,
            color: "common.black",
            maxWidth: "16rem",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {title}
        </Typography>
        <Typography sx={{ ...TYPE_BODY_XS, color: "grey.200" }} noWrap>
          {sub}
        </Typography>
      </Box>
    </Box>
  );
}

function ProtocolCell({ id }: { id: string }) {
  const meta = vaultProtocol(id);
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
      {meta.logo && (
        <Box component="img" src={meta.logo} alt="" sx={{ width: "1.25rem", height: "1.25rem", borderRadius: "50%", objectFit: "cover" }} />
      )}
      <Typography sx={{ ...TYPE_BODY_S, color: "common.black", whiteSpace: "nowrap" }}>{meta.name}</Typography>
    </Box>
  );
}

const PROTOCOL_COUNT = Object.keys(VAULT_PROTOCOLS).length;
const MIN_TVL = 1_000;

/** Portals-style Tracked TVL tile: headline TVL + smooth bottom area curve built from live vault TVL rankings. */
function TrackedTvlTile({ rows, totalTvl, loading }: { rows: VaultListRow[]; totalTvl: number; loading: boolean }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const points = useMemo(() => {
    const active = rows.filter((r) => r.tvlUsd > 0).sort((a, b) => a.tvlUsd - b.tvlUsd);
    if (!active.length) return [];
    const buckets = Math.min(14, active.length);
    const out: { label: string; tvl: number; cumulative: number }[] = [];
    let running = 0;
    const step = active.length / buckets;
    for (let i = 0; i < buckets; i++) {
      const start = Math.floor(i * step);
      const end = i === buckets - 1 ? active.length : Math.floor((i + 1) * step);
      let sliceTvl = 0;
      let lead = active[start];
      for (let j = start; j < end; j++) {
        sliceTvl += active[j].tvlUsd;
        if (active[j].tvlUsd >= lead.tvlUsd) lead = active[j];
      }
      running += sliceTvl;
      out.push({ label: lead.name, tvl: sliceTvl, cumulative: running });
    }
    return out;
  }, [rows]);

  const W = 440;
  const H = 84;
  const maxVal = Math.max(1, points[points.length - 1]?.cumulative ?? 1);
  const coords = points.map((p, i) => {
    const x = points.length <= 1 ? W : (i / (points.length - 1)) * W;
    const y = H - 8 - (p.cumulative / maxVal) * (H - 18);
    return { x, y, ...p };
  });

  const linePath = coords.map((c, i) => `${i === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
  const areaPath = coords.length ? `${linePath} L${W},${H} L0,${H} Z` : "";
  const activePt = hoverIdx != null && coords[hoverIdx] ? coords[hoverIdx] : null;

  return (
    <Box
      sx={(t) => ({
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        minWidth: 0,
        minHeight: "10.5rem",
        borderRadius: "24px",
        overflow: "hidden",
        backgroundColor: t.palette.mode === "dark" ? "#191815" : t.palette.surfaceBg.softInset,
        border: `1px solid ${t.palette.mode === "dark" ? "rgba(255, 255, 255, 0.10)" : t.palette.border.main1000}`,
      })}
    >
      <Box sx={{ p: "14px 16px 4px", display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "0.5rem" }}>
        <Box sx={{ minWidth: 0, display: "flex", flexDirection: "column", gap: "4px" }}>
          <Typography sx={{ ...TYPE_BODY_S, color: "grey.200" }}>Tracked TVL</Typography>
          <Typography sx={{ ...TYPE_TITLE_XS, color: "common.black" }}>
            <Shimmer on={loading} width="6.5rem" height="1.5rem">
              {activePt ? compactUsd(activePt.cumulative) : compactUsd(totalTvl)}
            </Shimmer>
          </Typography>
        </Box>
        {activePt && (
          <Typography
            sx={{
              ...TYPE_BODY_XS,
              color: "grey.200",
              textAlign: "right",
              maxWidth: "10rem",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              pt: "2px",
            }}
          >
            {activePt.label}
          </Typography>
        )}
      </Box>

      <Box
        sx={{ width: "100%", height: "5.25rem", position: "relative", mt: "auto" }}
        onMouseLeave={() => setHoverIdx(null)}
      >
        {coords.length > 1 && (
          <svg
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="none"
            width="100%"
            height="100%"
            style={{ display: "block" }}
            onMouseMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
              setHoverIdx(Math.round(ratio * (coords.length - 1)));
            }}
          >
            <defs>
              <linearGradient id="seidarVaultTvlGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#37AE7F" stopOpacity="0.32" />
                <stop offset="100%" stopColor="#37AE7F" stopOpacity="0.01" />
              </linearGradient>
            </defs>
            <path d={areaPath} fill="url(#seidarVaultTvlGrad)" />
            <path d={linePath} fill="none" stroke="#37AE7F" strokeWidth="2" vectorEffect="non-scaling-stroke" />
            {activePt && (
              <>
                <line
                  x1={activePt.x}
                  x2={activePt.x}
                  y1={0}
                  y2={H}
                  stroke="rgba(255,255,255,0.18)"
                  strokeDasharray="3 3"
                  vectorEffect="non-scaling-stroke"
                />
                <circle cx={activePt.x} cy={activePt.y} r="4" fill="#37AE7F" stroke="#191815" strokeWidth="2" />
              </>
            )}
          </svg>
        )}
      </Box>
    </Box>
  );
}

/** Portals-style Weighted APY tile: TVL-weighted APY + interactive vertical APY density histogram bars. */
function WeightedApyTile({
  rows,
  weightedApy,
  loading,
}: {
  rows: VaultListRow[];
  weightedApy: number | null;
  loading: boolean;
}) {
  const [activeBar, setActiveBar] = useState<number | null>(null);

  const buckets = useMemo(() => {
    const valid = rows
      .filter((r) => r.apyPct != null && Number.isFinite(r.apyPct) && r.apyPct >= 0 && r.apyPct <= 250)
      .map((r) => r.apyPct as number);
    const BAR_COUNT = 10;
    if (!valid.length) {
      return Array.from({ length: BAR_COUNT }, (_, i) => ({
        min: i * 2,
        max: (i + 1) * 2,
        count: 0,
        heightPct: 16,
      }));
    }
    const maxApy = Math.max(10, Math.min(60, Math.ceil(Math.max(...valid) / 2) * 2));
    const step = maxApy / BAR_COUNT;
    const counts = Array.from({ length: BAR_COUNT }, () => 0);
    for (const v of valid) {
      const idx = Math.min(BAR_COUNT - 1, Math.floor(v / step));
      counts[idx] += 1;
    }
    const maxCount = Math.max(1, ...counts);
    return counts.map((count, i) => ({
      min: i * step,
      max: (i + 1) * step,
      count,
      heightPct: count > 0 ? Math.max(18, Math.round((count / maxCount) * 100)) : 10,
    }));
  }, [rows]);

  const hovered = activeBar != null ? buckets[activeBar] : null;

  return (
    <Box
      sx={(t) => ({
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        minWidth: 0,
        minHeight: "10.5rem",
        p: "14px 16px",
        borderRadius: "24px",
        overflow: "hidden",
        backgroundColor: t.palette.mode === "dark" ? "#191815" : t.palette.surfaceBg.softInset,
        border: `1px solid ${t.palette.mode === "dark" ? "rgba(255, 255, 255, 0.10)" : t.palette.border.main1000}`,
      })}
    >
      <Box sx={{ display: "flex", flexDirection: "column", gap: "4px" }}>
        <Typography sx={{ ...TYPE_BODY_S, color: "grey.200" }}>
          {hovered ? `${hovered.min.toFixed(0)}–${hovered.max.toFixed(0)}% APY` : "Weighted APY"}
        </Typography>
        <Typography sx={{ ...TYPE_TITLE_XS, color: hovered ? "common.black" : "#37AE7F" }}>
          <Shimmer on={loading} width="5rem" height="1.5rem">
            {hovered
              ? `${hovered.count} vault${hovered.count === 1 ? "" : "s"}`
              : weightedApy != null
                ? `${weightedApy.toFixed(2)}%`
                : "—"}
          </Shimmer>
        </Typography>
      </Box>

      {/* Vertical APY density bars (Portals apy-density-chart style) */}
      <Box
        onMouseLeave={() => setActiveBar(null)}
        sx={{
          display: "grid",
          gridAutoFlow: "column",
          gridAutoColumns: "minmax(0, 1fr)",
          columnGap: "0.25rem",
          alignItems: "end",
          height: "4.25rem",
          pt: "0.5rem",
        }}
      >
        {buckets.map((b, i) => {
          const isHovering = activeBar !== null;
          const isActive = activeBar === i;
          const hasData = b.count > 0;
          const barColor = hasData ? "#37AE7F" : "rgba(255, 255, 255, 0.28)";
          return (
            <Box
              key={i}
              onMouseEnter={() => setActiveBar(i)}
              sx={{
                height: "100%",
                display: "flex",
                alignItems: "flex-end",
                cursor: "pointer",
              }}
            >
              <Box
                sx={{
                  width: "100%",
                  height: `${b.heightPct}%`,
                  borderRadius: "3px",
                  backgroundImage: `linear-gradient(to bottom, ${barColor} 24%, color-mix(in srgb, ${barColor} 46%, transparent) 62%, color-mix(in srgb, ${barColor} 18%, transparent) 100%)`,
                  opacity: isHovering && !isActive ? 0.35 : 1,
                  filter: isHovering && !isActive ? "grayscale(0.65)" : "none",
                  transition: "opacity 150ms ease-out, filter 150ms ease-out, height 220ms ease",
                }}
              />
            </Box>
          );
        })}
      </Box>
    </Box>
  );
}

export default function Vaults() {
  const router = useRouter();
  const { rows, loading } = useVaultList();
  const { portfolioWallets, portfolioAddresses } = useWallet();
  const portfolio = usePortfolio();
  const { byContract } = useTokenCatalogue();
  const posBusy = portfolio.vaultsRefreshing;
  const multi = portfolioWallets.length > 1 && portfolioAddresses.length > 1;
  const issuer = (contract: string) => byContract.get(contract)?.issuer ?? null;
  const open = (address: string, mode: "deposit" | "withdraw" = "deposit") => router.push(vaultHref(address, mode));
  const listed = (v: VaultRow) => rows.find((r) => r.address === v.vault);

  const columns: Column<VaultListRow>[] = [
    {
      id: "vault",
      header: "Vault",
      cell: (r) => (
        <VaultCell
          code={r.assetCode}
          issuer={issuer(r.asset)}
          contract={r.asset}
          title={r.name}
          sub={r.curator && r.curator !== vaultProtocol(r.protocol).name ? r.curator : r.assetCode}
        />
      ),
      sortValue: (r) => r.name,
    },
    { id: "protocol", header: "Protocol", cell: (r) => <ProtocolCell id={r.protocol} />, sortValue: (r) => vaultProtocol(r.protocol).name },
    { id: "tvl", header: "TVL", cell: (r) => <Num>{compactUsd(r.tvlUsd)}</Num>, sortValue: (r) => r.tvlUsd },
    {
      id: "apy",
      header: "APY",
      cell: (r) => (
        <Typography
          variant="body1"
          sx={{ ...TYPE_BODY_S, color: "#37AE7F", fontVariantNumeric: "tabular-nums" }}
          title={r.apySource === "advertised" ? "Advertised by the vault curator" : "Measured from on-chain share price"}
        >
          {apyText(r)}
        </Typography>
      ),
      sortValue: (r) => r.apyPct ?? -1,
    },
    { id: "asset", header: "Asset", cell: (r) => <Num>{r.assetCode}</Num> },
    { id: "withdrawals", header: "Withdrawals", cell: (r) => <Num>{r.paused ? "Paused" : withdrawalText(r)}</Num> },
    {
      id: "action",
      header: "Action",
      align: "center",
      cell: (r) => <RowAction label="Deposit" disabled={!!r.paused} tip={r.paused ? "This vault is paused" : null} onClick={() => open(r.address)} />,
    },
  ];

  const posColumns: Column<VaultRow>[] = [
    {
      id: "vault",
      header: "Vault",
      cell: (v) => {
        const u = v.underlying[0];
        return (
          <VaultCell
            code={u?.code ?? "?"}
            issuer={u?.issuer}
            title={v.name}
            sub={multi ? walletLabel(portfolioWallets.find((w) => w.address === v.wallet)!) : (u?.code ?? "")}
          />
        );
      },
    },
    { id: "protocol", header: "Protocol", cell: (v) => <ProtocolCell id={v.protocol} />, sortValue: (v) => vaultProtocol(v.protocol).name },
    {
      id: "amount",
      header: "Deposited",
      cell: (v) => (
        <Box>
          <Num color="common.black">
            <Shimmer on={posBusy} width="6rem">
              {v.underlying.map((u) => `${formatAmount(u.amount, 4)} ${u.code}`).join(" + ")}
            </Shimmer>
          </Num>
          <Typography sx={{ ...TYPE_BODY_XS, color: "grey.200", fontVariantNumeric: "tabular-nums" }}>
            <Shimmer on={posBusy} width="3.5rem" height="0.75rem">
              {formatUsd(v.usd)}
            </Shimmer>
          </Typography>
        </Box>
      ),
      sortValue: (v) => v.usd,
    },
    { id: "apy", header: "APY", cell: (v) => <Num color="#37AE7F">{listed(v) ? apyText(listed(v)!) : "—"}</Num> },
    { id: "action", header: "Action", align: "center", cell: (v) => <RowAction label="Withdraw" onClick={() => open(v.vault, "withdraw")} /> },
  ];

  const list = useMemo(() => rows.filter((r) => r.tvlUsd >= MIN_TVL), [rows]);
  const mine = portfolio.vaults;

  const top = useMemo(
    () =>
      [...rows]
        .filter((r) => r.tvlUsd >= 25_000 && r.apyPct != null && !r.paused)
        .sort((a, b) => (b.apyPct ?? 0) - (a.apyPct ?? 0))
        .slice(0, 5),
    [rows],
  );
  const totalTvl = useMemo(() => rows.reduce((sum, r) => sum + r.tvlUsd, 0), [rows]);
  const weightedApy = useMemo(() => {
    let tvlWithApy = 0;
    let weightedSum = 0;
    for (const r of rows) {
      if (r.tvlUsd > 0 && r.apyPct != null && Number.isFinite(r.apyPct)) {
        tvlWithApy += r.tvlUsd;
        weightedSum += r.tvlUsd * r.apyPct;
      }
    }
    return tvlWithApy > 0 ? weightedSum / tvlWithApy : null;
  }, [rows]);
  const myDepositsUsd = portfolio.vaults.reduce((sum, v) => sum + v.usd, 0);

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "12px", width: "100%", pb: "2rem" }}>
      {/* Top Row (Portals type/vaults.html structure): Left Summary Card + Right Card side-by-side */}
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr", lg: "minmax(0, 1fr) 23.5rem" },
          gap: "12px",
          alignItems: "stretch",
        }}
      >
        {/* Left Main Card: Description + Tracked TVL & Weighted APY tiles + Key Metrics */}
        <Box
          className="seidar-card"
          sx={(t) => ({
            display: "flex",
            flexDirection: "column",
            gap: "16px",
            p: "16px",
            borderRadius: "24px",
            backgroundColor: t.palette.surfaceBg.section,
            border: `1px solid ${t.palette.border.main1000}`,
          })}
        >
          <StickyCardCap />

          <Typography sx={{ ...TYPE_BODY_S, color: "grey.200", maxWidth: "46rem" }}>
            The vault moves your money into other yield sources: markets, pools, or a strategy it runs.
          </Typography>

          {/* Tracked TVL + Weighted APY tiles */}
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: { xs: "1fr", sm: "minmax(0, 2.35fr) minmax(13.5rem, 1fr)" },
              gap: "8px",
            }}
          >
            <TrackedTvlTile rows={rows} totalTvl={totalTvl} loading={loading} />
            <WeightedApyTile rows={rows} weightedApy={weightedApy} loading={loading} />
          </Box>

          {/* Key Metrics strip */}
          <Box
            sx={(t) => ({
              mt: "auto",
              pt: "12px",
              borderTop: `1px solid ${t.palette.mode === "dark" ? "rgba(255, 255, 255, 0.06)" : t.palette.border.main1000}`,
              display: "grid",
              gridTemplateColumns: {
                xs: "repeat(2, minmax(0, 1fr))",
                sm: portfolio.addresses.length > 0 ? "repeat(4, minmax(0, 1fr))" : "repeat(3, minmax(0, 1fr))",
              },
              gap: "12px",
            })}
          >
            <Box sx={{ display: "flex", flexDirection: "column", gap: "2px" }}>
              <Typography sx={{ ...TYPE_BODY_XS, color: "grey.200" }}>Tracked Vaults</Typography>
              <Typography sx={{ ...TYPE_BODY_S, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
                <Shimmer on={loading} width="3rem" height="1.25rem">{formatAmount(rows.length, 0)}</Shimmer>
              </Typography>
            </Box>
            <Box sx={{ display: "flex", flexDirection: "column", gap: "2px" }}>
              <Typography sx={{ ...TYPE_BODY_XS, color: "grey.200" }}>Best APY</Typography>
              <Typography sx={{ ...TYPE_BODY_S, color: "#37AE7F", fontVariantNumeric: "tabular-nums" }}>
                <Shimmer on={loading} width="4rem" height="1.25rem">{top[0] ? apyText(top[0]) : "—"}</Shimmer>
              </Typography>
            </Box>
            <Box sx={{ display: "flex", flexDirection: "column", gap: "2px" }}>
              <Typography sx={{ ...TYPE_BODY_XS, color: "grey.200" }}>Protocols</Typography>
              <Typography sx={{ ...TYPE_BODY_S, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
                {PROTOCOL_COUNT}
              </Typography>
            </Box>
            {portfolio.addresses.length > 0 && (
              <Box sx={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                <Typography sx={{ ...TYPE_BODY_XS, color: "grey.200" }}>Your Deposits</Typography>
                <Typography sx={{ ...TYPE_BODY_S, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
                  <Shimmer on={portfolio.vaultsLoading || posBusy} width="4.5rem" height="1.25rem">
                    {formatUsd(myDepositsUsd)}
                  </Shimmer>
                </Typography>
              </Box>
            )}
          </Box>
        </Box>

        {/* Right Side Card: Top Vaults */}
        <Box
          className="seidar-card"
          sx={(t) => ({
            display: "flex",
            flexDirection: "column",
            gap: "10px",
            p: "16px",
            borderRadius: "24px",
            backgroundColor: t.palette.surfaceBg.section,
            border: `1px solid ${t.palette.border.main1000}`,
          })}
        >
          <StickyCardCap />

          <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <Typography sx={{ ...TYPE_BODY_S, color: "common.black" }}>Top Vaults</Typography>
            <Typography sx={{ ...TYPE_BODY_XS, color: "grey.200" }}>APY</Typography>
          </Box>

          <Box sx={{ display: "flex", flexDirection: "column", gap: "6px", flex: 1 }}>
            {loading && !top.length ? (
              Array.from({ length: 5 }).map((_, i) => (
                <Box
                  key={i}
                  sx={(t) => ({
                    height: "3.125rem",
                    borderRadius: "14px",
                    backgroundColor: t.palette.mode === "dark" ? "#191815" : t.palette.surfaceBg.softInset,
                  })}
                />
              ))
            ) : !top.length ? (
              <Box sx={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", py: "2rem" }}>
                <Typography sx={{ ...TYPE_BODY_S, color: "grey.200" }}>No vault qualifies right now.</Typography>
              </Box>
            ) : (
              top.map((r) => {
                const meta = vaultProtocol(r.protocol);
                return (
                  <ButtonBase
                    key={r.address}
                    onClick={() => open(r.address)}
                    sx={(t) => ({
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "10px",
                      width: "100%",
                      px: "12px",
                      py: "9px",
                      borderRadius: "14px",
                      textAlign: "left",
                      backgroundColor: t.palette.mode === "dark" ? "#191815" : t.palette.surfaceBg.softInset,
                      border: `1px solid ${t.palette.mode === "dark" ? "rgba(255, 255, 255, 0.06)" : t.palette.border.main1000}`,
                      transition: "background-color 140ms ease, border-color 140ms ease",
                      "&:hover": {
                        backgroundColor: t.palette.mode === "dark" ? "#22201C" : t.palette.grey[800],
                        borderColor: t.palette.mode === "dark" ? "rgba(255, 255, 255, 0.14)" : t.palette.border.main600,
                      },
                    })}
                  >
                    <Box sx={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
                      <TokenLogo code={r.assetCode} issuer={issuer(r.asset)} contract={r.asset} size="2rem" />
                      <Box sx={{ minWidth: 0 }}>
                        <Typography sx={{ ...TYPE_BODY_S, color: "common.black" }} noWrap>
                          {r.name}
                        </Typography>
                        <Typography sx={{ ...TYPE_BODY_XS, color: "grey.200" }} noWrap>
                          {meta.name} · {compactUsd(r.tvlUsd)}
                        </Typography>
                      </Box>
                    </Box>
                    <Typography
                      sx={{
                        ...TYPE_BODY_S,
                        color: "#37AE7F",
                        flexShrink: 0,
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      {apyText(r)}
                    </Typography>
                  </ButtonBase>
                );
              })
            )}
          </Box>
        </Box>
      </Box>

      {/* Bottom Full-Width Vaults Table Card — flat directly on the main card (no nested inset box) */}
      <Box
        className="seidar-card"
        sx={(t) => ({
          display: "flex",
          flexDirection: "column",
          gap: "16px",
          p: "16px",
          borderRadius: "24px",
          backgroundColor: t.palette.surfaceBg.section,
          border: `1px solid ${t.palette.border.main1000}`,
          "& th": {
            fontSize: "13px !important",
            lineHeight: "18px !important",
            fontWeight: "500 !important",
            color: `${t.palette.grey[200]} !important`,
          },
        })}
      >
        <StickyCardCap />

        {/* Your Deposits table (when connected with vault balances) */}
        {(mine.length > 0 || (portfolio.vaultsLoading && portfolio.addresses.length > 0)) && (
          <DataTable
            from="portfolio"
            title="Your Deposits"
            columns={posColumns}
            rows={mine}
            isLoading={portfolio.vaultsLoading && mine.length === 0}
            getRowId={(v) => `${v.wallet}:${v.vault}`}
            onRowClick={(v) => open(v.vault, "withdraw")}
            defaultSort={{ id: "amount", dir: "desc" }}
          />
        )}

        {/* All Tracked Vaults Table */}
        <DataTable
          from="portfolio"
          columns={columns}
          rows={list}
          isLoading={loading}
          emptyDataText="No vaults available right now"
          emptyMinHeight="12rem"
          getRowId={(r) => r.address}
          onRowClick={(r) => open(r.address)}
          pageSize={15}
          defaultSort={{ id: "tvl", dir: "desc" }}
        />
      </Box>
    </Box>
  );
}
