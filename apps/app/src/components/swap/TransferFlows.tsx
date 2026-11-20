"use client";

// Send and Receive in the action card, as numbered steps (network → token → address).
//
// Receive: on Stellar it's your own address (any Stellar asset arrives as itself). From another network
// it uses NEAR Intents (1Click) directly: pick any of its tokens there, get a one-time deposit address,
// solvers deliver USDC or XLM to your Stellar wallet. No address on the other network is asked for:
// a failed deposit is refunded to the NEAR Intents account of your own Stellar key (intents-in.ts).
// Send: Stellar addresses, or USDC to other networks with Circle CCTP: burn on Stellar, Circle mints
// native USDC on the destination and pays the gas there (forwarding). Allbridge and NEAR Intents
// only bring funds into Stellar, so they aren't used for sending (checked 2026-11-14).

import { useEffect, useMemo, useRef, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import CircularProgress from "@mui/material/CircularProgress";
import InputBase from "@mui/material/InputBase";
import Menu from "@mui/material/Menu";
import Popover from "@mui/material/Popover";
import Typography from "@mui/material/Typography";
import { styled } from "@mui/material/styles";
import CheckRoundedIcon from "@mui/icons-material/CheckRounded";
import ContactPageOutlinedIcon from "@mui/icons-material/ContactPageOutlined";
import ContentCopyRoundedIcon from "@mui/icons-material/ContentCopyRounded";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import KeyboardArrowDownRoundedIcon from "@mui/icons-material/KeyboardArrowDownRounded";
import QRCode from "qrcode";
import { chainLogo } from "@/components/bridge/BridgeForm";
import { ChainTokenLogo, sourceTokenLogos } from "@/components/bridge/BridgeTokenDialog";
import { useSavedWallets } from "@/components/discover/discoverData";
import GlassDialog from "@/components/common/GlassDialog";
import TokenLogo from "@/components/common/TokenLogo";
import { SearchIcon } from "@/components/icons/HeaderIcons";
import Avatar from "@/components/portfolio/Avatar";
import TxDialog from "@/components/tx/TxDialog";
import { useTxRunner } from "@/components/tx/useTxRunner";
import { apiJson } from "@/lib/api";
import { useFollowing } from "@/lib/follows";
import { formatAmount, formatUsd, shortAddress } from "@/lib/format";
import { buildPayment, buildTrustline, cleanAmount, hasTrustline } from "@/lib/payment";
import { postJson, runBuilt, toBase, type TxStep } from "@/lib/tx";
import { useShared } from "@/lib/useShared";
import { STELLAR_LOGO } from "@/lib/wallets";
import { useWallet } from "@/wallet/WalletContext";
import TokenSelectDialog, { type SwapToken } from "./TokenSelectDialog";
import { fromBase, useSwapQuote } from "./useSwapQuote";

const STELLAR = "SRB";
const USDC_ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";

// ---------------------------------------------------------------- shared pieces

type StepState = "done" | "current" | "todo";

/** Each step's state from which are complete: the first incomplete one is current, later ones wait. */
export function stepStates(done: boolean[]): StepState[] {
  const first = done.findIndex((d) => !d);
  return done.map((d, i) => (d ? "done" : i === first ? "current" : "todo"));
}

// Step colours: waiting = slate circle with a grey number on a slate line; current = white; done = green.
const SLATE = "#252C38";
const SLATE_TEXT = "#7C8698";
const LINE = "#1E2430";
// Completing a step plays in order: its circle turns green, green runs down the line, then the next
// circle lights up. (Undoing a step reverses without delays.)
const FILL_MS = 520;
const EASE = "cubic-bezier(0.65, 0, 0.35, 1)";

/** Numbered steps joined by one continuous line, which fills green as steps are completed. */
function Step({ n, title, state, last, children }: { n: number; title: string; state: StepState; last?: boolean; children?: React.ReactNode }) {
  const done = state === "done";
  const current = state === "current";
  return (
    <>
    <Box sx={{ display: "grid", gridTemplateColumns: "1.25rem minmax(0, 1fr)", columnGap: "0.75rem" }}>
      <Box sx={{ position: "relative", display: "flex", flexDirection: "column", alignItems: "center" }}>
        <Box
          sx={{
            position: "relative",
            zIndex: 1,
            width: "1.25rem",
            height: "1.25rem",
            mt: "0.125rem",
            borderRadius: "50%",
            display: "grid",
            placeItems: "center",
            flexShrink: 0,
            fontSize: "0.6875rem",
            fontWeight: 700,
            backgroundColor: done ? "green.main" : current ? "#F4F5F7" : SLATE,
            color: done ? "#0B1A10" : current ? "#111418" : SLATE_TEXT,
            boxShadow: current ? "0 0 0 0.1875rem rgba(244, 245, 247, 0.08)" : "none",
            // Lighting up as the next step waits for the green to arrive down the line above it.
            transition: `background-color 240ms ease ${current ? FILL_MS + 120 : 0}ms, color 240ms ease ${current ? FILL_MS + 120 : 0}ms, box-shadow 240ms ease`,
          }}
        >
          <Box component="span" sx={{ position: "absolute", transition: "opacity 200ms ease, transform 260ms ease", opacity: done ? 0 : 1, transform: done ? "scale(0.6)" : "none" }}>
            {n}
          </Box>
          <CheckRoundedIcon sx={{ position: "absolute", fontSize: "0.8125rem", transition: "opacity 200ms ease 80ms, transform 300ms cubic-bezier(0.34, 1.56, 0.64, 1) 80ms", opacity: done ? 1 : 0, transform: done ? "none" : "scale(0.4)" }} />
        </Box>
        {/* The line runs from this circle to the next one, under the step's content. */}
        {!last && (
          <Box sx={{ position: "relative", flex: 1, width: "0.125rem", mb: "-0.125rem", backgroundColor: LINE, overflow: "hidden" }}>
            <Box
              sx={{
                position: "absolute",
                inset: 0,
                backgroundColor: "green.main",
                transformOrigin: "top",
                transform: done ? "scaleY(1)" : "scaleY(0)",
                transition: `transform ${FILL_MS}ms ${EASE} ${done ? 180 : 0}ms`,
              }}
            />
          </Box>
        )}
      </Box>
      <Box sx={{ pb: last ? 0 : "1.5rem", minWidth: 0 }}>
        <Typography sx={{ fontSize: "1rem", fontWeight: 700, lineHeight: "1.5rem", color: state === "todo" ? "grey.200" : "common.black", transition: "color 240ms ease" }}>{title}</Typography>
        {children && !last && <Box sx={{ mt: "0.75rem" }}>{children}</Box>}
      </Box>
    </Box>
    {/* The last step has no line below it, so its content uses the card's full width. */}
    {children && last && <Box sx={{ mt: "0.875rem" }}>{children}</Box>}
    </>
  );
}

const fieldSx = {
  display: "flex",
  alignItems: "center",
  gap: "0.625rem",
  width: "100%",
  px: "0.875rem",
  minHeight: "3rem",
  borderRadius: "0.875rem",
  backgroundColor: "overlay.white08",
  border: (t: import("@mui/material/styles").Theme) => `0.0625rem solid ${t.palette.overlay.white08}`,
} as const;

const Note = ({ children, tone = "info" }: { children: React.ReactNode; tone?: "info" | "warn" }) => (
  <Box sx={{ display: "flex", gap: "0.5rem", p: "0.75rem", borderRadius: "0.75rem", backgroundColor: tone === "warn" ? "rgba(255, 159, 10, 0.1)" : "overlay.white04" }}>
    <InfoOutlinedIcon sx={{ fontSize: "1rem", mt: "0.125rem", color: tone === "warn" ? "#FF9F0A" : "grey.200", flexShrink: 0 }} />
    <Typography sx={{ fontSize: "0.8125rem", lineHeight: 1.5, color: tone === "warn" ? "#FFC46B" : "grey.200" }}>{children}</Typography>
  </Box>
);

type InToken = { symbol: string; assetId: string; decimals: number; price: number | null; contract: string | null };
type InNetwork = { id: string; name: string; logo: string; evmChainId: string | null; tokens: InToken[] };
type InQuote = {
  amountIn: string;
  amountInUsd: string | null;
  amountOut: string;
  minAmountOut: string | null;
  timeEstimate: number;
  depositAddress: string | null;
  depositMemo: string | null;
  deadline: string | null;
  amountInBase: string;
  dest: string;
};
type Network = { id: string; name: string; logo: string; source?: InNetwork };

/** Networks Receive can take funds from: Stellar itself, plus NEAR Intents' source networks. */
function useReceiveNetworks(): { list: Network[]; loading: boolean } {
  const { value, loading } = useShared<{ networks?: InNetwork[] } | null>("bridge:in:networks", () => apiJson("/api/bridge/in/networks", undefined, 60_000), 600_000);
  const list = useMemo<Network[]>(
    () => [
      { id: STELLAR, name: "Stellar", logo: STELLAR_LOGO },
      ...(value?.networks ?? []).map((n) => {
        const localLogo = chainLogo(n.id);
        return { id: n.id, name: n.name, logo: localLogo !== STELLAR_LOGO ? localLogo : n.logo, source: n };
      }),
    ],
    [value],
  );
  return { list, loading: loading && !value };
}

/** Network picker. `closed` maps network ids to the reason they can't be picked (shown, not hidden). */
function NetworkSelect({ value, list, onChange, closed }: { value: Network; list: Network[]; onChange: (n: Network) => void; closed?: (n: Network) => string | null }) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  return (
    <>
      <ButtonBase onClick={(e) => setEl(e.currentTarget)} sx={{ ...fieldSx, justifyContent: "flex-start", "&:hover": { backgroundColor: "overlay.white16" } }}>
        <Box component="img" src={value.logo} alt="" sx={{ width: "1.375rem", height: "1.375rem", borderRadius: "50%" }} />
        <Typography sx={{ flex: 1, textAlign: "left", fontSize: "0.9375rem", fontWeight: 500, color: "common.black" }}>{value.name}</Typography>
        <KeyboardArrowDownRoundedIcon sx={{ color: "grey.200", fontSize: "1.25rem" }} />
      </ButtonBase>
      <Menu
        anchorEl={el}
        open={!!el}
        onClose={() => setEl(null)}
        slotProps={{
          paper: {
            sx: (t) => ({ mt: "0.375rem", width: el?.offsetWidth, maxHeight: "22rem", borderRadius: "1rem", backgroundColor: t.palette.surfaceBg.section, backgroundImage: "none", border: `0.0625rem solid ${t.palette.overlay.white16}` }),
          },
        }}
      >
        {list.map((n) => {
          const why = closed?.(n) ?? null;
          return (
            <ButtonBase
              key={n.id}
              disabled={!!why}
              onClick={() => {
                onChange(n);
                setEl(null);
              }}
              sx={{ display: "flex", width: "100%", justifyContent: "flex-start", alignItems: "center", gap: "0.625rem", px: "0.875rem", py: "0.625rem", opacity: why ? 0.55 : 1, "&:hover": { backgroundColor: "overlay.white08" } }}
            >
              <Box component="img" src={n.logo} alt="" sx={{ width: "1.375rem", height: "1.375rem", borderRadius: "50%" }} />
              <Box sx={{ flex: 1, textAlign: "left", minWidth: 0 }}>
                <Typography sx={{ fontSize: "0.9375rem", color: "common.black" }}>{n.name}</Typography>
                {why && <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }}>{why}</Typography>}
              </Box>
              {n.id === value.id && <CheckRoundedIcon sx={{ fontSize: "1rem", color: "primary.main" }} />}
            </ButtonBase>
          );
        })}
      </Menu>
    </>
  );
}

