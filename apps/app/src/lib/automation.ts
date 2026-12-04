"use client";
// Client-side automation data + flows (the UI in components/automations is MUI; this is the
// protocol/logic layer). An automation is a *plan* (kind, the position it watches, the keeper's
// settings and the keeper rules it installs). Enabling signs one add_context_rule per rule — the
// API names each with the plan's tag, so the owner's signatures commit to the whole plan — then
// registers the plan (the API finds the rules on chain and checks them against the plan exactly).
// Disabling removes each rule (owner-signed); only then can the automation be switched off.
// Everything is gated on the API's /automation/config.enabled (false until the audited contracts
// are deployed) and on NEXT_PUBLIC_ENABLE_AUTOMATIONS (lib/features.ts).

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "./api";
import { postJson, signAndSend, TxError, TxPending, readableError, type Signer, type TxStep } from "./tx";
import { WatchOnlyError } from "./wallets";

export type AutomationConfig = {
  enabled: boolean;
  network?: string;
  guard: string | null;
  strategy: string | null;
  router: string | null;
  keeper: string | null;
  ledger: number | null;
  supportedPools: string[];
  blendPools: { address: string; name: string; status: number | null }[];
  xoxno?: { controller: string; supported: boolean };
};

export type SmartAccount = { address: string; txHash: string; created_at: string };

export type RuleRef = { id: number; role: string; target: string };

export type Automation = {
  id: number;
  account: string;
  kind: string;
  pool: string;
  collateral: string;
  debt: string;
  config: Record<string, unknown>;
  rules: RuleRef[];
  state?: Record<string, unknown>;
  status: string;
  last_check_at: string | null;
  last_health: number | null;
  last_note: string;
  tag?: string;
  created_at: string;
};

export type AutomationRun = {
  id: number;
  automation_id: number;
  kind: string;
  health_before: number | null;
  health_after: number | null;
  tx_hash: string | null;
  status: string;
  note: string;
  created_at: string;
};

export type OnChainRule = {
  id: number;
  name: string;
  kind: string;
  target: string | null;
  signers: string[];
  policies: string[];
  keeper: boolean;
  guarded: boolean;
  params: Record<string, unknown> | null;
};

export type TriggerSpec =
  | { kind: "always" }
  | { kind: "health_below" | "health_above"; value: number }
  | { kind: "price_below" | "price_above"; base: string; quote: string; value: number };

export type Action = "Repay" | "Boost" | "Close" | "Switch" | "Approve" | "Swap" | "Compound" | "LpExit" | "Unwind";

/** A keeper rule as the API's plan carries it (automation-rules.ts RuleSpec). */
export type RuleSpec = {
  role: string;
  target: string;
  pool: string;
  action: Action;
  trigger: TriggerSpec;
  asset?: string;
  minHf?: number;
  repayAll?: boolean;
  maxHf?: number;
  sell?: string;
  buy?: string;
  maxAmount?: string;
  maxFill?: string;
  minRate?: string;
  maxSlippageBps?: number;
  oneShot?: boolean;
  cooldownLedgers?: number;
  validUntil?: number | null;
  xoxnoAccount?: string;
};

export type Plan = { kind: string; pool: string; collateral: string; debt: string; config: Record<string, unknown>; rules: RuleSpec[] };

export type PosLeg = {
  asset: string;
  hubId?: number;
  decimals: number;
  priceUsd: number;
  cf: number;
  lf: number;
  collateral: number;
  debt: number;
  collateralBase: string;
  debtBase: string;
};
export type PositionView = {
  pool: string;
  account: string;
  health: number | null;
  collateralUsd: number;
  debtUsd: number;
  legs: PosLeg[];
  accountId?: string;
  spokeId?: number;
};

export type Tok = { code: string; contract: string; decimals: number; issuer?: string | null };

const get = async <T = Record<string, unknown>>(path: string): Promise<T> => (await apiFetch(path, { cache: "no-store" })).json() as Promise<T>;

