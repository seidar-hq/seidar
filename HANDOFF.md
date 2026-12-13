# Seidar — handoff (updated 2026-11-15)

Read this whole file before touching code. It explains what Seidar is, where it came from, how
the repo and production are laid out, what was built and verified, the rules the owner holds
you to, and exactly where work stopped.

**Start with §0 (current state, 2026-11-15).** Sections 1–12 are the long-form reference; where
they disagree with §0, §0 wins.

---

## 0. Current state (2026-11-15)

### What changed since the 2026-11-13 handoff (2026-11-15)
- **Search → public profiles.** The header search (`SearchDialog`) now has a **People** section:
  usernames (case-insensitive substring), wallet prefixes, and an exact 56-char wallet (works even
  without a profile row). Results open `/profile?address=G…`, a static-export-safe public page
  (`app/profile/page.tsx`, `useSearchParams` in Suspense). `PublicProfile` renders the same
  header/tabs read-only: `ProfileTabs publicView` hides Watchlist/More, `AssetTables readOnly`
  disables row clicks, and `Transactions addresses` supports one wallet. The header shows only
  Wallet/Wallets + Positions: no Follow button, no Followers/Following counts and no DEX trades.
  `ProfileHeader` no longer takes public followers/following/actions props.
- **Owner-only Following list.** The owner's `ProfileHeader` shows a clickable **Following** stat
  (active portfolio only); it opens `FollowingDialog`, a single Fomo-style Following list with no
  Followers/Mutuals tabs and no Send. Rows show the saved picture or DiceBear default, name/@handle
  (or short address), and a `Following` pill whose tooltip is **Unfollow**; clicking a row opens
  `/profile?address=…`. The count comes from `GET /follows?address=`; rows lazily load from
  `GET /following?address=` (newest first, limit 200).
- **No follow entry point.** The public Follow button and `FollowButton.tsx` were removed. The API's
  `PUT /follow` remains but is unused by the app; existing follows can only be listed/unfollowed
  from the owner's Following modal. The DEX-trades stat was removed from both profile variants.
- **Follows API.** `services/api/src/profiles.ts`: `searchProfiles` (username + wallet prefix/exact;
  `_` is escaped for `LIKE … ESCAPE '\'` so usernames stay literal), `followCounts`, `getFollows`,
  `getFollowing`, `setFollow` (requires the follower's session; self-follow refused; returns fresh
  counts after the write). Routes in `index.ts`: `GET /profiles/search?q=`,
  `GET /follows?address=&viewer=`, `GET /following?address=`, `PUT /follow?address=` `{target}`,
  `DELETE /follow?address=&target=`. New `follows` table (`follower`, `followee`, `created_at`,
  primary key + `follows_followee_idx`) in both `db.ts` schemas.
- **Default profile pictures.** Profiles without a saved picture use DiceBear's animated Gaze style
  (`lib/avatar.ts`, 10.x, CC0). `Avatar.tsx` falls back saved picture → DiceBear → the address
  gradient; it is used by `ProfileAvatar`, the edit-profile preview, Following rows and the share
  card. The share card loads the default with `crossOrigin="anonymous"`; DiceBear CORS was verified
  and `canvas.toDataURL()` succeeds (untainted).
- **Navbar scroll-lock fix.** MUI dialogs were adding `.mui-fixed` header padding while
  `html { overflow-y: auto; }` kept the page scrollbar, shifting the right cluster left by 10px
  whenever Search/Feedback/Following opened. `globals.css` now uses `overflow-y: scroll`; MUI locks
  html, the viewport widens 1270�+'1280, and the fixed header compensates 33.25�+'43.25px. Measured x
  positions stay identical across Search, Feedback, Following and the wallet menu.
- **Wallet session gates the dashboard.** Connecting asks for the SEP-53 signature immediately.
  A live 7-day token for the active address (or a watch-only test wallet) unlocks the dashboard. If
  signing is cancelled or fails, Seidar removes that wallet from the linked list and disconnects the
  wallet kit; the header and locked cards show **Connect Wallet**, so the user starts again by
  connecting. No sign-in prompt is shown in the app.
- **Overview-chart crosshair fade.** `ZoomChart` now takes `fadeAfterCrosshair`; `PortfolioBalance`
  enables it on the Timeline. A translucent surface overlay dims the pane to the right of the
  vertical crosshair, leaving the left side, legend and price axis normal; it clears when the
  crosshair leaves. Fixed timelines refit after container resize so the first render cannot leave
  the data compressed into half the card.
- **Right action column on every profile.** `components/portfolio/PortfolioColumns.tsx` is now the
  shared portfolio grid (middle content + pinned right Swap/Send/Receive/Assets and News); both
  `Portfolio` and `PublicProfile` use it, so a searched wallet always shows the right column like
  your own portfolio. `Portfolio` was refactored onto it with no intended layout change.
- **Fomo-style share sheet.** The profile share button (own or public) opens
  `SharePortfolioDialog.tsx`: a 1080×1350 canvas card with four tabs — Portfolio (net worth, 24h,
  chart), Top Holdings, Top Trade (best `edgeNow` from `/activity` via `useWalletPnl`, lazy-loaded
  on first open), Top Thesis (largest holding) — plus **Save image**, **Copy image**, **Save video**
  (3.2 s WebM/MP4 via `MediaRecorder`), copy link, X / Instagram / Telegram. Card text is real
  Public Sans (canvas, not SVG) and uses the app palette. The video frame loop is a timer, not
  `requestAnimationFrame`, so a background tab can't hang the export.
- **Verified 2026-11-15 (final pass):** app `npx tsc --noEmit` + `npx next lint --dir src` clean;
  API `npx tsc --noEmit -p .` clean. Browser: own profile showed Following 0 after cleanup and a
  two-row Following modal with DiceBear avatars/left-aligned rows; public profile had no
  Follow/Followers/Following/DEX text or buttons; Search and Feedback kept header buttons at
  x=805.03125/854.03125/903.03125/952.03125/1092.03125; share-card canvas exported untainted
  (`toDataURL`, ~1.1 MB). Test follows were deleted and screenshots removed.
  Copy link/image couldn't be exercised from the interceptor (synthetic clicks aren't trusted
  gestures, so the Clipboard API rejects); they use the same `navigator.clipboard` path as the
  existing copy buttons. Unfollow needs a signing wallet; the watch-only test wallet could not
  complete it end-to-end.
- **Known unrelated failure:** `services/api/test/automation.test.ts` "refuses another wallet, and a
  second automation on the same rules" still fails (the implementation returns ok on same-plan
  replay; the test expects `/already run an automation/`). Not caused by the profile work.

### What changed since the 2026-10-31 handoff
- **Home is gone** (removed 2026-11-13, commit `0a55fb6`). `/` is the Portfolio, always. The
  `NEXT_PUBLIC_ENABLE_HOME` flag no longer exists. The shared market data Home used
  (`useMarketAssets`, `assetHref`, `compactUsd`, categories…) lives in `components/market/marketData.tsx`.
  The API's `/market/*` routes stay (the token page, Tokens tab, feed and Explore read them).
- **Token page** (`/asset?asset=CODE:ISSUER|XLM|C…`, `components/asset/*`) is its own page and is no
  longer behind a flag: it **ships with the next app deploy**. Three columns: left = token + watchlist
  star, about/links, buys/sells/volume/traders by window (`useTrades.ts`, Horizon trades), details;
  centre = price, chart (`PriceChart.tsx`, 1H–1Y), buy pressure, Swaps / Earn / Your holding / Thesis;
  right = Buy/Sell (`AssetTrade.tsx`, market orders only) and news. No nav item lights up on it.
- **Token names link to the token page** everywhere it's reasonable (`components/common/TokenName.tsx`:
  faint underline on hover, Ctrl/⌘/middle-click opens a tab; navigates by itself so it can sit inside
  rows that are already links; a bare symbol is resolved through the market list, unknown stays text).
  Used by `TokenComponent linked`, portfolio tables, pool trades, history, and (uncommitted) the lending
  index, Tokens tab and feed.
- **Wallet sign-in + profiles + token watchlist** (commit `7cacf45`, API): `GET /auth/challenge`,
  `POST /auth/verify` (SEP-53 signed message → 7-day bearer session, `auth.ts`, portable SQL),
  `GET /profiles`, `GET /profile/available`, `PUT /profile`, `GET|PUT /watchlist` (`profiles.ts`).
  Tables `auth_nonces`, `auth_sessions`, `profiles`, `token_watchlist` (both schemas in `db.ts`).
  App: `lib/session.ts` (`ensureSession`, `authJson`), `lib/tokenWatchlist.ts` (stars kept in
  localStorage and synced to the wallet when a session exists), `kitSignMessage` in `lib/wallets.ts`.
  **Deploy the API before (or with) the app**, or the token page's star can't save to the wallet
  (it still works locally).
- **Explore** (`/explore`) has its own flag `NEXT_PUBLIC_ENABLE_EXPLORE`: 1 in `.env.development`,
  0 in `.env.production`. Its nav item follows the flag.
- **Automations are back in scope** (owner, 2026-11-03 / 2026-11-12) — on Seidar's **own** contracts,
  not Privy. See "Uncommitted work" below and memory note `automation-coming-back`.
- **API, committed and deployed before this handoff:** realised fee APY for Soroswap, Phoenix and
  Sushi V3 pools (`pool-apy.ts`); swap price impact measured against the market, not our fees; XOXNO
  swap aggregator next to Soroswap's (best net quote); Stellar Index replaces Stellar Expert where
  Stellar Expert went 402; Lumen Loop news; vault depositors/history.

### Commits in this session (local, NOT pushed, NOT deployed)
- `7cacf45` api: wallet sign-in, profiles and token watchlist
- `0a55fb6` app: token page of its own, token names link to it, Home removed
- (this handoff update)
- **2026-11-15 work (search, public profiles, owner-only Following, DiceBear defaults, right
  column, share sheet, navbar scroll fix) is uncommitted; no new commits were made.**

*(Policy updated 2026-12-04: always commit completed work and push to `origin/main`, but do **not** deploy live to Cloudflare Pages/Workers or mainnet until the owner explicitly says we are ready.)*

