"use client";

// Multi-wallet layer on Stellar Wallets Kit: connect, restore, sign. Seidar runs on Stellar
// mainnet only, so every call uses the public network passphrase.

import { Networks, StellarWalletsKit, SwkAppDarkTheme } from "@creit.tech/stellar-wallets-kit";
import { FreighterModule } from "@creit.tech/stellar-wallets-kit/modules/freighter";
import { AlbedoModule } from "@creit.tech/stellar-wallets-kit/modules/albedo";
import { xBullModule } from "@creit.tech/stellar-wallets-kit/modules/xbull";
import { LobstrModule } from "@creit.tech/stellar-wallets-kit/modules/lobstr";
import { RabetModule } from "@creit.tech/stellar-wallets-kit/modules/rabet";
import { HanaModule } from "@creit.tech/stellar-wallets-kit/modules/hana";
import { DEMO } from "@/portfolio/demo";
// MetaMask's own Stellar adapter (@metamask/connect-stellar, SEP-43 over the MetaMask Multichain API).
import { MetaMaskModule } from "@creit.tech/stellar-wallets-kit/modules/metamask";

export type KitWalletId = "freighter" | "metamask" | "albedo" | "xbull" | "lobstr" | "rabet" | "hana" | "wallet_connect";

/** "watch" = read-only test wallet: real mainnet data, no signing (dev builds or NEXT_PUBLIC_ENABLE_WATCH=1). */
export type WalletKind = KitWalletId | "watch";

/** bg: the circle behind the logo (brand colour); bleed: the logo is a full square that fills it. */
export type WalletMeta = { id: WalletKind; name: string; logo: string; bg: string; bleed?: boolean };

/** A wallet the kit actually registered for this browser/device, ready for the connect dialog. */
export type WalletChoice = {
  id: KitWalletId;
  name: string;
  logo: string;
  bg: string;
  bleed?: boolean;
  available: boolean;
  url: string;
  /** Short descriptor shown under the wallet name. */
  tagline: string;
};

export const WATCH_ENABLED = process.env.NODE_ENV !== "production" || process.env.NEXT_PUBLIC_ENABLE_WATCH === "1";

export const WATCH_META: WalletMeta = { id: "watch", name: "Watch-only", logo: "/assets/defaultWallet.svg", bg: "#2A2A2A" };

export const isStellarAddress = (a: string) => /^G[A-Z2-7]{55}$/.test(a);

export const WALLETS: WalletMeta[] = [
  // Freighter was renamed Varial (Oct 2026). Its extension API is unchanged, so the kit's Freighter
  // module and the stored "freighter" id still work; only the name and logo shown are new.
  { id: "freighter", name: "Varial", logo: "/assets/wallets/varial-logo.png", bg: "#1F3CFF", bleed: true },
  // Stellar is a default network in MetaMask since Oct 29 2026 (extension 13.54+, mobile 8.17+).
  { id: "metamask", name: "MetaMask", logo: "/assets/wallets/metamask-logo.svg", bg: "#FFFFFF", bleed: true },
  { id: "albedo", name: "Albedo", logo: "/assets/wallets/albedo-logo.png", bg: "#FFFFFF" },
  { id: "xbull", name: "xBull", logo: "/assets/wallets/xbull-logo.png", bg: "#202020", bleed: true },
  { id: "lobstr", name: "LOBSTR", logo: "/assets/wallets/lobstr-logo.png", bg: "#51A4BE", bleed: true },
  { id: "rabet", name: "Rabet", logo: "/assets/wallets/rabet-logo.png", bg: "#1B1B2F" },
  { id: "hana", name: "Hana", logo: "/assets/wallets/hana-logo.png", bg: "#16073A", bleed: true },
  { id: "wallet_connect", name: "WalletConnect", logo: "/assets/wallets/walletconnect-logo.png", bg: "#3B99FC", bleed: true },
];

// WalletConnect (Reown) project id. Without it the WalletConnect option is left out of the modal.
// It is how phones connect: Varial / LOBSTR mobile pair over WalletConnect, and inside
// Varial mobile's own browser the kit connects through it without showing the modal.
const WC_PROJECT_ID = process.env.NEXT_PUBLIC_WC_PROJECT_ID ?? "";
const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "https://app.seidar.xyz";

export const STELLAR_LOGO = "/assets/wallets/xlm-logo.png";
export const MAINNET_PASSPHRASE = Networks.PUBLIC;
/** Dev-only testnet mode (`NEXT_PUBLIC_STELLAR_NETWORK=testnet` with `next dev`, e.g. to try the
 *  automations end to end against the testnet contracts). Production builds are always mainnet:
 *  NODE_ENV is "production" there, so this folds to false and the bundle keeps Networks.PUBLIC. */
export const DEV_TESTNET = process.env.NODE_ENV !== "production" && process.env.NEXT_PUBLIC_STELLAR_NETWORK === "testnet";
/** The passphrase transactions are signed and hashed with. */
export const NETWORK_PASSPHRASE = DEV_TESTNET ? Networks.TESTNET : Networks.PUBLIC;

export const walletMeta = (id: WalletKind | null | undefined): WalletMeta | undefined =>
  // The dev-only demo portfolio (portfolio/demo.ts) shows its watch wallet as Varial.
  id === "watch" ? (DEMO ? WALLETS[0] : WATCH_META) : WALLETS.find((w) => w.id === id);

/** The wallet app on the other end of a WalletConnect session (e.g. Varial or LOBSTR mobile). */
export type WalletPeer = { name: string; icon?: string; redirect?: { native?: string; universal?: string } };

