import type { NextConfig } from "next";

const dev = process.env.NODE_ENV === "development";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Static export for production. `next dev` runs without it so the rewrite below can apply.
  ...(dev ? {} : { output: "export" as const }),
  // NEXT_DIST_DIR lets a production build run beside `next dev` without sharing its .next folder.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  trailingSlash: false,
  images: { unoptimized: true },
  // /api/news is a Cloudflare Pages Function (functions/api/news.ts) that `next dev` can't run, so
  // locally the News card showed "No news found". In dev only, borrow the live one.
  ...(dev && {
    // Keep dev-compiled routes and their loading boundaries warm longer so navigating across
    // multiple routes does not evict chunks mid-session and trigger ChunkLoadError timeouts.
    onDemandEntries: {
      maxInactiveAge: 5 * 60 * 1000,
      pagesBufferLength: 20,
    },
    async rewrites() {
      return [
        { source: "/api/news", destination: "https://app.seidar.xyz/api/news" },
        // Preview against live data when the local API can't reach its sources: run `next dev` with
        // NEXT_PUBLIC_API_URL=http://localhost:3001/live-api (same origin, so no CORS).
        // …except what isn't live yet (sign-in, profiles, watchlist): the local API and its Postgres.
        ...["auth/:path*", "profile/:path*", "profile", "profiles", "follows", "following", "follow", "watchlist", "feed"].map((p) => ({ source: `/live-api/${p}`, destination: `http://localhost:3002/${p}` })),
        { source: "/live-api/:path*", destination: "https://api.seidar.xyz/:path*" },
      ];
    },
  }),
};

export default nextConfig;
