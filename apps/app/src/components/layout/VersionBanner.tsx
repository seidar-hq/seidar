"use client";

import { useEffect, useRef, useState } from "react";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Typography from "@mui/material/Typography";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";

const CHECK_INTERVAL_MS = 3 * 60_000;
const MIN_CHECK_GAP_MS = 30_000;

async function fetchManifestVersion(): Promise<string | null> {
  try {
    const res = await fetch("/sw-manifest.json", { cache: "no-store" });
    if (!res.ok) return null;
    const data = (await res.json()) as { version?: unknown };
    return typeof data?.version === "string" && data.version ? data.version : null;
  } catch {
    return null;
  }
}

/**
 * Floating bottom-center pill shown when a newer production build has been deployed since this tab
 * opened (or when a dynamic chunk fails to load after a deploy).
 */
export default function VersionBanner() {
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const initialVersion = useRef<string | null>(null);
  const lastChecked = useRef(0);

  useEffect(() => {
    let mounted = true;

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
    const onError = (e: ErrorEvent) => {
      if (/Loading chunk [\w-]+ failed|ChunkLoadError/i.test(e.message || "")) setUpdateAvailable(true);
    };
    const onRejection = (e: PromiseRejectionEvent) => {
      const msg = e.reason instanceof Error ? e.reason.message : String(e.reason ?? "");
      if (/Loading chunk [\w-]+ failed|ChunkLoadError/i.test(msg)) setUpdateAvailable(true);
    };
    const onManualTrigger = () => setUpdateAvailable(true);

    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    window.addEventListener("seidar:new-version", onManualTrigger);

    return () => {
      mounted = false;
      clearInterval(interval);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
      window.removeEventListener("seidar:new-version", onManualTrigger);
    };
  }, []);

  if (!updateAvailable) return null;

  return (
    <Box
      role="status"
      aria-live="polite"
      sx={(t) => ({
        position: "fixed",
        bottom: { xs: "1rem", sm: "1.5rem" },
        left: "50%",
        transform: "translateX(-50%)",
        zIndex: t.zIndex.snackbar,
        display: "inline-flex",
        alignItems: "center",
        gap: "0.625rem",
        height: "3.125rem",
        pl: "0.9375rem",
        pr: "0.5rem",
        borderRadius: "999rem",
        backgroundColor: "#17181C",
        border: `0.0625rem solid ${t.palette.overlay.white16}`,
        boxShadow: "0 0.75rem 2.25rem rgba(0, 0, 0, 0.55)",
        backdropFilter: "blur(16px)",
        WebkitBackdropFilter: "blur(16px)",
        whiteSpace: "nowrap",
        "@keyframes seidarVersionIn": {
          from: { opacity: 0, transform: "translate(-50%, 0.5rem)" },
          to: { opacity: 1, transform: "translate(-50%, 0)" },
        },
        animation: "seidarVersionIn 260ms cubic-bezier(.22,.9,.3,1) both",
      })}
    >
      <InfoOutlinedIcon sx={{ fontSize: "1.125rem", color: "grey.200", flexShrink: 0 }} />
      <Typography sx={{ fontSize: "0.875rem", fontWeight: 500, color: "common.black", mr: "0.375rem" }}>
        New version available
      </Typography>
      <ButtonBase
        onClick={() => window.location.reload()}
        sx={{
          height: "2.125rem",
          px: "1rem",
          borderRadius: "999rem",
          backgroundColor: "#FFFFFF",
          color: "#111215",
          fontSize: "0.8125rem",
          fontWeight: 600,
          transition: "background-color 150ms ease, transform 150ms ease",
          "&:hover": { backgroundColor: "#E8EAEE" },
          "&:active": { transform: "scale(0.98)" },
        }}
      >
        Refresh
      </ButtonBase>
    </Box>
  );
}
