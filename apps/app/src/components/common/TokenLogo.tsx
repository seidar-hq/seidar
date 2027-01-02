"use client";

import { useEffect, useState } from "react";
import Box from "@mui/material/Box";
import {
  ICONS_EVENT,
  fallbackHue,
  iconUrl,
  instantIcons,
  isIconFailed,
  markIconFailed,
  pinnedTokenMeta,
  resolveIcon,
  type TokenRef,
} from "@/lib/tokens";

const normalizeOverrides = (override?: string | string[] | null): string[] => {
  if (!override) return [];
  const raw = Array.isArray(override) ? override : [override];
  const out: string[] = [];
  for (const u of raw) {
    const v = iconUrl(u);
    if (v && !isIconFailed(v) && !out.includes(v)) out.push(v);
  }
  return out;
};

function buildCandidates(t: TokenRef | null, override?: string | string[] | null): string[] {
  const norm = normalizeOverrides(override);
  if (Array.isArray(override)) return norm;
  const instant = t ? instantIcons(t) : [];
  if (!norm.length) return instant;
  const out: string[] = [];
  const push = (u: string) => {
    if (u && !isIconFailed(u) && !out.includes(u)) out.push(u);
  };
  const first = norm[0];
  const pinnedIcon = t && (t.code.toUpperCase() === "XLM" && !t.issuer ? pinnedTokenMeta("XLM")?.icon : pinnedTokenMeta(t.code)?.icon);
  if (pinnedIcon && !first.startsWith("/") && !isIconFailed(pinnedIcon)) {
    push(pinnedIcon);
  }
  push(first);
  for (const u of instant) push(u);
  return out;
}

/**
 * Icon for a token via the shared resolver (lib/tokens.ts). Accepts either a single URL or an ordered
 * candidate array; `onError` advances to the next candidate before falling back to a letter badge.
 */
export function useTokenIcon(t: TokenRef | null, override?: string | string[] | null) {
  const code = t?.code ?? "";
  const issuer = t?.issuer ?? null;
  const contract = t?.contract ?? null;
  const isArrayOverride = Array.isArray(override);
  const overrideKey = isArrayOverride ? override.join("|") : (override ?? "");
  const [srcs, setSrcs] = useState<string[]>(() => buildCandidates(t, override));
  const [idx, setIdx] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setIdx(0);
    const listOverride = overrideKey ? overrideKey.split("|").filter(Boolean) : [];
    if (isArrayOverride && listOverride.length) {
      setSrcs(normalizeOverrides(listOverride));
      return;
    }
    if (!code) {
      setSrcs([]);
      return;
    }
    const ref = { code, issuer, contract };
    const singleOverride = !isArrayOverride && listOverride.length ? listOverride[0] : null;
    const sync = buildCandidates(ref, singleOverride);
    setSrcs(sync);
    const run = () => {
      const liveSync = buildCandidates(ref, singleOverride);
      if (liveSync.length && !cancelled) {
        setSrcs((prev) => (prev.length && prev.join() === liveSync.join() ? prev : liveSync));
      }
      void resolveIcon(ref).then((resolved) => {
        if (cancelled) return;
        const merged = [...liveSync];
        for (const u of resolved) if (!isIconFailed(u) && !merged.includes(u)) merged.push(u);
        if (merged.length) setSrcs((prev) => (prev.length && prev.join() === merged.join() ? prev : merged));
      });
    };
    void run();
    // The API and local caches fill registries in the background: pick icons up as they land.
    window.addEventListener(ICONS_EVENT, run);
    return () => {
      cancelled = true;
      window.removeEventListener(ICONS_EVENT, run);
    };
  }, [code, issuer, contract, overrideKey, isArrayOverride]);

  const src = srcs[idx] ?? null;
  return {
    src,
    onError: () => {
      if (src) markIconFailed(src);
      setIdx((i) => i + 1);
    },
  };
}

export type LogoSize = string | Partial<Record<"xs" | "sm" | "md" | "lg" | "xl", string>>;

function badgeFontSize(size: LogoSize): LogoSize {
  if (typeof size === "string") return `calc(${size} * 0.42)`;
  const out: Partial<Record<"xs" | "sm" | "md" | "lg" | "xl", string>> = {};
  for (const [k, v] of Object.entries(size)) {
    if (v) out[k as "xs" | "sm" | "md" | "lg" | "xl"] = `calc(${v} * 0.42)`;
  }
  return out;
}

/** Letter badge used when a token has no published icon. */
export function LetterBadge({ code, size }: { code: string; size: LogoSize }) {
  return (
    <Box
      aria-label={code}
      sx={{
        width: size,
        height: size,
        flexShrink: 0,
        borderRadius: "50%",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        background: `hsl(${fallbackHue(code || "?")} 55% 30%)`,
        color: "#FFFFFF",
        fontSize: badgeFontSize(size),
        fontWeight: 600,
        lineHeight: 1,
        userSelect: "none",
      }}
    >
      {(code || "?").slice(0, 1).toUpperCase()}
    </Box>
  );
}

/** Round token logo that fills its circle, with a letter badge when no image is published. */
export default function TokenLogo({
  code,
  issuer,
  contract,
  src,
  size = "2.5rem",
}: {
  code: string;
  issuer?: string | null;
  contract?: string | null;
  src?: string | string[] | null;
  size?: LogoSize;
}) {
  const icon = useTokenIcon({ code, issuer, contract }, src);
  if (!icon.src) return <LetterBadge code={code} size={size} />;
  return (
    <Box
      component="img"
      src={icon.src}
      alt={code}
      decoding="async"
      onError={icon.onError}
      sx={{ width: size, height: size, aspectRatio: "1", flexShrink: 0, borderRadius: "50%", objectFit: "cover", display: "block" }}
    />
  );
}

/** Two overlapping token logos (pools, collateral/debt pairs). */
export function PairLogos({ legs, size = "2.5rem" }: { legs: TokenRef[]; size?: string }) {
  return (
    <Box sx={{ display: "flex", alignItems: "center", flexShrink: 0 }}>
      {legs.slice(0, 2).map((l, i) => (
        <Box key={`${l.code}${i}`} sx={{ ml: i ? `calc(${size} * -0.3)` : 0, borderRadius: "50%", lineHeight: 0 }}>
          <TokenLogo code={l.code} issuer={l.issuer} contract={l.contract} size={size} />
        </Box>
      ))}
    </Box>
  );
}