/** Reject javascript:/data: URIs while allowing https:// universal links and native wallet schemes. */
const safeDeepLink = (u: unknown): string | undefined => {
  if (typeof u !== "string") return undefined;
  const s = u.trim();
  if (!s || /^(javascript|data|vbscript):/i.test(s)) return undefined;
  if (/^https:\/\//i.test(s) || /^[a-z][a-z0-9+.-]*:\/\//i.test(s) || /^[a-z][a-z0-9+.-]*:/i.test(s)) return s;
  return undefined;
};

/** Best mobile deep link to jump directly back into the active WalletConnect wallet app. */
export function walletDeepLinkUrl(peer?: WalletPeer | null): string | null {
  if (typeof window !== "undefined") {
    try {
      const raw = window.localStorage.getItem("WALLETCONNECT_DEEPLINK_CHOICE");
      if (raw) {
        const parsed = JSON.parse(raw) as { href?: unknown } | null;
        const href = safeDeepLink(parsed?.href);
        if (href) return href;
      }
    } catch {}
  }
  return safeDeepLink(peer?.redirect?.native) ?? safeDeepLink(peer?.redirect?.universal) ?? null;
}

/** Open the connected mobile wallet app from a direct user tap (bypasses async popup blockers). */
export function openWalletDeepLink(peer?: WalletPeer | null): boolean {
  if (typeof window === "undefined") return false;
  const url = walletDeepLinkUrl(peer);
  if (!url) return false;
  if (/^https?:\/\//i.test(url)) {
    window.open(url, "_blank", "noopener,noreferrer");
  } else {
    window.location.href = url;
  }
  return true;
}

/** What to show for a linked wallet: over WalletConnect, the wallet app that answered, not WalletConnect itself. */
export function displayMeta(id: WalletKind | null | undefined, peer?: WalletPeer | null): WalletMeta | undefined {
  const base = walletMeta(id);
  if (id !== "wallet_connect" || !peer?.name) return base;
  // Older Varial mobile builds still call themselves Freighter.
  const name = peer.name.toLowerCase().replace("freighter", "varial");
  const known = WALLETS.find((w) => w.id !== "wallet_connect" && name.includes(w.name.toLowerCase()));
  if (known) return { ...known, id: "wallet_connect" };
  return peer.icon ? { id: "wallet_connect", name: peer.name, logo: peer.icon, bg: "#FFFFFF", bleed: true } : { ...base!, name: peer.name };
}

type WcSession = {
  topic: string;
  peer?: { metadata?: { name?: string; icons?: string[]; redirect?: { native?: string; universal?: string } } };
  namespaces: { stellar?: { accounts: string[] } };
};

const peerOf = (s: WcSession | null | undefined): WalletPeer | null => {
  const m = s?.peer?.metadata;
  if (!m?.name) return null;
  const icon = m.icons?.find((u) => /^https:\/\//.test(u));
  const native = safeDeepLink(m.redirect?.native);
  const universal = safeDeepLink(m.redirect?.universal);
  const redirect = native || universal ? { ...(native ? { native } : {}), ...(universal ? { universal } : {}) } : undefined;
  return { name: m.name, ...(icon ? { icon } : {}), ...(redirect ? { redirect } : {}) };
};

/** Internal marker for an attempt the user cancelled; callers ignore it instead of showing an error. */
const CONNECT_CANCELLED = "Connection cancelled.";
export const isConnectCancelled = (e: unknown) => e instanceof Error && e.message === CONNECT_CANCELLED;

const WALLET_TAGLINE: Record<KitWalletId, string> = {
  freighter: "Browser extension",
  metamask: "Browser extension",
  albedo: "Web wallet",
  xbull: "Web wallet",
  lobstr: "Browser extension",
  rabet: "Browser extension",
  hana: "Browser extension",
  wallet_connect: "Mobile & desktop wallets",
};

const WALLET_URL: Record<KitWalletId, string> = {
  freighter: "https://varialwallet.com",
  metamask: "https://metamask.io",
  albedo: "https://albedo.link/",
  xbull: "https://xbull.app",
  lobstr: "https://lobstr.co",
  rabet: "https://rabet.io/",
  hana: "https://hanawallet.io/",
  wallet_connect: "https://walletconnect.com/",
};

const isKitWalletId = (id: string): id is KitWalletId => id in WALLET_TAGLINE;

/** What a direct wallet connection needs from its kit module. */
type WalletModule = {
  productId: string;
  isAvailable(): Promise<boolean>;
  getAddress(): Promise<{ address: string }>;
  signMessage?(message: string, opts?: { address?: string; networkPassphrase?: string }): Promise<unknown>;
};

type WcConnectResult = { address: string; peer: WalletPeer | null; topic: string };
/** One custom WalletConnect pairing: result settles on approval; cancel/abandon tears down only this pairing/session. */
type WcConnectHandle = {
  result: Promise<WcConnectResult>;
  cancel: () => void;
  keep: () => void;
  abandon: () => Promise<void>;
};
type WcRelayer = {
  connected?: boolean;
  connecting?: boolean;
  provider?: { connection?: { socket?: { readyState?: number } } };
  subscriber?: { topics?: string[] };
  on?: (event: string, listener: (arg?: unknown) => void) => void;
  off?: (event: string, listener: (arg?: unknown) => void) => void;
  removeListener?: (event: string, listener: (arg?: unknown) => void) => void;
  request?: (req: { method: string; params?: unknown }) => Promise<{ messages?: unknown[] } | null>;
  handleBatchMessageEvents?: (messages: unknown[]) => Promise<void>;
  transportOpen?: () => Promise<void>;
  restartTransport?: () => Promise<void>;
};
type WcModuleHandle = {
  getSessions(): Promise<WcSession[]>;
  lastPeer: WalletPeer | null;
  prepare(): void;
  ensureConnected(timeoutMs?: number): Promise<void>;
  trackWait<T>(topic: string | undefined, fn: () => Promise<T>): Promise<T>;
  topicForAddress(address?: string): Promise<string | undefined>;
  connectInDialog(onUri: (uri: string) => void, opts?: { useNativeModal?: boolean }): WcConnectHandle;
};

let wcInstance: WcModuleHandle | null = null;
/** Live result of one connect attempt: resolves with an uncommitted connection until kept or abandoned. */
export type WalletConnection = {
  address: string;
  walletId: KitWalletId;
  peer?: WalletPeer;
  keep: () => void;
  abandon: () => Promise<void>;
};
export type WalletConnectAttempt = {
  result: Promise<WalletConnection>;
  cancel: () => void;
};

/** The WalletConnect module is large (Reown AppKit), so it loads only when the kit first starts. */
async function walletConnectModule() {
  if (!WC_PROJECT_ID) return [];
  try {
    const { WalletConnectModule, WalletConnectTargetChain, WalletConnectAllowedMethods: M } = await import(
      "@creit.tech/stellar-wallets-kit/modules/wallet-connect"
    );
    const { wcSessionPaths } = await import("@creit.tech/stellar-wallets-kit/state");
    type Proposal = Awaited<ReturnType<InstanceType<typeof WalletConnectModule>["signClient"]["connect"]>> & { at: number };
    const chains = [WalletConnectTargetChain.PUBLIC];

    const originAuthError = () => {
      const origin = typeof window !== "undefined" ? window.location.origin : APP_URL;
      return `WalletConnect blocked this domain (${origin}). Add it to Allowed Domains in your Reown Cloud dashboard, then try again.`;
    };

    const isOriginAuthFailure = (err: unknown): boolean => {
      const e = err as { code?: unknown; message?: unknown } | null;
      const msg = typeof err === "string" ? err : String(e?.message ?? "");
      const code = e?.code;
      return (
        code === 3000 ||
        code === 403 ||
        /unauthorized|origin not allowed|invalid project id|forbidden|403|3000/i.test(msg)
      );
    };

    // Creating a pairing takes several seconds of relay round trips, and the kit showed nothing while
    // it ran (so people tapped again and again). Keep one pairing ready so a tap opens the wallet
    // picker at once. Proposals expire after 5 minutes; an older one is replaced on use.
    class PreparedWalletConnect extends WalletConnectModule {
      private readyProposal: Proposal | null = null;
      private pendingProposal: Promise<Proposal> | null = null;
      private relayerWired = false;
      private relayAuthError: string | null = null;
      private readonly nativeModalOpen: (args?: { uri?: string }) => Promise<void>;
      private activeWaits = 0;
      private readonly activeTopics = new Set<string>();
      private lastRelayActivityAt = 0;
      private lastHiddenAt = 0;
      private lastWakeAt = 0;
      private wakeInFlight: Promise<void> | null = null;
      private prepareTimer: ReturnType<typeof setTimeout> | null = null;
      private followUpFetchTimer: ReturnType<typeof setTimeout> | null = null;
      lastPeer: WalletPeer | null = null;

      constructor(params: ConstructorParameters<typeof WalletConnectModule>[0]) {
        super(params);
        // Save Reown AppKit's real `open` so mobile can launch the native wallet chooser & deep-link
        // flow, while preventing the base module's automatic `display_uri` listener from popping up
        // AppKit during background `prepare()` calls or desktop inline-QR pairing.
        const modal = this.modal as unknown as { open: (args?: { uri?: string }) => Promise<void> };
        this.nativeModalOpen = modal.open.bind(modal);
        modal.open = () => Promise.resolve();
      }

      private relayer(): WcRelayer | null {
        return ((this.signClient as unknown as { core?: { relayer?: WcRelayer } } | undefined)?.core?.relayer) ?? null;
      }

      private schedulePrepare(delayMs = 8_000): void {
        if (this.prepareTimer) clearTimeout(this.prepareTimer);
        this.prepareTimer = setTimeout(() => {
          this.prepareTimer = null;
          if (this.activeWaits === 0) this.prepare();
        }, delayMs);
      }

      /** Collect topics currently awaited or subscribed so we can pull queued relay messages immediately. */
      private collectTopics(rel: WcRelayer): string[] {
        const out = new Set<string>();
        for (const t of this.activeTopics) if (t) out.add(t);
        for (const t of rel.subscriber?.topics ?? []) if (t) out.add(t);
        return Array.from(out);
      }

      /**
       * Fast active sync + liveness probe over the existing relay WebSocket.
       * Returns `true` if the relay answered (delivering any queued messages immediately),
       * or `false` if the socket is a half-open mobile zombie that timed out / errored.
       */
      private async probeAndFetch(rel: WcRelayer, timeoutMs = 750): Promise<boolean> {
        const topics = this.collectTopics(rel);
        if (!topics.length || typeof rel.request !== "function") return false;
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          const res = await Promise.race([
            rel.request({ method: "irn_batchFetchMessages", params: { topics } }).then((data) => ({ ok: true as const, data })),
            new Promise<{ ok: false }>((resolve) => {
              timer = setTimeout(() => resolve({ ok: false }), timeoutMs);
            }),
          ]);
          if (!res.ok) return false;
          this.lastRelayActivityAt = Date.now();
          const msgs = res.data?.messages;
          if (Array.isArray(msgs) && msgs.length > 0 && typeof rel.handleBatchMessageEvents === "function") {
            await rel.handleBatchMessageEvents(msgs).catch(() => {});
          }
          return true;
        } catch {
          return false;
        } finally {
          clearTimeout(timer);
        }
      }

      /**
       * Mobile browsers freeze WebSockets while the user is in a wallet app, leaving half-open
       * zombie sockets where `relayer.connected` still reads `true` for 15–30+ seconds.
       * When returning to Seidar while awaiting an approval or signature, probe immediately via
       * `irn_batchFetchMessages` (pulling queued messages in ~150ms if alive) and force
       * `restartTransport()` right away if the socket is dead or stalled.
       */
      private wakeRelay(): Promise<void> {
        if (this.relayAuthError) return Promise.resolve();
        const rel = this.relayer();
        if (!rel) return Promise.resolve();
        if (this.wakeInFlight) return this.wakeInFlight;
        const now = Date.now();
        if (now - this.lastWakeAt < 350) return Promise.resolve();
        this.lastWakeAt = now;

        const run = (async () => {
          // Idle tab (no pending wallet approval or signature): only reopen if explicitly closed.
          if (this.activeWaits === 0) {
            if (!rel.connected && !rel.connecting) {
              this.readyProposal = null;
              await rel.transportOpen?.().catch(() => {});
            }
            return;
          }

          const resumedAt = Date.now();
          if (this.followUpFetchTimer) {
            clearTimeout(this.followUpFetchTimer);
            this.followUpFetchTimer = null;
          }

          // Case 1: OS already closed the socket — reopen immediately (or restart if stuck connecting).
          if (!rel.connected) {
            this.readyProposal = null;
            if (!rel.connecting) {
              await rel.transportOpen?.().catch(() => {});
            } else {
              await new Promise((r) => setTimeout(r, 1_000));
              if (!rel.connected && this.activeWaits > 0) {
                await rel.restartTransport?.().catch(() => {});
              }
            }
            return;
          }

          // Case 2: Relayer thinks it is connected, but underlying WebSocket is already closing/closed.
          const wsState = rel.provider?.connection?.socket?.readyState;
          if (typeof wsState === "number" && wsState !== 1) {
            await rel.restartTransport?.().catch(() => {});
            return;
          }

          // Case 3: Socket appears open — give Chrome/Safari 80ms to flush any already-buffered frame.
          await new Promise((r) => setTimeout(r, 80));
          if (this.activeWaits === 0 || this.lastRelayActivityAt >= resumedAt) return;

          // Probe live socket & actively pull any queued approval/signature messages in one round trip.
          const alive = await this.probeAndFetch(rel, 750);
          if (this.activeWaits === 0 || this.lastRelayActivityAt >= resumedAt) {
            // If alive & we still haven't received the wallet's publish (e.g. wallet finished publishing
            // a moment after app switch), do one quiet follow-up pull in 1.3s.
            if (alive && this.activeWaits > 0) {
              this.followUpFetchTimer = setTimeout(() => {
                this.followUpFetchTimer = null;
                if (this.activeWaits === 0 || typeof document === "undefined" || document.visibilityState !== "visible") return;
                const liveRel = this.relayer();
                if (liveRel?.connected) void this.probeAndFetch(liveRel, 900);
              }, 1_300);
            }
            return;
          }

          // Probe failed/timed out => half-open mobile zombie socket; reconnect + resubscribe immediately.
          if (!alive) {
            await rel.restartTransport?.().catch(() => {});
          }
        })().finally(() => {
          this.wakeInFlight = null;
        });

        this.wakeInFlight = run;
        return run;
      }

      async trackWait<T>(topic: string | undefined, fn: () => Promise<T>): Promise<T> {
        this.wireRelayer();
        this.activeWaits += 1;
        if (topic) this.activeTopics.add(topic);
        try {
          return await fn();
        } finally {
          this.activeWaits = Math.max(0, this.activeWaits - 1);
          if (topic) this.activeTopics.delete(topic);
          if (this.activeWaits === 0 && this.followUpFetchTimer) {
            clearTimeout(this.followUpFetchTimer);
            this.followUpFetchTimer = null;
          }
        }
      }

      async topicForAddress(address?: string): Promise<string | undefined> {
        if (address) {
          const hit = wcSessionPaths.value.find((p) => p.publicKey === address);
          if (hit?.topic) return hit.topic;
        }
        try {
          const sessions = (await this.getSessions()) as unknown as WcSession[];
          if (address) {
            const match = sessions.find((s) =>
              (s.namespaces?.stellar?.accounts ?? []).some((a) => a.split(":")[2] === address),
            );
            if (match?.topic) return match.topic;
          }
          return sessions[0]?.topic;
        } catch {
          return undefined;
        }
      }

      wireRelayer(): void {
        if (this.relayerWired) return;
        const r = this.relayer();
        if (!r?.on) return;
        this.relayerWired = true;
        r.on("relayer_error", (err) => {
          this.readyProposal = null;
          this.pendingProposal = null;
          if (isOriginAuthFailure(err)) this.relayAuthError = originAuthError();
        });
        r.on("relayer_message", () => {
          this.lastRelayActivityAt = Date.now();
        });
        r.on("relayer_connect", () => {
          this.relayAuthError = null;
          this.lastRelayActivityAt = Date.now();
          // Don't burn relay round-trips creating a spare pairing while connecting or signing.
          if (this.activeWaits === 0) this.prepare();
        });
        const onDrop = () => {
          this.readyProposal = null;
        };
        r.on("relayer_disconnect", onDrop);
        r.on("relayer_transport_closed", onDrop);
        // Mobile browsers suspend WebSockets when switching to a wallet app or locking the screen;
        // wake & actively resync the relay as soon as the user switches back.
        if (typeof document !== "undefined") {
          document.addEventListener("visibilitychange", () => {
            if (document.visibilityState === "hidden") {
              this.lastHiddenAt = Date.now();
              return;
            }
            if (document.visibilityState === "visible") void this.wakeRelay();
          });
        }
        if (typeof window !== "undefined") {
          const onResume = () => {
            if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
            void this.wakeRelay();
          };
          window.addEventListener("pageshow", onResume);
          window.addEventListener("focus", onResume);
          window.addEventListener("online", onResume);
        }
      }

      /** Ensure the WalletConnect relay WebSocket is live before proposing or sending a sign request. */
      async ensureConnected(timeoutMs = 8_000): Promise<void> {
        this.wireRelayer();
        if (this.relayAuthError) throw new Error(this.relayAuthError);
        const r = this.relayer();
        if (!r) return;
        if (r.connected) {
          const wsState = r.provider?.connection?.socket?.readyState;
          if (typeof wsState === "number" && wsState !== 1) {
            await r.restartTransport?.().catch(() => {});
          } else if (this.lastHiddenAt > this.lastRelayActivityAt && this.collectTopics(r).length > 0) {
            // The tab was backgrounded since our last confirmed relay frame; verify the socket isn't a
            // half-open mobile zombie before publishing a signing request into it.
            const alive = await this.probeAndFetch(r, 700);
            if (!alive) await r.restartTransport?.().catch(() => {});
            else return;
          } else {
            return;
          }
        }
        if (r.connected) return;

        await new Promise<void>((resolve, reject) => {
          let done = false;
          const finish = (err?: Error) => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            const off = r.off ?? r.removeListener;
            off?.call(r, "relayer_connect", onConnect);
            off?.call(r, "relayer_error", onError);
            if (err) reject(err);
            else resolve();
          };
          const onConnect = () => {
            this.relayAuthError = null;
            finish();
          };
          const onError = (err: unknown) => {
            if (isOriginAuthFailure(err)) {
              this.relayAuthError = originAuthError();
              finish(new Error(this.relayAuthError));
            }
          };
          r.on?.("relayer_connect", onConnect);
          r.on?.("relayer_error", onError);
          const timer = setTimeout(() => {
            if (this.relayAuthError) finish(new Error(this.relayAuthError));
            else if (r.connected) finish();
            else finish(new Error("Couldn't reach the WalletConnect relay. Check your connection and try again."));
          }, timeoutMs);

          const openP = r.connecting && r.restartTransport ? r.restartTransport() : r.transportOpen?.();
          void openP?.then(
            () => {
              if (r.connected) finish();
            },
            (err: unknown) => {
              if (isOriginAuthFailure(err)) {
                this.relayAuthError = originAuthError();
                finish(new Error(this.relayAuthError));
              } else {
                const host = typeof window !== "undefined" ? window.location.hostname : "";
                const isPreviewHost = Boolean(host && host !== "app.seidar.xyz" && host !== "localhost" && host !== "127.0.0.1");
                finish(
                  new Error(
                    isPreviewHost
                      ? `Couldn't connect to the WalletConnect relay from ${window.location.origin}. Make sure this domain is added to Allowed Domains in Reown Cloud, then try again.`
                      : "Couldn't reach the WalletConnect relay. Check your connection and try again.",
                  ),
                );
              }
            },
          );
        });
      }

      private propose(): Promise<Proposal> {
        return this.signClient
          .connect({
            requiredNamespaces: { stellar: { methods: [M.SIGN], chains, events: [] } },
            optionalNamespaces: { stellar: { methods: [M.SIGN_AND_SUBMIT, M.SIGN_AUTH_ENTRY, M.SIGN_MESSAGE], chains, events: [] } },
          })
          .then((p) => ({ ...p, at: Date.now() }));
      }

      prepare(): void {
        this.wireRelayer();
        if (this.relayAuthError || this.readyProposal || this.pendingProposal || !this.signClient) return;
        // Only pre-warm once the relay socket is actually open; avoids doomed 60s publish retries on startup.
        const r = this.relayer();
        if (r && !r.connected) return;
        const p = this.propose();
        this.pendingProposal = p;
        p.then(
          (res) => {
            if (this.pendingProposal === p) {
              this.pendingProposal = null;
              this.readyProposal = res;
            }
          },
          () => {
            if (this.pendingProposal === p) this.pendingProposal = null;
          },
        );
      }

      private async take(stopped: Promise<null>, isCancelled: () => boolean): Promise<Proposal> {
        this.wireRelayer();
        if (this.relayAuthError) throw new Error(this.relayAuthError);

        // 1. Instant hit if a pre-warmed proposal already settled and the relay is live.
        const cached = this.readyProposal;
        this.readyProposal = null;
        if (cached && Date.now() - cached.at < 4 * 60_000 && this.relayer()?.connected !== false) {
          return cached;
        }

        // 2. If a background proposal is already in flight, give it a brief window instead of waiting 60s.
        const inflight = this.pendingProposal;
        this.pendingProposal = null;
        if (inflight) {
          const hit = await Promise.race([
            inflight.then((p) => ({ ok: true as const, p })).catch(() => ({ ok: false as const })),
            stopped.then(() => ({ cancelled: true as const })),
            new Promise<{ timeout: true }>((res) => setTimeout(() => res({ timeout: true }), 5_000)),
          ]);
          if ("cancelled" in hit || isCancelled()) throw new Error(CONNECT_CANCELLED);
          if (this.relayAuthError) throw new Error(this.relayAuthError);
          if ("ok" in hit && hit.ok && Date.now() - hit.p.at < 4 * 60_000) return hit.p;
        }

        // 3. Ensure relay WebSocket is live (waking suspended mobile sockets or failing fast on 403 origin blocks).
        const relayReady = await Promise.race([
          this.ensureConnected(8_000).then(() => true),
          stopped.then(() => false),
        ]);
        if (!relayReady || isCancelled()) throw new Error(CONNECT_CANCELLED);

        // 4. Create a fresh proposal with a hard 18s ceiling so mobile never hangs 2 minutes in publishCustom.
        let onAuthErr: ((err: unknown) => void) | null = null;
        const r = this.relayer();
        const authAbort = new Promise<never>((_, reject) => {
          onAuthErr = (err: unknown) => {
            if (isOriginAuthFailure(err)) {
              this.relayAuthError = originAuthError();
              reject(new Error(this.relayAuthError));
            }
          };
          r?.on?.("relayer_error", onAuthErr);
        });
        authAbort.catch(() => {});

        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          const fresh = await Promise.race([
            this.propose().then((p) => ({ p })),
            stopped.then(() => null),
            authAbort,
            new Promise<never>((_, reject) => {
              timer = setTimeout(
                () => reject(new Error("WalletConnect timed out creating a pairing. Check your connection and try again.")),
                18_000,
              );
            }),
          ]);
          if (!fresh || isCancelled()) throw new Error(CONNECT_CANCELLED);
          return fresh.p;
        } finally {
          clearTimeout(timer);
          if (onAuthErr) {
            const off = r?.off ?? r?.removeListener;
            off?.call(r, "relayer_error", onAuthErr);
          }
        }
      }

      private async dropPairing(topic: string): Promise<void> {
        if (!topic || !this.signClient) return;
        try {
          await this.signClient.core.pairing.disconnect({ topic });
        } catch {}
      }

      /**
       * Pair WalletConnect: on desktop renders the QR inside Seidar's dialog (`onUri`);
       * on mobile (`useNativeModal`) opens Reown AppKit's native wallet picker & deep-link sheet
       * just like original Seidar so installed mobile wallets (LOBSTR, Varial, MetaMask, etc.)
       * open directly without scanning a QR code.
       */
      connectInDialog(onUri: (uri: string) => void, opts?: { useNativeModal?: boolean }): WcConnectHandle {
        const useNativeModal = !!opts?.useNativeModal;
        let cancelled = false;
        let kept = false;
        let released = false;
        let pairingTopic = "";
        let sessionTopic = "";
        let unsubscribeModal: (() => void) | null = null;
        let wake = () => {};
        const stopped = new Promise<null>((resolve) => {
          wake = () => resolve(null);
        });

        const closeNativeModal = () => {
          if (unsubscribeModal) {
            try {
              unsubscribeModal();
            } catch {}
            unsubscribeModal = null;
          }
          if (useNativeModal) {
            try {
              this.modal.close();
            } catch {}
          }
        };

        const closeSession = async (topic: string) => {
          if (!topic) return;
          wcSessionPaths.value = wcSessionPaths.value.filter((p) => p.topic !== topic);
          try {
            await this.signClient.disconnect({ topic, reason: { code: -1, message: "Connection cancelled." } });
          } catch {}
        };

        // Undo only what this attempt created. Never calls kit.disconnect(), so an existing
        // connected wallet/session is left alone when the user cancels the dialog.
        const release = async () => {
          if (released || kept) return;
          released = true;
          cancelled = true;
          closeNativeModal();
          wake();
          const st = sessionTopic;
          const pt = pairingTopic;
          sessionTopic = "";
          pairingTopic = "";
          if (st) await closeSession(st);
          else if (pt) await this.dropPairing(pt);
        };

        const result = (async (): Promise<WcConnectResult> => {
          try {
            await this.runChecks();
            const { uri, approval } = await this.take(stopped, () => cancelled);
            if (!uri) throw new Error("WalletConnect didn't return a pairing code.");
            pairingTopic = /^wc:([^@]+)@/.exec(uri)?.[1] ?? "";
            if (cancelled) {
              const pt = pairingTopic;
              pairingTopic = "";
              await this.dropPairing(pt);
              throw new Error(CONNECT_CANCELLED);
            }
            try {
              onUri(uri);
            } catch {}
            if (useNativeModal) {
              let shown = false;
              unsubscribeModal = this.modal.subscribeState((st) => {
                if (st.open) shown = true;
                else if (shown && !cancelled) wake();
              });
              await this.nativeModalOpen({ uri });
            }
            const approvalP = Promise.resolve(approval());
            approvalP.catch(() => {});
            // An approval can still land after cancel/abandon; drop the session that pairing created.
            approvalP
              .then((s) => {
                if (cancelled && !kept) {
                  const topic = (s as unknown as WcSession)?.topic;
                  if (topic) void closeSession(topic);
                }
              })
              .catch(() => {});
            const approved = await this.trackWait(pairingTopic, () =>
              Promise.race([approvalP.then((session) => ({ session })), stopped.then(() => null)]),
            );
            if (!approved) throw new Error(CONNECT_CANCELLED);
            const session = approved.session as unknown as WcSession;
            sessionTopic = session.topic;
            pairingTopic = "";
            if (cancelled) {
              const st = sessionTopic;
              sessionTopic = "";
              await closeSession(st);
              throw new Error(CONNECT_CANCELLED);
            }
            const accounts = (session.namespaces?.stellar?.accounts ?? []).map((a) => a.split(":")[2]).filter(Boolean);
            if (!accounts.length) throw new Error("WalletConnect didn't share a Stellar address.");
            this.lastPeer = peerOf(session);
            // Put the freshly approved session first so SWK's `paths.find(...)` always routes the
            // immediate SEP-53 sign-in and later transactions to this live session, never a stale one.
            wcSessionPaths.value = [
              ...accounts.map((publicKey) => ({ publicKey, topic: session.topic })),
              ...wcSessionPaths.value.filter((p) => p.topic !== session.topic),
            ];
            return { address: accounts[0], peer: this.lastPeer, topic: session.topic };
          } catch (e) {
            if (!kept) await release();
            throw e;
          } finally {
            closeNativeModal();
            // Defer spare-pairing pre-warm so it doesn't compete with the immediate auto sign-in request.
            this.schedulePrepare(8_000);
          }
        })();
        result.catch(() => {});

        return {
          result,
          cancel: () => {
            void release();
          },
          keep: () => {
            kept = true;
          },
          abandon: async () => {
            await release();
          },
        };
      }
    }

    const wc = new PreparedWalletConnect({
      projectId: WC_PROJECT_ID,
      metadata: {
        name: "Seidar",
        description: "Stellar DeFi, all in one place",
        url: typeof window !== "undefined" ? window.location.origin : APP_URL,
        icons: [`${APP_URL}/assets/seidar-icon-256.png`],
      },
      allowedChains: chains,
    });
    // Its sign client starts asynchronously. The kit checks availability when the modal opens, so a
    // module that isn't ready yet would be listed as "Install"; wait for it (bounded) first.
    for (let i = 0; i < 40 && !(await wc.isAvailable()); i++) await new Promise((r) => setTimeout(r, 200));
    wc.wireRelayer();
    wc.prepare();
    wcInstance = wc as unknown as typeof wcInstance;
    return [wc];
  } catch {
    return [];
  }
}

