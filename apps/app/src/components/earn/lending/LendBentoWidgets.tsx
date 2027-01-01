"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import CheckRoundedIcon from "@mui/icons-material/CheckRounded";
import ContentCopyOutlinedIcon from "@mui/icons-material/ContentCopyOutlined";
import OpenInNewRoundedIcon from "@mui/icons-material/OpenInNewRounded";
import SecurityOutlinedIcon from "@mui/icons-material/SecurityOutlined";
import ShowChartRoundedIcon from "@mui/icons-material/ShowChartRounded";
import TuneRoundedIcon from "@mui/icons-material/TuneRounded";
import WaterDropOutlinedIcon from "@mui/icons-material/WaterDropOutlined";
import TokenLogo from "@/components/common/TokenLogo";
import { formatAmount, formatUsd } from "@/lib/format";
import { BentoSection, BentoSectionPills, type BentoSectionSpec } from "../EarnUI";
import EarnDetailMobileOverview, {
  MiniDotMatrix,
  MiniDropletVisual,
  MiniFlowBarsVisual,
  MiniGaugeBarVisual,
  MiniRangeRuler,
  MiniSegmentedBlocks,
  MiniSparklineVisual,
  MiniSplitBarVisual,
  type EarnMetricItem,
} from "../EarnDetailMetricOverview";
import { BentoTile } from "../VaultBentoWidgets";
import { LEND_PROTOCOLS, compactUsd, marketDisplayName, pct, supplyHref, type BlendPoolInfo, type Market } from "../lendData";
import type { LevSide } from "../leverage";
import { LtvHealthBar } from "./LendActionPrimitives";
import {
  MIN_HEALTH,
  buildRateCurveSeries,
  effectiveRates,
  evalLeveragePoint,
  pairRiskFactors,
  rateModelKinkPct,
  type BorrowHealthSim,
} from "./lendRateMath";

const GREEN = "#37AE7F";
const ORANGE = "#D48655";
const RED = "#E85B5B";
const BLUE = "#75A5FF";

const LABEL_SX = {
  fontSize: "13px",
  fontWeight: 500,
  lineHeight: "18px",
  color: "rgba(255, 255, 255, 0.48)",
} as const;

const VAL_SX = {
  fontSize: "22px",
  fontWeight: 500,
  lineHeight: "26px",
  letterSpacing: "-0.02em",
  color: "#FFFFFF",
  fontVariantNumeric: "tabular-nums",
} as const;

const GRID_8 = {
  display: "grid",
  gridTemplateColumns: { xs: "1fr", sm: "repeat(4, minmax(0, 1fr))", md: "repeat(8, minmax(0, 1fr))" },
  gap: "8px",
  alignItems: "stretch",
} as const;

const shortAddr = (a: string | null | undefined) => (!a ? "—" : a.length > 10 ? `${a.slice(0, 5)}…${a.slice(-4)}` : a);
const stellarContractUrl = (addr: string) => `https://stellar.expert/explorer/public/contract/${addr}`;

function StatRow({ label, value, color }: { label: string; value: ReactNode; color?: string }) {
  return (
    <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", py: "5px" }}>
      <Typography sx={{ fontSize: "12.5px", color: "rgba(255,255,255,0.56)" }}>{label}</Typography>
      <Typography sx={{ fontSize: "13px", fontWeight: 600, color: color ?? "#FFFFFF", fontVariantNumeric: "tabular-nums", textAlign: "right" }}>
        {value}
      </Typography>
    </Box>
  );
}

function ContractsTreeTile({
  items,
  span = 4,
}: {
  items: { label: string; addr: string | null | undefined }[];
  span?: number;
}) {
  const [copied, setCopied] = useState<string | null>(null);
  const valid = items.filter((x): x is { label: string; addr: string } => Boolean(x.addr && x.addr.startsWith("C")));
  return (
    <BentoTile sx={{ gridColumn: { xs: "span 1", sm: "span 4", md: `span ${span}` }, gap: "8px" }}>
      <Typography sx={LABEL_SX}>Contracts</Typography>
      <Box sx={{ display: "flex", flexDirection: "column", gap: "4px", mt: "2px" }}>
        {valid.map((item) => (
          <Box
            key={`${item.label}:${item.addr}`}
            sx={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "8px",
              px: "10px",
              py: "7px",
              borderRadius: "10px",
              backgroundColor: "rgba(255,255,255,0.025)",
              border: "1px solid rgba(255,255,255,0.06)",
            }}
          >
            <Typography sx={{ fontSize: "12.5px", color: "rgba(255,255,255,0.62)" }} noWrap>
              {item.label}
            </Typography>
            <Box sx={{ display: "inline-flex", alignItems: "center", gap: "6px", flexShrink: 0 }}>
              <Typography sx={{ fontSize: "12px", fontFamily: "monospace", color: "#FFFFFF" }}>
                {shortAddr(item.addr)}
              </Typography>
              <ButtonBase
                aria-label={`Copy ${item.label}`}
                onClick={() => {
                  navigator.clipboard?.writeText(item.addr);
                  setCopied(item.addr);
                  setTimeout(() => setCopied((c) => (c === item.addr ? null : c)), 1400);
                }}
                sx={{ color: copied === item.addr ? GREEN : "rgba(255,255,255,0.5)", "&:hover": { color: "#FFFFFF" } }}
              >
                {copied === item.addr ? <CheckRoundedIcon sx={{ fontSize: "13px" }} /> : <ContentCopyOutlinedIcon sx={{ fontSize: "13px" }} />}
              </ButtonBase>
              <Box
                component="a"
                href={stellarContractUrl(item.addr)}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`View ${item.label} on Stellar Expert`}
                sx={{ display: "inline-flex", color: "rgba(255,255,255,0.5)", "&:hover": { color: "#FFFFFF" } }}
              >
                <OpenInNewRoundedIcon sx={{ fontSize: "13px" }} />
              </Box>
            </Box>
          </Box>
        ))}
      </Box>
    </BentoTile>
  );
}

