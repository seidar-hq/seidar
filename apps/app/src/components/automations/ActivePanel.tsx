"use client";

// What runs on the selected smart account: the automations the keeper watches (with its latest
// actions), and the rules actually installed on chain — read back from the account and the guard,
// not from Seidar's database. Disabling removes the rules (owner-signed); only then does the
// keeper stop. A rule no automation uses can be removed on its own.

import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Link from "@mui/material/Link";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import BoltOutlinedIcon from "@mui/icons-material/BoltOutlined";
import GavelOutlinedIcon from "@mui/icons-material/GavelOutlined";
import { codeOf, disableAutomation, pct, removeRule, type Automation, type AutomationRun, type OnChainRule, type Tok } from "@/lib/automation";
import { explorerTx, type Signer, type TxStep } from "@/lib/tx";
import { Inset, Panel, PanelTitle } from "./parts";

export const KIND_LABEL: Record<string, string> = {
  protection: "Liquidation protection",
  leverage: "Leverage management",
  repay_price: "Repay on price",
  boost_price: "Boost on price",
  stop_loss: "Stop loss",
  take_profit: "Take profit",
  switch: "Collateral switch",
  limit: "Limit order",
  limit_oco: "Limit · OCO",
  limit_buy_oco: "Limit Buy → OCO",
  limit_trailing_sl: "Limit · Trailing Stop Loss",
  dca: "DCA",
  lp_compound: "Auto-compound",
  lp_exit: "LP stop loss",
};

const LIMIT_STRATEGY_LABEL: Record<string, string> = {
  take_profit: "Take Profit",
  stop_loss: "Stop Loss",
  buy_dip: "Buy the Dip",
  buy_pump: "Buy the Pump",
};

function kindTitle(a: Automation): string {
  if (a.kind === "limit") {
    const s = typeof a.config?.strategy === "string" ? LIMIT_STRATEGY_LABEL[a.config.strategy] : null;
    if (s) return `Limit · ${s}`;
  }
  return KIND_LABEL[a.kind] ?? a.kind;
}

const ago = (iso: string) => {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  return s < 90 ? `${Math.round(s)}s ago` : s < 5400 ? `${Math.round(s / 60)}m ago` : s < 129_600 ? `${Math.round(s / 3600)}h ago` : `${Math.round(s / 86_400)}d ago`;
};

const fmtTrailPx = (v: number) => (v >= 100 ? v.toFixed(2) : v.toPrecision(5));

function summary(a: Automation, tokens: Tok[]): string {
  const c = a.config;
  const pair = a.collateral && a.debt ? `${codeOf(tokens, a.collateral)} / ${codeOf(tokens, a.debt)}` : "";
  switch (a.kind) {
    case "protection":
      return `${pair} · repay below ${pct(Number(c.triggerHf))} to ${pct(Number(c.targetHf))}`;
    case "leverage":
      return `${pair} · ${pct(Number(c.triggerHf))}–${c.boostEnabled ? pct(Number(c.boostOver)) : "∞"}`;
    case "repay_price":
    case "boost_price":
    case "stop_loss":
    case "take_profit":
      return `${pair} · when ${codeOf(tokens, a.collateral)} ${c.direction === "over" ? "over" : "under"} ${c.price}`;
    case "switch":
      return `${codeOf(tokens, String(c.from))} → ${codeOf(tokens, String(c.to))} · ${c.direction} ${c.price}`;
    case "limit":
      return c.direction && c.price != null
        ? `sell ${c.sellCode} for ${c.buyCode} · ${c.priceBaseCode ?? c.sellCode} ${c.direction === "over" ? "over" : "under"} ${c.price}`
        : `sell ${c.sellCode} for ${c.buyCode} at ${c.price ?? "limit"}`;
    case "limit_oco":
      return `sell ${c.sellCode} for ${c.buyCode} · TP > ${c.tpPrice} · SL < ${c.slPrice}`;
    case "limit_buy_oco":
      return `buy ${c.baseCode} with ${c.quoteCode} < ${c.entryPrice} · TP > ${c.tpPrice} · SL < ${c.slPrice}`;
    case "limit_trailing_sl": {
      const bps = Number(c.trailingBps ?? 0);
      const pctStr = `${(bps / 100).toFixed(bps % 100 === 0 ? 0 : bps % 10 === 0 ? 1 : 2)}%`;
      return `sell ${c.sellCode} for ${c.buyCode} · trail ${pctStr}${c.activationPrice ? ` · activates ≥ ${c.activationPrice}` : ""}`;
    }
    case "dca":
      return `${c.sellCode} → ${c.buyCode} every ${Math.round(Number(c.intervalSec) / 3600)}h`;
    default:
      return pair;
  }
}