/**
 * MetaMask's Stellar adapter first asks the extension for its id (a provider-state message through
 * its content script) and then waits on it with no timeout. When MetaMask doesn't answer (locked
 * and asleep, mid-update, or a version before 13.54 without Stellar), the connect click just hung.
 * Ask the same question first and fail with a message instead. Chrome puts extension backgrounds to
 * sleep and waking MetaMask's takes a few seconds, so allow as long as MetaMask's own detection (10 s)
 * plus a margin; it answers "can retry" while waking, which re-asks.
 */
const MM_NOT_READY =
  "MetaMask didn't respond. Open MetaMask and unlock it, make sure it's version 13.54 or later (Stellar support), then try again.";
function metamaskResponds(ms = 12_000): Promise<boolean> {
  return new Promise((resolve) => {
    const ask = () =>
      window.postMessage(
        { target: "metamask-contentscript", data: { name: "metamask-provider", data: { method: "metamask_getProviderState" } } },
        location.origin,
      );
    const onMessage = (e: MessageEvent) => {
      const m = e.data as { target?: string; data?: { name?: string; data?: { method?: string; result?: { extensionId?: string } } } } | null;
      if (e.origin !== location.origin || m?.target !== "metamask-inpage" || m.data?.name !== "metamask-provider") return;
      if (m.data.data?.method === "METAMASK_EXTENSION_CONNECT_CAN_RETRY") return ask();
      if (m.data.data?.result) done(true);
    };
    const timer = setTimeout(() => done(false), ms);
    function done(ok: boolean) {
      clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      resolve(ok);
    }
    window.addEventListener("message", onMessage);
    ask();
  });
}

