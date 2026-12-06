"use client";

import { useEffect, useId, useState } from "react";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Link from "next/link";
import { LetterBadge, useTokenIcon } from "@/components/common/TokenLogo";
import { compactUsd, swapHref, useMarketAssets, useMarketOverview } from "@/components/market/marketData";
import { Sphere } from "./parts";

const SLIDE_MS = 7000;

/** One glass orb of the RWA banner's bottom row: its 3D glass palette + the Stellar RWA token inside it. */
type OrbSpec = {
  code: string;
  issuer: string | null;
  contract: string | null;
  icon?: string | null;
  core: string;
  base: string;
  rim: string;
  edge: string;
  light?: boolean;
};

type Slide = {
  key: string;
  href: string;
  title: [string, string];
  sub: React.ReactNode;
  /** Two columns of giant faded words that scroll vertically behind the title. */
  words: [string[], string[]];
  /** Scroll direction of this banner's word columns (alternates between banners, as on the reference). */
  drift: "up" | "down";
  /** Light or dark banner: sets the grain strength, as the reference does per banner. */
  tone: "light" | "dark";
  /** Dark banners: bottom, middle, top colours painted under the grain (see Grain). */
  grainBase?: [string, string, string];
  bg: string;
  wordColor: string;
  spheres: { src?: string | null; color: string; size: string; left?: string; right?: string; top?: string; bottom?: string }[];
  /** A row of 7 glass orbs along the bottom edge; the title block then sits in the upper half. */
  orbs?: OrbSpec[];
};

/**
 * A column of faded giant words scrolling forever. The list is rendered twice and moved by exactly
 * one copy (50%), so the loop has no visible seam. Columns of banners that are off screen are paused.
 */
function WordColumn({ list, side, color, drift, seconds, active }: { list: string[]; side: "left" | "right"; color: string; drift: "up" | "down"; seconds: number; active: boolean }) {
  return (
    <Box sx={{ position: "absolute", top: "-22%", bottom: 0, [side]: 0, width: { xs: "45%", md: "34%" }, overflow: "hidden" }}>
      <Box
        sx={{
          display: "flex",
          flexDirection: "column",
          alignItems: side === "left" ? "flex-start" : "flex-end",
          px: "0.75rem",
          fontSize: { xs: "2.5rem", sm: "3.75rem", md: "4.75rem" },
          lineHeight: 0.79,
          letterSpacing: "-0.06em",
          fontWeight: 600,
          color,
          whiteSpace: "nowrap",
          userSelect: "none",
          willChange: "transform",
          animation: `explore-words-${drift} ${seconds}s linear infinite`,
          animationPlayState: active ? "running" : "paused",
          "@keyframes explore-words-up": { from: { transform: "translateY(0)" }, to: { transform: "translateY(-50%)" } },
          "@keyframes explore-words-down": { from: { transform: "translateY(-50%)" }, to: { transform: "translateY(0)" } },
          "@media (prefers-reduced-motion: reduce)": { animation: "none" },
        }}
      >
        {[...list, ...list].map((w, i) => (
          <span key={i}>{w}</span>
        ))}
      </Box>
    </Box>
  );
}

/**
 * Film grain over a banner, the reference's own recipe and strength (measured against it): fine
 * fractal noise (frequency 5, 3 octaves) cut to on/off specks on about half the pixels, tinted dark,
 * the layer at about a third opacity. Light banners use 15% specks at 0.34, dark ones 18% at 0.32,
 * as on the reference. Dark specks barely show on near-black, which is how the reference looks too.
 */