/** The automation config + this owner's accounts, automations and runs (polled). */
export function useAutomation(owner: string | null) {
  const [cfg, setCfg] = useState<AutomationConfig | null>(null);
  const [accounts, setAccounts] = useState<SmartAccount[]>([]);
  const [automations, setAutomations] = useState<Automation[]>([]);
  const [runs, setRuns] = useState<AutomationRun[]>([]);
  const [loaded, setLoaded] = useState(false);
  const reload = useCallback(async () => {
    try {
      const c = await get<AutomationConfig & { ok?: boolean }>("/api/automation/config");
      if (c?.ok) setCfg(c);
      if (!owner) {
        setAccounts([]);
        setAutomations([]);
        setRuns([]);
        return;
      }
      const [a, s] = await Promise.all([
        get<{ ok?: boolean; accounts?: SmartAccount[] }>(`/api/automation/accounts?owner=${owner}`),
        get<{ ok?: boolean; automations?: Automation[]; runs?: AutomationRun[] }>(`/api/automation/state?owner=${owner}`),
      ]);
      if (a?.ok) setAccounts(a.accounts ?? []);
      if (s?.ok) {
        setAutomations(s.automations ?? []);
        setRuns(s.runs ?? []);
      }
    } catch {
      /* keep last */
    } finally {
      setLoaded(true);
    }
  }, [owner]);
  useEffect(() => {
    reload();
    const t = setInterval(reload, 20_000);
    return () => clearInterval(t);
  }, [reload]);
  return { cfg, accounts, automations, runs, reload, loaded };
}

/** Poll a JSON endpoint while `path` is set. */
function usePolled<T>(path: string | null, every = 30_000) {
  const [data, setData] = useState<T | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    setData(null);
    setLoaded(false);
    if (!path) return;
    let dead = false;
    const read = () =>
      get<T & { ok?: boolean }>(path)
        .then((d) => {
          if (dead) return;
          setData(d?.ok ? d : null);
          setLoaded(true);
        })
        .catch(() => !dead && setLoaded(true));
    read();
    const t = setInterval(read, every);
    return () => {
      dead = true;
      clearInterval(t);
    };
  }, [path, every, tick]);
  return { data, loaded, refresh: () => setTick((n) => n + 1) };
}

/** The smart account's position in `pool` as the guard prices it (XOXNO: one of its accounts). */
export function usePositionView(account: string | null, pool: string | null, accountId?: string | null) {
  const q = account && pool ? `/api/automation/position?account=${account}&pool=${pool}${accountId ? `&accountId=${accountId}` : ""}` : null;
  const { data, loaded, refresh } = usePolled<{ position: PositionView | null; xoxnoAccounts?: { accountId: string; hubId: number; hasDebt: boolean }[] }>(q, 45_000);
  return { pos: data?.position ?? null, xoxnoAccounts: data?.xoxnoAccounts ?? [], loaded, refresh };
}

/** The account's context rules on chain (guard params decoded). */
export function useOnChainRules(account: string | null) {
  const { data, loaded, refresh } = usePolled<{ rules: OnChainRule[] }>(account ? `/api/automation/rules?account=${account}` : null, 60_000);
  return { rules: data?.rules ?? [], loaded, refresh };
}

/** The account's balances of `tokens`. */
export function useAccountBalances(account: string | null, tokens: string[]) {
  const key = tokens.join(",");
  const { data, refresh } = usePolled<{ balances: { token: string; balance: string }[] }>(
    account && key ? `/api/automation/account/balances?account=${account}&tokens=${key}` : null,
    45_000,
  );
  return { balances: data?.balances ?? [], refresh };
}

/** Oracle price of base in quote, as a price trigger compares it. */
export function useOraclePrice(pool: string | null, base: string | null, quote: string | null) {
  const { data, loaded } = usePolled<{ price: number }>(pool && base && quote && base !== quote ? `/api/automation/price?pool=${pool}&base=${base}&quote=${quote}` : null, 60_000);
  return { price: data?.price ?? null, loaded };
}

let tokCache: Tok[] | null = null;
export function useTokens(): Tok[] {
  const [tokens, setTokens] = useState<Tok[]>(tokCache ?? []);
  useEffect(() => {
    if (tokCache) return;
    get<{ ok?: boolean; tokens?: Tok[] }>("/api/swap/tokens")
      .then((d) => {
        if (d?.ok && d.tokens) {
          tokCache = d.tokens;
          setTokens(tokCache);
        }
      })
      .catch(() => {});
  }, []);
  return tokens;
}