### Uncommitted work in the tree (each awaiting the owner)
1. **Portfolio redesign** (`components/portfolio/*`): the action card (Swap / Send / Receive + **Tokens**
   + **Feed** tabs, `SwapWidget extraTabs`) on the left, the profile on the right: `ProfileHeader`
   (avatar, name with an **Edit** pill → `EditProfileDialog`, address, stats, portfolio switcher),
   `ProfileTabs` (Overview live; Positions / PnL / Activity / Transfer / Watchlist / More = "coming
   soon"), `PortfolioBalance` with net worth + 24h move as its header, `TokensList` (category chips incl.
   Currencies and Watchlist, hover detail card), `feed/Feed.tsx` + `useFeed.ts` (Latest / Top / Watching;
   Aquarius swaps, whale trades, busy pools, 24h moves, news; ranked significance × freshness). Also
   `lib/profile.ts`, `WalletContext` signs in right after connect (`signInWallet`; owner asked for the
   signature at connect, not at first save) and keeps the dashboard locked until a live session exists
   (`signedIn`), sliding pill in `common/Tabs.tsx`, `SwapWidget` tweaks.
   `next.config.ts` has a dev-only `/live-api` rewrite to preview against production data.
2. **Lend & Borrow pool-first index** (`earn/LendBorrow.tsx`, `RowAction small`, `TopList action` in
   `EarnUI.tsx`): memory `lending-index-redesign`. Owner said "leave that one for now".
3. **Automations port** (dev-only, inert in production): `contracts/automation/*` (account, guard,
   strategy, receiver, router, iface; fork suite `fork/tests/automation`), audit log appended to
   `contracts/AUDIT.md` (A1–A10, incl. two criticals that worked against real_seidar's code, now fixed
   and tested), `contracts/automation/SECURITY.md`, `contracts/scripts/deploy-automation.mjs`; API
   `automation.ts`, `automation-rules.ts`, `smart-account-tx.ts`, `keeper*.ts` (separate process,
   `npm run keeper`), `/automation/*` routes, automation tables in `db.ts`, `invokeFor` accepting C…
   callers only while automations are live; app `/automations` (`components/automations/*`,
   `lib/automation.ts`, flag `NEXT_PUBLIC_ENABLE_AUTOMATIONS=0` everywhere), dev testnet mode
   (`DEV_TESTNET` in `lib/wallets.ts`, `lib/tx.ts`, `TxDialog`). The owner stopped the audit mid-way
   on 2026-11-12 (token budget); **not deployed to mainnet, not externally audited.** Testnet
   addresses in `contracts/automation/networks.json`.
4. Small leftovers: Explore ticker eases to a stop on hover (`explore/Ticker.tsx`), `FIAT` export in
   `explore/AssetPanels.tsx` (used by the Tokens tab), `SwapLockedWidget` nowrap.
5. Root `package.json` has a corepack `packageManager` line again — **revert it before any commit**
   that touches that file (rule 7).
6. **Search, public profiles, owner-only Following, DiceBear defaults and the share sheet**
   (2026-11-15): `app/profile/page.tsx`, `components/portfolio/PublicProfile.tsx`,
   `ProfileHeader.tsx`, `FollowingDialog.tsx`, `Avatar.tsx`, `PortfolioColumns.tsx`,
   `SharePortfolioDialog.tsx`, `lib/avatar.ts`, `lib/follows.ts`, `SearchDialog.tsx` People,
   `AssetTables.tsx` `readOnly`, `Transactions.tsx` `addresses`; API `profiles.ts` search/follows
   incl. `getFollowing`, `index.ts` routes and `db.ts` `follows` table; `globals.css` navbar
   scroll-lock fix. `FollowButton.tsx` was deleted. Details and verification in §0.
7. **Zap contract pool rules + pool zap wiring (in progress, 2026-12-12).** `contracts/zap`
   (`SeidarZap`) now also has `zap_pool_deposit` / `zap_pool_withdraw`: swap then a generic
   `PoolCall` (pool contract + function + args + pre-authorized `PoolPull` transfers bounded per
   token to what the call brought in), refunds of swap input/output the pool did not take, and an
   optional LP-share sweep to the user (`share_token`, `min_shares`). `cargo test -p seidar-zap`
   21/21. Build: `stellar contract build --package seidar-zap` (plain `cargo build` refuses;
   needs stellar-cli). Testnet deploy 2026-12-12: `node contracts/scripts/deploy-zap.mjs testnet`
   → `CDKWZSZJZ4FNWH5PHNLHR3AQFMJLX3PTS2FVWLGPCYKWLXL5R4XRQQN5` (verified live: Expired with a
   stale deadline, BadArgs with `swap_in = 0`). **Not on mainnet. The owner will run deep audits
   first (contracts/zap perps, vault and pool functions) and then wants the UI/API wired
   completely.** What remains:
   - API: `/dex/cl/build` (`cl_deposit`) and `/dex/liquidity/build` (`deposit`) accept a zap mode
     (single `token` + `amount`, plus the swap quote sent by the app) and build **one** transaction
     calling `zap_pool_deposit(user, token_in, amount_in, token_out, SwapCall, min_out, PoolCall,
     share_token, min_shares, deadline)`; withdraw builds `zap_pool_withdraw(PoolCall paying out
     to the zap, swap_token, swap_in, token_out, SwapCall, min_out, deadline)`. The inner swap and
     pool ops are already built by `dex-liquidity.ts` / `aqua-cl.ts` / `sushi-cl.ts` / `swap.ts`:
     decompose a built op into (contract address, fn name, args ScVals) and embed them as the
     zap's `SwapCall` / `PoolCall`. Configure `ZAP_CONTRACT` on the API.
   - App `PoolActionPanel.tsx`: the pay / withdraw token picker lists ALL wallet tokens
     (`TokenSelectDialog`), not just the pool legs; live quote (`useSwapQuote`) between the chosen
     token and the relevant pool leg; submit goes through the zap build. Configure
     `NEXT_PUBLIC_ZAP_CONTRACT`.
   - **Requirement from the owner: pools must be ONE transaction through the contract** - do NOT
     copy the vault panel's two-transaction (swap tx, then deposit tx) pattern.
   - Until it is wired, the picker stays limited to the pool's own tokens so there are no
     dead-end choices.