export function ActivePanel({
  account,
  automations,
  runs,
  rules,
  tokens,
  signer,
  disabled,
  run,
}: {
  account: string;
  automations: Automation[];
  runs: AutomationRun[];
  rules: OnChainRule[];
  tokens: Tok[];
  signer: Signer | null;
  disabled: string | null;
  run: (title: string, fn: (onSteps: (s: TxStep[]) => void) => Promise<unknown>) => void;
}) {
  const live = automations.filter((a) => a.status === "active");
  const past = automations.filter((a) => a.status !== "active").slice(0, 6);
  const onChain = new Set(rules.map((r) => r.id));
  const used = new Set(live.flatMap((a) => a.rules.map((r) => r.id)));
  const orphans = rules.filter((r) => r.id !== 0 && !used.has(r.id));
  return (
    <>
      <Panel>
        <PanelTitle icon={<BoltOutlinedIcon />} title="Running" subtitle="What the keeper watches on this account, and what it last did." />
        {live.length === 0 && <Typography sx={{ fontSize: "0.8125rem", color: "grey.200" }}>No automation on this account yet.</Typography>}
        {[...live, ...past].map((a) => {
          const mine = runs.filter((r) => r.automation_id === a.id).slice(0, 3);
          const ids = a.rules.filter((r) => onChain.has(r.id)).map((r) => r.id);
          return (
            <Inset key={a.id} sx={{ opacity: a.status === "active" ? 1 : 0.6 }}>
              <Box sx={{ display: "flex", justifyContent: "space-between", gap: "0.75rem", alignItems: "flex-start" }}>
                <Box sx={{ minWidth: 0 }}>
                  <Typography sx={{ fontSize: "0.875rem", fontWeight: 600, color: "common.black" }}>{kindTitle(a)}</Typography>
                  <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }}>{summary(a, tokens)}</Typography>
                </Box>
                {a.status === "active" ? (
                  <Tooltip title={disabled ?? ""} arrow disableHoverListener={!disabled}>
                    <span>
                      <Button
                        size="small"
                        variant="outlined"
                        disabled={!!disabled || !signer}
                        onClick={() => signer && run(`Disable ${kindTitle(a)}`, (on) => disableAutomation(signer, a, ids, on))}
                        sx={{ borderRadius: "999rem", flexShrink: 0 }}
                      >
                        Disable
                      </Button>
                    </span>
                  </Tooltip>
                ) : (
                  <Typography sx={{ fontSize: "0.75rem", color: "grey.200", flexShrink: 0 }}>{a.status === "done" ? "Finished" : "Off"}</Typography>
                )}
              </Box>
              {a.kind === "limit_trailing_sl" &&
                (Number(a.state?.highWatermark) > 0 ? (
                  <Typography sx={{ fontSize: "0.75rem", fontVariantNumeric: "tabular-nums" }}>
                    <Box component="span" sx={{ color: "#A3F063", fontWeight: 600 }}>
                      Peak: {fmtTrailPx(Number(a.state?.highWatermark))} {String(a.config.priceQuoteCode ?? a.config.buyCode ?? "")}
                    </Box>
                    {Number(a.state?.triggerPrice) > 0 && (
                      <>
                        {" · "}
                        <Box component="span" sx={{ color: "#F87171", fontWeight: 600 }}>
                          Trigger: {fmtTrailPx(Number(a.state?.triggerPrice))} {String(a.config.priceQuoteCode ?? a.config.buyCode ?? "")}
                        </Box>
                      </>
                    )}
                    {Number(a.state?.lastPrice) > 0 && (
                      <Box component="span" sx={{ color: "grey.200" }}>
                        {" · "}Last: {fmtTrailPx(Number(a.state?.lastPrice))}
                      </Box>
                    )}
                  </Typography>
                ) : a.config?.activationPrice ? (
                  <Typography sx={{ fontSize: "0.75rem", color: "grey.200", fontVariantNumeric: "tabular-nums" }}>
                    Pending activation ≥ {fmtTrailPx(Number(a.config.activationPrice))}{" "}
                    {String(a.config.priceQuoteCode ?? a.config.buyCode ?? "")}
                  </Typography>
                ) : null)}
              <Typography sx={{ fontSize: "0.75rem", color: "common.black" }}>
                {a.last_note || "Watching…"}
                {a.last_check_at ? <Box component="span" sx={{ color: "grey.200" }}> · checked {ago(a.last_check_at)}</Box> : null}
              </Typography>
              {mine.map((r) => (
                <Typography key={r.id} sx={{ fontSize: "0.6875rem", color: r.status === "executed" ? "green.main" : "warning.main" }}>
                  {r.status === "executed" ? "✓" : "✗"} {r.note.slice(0, 140)} · {ago(r.created_at)}
                  {r.tx_hash && (
                    <>
                      {" · "}
                      <Link href={explorerTx(r.tx_hash)} target="_blank" rel="noreferrer" sx={{ color: "inherit" }}>
                        tx
                      </Link>
                    </>
                  )}
                </Typography>
              ))}
              <Typography sx={{ fontSize: "0.6875rem", color: "grey.200" }}>
                Rules {a.rules.map((r) => `#${r.id}${onChain.has(r.id) ? "" : " (removed)"}`).join(", ")}
              </Typography>
            </Inset>
          );
        })}
      </Panel>
      <Panel>
        <PanelTitle icon={<GavelOutlinedIcon />} title="Rules on chain" subtitle="Read from the account and the guard. Rule #0 is yours (your wallet) and can't be removed." />
        {rules.length === 0 && <Typography sx={{ fontSize: "0.8125rem", color: "grey.200" }}>Reading…</Typography>}
        {rules.map((r) => {
          const p = r.params as { action?: unknown; trigger?: unknown; one_shot?: boolean } | null;
          const action = Array.isArray(p?.action) ? String(p?.action[0]) : p?.action ? String(p.action) : r.id === 0 ? "Owner" : "—";
          const target = r.target ? codeOf(tokens, r.target) : "any call";
          return (
            <Box key={r.id} sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem", fontSize: "0.75rem" }}>
              <Box sx={{ minWidth: 0 }}>
                <Typography sx={{ fontSize: "0.8125rem", color: "common.black" }}>
                  #{r.id} {action} <Box component="span" sx={{ color: "grey.200" }}>on {target}</Box>
                </Typography>
                <Typography sx={{ fontSize: "0.6875rem", color: r.id === 0 || (r.keeper && r.guarded) ? "grey.200" : "warning.main" }}>
                  {r.id === 0 ? "your wallet, any call" : r.keeper && r.guarded ? `keeper, bounded by the guard${p?.one_shot ? " · runs once" : ""}` : "not a guarded Seidar keeper rule"}
                </Typography>
              </Box>
              {r.id !== 0 && orphans.some((o) => o.id === r.id) && (
                <Button
                  size="small"
                  variant="text"
                  disabled={!!disabled || !signer}
                  onClick={() => signer && run(`Remove rule #${r.id}`, (on) => removeRule(signer, account, r.id, on))}
                >
                  Remove
                </Button>
              )}
            </Box>
          );
        })}
      </Panel>
    </>
  );
}
