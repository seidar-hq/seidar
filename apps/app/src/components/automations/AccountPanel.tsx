"use client";

// The smart account card: create / pick an account, its balances, moving funds between the
// wallet and the account, and managing a Blend position *as the account* (the position the
// automations watch). Every transaction is signed by the owner wallet through the account's
// owner rule; the keeper has no part in any of these.

import { useMemo, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import InputBase from "@mui/material/InputBase";
import Typography from "@mui/material/Typography";
import AccountBalanceWalletOutlinedIcon from "@mui/icons-material/AccountBalanceWalletOutlined";
import AddRoundedIcon from "@mui/icons-material/AddRounded";
import TokenLogo from "@/components/common/TokenLogo";
import { ContractRow } from "@/components/earn/EarnUI";
import { shortAddress } from "@/lib/format";
import {
  codeOf,
  createSmartAccount,
  fromBase,
  lendFromAccount,
  toBase,
  transferAccount,
  useAccountBalances,
  type PositionView,
  type SmartAccount,
  type Tok,
} from "@/lib/automation";
import type { Signer } from "@/lib/tx";
import { EnableBar, Field, Inset, Panel, PanelTitle, Pick, Segment, Stat } from "./parts";

type Run = (title: string, fn: (onSteps: Parameters<typeof createSmartAccount>[1]) => Promise<unknown>) => void;

export function AccountPanel({
  accounts,
  active,
  onSelect,
  labels,
  setLabel,
  signer,
  disabled,
  run,
  tokens,
  watched,
}: {
  accounts: SmartAccount[];
  active: string | null;
  onSelect: (a: string) => void;
  labels: Record<string, string>;
  setLabel: (a: string, name: string) => void;
  signer: Signer | null;
  disabled: string | null;
  run: Run;
  tokens: Tok[];
  /** Tokens worth listing (XLM, USDC, the pool's reserves). */
  watched: string[];
}) {
  const { balances, refresh } = useAccountBalances(active, watched);
  const [dir, setDir] = useState<"in" | "out">("in");
  const [token, setToken] = useState<string>("");
  const [amount, setAmount] = useState("");
  const [renaming, setRenaming] = useState("");
  const tok = tokens.find((t) => t.contract === (token || watched[0]));
  const base = tok ? toBase(amount, tok.decimals) : null;
  const held = balances.find((b) => b.token === tok?.contract);
  const problem = !tok ? "Pick a token." : !base || BigInt(base) <= BigInt(0) ? "Enter an amount." : dir === "out" && held && BigInt(held.balance) < BigInt(base) ? "The account holds less than that." : null;
  const name = (a: string, i: number) => labels[a] || `Account ${i + 1}`;

  return (
    <Panel>
      <PanelTitle
        icon={<AccountBalanceWalletOutlinedIcon />}
        title="Smart account"
        subtitle="Automations run from a smart account you own. Your wallet creates it, funds it and signs every rule; the keeper can only act inside those rules."
      />
      {accounts.length === 0 ? (
        <EnableBar
          problem={signer ? null : "Connect a wallet."}
          disabled={disabled}
          label="Create smart account"
          onClick={() => signer && run("Create smart account", (on) => createSmartAccount(signer, on).then((a) => onSelect(a)))}
          notes={["One transaction (~0.06 XLM). The account belongs to your wallet: only it can add or remove rules, move funds or use the account directly."]}
        />
      ) : (
        <>
          <Box sx={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
            {accounts.map((a, i) => (
              <ButtonBase
                key={a.address}
                onClick={() => onSelect(a.address)}
                sx={{
                  height: "2.25rem",
                  px: "0.875rem",
                  borderRadius: "999rem",
                  fontSize: "0.8125rem",
                  fontWeight: 500,
                  color: "common.black",
                  backgroundColor: a.address === active ? "surfaceBg.pill" : "surfaceBg.softInset",
                  border: (t) => `0.0625rem solid ${a.address === active ? t.palette.overlay.white40 : "transparent"}`,
                }}
              >
                {name(a.address, i)} · {shortAddress(a.address)}
              </ButtonBase>
            ))}
            <ButtonBase
              disabled={!!disabled || !signer}
              onClick={() => signer && run("Create smart account", (on) => createSmartAccount(signer, on).then((a) => onSelect(a)))}
              sx={{ height: "2.25rem", px: "0.75rem", borderRadius: "999rem", fontSize: "0.8125rem", color: "grey.200", gap: "0.25rem", opacity: disabled ? 0.5 : 1 }}
            >
              <AddRoundedIcon sx={{ fontSize: "1rem" }} /> New
            </ButtonBase>
          </Box>
          {active && (
            <>
              <ContractRow label="Address" address={active} />
              <Box sx={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
                <InputBase
                  value={renaming}
                  placeholder={labels[active] || "Name this account (only on this device)"}
                  onChange={(e) => setRenaming(e.target.value.slice(0, 32))}
                  sx={{ flex: 1, height: "2.25rem", px: "0.75rem", borderRadius: "0.625rem", backgroundColor: "overlay.white04", fontSize: "0.8125rem" }}
                />
                <Button size="small" variant="text" disabled={!renaming.trim()} onClick={() => (setLabel(active, renaming.trim()), setRenaming(""))}>
                  Save name
                </Button>
              </Box>
              <Inset>
                <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }}>Balances in the account</Typography>
                <Box sx={{ display: "flex", flexWrap: "wrap", gap: "1.25rem" }}>
                  {balances.length === 0 && <Typography sx={{ fontSize: "0.8125rem", color: "grey.200" }}>Loading…</Typography>}
                  {balances.map((b) => {
                    const t = tokens.find((x) => x.contract === b.token);
                    return (
                      <Box key={b.token} sx={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                        <TokenLogo code={t?.code ?? "?"} contract={b.token} issuer={t?.issuer} size="1.5rem" />
                        <Stat label={codeOf(tokens, b.token)} value={fromBase(b.balance, t?.decimals ?? 7).toLocaleString("en-US", { maximumFractionDigits: 4 })} />
                      </Box>
                    );
                  })}
                </Box>
              </Inset>
              <Box sx={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
                <Segment
                  value={dir}
                  onChange={setDir}
                  options={[
                    { value: "in", label: "Deposit from wallet" },
                    { value: "out", label: "Withdraw to wallet" },
                  ]}
                />
                <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: "0.75rem" }}>
                  <Pick label="Token" value={tok?.contract ?? ""} onChange={setToken} options={watched.map((c) => ({ value: c, label: codeOf(tokens, c) }))} />
                  <Field label="Amount" value={amount} onChange={setAmount} suffix={tok?.code} />
                </Box>
                <EnableBar
                  problem={problem}
                  disabled={disabled ?? (signer ? null : "Connect a wallet.")}
                  label={dir === "in" ? "Deposit" : "Withdraw"}
                  onClick={() =>
                    signer &&
                    tok &&
                    base &&
                    run(dir === "in" ? "Deposit to the smart account" : "Withdraw from the smart account", (on) =>
                      transferAccount(signer, { account: active, token: tok.contract, amount: base, direction: dir, label: `${dir === "in" ? "Deposit" : "Withdraw"} ${amount} ${tok.code}` }, on).then(refresh),
                    )
                  }
                  notes={[dir === "out" ? "Withdrawals go only to this wallet (the account's owner). A classic asset needs a trustline in the wallet." : "A plain transfer from your wallet into the account."]}
                />
              </Box>
            </>
          )}
        </>
      )}
    </Panel>
  );
}

/** Supply / borrow / repay / withdraw on a Blend pool as the smart account. */
export function LendFromAccount({ account, pool, pos, tokens, reserves, signer, disabled, run, after }: {
  account: string;
  pool: string;
  pos: PositionView | null;
  tokens: Tok[];
  reserves: string[];
  signer: Signer | null;
  disabled: string | null;
  run: Run;
  after: () => void;
}) {
  const [action, setAction] = useState<"supply" | "borrow" | "repay" | "withdraw">("supply");
  const [asset, setAsset] = useState("");
  const [amount, setAmount] = useState("");
  const a = asset || reserves[0] || "";
  const dec = tokens.find((t) => t.contract === a)?.decimals ?? 7;
  const base = toBase(amount, dec);
  const leg = useMemo(() => pos?.legs.find((l) => l.asset === a) ?? null, [pos, a]);
  const problem = !a ? "Pick an asset." : !base || BigInt(base) <= BigInt(0) ? "Enter an amount." : null;
  const verb = { supply: "Supply as collateral", borrow: "Borrow", repay: "Repay", withdraw: "Withdraw collateral" }[action];
  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
      <Segment
        value={action}
        onChange={setAction}
        options={[
          { value: "supply", label: "Supply" },
          { value: "borrow", label: "Borrow" },
          { value: "repay", label: "Repay" },
          { value: "withdraw", label: "Withdraw" },
        ]}
      />
      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: "0.75rem" }}>
        <Pick label="Asset" value={a} onChange={setAsset} options={reserves.map((c) => ({ value: c, label: codeOf(tokens, c) }))} />
        <Field
          label="Amount"
          value={amount}
          onChange={setAmount}
          suffix={codeOf(tokens, a)}
          help={leg ? `In the position: ${leg.collateral.toLocaleString("en-US", { maximumFractionDigits: 4 })} supplied, ${leg.debt.toLocaleString("en-US", { maximumFractionDigits: 4 })} borrowed` : undefined}
        />
      </Box>
      <EnableBar
        problem={problem}
        disabled={disabled ?? (signer ? null : "Connect a wallet.")}
        label={verb}
        onClick={() =>
          signer &&
          base &&
          run(`${verb} from the smart account`, (on) =>
            lendFromAccount(signer, { account, pool, actions: [{ action, asset: a, amount: base }], label: `${verb} ${amount} ${codeOf(tokens, a)}` }, on).then(after),
          )
        }
        notes={["Runs as the smart account (tokens come from and go to the account, not your wallet). Your wallet signs it."]}
      />
    </Box>
  );
}