export const codeOf = (tokens: Tok[], contract: string | null | undefined) =>
  tokens.find((t) => t.contract === contract)?.code ?? (contract ? `${contract.slice(0, 4)}…${contract.slice(-4)}` : "—");
export const decimalsOf = (tokens: Tok[], contract: string | null | undefined) => tokens.find((t) => t.contract === contract)?.decimals ?? 7;

/** Decimal string -> base units (BigInt string), or null. */
export function toBase(v: string, decimals: number): string | null {
  const s = v.trim();
  if (!/^\d*\.?\d*$/.test(s) || s === "" || s === ".") return null;
  const [w, f = ""] = s.split(".");
  return (BigInt(w || "0") * BigInt(10) ** BigInt(decimals) + BigInt((f + "0".repeat(decimals)).slice(0, decimals) || "0")).toString();
}
export const fromBase = (v: string | bigint, decimals: number) => Number(BigInt(v)) / 10 ** decimals;

/** Health factor as Seidar's safety ratio (1.30 -> 130%). */
export const pct = (hf: number | null | undefined, digits = 0) =>
  hf == null || !Number.isFinite(hf) ? "—" : hf >= 99 ? "∞" : `${(hf * 100).toFixed(digits)}%`;

// ---------- flows ----------

type Steps = (s: TxStep[]) => void;

/** One server-built tx -> wallet signature -> confirmation, as a TxDialog step. */
async function signStep(signer: Signer, all: TxStep[], onSteps: Steps, label: string, build: () => Promise<{ ok?: boolean; xdr?: string; error?: string } & Record<string, unknown>>) {
  const step: TxStep = { key: `k${all.length}`, label, status: "building" };
  all.push(step);
  const emit = () => onSteps(all.map((s) => ({ ...s })));
  emit();
  const b = await build().catch((e) => ({ ok: false, error: readableError(e) }) as { ok: false; error: string });
  if (!b?.ok || !b.xdr) {
    step.status = "failed";
    step.error = b?.error ?? "Could not build the transaction.";
    emit();
    throw new TxError(step.error);
  }
  step.xdr = b.xdr;
  try {
    const r = await signAndSend(b.xdr, signer, (st) => {
      step.status = st;
      emit();
    });
    step.status = "done";
    step.hash = r.hash;
    emit();
    return b;
  } catch (e) {
    if (e instanceof WatchOnlyError) step.status = "unsigned";
    else if (e instanceof TxPending) {
      step.status = "submitted";
      step.hash = e.hash;
    } else {
      step.status = "failed";
      step.error = e instanceof TxError ? e.message : readableError(e);
    }
    emit();
    throw e;
  }
}

/** Create a smart account: deploy (owner pays ~0.06 XLM), then record it. */
export async function createSmartAccount(signer: Signer, onSteps: Steps): Promise<string> {
  const all: TxStep[] = [];
  const b = await signStep(signer, all, onSteps, "Deploy your Seidar smart account", () => postJson("/api/automation/account/deploy", { owner: signer.address }));
  const account = String(b.account ?? "");
  await postJson("/api/automation/account/register", { owner: signer.address, account, hash: all[0]?.hash });
  return account;
}

/** Move a token between the wallet and the smart account. */
export async function transferAccount(signer: Signer, o: { account: string; token: string; amount: string; direction: "in" | "out"; label: string }, onSteps: Steps) {
  await signStep(signer, [], onSteps, o.label, () => postJson("/api/automation/account/transfer", { owner: signer.address, ...o }));
}

/** Supply / borrow / repay / withdraw on Blend as the smart account (owner signs). */
export async function lendFromAccount(
  signer: Signer,
  o: { account: string; pool: string; actions: { action: string; asset: string; amount: string }[]; label: string },
  onSteps: Steps,
) {
  await signStep(signer, [], onSteps, o.label, () =>
    postJson("/api/lending/build", { protocol: "blend", from: o.account, signer: signer.address, pool: o.pool, actions: o.actions }),
  );
}