class CheckedMetaMask extends MetaMaskModule {
  override async getAddress(params?: Parameters<MetaMaskModule["getAddress"]>[0]) {
    if (!(await metamaskResponds())) throw { code: -3, message: MM_NOT_READY };
    return super.getAddress(params);
  }
  override async signTransaction(xdr: string, opts?: Parameters<MetaMaskModule["signTransaction"]>[1]) {
    if (!(await metamaskResponds())) throw new Error(MM_NOT_READY);
    return super.signTransaction(xdr, opts);
  }
}

export const isPhone = () =>
  typeof window !== "undefined" &&
  (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
    (window.matchMedia("(pointer: coarse)").matches && window.innerWidth < 900));

/** True when the wallet answers within `ms` (some extension probes never settle when absent). */
const availableWithin = (m: { isAvailable(): Promise<boolean> }, ms = 800) =>
  Promise.race([m.isAvailable().catch(() => false), new Promise<boolean>((r) => setTimeout(() => r(false), ms))]);

let starting: Promise<typeof StellarWalletsKit> | null = null;
let kitInstance: typeof StellarWalletsKit | null = null;
let modulesById = new Map<string, WalletModule>();
function kit(): Promise<typeof StellarWalletsKit> {
  if (typeof window === "undefined") return Promise.reject(new Error("wallets need a browser"));
  starting ??= (async () => {
    // Browser-extension wallets. On a phone there are no extensions, so they only appear when the
    // page is open inside that wallet's own in-app browser (which injects the same API).
    const varial = Object.assign(new FreighterModule(), {
      productName: "Varial",
      productUrl: "https://varialwallet.com",
      productIcon: `${window.location.origin}/assets/wallets/varial-logo.png`,
    });
    const injected = [varial, new CheckedMetaMask(), new LobstrModule(), new RabetModule(), new HanaModule()];
    const phone = isPhone();
    const [wc, present] = await Promise.all([
      walletConnectModule(),
      phone ? Promise.all(injected.map((m) => availableWithin(m))) : Promise.resolve(injected.map(() => true)),
    ]);
    const [freighter, metamask, lobstr, rabet, hana] = injected.map((m, i) => (present[i] ? [m] : []));
    // Web wallets (xBull, Albedo) work in any browser, desktop or mobile. Phones list WalletConnect first.
    const modules = phone
      ? [...wc, ...freighter, ...metamask, ...lobstr, ...hana, ...rabet, new xBullModule(), new AlbedoModule()]
      : [...freighter, ...metamask, new AlbedoModule(), new xBullModule(), ...lobstr, ...rabet, ...hana, ...wc];
    StellarWalletsKit.init({ network: DEV_TESTNET ? Networks.TESTNET : Networks.PUBLIC, theme: SwkAppDarkTheme, modules });
    kitInstance = StellarWalletsKit;
    modulesById = new Map(modules.map((mod) => [mod.productId, mod as unknown as WalletModule]));
    return StellarWalletsKit;
  })();
  return starting;
}