function Grain({ tone, base }: { tone: "light" | "dark"; base?: [string, string, string] }) {
  const id = useId().replace(/:/g, "");
  const table = Array.from({ length: 100 }, (_, i) => (i < 51 ? 1 : 0)).join(" ");
  const [alpha, opacity] = tone === "dark" ? [0.18, 0.32] : [0.15, 0.34];
  return (
    <Box
      component="svg"
      aria-hidden
      viewBox="0 0 1320 265"
      preserveAspectRatio="none"
      sx={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none", opacity }}
    >
      <defs>
        {/* Dark banners: like the reference, the specks sit on a bottom-lit gradient painted in the same
            layer, which lifts the middle a little and makes the grain readable there. */}
        {base && (
          <linearGradient id={`${id}-g`} gradientUnits="userSpaceOnUse" x1="660" x2="660" y1="265" y2="0">
            <stop stopColor={base[0]} />
            <stop offset="0.45" stopColor={base[1]} />
            <stop offset="1" stopColor={base[2]} />
          </linearGradient>
        )}
        <filter id={id} x="0" y="0" width="1320" height="265" filterUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
          <feTurbulence type="fractalNoise" baseFrequency="5 5" numOctaves={3} seed={873} stitchTiles="stitch" result="noise" />
          <feColorMatrix in="noise" type="luminanceToAlpha" result="alphaNoise" />
          <feComponentTransfer in="alphaNoise" result="mask">
            <feFuncA type="discrete" tableValues={table} />
          </feComponentTransfer>
          <feFlood floodColor={`rgba(0,0,0,${alpha})`} result="tint" />
          <feComposite in="tint" in2="mask" operator="in" result="specks" />
          <feMerge>
            {base && <feMergeNode in="SourceGraphic" />}
            <feMergeNode in="specks" />
          </feMerge>
        </filter>
      </defs>
      <rect width="1320" height="265" fill={base ? `url(#${id}-g)` : "#000"} filter={`url(#${id})`} />
    </Box>
  );
}

/** Canonical 7 Stellar RWA tokens (used in market-cap order once loaded, or in this order while loading). */
const RWA_DEFAULTS: { code: string; issuer: string | null; contract: string | null; icon?: string | null }[] = [
  { code: "BENJI", issuer: "GBHNGLLIE3KWGKCHIKMHJ5HVZHYIK7WTBE4QF5PLAKL4CJGSEU7HZIW5", contract: null, icon: "/tokens/benji.png" },
  { code: "USDY", issuer: "GAJMPX5NBOG6TQFPQGRABJEEB2YE7RFRLUKJDZAZGAD5GFX4J7TADAZ6", contract: null },
  { code: "CETES", issuer: "GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC", contract: null, icon: "/tokens/cetes.png" },
  { code: "USTRY", issuer: "GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC", contract: null, icon: "/tokens/ustry.png" },
  { code: "TESOURO", issuer: "GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC", contract: null },
  { code: "deJTRSY", issuer: null, contract: "CBI7UCH5KGSVQRO5H4SUCZUTZABCITZLRHQQZTWL2TK4RZ72TAR6IHRV" },
  { code: "deJAAA", issuer: null, contract: "CC64WBDGS6QQP22QTTIACYIXT3WF7BBQEYOQPLTP7GTKYY7PZ74QYGSL" },
];

/** The reference's 7 glass sphere colours from left to right (deep core -> saturated body -> glowing Fresnel glass rim -> outer glass edge). */
const RWA_PALETTE: { core: string; base: string; rim: string; edge: string; light?: boolean }[] = [
  { core: "#050507", base: "#0d0f14", rim: "#424b5c", edge: "#1b202c" },
  { core: "#ffffff", base: "#ebecee", rim: "#c6c8ce", edge: "#9c9fa8", light: true },
  { core: "#2e7e0a", base: "#4db318", rim: "#b8f264", edge: "#3b8c10" },
  { core: "#a83e05", base: "#d95f12", rim: "#ffb062", edge: "#9e3e08" },
  { core: "#6d86b8", base: "#8ea8d6", rim: "#e0ecff", edge: "#647ca8" },
  { core: "#093a9e", base: "#1658d4", rim: "#70a8ff", edge: "#0b3b96" },
  { core: "#8a0911", base: "#bf1520", rim: "#f66870", edge: "#7e0910" },
];

/**
 * Glossy 3D glass orb holding a real Stellar RWA token logo: deep core, bright Fresnel rim glow
 * around the glass wall, crisp concentric inner bevel line, curved lower-left window reflection,
 * and upper dome specular sheen glazing over the embedded token logo.
 */
function GlassOrb({ o, first }: { o: OrbSpec; first: boolean }) {
  const uid = useId().replace(/:/g, "");
  const icon = useTokenIcon({ code: o.code, issuer: o.issuer, contract: o.contract }, o.icon);
  return (
    <Box
      sx={{
        position: "relative",
        flex: "0 0 auto",
        width: "var(--orb)",
        height: "var(--orb)",
        ml: first ? 0 : "calc(var(--orb) * -0.06)",
        borderRadius: "50%",
        overflow: "hidden",
        background: `radial-gradient(circle at 50% 55%, ${o.core} 0%, ${o.base} 46%, ${o.rim} 82%, ${o.base} 93%, ${o.edge} 100%)`,
        boxShadow: "-0.4rem 0.1rem 1rem rgba(0,0,0,0.48), 0 0 0 1px rgba(0,0,0,0.3)",
      }}
    >
      {/* Real Stellar RWA token logo seated in the lower-middle of the glass dome */}
      <Box
        sx={{
          position: "absolute",
          left: "50%",
          top: "51%",
          transform: "translate(-50%, -50%)",
          width: "52%",
          height: "52%",
          borderRadius: "50%",
          display: "grid",
          placeItems: "center",
          boxShadow: "0 0.25rem 0.75rem rgba(0,0,0,0.45), 0 0 0 1.5px rgba(255,255,255,0.22)",
        }}
      >
        {icon.src ? (
          <Box
            component="img"
            src={icon.src}
            alt={o.code}
            onError={icon.onError}
            sx={{
              width: "100%",
              height: "100%",
              objectFit: "cover",
              borderRadius: "50%",
            }}
          />
        ) : (
          <LetterBadge code={o.code} size="100%" />
        )}
      </Box>
      {/* Refractive glass wall glow + specular dome sheen layered OVER the token logo so it sits inside the glass */}
      <Box
        sx={{
          position: "absolute",
          inset: 0,
          borderRadius: "50%",
          pointerEvents: "none",
          background:
            `radial-gradient(ellipse 74% 42% at 50% 5%, rgba(255,255,255,${o.light ? 0.75 : 0.58}) 0%, rgba(255,255,255,0.18) 50%, rgba(255,255,255,0) 74%), ` +
            `radial-gradient(circle at 22% 26%, rgba(255,255,255,0.48) 0%, rgba(255,255,255,0) 14%), ` +
            `radial-gradient(circle at 50% 54%, rgba(255,255,255,0) 56%, ${o.rim}55 79%, rgba(255,255,255,0) 91%)`,
          boxShadow:
            "inset 0 1.5px 0.5px rgba(255,255,255,0.85), inset 0 0 0 1px rgba(255,255,255,0.16), inset 0 0.65rem 1.25rem rgba(255,255,255,0.15)",
        }}
      />
      {/* Concentric inner glass bevel ring + lower-left curved studio window reflection */}
      <Box
        component="svg"
        aria-hidden
        viewBox="0 0 200 200"
        sx={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }}
      >
        <defs>
          <linearGradient id={`${uid}-bevel`} x1="15%" y1="4%" x2="85%" y2="88%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity={o.light ? 0.85 : 0.58} />
            <stop offset="45%" stopColor="#ffffff" stopOpacity={o.light ? 0.4 : 0.26} />
            <stop offset="80%" stopColor="#ffffff" stopOpacity="0.06" />
            <stop offset="100%" stopColor="#000000" stopOpacity="0.25" />
          </linearGradient>
          <linearGradient id={`${uid}-win`} x1="0%" y1="0%" x2="100%" y2="85%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity={o.light ? 0.72 : 0.52} />
            <stop offset="55%" stopColor="#d8e8ff" stopOpacity={o.light ? 0.32 : 0.24} />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
          </linearGradient>
        </defs>
        {/* Curved lower-left studio window reflection inside the left glass wall */}
        <path
          d="M 10 90 A 91 91 0 0 0 22 145 L 31 140 A 80 80 0 0 1 20 92 Z"
          fill={`url(#${uid}-win)`}
        />
        {/* Concentric inner glass wall refraction ring */}
        <circle cx="100" cy="100" r="89" fill="none" stroke={`url(#${uid}-bevel)`} strokeWidth="1.5" />
      </Box>
    </Box>
  );
}