### Product direction (owner, 2026-11-11/12)
Stay an aggregator, add quiet protection for leveraged positions (automations), and give the app life:
a meaningful feed (not noise), token watchlist, public profiles with an owner-only Following list
(2026-11-15; the public follow/follower UI was removed at the owner's request), a profile per wallet.
Reference products looked at: fomo, Jupiter (portfolio/profile layout), folio.market.
Tokenised stocks: Soroswap's app lists them via SODAX; a message to the Soroswap team about routing them
through the aggregator was drafted. Bridge stays on Allbridge.

---

## 1. What Seidar is

**Seidar is a non-custodial DeFi workspace for Stellar mainnet only.** One app to see and act on
everything a user holds across Stellar protocols:

- **Dashboard**: total value, balance timeline, allocation, best/worst performers, and tables of
  Assets / Supplied / Borrowed / Vaults / Perps across every wallet in a *portfolio*.
- **Trade**: Swap (Soroswap aggregator over Soroswap, Aquarius, Phoenix, Sushi, Stellar DEX), Send /
  Receive, and **Perps** on **Zenex** (the only perps venue on Stellar).
- **Earn**: Lend & Borrow (**Blend**, **XOXNO**), Pools (Soroswap, Aquarius, Phoenix, Sushi incl.
  concentrated ranges), Vaults (**DeFindex**, **Upshift**, **Sentora**).
- **Bridge**: into Stellar only, via **Allbridge Core over NEAR Intents** (10 source chains →
  USDC or XLM on Stellar).
- **History**: decoded transactions across the portfolio's wallets, CSV export.
- **Settings**: named portfolios and linked wallets.

The wallet signs every transaction; Seidar builds and simulates them. Automation, smart accounts
and the keeper were removed at the rewrite (see §2); since 2026-11-03 they are coming back on Seidar's
own audited contracts, dev-only until deployed (§0).

Live:
- `https://seidar.xyz` — marketing site (apps/web)
- `https://app.seidar.xyz` — the app (apps/app)
- `https://docs.seidar.xyz` — docs (apps/docs)
- `https://api.seidar.xyz` — API (services/api, a Cloudflare Worker)

---

## 2. The three codebases you must know about

| Path | What it is | Rule |
|---|---|---|
| `C:\Users\Admin\Code\seidar` | **This repo.** GitHub `seidar-hq/seidar`, branch `main`. The product. | Work here. |
| `C:\Users\Admin\Code\real_seidar` | **The old Seidar** ("DeFi Saver for Stellar"): aggregation **plus** automation (OpenZeppelin smart accounts, on-chain guard policy, keeper), Soroban contracts, MCP. ~240 commits. | **Read-only. Never modify.** It is the logic reference. |
| `C:\Users\Admin\Code\pitchsite\cropr-mirror` | A static mirror of **Cropr** (a multichain EVM portfolio app). Compiled bundles in `assets/`, per-route HTML + PNG snapshots in `snapshots/` (dashboard, trade-swap, perps, earn_*, bridge, transactions, settings, wallets, asset…), text dump in `snapshots/_text-summary.txt`. Serve with `node serve.mjs` → `http://localhost:8099`. | **Design reference only.** Never ship the word "Cropr". |

**The project in one sentence:** the new Seidar is Cropr's UI/UX, rebuilt for Stellar only,
powered by the protocol machinery ported from real_seidar, minus real_seidar's automation.

The owner's original brief (kept locally in `apps/app/work.md`, git-ignored) said:
strip automations and smart accounts; keep aggregation and protocol interaction; Stellar Wallets
Kit for wallets; portfolios; swap via Soroswap aggregator with multi-select DEXs; Zenex perps;
Earn = Lend & Borrow / Pools / Vaults (add Sentora, and Templar — see §9); a Stellar bridge;
history; backend separated from the frontend like real_seidar.

### What to take from real_seidar
- API modules were ported nearly verbatim: `rpc.ts` (RPC fallback, 429 rotation, `buildInvoke`,
  `submitAndWait`), `pools.ts`, `lend-markets.ts`, `lending.ts` (Blend + XOXNO builders),
  `dex-liquidity.ts`, `defindex-catalog.ts`, `positions.ts`, `xoxno-position.ts`, prices, swap.
- Its `HANDOFF.md`, `AGENTS.md`, and `contracts/SECURITY.md` explain protocol semantics
  (XOXNO "account" = position NFT with an id; Blend isolated pools; etc.).
- Do **not** bring back: `automation*.ts`, `keeper*.ts`, `smart-account-tx.ts`, contracts, guard,
  the automation SDK, MCP, `/automate` pages.

### What to take from the Cropr mirror
- Layout, spacing, card styles, tables, modals, empty/locked states, charts, header, docs look.
- Snapshots are the spec. When the owner says "make it like Cropr", open the matching
  `snapshots/<route>.png` and the compiled CSS/JS in `assets/`.
- Replace every EVM concept with Stellar: chains → none (Stellar only), EVM wallets → Stellar
  wallets, Uniswap/Aave/etc. → Soroswap/Blend/etc.

---

## 3. Owner rules (non-negotiable)

1. **Always commit completed work and push it to `origin/main`; never deploy live until the owner explicitly says we are ready** (updated 2026-12-04).
   Do not run `wrangler deploy`, `wrangler pages deploy`, or mainnet contract deploys unless the owner asks to deploy. Message style: `area: summary`.
2. **No "Cropr" text anywhere.** Everything is Seidar.
3. **Stellar mainnet only. Dark theme only.** No chain pickers, no theme toggle, no testnet UI.
4. **Give straight answers** when something isn't done or doesn't work. Report gaps as
   prominently as successes.
5. **Never commit secrets.** Ignored: `.env*.local`, `services/api/.dev.vars`,
   `services/api/.cache/`, `apps/app/work.md`, `.wrangler/`.
6. **Don't modify `real_seidar`.**
7. If a corepack `packageManager` line appears in the root `package.json`, revert it before committing.
8. **Don't work around the permission checker.** It has blocked: killing processes Claude didn't
   start; installing the Zenex SDK (git dependency — contract calls were hand-written instead);
   changing the `app.seidar.xyz` domain until the owner explicitly granted it.
9. Live data only — no mocks. No dead-end buttons: an action either executes or says why it can't.

---

## 4. Repo layout

```
apps/
  app/    Next.js 15 static export (MUI 7, Recharts, lightweight-charts, Stellar Wallets Kit). Port 3001.
  web/    Next.js 15 static export marketing site (MUI 7, framer-motion). Port 3003 (3000 is taken by WSL).
  analytics/ Next.js static export for analytics.seidar.xyz (public aggregate stats + admin adjustments;
          reads `/analytics/summary`, `/analytics/admin/adjustments` on the API; dev port 3014).
  docs/   Docusaurus 3.10.2. Content in docs/, sidebars.ts, src/css/custom.css.
packages/
  cache/          @seidar/cache — read-through cache, single-flight, SWR; Redis / in-memory / pluggable driver.
  positions-sdk/  read lens over lending positions.
  tokens/         asset registry (well-known Stellar contract addresses).
  vaults/         vault row math (normalisation, APY from share price, sorting).
services/
  api/    Hono API. Node (src/server.ts, tsx watch, port 3002) or Cloudflare Worker (src/worker.ts).
docker-compose.yml  local Postgres :5434 and Redis :6380
```

### apps/app (the product UI)
- Routes (`src/app`): `/` and `/portfolio` = **Portfolio** (`components/portfolio/*`; `/dashboard`
  redirects there), `/profile?address=G…` (public read-only wallet profile; static export),
  `/asset?asset=CODE:ISSUER|XLM` (token page, linked from every token name),
  `/explore` (dev-only flag), `/discover` (off), `/automations` (off), `/trade-swap/dex` (`?buy=CODE:ISSUER` preselects the token to buy),
  `/trade-swap/perps`, `/earn/lending&borrow[/view]`, `/earn/pools[/view]`, `/earn/vaults[/view]`, `/bridge`,
  `/transactions`, `/settings`, `/wallets`.
  Detail pages read their target from the URL (`?address=…`) and are wrapped in `<Suspense>`
  (required for static export with `useSearchParams`).
- **API access only through `src/lib/api.ts`** (`apiFetch` / `apiJson`): `/api/x` → `${API base}/x`
  (default `http://localhost:3002`). The app has no server code except `functions/api/news.ts`
  (a Cloudflare Pages Function for the dashboard news feed) and `functions/_middleware.ts` (sends a
  route's `.txt` data file opened as a page back to the page).
  - **API failover (2026-10-31):** production has two addresses for the same Worker:
    `NEXT_PUBLIC_API_URL=https://api.seidar.xyz` and `NEXT_PUBLIC_API_FALLBACK_URL=https://seidar-api.seidar-frontend.workers.dev`
    (a different Cloudflare zone, different edge IPs). On first use the app probes `/health` on both
    (api.seidar.xyz gets a 0.5 s head start) and uses the first that answers; a GET with no response
    after 6 s re-probes and, if the other address wins, races the request there too. `apiBase()` gives
    the current address for URLs built outside `apiFetch` (token logos in `lib/tokens.ts`). Non-GET
    calls are never duplicated. Why: see §9 item 2 (phones on the owner's carrier can't reach some
    Cloudflare edge IPs). Tested: unreachable primary → data in ~2 s via workers.dev.
  - **Service worker `public/sw.js` (v3), registered in `AppShell` (production only):** pages are
    network-first with a 6 s timeout, then the cached copy (only `text/html` is cached, keyed by URL);
    with neither, a self-retrying "Can't reach Seidar right now" page instead of the browser's
    ERR_FAILED. `/_next/static/*` cache-first, images/fonts stale-while-revalidate; API origins are
    never touched. A navigation to `/<route>.txt` is redirected to the page inside the worker (the Pages
    middleware can't see a page visit once a service worker re-fetches it). **Every cache step is
    best-effort (`.catch`) — never let a cache error fail a request**: v1 called `event.waitUntil`
    after an `await`, which threw and failed every script (pages stuck on skeletons), and its page
    fetch passed raw `.txt` data through. Bump `VERSION` to wipe old caches. Headless Chrome's Cache
    Storage is broken on the dev machine ("Entry already exists" on an empty cache): test the worker
    in the real Chrome via interceptor against `npx serve@14 out -l 3005` (stop the server to test
    offline; CDP offline emulation doesn't apply to the worker's own fetches).
- Key modules:
  - `wallet/WalletContext.tsx` — wallets, portfolios (`createPortfolio`, `setActivePortfolio`),
    active wallet, and the per-address session state (`signedIn`); everything persisted in
    localStorage. A cancelled or failed signature removes that wallet and disconnects the kit, so
    reconnecting starts from the wallet picker. Re-linking a wallet never moves it between
    portfolios. Watch-only wallets exist for testing only (`?watch=G…` or `window.seidar.watch`),
    treated as signed in for local testing, and are disabled in production builds unless
    `NEXT_PUBLIC_ENABLE_WATCH=1`.
  - `lib/wallets.ts` — Stellar Wallets Kit modules: Freighter, Albedo, xBull, LOBSTR, Rabet, HANA, plus the kit's
    **WalletConnect** module (phone wallets: Freighter / LOBSTR / Scopuly mobile; auto-connect inside Freighter
    mobile's in-app browser). WalletConnect loads lazily and only when `NEXT_PUBLIC_WC_PROJECT_ID` is set; the kit
    is warmed 1.5 s after load and waits for WalletConnect's client, otherwise the modal lists it as "Install".
    On phones, extension wallets are listed only inside their own in-app browser (no dead-end install links).
  - `lib/useShared.ts` — shared fetch/cache hooks with localStorage mirrors (`PERSIST`) for instant revisits.
  - `lib/tx.ts`, `components/tx/useTxRunner.ts`, `TxDialog.tsx` — build → sign → submit flow.
  - `lib/tokens.ts`, `components/common/TokenLogo.tsx` — token icon resolution.
  - `portfolio/usePortfolio.ts`, `useSeries.ts` — portfolio aggregation and chart series.
  - *(Removed 2026-11-13 — Home no longer exists; the market data notes below still apply to
    `components/market/marketData.tsx` and `services/api/src/market.ts`.)* `components/home/*` was **Home** (market overview, public): NetworkHero (DefiLlama Stellar TVL + chart),
    PortfolioCard, MarketKpis, Leaderboards (reuses Earn `TopList`), AssetsTable (category chips, search, sparklines,
    Swap → `?buy=`), ActivityChart (Stellar Index daily throughput: transactions, operations, Soroban contract events), Protocols (DefiLlama, links to our Earn
    pages or out); hooks in `marketData.tsx`. Data from `services/api/src/market.ts`: **categories come from
    `REGISTRY` (verified issuers, home domains checked 2026-10-30)** — codes are not unique and look-alikes
    abound (USDC, BTC, SOL, SHX…), so add new RWA/stable/yield tokens there by issuer; unregistered assets
    only show as "Other" with Stellar Expert rating ≥ 7.2, a home domain and a price. BENJI has no DEX price:
    priced at its $1 NAV. XLM market cap comes from CoinGecko (Stellar Expert supply = total). Market cap of
    other assets = issued supply × price (can overstate, e.g. SHX). Stellar Expert `volume7d` is USD × 1e7.
  - Home layout = Portfolio's two-column grid (`minmax(12.5rem,1fr) 27.375rem`): market on the left; Your
    portfolio, Protocols, News on the right. **Markets** card (`Markets.tsx`): watchlist + `CompareChart`
    (up to 3 compared assets, Price = each on its own hidden scale with every price tag on the right /
    % change = shared axis). All Home/asset charts use
    `components/common/ZoomChart.tsx` (Lightweight Charts: drag either axis to stretch/compress, wheel/drag
    to zoom/pan, double-click or reset button to fit; `fitKey` refits on period change, otherwise the user's
    zoom survives data refreshes). Soroban-only tokens (`SOROBAN` in `market.ts`: Centrifuge deJTRSY/deJAAA)
    are priced from XOXNO's oracle with supply from `total_supply`; holders/volume not published.
    BENJI's logo (`public/tokens/benji.png`) is Franklin Templeton's portrait mark cropped from the official
    logo; Franklin publishes no token image. Canvas charts don't show in interceptor screenshots of a
    background tab: verify with headless Chrome over CDP (`--remote-debugging-port`, Page.captureScreenshot).
  - `components/asset/Asset.tsx` — asset page (Cropr layout, live): price chart, stats, Your holding,
    Earn with it (lend markets / pools / vaults that take the asset).
  - `components/portfolio/*` (was `components/dashboard/`) — Portfolio: PortfolioBalance (Timeline/Allocation/Performer), AssetTables,
    PerpsPositions (incl. TP/SL), News, locked states.
  - **Public profiles / owner Following / share (2026-11-15):** `app/profile/page.tsx`,
    `PublicProfile.tsx`, `ProfileHeader.tsx` (public read-only variant), `FollowingDialog.tsx`
    (owner-only list/unfollow), `Avatar.tsx` + `lib/avatar.ts` (DiceBear fallback), `ProfileTabs.tsx`
    (`publicView`), `lib/follows.ts`, `PortfolioColumns.tsx` (shared grid + pinned right action
    column) and `SharePortfolioDialog.tsx` (canvas card, image/video/link export). `SearchDialog.tsx`
    has the People section. `FollowButton.tsx` was removed.
  - `components/swap/SwapWidget.tsx` — Swap / Send / Receive tabs; DEX multi-select with logos;
    MAX keeps 2 XLM; slippage 0.1/0.5/1/custom; button label "EXCHANGE".
  - `components/trade/perps/*` — `usePerps.ts` (data hooks, `positionExits()` for TP/SL),
    `PerpsChart.tsx` (header stats + **TradingView Lightweight Charts fed with Zenex's own
    oracle candles**), `OrderEntry.tsx` (Market/Limit/Stop, margin/size/leverage linked, TP/SL,
    expiry), `PerpsAccount.tsx` (account card, claimable credit, Positions/Open Orders/Order
    History/Trades/Closed, position dialog).
  - `components/earn/*` — `EarnUI.tsx`, `ActionCard.tsx`, `LendBorrow.tsx`/`LendMarket.tsx`
    (+`lendData.ts`), `Pools.tsx`/`PoolPage.tsx`/`PoolRange.tsx` (+`poolData.ts`),
    `Vaults.tsx`/`VaultDetail.tsx` (+`vaultData.ts`).
    - **LendMarket "My Position" after values:** typing an amount in Supply / Borrow / Withdraw / Repay /
      Leverage (open) or choosing a Close fraction shows "→ new value" (brand blue; red when health < 1.1
      or net APY < 0) under My Supply, Borrowed (switches to "Borrowed <debt token>" on Leverage),
      Health Factor and Net APY. Blend health after = (effCollateralUsd + Δcoll × c_factor) /
      (effDebtUsd + Δdebt / l_factor) from `/positions` `blendPools[pool]` (older API: derived from health
      + borrow capacity); XOXNO health after only for Leverage (new account). Leverage values marked "≈".
      The details under the form keep only rates/limits/slippage/transactions.
    - **Net APY (always on the card):** Σ supplyUsd×supplyApy − Σ borrowUsd×borrowApy over the pool's legs
      (or the XOXNO hub), ÷ (supplied − borrowed), i.e. Aave-style on net value; BLND emissions not
      included ("before BLND"). Blend SDK's own `netApy` divides by total supplied — not used.
    - **Collateral figure** is Yes / "No (lent only)" / —; the owner wants it to show the collateral
      amount ("50 XLM of 150") later.
    - **Phone layout (below 75rem, where those pages stack):** `ActionCard` leaves the page and becomes a
      fixed bottom dock (one icon button per tab, like backyard.finance) spanning the page content
      (left/right 2.25rem phones, 2.5rem sm+), solid stat-card shade (grey.400 tint over surfaceBg.section,
      opaque), fully round ends. A button opens a `SwipeableDrawer` bottom sheet with the card on that tab;
      the sheet closes on submit so TxDialog is on top. `sheetOnly` sx shows content only in the sheet
      (LendMarket repeats "now → after" rows there). Body gets 6rem bottom padding while docked. Used by
      LendMarket and VaultDetail (Pools don't use ActionCard).
  - `components/bridge/*`, `components/transactions/*`, `components/settings/*`,
    `components/layout/*` (Header with page search, Docs button, notifications bell, portfolio
    pill, wallet).
- Theme: `src/theme/*` (palette tokens like `surfaceBg.*`, `overlay.white08`, `sidebar.*`, `green.main`).
- Locked-state illustrations in `public/assets/*Locked.*` were EVM-themed from Cropr and have been
  redrawn with Stellar logos (see §7). Protocol logos in `public/protocols`, tokens in `public/tokens`,
  wallets in `public/assets/wallets`.

### services/api (the backend)
- `src/index.ts` — the Hono app: CORS (`CORS_ORIGINS`), per-IP rate limit, network scoping, all
  routes. Exported `startWarmers()` (Node setInterval loops) and `runWarmersOnce(at)` (Worker cron).
- Routes (all JSON): `/health`, `/prices[/chart|/changes|/history]`, `/balances`, `/balance`,
  `/positions`, `/portfolio/history`, `/pools`, `/lend/markets`, `/lending/build|claim|borrow-capacity|xoxno/*`,
  `/blend/build`, `/dex/pools|positions|position|pool/history|pool/trades|cl/*|aqua/pool|liquidity/build`,
  `/vaults[/detail|/positions|/build|/snapshots|/watches]`, `/swap/quote|build|send|tokens`, `/tx/send`,
  `/bridge/routes|quote|deposit|submit`, `/zenex/market|candles|trades|account|build`,
  `/activity`, `/history`, `/notifications`, `/profiles/search`, `/follows`, `/following`, `/follow`,
  `/tokens/icons`, `/token/logo`, `/icon`, `/fees`, `/feedback`,
  `/analytics/summary|ping|admin/adjustments`, `/agent/chat`, `/market/assets|overview` (Home; `market.ts`).
- Notable modules: `rpc.ts`, `prices.ts` (SWR spot prices, 6h retain), `price-chart.ts`,
  `positions.ts`, `pools.ts`, `lend-markets.ts`, `lending.ts` (`XOXNO_ERRORS` map), `blend.ts`
  (`buildBlendClaim`), `dex*.ts`, `sushi-cl.ts`, `aqua-cl.ts`, `pool-activity.ts`, `vaults.ts`
  (Upshift registry + builders), `vaults-list.ts` (aggregated rows; Merkl APRs), `defindex-catalog.ts`,
  `sentora.ts`, `zenex.ts`, `bridge.ts`, `swap.ts`/`swap-route.ts`, `activity.ts`/`history.ts`,
  `notifications.ts`, `db.ts`.
- **Database (`db.ts`)**: one `query()` interface over Postgres (`pg`, local Node via
  `DATABASE_URL`) **or** Cloudflare D1 (`useD1(binding)` in the Worker). SQL is written once in a
  portable subset: `$n` placeholders (rewritten to `?n` for D1), timestamps as ISO strings computed
  in JS (`isoAgo(ms)`), `IN (…)` lists via `inList()` instead of `ANY()`, no casts/`DISTINCT ON`/
  `INTERVAL`. D1 schema = `SQLITE_SCHEMA` in `db.ts`; Postgres schema = `runSchema()`. Keep both in sync.
- **Cache (`@seidar/cache`)**: `withCache(key, ttl, loader, {swr})`, `cacheGet/Set`, single-flight.
  Drivers: Redis (`REDIS_URL`), in-memory (+ `CACHE_FILE` persistence in dev), or a pluggable driver
  via `setCacheDriver()`. Background SWR refreshes are tracked; Workers drain them with
  `drainBackground()` inside `ctx.waitUntil`.
- **Worker entry (`src/worker.ts`)**: imports `worker-compat.ts` first (strips `fetch`/`Request`
  `cache` modes workerd rejects — axios sends `cache: "default"`, which broke Allbridge and Aquarius),
  binds the cache driver (Cache API first tier → KV second tier; KV written only when a value
  changes or every 10 min; fast-changing keys `prices:spot:`, `zenex:*` ticks, `dextrades:` never
  go to KV), binds D1, and runs `runWarmersOnce` on the minute cron (prices; charts every 2 min;
  DEX pools incl. Aquarius every 5 min; vaults / Blend / XOXNO / lend markets every 5 min).
- Tests: `npm test --workspace @seidar/api` was **35/35** at the 2026-11-13 handoff; as of 2026-11-15
  the automation assertion in §0 fails (known, unrelated to profiles/follows). `npm test --workspace
  @seidar/cache` → **7/7**.

### ⚠️ Workers runtime rule: never share a pending promise across requests without an expiry
On Workers a promise belongs to the request that started it. When that request ends (client gone, or
its `waitUntil` cut off **30 s** after the response) the runtime cancels its I/O and the promise
**never settles**. Any other request awaiting it hangs until its own client gives up, and a module-level
flag/slot/memo set by it is never reset. This caused the 2026-10-30 incident (§7). Every shared
promise or "in progress" marker therefore carries a timestamp and expires:
- `@seidar/cache` single-flight (`withCache`, exported `singleFlight`): flights expire after
  `setFlightMaxMs` (Worker: 25 s; Node default 5 min); joiners stop waiting then and load themselves.
- `drainBackground(mark)`: each request/cron drains only background work started after its
  `backgroundMark()`, never another request's (possibly dead) work.
- `rpc.ts` gate: slots expire after 45 s, nobody waits more than 4 s for a slot, each RPC attempt
  has a 20 s deadline (then the next endpoint).
- `boundedScan` (positions / vault positions): the scan runs on `runInBackground`; a scan older than
  50 s is replaced. `db.ts` `ensureSchema` retries an attempt still pending after 15 s.
  `prices.ts` refresh marks and `token-icons.ts` `fill` expire too.
- Background work after a response must go through `runInBackground` (a bare `void p` is cancelled).
New code with a module-level `Map<string, Promise>`, a boolean "busy" flag or a memoised promise must follow this.

### Reading production logs
Wrangler's OAuth token has no observability scope (only live `wrangler tail`). Stored Worker logs
(Observability, `[observability] enabled`) are read through the dashboard: open
`dash.cloudflare.com/<account>/workers/services/view/seidar-api/production/observability/events` in the
interceptor browser and POST `/api/v4/accounts/<account>/workers/observability/telemetry/query` from the
page with `eval --main` (the dashboard's own fetch adds the auth headers; adding `x-atok` /
`x-cross-site-security` yourself gets a WAF 403). Filter keys: `$metadata.service`, `$metadata.level`,
`$workers.event.response.status`, `$workers.eventType`. Note `wallTimeMs` includes `waitUntil` time.
Background noise: bots probe `/.env`, `/phpinfo.php` etc. (all 404, harmless).

**Pages / zone traffic** (app.seidar.xyz is not in Worker logs): from the same dashboard tab, get the zone
id with `fetch("/api/v4/zones?name=seidar.xyz")`, then POST `/api/v4/graphql` with
`httpRequestsAdaptiveGroups(filter: { datetime_geq, datetime_leq, clientRequestHTTPHost: "app.seidar.xyz",
clientCountryName: "NG" })` and dimensions `datetimeMinute edgeResponseStatus clientRequestPath
userAgentBrowser userAgent clientRequestHTTPProtocol requestSource edgeResponseContentTypeName`
(`clientAsn` is not allowed on this plan; limit ≤ 300 rows per query, so page by time). Worker events also
carry `$workers.event.request.cf.asOrganization` / `country` and the user agent — the owner's phone and
laptop show as `ENTERPRISE-BENIN`, NG. The 504s with `requestSource: earlyHintsCache` / UA
"nginx-ssl early hints" next to every page load are Cloudflare's own Early Hints lookups: ignore them.

---

## 5. Production (Cloudflare account `7e98bc4bfd2c05a039ac47395702d2db`)

| Host | Cloudflare resource | Deploy |
|---|---|---|
| `seidar.xyz`, `www.seidar.xyz` | Pages `seidar-web` | `cd apps/web && npm run build`, then `npx wrangler pages deploy apps/web/out --project-name seidar-web --branch main` |
| `docs.seidar.xyz` | Pages `seidar-docs` | `cd apps/docs && npm run build`, then `npx wrangler pages deploy apps/docs/build --project-name seidar-docs --branch main` |
| `app.seidar.xyz` | Pages `seidar-app` (+ `functions/`) | `cd apps/app && npm run build && npx wrangler pages deploy out --project-name seidar-app --branch main` (run from `apps/app` so `functions/` is included) |
| `analytics.seidar.xyz` | Pages `seidar-analytics` (static; reads `api.seidar.xyz/analytics/summary` directly, CORS-allowed) | `cd apps/analytics && npm run build && npx wrangler pages deploy out --project-name seidar-analytics --branch main` |
| `api.seidar.xyz` | Worker `seidar-api`, D1 `seidar-db`, KV `seidar-cache`, cron `* * * * *` | `cd services/api && npx wrangler deploy` |

- Worker secrets (set via `wrangler secret bulk`, values live only in `services/api/.env.local` /
  `.dev.vars`): `SOROSWAP_API_KEY`, `DEFINDEX_API_KEY`, `RPC_URL`.
- Worker vars: `CORS_ORIGINS` = app.seidar.xyz, seidar-app.pages.dev, analytics.seidar.xyz,
  seidar-analytics.pages.dev, http://localhost:3014; rate limits (`API_RL_LIMIT` 120/min/IP, quotes 600);
  `XOXNO_REFERRAL_ID=2` (issued by XOXNO).
- Feedback (`POST /feedback`, header Feedback button): emailed through the `FEEDBACK_EMAIL` send_email
  binding to `FEEDBACK_TO = feedback@seidar.xyz` (wrangler.toml `[vars]`; the binding only allows that
  address). Email Routing rule `feedback@seidar.xyz` -> owner's Gmail was created 2026-10-29, next to the
  existing `hello@seidar.xyz` rule (**leave hello@ alone, it works**). Sending to a routed (non-verified)
  address needs Email Sending (beta) for seidar.xyz: **onboarded 2026-10-29** (it added `cf-bounce`
  MX/SPF/DKIM + `_dmarc` "v=DMARC1; p=reject;"; root MX/SPF untouched). A live `POST /feedback` returned
  `{"ok":true}`; **the owner confirmed delivery (2026-10-30).** Up to 4 images, 2 MB in total.
- Leverage (`POST /lending/xoxno/multiply`, Lend & Borrow → Leverage tab on XOXNO markets): XOXNO controller
  `multiply` with an aggregator route from `stellar-swap.xoxno.com`; new account per position, health floor 1.3.
- Blend leverage, one transaction: `contracts/` (seidar-leverage + its receiver; see contracts/README.md).
  `open` = approve + Blend `flash_loan` whose `exec_op` swaps the borrow into collateral on the Soroswap
  aggregator; health checked on-chain. Mainnet-fork tested. When `BLEND_LEVERAGE_CONTRACT` is set on the
  API, `/lending/blend/leverage` builds that single tx (quote with `smart: true`, `borrowCapacity` at 1.3
  incl. the existing position, min_hf 1.29); `GET /lending/blend/leverage` tells the app. Not yet on
  mainnet (owner deploys: `DEPLOYER_SECRET=S... node contracts/scripts/deploy.mjs mainnet`, ~26.2 XLM
  uploads + ~0.1 XLM create). Testnet deploy 2026-10-29: CBDH4LNLZ5NPV26Y4GEBCJYSMFXQIHGK2DH5JSWTMTHWYD76A46RHKD6.
- Blend leverage fallback (no contract configured): a loop of transactions, ported
  from real_seidar's leverage modal. open = supply deposit + borrow (sized by `borrowCapacity` at interim
  health 1.1) -> swap (Soroswap aggregator, debt -> collateral) -> supply what the swap returned (wallet
  balance delta) + borrow again, until debt = deposit value x (L - 1) by the pool oracle; at most 8 rounds.
  Each step returns `next` for `runBuilt`. Max L is quoted on cf x lf so the finished health is >= 1.3.
  Only built + simulated on mainnet so far (no signed run). `/pools` Blend assets now carry `lFactor`, `priceUsd`.
- Agent (`POST /agent/chat`): built but switched off in the UI (header pill says "Coming soon"). Needs the
  `ANTHROPIC_API_KEY` secret before it answers.
- *(Historical — Home was removed 2026-11-13; the token page now ships unflagged. `MARKET_WARM` in
  wrangler.toml still decides whether the cron warms `/market/*`.)* **Home was dev-only (feature flag, owner's call 2026-10-30):** `NEXT_PUBLIC_ENABLE_HOME=1` lives in
  `apps/app/.env.development` only, so `next dev` shows Home at `/` and production builds don't (`/` = Portfolio,
  no Home in the nav or search; `lib/features.ts` `HOME_ENABLED`). Its docs page is `draft: true` and unlinked.
  The API's `/market/*` routes ship but the cron warms them only with `MARKET_WARM=1`. `.env.production` sets it to `0` on purpose: a defined value lets the bundler drop Home and the
  asset page (`app/page.tsx`, `app/asset/page.tsx` import them dynamically behind the inline check), so
  production ships none of their code and `/asset` redirects to `/`. **To release Home:** set
  `NEXT_PUBLIC_ENABLE_HOME=1` in `.env.production`, set `MARKET_WARM = "1"` in wrangler.toml `[vars]`, drop the
  docs `draft`, re-link it (sidebars.ts, footer, index.md, getting-started.md). Everything else (incl. Dashboard →
  Portfolio) ships normally.
- Leverage deployer: `contracts/.env.local` (git-ignored) holds a mainnet keypair generated 2026-10-30 for
  `deploy.mjs` (`DEPLOYER_SECRET`). Public key in the file; fund ~30 XLM, deploy, return the remainder.
- App build env: `apps/app/.env.production` → `NEXT_PUBLIC_API_URL=https://api.seidar.xyz`,
  `NEXT_PUBLIC_API_FALLBACK_URL=https://seidar-api.seidar-frontend.workers.dev` (same Worker; CORS already
  allows app.seidar.xyz there), docs/site/X links.
- `/positions` `blendPools[pool]` also returns `effCollateralUsd` / `effDebtUsd` (health inputs, for the
  app's after-values).
- WalletConnect (Reown) project id: `NEXT_PUBLIC_WC_PROJECT_ID` in `apps/app/.env.production.local` (git-ignored,
  on the owner's machine only; recreate it from dashboard.reown.com if lost). It ships in the bundle by design;
  the Reown project's domain allowlist is what restricts it.
- `app.seidar.xyz` was moved (with the owner's explicit permission, 2026-10-26) from the
  `droppo-labs` Pages project to `seidar-app`; its DNS CNAME now points to `seidar-app.pages.dev`.
  `droppo-labs` still serves `droppolabs.space` / `www.droppolabs.space` — **leave it alone.**
- Wrangler's login token can deploy Workers/Pages/D1/KV but **cannot edit DNS** (zone read only).
  DNS changes go through the dashboard (use the interceptor browser; the owner is signed in).
- `compatibility_date` is `2026-08-08` (newest the local workerd supports). Don't raise it past what
  `wrangler dev` accepts.

### Workers plan
The owner upgraded to **Workers Paid** ($5/mo) on 2026-10-29; the Free-plan notes below are historical.
Billing (checked 2026-10-30): the $5 is the flat subscription (invoice Oct 30, period Oct 30 – Nov 29;
$0.67 prorated on Oct 27); billable usage was $0.00 and projected $0.00. The Oct 30 invoice showed
**unpaid** (card charge failed; the backup card ending 3930 expired 6/2026) — the owner was told to pay
it under Billing → Invoices. R2 Paid and Images Stream Basic subscriptions cost $0 at current usage.

### ⚠️ (Historical) The account was on the Workers **Free** plan
Free = 10 ms CPU and **50 subrequests per invocation**, 1,000 KV writes/day. Verified effects on
`api.seidar.xyz` (2026-10-26):

| Status | What |
|---|---|
| ✅ Works | prices, price charts, balances, notifications, swap tokens, bridge routes, Zenex market/account/candles, XOXNO markets/pools, lend markets list, Phoenix pools, Upshift vaults |
| 🐢 Slow | Blend pools (~70 s cold), Aquarius pools (>55 s cold; now cron-warmed) |
| ⚠️ Partial | `/positions` — some Blend pool reads fail ("Too many subrequests"); test wallet shows $88k of $139k supplied |
| ❌ Broken | Vault list: DeFindex 0/15 readable, Sentora 0/4 (only Upshift's 2 show); Soroswap and Sushi pools empty |

All failures are the subrequest cap. **Workers Paid ($5/mo) fixes them with no redeploy** (do NOT
add `[limits] cpu_ms` while on Free — the deploy is rejected). Estimated paid cost ~$5–8/mo.
The owner chose to stay on Free for now and may upgrade later. Transaction-building routes
(swap/lend/perps/vault builds) were not exercised in production yet.

---

## 6. Local development

```bash
docker compose up -d db redis          # Postgres :5434, Redis :6380 (real_seidar uses 5433/6379)
npx tsc -b tsconfig.json               # build packages (needed after editing packages/*)
cd services/api && npx tsx watch src/server.ts      # API :3002 (loads .env.local itself)
cd apps/app && npx next dev -p 3001                 # app
cd apps/web && npx next dev -p 3003                 # site
cd apps/docs && npm start                           # docs
cd services/api && npx wrangler dev --port 8787 --test-scheduled   # API under workerd with local D1/KV (.dev.vars)
```
- Checks: app `npx tsc --noEmit` + `npx next lint --dir src`; API `npx tsc --noEmit -p .`;
  docs `npm run build` (fails on any broken link/anchor — intentional).
- **Stop the app/web dev server before `next build`** — they share `.next` and the dev server breaks.
  `NEXT_DIST_DIR=.next-build npm run build` beside a running dev server is **not** safe either (2026-11-02):
  the build touches files the dev server watches, it recompiles, and pages then fail with
  "Cannot read properties of undefined (reading 'call')" / "Could not find the module …SegmentViewNode in the
  React Client Manifest". Fix: stop the dev server, move `.next` away, start it again, hard-refresh the tab.
- Test wallet (read-only, mainnet): `GDL75PXBUUMD43KPEMAIVHJVP2KG3EQCPJ3NYKK444M55FXAD6RKOZCJ`
  (XLM, ~2.9M BLND, Blend supplies, Zenex credit ~0.067 USDC). Open the app with `?watch=G…` in dev.
- Browser checks: the `interceptor` CLI (`--group seidar`, `eval --main`, `screenshot --save`).
  Background tabs pause `requestAnimationFrame`, so canvas charts may look blank in screenshots;
  cross-origin iframes don't render in screenshots.
- On Windows Git Bash, very large heredocs can fail — write scripts with the Write tool and run them.
- Phone-size checks: headless Chrome over CDP (`Emulation.setDeviceMetricsOverride` 390×844, mobile) works
  for layout; give every run its own `--user-data-dir` (leftover Chrome children lock a reused profile).
  The owner can see the same in desktop Chrome: F12, then Ctrl+Shift+M (device toolbar).

---

## 7. What has been built (commit trail, newest first)

Session of 2026-10-30/31 (third; all pushed and deployed, app + API):
- `ce482cd` LendMarket "My Position" after values (supply, borrow, withdraw, repay, leverage, close);
  API `/positions` exposes `effCollateralUsd` / `effDebtUsd` per Blend pool (API version `06584579`).
- `4f18a50` permanent **Net APY** figure with after values (formula in §4).
- `a81d0bf` phone layout: action dock + bottom sheet for lend markets and vaults (§4).
- `8d07ce1` API failover to workers.dev + service worker v1 (**v1 was broken**, fixed next).
- `8f6dd34` service worker v3: scripts no longer fail under it, `.txt` page visits redirect inside the
  worker, retry page instead of ERR_FAILED; dock spans the page content.
- `0e6d8a0` dock is a solid colour (stat-card shade). Owner: "it has worked, everything is cool".
- Phone incident investigated from logs (details in §9 item 2).

Session of 2026-10-30 (second): **incident fix — dashboard sat on 0.00 after loading, data appeared
1–2 min later.** Production logs showed cheap routes (`/prices` CPU 1 ms) taking 24–45 s and
`/zenex/account` killed as "code had hung": requests awaited single-flight loaders / RPC slots / scans
owned by earlier requests the runtime had cancelled (see the Workers rule in §4). Fixed in
`@seidar/cache`, `rpc.ts`, `index.ts` (`boundedScan`), `db.ts`, `prices.ts`, `swap.ts`, `token-icons.ts`,
`worker.ts`. App side: a failed first load no longer renders as 0.00 / empty — `useBalances` and
`useShared` keep the shimmer and retry at 2/4/8/15/30 s (after 4 failures they show what they have and
keep retrying); `apiJsonWarm` returns null (not the empty placeholder) if a scan is still warming;
balances whose prices failed count as a failed load. Performance % KPI now shimmers while holdings load
(it used to show +0.00% at once). Local workerd burst after the fix: cheap routes 0.03–1.7 s warm, no hangs.

Session of 2026-10-29/30 (all pushed, app + API deployed):
- `a5e3ec1` / `08f1b0f` / `954329f` `components/layout/SmoothScroll.tsx`: Lenis `syncTouch` glide on touch,
  own fading scroll-indicator thumb on `(pointer: coarse)` (the glide hides the phone's scrollbar), and
  pull-to-refresh handed back to the browser (`virtualScroll` returns false for a downward pull at the top).
  **Owner confirmed on a real phone (2026-10-30): glide and pull-to-refresh work.**
- `8dcd10d` / `3ded734` / `82288e1` **MetaMask** wallet (`MetaMaskModule` from the kit, `@metamask/connect-stellar`
  0.3.0; logo `public/assets/wallets/metamask-logo.svg`). `CheckedMetaMask` in `lib/wallets.ts` first pings the
  extension (`metamaskResponds`, 12 s: MetaMask's MV3 service worker sleeps and its own detection waits 10 s)
  and fails with `MM_NOT_READY` instead of hanging; `kitOpenAuthModal` returns `{error}` shown via `errorAlert`.
  Earlier hangs were MetaMask's own background being asleep/stuck (even `eth_chainId` got no answer).
  **Owner confirmed MetaMask connects (2026-10-30).** MetaMask Mobile over WalletConnect
  waits on MetaMask PR #31635.
- `7fc51c8` **loading shimmer** after a transaction: `refreshAfterTx(address, kind)` in `lib/tx.ts` marks what
  that tx kind changes (`CHANGES` map: lending, claim, vault, liquidity, perps; balances always) as pending in
  `useShared` / `useBalances`; everything settles after `SETTLE_MS` (22 s). `components/common/Shimmer.tsx`,
  `AmountBox balanceLoading`, applied across vault/lend/pool/portfolio/swap views; KPIs shimmer too.
- `6201996` / `502ff72` **no more flashing**: `invalidateSharedMany` marks entries stale (`at` = 0) instead of
  deleting them; a failed refresh keeps the last good data (`useBalances`, `useActivity`, `usePriceChanges`).
- `2db61cf` / `842c287` notifications: on D1 a SELECT's `rowCount` is rows *changed* (always 0) — use
  `rows.length` (this caused duplicate welcome notes). `listNotes` returns unread only; the panel has an
  "N new" pill and "Mark all as read".
- `922771b` contracts/ (Blend one-tx leverage, see §5) and `8ff84b8` Blend leverage loop.

- `ed41853` worker compat: strip unsupported fetch cache modes; Aquarius warmed by cron.
- `66da776` Cache API first tier, KV only on change; Suspense around URL-driven Earn pages.
- `6bc6806` **API runs on Cloudflare Workers** (D1 portable SQL, KV driver, cron warmers, waitUntil).
- `c7faeb6` Perps: Zenex-fed Lightweight chart (no order book / Recent panel / live pill), TP/SL +
  Funding columns, claimable-credit explainer; Stellar logos in all locked illustrations.
- `419efce` Docs rebuilt from scratch against the real app (Introduction, Getting Started, every
  feature, Protocols, Security, FAQ), lean mobile-safe theme, strict link checks.
- `09926cd` Site: Sentora in marquee/grid, full-height About hero, anti-aliased hero art, type scale.
- `a7ee894` App: narrower settings cards, equal-height history buttons, header Docs button.
- `e34892f` Sentora Evergreen USDC share vault (list, positions, deposit/withdraw/redeem, Merkl APY).
- `c764d98` Dashboard timeline/performance pill, portfolio-only dropdowns, DEX picker with logos.
- `f90541a` / `d131118` Zenex perps end to end.
- `2094bc1` localStorage mirrors for instant revisits.
- `7f81f43` flow-simulation fixes (XOXNO legs, RPC fallback, issuer payments, XOXNO errors).
- `97fd687` bridge token picker; `f0dc5c8` Vaults redesign; `28e00eb` Pools redesign;
  `caa2844` Sushi V3 CL; `1e5d756` Lend & Borrow redesign; `c868b33` portfolios, notifications,
  token icons, docker compose; `175f2b3` Earn + Sentora + Allbridge; `4b4e205` dashboard, swap/send/receive,
  history; `41e0f1f` wallets kit; `cd67ab8` backend without automation; `d776250` new app.
- Older `seidar:` commits are from the pre-rewrite frontend (`d18129d` onward) — history only.

---

## 8. Protocol facts worth not re-learning

- **Zenex (perps)**: market `xlm-usd` (trading `CAOZCITW…`, vault `CB2MX4WX…`, collateral USDC).
  **No order book**: orders are created on-chain and filled by keepers at the Chainlink oracle
  price + fee (0.06% dominant side / 0.04%) + impact (`notional² / impactScalar`, capped 10%).
  Max leverage 20x, init margin 5%, maintenance 2%, max position $500, exec fee $0.01, liq fee 0.5%.
  TP = LimitDecrease (kind 4), SL = StopDecrease (kind 5); open+TP/SL go through the router multicall
  (`authMode: record_allow_nonroot`). **Claimable credit** = earned funding credited at settlement
  plus payouts that couldn't be transferred (e.g. no trustline); `claim_credit` pays it, no fee.
  Zenex's public API: `api.zenex.trade/v1/...` incl. `prices/udf/history` (TradingView UDF).
  Verified by simulation 2026-11-03: `create_order` only checks size/position caps; leverage is checked when
  a keeper fills (a 50x or near-full margin withdrawal is accepted and then can't fill), so the app and the
  API block those up front. Every order needs >= `min_order_margin` (1 USDC) when it moves margin (else #732).
  Zenex's index keeps expired unfilled orders as "pending": our API flags `expired` from the ledger, the app
  shows "Reclaim", and `cancel_order` refunds the escrowed keeper fee + margin. Chart resolutions: 5, 15, 60,
  240, D (not "1D"). Test suite: build every action through `/zenex/build` with real traders found in the
  trading contract's events (Stellar Expert `contract/CAOZCITW…/events`).
  Zenex's own app uses TradingView's *licensed* Charting Library; TradingView has **no** Zenex
  symbol (only an unrelated `CRYPTO:ZNXUSD`). We use the free Lightweight Charts with Zenex candles.
  Reference: `docs.zenex.trade` (llms.txt), contract interfaces via
  `stellar contract info interface --id <contract> --network mainnet`; the contract calls in
  `services/api/src/zenex.ts` mirror zenex-sdk-js (not installed: it's a git dependency).
- **Data sources (checked 2026-11-08)**: Stellar Expert now answers **402 Payment Required** for single
  assets, contract events, accounts and ledger stats; only its asset lists/search stay free (Home's asset
  table still uses them). Those callers moved to **Stellar Index** (`api.stellarindex.io/v1`, keyless,
  `services/api/src/stellar-index.ts`): Blend factory `deploy` events (pool ids decoded), token images,
  BENJI's row, daily network throughput. Its `/assets/{id}/holders` only sees trustlines (0 for vault
  shares) and `balance_entries` keeps wallets that withdrew, so **vault depositors** are replayed from the
  vault's events and shown only if they sum exactly to total supply (Gami, Evergreen) or `TotalPrincipal`
  (Sentora deposit vaults). Share-price history and realized APY for Gami/Evergreen come from August
  (`api.augustdigital.io`, `august.ts`). Gami's performance fee is 10% (`performanceFeeBps`; its `vaultFee`
  is the platform fee). The News card reads **Lumen Loop** (RSS + the `/news` page's JSON-LD list, dated
  from its sitemap, filtered to financial headlines); fetched one at a time because the sitemap hung when
  fetched in parallel in the Workers runtime. BENJI has never traded on the DEX: no price chart exists.
- **Asset page Buy/Sell card** (`asset/AssetTrade.tsx`): market orders only, through the Swap page's quote
  hook (`swap/useSwapQuote.ts`). The owner asked for no Limit/DCA UI until those exist.
- **Blend**: isolated pools (Fixed, Fixed v2.1, YieldBlox, Orbit, Etherfuse, Solv…). Seidar supplies
  as collateral (`SupplyCollateral`). Pool status → On ice / Frozen / In setup pills. BLND claims are
  per pool; **Fixed v2.1's claim fails** (its backstop `CCS4AZ…` holds 0 BLND) — not our bug.
- **XOXNO**: hubs of spokes; positions live in a numbered account (NFT); first Supply opens it.
  Checked 2026-11-03: Stellar lending launched Sept 2026, DefiLlama TVL ~$140K (+$50K borrowed), flat since
  mid-Oct (MultiversX side ~$724K); SCF #43 Build award $135K, listed team size 2; no backstop (bad debt is
  written down on that market's suppliers); Immunefi bounty max $20K; DefiLlama lists no audit (repo has
  Certora work). Their swap aggregator (`stellar-swap.xoxno.com`, used by our Multiply) supports on-chain
  referral ids (`referral_id` in the route payload; fee set by XOXNO's admin, claimed with
  `claim_referral_fees`): a referral id for Seidar must come from XOXNO. Integrator API is keyless.
- **Swap**: best net quote from the Soroswap aggregator (`SOROSWAP_API_KEY`) and XOXNO's aggregator
  (keyless, `stellar-swap.xoxno.com`; mainnet only; `XOXNO_REFERRAL_ID=2`). `@xoxno/sdk-js` >= 1.0.234
  takes a C... smart account as caller with its G... owner as `sourceAccount`: XOXNO lending and swap
  builders pass that directly (no `retargetOp`); end to end it waits on `invokeFor` accepting C... callers.
  XOXNO quote routes containing Curve are rejected until its router upgrade.
  Phoenix has no XLM→USDC route. Seidar adds no fee to normal swaps.
- **Vaults**: DeFindex = full factory catalogue read on-chain (listed above a min TVL, ~124 vaults,
  cold build 2.5–5 min); Upshift = Gami earnUSDC/earnXLM (Merkl APR, ~2-day withdrawal queue);
  Sentora = deposit vaults XLM `CA54LVHM…`, USDC `CAHEWHOP…`, PYUSD `CAQRAXBU…` (principal-only,
  curator APY) + share vault **Evergreen USDC / sentUSDC `CALFCZ4T…`** (Upshift-style ERC-4626,
  13-decimal shares, ~$40M TVL, 8% Merkl APR, fully liquid). Other copies of the deposit-vault wasm
  are test deployments — left out. Sources: DefiLlama adapter `projects/stellarDefiHub`, Merkl
  `api.merkl.xyz/v4/opportunities/?chainId=4`.
- **Bridge**: Allbridge Core over NEAR Intents (`Messenger.NEAR_INTENTS`): quote → one-time deposit
  address (+memo) → user sends on source chain (or "Send with browser wallet" on EVM) → solvers
  deliver USDC/XLM. USDC needs a trustline (the UI offers "ADD USDC TRUSTLINE FIRST").
  EVM RPCs: public defaults, override with `BRIDGE_RPC_<CHAIN>`.
- Trustlines are never auto-added by the API; a missing one surfaces as "Missing trustline…".

---

## 9. Where we left off / next steps

1. **Blend leverage contract on mainnet (owner).** The owner runs, in their *own* terminal (not via the
   `!` prefix, keeps the secret out of the chat): `DEPLOYER_SECRET=S... node contracts/scripts/deploy.mjs mainnet`
   (~26.2 XLM). Then add `BLEND_LEVERAGE_CONTRACT = "C..."` to `services/api/wrangler.toml` `[vars]`, deploy
   the API, and simulate `POST /lending/blend/leverage` (expect one tx; the app shows "Transactions: 1").
   Internally and AI-reviewed (contracts/AUDIT.md), no professional audit, no real signed run yet:
   do one small open + close from the owner's wallet before announcing it.
2. **Phone can't reach app.seidar.xyz / data never loads (owner's network, ENTERPRISE-BENIN, NG).**
   Cloudflare's authoritative DNS answers `104.21.78.103` / `172.67.220.56`, but resolvers on the owner's
   path sometimes get `188.114.96.x` / `188.114.97.x` (seen: .2, .6) and that network can't connect to them
   (even `188.114.96.1` times out from the laptop). Evidence, 2026-10-31: no request from the phone reached
   Cloudflare (pages, files or API) from 08:54 to 09:55 UTC while the owner's Windows Chrome on the same
   connection loaded the site fine; airplane mode (DNS cache flush) brought it back. The 2026-10-30 23:20
   "loaded but no data" incident was the same shape: zero API requests from the wallet 23:05–23:26 UTC,
   then 0.4 s answers. Mitigations shipped: API failover to workers.dev and the page-cache service worker
   (§4). Not yet proven on the phone itself: next time, open `chrome://net-internals/#dns` on the phone and
   look up app.seidar.xyz (188.114.x confirms). Other options: phone Private DNS `one.one.one.one`, or an
   ISP report. Non-Enterprise plans can't pin edge IPs.
   **2026-11-02 recurrence** ("Can't reach Seidar" + ERR_TIMED_OUT): re-measured from the laptop on the
   phone hotspot (resolver 192.168.43.113): 188.114.96.2/.6 and 188.114.97.2/.6 all time out (12 s, no
   TCP connect) while 104.21.78.103 / 172.67.220.56 answer in <1 s; that resolver gave the good IPs for
   app.seidar.xyz at the time but 188.114.x for seidar-app.pages.dev. Public resolvers (1.1.1.1, 8.8.8.8,
   9.9.9.9, OpenDNS, DoH) all gave the good IPs. Shipped: service worker now saves EVERY page + its
   files ahead (`sw-manifest.json` from scripts/pages-routes.mjs, `warm()` in sw.js, once per deploy),
   so pages never opened on the device open too; tested in Chrome with the server down (vaults, perps,
   settings, lending view opened from cache). A device that has never opened Seidar still can't.
3. **Workers Paid is active (2026-10-29).** Free-plan gap re-test: see the 2026-10-30 results in the
   next bullet (update them when re-run).
4. Owner-confirmed 2026-10-30: phone glide + pull-to-refresh, feedback email delivery, MetaMask connect,
   perps chart drawing, some production transaction flows. Still unconfirmed: the shimmer on a phone,
   the scroll indicator, and that the 0.00-on-open incident fix (§7) holds in daily use.
5. Agent backend needs the `ANTHROPIC_API_KEY` Worker secret. Stellar Wallets Kit stays on 2.7.1 (2.8.0 only
   adds a Varial module; not adopted).
6. Production transaction flows: the owner has run some successfully (2026-10-30); which ones exactly
   wasn't listed. Bridge and perps flows are the least exercised.
7. Perps chart: confirmed drawing by the owner (2026-10-30).
7b. Soroswap / Phoenix indexers answer 429 to `[dex-activity]` reads at times (seen in logs 2026-10-30);
   LP positions still load (activity is best-effort), but watch it.
8. **Token page** (`/asset`, `components/asset/*`) — built out and committed 2026-11-13 (see §0).
9. **Templar vaults** were in the original brief but are **not integrated**: Merkl's Templar
   opportunities use `0x…` addresses, not Stellar contracts — confirm Templar has Stellar vaults first.
   DefiLlama does list **Templar Protocol as Stellar lending (~$11.7M TVL, 2026-10-30)**, so it now exists
   on Stellar; it shows on Home's protocol list linking out to its site.
   Untangled is listed as "pending registry (address unpublished)".
9b. LendMarket **Collateral** figure: show the collateral amount ("50 XLM of 150"), not just Yes/No (owner
   asked to keep it in mind). Watch the API failover's 0.5 s head start: on mobile the phone picked
   workers.dev even with both healthy (fine, same Worker), raise it if that matters.
10. Small known leftovers:
   - Dashboard locked illustration (`public/assets/tokenTableLocked.png`) still has an "AI Insights"
     column header (Seidar has no AI Insights). Remove if the owner wants.
   - `auth.ts` is dead code (not imported).
   - Vault snapshots use an in-memory hourly guard, so on Workers several isolates may each write one.
   - D1 starts empty: price history / 24h change from our own snapshots fill in over a day.
11. Docs (`apps/docs`) are accurate as of `c7faeb6`; update them with any product change
   (strict link checks will catch broken references).
12. **Public profiles / owner Following / share sheet** (2026-11-15, uncommitted): browser-verified
   locally (§0). Public profiles have no follow UI, follower/following counts or DEX trades; the
   owner's Following modal lists and unfollows existing follows. Unfollow needs a signing wallet and
   was not completed with the watch-only test wallet. Copy link / copy image were not verifiable
   through the interceptor because synthetic clicks lose the clipboard gesture; re-test both with a
   real click before release. The API's `follows` table and `/follow*` routes must deploy before
   (or with) the app.

---

## 9c. Discover (built 2026-11-02, not deployed; owner removed it from the app 2026-11-07, code kept)

Browse any wallet, read its risk and P&L, copy its positions. Flag `NEXT_PUBLIC_ENABLE_DISCOVER`
(`0` in both `.env.development` and `.env.production`; `lib/features.ts` `DISCOVER_ENABLED`); with it off
the production bundle contains none of its code (checked: no Discover strings in the export) and `/discover`
redirects to `/`. Nav entry "Discover" and page search entry appear only with the flag on.
- Route `/discover` (landing) and `/discover?address=G…` (profile), one page: `app/discover/page.tsx`.
- `components/discover/`: `discoverData.ts` (featured/account hooks, watchlist + recents in localStorage
  `seidar.discover.watch|recent`, `useCopyItems` = a wallet's tokens/lend/LP/vault positions as copy items with
  per-item risk and a `blocked` reason, debts), `risk.ts` (0-100 score: leverage, 30-day volatility,
  concentration HHI, stablecoin share, protocol exposure, unpriced tokens; weights in the file), `pnl.ts`
  (P&L from `/activity`: today's net holdings walked back by undoing swaps / transfers / reward claims, valued
  at chart prices on an even grid; transfers = deposits/withdrawals except payments from the token's own
  issuer; up to 8 pages = 800 ops, flagged when the history doesn't reach the period start; trades judged by
  today's value of bought vs sold), `copy.ts` (plan: trustline if missing → Soroswap aggregator swap from the
  pay token, 1% slippage → deposit via the same build endpoints as Earn; deposit amount = Horizon balance
  delta after the swap, min-out as fallback; LP deposits at the pool's reserve ratio; XOXNO supply opens a new
  account on the first spoke that accepts the asset), UI in `DiscoverLanding`, `WalletProfile`,
  `ProfileCards`, `HoldingsCard`, `CopyPanel`, `parts`.
- Not copyable (shown with "Open page"): concentrated-liquidity positions, multi-asset vaults, frozen pools,
  unpriced tokens. Borrowing is never copied (debts are shown and count in risk). Perps (Zenex) not shown.
- API `services/api/src/discover.ts`: `GET /discover/featured` (Blend events of the 4 largest open pools,
  last 30 days, via Stellar Expert; labelled exchanges/issuers dropped via its directory; wallet value from
  Stellar Expert `account/{a}/value`; cached 20 min SWR, ~12 s cold), `/discover/account`, `/discover/resolve`
  (federation `name*domain`). Not cron-warmed.
- Verified: landing + profile on live data (desktop and 390 px), copy review plan for a watch-only wallet,
  and the copy's swap quote/build + Blend supply build simulated on mainnet through the API. **Not done: a real
  signed copy** (the auto-mode checker refused to press Start even for a watch-only wallet), and vault / LP
  copy builds were not exercised.

## 9d. Templar: evaluated and removed (2026-11-03, owner's call)

A read-only Templar integration was built (commits `1047664`, `97e4bae`) and then reverted: the owner judged it
not worth the integration cost. Why it's costly, so nobody re-researches it: Templar's markets run on NEAR, not
Stellar. Stellar wallets reach them through a NEAR "universal account" (`hex(sha256(G…))[0..12].user0.tmplr.near`,
signed with SEP-53 messages). Reading markets and positions is public (api.templarfi.org/v1), but every write
(prepare endpoints, relayer, account creation) needs a Templar partner API key, or a Seidar-funded NEAR relayer
that still can't create accounts. NEAR Intents carries only XLM and USDC from Stellar, so of the 8 all-Stellar
markets only XLM/USDC was fully usable. Their Soroban Blend fork (Precept) had no live market. To bring it back:
`git revert` the revert commit.

---

## 10. Verification checklist before you commit

- App: `cd apps/app && npx tsc --noEmit && npx next lint --dir src`
- API: `cd services/api && npx tsc --noEmit -p .` and `npm test --workspace @seidar/api`
- Packages changed → `npx tsc -b tsconfig.json`
- Docs changed → `cd apps/docs && npm run build`
- UI changed → look at it in the browser (interceptor), not just the typecheck.
- `git status --short` clean of anything secret; root `package.json` has no `packageManager` line.
- Deploys: see the table in §5; after deploying, curl the live host and read the result.

---

## 11. Blend leverage contract: LIVE on mainnet (deployed 2026-11-02)

- **seidar-leverage `CB2XUBNX5WI77MAPZ76X67CUPWGOGDFBK7TIBQ2UTFAVGTIPFTTQCOMZ`**, receiver
  `CA2DDRJS5W57WRSEXJJX7V62KXXPFO4IXF5NSPU7PZOOO7JUP6ZNXTTC`. Fees 27.29 XLM (uploads 8.53 + 18.70,
  create 0.06). Txs: upload receiver `2c7a1794…57c9`, upload leverage `18e8da92…c570`, create `6a3e80dd…6b75`.
  On-chain code read back = the audited sha256s; receiver.leverage = the contract; `pending` false;
  unstaged `exec_op` refused #1. Set as `BLEND_LEVERAGE_CONTRACT` in services/api/wrangler.toml.
- Mainnet simulations through the API code with the contract (2026-11-02, Fixed v2.1): open 2x short
  (USDC coll / XLM debt) and 2x long (XLM / EURC) build; 3x refused by the 1.3 floor; full and 50%
  closes of real XLM/USDC positions ($5k, $1.6k) and a full EURC/USDC close build.
- Pool state that day: Fixed + YieldBlox status 3 (on ice), Etherfuse/Orbit frozen; Fixed v2.1 active
  but USDC 100% utilized, so USDC-debt opens fail with Blend #1207 (now worded as "Not enough
  liquidity", rpc.ts keeps 12xx codes even when the call mentions a swap). Not a contract issue.
- Still to do: one small REAL signed open + close from the owner's wallet; return the deployer's
  leftover (~6.5 XLM) to the funder; TTL extension about every 100 days (extend-ttl.mjs).

### History (before deploy)

`contracts/` now has open AND one-step close (see contracts/README.md, contracts/AUDIT.md for the
threat model, the Blend v2 behaviour verified in its source, and the deploy checklist).
- 34/34 mainnet-fork tests (2026-11-02; open: long/short/Aqua/split/add/zero-deposit; close: full long, full
  short, partial; refusals for every bad argument, health, deadline, missing signature, swap below
  min_out, over-pull, swap that pays nothing, fake pool that never calls back, no position; and
  since 2026-11-01 `pulls` under REAL auth with a malicious swap, and a swap that is a token call).
- Re-audit 2026-11-01 (AUDIT.md #4, #16): the receiver now refuses a swap contract equal to either
  token (Soroban's direct-invoker auth would otherwise skip `pulls`; it wasn't exploitable since such
  a call delivers no output).
- External review 2026-11-02 (AUDIT.md "External review"): receiver now refuses an `exec_op` whose
  loan never arrived (`NotFunded` #4; a fake pool could otherwise hand stray receiver funds to its
  caller); close's flash repay buffer +1 -> +2 stroops (a loan under 0.001 token could leave a d-token
  of debt); API partial-close guard matches the contract's flash repay, strict `amountOutMin` parse.
  Testnet dry run redone with the final WASMs: CAJVGZZ4XDERVJIW5ZOY7FR4T45XUGAX3LCUOMCPB2X6VUQT3IN3XAE4.
- Audit changes: `receiver.pending()` check after the flash loan (`NotExecuted` #4); contracts no
  longer extend their own TTL (a user tx would pay ~3.4 XLM of rent every ~16 days); Seidar runs
  `contracts/scripts/extend-ttl.mjs <contract> 120 --send` about every 100 days (~0.21 XLM/day).
- Mainnet upload cost by simulation: **31.31 XLM** (14,230 B + 6,811 B, 2026-11-02) + ~0.01 create + 1 XLM
  reserve. sha256 leverage `21f8cc85…3ba68`, receiver `cdb667ee…71707` (full hashes in AUDIT.md).
- Deployer `GDZHOPYA2T6OTWT5GLYDDOV4DDRLBAS5DHBQMPVQQGKLRDPPALUISB6W` (key in contracts/.env.local):
  funded and used 2026-11-02 (see the top of this section).
- API: `POST /lending/blend/leverage/close { from, pool, collateral, debt, fraction, slippageBps }`
  (refuses on-ice/frozen pools and when the contract isn't configured). App: Lend & Borrow →
  Leverage tab has Open / Close (25/50/75/100%) when the wallet has collateral and debt in the pool;
  the tab also shows on on-ice/frozen Blend pools, blocked like Borrow ("Unavailable" + reason).
