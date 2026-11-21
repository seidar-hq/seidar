"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Typography from "@mui/material/Typography";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";

const CHECK_INTERVAL_MS = 3 * 60_000;
const MIN_CHECK_GAP_MS = 30_000;

async function fetchManifestVersion(): Promise<string | null> {
  try {
    const res = await fetch(`/sw-manifest.json?t=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) return null;
    const data = (await res.json()) as { version?: unknown };
    return typeof data?.version === "string" && data.version ? data.version : null;
  } catch {
    return null;
  }
}

/**
 * Floating bottom-center pill shown only when a newer production build has genuinely been deployed
 * since this tab opened.
 */
export default function VersionBanner() {
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const initialVersion = useRef<string | null>(null);
  const lastChecked = useRef(0);

  useEffect(() => {
    let mounted = true;

    // Strip any temporary cache-bust parameter after a version refresh reload.
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has("_v")) {
        url.searchParams.delete("_v");
        const clean = `${url.pathname}${url.search}${url.hash}`;
        window.history.replaceState(null, "", clean || "/");
      }
    } catch {
      /* ignore URL errors */
    }

    const check = async (force = false) => {
      const now = Date.now();
      if (!force && now - lastChecked.current < MIN_CHECK_GAP_MS) return;
      lastChecked.current = now;
      const v = await fetchManifestVersion();
      if (!mounted || !v) return;
      if (initialVersion.current === null) {
        initialVersion.current = v;
      } else if (v !== initialVersion.current) {
        setUpdateAvailable(true);
      }
    };

    void check(true);

    const interval = setInterval(() => void check(), CHECK_INTERVAL_MS);
    const onFocus = () => void check();
    const onVisibility = () => {
      if (document.visibilityState === "visible") void check();
    };
    // Verify against sw-manifest.json on chunk errors so dev HMR or transient glitches never show false banners.
    const onError = (e: ErrorEvent) => {
      if (/Loading chunk [\w-]+ failed|ChunkLoadError/i.test(e.message || "")) void check(true);
    };
    const onRejection = (e: PromiseRejectionEvent) => {
      const msg = e.reason instanceof Error ? e.reason.message : String(e.reason ?? "");
      if (/Loading chunk [\w-]+ failed|ChunkLoadError/i.test(msg)) void check(true);
    };

    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);

    return () => {
      mounted = false;
      clearInterval(interval);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);

  const handleRefresh = useCallback(async () => {
    if (refreshing) return;
    setRefreshing(true);

    const cleanup = (async () => {
      try {
        if ("caches" in window) {
          const keys = await caches.keys();
          await Promise.all(keys.filter((k) => k.startsWith("seidar-")).map((k) => caches.delete(k)));
        }
        if ("serviceWorker" in navigator) {
          const regs = await navigator.serviceWorker.getRegistrations();
          await Promise.all(
            regs.map(async (reg) => {
              await reg.update().catch(() => {});
              reg.waiting?.postMessage({ type: "SKIP_WAITING" });
            }),
          );
        }
      } catch {
        /* ignore cleanup failures and proceed with hard navigation */
      }
    })();

    await Promise.race([cleanup, new Promise<void>((r) => setTimeout(r, 1500))]);

    const url = new URL(window.location.href);
    url.searchParams.set("_v", String(Date.now()));
    window.location.replace(url.toString());
  }, [refreshing]);

  if (!updateAvailable) return null;

  return (
    <Box
      role="status"
      aria-live="polite"
      sx={(t) => ({
        position: "fixed",
        bottom: { xs: "1rem", sm: "1.5rem" },
        left: "50%",
        transform: "translate3d(-50%, 0, 0)",
        zIndex: t.zIndex.snackbar,
        display: "inline-flex",
        alignItems: "center",
        gap: "0.5625rem",
        height: "2.875rem",
        pl: "1rem",
        pr: "0.4375rem",
        borderRadius: "999rem",
        backgroundColor: t.palette.surfaceBg.section,
        border: "0.0625rem solid rgba(255, 255, 255, 0.10)",
        boxShadow: "0 0.75rem 2.25rem rgba(0, 0, 0, 0.55)",
        whiteSpace: "nowrap",
        willChange: "transform, opacity",
        "@keyframes seidarVersionSlideUp": {
          "0%": { opacity: 0, transform: "translate3d(-50%, 3.5rem, 0) scale(0.94)" },
          "58%": { opacity: 1, transform: "translate3d(-50%, -0.3125rem, 0) scale(1.015)" },
          "78%": { opacity: 1, transform: "translate3d(-50%, 0.1rem, 0) scale(0.996)" },
          "100%": { opacity: 1, transform: "translate3d(-50%, 0, 0) scale(1)" },
        },
        animation: "seidarVersionSlideUp 580ms cubic-bezier(0.22, 1, 0.36, 1) both",
        "@media (prefers-reduced-motion: reduce)": { animation: "none" },
      })}
    >
      <InfoOutlinedIcon sx={{ fontSize: "1.0625rem", color: "grey.200", flexShrink: 0 }} />
      <Typography sx={{ fontSize: "0.875rem", fontWeight: 500, letterSpacing: "-0.005em", color: "common.black", mr: "0.3125rem" }}>
        New version available
      </Typography>
      <ButtonBase
        onClick={() => void handleRefresh()}
        disabled={refreshing}
        sx={{
          height: "2rem",
          px: "0.9375rem",
          borderRadius: "999rem",
          backgroundColor: "#FFFFFF",
          color: "#141414",
          fontSize: "0.8125rem",
          fontWeight: 600,
          lineHeight: 1,
          transition: "background-color 150ms ease, transform 150ms ease, opacity 150ms ease",
          "&:hover": { backgroundColor: "#EAEAEA" },
          "&:active": { transform: "scale(0.97)" },
          "&.Mui-disabled": { opacity: 0.75, backgroundColor: "#EAEAEA", color: "#141414" },
        }}
      >
        {refreshing ? "Refreshing…" : "Refresh"}
      </ButtonBase>
    </Box>
  );
}
