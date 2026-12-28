// Feature flags, fixed at build time (NEXT_PUBLIC_*). Unreleased features are on in `next dev`
// (.env.development) and off in production builds until they ship.


/** Explore (curated market page). Dev only for now. */
export const EXPLORE_ENABLED = process.env.NEXT_PUBLIC_ENABLE_EXPLORE === "1";

/** Discover (browse any wallet, see its risk and P&L, copy its positions). Dev only for now. */
export const DISCOVER_ENABLED = process.env.NEXT_PUBLIC_ENABLE_DISCOVER === "1";

/** Automations (smart account + guard + keeper: protection, limit orders, DCA…). Dev only until
 *  the audited contracts are deployed; the API's /automation/* routes are also inert until then. */
export const AUTOMATIONS_ENABLED = process.env.NEXT_PUBLIC_ENABLE_AUTOMATIONS === "1";

/** Prediction markets (Polymarket via Polygon Safe + CCTP). On hold behind a build-time flag. */
export const PREDICT_ENABLED = process.env.NEXT_PUBLIC_ENABLE_PREDICT === "1";

/** Live Feed tab in the portfolio action card. Visible in dev mode only until enabled for production. */
export const FEED_ENABLED = process.env.NEXT_PUBLIC_ENABLE_FEED === "1";