/** Start the kit in the background (after page load) so the connect modal opens instantly. */
export function warmWallets(): void {
  void kit().catch(() => {});
}

/** The wallets the kit registered for this browser/device, preserving kit order and availability. */
export async function kitWalletChoices(): Promise<WalletChoice[]> {
  const k = await kit();
  const supported = await k.refreshSupportedWallets();
  const out: WalletChoice[] = [];
  for (const s of supported) {
    if (!isKitWalletId(s.id)) continue;
    const meta = WALLETS.find((w) => w.id === s.id);
    if (!meta) continue;
    out.push({
      id: s.id,
      name: meta.name,
      logo: meta.logo,
      bg: meta.bg,
      ...(meta.bleed ? { bleed: true } : {}),
      available: !!s.isAvailable,
      url: s.url || WALLET_URL[s.id],
      tagline: WALLET_TAGLINE[s.id],
    });
  }
  return out;
}

/** Connect one kit module directly (no kit authModal); the returned connection stays uncommitted until kept. */
export function startWalletConnect(
  id: KitWalletId,
  onUri?: (uri: string) => void,
  opts?: { useNativeModal?: boolean },
): WalletConnectAttempt {
  let cancelled = false;
  let activeWc: WcConnectHandle | null = null;
  const walletName = WALLETS.find((w) => w.id === id)?.name ?? "This wallet";

  const result = (async (): Promise<WalletConnection> => {
    if (cancelled) throw new Error(CONNECT_CANCELLED);
    await kit();
    if (cancelled) throw new Error(CONNECT_CANCELLED);

    if (id === "wallet_connect") {
      if (!wcInstance) throw new Error("WalletConnect isn't available right now. Try again in a moment.");
      const wc = wcInstance.connectInDialog(
        (uri) => {
          if (!cancelled) onUri?.(uri);
        },
        { useNativeModal: opts?.useNativeModal ?? isPhone() },
      );
      if (cancelled) {
        wc.cancel();
        throw new Error(CONNECT_CANCELLED);
      }
      activeWc = wc;
      const r = await wc.result;
      if (cancelled) {
        await wc.abandon();
        throw new Error(CONNECT_CANCELLED);
      }
      return {
        address: r.address,
        walletId: id,
        ...(r.peer ? { peer: r.peer } : {}),
        keep: () => wc.keep(),
        abandon: () => wc.abandon(),
      };
    }

    const mod = modulesById.get(id);
    if (!mod) throw new Error(`${walletName} isn't available.`);
    let available = false;
    try {
      available = await mod.isAvailable();
    } catch {}
    if (cancelled) throw new Error(CONNECT_CANCELLED);
    if (!available) throw new Error(`${walletName} isn't installed or available in this browser.`);
    const r = await mod.getAddress();
    if (cancelled) throw new Error(CONNECT_CANCELLED);
    const address = typeof r?.address === "string" ? r.address.trim() : "";
    if (!address) throw new Error(`${walletName} didn't share an address.`);
    return {
      address,
      walletId: id,
      keep: () => {},
      abandon: async () => {},
    };
  })();
  result.catch(() => {});

  return {
    result,
    cancel: () => {
      if (cancelled) return;
      cancelled = true;
      activeWc?.cancel();
    },
  };
}