/** Compact inline 3-slope interest rate curve tile used in Borrow & Multiply bentos. */
function MiniRateCurveTile({ market, title, span = 4 }: { market: Market; title: string; span?: number }) {
  const model = market.rateModel;
  const pts = model ? buildRateCurveSeries(model, 36) : [];
  const kink = model ? rateModelKinkPct(model) : 80;
  const curU = market.utilPct ?? 0;

  const W = 320;
  const H = 120;
  const maxY = Math.max(1, ...pts.map((p) => Math.max(p.borrowApy, p.supplyApy)));
  const xOf = (u: number) => 6 + (Math.max(0, Math.min(100, u)) / 100) * (W - 12);
  const yOf = (v: number) => H - 18 - (Math.max(0, Math.min(1, v / (maxY * 1.1))) * (H - 28));
  const borPath = pts.map((p, i) => `${i === 0 ? "M" : "L"}${xOf(p.uPct).toFixed(1)},${yOf(p.borrowApy).toFixed(1)}`).join(" ");
  const supPath = pts.map((p, i) => `${i === 0 ? "M" : "L"}${xOf(p.uPct).toFixed(1)},${yOf(p.supplyApy).toFixed(1)}`).join(" ");
  const curPt = pts.reduce((b, p) => (Math.abs(p.uPct - curU) < Math.abs(b.uPct - curU) ? p : b), pts[0]);

  return (
    <BentoTile sx={{ gridColumn: { xs: "span 1", sm: "span 4", md: `span ${span}` }, gap: "8px" }}>
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
        <Typography sx={LABEL_SX}>{title}</Typography>
        <Typography sx={{ fontSize: "12px", fontWeight: 600, color: curU >= kink ? ORANGE : "rgba(255,255,255,0.65)", fontVariantNumeric: "tabular-nums" }}>
          Util {curU.toFixed(1)}% · Kink {kink.toFixed(0)}%
        </Typography>
      </Box>
      {pts.length >= 2 ? (
        <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ display: "block" }}>
          <line x1={xOf(kink)} y1={8} x2={xOf(kink)} y2={H - 18} stroke="rgba(255,255,255,0.16)" strokeDasharray="3 3" />
          <path d={borPath} fill="none" stroke={BLUE} strokeWidth="2" />
          <path d={supPath} fill="none" stroke={GREEN} strokeWidth="1.6" opacity="0.8" />
          {curPt && (
            <circle cx={xOf(curPt.uPct)} cy={yOf(curPt.borrowApy)} r="4" fill={BLUE} stroke="#141414" strokeWidth="1.8" />
          )}
          <text x={6} y={H - 4} fill="rgba(255,255,255,0.42)" fontSize="10">0%</text>
          <text x={xOf(kink)} y={H - 4} textAnchor="middle" fill="rgba(255,255,255,0.5)" fontSize="10">{kink.toFixed(0)}%</text>
          <text x={W - 6} y={H - 4} textAnchor="end" fill="rgba(255,255,255,0.42)" fontSize="10">100%</text>
        </svg>
      ) : (
        <Typography sx={{ fontSize: "12.5px", color: "rgba(255,255,255,0.45)", py: "20px" }}>
          Live rate curve loads with reserve parameters.
        </Typography>
      )}
      <Box sx={{ display: "flex", justifyContent: "space-between", fontSize: "11.5px", color: "rgba(255,255,255,0.56)" }}>
        <span>Borrow: <strong style={{ color: BLUE }}>{pct(market.borrowApy)}</strong></span>
        <span>Supply: <strong style={{ color: GREEN }}>{pct(market.supplyApy)}</strong></span>
      </Box>
    </BentoTile>
  );
}

// ============================================================================
// 1. SUPPLY BENTO
// ============================================================================