function CopyPill({ text, label = "Copy address" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <ButtonBase
      onClick={() => {
        void navigator.clipboard?.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
      sx={{ gap: "0.375rem", px: "0.875rem", height: "2.25rem", borderRadius: "999rem", fontSize: "0.8125rem", fontWeight: 600, color: "common.black", backgroundColor: "overlay.white08", "&:hover": { backgroundColor: "overlay.white16" } }}
    >
      {done ? <CheckRoundedIcon sx={{ fontSize: "1rem", color: "green.main" }} /> : <ContentCopyRoundedIcon sx={{ fontSize: "0.9375rem" }} />}
      {done ? "Copied" : label}
    </ButtonBase>
  );
}

function useQr(text: string) {
  const [qr, setQr] = useState<string | null>(null);
  useEffect(() => {
    if (!text) return setQr(null);
    let live = true;
    void QRCode.toDataURL(text, { margin: 1, width: 280, color: { dark: "#111111", light: "#FFFFFF" } }).then((v) => live && setQr(v));
    return () => {
      live = false;
    };
  }, [text]);
  return qr;
}

const Header = ({ title, sub }: { title: string; sub: React.ReactNode }) => (
  <Box sx={{ mb: "1.25rem" }}>
    <Typography sx={{ fontSize: "1.1875rem", fontWeight: 700, color: "common.black" }}>{title}</Typography>
    <Typography sx={{ mt: "0.25rem", fontSize: "0.875rem", lineHeight: 1.5, color: "grey.200" }}>{sub}</Typography>
  </Box>
);

// ---------------------------------------------------------------- Receive

function ReceiveOnStellar({ address }: { address: string }) {
  const qr = useQr(address);
  return (
    <Box sx={{ p: "0.875rem", borderRadius: "1rem", border: (t) => `0.0625rem solid ${t.palette.overlay.white08}`, display: "grid", gap: "0.875rem" }}>
      <Note>Only send from the Stellar network. Tokens sent from other networks to this address may be lost.</Note>
      <Box sx={{ display: "flex", gap: "0.875rem", alignItems: "center" }}>
        <Box sx={{ p: "0.5rem", borderRadius: "0.75rem", backgroundColor: "#FFFFFF", flexShrink: 0 }}>
          {qr ? <Box component="img" src={qr} alt="Wallet address QR code" sx={{ width: "6.5rem", height: "6.5rem", display: "block" }} /> : <Box sx={{ width: "6.5rem", height: "6.5rem" }} />}
        </Box>
        <Box sx={{ minWidth: 0, display: "grid", gap: "0.5rem" }}>
          <Typography sx={{ fontSize: "0.8125rem", color: "grey.200" }}>Your Stellar wallet</Typography>
          <Typography sx={{ fontSize: "0.8125rem", fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", color: "common.black", wordBreak: "break-all", lineHeight: 1.45 }}>{address}</Typography>
          <Box>
            <CopyPill text={address} />
          </Box>
        </Box>
      </Box>
    </Box>
  );
}

/** Receive from another network (NEAR Intents 1Click): token and amount, then a one-time deposit address. */
function ReceiveBridge({ net, address }: { net: Network & { source: InNetwork }; address: string }) {
  const { activeWallet } = useWallet();
  const tx = useTxRunner();
  const src = net.source;
  const [token, setToken] = useState<InToken>(() => src.tokens[0]);
  const [picker, setPicker] = useState(false);
  const [dest, setDest] = useState<"USDC" | "XLM">("USDC");
  const [amount, setAmount] = useState("");
  const [quote, setQuote] = useState<InQuote | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [deposit, setDeposit] = useState<InQuote | null>(null);
  const [creating, setCreating] = useState(false);
  const [trust, setTrust] = useState<boolean | null>(true);

  // USDC needs a trustline in this wallet before it can arrive.
  useEffect(() => {
    if (dest !== "USDC") return setTrust(true);
    let live = true;
    void hasTrustline(address, "USDC", USDC_ISSUER).then((v) => live && setTrust(v));
    return () => {
      live = false;
    };
  }, [dest, address]);

  // Debounced estimate. Changing the token, amount or arrival token drops the old deposit address.
  useEffect(() => {
    setQuote(null);
    setErr(null);
    setDeposit(null);
    if (!(Number(amount) > 0)) return;
    let live = true;
    const timer = setTimeout(async () => {
      setQuoting(true);
      type R = { ok?: boolean; quote?: InQuote; error?: string };
      const r: R = await postJson<R>("/api/bridge/in/quote", { originAsset: token.assetId, amount, dest, recipient: address }).catch((e): R => ({ ok: false, error: String(e) }));
      if (!live) return;
      setQuoting(false);
      if (r.ok && r.quote) setQuote(r.quote);
      else setErr(r.error ?? "No quote for this amount.");
    }, 500);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [token.assetId, dest, amount, address]);

  // The deposit address comes by itself: once an estimate is in and the amount has stayed put for a
  // moment, a real quote with a one-time address is created. No button to press.
  useEffect(() => {
    if (!quote || deposit || creating || trust === false) return;
    let live = true;
    const timer = setTimeout(async () => {
      setCreating(true);
      setErr(null);
      type R = { ok?: boolean; quote?: InQuote; error?: string };
      const r: R = await postJson<R>("/api/bridge/in/quote", { originAsset: token.assetId, amount, dest, recipient: address, commit: true }).catch((e): R => ({ ok: false, error: String(e) }));
      if (!live) return;
      setCreating(false);
      if (r.ok && r.quote?.depositAddress) setDeposit(r.quote);
      else setErr(r.error ?? "Couldn't create the deposit address.");
    }, 700);
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quote, trust]);

  const ready = Number(amount) > 0 && !!quote;
  const [, s2, s3] = stepStates([true, ready && trust !== false, !!deposit]);

  return (
    <>
      <Step n={2} title="Select Token" state={s2}>
        <Box sx={{ display: "grid", gap: "0.625rem" }}>
          <Box sx={fieldSx}>
            <InputBase
              value={amount}
              placeholder="0"
              inputProps={{ inputMode: "decimal", "aria-label": "Amount to send" }}
              onChange={(e) => /^\d*\.?\d*$/.test(e.target.value) && setAmount(e.target.value)}
              sx={{ flex: 1, fontSize: "1.125rem", fontWeight: 600, color: "common.black" }}
            />
            <ButtonBase
              onClick={() => setPicker(true)}
              sx={{ gap: "0.375rem", pl: "0.375rem", pr: "0.5rem", height: "2.25rem", borderRadius: "0.5rem", backgroundColor: "overlay.white08", flexShrink: 0 }}
            >
              <TokenLogo code={token.symbol} issuer={null} src={sourceTokenLogos(token.symbol, net.id, token.contract)} size="1.375rem" />
              <Typography sx={{ fontSize: "0.875rem", fontWeight: 600, color: "common.black" }}>{token.symbol}</Typography>
              <KeyboardArrowDownRoundedIcon sx={{ fontSize: "1.125rem", color: "grey.200" }} />
            </ButtonBase>
          </Box>
          <ReceiveTokenDialog open={picker} tokens={src.tokens} current={token} chain={net.id} network={net.name} onClose={() => setPicker(false)} onPick={setToken} />
          <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <Typography sx={{ fontSize: "0.8125rem", color: "grey.200" }}>Arrives as</Typography>
            {(["USDC", "XLM"] as const).map((d) => (
              <ButtonBase
                key={d}
                onClick={() => setDest(d)}
                sx={{ gap: "0.375rem", px: "0.625rem", height: "2rem", borderRadius: "999rem", fontSize: "0.8125rem", fontWeight: 600, color: dest === d ? "common.black" : "grey.200", backgroundColor: dest === d ? "overlay.white16" : "transparent" }}
              >
                <TokenLogo code={d} issuer={d === "USDC" ? USDC_ISSUER : null} size="1.125rem" />
                {d}
              </ButtonBase>
            ))}
          </Box>
          {quote && (
            <Typography sx={{ fontSize: "0.8125rem", color: "grey.200" }}>
              You get ≈{" "}
              <Box component="span" sx={{ color: "common.black", fontWeight: 600 }}>
                {formatAmount(Number(quote.amountOut), 6)} {dest}
              </Box>
              {quote.minAmountOut ? ` (min ${formatAmount(Number(quote.minAmountOut), 6)})` : ""} · ~{Math.max(1, Math.round(quote.timeEstimate / 60))} min
              {quote.amountInUsd ? ` · ${formatUsd(Number(quote.amountInUsd))}` : ""}
            </Typography>
          )}
          {quoting && <CircularProgress size={16} />}
          {err && <Typography sx={{ fontSize: "0.8125rem", color: "error.main" }}>{err}</Typography>}
          {trust === false && (
            <Note tone="warn">
              Your wallet has no USDC trustline yet, so USDC can&apos;t arrive.{" "}
              <ButtonBase
                onClick={() =>
                  activeWallet &&
                  void tx
                    .runSingle("Add USDC trustline", "Allow this wallet to hold Circle USDC", activeWallet, () => buildTrustline(activeWallet.address, "USDC", USDC_ISSUER), { kind: "trustline", protocol: "stellar" })
                    .then((ok) => ok && setTrust(true))
                }
                sx={{ color: "primary.main", fontSize: "0.8125rem", fontWeight: 600, verticalAlign: "baseline", textDecoration: "underline", textUnderlineOffset: "0.1875rem" }}
              >
                Add it
              </ButtonBase>
            </Note>
          )}
        </Box>
      </Step>
      <Step n={3} title="Deposit to Address" state={s3 === "done" ? "current" : s3} last>
        {deposit ? (
          <InDepositPanel deposit={deposit} token={token} net={net} onReset={() => setAmount("")} />
        ) : (
          <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            {(creating || quoting) && <CircularProgress size={14} />}
            <Typography sx={{ fontSize: "0.8125rem", color: "grey.200", lineHeight: 1.5 }}>
              {creating
                ? `Getting your ${net.name} deposit address…`
                : trust === false
                  ? "Add the USDC trustline above (or pick XLM) and your address appears here."
                  : `Enter how much you’ll send: your one-time ${net.name} address and QR code appear here. Send that amount from any wallet or exchange and it arrives in your Stellar wallet.`}
            </Typography>
          </Box>
        )}
      </Step>
      <TxDialog {...tx.dialog} />
    </>
  );
}

const ReceiveSearchRow = styled(Box)(({ theme }) => ({
  display: "flex",
  alignItems: "center",
  gap: "0.5rem",
  height: "2.75rem",
  padding: "0 0.875rem",
  borderRadius: "6.25rem",
  backgroundColor: theme.palette.surfaceBg.softInset,
  borderTop: `0.0625rem solid ${theme.palette.border.main700}`,
  borderBottom: `0.0625rem solid ${theme.palette.border.main700}`,
}));

const ReceiveTokenRow = styled(ButtonBase, { shouldForwardProp: (p) => p !== "selected" })<{ selected?: boolean }>(({ theme, selected }) => ({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "0.75rem",
  width: "100%",
  padding: "0.625rem 0.75rem",
  borderRadius: "0.75rem",
  textAlign: "left",
  backgroundColor: selected ? theme.palette.surfaceBg.pill : "transparent",
  "&:hover": { backgroundColor: theme.palette.surfaceBg.pill },
}));

/** Centered modal token picker for Receive (matches Send / Swap's TokenSelectDialog). */
function ReceiveTokenDialog({ open, tokens, current, chain, network, onClose, onPick }: { open: boolean; tokens: InToken[]; current: InToken; chain: string; network: string; onClose: () => void; onPick: (t: InToken) => void }) {
  const [q, setQ] = useState("");
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? tokens.filter((t) => t.symbol.toLowerCase().includes(s) || (t.contract ?? "").toLowerCase().includes(s)) : tokens;
  }, [tokens, q]);
  const close = () => {
    setQ("");
    onClose();
  };
  return (
    <GlassDialog open={open} onClose={close} title={`Select token · ${network}`} maxWidth="xs">
      <Box sx={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
        <ReceiveSearchRow>
          <Box sx={{ display: "inline-flex", color: "grey.200" }}>
            <SearchIcon size="1.125rem" />
          </Box>
          <InputBase
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={`Search ${tokens.length} tokens on ${network}`}
            sx={{ flex: 1, fontSize: "0.875rem", color: "common.black" }}
          />
        </ReceiveSearchRow>
        <Box sx={{ display: "flex", flexDirection: "column", gap: "0.25rem", maxHeight: "24rem", overflowY: "auto", mx: "-0.5rem" }}>
          {shown.map((t) => (
            <ReceiveTokenRow
              key={t.assetId}
              selected={t.assetId === current.assetId}
              onClick={() => {
                onPick(t);
                close();
              }}
            >
              <Box sx={{ display: "flex", alignItems: "center", gap: "0.75rem", minWidth: 0 }}>
                <ChainTokenLogo symbol={t.symbol} chain={chain} contract={t.contract} size="2.25rem" />
                <Box sx={{ minWidth: 0 }}>
                  <Typography variant="subtitle1" color="common.black">
                    {t.symbol}
                  </Typography>
                  <Typography variant="caption" color="grey.200" noWrap sx={{ display: "block" }}>
                    {t.contract ? shortAddress(t.contract) : network}
                  </Typography>
                </Box>
              </Box>
              <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                {t.price != null && (
                  <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }}>{formatUsd(t.price)}</Typography>
                )}
                {t.assetId === current.assetId && <CheckRoundedIcon sx={{ fontSize: "1rem", color: "primary.main" }} />}
              </Box>
            </ReceiveTokenRow>
          ))}
          {!shown.length && (
            <Typography variant="subtitle3" color="grey.200" sx={{ textAlign: "center", py: "2rem" }}>
              No token matches.
            </Typography>
          )}
        </Box>
      </Box>
    </GlassDialog>
  );
}

const STATUS_TEXT: Record<string, string> = {
  PENDING_DEPOSIT: "Waiting for your deposit…",
  KNOWN_DEPOSIT_TX: "Deposit seen. Confirming…",
  PROCESSING: "Deposit received. Delivering to your Stellar wallet…",
  SUCCESS: "Arrived in your Stellar wallet.",
  INCOMPLETE_DEPOSIT: "The deposit was less than the amount quoted. It's being refunded.",
  REFUNDED: "Couldn't be delivered, so it was refunded. The refund is held for your Stellar wallet on NEAR Intents.",
  FAILED: "This transfer failed.",
};

/** The deposit address, QR and live status of a NEAR Intents deposit. */
function InDepositPanel({ deposit, token, net, onReset }: { deposit: InQuote; token: InToken; net: Network & { source: InNetwork }; onReset: () => void }) {
  const qr = useQr(deposit.depositAddress ?? "");
  const [status, setStatus] = useState<string>("PENDING_DEPOSIT");
  const [sendErr, setSendErr] = useState<string | null>(null);
  const [sentHash, setSentHash] = useState<string | null>(null);
  const evmChain = net.source.evmChainId;

  useEffect(() => {
    let live = true;
    const tick = async () => {
      const qs = new URLSearchParams({ depositAddress: deposit.depositAddress ?? "", ...(deposit.depositMemo ? { memo: deposit.depositMemo } : {}) });
      const r = await apiJson<{ ok?: boolean; status?: string }>(`/api/bridge/in/status?${qs}`).catch(() => null);
      if (!live) return;
      if (r?.ok && r.status) setStatus(r.status);
      if (!r?.status || !["SUCCESS", "REFUNDED", "FAILED"].includes(r.status)) setTimeout(tick, 6000);
    };
    void tick();
    return () => {
      live = false;
    };
  }, [deposit.depositAddress, deposit.depositMemo]);

  // EVM networks: send the exact deposit from a browser wallet in one click (native coin or ERC-20 transfer).
  const sendWithWallet = async () => {
    setSendErr(null);
    const eth = (window as unknown as { ethereum?: { request: (a: { method: string; params?: unknown[] }) => Promise<unknown> } }).ethereum;
    if (!eth || !evmChain || !deposit.depositAddress) return setSendErr("No browser wallet found. Send manually to the address above.");
    try {
      await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: evmChain }] });
      const [from] = (await eth.request({ method: "eth_requestAccounts" })) as string[];
      const amt = BigInt(deposit.amountInBase);
      const to = deposit.depositAddress;
      const native = !token.contract || !/^0x[0-9a-fA-F]{40}$/.test(token.contract);
      const params = native
        ? { from, to, value: `0x${amt.toString(16)}` }
        : { from, to: token.contract, value: "0x0", data: `0xa9059cbb${to.slice(2).toLowerCase().padStart(64, "0")}${amt.toString(16).padStart(64, "0")}` };
      const hash = (await eth.request({ method: "eth_sendTransaction", params: [params] })) as string;
      setSentHash(hash);
      void postJson("/api/bridge/in/submit", { depositAddress: to, txHash: hash, memo: deposit.depositMemo ?? undefined }).catch(() => {});
    } catch (e) {
      setSendErr(e instanceof Error ? e.message.slice(0, 160) : "The wallet rejected the transaction.");
    }
  };

  const done = status === "SUCCESS";
  const ended = ["SUCCESS", "REFUNDED", "FAILED"].includes(status);
  return (
    <Box sx={{ p: "0.875rem", borderRadius: "1rem", border: (t) => `0.0625rem solid ${t.palette.overlay.white08}`, display: "grid", gap: "0.875rem" }}>
      <Note tone="warn">
        Send exactly{" "}
        <strong>
          {deposit.amountIn} {token.symbol}
        </strong>{" "}
        on {net.name} to this address{deposit.depositMemo ? ", with the memo below" : ""}. Other tokens or networks may be lost.
      </Note>
      <Box sx={{ display: "flex", gap: "0.875rem", alignItems: "center" }}>
        <Box sx={{ p: "0.5rem", borderRadius: "0.75rem", backgroundColor: "#FFFFFF", flexShrink: 0 }}>
          {qr ? <Box component="img" src={qr} alt="Deposit address QR code" sx={{ width: "6.5rem", height: "6.5rem", display: "block" }} /> : <Box sx={{ width: "6.5rem", height: "6.5rem" }} />}
        </Box>
        <Box sx={{ minWidth: 0, display: "grid", gap: "0.5rem" }}>
          <Typography sx={{ fontSize: "0.8125rem", color: "grey.200" }}>Deposit address on {net.name}</Typography>
          <Typography sx={{ fontSize: "0.8125rem", fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", color: "common.black", wordBreak: "break-all", lineHeight: 1.45 }}>{deposit.depositAddress}</Typography>
          <Box>
            <CopyPill text={deposit.depositAddress ?? ""} />
          </Box>
        </Box>
      </Box>
      {deposit.depositMemo && (
        <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
          <Typography sx={{ fontSize: "0.8125rem", color: "grey.200" }}>Memo (required)</Typography>
          <Typography sx={{ flex: 1, fontSize: "0.8125rem", fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", color: "common.black" }}>{deposit.depositMemo}</Typography>
          <CopyPill text={deposit.depositMemo} label="Copy memo" />
        </Box>
      )}
      <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
        {done ? <CheckRoundedIcon sx={{ fontSize: "1.125rem", color: "green.main" }} /> : !ended ? <CircularProgress size={14} /> : null}
        <Typography sx={{ fontSize: "0.8125rem", color: done ? "green.main" : "common.black" }}>{STATUS_TEXT[status] ?? status}</Typography>
      </Box>
      <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }}>
        You get ≈ {formatAmount(Number(deposit.amountOut), 6)} {deposit.dest}
        {deposit.deadline ? ` · send before ${new Date(deposit.deadline).toLocaleString()}` : ""}
      </Typography>
      {evmChain && status === "PENDING_DEPOSIT" && !sentHash && (
        <Button variant="solid" fullWidth onClick={() => void sendWithWallet()}>
          Send with browser wallet
        </Button>
      )}
      {sendErr && <Typography sx={{ fontSize: "0.8125rem", color: "error.main" }}>{sendErr}</Typography>}
      <Button variant="outlined" color="cancel" fullWidth onClick={onReset}>
        {ended ? "New deposit" : "Start over"}
      </Button>
    </Box>
  );
}

export function ReceiveFlow() {
  const { activeWallet } = useWallet();
  const address = activeWallet?.address ?? "";
  const { list } = useReceiveNetworks();
  const [net, setNet] = useState<Network>(list[0]);
  const bridged = net.id !== STELLAR && !!net.source;

  return (
    <Box sx={{ p: "1.25rem 1.25rem 1.5rem" }}>
      <Header title="Receive crypto" sub="Get any Stellar token, or bring funds from another network as USDC or XLM." />
      <Step n={1} title="Select Network" state="done">
        <NetworkSelect value={net} list={list} onChange={setNet} />
      </Step>
      {bridged ? (
        <ReceiveBridge key={net.id} net={net as Network & { source: InNetwork }} address={address} />
      ) : (
        <>
          <Step n={2} title="Select Token" state="done">
            <Typography sx={{ fontSize: "0.875rem", lineHeight: 1.55, color: "grey.200" }}>
              Any Stellar asset. This is your own wallet address, so it arrives as the same token. Assets other than XLM need a trustline in your wallet first.
            </Typography>
          </Step>
          <Step n={3} title="Deposit to Address" state="current" last>
            <ReceiveOnStellar address={address} />
          </Step>
        </>
      )}
    </Box>
  );
}

// ---------------------------------------------------------------- Send

type OutRoute = { domain: number; name: string; chain: string; kind: "evm" | "solana"; feeUsdc: number };
type SendNet = Network & { route?: OutRoute };

/** Networks Send can reach: Stellar, plus every Circle CCTP destination (USDC only). */
function useSendNetworks(): SendNet[] {
  const { value } = useShared<{ routes?: OutRoute[] } | null>("bridge:out:routes", () => apiJson("/api/bridge/out/routes", undefined, 30_000), 120_000);
  return useMemo<SendNet[]>(
    () => [{ id: STELLAR, name: "Stellar", logo: STELLAR_LOGO }, ...(value?.routes ?? []).map((r) => ({ id: r.chain, name: r.name, logo: chainLogo(r.chain), route: r }))],
    [value],
  );
}

type OutStatus = { status?: string; forwardState?: string | null; forwardTxHash?: string | null; mintTxHash?: string | null; delayReason?: string | null };

/** Follows a CCTP burn until Circle has minted on the destination. */
function OutTracker({ hash, net, amount }: { hash: string; net: string; amount: string }) {
  const [st, setSt] = useState<OutStatus | null>(null);
  useEffect(() => {
    let live = true;
    let tries = 0;
    const tick = async () => {
      const r = await apiJson<OutStatus & { ok?: boolean }>(`/api/bridge/out/status?hash=${hash}`).catch(() => null);
      if (!live) return;
      if (r?.ok) setSt(r);
      const finished = r?.forwardState === "COMPLETE" || !!r?.mintTxHash;
      if (!finished && ++tries < 120) setTimeout(tick, 5000);
    };
    void tick();
    return () => {
      live = false;
    };
  }, [hash]);
  const done = st?.forwardState === "COMPLETE" || !!st?.mintTxHash;
  const attested = st?.status === "complete";
  const line = done ? `Arrived on ${net}.` : attested ? `Circle attested the burn. Minting on ${net}…` : "Burned on Stellar. Waiting for Circle to attest (usually under a minute)…";
  return (
    <Box sx={{ mt: "1rem", p: "0.875rem", borderRadius: "0.875rem", backgroundColor: "overlay.white04", display: "grid", gap: "0.375rem" }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
        {done ? <CheckRoundedIcon sx={{ fontSize: "1.125rem", color: "green.main" }} /> : <CircularProgress size={14} />}
        <Typography sx={{ fontSize: "0.875rem", fontWeight: 600, color: "common.black" }}>
          {amount} USDC to {net}
        </Typography>
      </Box>
      <Typography sx={{ fontSize: "0.8125rem", color: "grey.200" }}>{line}</Typography>
      {st?.delayReason && <Typography sx={{ fontSize: "0.8125rem", color: "#FFC46B" }}>Circle reports a delay: {st.delayReason.replace(/_/g, " ")}.</Typography>}
      {(st?.mintTxHash || st?.forwardTxHash) && (
        <Typography sx={{ fontSize: "0.75rem", color: "grey.200", wordBreak: "break-all" }}>
          {net} transaction: {st.mintTxHash ?? st.forwardTxHash}
        </Typography>
      )}
    </Box>
  );
}

type RecipientKind = "stellar" | "evm" | "solana";
type RecentRecipient = { address: string; network: string; kind: RecipientKind; at: number };
type BookTab = "my" | "followed" | "recent";
type BookEntry = { address: string; label: string; kind: RecipientKind };

const RECENT_SEND_KEY = "seidar:send:recent:v1";

function addrMatchesKind(addr: string, kind: RecipientKind): boolean {
  if (kind === "stellar") return /^G[A-Z2-7]{55}$/.test(addr);
  if (kind === "evm") return /^0x[0-9a-fA-F]{40}$/.test(addr);
  return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(addr);
}

function readRecentRecipients(): RecentRecipient[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_SEND_KEY) ?? "[]");
    if (!Array.isArray(raw)) return [];
    return raw.filter((r): r is RecentRecipient => !!r && typeof r.address === "string" && (r.kind === "stellar" || r.kind === "evm" || r.kind === "solana"));
  } catch {
    return [];
  }
}