const ROLE_LABEL: Record<string, string> = {
  repay: "Allow repays on the pool",
  boost: "Allow boosts on the pool",
  close: "Allow closing the position",
  switch: "Allow the collateral switch",
  unwind: "Allow unwind rounds on the pool",
  swap: "Allow the keeper to sell this token",
  entry: "Allow the entry Limit Buy swap",
  take_profit: "Allow the Take Profit sell swap",
  stop_loss: "Allow the Stop Loss sell swap",
  pool: "Allow the pool actions",
  reward: "Allow moving claimed AQUA",
  share: "Allow burning the pool shares",
};
const roleLabel = (role: string, tokens: Tok[], target: string) =>
  ROLE_LABEL[role] ?? (role.endsWith("approve") ? `Allow ${codeOf(tokens, target)} approvals for the pool` : `Allow ${codeOf(tokens, target)} deposits`);

/** XOXNO: rules target the controller (no approvals), bound to one XOXNO account. */
export function forXoxno(plan: Plan, accountId: string, hubId: number): Plan {
  return {
    ...plan,
    rules: plan.rules.filter((r) => r.action !== "Approve").map((r) => ({ ...r, target: plan.pool, xoxnoAccount: accountId })),
    config: { ...plan.config, protocol: "xoxno", accountId, hubId },
  };
}

/** Sign one keeper rule per plan rule, then register the plan. Returns the automation id. */
export async function enableAutomation(signer: Signer, account: string, plan: Plan, tokens: Tok[], onSteps: Steps): Promise<number> {
  const all: TxStep[] = [];
  for (const r of plan.rules) {
    await signStep(signer, all, onSteps, roleLabel(r.role, tokens, r.target), () =>
      postJson("/api/automation/rule/build", { owner: signer.address, account, plan, role: r.role }),
    );
  }
  const reg = await postJson<{ ok?: boolean; error?: string; id?: number }>("/api/automation/register", { owner: signer.address, account, plan });
  if (!reg.ok) {
    all.push({ key: "reg", label: "Start the keeper", status: "failed", error: reg.error ?? "Could not register the automation." });
    onSteps(all.map((s) => ({ ...s })));
    throw new TxError(reg.error ?? "Could not register the automation.");
  }
  all.push({ key: "reg", label: "Start the keeper", status: "done" });
  onSteps(all.map((s) => ({ ...s })));
  return Number(reg.id);
}

/** Remove one rule (owner-signed). */
export async function removeRule(signer: Signer, account: string, id: number, onSteps: Steps, all: TxStep[] = []) {
  await signStep(signer, all, onSteps, `Remove keeper rule #${id}`, () => postJson("/api/automation/rule/remove", { owner: signer.address, account, ruleId: id }));
}

/** Remove every keeper rule of an automation still on chain, then switch it off. */
export async function disableAutomation(signer: Signer, a: Automation, onChainIds: number[], onSteps: Steps) {
  const all: TxStep[] = [];
  for (const r of a.rules) if (onChainIds.includes(r.id)) await removeRule(signer, a.account, r.id, onSteps, all);
  const s = await postJson<{ ok?: boolean; error?: string }>("/api/automation/status", { owner: signer.address, id: a.id, status: "off" });
  all.push({ key: "off", label: "Stop the keeper", status: s.ok ? "done" : "failed", error: s.ok ? undefined : s.error });
  onSteps(all.map((x) => ({ ...x })));
  if (!s.ok) throw new TxError(s.error ?? "Could not stop the automation.");
}

/** Local labels for smart accounts (never sent to the server: a shared name is a phishing vector). */
export function useAccountLabels() {
  const KEY = "seidar.automation.labels";
  const [labels, setLabels] = useState<Record<string, string>>({});
  useEffect(() => {
    try {
      setLabels(JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, string>);
    } catch {
      setLabels({});
    }
  }, []);
  const setLabel = (address: string, name: string) => {
    const next = { ...labels, [address]: name.replace(/[\x00-\x1f<>]/g, "").slice(0, 32) };
    setLabels(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {}
  };
  return { labels, setLabel };
}