export function LendSupplyBento({
  market,
  poolMarkets,
  blndPx,
  poolInfo,
  onClaimBlnd,
  supplySpark = [],
}: {
  market: Market;
  poolMarkets: Market[];
  blndPx: number | null;
  poolInfo?: BlendPoolInfo | null;
  onClaimBlnd?: () => void;
  supplySpark?: number[];
}) {
  const [section, setSection] = useState("perf");
  const { effSupplyApy, supBlnd } = effectiveRates(market, blndPx);
  const kinkPct = market.rateModel ? rateModelKinkPct(market.rateModel) : 80;
  const utilPct = market.utilPct ?? 0;
  const claimableBlnd = market.protocol === "blend" ? (poolInfo?.claimableBlnd ?? 0) : 0;
  const siblings = poolMarkets.filter((x) => x.key !== market.key && (x.protocol !== "precept" || (x.supplyApy ?? 0) > 0 || x.canBorrow));
  const proto = LEND_PROTOCOLS[market.protocol];
  const protoBg = market.protocol === "blend" ? "#00C86F" : market.protocol === "precept" ? "#0C1E40" : "#0B0B0D";

  const sections: BentoSectionSpec[] = [
    { key: "perf", label: "Performance", icon: <ShowChartRoundedIcon /> },
    { key: "liq", label: "Liquidity", icon: <WaterDropOutlinedIcon /> },
    { key: "safety", label: "Safety", icon: <SecurityOutlinedIcon /> },
  ];

  const jump = (id: string) => {
    setSection(id);
    document.getElementById(`lend-supply-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const capFill =
    market.supplyCap && market.supplyCap > 0 && market.priceUsd && market.priceUsd > 0
      ? Math.min(100, (market.suppliedUsd / (market.supplyCap * market.priceUsd)) * 100)
      : null;

  const supplyApyCard = (
    <BentoTile sx={{ gridColumn: { xs: "span 1", sm: "span 4", md: "span 4" }, gap: "10px" }}>
      <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <Typography sx={LABEL_SX}>Total Supply APY</Typography>
        <Typography sx={{ fontSize: "12px", color: "rgba(255,255,255,0.48)" }}>
          {proto.name}
        </Typography>
      </Box>
      <Typography sx={{ ...VAL_SX, color: (effSupplyApy ?? 0) > 0 ? GREEN : "#FFFFFF" }}>
        {pct(effSupplyApy)}
      </Typography>
      <Box sx={{ display: "flex", flexDirection: "column", borderTop: "1px solid rgba(255,255,255,0.06)", pt: "6px" }}>
        <StatRow label="Base lending APY" value={pct(market.supplyApy)} />
        <StatRow label="BLND incentives" value={supBlnd != null ? `+${pct(supBlnd)}` : "None"} color={supBlnd != null ? GREEN : "rgba(255,255,255,0.48)"} />
        <StatRow label="Backstop / reserve fee" value={market.backstopRate != null ? `${(market.backstopRate * 100).toFixed(1)}%` : "0.0%"} />
      </Box>
    </BentoTile>
  );

  const rewardsOrProjCard = (
    <BentoTile sx={{ gridColumn: { xs: "span 1", sm: "span 4", md: "span 4" }, gap: "10px", justifyContent: "space-between" }}>
      {market.protocol === "blend" && (claimableBlnd > 0.0001 || supBlnd != null) ? (
        <>
          <Box>
            <Typography sx={LABEL_SX}>BLND Emissions & Rewards</Typography>
            <Typography sx={{ ...VAL_SX, mt: "4px", color: claimableBlnd > 0.0001 ? GREEN : "#FFFFFF" }}>
              {claimableBlnd > 0.0001 ? `${formatAmount(claimableBlnd, 2)} BLND` : supBlnd != null ? `+${pct(supBlnd)} APR` : "Active"}
            </Typography>
            <Typography sx={{ fontSize: "12px", color: "rgba(255,255,255,0.5)", mt: "2px" }}>
              {claimableBlnd > 0.0001 && blndPx
                ? `${formatUsd(claimableBlnd * blndPx)} claimable in this pool`
                : "Accrues continuously to suppliers in this Blend pool."}
            </Typography>
          </Box>
          {claimableBlnd > 0.0001 && onClaimBlnd && (
            <ButtonBase
              onClick={onClaimBlnd}
              sx={{
                alignSelf: "flex-start",
                height: "32px",
                px: "14px",
                borderRadius: "9999px",
                backgroundColor: GREEN,
                color: "#0B0B0D",
                fontSize: "12.5px",
                fontWeight: 700,
                "&:hover": { opacity: 0.9 },
              }}
            >
              Claim BLND
            </ButtonBase>
          )}
        </>
      ) : (
        <>
          <Typography sx={LABEL_SX}>Projected Earnings (per $10,000)</Typography>
          <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
            {[
              { label: "30-day est.", mult: 30 / 365 },
              { label: "1-year est.", mult: 1 },
            ].map((p) => {
              const usd = effSupplyApy != null ? 10_000 * (effSupplyApy / 100) * p.mult : null;
              return (
                <Box
                  key={p.label}
                  sx={{
                    p: "10px",
                    borderRadius: "12px",
                    backgroundColor: "rgba(255,255,255,0.025)",
                    border: "1px solid rgba(255,255,255,0.06)",
                  }}
                >
                  <Typography sx={{ fontSize: "11.5px", color: "rgba(255,255,255,0.5)" }}>{p.label}</Typography>
                  <Typography sx={{ fontSize: "16px", fontWeight: 600, color: GREEN, mt: "2px", fontVariantNumeric: "tabular-nums" }}>
                    {usd != null ? `+${formatUsd(usd)}` : "—"}
                  </Typography>
                </Box>
              );
            })}
          </Box>
        </>
      )}
    </BentoTile>
  );

  const liquiditySplitCard = (
    <BentoTile sx={{ gridColumn: { xs: "span 1", sm: "span 4", md: "span 4" }, gap: "10px" }}>
      <Typography sx={LABEL_SX}>Market Liquidity Split</Typography>
      <Typography sx={VAL_SX}>{compactUsd(market.suppliedUsd)}</Typography>
      <Box sx={{ width: "100%", height: "8px", borderRadius: "9999px", backgroundColor: "rgba(255,255,255,0.08)", overflow: "hidden", display: "flex" }}>
        <Box sx={{ width: `${Math.min(100, utilPct)}%`, backgroundColor: BLUE, height: "100%" }} />
        <Box sx={{ flex: 1, backgroundColor: GREEN, opacity: 0.75, height: "100%" }} />
      </Box>
      <Box sx={{ display: "flex", justifyContent: "space-between", fontSize: "12px" }}>
        <Typography sx={{ fontSize: "12px", color: BLUE }}>Borrowed: {compactUsd(market.borrowedUsd)}</Typography>
        <Typography sx={{ fontSize: "12px", color: GREEN }}>Available: {compactUsd(market.availableUsd)}</Typography>
      </Box>
    </BentoTile>
  );

  const utilCapCard = (
    <BentoTile sx={{ gridColumn: { xs: "span 1", sm: "span 4", md: "span 4" }, gap: "8px" }}>
      <Typography sx={LABEL_SX}>Utilization & Cap</Typography>
      <StatRow label="Current utilization" value={pct(market.utilPct, 1)} color={utilPct >= kinkPct ? ORANGE : "#FFFFFF"} />
      <StatRow label="Optimal kink" value={`${kinkPct.toFixed(0)}%`} />
      <StatRow
        label="Supply cap"
        value={market.supplyCap != null ? `${formatAmount(market.supplyCap, 0)} ${market.code}${capFill != null ? ` (${capFill.toFixed(0)}%)` : ""}` : "Uncapped"}
      />
      {market.minPosition != null && market.minPosition > 0 && (
        <StatRow label="Min supply size" value={`${formatAmount(market.minPosition, 4)} ${market.code}`} />
      )}
    </BentoTile>
  );

  const supplyContractsItems = [
    { label: market.protocol === "xoxno" ? "Controller" : "Pool", addr: market.protocol === "xoxno" ? "CAUCMIN5KSXEVZ7NMXR3LZATGD5EFIEUI5XWTFLYRO2R5OTXI22WE5JX" : market.pool },
    { label: `${market.code} Token`, addr: market.contract },
    { label: "Price Oracle", addr: market.oracle },
  ];

  const siblingsCard = siblings.length > 0 ? (
    <BentoTile sx={{ gridColumn: { xs: "span 1", sm: "span 4", md: "span 4" }, gap: "8px" }}>
      <Typography sx={LABEL_SX}>Other Supply Markets in {market.poolName}</Typography>
      <Box sx={{ display: "flex", flexDirection: "column", gap: "4px" }}>
        {siblings.slice(0, 5).map((s) => (
          <Box
            key={s.key}
            component={Link}
            href={supplyHref(s)}
            sx={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              px: "10px",
              py: "6px",
              borderRadius: "10px",
              textDecoration: "none",
              backgroundColor: "rgba(255,255,255,0.025)",
              "&:hover": { backgroundColor: "rgba(255,255,255,0.06)" },
            }}
          >
            <Box sx={{ display: "inline-flex", alignItems: "center", gap: "8px", minWidth: 0 }}>
              <TokenLogo code={s.code} issuer={s.issuer} contract={s.contract} src={s.xoxno?.logoUrl} size="20px" />
              <Typography sx={{ fontSize: "13px", fontWeight: 600, color: "#FFFFFF" }} noWrap>{s.code}</Typography>
            </Box>
            <Box sx={{ display: "inline-flex", alignItems: "center", gap: "10px" }}>
              <Typography sx={{ fontSize: "12px", color: "rgba(255,255,255,0.52)", fontVariantNumeric: "tabular-nums" }}>
                {compactUsd(s.suppliedUsd)}
              </Typography>
              <Typography sx={{ fontSize: "12.5px", fontWeight: 600, color: GREEN, fontVariantNumeric: "tabular-nums" }}>
                {pct(effectiveRates(s, blndPx).effSupplyApy)}
              </Typography>
            </Box>
          </Box>
        ))}
      </Box>
    </BentoTile>
  ) : null;

  const utilTier = utilPct >= 85 ? 3 : utilPct >= 65 ? 2 : utilPct >= 35 ? 1 : 0;
  const availFrac = market.suppliedUsd > 0 ? market.availableUsd / market.suppliedUsd : 1;
  const dropletBands = availFrac >= 0.5 ? 4 : availFrac >= 0.25 ? 3 : availFrac >= 0.1 ? 2 : 1;
  const baseApy = market.supplyApy ?? 0;
  const totalApy = effSupplyApy ?? baseApy;
  const supplyRatio = totalApy > 0 ? Math.min(0.94, Math.max(0.25, baseApy / Math.max(totalApy, 0.01))) : 0.65;

  const hasBlendRewards = market.protocol === "blend" && (claimableBlnd > 0.0001 || supBlnd != null);
  const yearProjUsd = effSupplyApy != null ? 10_000 * (effSupplyApy / 100) : null;
  const mobileSupplyMetrics: EarnMetricItem[] = [
    {
      id: "supply_apy",
      section: "perf",
      label: "Total Supply APY",
      value: pct(effSupplyApy),
      subValue: supBlnd != null ? `+${pct(supBlnd)} BLND` : proto.name,
      layout: "hero",
      visual: <MiniRangeRuler loText={pct(baseApy)} hiText={pct(totalApy)} ratio={supplyRatio} />,
      detailContent: supplyApyCard,
    },
    {
      id: "rewards",
      section: "perf",
      label: hasBlendRewards ? "BLND Emissions & Rewards" : "Projected Earnings",
      value: hasBlendRewards
        ? claimableBlnd > 0.0001
          ? `${formatAmount(claimableBlnd, 2)} BLND`
          : supBlnd != null
            ? `+${pct(supBlnd)}`
            : "Active"
        : yearProjUsd != null
          ? `+${formatUsd(yearProjUsd)}`
          : "—",
      valueColor: GREEN,
      layout: "row",
      preview: (
        <Typography sx={{ fontSize: "14px", fontWeight: 500, color: "#FFFFFF" }} noWrap>
          {hasBlendRewards
            ? claimableBlnd > 0.0001 && blndPx
              ? `${formatAmount(claimableBlnd, 2)} BLND (${formatUsd(claimableBlnd * blndPx)}) claimable`
              : `${supBlnd != null ? `+${pct(supBlnd)} APR` : "Active"} in this Blend pool`
            : `${yearProjUsd != null ? `+${formatUsd(yearProjUsd)} / yr` : "—"} per $10,000 supplied`}
        </Typography>
      ),
      detailContent: rewardsOrProjCard,
    },
    {
      id: "liq_split",
      section: "liq",
      label: "Market Liquidity Split",
      value: compactUsd(market.suppliedUsd),
      layout: "half",
      visual: <MiniSparklineVisual values={supplySpark.slice(-14)} positive />,
      detailContent: liquiditySplitCard,
    },
    {
      id: "util_cap",
      section: "liq",
      label: "Utilization & Cap",
      value: pct(market.utilPct, 1),
      layout: "half",
      visual: <MiniSegmentedBlocks activeIndex={utilTier} colors={[GREEN, "#A3BE44", ORANGE, RED]} />,
      detailContent: utilCapCard,
    },
    {
      id: "available",
      section: "liq",
      label: "Available",
      value: compactUsd(market.availableUsd),
      valueColor: GREEN,
      layout: "half",
      visual: <MiniDropletVisual filledBands={dropletBands} color={availFrac >= 0.15 ? GREEN : ORANGE} />,
      detailContent: liquiditySplitCard,
    },
    {
      id: "borrowed",
      section: "liq",
      label: "Borrowed",
      value: compactUsd(market.borrowedUsd),
      layout: "half",
      visual: <MiniSplitBarVisual ratios={[Math.max(4, utilPct), Math.max(4, 100 - utilPct)]} colors={[BLUE, GREEN]} />,
      detailContent: liquiditySplitCard,
    },
    {
      id: "contracts",
      section: "safety",
      label: "Contracts",
      value: shortAddr(market.contract),
      layout: "row",
      preview: (
        <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
          <Typography sx={{ fontSize: "14px", fontWeight: 600, color: "#FFFFFF" }}>{market.poolName}</Typography>
          <Typography sx={{ fontSize: "12.5px", color: "rgba(255,255,255,0.52)", fontVariantNumeric: "tabular-nums" }}>
            {shortAddr(market.contract)}
          </Typography>
        </Box>
      ),
      detailContent: <ContractsTreeTile span={8} items={supplyContractsItems} />,
    },
    ...(siblingsCard
      ? [
          {
            id: "siblings",
            section: "safety",
            label: `Other Supply Markets in ${market.poolName}`,
            value: `${siblings.length}`,
            layout: "row" as const,
            preview: (
              <Typography sx={{ fontSize: "14px", fontWeight: 500, color: "#FFFFFF" }} noWrap>
                {siblings.slice(0, 5).map((s) => s.code).join(" · ")}
              </Typography>
            ),
            detailContent: siblingsCard,
          },
        ]
      : []),
  ];

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "20px" }}>
      <EarnDetailMobileOverview
        idPrefix="lend-sup-mob"
        sections={sections}
        entity={{
          icon: <TokenLogo code={market.code} issuer={market.issuer} contract={market.contract} src={market.xoxno?.logoUrl} size="40px" />,
          protocolLogo: proto.logo,
          protocolName: proto.name,
          protocolBg: protoBg,
          title: marketDisplayName(market),
          subtitle: `${proto.name} · ${market.code}`,
        }}
        metrics={mobileSupplyMetrics}
      />

      <Box sx={{ display: { xs: "none", md: "flex" }, flexDirection: "column", gap: "20px" }}>
      <BentoSectionPills sections={sections} active={section} onSelect={jump} label="Supply market overview sections" />

      <BentoSection id="lend-supply-perf" label="Performance" icon={<ShowChartRoundedIcon />}>
        <Box sx={GRID_8}>
          {supplyApyCard}
          {rewardsOrProjCard}
        </Box>
      </BentoSection>

      <BentoSection id="lend-supply-liq" label="Liquidity" icon={<WaterDropOutlinedIcon />}>
        <Box sx={GRID_8}>
          {liquiditySplitCard}
          {utilCapCard}
        </Box>
      </BentoSection>

      <BentoSection id="lend-supply-safety" label="Safety" icon={<SecurityOutlinedIcon />}>
        <Box sx={GRID_8}>
          <ContractsTreeTile span={siblings.length > 0 ? 4 : 8} items={supplyContractsItems} />
          {siblingsCard}
        </Box>
      </BentoSection>
      </Box>
    </Box>
  );
}

// ============================================================================
// 2. BORROW BENTO (Pair-First: Collateral -> Debt)
// ============================================================================

export function LendBorrowBento({
  collateral,
  debt,
  blndPx,
  sim,
  spokeId,
}: {
  collateral: Market;
  debt: Market;
  blndPx: number | null;
  sim: BorrowHealthSim;
  spokeId: number | null;
}) {
  const [section, setSection] = useState("risk");
  const { ltv, liqThreshold } = pairRiskFactors(collateral, debt, spokeId);
  const cRates = effectiveRates(collateral, blndPx);
  const dRates = effectiveRates(debt, blndPx);
  const spread = (cRates.effSupplyApy ?? 0) - (dRates.effBorrowApy ?? 0);

  const sections: BentoSectionSpec[] = [
    { key: "risk", label: "Position & Risk", icon: <SecurityOutlinedIcon /> },
    { key: "rates", label: "Rates & Liquidity", icon: <ShowChartRoundedIcon /> },
    { key: "params", label: "Parameters", icon: <TuneRoundedIcon /> },
  ];

  const jump = (id: string) => {
    setSection(id);
    document.getElementById(`lend-borrow-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const ltvCapPct = Math.max(1, ltv * 100);
  const liqCapPct = Math.max(ltvCapPct, liqThreshold * 100);
  const hfColor = sim.healthAfter == null ? "#FFFFFF" : sim.healthAfter < 1.25 ? RED : sim.healthAfter < 1.6 ? ORANGE : GREEN;
  const proto = LEND_PROTOCOLS[debt.protocol];
  const protoBg = debt.protocol === "blend" ? "#00C86F" : debt.protocol === "precept" ? "#0C1E40" : "#0B0B0D";

  const healthSimCard = (
    <BentoTile sx={{ gridColumn: { xs: "span 1", sm: "span 4", md: "span 8" }, gap: "12px" }}>
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "8px" }}>
        <Typography sx={LABEL_SX}>Health & Liquidation Simulator</Typography>
        {(sim.otherCollUsd > 0.01 || sim.otherDebtUsd > 0.01) && (
          <Tooltip
            title="Blend pools and XOXNO accounts share collateral across legs inside the same pool/account."
            arrow
            placement="top"
          >
            <Box
              sx={{
                px: "9px",
                py: "3px",
                borderRadius: "9999px",
                backgroundColor: "rgba(117,165,255,0.12)",
                border: "1px solid rgba(117,165,255,0.28)",
                fontSize: "11.5px",
                fontWeight: 600,
                color: BLUE,
              }}
            >
              Shared margin · +{compactUsd(sim.otherCollUsd)} coll / {compactUsd(sim.otherDebtUsd)} debt
            </Box>
          </Tooltip>
        )}
      </Box>

      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "repeat(2, 1fr)", sm: "repeat(4, 1fr)" }, gap: "10px" }}>
        {[
          { label: "Health Factor", val: sim.healthAfter != null ? sim.healthAfter.toFixed(2) : "∞", color: hfColor },
          { label: "Current LTV", val: `${sim.ltvAfterPct.toFixed(1)}%`, color: sim.ltvAfterPct >= ltvCapPct * 0.9 ? ORANGE : "#FFFFFF" },
          {
            label: `Liq. Price (${collateral.code}/${debt.code})`,
            val: sim.liqPriceAfter != null && sim.liqPriceAfter > 0
              ? sim.liqPriceAfter >= 1 ? sim.liqPriceAfter.toFixed(4) : sim.liqPriceAfter.toPrecision(4)
              : "—",
            color: sim.liqPriceAfter ? ORANGE : "rgba(255,255,255,0.5)",
          },
          { label: "Safe Borrow Room", val: compactUsd(sim.maxBorrowUsd), color: GREEN },
        ].map((k) => (
          <Box
            key={k.label}
            sx={{ p: "10px 12px", borderRadius: "14px", backgroundColor: "rgba(255,255,255,0.025)", border: "1px solid rgba(255,255,255,0.06)" }}
          >
            <Typography sx={{ fontSize: "11.5px", color: "rgba(255,255,255,0.5)" }}>{k.label}</Typography>
            <Typography sx={{ fontSize: "18px", fontWeight: 600, color: k.color, mt: "2px", fontVariantNumeric: "tabular-nums" }}>
              {k.val}
            </Typography>
          </Box>
        ))}
      </Box>

      {/* Segmented LTV Health Bar */}
      <LtvHealthBar
        ltvPct={sim.ltvAfterPct}
        maxLtvPct={ltvCapPct}
        liqThresholdPct={liqCapPct}
        ticks={64}
      />
    </BentoTile>
  );

  const debtLiqCard = (
    <BentoTile sx={{ gridColumn: { xs: "span 1", sm: "span 2", md: "span 2" }, gap: "6px" }}>
      <Typography sx={LABEL_SX}>{debt.code} Liquidity</Typography>
      <Typography sx={VAL_SX}>{compactUsd(debt.availableUsd)}</Typography>
      <StatRow label="Total Supplied" value={compactUsd(debt.suppliedUsd)} />
      <StatRow label="Total Borrowed" value={compactUsd(debt.borrowedUsd)} />
      <StatRow label="Utilization" value={pct(debt.utilPct, 1)} />
    </BentoTile>
  );

  const carryCard = (
    <BentoTile sx={{ gridColumn: { xs: "span 1", sm: "span 2", md: "span 2" }, gap: "6px" }}>
      <Typography sx={LABEL_SX}>Net Carry Spread</Typography>
      <Typography sx={{ ...VAL_SX, color: spread >= 0 ? GREEN : ORANGE }}>
        {spread >= 0 ? "+" : ""}
        {pct(spread)}
      </Typography>
      <StatRow label={`${collateral.code} Earn`} value={pct(cRates.effSupplyApy)} color={(cRates.effSupplyApy ?? 0) > 0 ? GREEN : undefined} />
      <StatRow label={`${debt.code} Borrow`} value={pct(dRates.effBorrowApy)} />
    </BentoTile>
  );

  const pairParamsCard = (
    <BentoTile sx={{ gridColumn: { xs: "span 1", sm: "span 4", md: "span 4" }, gap: "4px" }}>
      <Typography sx={{ ...LABEL_SX, mb: "4px" }}>Pair Risk Parameters</Typography>
      <StatRow label={`${collateral.code} Collateral Factor`} value={collateral.ltvPct != null ? `${collateral.ltvPct.toFixed(1)}%` : "—"} />
      {collateral.protocol !== "xoxno" && (
        <StatRow label={`${debt.code} Liability Factor`} value={debt.lFactor != null ? `${(debt.lFactor * 100).toFixed(1)}%` : "100%"} />
      )}
      <StatRow label="Effective Max LTV" value={`${ltvCapPct.toFixed(1)}%`} />
      <StatRow label="Liquidation Threshold" value={`${liqCapPct.toFixed(1)}%`} color={ORANGE} />
      <StatRow
        label="Min Collateral Floor"
        value={collateral.protocol === "xoxno" ? "$5.00" : collateral.minCollateralUsd ? formatUsd(collateral.minCollateralUsd) : "None"}
      />
    </BentoTile>
  );

  const borrowContractsItems = [
    { label: collateral.protocol === "xoxno" ? "Controller" : "Pool", addr: collateral.protocol === "xoxno" ? "CAUCMIN5KSXEVZ7NMXR3LZATGD5EFIEUI5XWTFLYRO2R5OTXI22WE5JX" : collateral.pool },
    { label: `${collateral.code} Collateral`, addr: collateral.contract },
    { label: `${debt.code} Debt`, addr: debt.contract },
    { label: "Price Oracle", addr: collateral.oracle ?? debt.oracle },
  ];

  const hfTier = sim.healthAfter == null ? 3 : sim.healthAfter >= 2 ? 3 : sim.healthAfter >= 1.5 ? 2 : sim.healthAfter >= 1.25 ? 1 : 0;
  const debtUtil = debt.utilPct ?? 0;
  const borrowKink = debt.rateModel ? rateModelKinkPct(debt.rateModel) : 80;
  const mobileBorrowMetrics: EarnMetricItem[] = [
    {
      id: "health",
      section: "risk",
      label: "Health Factor",
      value: sim.healthAfter != null ? sim.healthAfter.toFixed(2) : "∞",
      valueColor: hfColor,
      subValue: `LTV ${sim.ltvAfterPct.toFixed(1)}%`,
      layout: "hero",
      visual: <MiniSegmentedBlocks activeIndex={hfTier} colors={[RED, ORANGE, "#A3BE44", GREEN]} />,
      detailContent: healthSimCard,
    },
    {
      id: "safe_borrow",
      section: "risk",
      label: "Safe Borrow Room",
      value: compactUsd(sim.maxBorrowUsd),
      valueColor: GREEN,
      layout: "half",
      visual: <MiniGaugeBarVisual pct={Math.min(100, sim.ltvAfterPct)} color={GREEN} />,
      detailContent: healthSimCard,
    },
    {
      id: "liq_price",
      section: "risk",
      label: "Current LTV",
      value: `${sim.ltvAfterPct.toFixed(1)}%`,
      layout: "half",
      visual: <MiniSplitBarVisual ratios={[Math.max(6, sim.ltvAfterPct), Math.max(8, ltvCapPct - sim.ltvAfterPct)]} colors={[ORANGE, GREEN]} />,
      detailContent: healthSimCard,
    },
    {
      id: "rate_curve",
      section: "rates",
      label: `${debt.code} Interest Rate Curve`,
      value: pct(dRates.effBorrowApy),
      subValue: `Kink ${borrowKink.toFixed(0)}%`,
      layout: "hero",
      visual: (
        <MiniRangeRuler
          loText={pct(dRates.effBorrowApy)}
          hiText={pct(debt.borrowApy)}
          ratio={debt.borrowApy && debt.borrowApy > 0 ? Math.min(0.95, (dRates.effBorrowApy ?? 0) / debt.borrowApy) : 0.65}
          color={BLUE}
        />
      ),
      detailContent: <MiniRateCurveTile market={debt} title={`${debt.code} Interest Rate Curve`} span={4} />,
    },
    {
      id: "debt_liq",
      section: "rates",
      label: `${debt.code} Liquidity`,
      value: compactUsd(debt.availableUsd),
      valueColor: GREEN,
      layout: "half",
      visual: <MiniDropletVisual filledBands={debtUtil < 50 ? 4 : debtUtil < 75 ? 3 : 2} />,
      detailContent: debtLiqCard,
    },
    {
      id: "carry",
      section: "rates",
      label: "Net Carry Spread",
      value: `${spread >= 0 ? "+" : ""}${pct(spread)}`,
      valueColor: spread >= 0 ? GREEN : ORANGE,
      layout: "half",
      visual: <MiniDotMatrix splitCols={spread >= 0 ? 8 : 4} hasData />,
      detailContent: carryCard,
    },
    {
      id: "params",
      section: "params",
      label: "Pair Risk Parameters",
      value: `${ltvCapPct.toFixed(1)}%`,
      layout: "half",
      visual: <MiniGaugeBarVisual pct={ltvCapPct} color={GREEN} />,
      detailContent: pairParamsCard,
    },
    {
      id: "liq_thresh",
      section: "params",
      label: "Liquidation Threshold",
      value: `${liqCapPct.toFixed(1)}%`,
      valueColor: ORANGE,
      layout: "half",
      visual: <MiniSplitBarVisual ratios={[ltvCapPct, Math.max(8, liqCapPct - ltvCapPct)]} colors={[GREEN, ORANGE]} />,
      detailContent: pairParamsCard,
    },
    {
      id: "contracts",
      section: "params",
      label: "Contracts",
      value: shortAddr(debt.contract),
      layout: "row",
      preview: (
        <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
          <Typography sx={{ fontSize: "14px", fontWeight: 600, color: "#FFFFFF" }}>
            {collateral.code} → {debt.code}
          </Typography>
          <Typography sx={{ fontSize: "12.5px", color: "rgba(255,255,255,0.52)", fontVariantNumeric: "tabular-nums" }}>
            {shortAddr(debt.contract)}
          </Typography>
        </Box>
      ),
      detailContent: <ContractsTreeTile span={8} items={borrowContractsItems} />,
    },
  ];

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "20px" }}>
      <EarnDetailMobileOverview
        idPrefix="lend-bor-mob"
        sections={sections}
        entity={{
          icon: <TokenLogo code={debt.code} issuer={debt.issuer} contract={debt.contract} src={debt.xoxno?.logoUrl} size="40px" />,
          protocolLogo: proto.logo,
          protocolName: proto.name,
          protocolBg: protoBg,
          title: `${collateral.code} → ${debt.code}`,
          subtitle: `${proto.name} · Borrow`,
        }}
        metrics={mobileBorrowMetrics}
      />

      <Box sx={{ display: { xs: "none", md: "flex" }, flexDirection: "column", gap: "20px" }}>
      <BentoSectionPills sections={sections} active={section} onSelect={jump} label="Borrow pair overview sections" />

      <BentoSection id="lend-borrow-risk" label="Position & Risk" icon={<SecurityOutlinedIcon />}>
        <Box sx={GRID_8}>{healthSimCard}</Box>
      </BentoSection>

      <BentoSection id="lend-borrow-rates" label="Rates & Liquidity" icon={<ShowChartRoundedIcon />}>
        <Box sx={GRID_8}>
          <MiniRateCurveTile market={debt} title={`${debt.code} Interest Rate Curve`} span={4} />
          {debtLiqCard}
          {carryCard}
        </Box>
      </BentoSection>

      <BentoSection id="lend-borrow-params" label="Parameters" icon={<TuneRoundedIcon />}>
        <Box sx={GRID_8}>
          {pairParamsCard}
          <ContractsTreeTile span={4} items={borrowContractsItems} />
        </Box>
      </BentoSection>
      </Box>
    </Box>
  );
}

