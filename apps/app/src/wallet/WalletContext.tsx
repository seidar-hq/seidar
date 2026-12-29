"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useAlerts } from "@/components/common/Alerts";
import ConnectWalletDialog, { type ConnectDetail } from "@/components/wallet/ConnectWalletDialog";
import {
  WATCH_ENABLED,
  isConnectCancelled,
  isPhone,
  isStellarAddress,
  kitDisconnect,
  kitSelectWallet,
  kitWalletChoices,
  kitWalletConnectPeers,
  startWalletConnect,
  walletErrorMessage,
  displayMeta,
  walletMeta,
  warmWallets,
  type WalletChoice,
  type WalletConnection,
  type WalletConnectAttempt,
  type WalletKind,
  type WalletPeer,
} from "@/lib/wallets";
import { shortAddress } from "@/lib/format";
import { apiFetch } from "@/lib/api";
import { clearSession, ensureSession, sessionToken } from "@/lib/session";

// Single-wallet session for the app: one Stellar wallet is connected at a time. To inspect or
// sign with another wallet, disconnect the current one and connect the new one.

/** peer: over WalletConnect, the wallet app on the other end (shown instead of the WalletConnect logo). */
export type LinkedWallet = { address: string; walletId: WalletKind; name: string; peer?: WalletPeer };

type WalletValue = {
  /** Single connected wallet in a 0- or 1-element array (kept for component compatibility). */
  wallets: LinkedWallet[];
  /** Connected wallet's address in a 0- or 1-element array. */
  portfolioAddresses: string[];
  /** Connected wallet in a 0- or 1-element array. */
  portfolioWallets: LinkedWallet[];
  /** Active signer address (null when disconnected). */
  address: string | null;
  activeWallet: LinkedWallet | null;
  isConnected: boolean;
  /** True when the active wallet has a live Seidar session (watch-only test wallets count as signed in). */
  signedIn: boolean;
  /** False until the saved wallet session has been read from localStorage. */
  ready: boolean;
  /** Opens the wallet picker and connects (replacing any prior session). */
  openConnectModal: () => Promise<void>;
  /** Links a read-only mainnet address for testing (no signing). Dev builds only. */
  watchAddress: (address: string, name?: string) => boolean;
  renameWallet: (address: string, name: string) => void;
  disconnect: (address?: string) => void;
  disconnectAll: () => void;
};

const noop = () => {};
const WalletContext = createContext<WalletValue>({
  wallets: [],
  portfolioAddresses: [],
  portfolioWallets: [],
  address: null,
  activeWallet: null,
  isConnected: false,
  signedIn: false,
  ready: false,
  openConnectModal: async () => {},
  watchAddress: () => false,
  renameWallet: noop,
  disconnect: noop,
  disconnectAll: noop,
});

const WALLETS_KEY = "seidar.wallets";
const ACTIVE_KEY = "seidar.activeWallet";

function load<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function save(key: string, value: unknown) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

const isLinkedWallet = (w: unknown): w is LinkedWallet =>
  !!w &&
  typeof (w as LinkedWallet).address === "string" &&
  !!walletMeta((w as LinkedWallet).walletId) &&
  ((w as LinkedWallet).walletId !== "watch" || WATCH_ENABLED);

export const walletLabel = (w: LinkedWallet) => w.name || `${displayMeta(w.walletId, w.peer)?.name ?? "Wallet"} ${shortAddress(w.address)}`;

