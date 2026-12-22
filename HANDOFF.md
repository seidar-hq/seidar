# Seidar - handoff (updated 2026-12-16)

Read this whole file before touching code. It is the current operational reference: what Seidar is,
how the repo and production are laid out, the rules, integration facts, and exactly what is live vs
still unshipped.

## 0. Current state (2026-12-16)

Seidar is live on Stellar mainnet. Latest commits are pushed to `origin/main`; **live deploys are
manual and gated on explicit owner approval** (see §3).

### Live product surface
- **Portfolio** (`/`, `/portfolio`): total value, timeline/allocation/performers, Assets /
  Supplied / Borrowed / Vaults / Perps / Predict tables, activity, watchlist, feed, profile header,
  share sheet, and a pinned right action column (Swap / Transfer / Insights / Feed + News).
- **Public profiles & social**: `/profile?address=G...` read-only profile/portfolio, header search
  with People (username / wallet prefix / exact address), follow/unfollow, Following list, follow
  trade-alert notifications, DiceBear default avatars, and notifications/feedback. Profiles and
  tokens are searchable from the header. Wallet sign-in uses SEP-53 sessions (7 days).
- **Trade** (`/trade`, with `/trade/dex`, `/trade/perps`, `/trade/bridge`, `/trade/predict` and
  `/trade/predict/[category]`; legacy `/trade-swap/*` URLs redirect client-side to `/trade*`):
  - **Swap**: best net quote from Soroswap's and XOXNO's aggregators across Soroswap, Aquarius,
    Phoenix, Sushi, SDEX (plus Comet/Curve pool data); limit/DCA order tabs exist in the widget but
    are disabled as "Automations coming soon" until automation contracts are live.
  - **Perps**: Zenex XLM/USD, live chart from Zenex oracle candles, order entry
    (Market/Limit/Stop, TP/SL, margin/size/leverage linked), account card, and full-width
    Positions / Open Orders / Order History / Trades / Closed tables.
  - **Bridge**: multi-route inbound and outbound bridge (Allbridge Core CCTP V2, Allbridge Core
    over NEAR Intents, LayerZero V2 Ondo USDY inbound, Circle CCTP V2 forwarding outbound).
  - **Predict**: Polymarket markets on Polygon for Stellar wallets through a Privy embedded EOA +
    Gnosis Safe + Polymarket CLOB, funded/withdrawn over Circle CCTP V2; live odds, charts, buy,
    sell, claim, withdraw, and a Predict positions card in Portfolio. Server-side geoblock check
    blocks order placement in restricted regions (browse/claim/withdraw still work).
- **Earn** (`/earn/lending&borrow`, `/earn/pools`, `/earn/vaults`):
  - **Lend & Borrow**: Blend, XOXNO and **Templar Precept** (Soroban Blend v2 fork); one-tx Blend
    leverage via Seidar's leverage contract and XOXNO multiply; leverage/migrate routes.
  - **Pools**: Soroswap, Aquarius (incl. CLMM), Phoenix, Sushi V3 (concentrated), Comet, Curve;
    pool detail charts, deposited tab, activity, range/preset UI.
  - **Vaults**: DeFindex catalogue, Upshift (Gami earnUSDC/earnXLM), Sentora deposit vaults and
    Evergreen USDC (`sentUSDC`) share vault; deposit/withdraw, charts, activity.
- **Token page** (`/token?token=CODE:ISSUER|asset=`; Soroban-only tokens as `CODE:CONTRACT`; `XLM`):
  price chart, stats, holders/activity, buy/sell market orders, earn opportunities, news.
- **Other**: `/transactions` (decoded history + CSV), `/settings`, `/wallets`, `/explore` (dev-only
  flag), analytics at `analytics.seidar.xyz`. `/dashboard` redirects to `/portfolio`.
- **Dev-only / off flags**: Explore (`NEXT_PUBLIC_ENABLE_EXPLORE=1` in dev, `0` in production);
  Discover (`NEXT_PUBLIC_ENABLE_DISCOVER=0` everywhere, code kept);
  Automations (`NEXT_PUBLIC_ENABLE_AUTOMATIONS=0` everywhere).

### Built but not live / open gaps
- **SeidarZap contract** (`contracts/zap`): internally audited (2026-12-13, findings Z-01..Z-09
  resolved, 31/31 tests per `contracts/zap/AUDIT.md`), testnet deployment
  `CDKWZSZJZ4FNWH5PHNLHR3AQFMJLX3PTS2FVWLGPCYKWLXL5R4XRQQN5` (2026-12-12). **Not on mainnet and
  not wired into the API/app**: no `ZAP_CONTRACT` / `NEXT_PUBLIC_ZAP_CONTRACT` usage yet. Planned
  for single-transaction vault zaps (ERC-4626 Upshift/Gami & Sentora Evergreen, single-asset
  DeFindex, Sentora principal vaults), Zenex perps open with optional TP/SL, and pool
  deposit/withdraw zaps. Owner requirement: **pools must be one transaction through the zap
  contract** (not swap tx then deposit tx). Until wired, the pool picker stays limited to the
  pool's own tokens so there are no dead-end choices.
- **Automation contracts + keeper** (`contracts/automation`, `services/api/src/automation*.ts`,
  `keeper*.ts`, `/automation/*`): mainnet-fork tested, **not deployed to mainnet and not
  externally audited**; mainnet addresses in `contracts/automation/networks.json` are null.
  `/automation/config` reports `enabled: false`, so API routes build nothing and the UI's limit/DCA
  and `/automations` panels stay disabled. Keeper runs as its own process
  (`npm run keeper --workspace @seidar/api`).