function recordRecentRecipient(entry: Omit<RecentRecipient, "at">) {
  if (typeof window === "undefined" || !entry.address) return;
  try {
    const cur = readRecentRecipients().filter((x) => x.address !== entry.address);
    cur.unshift({ ...entry, at: Date.now() });
    localStorage.setItem(RECENT_SEND_KEY, JSON.stringify(cur.slice(0, 20)));
  } catch {
    /* ignore storage errors */
  }
}

/** Recipient address book popover (My wallets / Followed / Recent + search/paste + inline copy). */
function RecipientBookPopover({
  anchorEl,
  onClose,
  destKind,
  destName,
  onSelect,
}: {
  anchorEl: HTMLElement | null;
  onClose: () => void;
  destKind: RecipientKind;
  destName: string;
  onSelect: (address: string) => void;
}) {
  const { activeWallet, wallets, portfolioWallets } = useWallet();
  const following = useFollowing(activeWallet?.address ?? null);
  const loadFollowing = following.load;
  const saved = useSavedWallets();
  const open = !!anchorEl;

  const [tab, setTab] = useState<BookTab>("followed");
  const [query, setQuery] = useState("");
  const [copiedAddr, setCopiedAddr] = useState<string | null>(null);
  const [recentVersion, setRecentVersion] = useState(0);

  useEffect(() => {
    if (!open) return;
    setRecentVersion((v) => v + 1);
    if (activeWallet?.address) void loadFollowing();
  }, [open, activeWallet?.address, loadFollowing]);

  const rows = useMemo<BookEntry[]>(() => {
    const dedup = new Map<string, BookEntry>();
    const add = (addr: string, label: string, kind: RecipientKind) => {
      const a = addr.trim();
      if (!a || !addrMatchesKind(a, destKind)) return;
      if (!dedup.has(a)) dedup.set(a, { address: a, label, kind });
    };

    if (tab === "my") {
      for (const w of [...wallets, ...portfolioWallets]) {
        add(w.address, w.name || shortAddress(w.address), "stellar");
      }
    } else if (tab === "followed") {
      for (const p of following.people ?? []) {
        add(p.address, p.username?.trim() || shortAddress(p.address), "stellar");
      }
      for (const w of saved.watch) {
        add(w.address, w.name?.trim() || shortAddress(w.address), "stellar");
      }
    } else {
      void recentVersion;
      for (const r of readRecentRecipients()) {
        add(r.address, r.network ? `${r.network} · ${shortAddress(r.address)}` : shortAddress(r.address), r.kind);
      }
      for (const w of saved.recent) {
        add(w.address, w.name?.trim() || shortAddress(w.address), "stellar");
      }
    }

    const list = [...dedup.values()];
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter((item) => item.address.toLowerCase().includes(q) || item.label.toLowerCase().includes(q));
  }, [tab, query, destKind, wallets, portfolioWallets, following.people, saved.watch, saved.recent, recentVersion]);

  const trimmedQuery = query.trim();
  const pastedValid = !!trimmedQuery && addrMatchesKind(trimmedQuery, destKind);

  const handleClose = () => {
    setQuery("");
    onClose();
  };

  return (
    <Popover
      open={open}
      anchorEl={anchorEl}
      onClose={handleClose}
      anchorOrigin={{ vertical: "top", horizontal: "right" }}
      transformOrigin={{ vertical: "bottom", horizontal: "right" }}
      slotProps={{
        paper: {
          sx: (t) => ({
            mb: "0.5rem",
            width: "22rem",
            maxWidth: "calc(100vw - 2rem)",
            borderRadius: "1rem",
            backgroundColor: t.palette.surfaceBg.section,
            backgroundImage: "none",
            border: `0.0625rem solid ${t.palette.overlay.white16}`,
            boxShadow: "0 1.25rem 3rem rgba(0, 0, 0, 0.65)",
            overflow: "hidden",
          }),
        },
      }}
    >
      <Box sx={{ p: "0.875rem", pb: "0.625rem" }}>
        <Box
          sx={(t) => ({
            display: "flex",
            alignItems: "center",
            height: "2.5rem",
            px: "0.75rem",
            borderRadius: "0.75rem",
            backgroundColor: t.palette.surfaceBg.softInset,
            border: `0.0625rem solid ${t.palette.overlay.white20}`,
            "&:focus-within": { borderColor: t.palette.common.black },
          })}
        >
          <InputBase
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search or paste an address"
            sx={{ flex: 1, fontSize: "0.875rem", color: "common.black" }}
          />
        </Box>
      </Box>

      <Box sx={(t) => ({ display: "flex", gap: "1.25rem", px: "0.875rem", borderBottom: `0.0625rem solid ${t.palette.overlay.white08}` })}>
        {(
          [
            { id: "my", label: "My wallets" },
            { id: "followed", label: "Followed" },
            { id: "recent", label: "Recent" },
          ] as { id: BookTab; label: string }[]
        ).map((item) => {
          const active = tab === item.id;
          return (
            <ButtonBase
              key={item.id}
              onClick={() => setTab(item.id)}
              sx={(t) => ({
                pb: "0.625rem",
                fontSize: "0.875rem",
                fontWeight: active ? 700 : 500,
                color: active ? "common.black" : "grey.200",
                borderBottom: active ? `0.125rem solid ${t.palette.common.black}` : "0.125rem solid transparent",
                transition: "color 140ms ease",
              })}
            >
              {item.label}
            </ButtonBase>
          );
        })}
      </Box>

      <Box sx={{ display: "flex", gap: "0.5rem", px: "0.875rem", pt: "0.75rem", pb: "0.375rem" }}>
        <Box
          sx={{
            display: "inline-flex",
            alignItems: "center",
            height: "2rem",
            px: "0.875rem",
            borderRadius: "999rem",
            fontSize: "0.8125rem",
            fontWeight: 600,
            color: "common.black",
            backgroundColor: "overlay.white10",
          }}
        >
          All
        </Box>
      </Box>

      <Box sx={{ px: "0.5rem", pb: "0.75rem", maxHeight: "14rem", overflowY: "auto" }}>
        {pastedValid && (
          <ButtonBase
            onClick={() => {
              onSelect(trimmedQuery);
              handleClose();
            }}
            sx={{ display: "flex", width: "100%", alignItems: "center", gap: "0.75rem", px: "0.5rem", py: "0.5rem", borderRadius: "0.625rem", textAlign: "left", "&:hover": { backgroundColor: "overlay.white08" } }}
          >
            <Avatar address={trimmedQuery} size="2.25rem" animated={false} />
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography sx={{ fontSize: "0.9375rem", fontWeight: 700, color: "primary.main" }}>Use pasted address</Typography>
              <Typography sx={{ fontSize: "0.8125rem", color: "grey.200", fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace" }}>{shortAddress(trimmedQuery)}</Typography>
            </Box>
          </ButtonBase>
        )}

        {rows.map((row) => (
          <Box
            key={row.address}
            onClick={() => {
              onSelect(row.address);
              handleClose();
            }}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onSelect(row.address);
                handleClose();
              }
            }}
            sx={{
              display: "flex",
              alignItems: "center",
              gap: "0.75rem",
              px: "0.5rem",
              py: "0.5rem",
              borderRadius: "0.625rem",
              cursor: "pointer",
              "&:hover": { backgroundColor: "overlay.white08" },
            }}
          >
            <Avatar address={row.address} size="2.25rem" animated={false} />
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography sx={{ fontSize: "0.9375rem", fontWeight: 700, color: "common.black" }} noWrap>
                {row.label}
              </Typography>
              <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.3125rem" }}>
                <Typography sx={{ fontSize: "0.8125rem", color: "grey.200", fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace" }}>
                  {shortAddress(row.address)}
                </Typography>
                <ButtonBase
                  onClick={(e) => {
                    e.stopPropagation();
                    void navigator.clipboard?.writeText(row.address);
                    setCopiedAddr(row.address);
                    setTimeout(() => setCopiedAddr((cur) => (cur === row.address ? null : cur)), 1400);
                  }}
                  sx={{ p: "0.1875rem", borderRadius: "0.375rem", color: copiedAddr === row.address ? "green.main" : "grey.200", "&:hover": { color: "common.black", backgroundColor: "overlay.white08" } }}
                  aria-label="Copy recipient address"
                >
                  {copiedAddr === row.address ? <CheckRoundedIcon sx={{ fontSize: "0.875rem" }} /> : <ContentCopyRoundedIcon sx={{ fontSize: "0.8125rem" }} />}
                </ButtonBase>
              </Box>
            </Box>
          </Box>
        ))}

        {!rows.length && !pastedValid && (
          <Typography sx={{ py: "1.5rem", px: "0.75rem", textAlign: "center", fontSize: "0.8125rem", color: "grey.200" }}>
            {tab === "followed" && following.loading
              ? "Loading followed wallets…"
              : destKind === "stellar"
                ? tab === "followed"
                  ? "No followed wallets yet."
                  : tab === "recent"
                    ? "No recent recipients yet."
                    : "No matching connected wallets."
                : `No saved ${destName} recipients yet — paste a ${destKind === "evm" ? "0x…" : "Solana"} address above.`}
          </Typography>
        )}
      </Box>
    </Popover>
  );
}

export function SendFlow({ tokens }: { tokens: SwapToken[] }) {
  const { activeWallet } = useWallet();
  const tx = useTxRunner();
  const list = useSendNetworks();
  const [net, setNet] = useState<SendNet>(list[0]);
  const route = net.route;
  const held = useMemo(() => tokens.filter((t) => t.balance > 0), [tokens]);
  const usdc = useMemo(() => tokens.find((t) => t.code === "USDC" && t.issuer === USDC_ISSUER) ?? null, [tokens]);
  const [tokenC, setTokenC] = useState<string | null>(null);
  const [picker, setPicker] = useState(false);
  const [bookAnchor, setBookAnchor] = useState<HTMLElement | null>(null);
  const bookTriggerRef = useRef<HTMLDivElement | null>(null);
  const [amount, setAmount] = useState("");
  const [to, setTo] = useState("");
  const [memo, setMemo] = useState("");
  const [out, setOut] = useState<{ open: boolean; steps: TxStep[]; error: string | null }>({ open: false, steps: [], error: null });
  const [tracking, setTracking] = useState<{ hash: string; net: string; amount: string } | null>(null);

  // External networks default to USDC, while any held token can be selected and swapped to USDC automatically.
  const token = useMemo(
    () => tokens.find((t) => t.contract === tokenC) ?? (route ? (usdc ?? held[0] ?? null) : (held[0] ?? null)),
    [tokens, tokenC, route, usdc, held],
  );
  const watchOnly = activeWallet?.walletId === "watch";
  const clean = cleanAmount(amount);
  const tooMuch = !!token && !!clean && Number(clean) > token.balance;
  const needsSwap = !!route && !!token && (!usdc || token.contract !== usdc.contract);
  const swapBase = needsSwap && clean ? toBase(clean, token.decimals) : null;
  const swapQ = useSwapQuote(needsSwap ? token : null, needsSwap ? usdc : null, swapBase, 0.5);
  const estUsdc = needsSwap ? (swapQ.quote ? fromBase(swapQ.quote.amountOut, usdc?.decimals ?? 7) : null) : clean ? Number(clean) : null;

  const tooSmall = !!route && estUsdc != null && estUsdc <= route.feeUsdc;
  const destKind: RecipientKind = !route ? "stellar" : route.kind;
  const validTo = addrMatchesKind(to.trim(), destKind);
  const amountOk = !!clean && !tooMuch && !tooSmall && (!needsSwap || (!!swapQ.quote && estUsdc != null));
  const [, s2, s3] = stepStates([true, amountOk, validTo]);

  const pickNet = (n: SendNet) => {
    setNet(n);
    setTo("");
    setTracking(null);
    setTokenC(n.route && usdc ? usdc.contract : null);
  };

  const sendStellar = async () => {
    if (!activeWallet || !token || !clean) return;
    const recipient = to.trim();
    const ok = await tx.runSingle(`Send ${token.code}`, `Send ${clean} ${token.code} to ${shortAddress(recipient)}`, activeWallet, () =>
      buildPayment({ from: activeWallet.address, to: recipient, code: token.code, issuer: token.issuer, amount: clean, memo }),
      { kind: "send", protocol: "stellar" },
    );
    if (ok) {
      recordRecentRecipient({ address: recipient, network: "Stellar", kind: "stellar" });
      setAmount("");
      setTo("");
      setMemo("");
    }
  };

  const sendOut = async () => {
    if (!activeWallet || !route || !clean || estUsdc == null) return;
    if (needsSwap && !swapQ.quote) return;
    const recipient = to.trim();
    setOut({ open: true, steps: [{ key: "s0", label: "Preparing…", status: "building" }], error: null });
    try {
      const body = {
        from: activeWallet.address,
        domain: route.domain,
        recipient,
        amount: needsSwap ? estUsdc.toFixed(6) : clean,
        ...(needsSwap && swapQ.quote ? { swapQuote: swapQ.quote } : {}),
      };
      const r = await runBuilt("/api/bridge/out/build", body, activeWallet, (steps) => setOut((o) => ({ ...o, steps })));
      const burn = r.hashes[r.hashes.length - 1];
      if (!r.unsigned && !r.pending && burn) {
        recordRecentRecipient({ address: recipient, network: route.name, kind: route.kind });
        setTracking({ hash: burn, net: route.name, amount: formatAmount(estUsdc, 4) });
        setAmount("");
      }
    } catch (e) {
      setOut((o) => ({ ...o, error: e instanceof Error ? e.message : String(e) }));
    }
  };

  const ready = route ? `Send to ${route.name}` : "Send";
  let cta = ready;
  if (watchOnly) cta = "Watch-only wallet can't send";
  else if (!token) cta = held.length ? "Pick a token" : "No tokens to send";
  else if (tooMuch) cta = `Not enough ${token.code}`;
  else if (needsSwap && swapQ.quoting && clean) cta = `Quoting ${token.code} → USDC…`;
  else if (needsSwap && swapQ.quoteError && clean) cta = "No swap route to USDC";
  else if (!clean || (needsSwap && !swapQ.quote)) cta = "Enter amount";
  else if (tooSmall) cta = `Send > ${route?.feeUsdc.toFixed(2)} USDC value`;
  else if (!validTo) cta = "Enter recipient";

  const recipientHint = "Enter recipient address";

  return (
    <Box sx={{ p: "1.25rem 1.25rem 1.5rem" }}>
      <Header title="Send crypto" sub="Send tokens to any wallet, on Stellar or another network." />
      <Step n={1} title="Select Network" state="done">
        <NetworkSelect value={net} list={list} onChange={(n) => pickNet(n as SendNet)} />
      </Step>
      <Step n={2} title="Select Token" state={s2}>
        <Box sx={{ display: "grid", gap: "0.5rem" }}>
          <Box sx={fieldSx}>
            <InputBase
              value={amount}
              placeholder="0"
              inputProps={{ inputMode: "decimal", "aria-label": "Amount" }}
              onChange={(e) => /^\d*\.?\d*$/.test(e.target.value) && setAmount(e.target.value)}
              sx={{ flex: 1, fontSize: "1.125rem", fontWeight: 600, color: "common.black" }}
            />
            <ButtonBase
              onClick={() => setPicker(true)}
              sx={{ gap: "0.375rem", pl: "0.375rem", pr: "0.5rem", height: "2.25rem", borderRadius: "0.5rem", backgroundColor: "overlay.white08", flexShrink: 0 }}
            >
              {token && <TokenLogo code={token.code} issuer={token.issuer} size="1.375rem" />}
              <Typography sx={{ fontSize: "0.875rem", fontWeight: 600, color: "common.black" }}>{token?.code ?? "Token"}</Typography>
              <KeyboardArrowDownRoundedIcon sx={{ fontSize: "1.125rem", color: "grey.200" }} />
            </ButtonBase>
          </Box>
          <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <Typography sx={{ fontSize: "0.8125rem", color: tooMuch ? "error.main" : "grey.200" }}>
              Balance {token ? formatAmount(token.balance, 4) : "0"}{" "}
              {token && (
                <ButtonBase
                  onClick={() => setAmount(String(Math.max(0, Number((token.balance - (token.code === "XLM" && !token.issuer ? 2 : 0)).toFixed(route && !needsSwap ? 6 : 7)))))}
                  sx={{ ml: "0.25rem", color: "primary.main", fontSize: "0.75rem", fontWeight: 700, verticalAlign: "baseline" }}
                >
                  MAX
                </ButtonBase>
              )}
            </Typography>
            <Typography sx={{ fontSize: "0.8125rem", color: "grey.200" }}>≈{formatUsd(token?.price ? Number(amount || 0) * token.price : 0)}</Typography>
          </Box>
          {route && (
            <Typography sx={{ fontSize: "0.8125rem", color: "grey.200", lineHeight: 1.5 }}>
              {needsSwap ? (
                swapQ.quoting && clean ? (
                  `Finding best swap route ${token?.code} → USDC…`
                ) : swapQ.quoteError && clean ? (
                  swapQ.quoteError
                ) : estUsdc != null ? (
                  <>
                    Swaps {clean} {token?.code} → ≈ {formatAmount(estUsdc, 4)} USDC, then Circle bridges to {route.name} (fee ≈ {formatUsd(route.feeUsdc)}
                    {!tooSmall ? (
                      <>
                        {" "}
                        · they get ≈{" "}
                        <Box component="span" sx={{ color: "common.black", fontWeight: 600 }}>
                          {formatAmount(Math.max(0, estUsdc - route.feeUsdc), 4)} USDC
                        </Box>
                      </>
                    ) : null}
                    )
                  </>
                ) : (
                  `Swaps automatically to USDC before bridging to ${route.name} (Circle fee ≈ ${formatUsd(route.feeUsdc)}).`
                )
              ) : (
                <>
                  Only USDC arrives on {route.name} (Circle CCTP). Circle&apos;s fee ≈ {formatUsd(route.feeUsdc)}
                  {clean && !tooSmall ? (
                    <>
                      {" "}
                      · they get ≈{" "}
                      <Box component="span" sx={{ color: "common.black", fontWeight: 600 }}>
                        {formatAmount(Math.max(0, Number(clean) - route.feeUsdc), 4)} USDC
                      </Box>
                    </>
                  ) : null}
                </>
              )}
            </Typography>
          )}
        </Box>
      </Step>
      <Step n={3} title="Recipient" state={s3} last>
        <Box sx={{ display: "grid", gap: "0.625rem" }}>
          <Box ref={bookTriggerRef} sx={fieldSx}>
            <Typography sx={{ fontSize: "0.875rem", fontWeight: 600, color: "grey.200", flexShrink: 0 }}>To:</Typography>
            <InputBase value={to} placeholder={recipientHint} onChange={(e) => setTo(e.target.value)} sx={{ flex: 1, fontSize: "0.875rem", color: "common.black" }} inputProps={{ "aria-label": "Recipient" }} />
            <ButtonBase
              onClick={() => setBookAnchor((cur) => (cur ? null : bookTriggerRef.current))}
              aria-label="Open saved & followed wallets"
              sx={{
                width: "2.125rem",
                height: "2.125rem",
                borderRadius: "50%",
                backgroundColor: "overlay.white08",
                color: "grey.100",
                flexShrink: 0,
                "&:hover": { backgroundColor: "overlay.white16", color: "common.black" },
              }}
            >
              <ContactPageOutlinedIcon sx={{ fontSize: "1.125rem" }} />
            </ButtonBase>
          </Box>
          <RecipientBookPopover
            anchorEl={bookAnchor}
            onClose={() => setBookAnchor(null)}
            destKind={destKind}
            destName={route?.name ?? "Stellar"}
            onSelect={(addr) => setTo(addr)}
          />
          {to && !validTo && <Typography sx={{ fontSize: "0.75rem", color: "error.main" }}>Enter a valid {route ? route.name : "Stellar"} address.</Typography>}
          {route ? (
            <Note>
              Circle burns the USDC on Stellar and mints native USDC on {route.name}, usually within a couple of minutes. Nothing is needed on {route.name}: the gas there is inside Circle&apos;s fee. Check the address: transfers can&apos;t be reversed.
            </Note>
          ) : (
            <Box sx={fieldSx}>
              <InputBase value={memo} placeholder="Memo (optional, required by some exchanges)" inputProps={{ maxLength: 28, "aria-label": "Memo" }} onChange={(e) => setMemo(e.target.value)} sx={{ flex: 1, fontSize: "0.875rem", color: "common.black" }} />
            </Box>
          )}
        </Box>
      </Step>
      {/* Full card width, from the left edge (not indented under the step numbers). */}
      <Button variant="solid" fullWidth sx={{ mt: "1.25rem" }} disabled={cta !== ready} onClick={() => void (route ? sendOut() : sendStellar())}>
        {cta}
      </Button>
      {tracking && <OutTracker hash={tracking.hash} net={tracking.net} amount={tracking.amount} />}
      <TokenSelectDialog open={picker} onClose={() => setPicker(false)} tokens={held} selected={token?.contract} onSelect={(t) => setTokenC(t.contract)} onlyHeld />
      <TxDialog {...tx.dialog} />
      <TxDialog
        open={out.open}
        title={needsSwap && token && route ? `Swap ${token.code} & send USDC to ${route.name}` : route ? `Send USDC to ${route.name}` : "Send"}
        steps={out.steps}
        error={out.error}
        onClose={() => setOut((o) => ({ ...o, open: false }))}
      />
    </Box>
  );
}