export function WalletProvider({ children }: { children: React.ReactNode }) {
  const { successAlert } = useAlerts();
  const [wallet, setWallet] = useState<LinkedWallet | null>(null);
  const [ready, setReady] = useState(false);
  const [signedAddress, setSignedAddress] = useState<string | null>(null);
  const currentAddress = useRef<string | null>(null);

  // Custom connect dialog: wallet list, pairing, explicit sign-in, and cleanup of uncommitted attempts.
  const [dialogOpen, setDialogOpen] = useState(false);
  const [choices, setChoices] = useState<WalletChoice[]>([]);
  const [choicesLoading, setChoicesLoading] = useState(false);
  const [choicesError, setChoicesError] = useState<string | null>(null);
  const [detail, setDetail] = useState<ConnectDetail | null>(null);
  const runRef = useRef(0);
  const attemptRef = useRef<WalletConnectAttempt | null>(null);
  const connRef = useRef<WalletConnection | null>(null);
  const signingRef = useRef<WalletConnection | null>(null);
  const choicesReqRef = useRef(0);

  // Public analytics: counts the connected wallet once a day (hashed server-side; watch-only never counts).
  useEffect(() => {
    if (!wallet || wallet.walletId === "watch") return;
    const day = new Date().toISOString().slice(0, 10);
    const key = `seidar.ping.${wallet.address}`;
    try {
      if (localStorage.getItem(key) === day) return;
      localStorage.setItem(key, day);
    } catch {
      return;
    }
    void apiFetch("/api/analytics/ping", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ address: wallet.address }),
    }).catch(() => {});
  }, [wallet]);

  // WalletConnect wallet linked before the peer app was saved: read it from the live session.
  const needsPeer = ready && wallet?.walletId === "wallet_connect" && !wallet.peer;
  useEffect(() => {
    if (!needsPeer) return;
    let off = false;
    const t = setTimeout(async () => {
      const peers = await kitWalletConnectPeers();
      if (off || !Object.keys(peers).length) return;
      setWallet((prev) => {
        if (!prev || prev.walletId !== "wallet_connect" || prev.peer || !peers[prev.address]) return prev;
        const next = { ...prev, peer: peers[prev.address] };
        save(WALLETS_KEY, [next]);
        return next;
      });
    }, 2000);
    return () => {
      off = true;
      clearTimeout(t);
    };
  }, [needsPeer]);

  // Warm the wallet kit (and WalletConnect's client) once the page has settled.
  useEffect(() => {
    const t = setTimeout(warmWallets, 1500);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    try {
      const stored = load<unknown[]>(WALLETS_KEY, []).filter(isLinkedWallet);
      const activeAddr = load<string | null>(ACTIVE_KEY, null);
      const picked = stored.find((w) => w.address === activeAddr) ?? stored[0] ?? null;
      setWallet(picked);
      currentAddress.current = picked?.address ?? null;
      setSignedAddress(picked && (picked.walletId === "watch" || !!sessionToken(picked.address)) ? picked.address : null);
      save(WALLETS_KEY, picked ? [picked] : []);
      save(ACTIVE_KEY, picked?.address ?? null);
    } finally {
      setReady(true);
    }
  }, []);

  useEffect(() => {
    if (!ready) return;
    setSignedAddress(wallet && (wallet.walletId === "watch" || !!sessionToken(wallet.address)) ? wallet.address : null);
  }, [ready, wallet]);

  const commit = useCallback((next: LinkedWallet | null) => {
    setWallet(next);
    currentAddress.current = next?.address ?? null;
    save(WALLETS_KEY, next ? [next] : []);
    save(ACTIVE_KEY, next?.address ?? null);
  }, []);

  /** Drop any live attempt/connection that hasn't been committed; bumps the run id so late results are ignored. */
  const cancelCurrent = useCallback(() => {
    runRef.current += 1;
    const attempt = attemptRef.current;
    attemptRef.current = null;
    const connection = connRef.current;
    connRef.current = null;
    signingRef.current = null;
    try {
      attempt?.cancel();
    } catch {}
    if (connection) void connection.abandon().catch(() => {});
  }, []);

  const loadChoices = useCallback(async () => {
    const req = ++choicesReqRef.current;
    setChoicesLoading(true);
    setChoicesError(null);
    try {
      const list = await kitWalletChoices();
      if (choicesReqRef.current !== req) return;
      setChoices(list);
    } catch {
      if (choicesReqRef.current !== req) return;
      setChoicesError("Couldn't load the wallet list. Check your connection and try again.");
    } finally {
      if (choicesReqRef.current === req) setChoicesLoading(false);
    }
  }, []);

  /**
   * Sign in with one SEP-53 message (no transaction, no fee). A live 7-day session means no prompt.
   * The connection stays uncommitted until the signature verifies; cancelling abandons it cleanly.
   */
  const beginSignIn = useCallback(
    (choice: WalletChoice, connection: WalletConnection, force = false) => {
      if (!force && signingRef.current === connection) return;
      signingRef.current = connection;
      const runId = ++runRef.current;
      setDetail({ phase: "signing", choice, connection });
      const hadSession = !!sessionToken(connection.address);
      const name = displayMeta(choice.id, connection.peer)?.name ?? choice.name;
      ensureSession(connection.address, connection.walletId, { force }).then(
        () => {
          if (runRef.current !== runId) {
            if (signingRef.current === connection) signingRef.current = null;
            // Cancelled/closed while the wallet was signing: drop a session this attempt created,
            // unless another live connection for the same address now relies on it.
            const live = connRef.current;
            if (!hadSession && (!live || live.address !== connection.address)) clearSession(connection.address);
            return;
          }
          signingRef.current = null;
          if (connRef.current !== connection) return;
          runRef.current += 1;
          connection.keep();
          connRef.current = null;
          attemptRef.current = null;
          kitSelectWallet(connection.walletId);
          setDialogOpen(false);
          setDetail(null);
          commit({
            address: connection.address,
            walletId: connection.walletId,
            name: "",
            ...(connection.peer ? { peer: connection.peer } : {}),
          });
          setSignedAddress(connection.address);
          successAlert({ message: "Wallet connected" });
        },
        (e: unknown) => {
          if (signingRef.current === connection) signingRef.current = null;
          if (runRef.current !== runId) return;
          setDetail({ phase: "error", choice, kind: "sign", message: walletErrorMessage(e, name), connection });
        },
      );
    },
    [commit, successAlert],
  );

  const startConnect = useCallback(
    (choice: WalletChoice) => {
      cancelCurrent();
      const runId = runRef.current;
      const useNativeModal = choice.id === "wallet_connect" && isPhone();
      setDetail({ phase: "connecting", choice, uri: null, nativeModal: useNativeModal });
      const attempt = startWalletConnect(
        choice.id,
        (uri) => {
          if (runRef.current !== runId) return;
          setDetail((d) => (d && d.phase === "connecting" && d.choice.id === choice.id ? { ...d, uri } : d));
        },
        { useNativeModal },
      );
      attemptRef.current = attempt;
      attempt.result.then(
        (connection) => {
          if (runRef.current !== runId) {
            void connection.abandon().catch(() => {});
            return;
          }
          attemptRef.current = null;
          connRef.current = connection;
          // Auto-prompt SEP-53 sign-in immediately once connected (no intermediate Sign in click).
          beginSignIn(choice, connection);
        },
        (e: unknown) => {
          if (runRef.current !== runId) return;
          attemptRef.current = null;
          if (isConnectCancelled(e)) {
            setDetail(null);
            return;
          }
          setDetail({ phase: "error", choice, kind: "connect", message: walletErrorMessage(e, choice.name) });
        },
      );
    },
    [cancelCurrent, beginSignIn],
  );

  const closeConnectDialog = useCallback(() => {
    cancelCurrent();
    setDialogOpen(false);
    setDetail(null);
  }, [cancelCurrent]);

  const backToWallets = useCallback(() => {
    cancelCurrent();
    setDetail(null);
  }, [cancelCurrent]);

  const openConnectModal = useCallback(async () => {
    cancelCurrent();
    setDetail(null);
    setDialogOpen(true);
    await loadChoices();
  }, [cancelCurrent, loadChoices]);

  const handleSignIn = useCallback(() => {
    if (detail?.phase !== "connected") return;
    beginSignIn(detail.choice, detail.connection);
  }, [detail, beginSignIn]);

  const handleRetry = useCallback(() => {
    if (!detail) return;
    if (detail.phase === "connecting") {
      startConnect(detail.choice);
      return;
    }
    if (detail.phase === "signing") {
      beginSignIn(detail.choice, detail.connection, true);
      return;
    }
    if (detail.phase === "error") {
      if (detail.kind === "connect") startConnect(detail.choice);
      else beginSignIn(detail.choice, detail.connection, true);
    }
  }, [detail, startConnect, beginSignIn]);

  // Close/cancel cleanup on unmount without touching React state.
  useEffect(
    () => () => {
      cancelCurrent();
      choicesReqRef.current += 1;
    },
    [cancelCurrent],
  );

  const watchAddress = useCallback(
    (target: string, name = "Test wallet") => {
      if (!WATCH_ENABLED || !isStellarAddress(target)) return false;
      commit({ address: target, walletId: "watch" as const, name });
      return true;
    },
    [commit],
  );

  // Test hooks: /portfolio?watch=G... or window.seidar.watch("G...") in the console.
  const [watchQueued, setWatchQueued] = useState<string | null>(null);
  useEffect(() => {
    if (!WATCH_ENABLED) return;
    const q = new URLSearchParams(window.location.search).get("watch");
    if (q) setWatchQueued(q.trim());
  }, []);
  useEffect(() => {
    if (!watchQueued || !ready) return;
    watchAddress(watchQueued);
    setWatchQueued(null);
  }, [watchQueued, ready, watchAddress]);
  useEffect(() => {
    if (!WATCH_ENABLED) return;
    (window as unknown as { seidar?: object }).seidar = {
      watch: (a: string, name?: string) => watchAddress(a, name),
      wallets: () => load(WALLETS_KEY, []),
    };
  }, [watchAddress]);

  const renameWallet = useCallback(
    (target: string, name: string) => {
      if (!wallet || wallet.address !== target) return;
      commit({ ...wallet, name: name.trim() });
    },
    [wallet, commit],
  );

  const disconnect = useCallback(() => {
    commit(null);
    setSignedAddress(null);
    void kitDisconnect();
  }, [commit]);

  const value = useMemo<WalletValue>(() => {
    const list = wallet ? [wallet] : [];
    const addresses = wallet ? [wallet.address] : [];
    const signedIn = !!wallet && (wallet.walletId === "watch" || signedAddress === wallet.address);
    return {
      wallets: list,
      portfolioAddresses: addresses,
      portfolioWallets: list,
      address: wallet?.address ?? null,
      activeWallet: wallet,
      isConnected: !!wallet,
      signedIn,
      ready,
      openConnectModal,
      watchAddress,
      renameWallet,
      disconnect,
      disconnectAll: disconnect,
    };
  }, [wallet, ready, signedAddress, openConnectModal, watchAddress, renameWallet, disconnect]);

  return (
    <WalletContext.Provider value={value}>
      {children}
      <ConnectWalletDialog
        open={dialogOpen}
        choices={choices}
        choicesLoading={choicesLoading}
        choicesError={choicesError}
        detail={detail}
        onClose={closeConnectDialog}
        onBack={backToWallets}
        onRetry={handleRetry}
        onRefreshChoices={() => void loadChoices()}
        onSelect={startConnect}
        onSignIn={handleSignIn}
      />
    </WalletContext.Provider>
  );
}

export const useWallet = () => useContext(WalletContext);
