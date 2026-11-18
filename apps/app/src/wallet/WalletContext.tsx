"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useAlerts } from "@/components/common/Alerts";
import {
  WATCH_ENABLED,
  isStellarAddress,
  kitDisconnect,
  displayMeta,
  kitOpenAuthModal,
  kitWalletConnectPeers,
  walletMeta,
  warmWallets,
  type WalletKind,
  type WalletPeer,
} from "@/lib/wallets";
import { shortAddress } from "@/lib/format";
import { apiFetch } from "@/lib/api";
import { ensureSession, sessionToken } from "@/lib/session";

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
  const { successAlert, errorAlert } = useAlerts();
  const [wallet, setWallet] = useState<LinkedWallet | null>(null);
  const [ready, setReady] = useState(false);
  const [signedAddress, setSignedAddress] = useState<string | null>(null);
  const currentAddress = useRef<string | null>(null);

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

  /**
   * Sign in with one SEP-53 message (no transaction, no fee). A live 7-day session means no prompt.
   * If the signature is declined or fails, the wallet is disconnected so Connect Wallet starts clean.
   */
  const signInWallet = useCallback(
    async (addr: string, walletId: WalletKind) => {
      try {
        await ensureSession(addr, walletId);
        if (currentAddress.current === addr) setSignedAddress(addr);
        return true;
      } catch {
        commit(null);
        setSignedAddress((current) => (current === addr ? null : current));
        void kitDisconnect();
        return false;
      }
    },
    [commit],
  );

  const openConnectModal = useCallback(async () => {
    const r = await kitOpenAuthModal();
    if (!r) return;
    if ("error" in r) return errorAlert({ message: r.error });
    const next: LinkedWallet = { address: r.address, walletId: r.walletId, name: "", ...(r.peer ? { peer: r.peer } : {}) };
    commit(next);
    if (await signInWallet(r.address, r.walletId)) successAlert({ message: "Wallet connected" });
  }, [commit, successAlert, errorAlert, signInWallet]);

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

  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}

export const useWallet = () => useContext(WalletContext);