function SlideView({ s, active }: { s: Slide; active: boolean }) {
  const row = !!s.orbs;
  return (
    <Box
      component={Link}
      href={s.href}
      tabIndex={active ? 0 : -1}
      sx={{
        position: "relative",
        display: "block",
        height: "100%",
        background: s.bg,
        textDecoration: "none",
        overflow: "hidden",
        // Hover: the artwork (words and spheres) grows a touch, slowly; the title stays still.
        "&:hover .slide-art, &:focus-visible .slide-art": { transform: "scale(1.03)" },
      }}
    >
      <Box
        aria-hidden
        className="slide-art"
        sx={{ position: "absolute", inset: 0, transition: "transform .7s ease-out", "@media (prefers-reduced-motion: reduce)": { transition: "none" } }}
      >
        {/* Under the words and spheres, as on the reference: the grain textures the backdrop only. */}
        <Grain tone={s.tone} base={s.grainBase} />
        <WordColumn list={s.words[0]} side="left" color={s.wordColor} drift={s.drift} seconds={24} active={active} />
        <WordColumn list={s.words[1]} side="right" color={s.wordColor} drift={s.drift} seconds={28} active={active} />
        {s.spheres.map((p, i) => (
          <Sphere key={i} src={p.src} color={p.color} size={p.size} sx={{ left: p.left, right: p.right, top: p.top, bottom: p.bottom, display: { xs: "none", md: "grid" } }} />
        ))}
        {s.orbs && (
          // The reference's row: seven balls ~47% of the banner's height, overlapping by 6%, about a
          // third of each one below the bottom edge.
          <Box
            sx={{
              "--orb": { xs: "3.2rem", sm: "5rem", md: "6.25rem" },
              position: "absolute",
              left: "50%",
              bottom: "calc(var(--orb) * -0.35)",
              transform: "translateX(-50%)",
              display: "flex",
            }}
          >
            {s.orbs.map((o, i) => (
              <GlassOrb key={i} o={o} first={i === 0} />
            ))}
          </Box>
        )}
      </Box>
      <Box
        sx={{
          position: "absolute",
          inset: 0,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: row ? "flex-start" : "center",
          pt: row ? { xs: "1.6rem", sm: "1.6rem", md: "1.6rem" } : 0,
          textAlign: "center",
          px: "1rem",
          gap: row ? { xs: "0.6rem", md: "0.85rem" } : { xs: "0.6rem", md: "0.9rem" },
          zIndex: 1,
          pointerEvents: "none",
        }}
      >
        <Box
          component="h3"
          sx={{
            m: 0,
            color: "#fff",
            fontWeight: row ? 500 : 600,
            textTransform: "uppercase",
            fontSize: row ? { xs: "1.3rem", sm: "1.55rem", md: "1.8rem" } : { xs: "1.6rem", md: "2.35rem" },
            lineHeight: row ? 1.02 : 0.85,
            letterSpacing: row ? "-0.035em" : "-0.06em",
            textShadow: "0 0.25rem 1.5rem rgba(0,0,0,0.35)",
          }}
        >
          {s.title[0]}
          <br />
          {s.title[1]}
        </Box>
        <Box
          sx={{
            width: row ? { xs: "10rem", md: "14.5rem" } : { xs: "11rem", md: "16rem" },
            height: "1px",
            background: row
              ? "linear-gradient(90deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.3) 18%, rgba(255,255,255,0.3) 82%, rgba(255,255,255,0) 100%)"
              : "linear-gradient(90deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.5) 18%, rgba(255,255,255,0.5) 82%, rgba(255,255,255,0) 100%)",
          }}
        />
        <Box
          sx={{
            color: row ? "rgba(255,255,255,0.88)" : "rgba(255,255,255,0.92)",
            fontWeight: row ? 500 : 400,
            fontSize: row ? { xs: "0.75rem", md: "0.875rem" } : { xs: "0.8rem", md: "1rem" },
            lineHeight: row ? 1.36 : 1.3,
            letterSpacing: row ? "-0.02em" : "-0.03em",
            maxWidth: "26rem",
          }}
        >
          {s.sub}
        </Box>
      </Box>
    </Box>
  );
}