// ============================================================================
// 3. MULTIPLY BENTO (Pair + Leverage Strategy)
// ============================================================================

export function LendMultiplyBento({
  collateral,
  debt,
  side,
  leverage,
  blndPx,
  spokeId,
}: {
  collateral: Market;
  debt: Market;
  side: LevSide;
  leverage: number;
  blndPx: number | null;
  spokeId: number | null;
}) {
  const [section, setSection] = useState("sim");
  const { ltv, liqThreshold } = pairRiskFactors(collateral, debt, spokeId);
  const cRates = effectiveRates(collateral, blndPx);
  const dRates = effectiveRates(debt, blndPx);
  const pt = evalLeveragePoint(collateral, debt, ltv, liqThreshold, blndPx, leverage, side);

  const sections: BentoSectionSpec[] = [
    { key: "sim", label: "Simulation & Risk", icon: <SecurityOutlinedIcon /> },
    { key: "rates", label: "Spread & Rates", icon: <ShowChartRoundedIcon /> },
    { key: "exec", label: "Execution & Contracts", icon: <TuneRoundedIcon /> },
  ];

  const jump = (id: string) => {
    setSection(id);
    document.getElementById(`lend-mult-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const proto = LEND_PROTOCOLS[collateral.protocol];
  const protoBg = collateral.protocol === "blend" ? "#00C86F" : collateral.protocol === "precept" ? "#0C1E40" : "#0B0B0D";

  const posEconCard = (
    <BentoTile sx={{ gridColumn: { xs: "span 1", sm: "span 4", md: "span 5" }, gap: "8px" }}>
      <Typography sx={LABEL_SX}>Position Economics at {leverage.toFixed(1)}x</Typography>
      <Box sx={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "8px" }}>
        {[
          { label: "Health Factor", value: pt.health != null ? pt.health.toFixed(2) : "—", color: pt.health && pt.health < 1.35 ? ORANGE : GREEN },
          {
            label: "Liq. Buffer",
            value: pt.liqMovePct != null ? `${pt.liqMovePct >= 0 ? "+" : ""}${pt.liqMovePct.toFixed(1)}%` : "—",
            color: ORANGE,
          },
          {
            label: "Net APY",
            value: `${pt.netApy >= 0 ? "+" : ""}${pt.netApy.toFixed(2)}%`,
            color: pt.netApy >= 0 ? GREEN : ORANGE,
          },
        ].map((k) => (
          <Box key={k.label} sx={{ p: "10px", borderRadius: "12px", backgroundColor: "rgba(255,255,255,0.025)", border: "1px solid rgba(255,255,255,0.06)" }}>
            <Typography sx={{ fontSize: "11.5px", color: "rgba(255,255,255,0.5)" }}>{k.label}</Typography>
            <Typography sx={{ fontSize: "17px", fontWeight: 600, color: k.color, mt: "2px", fontVariantNumeric: "tabular-nums" }}>
              {k.value}
            </Typography>
          </Box>
        ))}
      </Box>
      <Typography sx={{ fontSize: "12px", color: "rgba(255,255,255,0.5)" }}>
        Seidar caps opening leverage so health stays at or above {MIN_HEALTH.toFixed(2)} after swap slippage.
      </Typography>
    </BentoTile>
  );

  const yieldAttribCard = (
    <BentoTile sx={{ gridColumn: { xs: "span 1", sm: "span 4", md: "span 3" }, gap: "4px" }}>
      <Typography sx={{ ...LABEL_SX, mb: "4px" }}>Net Yield Attribution</Typography>
      <StatRow
        label={`${collateral.code} earn × ${leverage.toFixed(1)}x`}
        value={`+${pct((cRates.effSupplyApy ?? 0) * leverage)}`}
        color={GREEN}
      />
      <StatRow
        label={`${debt.code} borrow × ${(leverage - 1).toFixed(1)}x`}
        value={`−${pct((dRates.effBorrowApy ?? 0) * (leverage - 1))}`}
        color={ORANGE}
      />
      <Box sx={{ borderTop: "1px solid rgba(255,255,255,0.08)", mt: "4px", pt: "4px" }}>
        <StatRow
          label="Net Strategy APY"
          value={`${pt.netApy >= 0 ? "+" : ""}${pct(pt.netApy)}`}
          color={pt.netApy >= 0 ? GREEN : ORANGE}
        />
      </Box>
    </BentoTile>
  );

  const pairLimitsCard = (
    <BentoTile sx={{ gridColumn: { xs: "span 1", sm: "span 4", md: "span 4" }, gap: "4px" }}>
      <Typography sx={{ ...LABEL_SX, mb: "4px" }}>Pair Limits</Typography>
      <StatRow label="Effective Pair Max LTV" value={`${(ltv * 100).toFixed(1)}%`} />
      <StatRow label="Liquidation Threshold" value={`${(liqThreshold * 100).toFixed(1)}%`} color={ORANGE} />
      <StatRow label={`${debt.code} Available Liquidity`} value={compactUsd(debt.availableUsd)} />
      <StatRow label="Safety Health Floor" value={`${MIN_HEALTH.toFixed(2)}`} color={GREEN} />
    </BentoTile>
  );

  const routeCard = (
    <BentoTile sx={{ gridColumn: { xs: "span 1", sm: "span 4", md: "span 4" }, gap: "4px" }}>
      <Typography sx={{ ...LABEL_SX, mb: "4px" }}>Atomic Flash-Loop Route</Typography>
      <StatRow label="Venue" value={proto.name} />
      <StatRow
        label="Swap Router"
        value={collateral.protocol === "xoxno" ? "XOXNO Aggregator" : "Soroswap / Aqua Aggregator"}
      />
      <StatRow label="Default Slippage" value="0.50%" />
      <StatRow label="Close / Unwind" value="1-tx flash unwind" color={GREEN} />
    </BentoTile>
  );

  const multContractsItems = [
    { label: collateral.protocol === "xoxno" ? "Controller" : "Pool", addr: collateral.protocol === "xoxno" ? "CAUCMIN5KSXEVZ7NMXR3LZATGD5EFIEUI5XWTFLYRO2R5OTXI22WE5JX" : collateral.pool },
    { label: `${collateral.code} Collateral`, addr: collateral.contract },
    { label: `${debt.code} Debt`, addr: debt.contract },
    { label: "Price Oracle", addr: collateral.oracle ?? debt.oracle },
  ];

  const multHfTier = pt.health == null ? 2 : pt.health >= 1.8 ? 3 : pt.health >= 1.45 ? 2 : pt.health >= 1.25 ? 1 : 0;
  const mobileMultMetrics: EarnMetricItem[] = [
    {
      id: "net_apy",
      section: "sim",
      label: "Net APY",
      value: `${pt.netApy >= 0 ? "+" : ""}${pt.netApy.toFixed(2)}%`,
      valueColor: pt.netApy >= 0 ? GREEN : ORANGE,
      subValue: `@ ${leverage.toFixed(1)}x`,
      layout: "hero",
      visual: (
        <MiniRangeRuler
          loText={pct(cRates.effSupplyApy)}
          hiText={`${pt.netApy >= 0 ? "+" : ""}${pt.netApy.toFixed(1)}%`}
          ratio={pt.netApy >= 0 ? 0.78 : 0.25}
          color={pt.netApy >= 0 ? GREEN : ORANGE}
        />
      ),
      detailContent: posEconCard,
    },
    {
      id: "health",
      section: "sim",
      label: "Health Factor",
      value: pt.health != null ? pt.health.toFixed(2) : "—",
      valueColor: pt.health && pt.health < 1.35 ? ORANGE : GREEN,
      layout: "half",
      visual: <MiniSegmentedBlocks activeIndex={multHfTier} colors={[RED, ORANGE, "#A3BE44", GREEN]} />,
      detailContent: posEconCard,
    },
    {
      id: "yield_attrib",
      section: "sim",
      label: "Net Yield Attribution",
      value: pt.liqMovePct != null ? `${pt.liqMovePct >= 0 ? "+" : ""}${pt.liqMovePct.toFixed(1)}%` : "—",
      valueColor: ORANGE,
      layout: "half",
      visual: <MiniFlowBarsVisual values={[0.35, 0.5, 0.65, 0.8, 0.9, 1]} signed={false} />,
      detailContent: yieldAttribCard,
    },
    {
      id: "rate_risk",
      section: "rates",
      label: `${debt.code} Borrow Rate Risk`,
      value: pct(dRates.effBorrowApy),
      layout: "half",
      visual: <MiniSplitBarVisual ratios={[Math.max(10, debt.utilPct ?? 40), Math.max(10, 100 - (debt.utilPct ?? 40))]} colors={[BLUE, GREEN]} />,
      detailContent: <MiniRateCurveTile market={debt} title={`${debt.code} Borrow Rate Risk`} span={4} />,
    },
    {
      id: "pair_limits",
      section: "rates",
      label: "Pair Limits",
      value: compactUsd(debt.availableUsd),
      valueColor: GREEN,
      layout: "half",
      visual: <MiniDropletVisual filledBands={(debt.utilPct ?? 0) < 60 ? 4 : 2} />,
      detailContent: pairLimitsCard,
    },
    {
      id: "route",
      section: "exec",
      label: "Atomic Flash-Loop Route",
      value: "1-tx flash unwind",
      layout: "row",
      preview: (
        <Typography sx={{ fontSize: "14px", fontWeight: 500, color: "#FFFFFF" }} noWrap>
          {proto.name} · {collateral.protocol === "xoxno" ? "XOXNO Aggregator" : "Soroswap / Aqua Aggregator"}
        </Typography>
      ),
      detailContent: routeCard,
    },
    {
      id: "contracts",
      section: "exec",
      label: "Contracts",
      value: shortAddr(collateral.contract),
      layout: "row",
      preview: (
        <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
          <Typography sx={{ fontSize: "14px", fontWeight: 600, color: "#FFFFFF" }}>
            {collateral.code} / {debt.code}
          </Typography>
          <Typography sx={{ fontSize: "12.5px", color: "rgba(255,255,255,0.52)", fontVariantNumeric: "tabular-nums" }}>
            {shortAddr(collateral.contract)}
          </Typography>
        </Box>
      ),
      detailContent: <ContractsTreeTile span={8} items={multContractsItems} />,
    },
  ];

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "20px" }}>
      <EarnDetailMobileOverview
        idPrefix="lend-mult-mob"
        sections={sections}
        entity={{
          icon: <TokenLogo code={collateral.code} issuer={collateral.issuer} contract={collateral.contract} src={collateral.xoxno?.logoUrl} size="40px" />,
          protocolLogo: proto.logo,
          protocolName: proto.name,
          protocolBg: protoBg,
          title: `${collateral.code} / ${debt.code} ${leverage.toFixed(1)}x`,
          subtitle: `${proto.name} · ${side === "short" ? "Short" : "Long"} Multiply`,
        }}
        metrics={mobileMultMetrics}
      />

      <Box sx={{ display: { xs: "none", md: "flex" }, flexDirection: "column", gap: "20px" }}>
      <BentoSectionPills sections={sections} active={section} onSelect={jump} label="Multiply overview sections" />

      <BentoSection id="lend-mult-sim" label="Simulation & Risk" icon={<SecurityOutlinedIcon />}>
        <Box sx={GRID_8}>
          {posEconCard}
          {yieldAttribCard}
        </Box>
      </BentoSection>

      <BentoSection id="lend-mult-rates" label="Spread & Rates" icon={<ShowChartRoundedIcon />}>
        <Box sx={GRID_8}>
          <MiniRateCurveTile market={debt} title={`${debt.code} Borrow Rate Risk`} span={4} />
          {pairLimitsCard}
        </Box>
      </BentoSection>

      <BentoSection id="lend-mult-exec" label="Execution & Contracts" icon={<TuneRoundedIcon />}>
        <Box sx={GRID_8}>
          {routeCard}
          <ContractsTreeTile span={4} items={multContractsItems} />
        </Box>
      </BentoSection>
      </Box>
    </Box>
  );
}