- **Agent** (`POST /agent/chat`, Claude): read-only chat over API data, off in the UI ("Coming
  soon"); needs `ANTHROPIC_API_KEY` before it can answer.
- **Docs** (`apps/docs`): lag behind the app - no coverage yet for Predict, Templar Precept,
  Explore, or the `/trade` route rename; `features/home.md` is a leftover from the removed Home.
- **Leverage contract**: live on mainnet (§5); still confirm one small real signed open + close
  from the owner's wallet, keep TTL extended (~every 100 days), and check the deployer remainder.

### Current verification (2026-12-16)
- App: `npx tsc --noEmit` clean; `npx next lint --dir src` has no errors, only 3 known warnings
  (`TransferFlows.tsx` hook dependency, two `PerpsChart.tsx` ref cleanup warnings).
- API: `npx tsc --noEmit -p .` clean; `npm test --workspace @seidar/api` **152/152 passing**
  (28 suites). Cache: `npm test --workspace @seidar/cache` **7/7 passing**.
- Contract test counts are per `contracts/` docs: zap 31/31, leverage fork suite 34/34.

---

## 1. What Seidar is

**Seidar is a non-custodial DeFi workspace for Stellar.** One app to see and act on everything a
user holds across Stellar protocols, and to move value between Stellar and other chains:

- **Portfolio & social:** aggregation across linked wallets and named portfolios, public read-only
  profiles, follow/unfollow with trade alerts, watchlist, feed, notifications, share sheet, activity.
- **Trade:** best-route swap aggregation (Soroswap + XOXNO across Soroswap, Aquarius, Phoenix,
  Sushi, SDEX, with Comet/Curve pool data), Zenex perps (XLM/USD), and inbound/outbound bridging
  (Allbridge Core CCTP V2 and NEAR Intents, LayerZero V2 Ondo USDY, Circle CCTP V2). Predict
  (Polymarket on Polygon through a Privy embedded EOA + Gnosis Safe + CLOB, settled from/to Stellar
  via CCTP) is built but currently on hold behind `NEXT_PUBLIC_ENABLE_PREDICT=0`.
- **Earn:** Lend & Borrow (Blend, XOXNO, Templar Precept; one-tx Blend leverage and XOXNO multiply,
  migrate routes), DEX pools (Soroswap, Aquarius incl. CLMM, Phoenix, Sushi V3, Comet, Curve), and
  vaults (DeFindex, Upshift Gami, Sentora deposit vaults and Evergreen USDC).
- **More:** token pages with charts, stats, holders/activity and buy/sell; decoded transaction
  history with CSV export; settings, wallets, public analytics; a read-only AI agent in the API
  (off in the UI); Explore in dev only.

**Built but not live / next:** SeidarZap single-transaction vault, perps and pool zaps; automation
contracts + keeper (smart accounts, guard, limit/DCA, lending protection, LP exit); the in-app AI
Agent (chat, MCP, smart accounts); Predict re-enablement. Limit/DCA tabs in the swap widget show
"Coming soon" until smart-account contracts are live.

The wallet signs every transaction; Seidar builds, simulates and submits them through its API. It is
modelled on a Portals-style UX over Stellar protocols, with protocol machinery ported from the old
Seidar (`real_seidar`).

Live hosts:
- `https://seidar.xyz` - marketing site (`apps/web`)
- `https://app.seidar.xyz` - the app (`apps/app`)
- `https://docs.seidar.xyz` - docs (`apps/docs`)
- `https://api.seidar.xyz` - API (`services/api`, a Cloudflare Worker)
- `https://analytics.seidar.xyz` - public analytics (`apps/analytics`)

---

## 2. Codebases and references

| Path | What it is | Rule |
|---|---|---|
| `C:\Users\Admin\Code\seidar` | **This repo.** GitHub `seidar-hq/seidar`, branch `main`. The product. | Work here. |
| `C:\Users\Admin\Code\real_seidar` | **The old Seidar** ("DeFi Saver for Stellar"): aggregation plus automation (OpenZeppelin smart accounts, guard policy, keeper), Soroban contracts, MCP. | **Read-only. Never modify.** Logic reference only. |
| `C:\Users\Admin\Code\pitchsite\cropr-mirror` | Static mirror of Cropr (multichain EVM portfolio app), route snapshots + compiled assets. Serve with `node serve.mjs` on :8099. | **Design reference only.** Never ship the word "Cropr". |

Original brief (kept locally in git-ignored `apps/app/work.md`): strip the old automation-first
surface, keep aggregation and protocol interaction, use Stellar Wallets Kit, portfolios, Soroswap
aggregator swaps with multi-DEX selection, Zenex perps, Earn (Lend & Borrow / Pools / Vaults),
bridge, history, and a separated API like `real_seidar`. Automations came back later on Seidar's
own contracts and are still dev-only/unshipped.

---

## 3. Non-negotiable rules

1. **Always commit completed work and push to `origin/main`; never deploy live until the owner
   explicitly says we are ready.** Do not run `wrangler deploy`, `wrangler pages deploy`, or
   mainnet contract deployments unless explicitly instructed. Commit messages: `area: summary`.
2. **No "Cropr" text or assets anywhere.** Everything is Seidar.
3. **No chain pickers, no theme toggle, no testnet UI** (dev testnet mode exists only for local
   development).
4. **Give straight answers** when something is not done or does not work; report gaps as
   prominently as successes.
5. **Never commit secrets.** Ignored: `.env*.local`, `services/api/.dev.vars`,
   `services/api/.cache/`, `apps/app/work.md`, `.wrangler/`, `contracts/.env.local`.
6. **Do not modify `C:\Users\Admin\Code\real_seidar`** (read-only reference).
7. **If a corepack `packageManager` line appears in the root `package.json`, revert it before
   committing** (this machine's corepack sometimes adds it).
8. **Live data only** - no mocks and no dead-end buttons; an action either executes or explains why
   it cannot.
9. **Workers safety**: never share a pending promise or module-level busy flag across requests
    without an expiry (see §8); keep Postgres (`runSchema`) and D1 (`SQLITE_SCHEMA`) schemas in
    `services/api/src/db.ts` in sync.
10. **Don't work around the permission checker.** If blocked, report it rather than killing
    processes or changing domains without explicit permission.
11. **UI verification:** use browser tooling when visual verification is genuinely needed; small
    code-only fixes do not need browser automation.

---

## 4. Repo layout

```
apps/
  app/        Next.js 15.5 static export (MUI 7, Recharts, lightweight-charts, Stellar Wallets Kit). Dev :3001.
  web/        Next.js 15 static export marketing site (MUI 7, framer-motion). Dev :3003.
  docs/       Docusaurus 3.10.2 (docs/, sidebars.ts, src/css/custom.css). Strict link checks.
  analytics/  Next.js static export analytics dashboard (reads /analytics/summary + admin adjustments). Dev :3014.
packages/
  cache/          @seidar/cache - read-through cache, single-flight, SWR; Redis / memory / Workers driver.
  positions-sdk/  Read lens over lending positions.
  tokens/         Asset registry (well-known Stellar contract addresses).
  vaults/         Vault row math (normalisation, APY from share price, sorting).
services/
  api/        Hono API. Node (src/server.ts, tsx watch, :3002) or Cloudflare Worker (src/worker.ts, wrangler.toml).
contracts/
  leverage/ receiver/  Seidar one-tx Blend leverage + flash receiver (live mainnet).
  zap/                 SeidarZap: atomic swap+action for vaults, Zenex perps, pools (audited, testnet only).
  automation/ iface/ fork/  Smart account, guard, strategy, receiver, router automation contracts (fork-tested only).
  scripts/             deploy.mjs, deploy-zap.mjs, deploy-cost*.mjs, extend-ttl.mjs, deploy-automation.mjs.
docker-compose.yml  local Postgres :5434 and Redis :6380
```

### apps/app (`apps/app`)

- **Routes** (`src/app`): `/` and `/portfolio` = Portfolio (`/dashboard` redirects); `/profile`
  (public read-only profile via `?address=G...`); `/token` (token page); `/trade` and
  `/trade/{dex,perps,bridge,predict}`, `/trade/predict/[category]` (all render `TradeSwap`, which
  picks the tab from the route); `/trade-swap/*` legacy pages redirect to `/trade*`;
  `/earn/lending&borrow[/view]`, `/earn/pools[/view]`, `/earn/vaults[/view]`; `/explore` (flag),
  `/discover` (off), `/automations` (off); `/transactions`, `/settings`, `/wallets`.
  URL-driven detail pages wrap `useSearchParams` in `<Suspense>` (required for static export).
- **Production build:** static export (`output: "export"` when not dev), `trailingSlash: false`;
  `postbuild` runs `scripts/pages-routes.mjs` (writes route `.txt` data files and
  `sw-manifest.json`). Dev mode keeps no export so rewrites work:
  - `/api/news` -> `https://app.seidar.xyz/api/news` (Cloudflare Pages Function in
    `functions/api/news.ts`; `functions/_middleware.ts` redirects `/<route>.txt` page visits back
    to the route).
  - `/live-api/*` -> `https://api.seidar.xyz/*` preview against production data, except auth /
    profile / profiles / follows / following / follow / watchlist / feed which go to local
    `http://localhost:3002`.
- **API access only through `src/lib/api.ts`** (`apiFetch`/`apiJson`, `apiBase()`): `/api/x` ->
  `${API base}/x`. Production has two addresses for the same Worker:
  `NEXT_PUBLIC_API_URL=https://api.seidar.xyz` and
  `NEXT_PUBLIC_API_FALLBACK_URL=https://seidar-api.seidar-frontend.workers.dev` (different zone/edge
  IPs). On first use the app probes `/health` on both (primary gets a 0.5 s head start), uses the
  first that answers; a GET with no response after 6 s re-probes and may race the request on the
  other address. Non-GET calls are never duplicated.
- **Service worker** (`public/sw.js` v3, registered by `AppShell` in production only): pages
  network-first with 6 s timeout then cached HTML; with neither a self-retrying offline/error page;
  `/_next/static/*` cache-first, images/fonts stale-while-revalidate; API origins never touched.
  Every cache step is best-effort (`.catch`), and `.txt` page visits redirect to the route inside
  the worker. Bump `VERSION` to wipe old caches.
- **Wallet & session** (`wallet/WalletContext.tsx`, `lib/wallets.ts`, `lib/session.ts`,
  `lib/useShared.ts`): named portfolios and linked wallets persisted in localStorage; Stellar
  Wallets Kit includes Freighter, Albedo, xBull, LOBSTR, Rabet, HANA, MetaMask (Stellar) and lazy
  WalletConnect (needs `NEXT_PUBLIC_WC_PROJECT_ID`); watch-only test hook `?watch=G...` or
  `window.seidar.watch` (disabled in production unless `NEXT_PUBLIC_ENABLE_WATCH=1`). Connecting or
  reconnecting asks for the SEP-53 signature immediately; a cancelled/failed signature removes that
  wallet and disconnects the kit. `signedIn` gates the dashboard.
- **Feature flags** (`src/lib/features.ts`, build-time): `EXPLORE_ENABLED`,
  `DISCOVER_ENABLED`, `AUTOMATIONS_ENABLED` from `NEXT_PUBLIC_ENABLE_*`.
- **Key modules**:
  - `components/layout/*`: header/nav (Trade dropdown, Earn dropdown, search dialog with tokens +
    People, Docs button, notifications bell, feedback, portfolio pill, wallet menu), AppShell,
    SmoothScroll (Lenis touch glide + pull-to-refresh), footer, version banner.
  - `components/portfolio/*`: `Portfolio`, `PortfolioColumns` (shared shell with pinned right
    action column), `PortfolioBalance`, `AssetTables`, `ProfileHeader`, `ProfileTabs` (Overview,
    Positions, Activity, Watchlist), `PublicProfile`, `EditProfileDialog`, `FollowButton`,
    `FollowingDialog`, `SharePortfolioDialog` (canvas image/video export), `PredictPositions`,
    `PerpsPositions`, `News` (Lumen Loop), `feed/*`, `watchlist/*`, locked states.
  - `components/trade/*`: `TradeSwap.tsx` (route-driven tabs), `PairChart.tsx`, `TradeLocked.tsx`,
    `perps/*` (`usePerps.ts`, `PerpsChart.tsx`, `PerpsMarketSelect.tsx`, `OrderEntry.tsx`, `PerpsAccount.tsx`).
  - `components/predict/*`: market hubs (`SpotlightHero`, category/sports/crypto hubs, fast crypto
    strip/charts), `MarketDetailView`, `PredictTradeTicket`, `PredictPositionsCard/Panel`,
    `usePredict.ts`.
  - `components/swap/*`: `SwapWidget`, `SwapOrderModeTabs`/`SwapOrderAutomations` (disabled until
    automations live), `TokenSelectDialog`, `useSwapQuote.ts`, `useSwapTokens.ts`,
    `TransferFlows.tsx` (send/receive), `LimitSlippageDialog`, `InsightsTab`, `SwapLockedWidget`.
  - `components/earn/*`: `Earn.tsx`, `LendBorrow.tsx`, `LendPool.tsx`, `Pools.tsx`, `PoolPage.tsx`,
    `PoolActionPanel.tsx`, `PoolBentoWidgets.tsx`, `PoolRange.tsx`, `Vaults.tsx`,
    `VaultDetail.tsx`, `VaultActionPanel.tsx`, `VaultBentoWidgets.tsx`, `ActionCard.tsx`
    (incl. mobile bottom dock + sheet), `ActionCard` helpers, charts.
  - `components/asset/*`: token page (`Asset.tsx`), buy/sell (`AssetTrade.tsx`), chart,
    wallet summary drawer.
  - `components/bridge/*`, `components/transactions/*`, `components/settings/*`,
    `components/automations/*` (off), `components/explore/*` (flag), `components/discover/*` (off),
    `components/agent/*` (off), `components/common/*` (DataTable, Tabs, GlassDialog, TokenLogo,
    TokenName, Skeleton/Measured, ZoomChart, etc.), `components/tx/*` (TxDialog/useTxRunner).
  - `lib/*`: `api.ts`, `tx.ts`, `wallets.ts`, `session.ts`, `useShared.ts`, `tokens.ts`,
    `avatar.ts`, `follows.ts`, `profile.ts`, `tokenWatchlist.ts`, `automation.ts`, `payment.ts`,
    `format.ts`, `features.ts`.
  - Theme tokens in `src/theme/*` (`surfaceBg.*`, `overlay.*`, `sidebar.*`, `green.main`, etc.).
    Locked-state illustrations and protocol/token/wallet logos live in `public/`.

### services/api (`services/api`)

- **Hono app** (`src/index.ts`): CORS (`CORS_ORIGINS`), per-IP rate limit, network scoping
  (`withNetwork`/testnet dev mode), all routes. Exports `startWarmers()` (Node loops) and
  `runWarmersOnce(at)` (Worker cron).
- **Route groups** (all JSON):
  - Core: `/health`, `/prices`, `/prices/chart`, `/prices/changes`, `/prices/history`, `/balances`,
    `/balances/stream` (Horizon SSE hint), `/balance`, `/positions`, `/portfolio/history`,
    `/activity`, `/history`, `/fees`, `/feedback`, `/notifications`, `/news/token`, `/feed`.
  - Auth/profiles/social: `/auth/challenge`, `/auth/verify`, `/profiles/search`, `/profiles`,
    `/profile/available`, `/profile`, `/follows`, `/following`, `/follow`, `/follow/notify`,
    `/watchlist`, `/workspace`, `/tokens/icons`, `/token/logo`, `/icon`.
  - Lending: `/lend/markets`, `/pools` (Blend / XOXNO / Precept pools), `/positions` (supports
    `?protocol=blend|xoxno|precept`), `/blend/build`, `/lending/build`, `/lending/claim`,
    `/lending/borrow-capacity`, `/lending/blend/leverage`, `/lending/blend/leverage/close`,
    `/lending/xoxno/{accounts,limits,markets,multiply}`, `/lending/migrate/blend-xoxno`.
  - DEX/pools: `/dex/pools`, `/dex/positions`, `/dex/position`, `/dex/pool/history`,
    `/dex/pool/trades`, `/dex/cl/{pool,positions,build}`, `/dex/aqua/pool`,
    `/dex/liquidity/build`.
  - Vaults: `/vaults`, `/vaults/activity`, `/vaults/detail`, `/vaults/positions`,
    `/vaults/build`, `/vaults/snapshots`, `/vaults/watches` (GET/POST/PATCH/DELETE).
  - Swap/tx: `/swap/quote`, `/swap/build`, `/swap/send`, `/swap/tokens`, `/tx/send`.
  - Bridge: `/bridge/in/{networks,quote,status,submit}`, `/bridge/out/{routes,build,status,agg-build}`,
    `/bridge/{routes,quote,deposit,submit}`.
  - Perps/Predict: `/zenex/{markets,market,candles,trades,account,build}`;
    `/predict/{geoblock,markets,fast,event,book,history,histories,crypto-live,crypto-chart,portfolio}`,
    `POST /predict/{activate,settings,buy/build,intent/advance,sell,claim,withdraw,withdraw/claim-xdr}`.
  - Automations: `/automation/*` (inert until contracts live).
  - Other: `/analytics/{summary,ping,admin/adjustments}`, `/agent/chat`, `/market/{assets,overview}`
    (Home/token/Explore data), `/asset/{holders,wallet-summary}`, `/discover/*` (off).
- **Warmers** (cron every minute on Workers; Node loops in `server.ts`):
  - every minute: prices (snapshot every 15 min), follow trade-alert scan on odd minutes.
  - every 2 min: charts (`price-chart.ts`).
  - every 5 min: DEX pools for soroswap/phoenix/sushi/aqua/comet/curve; every 5 min at m%5==2:
    vaults, Blend/XOXNO/Precept pool data, lend markets (all via `Promise.allSettled`).
  - `MARKET_WARM=1` warms `/market/*` (Home data) when needed; not set in production.
- **Modules**: `rpc.ts` (RPC fallback/rotation, `buildInvoke`, `submitAndWait`, 12xx error
  preservation), `prices.ts`, `price-chart.ts`, `positions.ts`, `pool*`/`pools.ts`, `lend-markets.ts`,
  `lending.ts`, `blend.ts`, `blend-position.ts`, `precept.ts`, `xoxno-*.ts`, `dex*.ts`,
  `aqua-cl.ts`, `sushi-cl.ts`, `lp-positions.ts`, `pool-activity.ts`, `pool-apy.ts`, `vaults.ts`,
  `vaults-list.ts`, `vault-activity.ts`, `defindex-catalog.ts`, `sentora.ts`, `august.ts`,
  `zenex.ts`, `bridge.ts`, `cctp.ts`, `intents-in.ts`, `swap.ts`/`swap-route.ts`, `aggregator-quote.ts`,
  `activity.ts`, `history.ts`, `asset-activity.ts`, `token-news.ts`, `feed.ts`, `notifications.ts`,
  `follow-alerts.ts`, `profiles.ts`, `auth.ts`, `analytics.ts`, `feedback.ts`, `fees.ts`,
  `discover.ts`, `market.ts`, `stellar-index.ts`, `token-*.ts`, `contract-price.ts`, `invoke.ts`,
  `agent.ts`, `db.ts`, `worker.ts`, `server.ts`, `worker-compat.ts`, `keeper*.ts`,
  `automation*.ts`, `smart-account-tx.ts`, `predict/*`.
- **Database (`db.ts`)**: one portable `query()` interface over Postgres (`pg`, local
  `DATABASE_URL`) or Cloudflare D1 (`useD1(binding)` in Worker). SQL uses `$n` placeholders
  (rewritten to `?n` for D1), JS-computed ISO timestamps, `inList()` instead of `ANY()`, no casts /
  `DISTINCT ON` / `INTERVAL`. D1 schema = `SQLITE_SCHEMA`; Postgres schema = `runSchema()`. Tables
  include: auth (`auth_nonces`, `auth_sessions`), profiles/follows (`profiles`, `follows`,
  `follow_trade_cursors`, `token_watchlist`, `watchlist_groups`, `user_portfolios`), predictions
  (`predict_accounts`, `predict_intents`), automation (`automation_accounts`, `automations`,
  `automation_runs`, `exchange_strategies`, `smart_accounts`, `session_grants`), vaults
  (`vault_snapshots`, `vault_watches`, `known_vaults`, `defindex_vaults`, `vault_row_cache`),
  market/data (`price_snapshots`, `wallet_snapshots`, `indexer_state`, `token_meta`, `token_icons`),
  notifications/feedback, analytics (`analytics_txs`, `analytics_wallets`, `analytics_active`,
  `analytics_adjustments`), `position_alerts`. Keep both schemas in sync.
- **Cache (`@seidar/cache`)**: `withCache(key, ttl, loader, {swr})`, `cacheGet/Set`, single-flight
  with expiring flights (`setFlightMaxMs`: Worker 25 s, Node 5 min), background SWR draining via
  `drainBackground(mark)`/`backgroundMark()`. Drivers: Redis (`REDIS_URL`), in-memory (+
  `CACHE_FILE` in dev), Worker Cache API first tier + KV second tier (KV written on change or every
  10 min; volatile keys like `prices:spot:`, `zenex:*`, `dextrades:` skip KV).
- **Worker entry (`src/worker.ts`)**: imports `worker-compat.ts` first (strips fetch/Request
  `cache` modes workerd rejects - axios breaks Allbridge/Aquarius without it), binds cache driver
  (Cache API -> KV), D1, feedback mailer, and runs `runWarmersOnce` on the minute cron inside
  `waitUntil` alongside `drainBackground`.

### packages/* and contracts/*

- `packages/cache`, `packages/positions-sdk`, `packages/tokens`, `packages/vaults`; rebuild with
  `npx tsc -b tsconfig.json` after editing.
- **`contracts/leverage` + `contracts/receiver`**: one-tx Blend v2 leverage `open`/`close`;
  no admin/fees/upgrade, flash-loan receiver, audited internally/externally, live mainnet
  (see §5). `contracts/AUDIT.md` has the threat model and history.
- **`contracts/zap`** (`SeidarZap`): stateless, no admin/fees/upgrade; `zap_vault_deposit`,
  `zap_vault_withdraw`, `zap_zenex_open`, and pool `zap_pool_deposit` / `zap_pool_withdraw`
  (swap then generic `PoolCall`, bounded `PoolPull`, refunds, optional LP-share sweep). Deep audit
  `contracts/zap/AUDIT.md` (Z-01..Z-09 resolved), 31/31 tests. Testnet deploy
  2026-12-12 at `CDKWZSZJZ4FNWH5PHNLHR3AQFMJLX3PTS2FVWLGPCYKWLXL5R4XRQQN5`; mainnet not deployed.
  `contracts/zap/README.md` status line is stale (says not deployed on testnet).
- **`contracts/automation`** (`account`, `guard`, `strategy`, `receiver`, `router`, `iface`,
  `fork`): OZ smart account + policy guard + keeper rules; fourth-pass audit added admin fees,
  debt switch, 5-DEX LP exit including Aqua CLMM and Sushi V3 LpExit, grandfathering fee caps.
  **Not deployed mainnet, not externally audited**; `contracts/automation/SECURITY.md` +
  `contracts/AUDIT.md`; `contracts/automation/networks.json` mainnet automation addresses null.
  `contracts/scripts/deploy-automation.mjs` exists for when approved.

---

## 5. Production and deployment

Cloudflare account: `7e98bc4bfd2c05a039ac47395702d2db`.

| Host | Cloudflare resource | Deploy command (manual, owner-gated) |
|---|---|---|
| `seidar.xyz`, `www.seidar.xyz` | Pages `seidar-web` | `cd apps/web && npm run build`, then `npx wrangler pages deploy out --project-name seidar-web --branch main` |
| `docs.seidar.xyz` | Pages `seidar-docs` | `cd apps/docs && npm run build`, then `npx wrangler pages deploy build --project-name seidar-docs --branch main` |
| `app.seidar.xyz` | Pages `seidar-app` (+ `functions/`) | `cd apps/app && npm run build`, then from `apps/app`: `npx wrangler pages deploy out --project-name seidar-app --branch main` |
| `analytics.seidar.xyz` | Pages `seidar-analytics` | `cd apps/analytics && npm run build`, then `npx wrangler pages deploy out --project-name seidar-analytics --branch main` |
| `api.seidar.xyz` | Worker `seidar-api`, D1 `seidar-db`, KV `seidar-cache`, cron `* * * * *` | `cd services/api && npx wrangler deploy` |

- Worker config (`services/api/wrangler.toml`): `main = "src/worker.ts"`, Node compat,
  `workers_dev = true`, custom domain `api.seidar.xyz`, `compatibility_date = "2026-08-08"`,
  observability enabled, KV binding `CACHE`, D1 binding `DB` (`seidar-db`), `send_email` binding
  `FEEDBACK_EMAIL` (allowed destination `feedback@seidar.xyz`).
- **Worker vars:** `CORS_ORIGINS` = app.seidar.xyz, seidar-app.pages.dev, analytics.seidar.xyz,
  seidar-analytics.pages.dev, http://localhost:3014; rate limits (`API_RL_LIMIT=120`,
  `API_RL_QUOTE_LIMIT=600`, `API_RL_WINDOW_MS=60000`); `FEEDBACK_TO=feedback@seidar.xyz`;
  `XOXNO_REFERRAL_ID=2`; `BLEND_LEVERAGE_CONTRACT` (below). Optional `PREDICT_FEE_BPS` (clamped
  to 6..15, default 10) and `BRIDGE_RPC_<CHAIN>` overrides.
- **Worker secrets** (set via `wrangler secret bulk`; local values only in
  `services/api/.env.local` / `.dev.vars`, never committed): `SOROSWAP_API_KEY`,
  `DEFINDEX_API_KEY`, `RPC_URL`, `ANALYTICS_ADMIN_TOKEN`; Predict needs `PRIVY_APP_ID`,
  `PRIVY_APP_SECRET`, `NEXT_PUBLIC_PRIVY_APP_ID` (the API reads this too), `PIMLICO_API_KEY`,
  `POLYGON_RPC_URL` (optional override), `POLY_BUILDER_API_KEY`, `POLY_BUILDER_PASSPHRASE`,
  `POLY_BUILDER_SECRET`, `POLY_RELAYER_API_KEY`, `POLY_RELAYER_API_KEY_ADDRESS`; agent needs
  `ANTHROPIC_API_KEY`.
- **App build env** (`apps/app/.env.production`): `NEXT_PUBLIC_SITE_URL=https://seidar.xyz`,
  `NEXT_PUBLIC_DOCS_URL=https://docs.seidar.xyz`, `NEXT_PUBLIC_X_URL=https://x.com/droppolabs`,
  `NEXT_PUBLIC_API_URL=https://api.seidar.xyz`,
  `NEXT_PUBLIC_API_FALLBACK_URL=https://seidar-api.seidar-frontend.workers.dev`,
  `NEXT_PUBLIC_ENABLE_EXPLORE=0`, `NEXT_PUBLIC_ENABLE_DISCOVER=0`,
  `NEXT_PUBLIC_ENABLE_AUTOMATIONS=0`. `apps/app/.env.development` sets Explore=1, Discover=0,
  Automations=0. `NEXT_PUBLIC_WC_PROJECT_ID` (Reown/WalletConnect) and
  `NEXT_PUBLIC_PRIVY_APP_ID` live in git-ignored local env files.
- **Feedback:** `POST /feedback` sends through `FEEDBACK_EMAIL` to `feedback@seidar.xyz` (Email
  Routing forwards to owner's Gmail; Email Sending onboarded; up to 4 images, 2 MB total). Email
  Routing also has `hello@seidar.xyz` - leave it alone.
- **Leverage (live mainnet, deployed 2026-11-02):** `seidar-leverage`
  `CB2XUBNX5WI77MAPZ76X67CUPWGOGDFBK7TIBQ2UTFAVGTIPFTTQCOMZ`, receiver
  `CA2DDRJS5W57WRSEXJJX7V62KXXPFO4IXF5NSPU7PZOOO7JUP6ZNXTTC`; set as `BLEND_LEVERAGE_CONTRACT`
  in `wrangler.toml`. `POST /lending/blend/leverage` and `/lending/blend/leverage/close` build one
  tx each when configured (health floor 1.3, min_hf 1.29); fallback loop exists when not
  configured. Extend contract TTL periodically with
  `node contracts/scripts/extend-ttl.mjs <contract> 120 --send` (~every 100 days). Deployer key is
  in git-ignored `contracts/.env.local`.
- **Zap deployment (pending owner approval):** `node contracts/scripts/deploy-zap.mjs mainnet`
  (fee simulation ~29.48 XLM in `contracts/zap/AUDIT.md`), then set `ZAP_CONTRACT` on the API and
  `NEXT_PUBLIC_ZAP_CONTRACT` in the app, and wire the builders/UI first (§0).
- **Workers plan:** Workers Paid is active (Free-plan CPU/subrequest limits are not relevant).
- **DNS:** Wrangler's token cannot edit DNS; use the Cloudflare dashboard (owner signed in). Never
  touch the unrelated `droppo-labs` Pages project. `app.seidar.xyz` CNAME points to
  `seidar-app.pages.dev`.
- **Production logs:** Worker Observability is enabled; read stored events through the Cloudflare
  dashboard (wrangler OAuth has no observability scope). Pages/zone traffic is read from the same
  dashboard via GraphQL `httpRequestsAdaptiveGroups` filtered by hostname; ignore anomalous 504s.
- **Rules:** Never deploy from an agent without the owner explicitly saying we are ready. Pushing
  to `origin/main` is expected; deploying is not.

---

## 6. Local development

```bash
docker compose up -d db redis          # Postgres :5434, Redis :6380 (real_seidar uses 5433/6379)
npx tsc -b tsconfig.json               # build packages after editing packages/*
npm run dev --workspace @seidar/api    # API :3002 (tsx watch --env-file=.env.local src/server.ts)
cd apps/app && npx next dev -p 3001    # app (dev flags in .env.development)
cd apps/web && npx next dev -p 3003    # marketing site (3000 often taken by WSL)
cd apps/docs && npm start              # docs
cd apps/analytics && npx next dev -p 3014
cd services/api && npx wrangler dev --port 8787 --test-scheduled   # Worker runtime + local D1/KV (.dev.vars)
```

- **Checks before commit:**
  - App: `cd apps/app && npx tsc --noEmit && npx next lint --dir src`
  - API: `cd services/api && npx tsc --noEmit -p .` and `npm test --workspace @seidar/api`
    (currently 152/152) and `npm test --workspace @seidar/cache` (7/7).
  - Packages changed: `npx tsc -b tsconfig.json`.
  - Docs changed: `cd apps/docs && npm run build` (fails on broken link/anchor by design).
  - Contracts: leverage fork `cargo test --release -p seidar-leverage-fork-tests`; zap
    `cargo test -p seidar-zap` and `stellar contract build --package seidar-zap` (plain
    `cargo build` refuses); automation fork suite in `contracts/fork`.
  - `git status --short` clean of secrets/artifacts; no `packageManager` line in root `package.json`.
- **Stop the app/web dev server before `next build`:** they share `.next`; `NEXT_DIST_DIR=.next-build`
  beside a running dev server is also unsafe (it touches watched files and can corrupt the dev
  server's client manifest). Stop, move `.next` if broken, restart, hard-refresh.
- **Test wallet (read-only mainnet):**
  `GDL75PXBUUMD43KPEMAIVHJVP2KG3EQCPJ3NYKK444M55FXAD6RKOZCJ` (XLM, ~2.9M BLND, Blend supplies,
  Zenex credit ~0.067 USDC). Open the app with `?watch=G...` in dev.
- Dev server rewrites: see §4 (`/live-api`, `/api/news`).
- Worker runtime testing: use local `wrangler dev --port 8787 --test-scheduled` with `.dev.vars`
  for D1/KV/cron behavior.
- Contract deploys are manual and owner-gated; never run mainnet deploy scripts from an agent.

---

## 7. Protocol and integration facts

- **Zenex (perps):** market `xlm-usd` (trading `CAOZCITW...`, vault `CB2MX4WX...`, collateral
  USDC). No order book: orders are created on-chain and filled by keepers at Chainlink oracle price
  + fee (0.06% dominant side / 0.04%) + impact (`notional^2 / impactScalar`, capped 10%). Max
  leverage 20x, init margin 5%, maintenance 2%, max position $500, exec fee $0.01, liq fee 0.5%.
  TP = LimitDecrease (kind 4), SL = StopDecrease (kind 5); open + TP/SL via router multicall
  (`authMode: record_allow_nonroot`). Claimable credit = earned funding credited at settlement plus
  payouts that could not be transferred (e.g. no trustline); `claim_credit` pays it, no fee. API
  validates size/position caps and leverage/margin up front because Zenex checks leverage at fill
  time; orders moving margin need >= min order margin (1 USDC). Expired unfilled orders are flagged
  from the ledger; the app shows Reclaim (cancel_order refunds escrowed keeper fee + margin).
  Chart resolutions 5/15/60/240/D; candles from Zenex public API (`api.zenex.trade/v1/...`,
  TradingView UDF); rendering uses free TradingView Lightweight Charts (Zenex app uses licensed
  Charting Library; there is no Zenex TradingView symbol). Contract calls in `services/api/src/zenex.ts`
  mirror zenex-sdk-js (not installed: git dependency). `docs.zenex.trade` llms.txt and
  `stellar contract info interface --id <contract> --network mainnet` are references.
- **Templar Precept (lending):** Soroban Blend v2 fork; pools come from pinned mainnet pools plus
  Templar's registry
  (`https://raw.githubusercontent.com/Templar-Protocol/precept/main/registry/mainnet.jsonl`,
  cached). Precept keeps Blend v2's pool ABI (`get_config`, `get_reserve_list`, `get_reserve`) but
  disables flash loans, backstop fees and BLND emissions, so `precept.ts` reads pools/positions
  directly via `sorobanView` + `getLedgerEntries` with Blend v2's exact 3-slope interest-rate math.
  Protocol is `"precept"` in `/pools`, `/positions`, `/lending/build`; mainnet only; listed in
  Lend & Borrow alongside Blend and XOXNO. Pinned pools include Gami earnUSDC/USDC, USPC/USDC,
  deJAAA/USDC, XLM/USDC.
- **Blend:** isolated pools (Fixed, Fixed v2.1, YieldBlox, Orbit, Etherfuse, Solv...); Seidar
  supplies as collateral (`SupplyCollateral`); pool statuses show On ice / Frozen / In setup; BLND
  claims are per pool (Fixed v2.1 claim fails because its backstop holds 0 BLND - not our bug).
  One-tx leverage uses the mainnet contract above; fallback loop up to 8 rounds uses
  `borrowCapacity` at interim health 1.1. `/positions` `blendPools[pool]` exposes
  `effCollateralUsd`/`effDebtUsd` for the app's after-values. LendMarket shows after-values for
  supply/borrow/withdraw/repay/leverage/close; Net APY is `sum(supplyUsd*apy) -
  sum(borrowUsd*apy)` divided by net supplied (BLND excluded). Collateral figure is currently
  Yes/No (owner later wants collateral amount "50 XLM of 150").
- **XOXNO:** hubs of spokes; positions live in a numbered account (NFT), first Supply opens it.
  Their swap aggregator (`stellar-swap.xoxno.com`, used by Multiply and swap routing) supports
  on-chain referral ids (`XOXNO_REFERRAL_ID=2`, issued by XOXNO; fees claimed via
  `claim_referral_fees`). Integrator API is keyless. `@xoxno/sdk-js` >= 1.0.234 accepts a C...
  smart account as caller with its G... owner as `sourceAccount`; XOXNO builders pass that directly
  and rely on `invokeFor` accepting C... callers. XOXNO quote routes containing Curve are rejected
  until its router upgrade. XOXNO is mainnet only. Their lending has no backstop (bad debt written
  down on suppliers); no DefiLlama audit listed. Multiply: controller `multiply` with aggregator
  route, new account per position, health floor 1.3.
- **Swap / DEX routing:** best net quote from Soroswap aggregator (`SOROSWAP_API_KEY`) and XOXNO
  aggregator (keyless, mainnet only). Soroswap protocol list includes soroswap, phoenix, aqua,
  sdex, sushi; app/pool data also reads Comet and Curve. Phoenix has no XLM->USDC route. Seidar
  adds no fee to normal swaps (Predict builder fee and automation router fee are separate).
- **Pools:** Soroswap, Aquarius (incl. CLMM positions/deposit), Phoenix, Sushi V3 concentrated
  liquidity, Comet, Curve; `/dex/*` handles pool positions, history/trades, CL builds, Aqua pool,
  liquidity builds. Pool APY includes realised fee APY for Soroswap/Phoenix/Sushi V3
  (`pool-apy.ts`). Pool zap wiring is pending (single tx via `SeidarZap`).
- **Vaults:** DeFindex = full on-chain factory catalogue (many vaults; cold build can take
  minutes, cron-warmed); Upshift = Gami earnUSDC/earnXLM (Merkl APR, ~2-day withdrawal queue);
  Sentora = principal deposit vaults XLM/USDC/PYUSD + Evergreen USDC share vault `sentUSDC`
  (ERC-4626, 13-decimal shares, Merkl APR, liquid). Sources: DefiLlama adapter
  `projects/stellarDefiHub`, Merkl `api.merkl.xyz/v4/opportunities/?chainId=4`. Other copies of the
  deposit-vault wasm are test deployments and are excluded.
- **Bridge:** multi-route inbound and outbound:
  - Allbridge Core - CCTP V2 (resumed direct Stellar USDC routes) and NEAR Intents (chains/tokens
    -> USDC/XLM on Stellar; quote -> one-time deposit address + memo, user sends on source chain or
    browser EVM wallet, solvers deliver).
  - LayerZero V2 - Ondo USDY (Ethereum USDY -> Stellar USDY, 1:1 burn/mint).
  - Circle CCTP V2 - forwarding outbound Stellar USDC to 9 chains with gasless destination mint;
    inbound Predict flows use CCTP V2 too (`cctp.ts`).
  - USDC needs a trustline (never auto-added by the API; UI offers "ADD USDC TRUSTLINE FIRST"
    where relevant). EVM RPC defaults can be overridden with `BRIDGE_RPC_<CHAIN>`.
- **Predict (Polymarket on Stellar):** each Stellar wallet gets a Privy embedded EOA (policy
  scoped) and a Polygon Gnosis Safe (deployed via Polymarket relayer), plus Polymarket CLOB API
  credentials stored in D1/Postgres (`predict_accounts`); intents in `predict_intents`. Server
  signs CLOB orders and submits via relayer; Stellar <-> Polygon USDC moves through Circle CCTP V2
  (`STELLAR_CCTP_DOMAIN=27`, `POLYGON_CCTP_DOMAIN=7`); Stellar Soroban mint_and_forward XDR built
  via `predict/bridge.ts`. Market data from Gamma (`gamma-api.polymarket.com`), CLOB
  (`clob.polymarket.com`), Data API (`data-api.polymarket.com`), relayer v2, Iris (`iris-api.circle.com`),
  Privy v1. All `/predict/*` mutations require the Stellar wallet session (`Authorization:
  Bearer ...`, SEP-53). The client also checks `/predict/geoblock` and disables order placement
  when blocked (server enforces). USDC on Polygon uses Native USDC / USDC.e / pUSD (Predict
  Credit); builder fee clamped 6-15 bps (default 10). Constants and addresses live in
  `services/api/src/predict/constants.ts`.
- **Data sources:** Stellar Expert now returns 402 Payment Required for many endpoints (single
  assets, contract events, accounts, ledger stats); only asset lists/search stay free. Most callers
  moved to **Stellar Index** (`api.stellarindex.io/v1`, keyless, `stellar-index.ts`): Blend factory
  deploy events, token images, BENJI, daily network throughput. Its holders endpoint only sees
  trustlines and `balance_entries` keeps withdrawers, so **vault depositors** are replayed from
  vault events and shown only if they sum exactly to total supply (Gami/Evergreen) or
  `TotalPrincipal` (Sentora deposit vaults). Gami/Evergreen share-price history and realised APY
  come from August (`api.augustdigital.io`, `august.ts`); Gami performance fee is 10%. News card
  reads **Lumen Loop** (RSS + JSON-LD page list, dated via sitemap, filtered to financial
  headlines; fetched sequentially because parallel fetch hung on sitemap in Workers). BENJI has
  never traded on the DEX (no price chart); priced at $1 NAV. Token metadata/icons use Soroswap
  token list, pinned registry, Stellar Index and local cache; `token-icons.ts`/`token-logo.ts`.
- **Token page / asset Buy-Sell:** token page supports `?token=CODE:ISSUER` (or `?asset=`),
  `CODE:CONTRACT` for Soroban-only assets, and `XLM`; market orders use the Swap quote hook.
  Token names link via `common/TokenName.tsx` (Ctrl/middle-click opens new tab). Market data
  (`market.ts`, `components/market/marketData.tsx`) still serves `useMarketAssets`, token page,
  Tokens tab, feed and Explore; category registry verified issuers lives there. Soroban-only
  tokens priced from XOXNO oracle with supply from `total_supply`; holders/volume unavailable.
  Market cap: XLM from CoinGecko, others issued supply x price (can overstate, e.g. SHX). Stellar
  Expert `volume7d` is USD x 1e7. BENJI logo is `public/tokens/benji.png`.
- **Auth/profiles:** SEP-53 challenge/verify -> 7-day bearer session token stored hashed;
  nonces 10 minutes single-use; `auth.ts` `SESSION_TTL_MS`. Profiles: username + avatar, follows
  with `notify` flag; follow-trade-alert cron scans Horizon operations for followed wallets with
  alerts on. Watchlist synced to wallet when signed in and mirrored in localStorage.
- **Trustlines:** never auto-added by the API; a missing one surfaces as "Missing trustline...".

---

## 8. Workers runtime rule: never share a pending promise across requests without an expiry

On Workers a promise belongs to the request that started it. When that request ends (client gone,
or `waitUntil` cut off 30 s after the response) the runtime cancels its I/O and the promise never
settles. Any other request awaiting it hangs until its client gives up, and a module-level
flag/slot/memo set by it never resets. This caused the 2026-10-30 hang incident. Every shared
promise or "in progress" marker must carry a timestamp and expire:

- `@seidar/cache` single-flight (`withCache`, exported `singleFlight`): flights expire after
  `setFlightMaxMs` (Worker 25 s; Node default 5 min); joiners stop waiting then and load
  themselves.
- `drainBackground(mark)`: each request/cron drains only background work started after its
  `backgroundMark()`, never another request's possibly-dead work.
- `rpc.ts` gate: slots expire after 45 s, wait for slot max 4 s, each RPC attempt has a 20 s
  deadline then rotates endpoints.
- `boundedScan` (positions/vault positions): runs in `runInBackground`; a scan older than 50 s is
  replaced. `db.ts` `ensureSchema` retries an attempt still pending after 15 s.
- `prices.ts` refresh marks and `token-icons.ts` `fill` expire too.
- Background work after a response must go through `runInBackground` (bare `void p` is cancelled).
- New module-level `Map<string, Promise>`, boolean busy flags, or memoised promises must follow
  this rule.

---

## 9. Open work / next steps

1. **Wire SeidarZap (mainnet pending owner approval).**
   - API: add zap mode to `/dex/cl/build` (`cl_deposit`) and `/dex/liquidity/build` (`deposit`)
     and withdrawal routes to build one transaction using `zap_pool_deposit` /
     `zap_pool_withdraw`; decompose existing swap/pool op builders (`dex-liquidity.ts`,
     `aqua-cl.ts`, `sushi-cl.ts`, `swap.ts`) into `SwapCall` / `PoolCall` (contract address, fn
     name, args ScVals). Configure `ZAP_CONTRACT`.
   - App `PoolActionPanel.tsx`: pay/withdraw token picker lists all wallet tokens
     (`TokenSelectDialog`) once wired, with live quote (`useSwapQuote`) to the pool leg; submit
     goes through zap build. Configure `NEXT_PUBLIC_ZAP_CONTRACT`.
   - Owner requirement: pools must be ONE transaction through the contract. Until wired, keep the
     picker limited to pool tokens.
   - Vault/Perps zap wiring (single tx for multi-asset vaults/perps open with TP/SL) is also
     pending; check vault compatibility (zap audit notes single-asset DeFindex limitation).
   - Update stale `contracts/zap/README.md` status/entrypoints when editing.
2. **Automation contracts + keeper:** mainnet deploy + external audit pending (owner). Mainnet
   addresses are null in `contracts/automation/networks.json`; API `automationConfig().enabled`
   false until env/addresses configured; keeper process needs `KEEPER_SECRET` / `TESTNET_KEEPER_SECRET`
   matching `SEIDAR_KEEPER` and `SEIDAR_*` addresses, one per network. Keep swap Limit/DCA and
   `/automations` UI disabled until live.
3. **Leverage contract:** confirm one small real signed open + close from owner wallet; keep TTL
   extended (~every 100 days) and check deployer leftover.
4. **Docs:** update `apps/docs` for Predict, Templar Precept, Explore (when shipped), current
   `/trade` routes, current Portfolio/social features; remove leftover `features/home.md` and
   stale references. Docs build must stay link-clean.
5. **Feature flags:** Explore is dev-only (`NEXT_PUBLIC_ENABLE_EXPLORE=1` dev, `0` prod); Discover
   code is kept but off; Agent needs `ANTHROPIC_API_KEY` and is off in UI.
6. **Small known items:**
   - LendMarket Collateral figure: show collateral amount ("50 XLM of 150") instead of Yes/No
     (owner asked to keep in mind).
   - Vault snapshots use an in-memory hourly guard, so multiple Workers isolates may each write one.
   - D1 starts empty: price history / 24h change from own snapshots fill in over a day.
   - `apps/app/src/components/portfolio/TokensList.tsx` is intentionally kept in the codebase so
     the Tokens tab can be restored later.
   - Lint warnings: `TransferFlows.tsx` missing `route` hook dep; `PerpsChart.tsx` ref cleanup
     warnings.
   - Root `package.json` must not carry a corepack `packageManager` line at commit time.
7. **Verification checklist before commit:**
   - App `npx tsc --noEmit` + `npx next lint --dir src`; API `npx tsc --noEmit -p .` + tests;
     packages `npx tsc -b tsconfig.json` if touched; docs `npm run build` if touched.
   - Check `git status --short` has no secrets/build artifacts; revert any corepack `packageManager`.
   - `git commit` (`area: summary`) and push to `origin/main`; **do not deploy** without explicit
     owner approval.