/**
 * Three banners that rotate every 7 s, built from live data: Stellar DeFi's total value locked,
 * the market cap of tokenised real-world assets, and perps on Zenex. The active dot fills as its
 * banner's time runs out; clicking a dot jumps there.
 */
export default function HeroCarousel() {
  const { overview } = useMarketOverview();
  const { assets } = useMarketAssets();

  const rwa = assets.filter((a) => a.cats.includes("rwa"));
  const rwaCap = rwa.reduce((s, a) => s + (a.marketCap ?? 0), 0);
  const topRwa = [...rwa].sort((a, b) => (b.marketCap ?? 0) - (a.marketCap ?? 0));
  const seenCodes = new Set(topRwa.map((a) => a.code));
  const rwaTokens = [
    ...topRwa.map((a) => ({ code: a.code, issuer: a.issuer, contract: a.contract, icon: a.icon })),
    ...RWA_DEFAULTS.filter((d) => !seenCodes.has(d.code)),
  ].slice(0, 7);
  const rwaOrbs: OrbSpec[] = RWA_PALETTE.map((p, k) => ({
    ...(rwaTokens[k] ?? RWA_DEFAULTS[k]),
    ...p,
  }));
  const tvl = overview?.tvl?.current ?? null;

  const slides: Slide[] = [
    {
      key: "defi",
      href: "/earn/lending&borrow",
      title: ["Stellar DeFi,", "all in one place"],
      sub: (
        <>
          {tvl ? `${compactUsd(tvl)} locked across Stellar's protocols.` : "Every Stellar protocol in one app."}
          <br />
          Lend, swap, provide liquidity and earn from one wallet.
        </>
      ),
      words: [
        ["BLEND", "AQUARIUS", "SOROSWAP", "DEFINDEX", "ZENEX", "PHOENIX", "SDEX", "XOXNO"],
        ["SENTORA", "UPSHIFT", "FXDAO", "SUSHI", "COMET", "ETHERFUSE", "REFLECTOR", "ALLBRIDGE"],
      ],
      drift: "up",
      tone: "light",
      bg: "linear-gradient(0deg, #e9e3cf 0%, #6f6a58 52%, #2a2822 100%)",
      wordColor: "rgba(255,255,255,0.09)",
      spheres: [
        { src: "/protocols/blend.png", color: "#1d1d1d", size: "7.5rem", left: "6%", top: "-2rem" },
        { src: "/protocols/aqua.png", color: "#3b2ad1", size: "6.5rem", right: "6%", bottom: "-2rem" },
        { src: "/protocols/soroswap.png", color: "#5b2bd8", size: "4.5rem", right: "18%", top: "-1.25rem" },
      ],
    },
    {
      key: "rwa",
      href: topRwa[0] ? swapHref(topRwa[0]) : "/trade/dex",
      title: ["Real-world assets", "on Stellar"],
      sub: (
        <>
          {rwaCap ? `${compactUsd(rwaCap)} of tokenized treasuries and funds.` : "Tokenized treasuries and funds."}
          <br />
          Swap into them from any Stellar asset.
        </>
      ),
      words: [
        ["USDY", "USTRY", "CETES", "TESOURO", "BENJI", "deJTRSY", "deJAAA"],
        ["T-BILLS", "BONDS", "CREDIT", "FUNDS", "YIELD", "GOLD", "PESOS"],
      ],
      drift: "down",
      tone: "dark",
      grainBase: ["#E5E5E5", "#4E4E4E", "#111111"],
      bg: "linear-gradient(180deg, #111 0%, #151515 48%, #e5e5e5 100%)",
      wordColor: "rgba(255,255,255,0.07)",
      spheres: [],
      orbs: rwaOrbs,
    },
    {
      key: "perps",
      href: "/trade/perps",
      title: ["Long or short XLM", "up to 25×"],
      sub: (
        <>
          Perpetual futures on Zenex, settled in USDC.
          <br />
          Take profit and stop loss on every position.
        </>
      ),
      words: [
        ["XLM", "LONG", "SHORT", "25×", "PERPS", "LEVERAGE"],
        ["USDC", "TAKE PROFIT", "STOP LOSS", "FUNDING", "MARGIN", "ZENEX"],
      ],
      drift: "up",
      tone: "dark",
      grainBase: ["#c9d3e0", "#3a4a66", "#1b2230"],
      bg: "linear-gradient(180deg, #1b2230 0%, #2c3a52 55%, #c9d3e0 100%)",
      wordColor: "rgba(255,255,255,0.08)",
      spheres: [
        { src: "/protocols/zenex.png", color: "#101010", size: "6.75rem", left: "6%", bottom: "-1.75rem" },
        { src: "/tokens/xlm.png", color: "#d9e3ef", size: "4.75rem", right: "7%", top: "-1.25rem" },
      ],
    },
  ];

  // Track position. One extra copy of the first banner sits at the end, so the last banner slides on
  // to "the first" in the same direction; when that slide finishes the track jumps back to 0 unseen.
  const n = slides.length;
  const [pos, setPos] = useState(0);
  const [instant, setInstant] = useState(false);
  const active = pos % n;

  const go = (k: number) => {
    setInstant(false);
    setPos(k);
  };
  const next = () => go(pos + 1);
  const onSlid = () => {
    if (pos === n) {
      setInstant(true);
      setPos(0);
    }
  };
  // Re-enable the slide transition after an unseen jump has been painted.
  useEffect(() => {
    if (!instant) return;
    const f = requestAnimationFrame(() => requestAnimationFrame(() => setInstant(false)));
    return () => cancelAnimationFrame(f);
  }, [instant]);

  const track = [...slides, slides[0]];

  return (
    <Box
      // Hovering (or tabbing into) the banner pauses the active dot's progress in CSS alone, so hovering
      // re-renders nothing (no React state change).
      sx={{ "&:hover .explore-dot-fill, &:focus-within .explore-dot-fill": { animationPlayState: "paused" } }}
    >
      <Box
        sx={{
          position: "relative",
          borderRadius: "1.25rem",
          overflow: "hidden",
          height: { xs: "13rem", md: "14.75rem" },
          bgcolor: "#111",
          border: "0.0625rem solid",
          borderColor: "border.main1000",
        }}
      >
        <Box
          onTransitionEnd={(e) => e.target === e.currentTarget && onSlid()}
          sx={{
            display: "flex",
            height: "100%",
            transform: `translate3d(${-pos * 100}%, 0, 0)`,
            transition: instant ? "none" : "transform .7s cubic-bezier(.22,.61,.36,1)",
          }}
        >
          {track.map((s, k) => (
            <Box key={s.key + k} aria-hidden={k % n !== active || k === n} sx={{ flex: "0 0 100%", minWidth: 0, height: "100%" }}>
              <SlideView s={s} active={k === pos && k < n} />
            </Box>
          ))}
        </Box>
      </Box>
      <Box sx={{ display: "flex", justifyContent: "center", gap: "0.5rem", pt: "0.75rem" }}>
        {slides.map((s, k) => (
          <ButtonBase
            key={s.key}
            aria-label={`Go to slide ${k + 1}`}
            aria-current={k === active}
            onClick={() => go(k)}
            sx={{
              position: "relative",
              height: "0.5rem",
              width: k === active ? "2.5rem" : "0.5rem",
              borderRadius: "9999px",
              overflow: "hidden",
              bgcolor: "rgba(250,250,250,0.2)",
              transition: "width .3s",
            }}
          >
            {k === active && (
              <Box
                key={active}
                className="explore-dot-fill"
                // The fill is the timer: when it completes the banner advances, and pausing it pauses the carousel.
                onAnimationEnd={next}
                sx={{
                  position: "absolute",
                  inset: 0,
                  bgcolor: "#fafafa",
                  borderRadius: "9999px",
                  transformOrigin: "left",
                  animation: `explore-dot ${SLIDE_MS}ms linear forwards`,
                  "@keyframes explore-dot": { from: { transform: "scaleX(0)" }, to: { transform: "scaleX(1)" } },
                }}
              />
            )}
          </ButtonBase>
        ))}
      </Box>
    </Box>
  );
}