/** Point the kit at the linked module once a connection succeeds (so kit signing/disconnect target it). */
export function kitSelectWallet(id: KitWalletId): void {
  if (!kitInstance) return;
  try {
    kitInstance.setWallet(id);
  } catch {}
}

/** Turn wallet/kit errors into clear dialog copy without misreading a plain code -1 as a cancel. */
export function walletErrorMessage(e: unknown, walletName = "The wallet"): string {
  const err = e as { code?: unknown; message?: unknown; error?: { code?: unknown; message?: unknown } } | null;
  const msg =
    typeof e === "string"
      ? e.trim()
      : [err?.error?.message, err?.message]
          .filter((v): v is string => typeof v === "string" && !!v.trim())
          .map((v) => v.trim())[0] ?? "";
  const code = err?.code ?? err?.error?.code;
  if (/does not support.*signmessage|doesn['’]t support.*signmessage|unsupported.*signmessage/i.test(msg)) {
    return `${walletName} doesn't support message signing, which Seidar needs to sign you in. Choose a wallet that supports SEP-53 sign-in.`;
  }
  if (
    code === 4001 ||
    code === "4001" ||
    /user (rejected|declined|denied|cancel)|(rejected|declined|denied|cancel) by (the )?user|request (rejected|declined|denied)|user closed/i.test(
      msg,
    )
  ) {
    return `Request declined in ${walletName}. Try again when you're ready, or choose another wallet.`;
  }
  if (/not (installed|connected|available)|isn['’]?t (installed|connected|available)|no wallet (found|installed)/i.test(msg)) {
    return `${walletName} isn't available. Install or open ${walletName}, then try again.`;
  }
  if (/walletconnect.*(not been started|isn['’]?t available)/i.test(msg)) {
    return "WalletConnect isn't ready yet. Try again in a moment.";
  }
  if (/failed to publish (custom )?payload/i.test(msg)) {
    return "Couldn't reach the WalletConnect relay. If you're on a staging/preview URL, make sure this domain is allowlisted in Reown Cloud; otherwise check your connection and try again.";
  }
  if (/unauthorized|origin not allowed/i.test(msg)) {
    const origin = typeof window !== "undefined" ? window.location.origin : APP_URL;
    return `WalletConnect blocked this domain (${origin}). Add it to Allowed Domains in your Reown Cloud dashboard, then try again.`;
  }
  if (!msg || /unhandled error from the wallet/i.test(msg)) return "The wallet couldn't complete the request. Try again.";
  return msg;
}

/** The wallet app behind each address with a live WalletConnect session (for wallets linked before peers were saved). */
export async function kitWalletConnectPeers(): Promise<Record<string, WalletPeer>> {
  const out: Record<string, WalletPeer> = {};
  try {
    await kit();
    for (const s of (await wcInstance?.getSessions()) ?? []) {
      const peer = peerOf(s);
      if (peer) for (const a of s.namespaces.stellar?.accounts ?? []) out[a.split(":")[2]] = peer;
    }
  } catch {}
  return out;
}

/** Silent address read from a wallet (no prompt). */
export async function kitGetAddress(id: KitWalletId): Promise<string | null> {
  try {
    const k = await kit();
    k.setWallet(id);
    const r = await k.getAddress();
    return r?.address ?? null;
  } catch {
    return null;
  }
}

/** WalletConnect's sign client starts asynchronously; after a reload or mobile app switch, wake the relay before signing. */
async function walletConnectReady() {
  const mod = modulesById.get("wallet_connect");
  for (let i = 0; i < 40 && mod && !(await mod.isAvailable().catch(() => false)); i++) await new Promise((r) => setTimeout(r, 250));
  if (wcInstance) await wcInstance.ensureConnected(8_000);
}

/** Thrown when a watch-only wallet is asked to sign; carries the built XDR for inspection. */
export class WatchOnlyError extends Error {
  constructor(public xdr: string) {
    super("Watch-only wallet: the transaction was built but cannot be signed.");
  }
}

/** Sign a transaction envelope on mainnet, resolving to the signed XDR. */
export async function kitSignTransaction(id: WalletKind, xdr: string, address?: string): Promise<string> {
  if (id === "watch") throw new WatchOnlyError(xdr);
  const k = await kit();
  k.setWallet(id);
  let r: unknown;
  if (id === "wallet_connect") {
    await walletConnectReady();
    const topic = await wcInstance?.topicForAddress(address);
    const run = () => k.signTransaction(xdr, { networkPassphrase: NETWORK_PASSPHRASE, address });
    r = wcInstance ? await wcInstance.trackWait(topic, run) : await run();
  } else {
    r = await k.signTransaction(xdr, { networkPassphrase: NETWORK_PASSPHRASE, address });
  }
  if (typeof r === "string" && r) return r;
  const out = (r as { signedTxXdr?: unknown } | null)?.signedTxXdr;
  if (typeof out === "string" && out) return out;
  throw new Error("Wallet returned no signed transaction.");
}

/**
 * Sign a plain message (SEP-53) for sign-in: no transaction, no fee. Resolves to the base64
 * signature. Watch-only wallets can't sign.
 */
export async function kitSignMessage(id: WalletKind, message: string, address: string): Promise<string> {
  if (id === "watch") throw new Error("A watch-only wallet can't sign in. Connect the wallet itself to save your profile.");
  await kit();
  const mod = modulesById.get(id);
  if (!mod) throw new Error("That wallet isn't available. Try reconnecting it.");
  if (typeof mod.signMessage !== "function") {
    throw { code: -3, message: `The selected module "${mod.productId}" does not support the "signMessage" method.` };
  }
  let r: unknown;
  if (id === "wallet_connect") {
    await walletConnectReady();
    const topic = await wcInstance?.topicForAddress(address);
    // Sign on the module itself instead of selecting it in the kit: cancelling or failing sign-in
    // must leave an already-connected wallet's kit state untouched.
    const run = () => mod.signMessage!(message, { networkPassphrase: NETWORK_PASSPHRASE, address });
    r = wcInstance ? await wcInstance.trackWait(topic, run) : await run();
  } else {
    r = await mod.signMessage(message, { networkPassphrase: NETWORK_PASSPHRASE, address });
  }
  const out = typeof r === "string" ? r : (r as { signedMessage?: unknown } | null)?.signedMessage;
  if (typeof out === "string" && out) return out;
  // Some wallets hand back raw bytes.
  if (out && typeof out === "object" && "length" in (out as object)) return btoa(String.fromCharCode(...Array.from(out as ArrayLike<number>)));
  throw new Error("The wallet didn't return a signature.");
}

export async function kitDisconnect(): Promise<void> {
  try {
    await (await kit()).disconnect();
  } catch {}
}
