"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Box from "@mui/material/Box";
import { MODAL } from "@/components/common/GlassDialog";

type Rect = { left: number; top: number; width: number; height: number };
type Rgb = readonly [number, number, number];

export type MorphModalProps = {
  open: boolean;
  onClose: () => void;
  anchorRef: React.RefObject<HTMLElement | null>;
  ghost: React.ReactNode;
  header: React.ReactNode;
  children: React.ReactNode;
  maxWidthPx?: number;
  onMorphStateChange?: (active: boolean) => void;
  onExited?: () => void;
  ariaLabel?: string;
};

// Pre-composited over #222222 so the shell stays opaque over the darkened backdrop.
const PILL_BG: Rgb = [52, 52, 52];
const PILL_BG_HOVER: Rgb = [66, 66, 66];
const MODAL_BG: Rgb = [31, 31, 31];
const PILL_BORDER: Rgb = [62, 62, 62];
const MODAL_BORDER: Rgb = [50, 50, 50];

const OPEN_SPRING = { stiffness: 300, damping: 26, mass: 1.0 } as const;
const CLOSE_SPRING = { stiffness: 420, damping: 34, mass: 0.9 } as const;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smoothstep = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
const mixRgb = (a: Rgb, b: Rgb, t: number) =>
  `rgb(${Math.round(lerp(a[0], b[0], t))}, ${Math.round(lerp(a[1], b[1], t))}, ${Math.round(lerp(a[2], b[2], t))})`;

const isReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const isHovered = (el: HTMLElement | null) => {
  if (!el) return false;
  try {
    return el.matches(":hover");
  } catch {
    return false;
  }
};

/** Centered fallback origin used only if the anchor ref is temporarily missing. */
const fallbackRect = (to: Rect): Rect => ({
  left: to.left + to.width / 2 - 60,
  top: to.top + to.height / 2 - 20,
  width: 120,
  height: 40,
});

/**
 * Spring-driven container-transform modal: lifts the trigger pill from its live rect,
 * morphs its surface/radius/bounds into the dialog, and returns magnetically on close.
 */
export default function MorphModal({
  open,
  onClose,
  anchorRef,
  ghost,
  header,
  children,
  maxWidthPx = 432,
  onMorphStateChange,
  onExited,
  ariaLabel,
}: MorphModalProps) {
  const [rendered, setRendered] = useState(open);
  // Mount synchronously on the opening commit so there is zero frame gap before useLayoutEffect.
  if (open && !rendered) setRendered(true);

  const backdropRef = useRef<HTMLDivElement | null>(null);
  const shellRef = useRef<HTMLDivElement | null>(null);
  const ghostRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const headerRef = useRef<HTMLDivElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);

  const pRef = useRef(0);
  const vRef = useRef(0);
  const targetRef = useRef<0 | 1>(open ? 1 : 0);
  const settledRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  const lastTimeRef = useRef(0);
  const fromRectRef = useRef<Rect>({ left: 0, top: 0, width: 120, height: 40 });
  const toRectRef = useRef<Rect>({ left: 0, top: 0, width: maxWidthPx, height: 420 });
  const fromBgRef = useRef<Rgb>(PILL_BG);
  const lastAnchorElRef = useRef<HTMLElement | null>(null);

  const openRef = useRef(open);
  openRef.current = open;
  const maxWidthRef = useRef(maxWidthPx);
  maxWidthRef.current = maxWidthPx;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const onMorphStateChangeRef = useRef(onMorphStateChange);
  onMorphStateChangeRef.current = onMorphStateChange;
  const onExitedRef = useRef(onExited);
  onExitedRef.current = onExited;

  const measureToRect = (): Rect => {
    const content = contentRef.current;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const targetW = Math.round(Math.min(vw * 0.9, maxWidthRef.current));
    if (content) {
      content.style.position = "absolute";
      content.style.top = "0px";
      content.style.left = "50%";
      content.style.width = `${targetW}px`;
      content.style.transform = "translate3d(-50%, 0, 0)";
    }
    const naturalH = content ? content.offsetHeight : 420;
    const targetH = Math.min(Math.max(naturalH, 240), Math.floor(vh * 0.9));
    return {
      left: Math.round((vw - targetW) / 2),
      top: Math.round((vh - targetH) / 2),
      width: targetW,
      height: targetH,
    };
  };

  const applyFrame = (p: number, settled: boolean, reduced: boolean) => {
    const backdrop = backdropRef.current;
    const shell = shellRef.current;
    const ghostEl = ghostRef.current;
    const content = contentRef.current;
    const headerEl = headerRef.current;
    const bodyEl = bodyRef.current;
    if (!backdrop || !shell || !ghostEl || !content || !headerEl || !bodyEl) return;

    const u = clamp(p, 0, 1);
    const from = fromRectRef.current;
    const to = toRectRef.current;

    backdrop.style.opacity = String(u);
    backdrop.style.pointerEvents = openRef.current ? "auto" : "none";

    if (reduced) {
      const scrollable = to.height >= Math.floor(window.innerHeight * 0.9) - 2;
      shell.style.boxSizing = "border-box";
      shell.style.overflow = "hidden";
      shell.style.overflowY = settled && openRef.current && scrollable ? "auto" : "hidden";
      shell.style.willChange = settled ? "auto" : "opacity";
      shell.style.transformOrigin = "center center";
      shell.style.transform = `translate3d(${Math.round(to.left)}px, ${Math.round(to.top)}px, 0)`;
      shell.style.width = `${to.width}px`;
      shell.style.height = `${to.height}px`;
      shell.style.borderRadius = "32px";
      shell.style.backgroundColor = MODAL.bg;
      shell.style.borderColor = MODAL.border;
      shell.style.opacity = String(u);
      shell.style.pointerEvents = openRef.current ? "auto" : "none";
      shell.style.boxShadow =
        "0 24px 64px rgba(0, 0, 0, 0.68), 0 8px 24px rgba(0, 0, 0, 0.42), inset 0 1px 0 rgba(255, 255, 255, 0.05)";

      ghostEl.style.opacity = "0";
      ghostEl.style.visibility = "hidden";
      ghostEl.style.transform = "none";

      content.style.position = "relative";
      content.style.top = "0px";
      content.style.left = "0px";
      content.style.width = "100%";
      content.style.transform = "none";
      content.style.visibility = "visible";
      content.style.pointerEvents = openRef.current ? "auto" : "none";

      headerEl.style.opacity = "1";
      headerEl.style.transform = "none";
      bodyEl.style.opacity = "1";
      bodyEl.style.transform = "none";
      return;
    }

    shell.style.opacity = "1";
    shell.style.pointerEvents = openRef.current ? "auto" : "none";

    if (settled && targetRef.current === 1) {
      const scrollable = to.height >= Math.floor(window.innerHeight * 0.9) - 2;
      shell.style.boxSizing = "border-box";
      shell.style.overflow = "hidden";
      shell.style.overflowY = scrollable ? "auto" : "hidden";
      shell.style.willChange = "auto";
      shell.style.transformOrigin = "center center";
      shell.style.transform = `translate3d(${Math.round(to.left)}px, ${Math.round(to.top)}px, 0)`;
      shell.style.width = `${to.width}px`;
      shell.style.height = `${to.height}px`;
      shell.style.borderRadius = "32px";
      shell.style.backgroundColor = MODAL.bg;
      shell.style.borderColor = MODAL.border;
      shell.style.boxShadow =
        "0 24px 64px rgba(0, 0, 0, 0.68), 0 8px 24px rgba(0, 0, 0, 0.42), inset 0 1px 0 rgba(255, 255, 255, 0.05)";

      ghostEl.style.opacity = "0";
      ghostEl.style.visibility = "hidden";
      ghostEl.style.transform = "none";

      content.style.position = "relative";
      content.style.top = "0px";
      content.style.left = "0px";
      content.style.width = "100%";
      content.style.transform = "none";
      content.style.visibility = "visible";
      content.style.pointerEvents = "auto";

      headerEl.style.opacity = "1";
      headerEl.style.transform = "none";
      bodyEl.style.opacity = "1";
      bodyEl.style.transform = "none";
      return;
    }

    // Center-interpolated container transform with subtle arc and overshoot bloom scale.
    const w = lerp(from.width, to.width, u);
    const h = lerp(from.height, to.height, u);
    const cx = lerp(from.left + from.width / 2, to.left + to.width / 2, u);
    const cy = lerp(from.top + from.height / 2, to.top + to.height / 2, u) - Math.sin(u * Math.PI) * 8;
    const x = cx - w / 2;
    const y = cy - h / 2;
    const scale = 1 + Math.max(0, p - 1) * 0.7 - Math.max(0, -p) * 0.45;
    const radius = lerp(from.height / 2, 32, u);

    shell.style.boxSizing = "border-box";
    shell.style.overflow = "hidden";
    shell.style.overflowY = "hidden";
    shell.style.willChange = "transform, width, height, border-radius";
    shell.style.transformOrigin = "center center";
    shell.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) scale(${scale.toFixed(4)})`;
    shell.style.width = `${w.toFixed(2)}px`;
    shell.style.height = `${h.toFixed(2)}px`;
    shell.style.borderRadius = `${radius.toFixed(2)}px`;
    shell.style.backgroundColor = mixRgb(fromBgRef.current, MODAL_BG, u);
    shell.style.borderColor = mixRgb(PILL_BORDER, MODAL_BORDER, u);
    shell.style.boxShadow =
      `0 ${lerp(2, 24, u).toFixed(1)}px ${lerp(8, 64, u).toFixed(1)}px rgba(0, 0, 0, ${(0.68 * u).toFixed(3)}), ` +
      `0 ${lerp(1, 8, u).toFixed(1)}px ${lerp(4, 24, u).toFixed(1)}px rgba(0, 0, 0, ${(0.42 * u).toFixed(3)}), ` +
      `inset 0 1px 0 rgba(255, 255, 255, ${lerp(0.11, 0.05, u).toFixed(3)})`;

    // Layer A: pill ghost cross-fades cleanly out at open / back in on magnetic landing.
    const ghostOpacity = 1 - smoothstep(0.02, 0.3, u);
    const ghostScale = lerp(1, 0.92, smoothstep(0, 0.34, u));
    ghostEl.style.opacity = ghostOpacity.toFixed(3);
    ghostEl.style.visibility = ghostOpacity > 0.004 ? "visible" : "hidden";
    ghostEl.style.transform = `scale(${ghostScale.toFixed(4)})`;

    // Layer B: full-width inner wrapper stays locked at to.width so text never reflows during morph.
    const contentScale = lerp(0.94, 1, smoothstep(0.1, 0.78, u));
    content.style.position = "absolute";
    content.style.top = "0px";
    content.style.left = "50%";
    content.style.width = `${to.width}px`;
    content.style.transform = `translate3d(-50%, 0, 0) scale(${contentScale.toFixed(4)})`;
    content.style.visibility = u > 0.12 ? "visible" : "hidden";
    content.style.pointerEvents = openRef.current ? "auto" : "none";

    const headerOpacity = smoothstep(0.14, 0.54, u);
    const headerY = lerp(8, 0, smoothstep(0.14, 0.72, u));
    headerEl.style.opacity = headerOpacity.toFixed(3);
    headerEl.style.transform = `translate3d(0, ${headerY.toFixed(2)}px, 0)`;

    const bodyOpacity = smoothstep(0.24, 0.74, u);
    const bodyY = lerp(14, 0, smoothstep(0.22, 0.86, u));
    bodyEl.style.opacity = bodyOpacity.toFixed(3);
    bodyEl.style.transform = `translate3d(0, ${bodyY.toFixed(2)}px, 0)`;
  };

  // Drive the spring or reduced-motion fade before the browser paints each state transition.
  useLayoutEffect(() => {
    if (!rendered) return;
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    const reduced = isReducedMotion();
    settledRef.current = false;

    if (reduced) {
      toRectRef.current = measureToRect();
      onMorphStateChangeRef.current?.(false);

      if (open) {
        targetRef.current = 1;
        applyFrame(pRef.current, false, true);
        const start = performance.now();
        const startP = clamp(pRef.current, 0, 1);
        const step = (now: number) => {
          const t = clamp((now - start) / 150, 0, 1);
          pRef.current = lerp(startP, 1, 1 - (1 - t) * (1 - t));
          if (t >= 1) {
            pRef.current = 1;
            settledRef.current = true;
            applyFrame(1, true, true);
            rafRef.current = null;
            return;
          }
          applyFrame(pRef.current, false, true);
          rafRef.current = requestAnimationFrame(step);
        };
        rafRef.current = requestAnimationFrame(step);
      } else {
        targetRef.current = 0;
        const active = document.activeElement;
        if (active instanceof HTMLElement && shellRef.current?.contains(active)) active.blur();
        const start = performance.now();
        const startP = clamp(pRef.current, 0, 1);
        const step = (now: number) => {
          const t = clamp((now - start) / 130, 0, 1);
          pRef.current = lerp(startP, 0, t * t);
          if (t >= 1) {
            pRef.current = 0;
            settledRef.current = true;
            applyFrame(0, true, true);
            rafRef.current = null;
            setRendered(false);
            onExitedRef.current?.();
            return;
          }
          applyFrame(pRef.current, false, true);
          rafRef.current = requestAnimationFrame(step);
        };
        applyFrame(pRef.current, false, true);
        rafRef.current = requestAnimationFrame(step);
      }
      return;
    }

    if (open) {
      const anchorEl = anchorRef.current;
      if (anchorEl !== lastAnchorElRef.current) {
        pRef.current = 0;
        vRef.current = 0;
      }
      lastAnchorElRef.current = anchorEl;

      const to = measureToRect();
      toRectRef.current = to;
      fromRectRef.current = anchorEl ? anchorEl.getBoundingClientRect() : fallbackRect(to);
      fromBgRef.current = isHovered(anchorEl) ? PILL_BG_HOVER : PILL_BG;

      onMorphStateChangeRef.current?.(true);
      targetRef.current = 1;
      applyFrame(pRef.current, false, false);
    } else {
      const anchorEl = anchorRef.current;
      if (anchorEl) fromRectRef.current = anchorEl.getBoundingClientRect();
      fromBgRef.current = PILL_BG;

      const active = document.activeElement;
      if (active instanceof HTMLElement && shellRef.current?.contains(active)) active.blur();

      targetRef.current = 0;
      applyFrame(pRef.current, false, false);
    }

    lastTimeRef.current = performance.now();
    const tick = (now: number) => {
      const dt = Math.min((now - lastTimeRef.current) / 1000, 0.032);
      lastTimeRef.current = now;
      const target = targetRef.current;
      const { stiffness, damping, mass } = target === 1 ? OPEN_SPRING : CLOSE_SPRING;

      const subDt = dt / 2;
      let p = pRef.current;
      let v = vRef.current;
      for (let s = 0; s < 2; s++) {
        const accel = (-stiffness * (p - target) - damping * v) / mass;
        v += accel * subDt;
        p += v * subDt;
      }
      pRef.current = p;
      vRef.current = v;

      if (target === 1 && Math.abs(p - 1) < 0.0015 && Math.abs(v) < 0.008) {
        pRef.current = 1;
        vRef.current = 0;
        settledRef.current = true;
        applyFrame(1, true, false);
        rafRef.current = null;
        return;
      }

      if (target === 0 && Math.abs(p) < 0.002 && Math.abs(v) < 0.01) {
        pRef.current = 0;
        vRef.current = 0;
        settledRef.current = true;
        applyFrame(0, true, false);
        rafRef.current = null;
        onMorphStateChangeRef.current?.(false);
        setRendered(false);
        onExitedRef.current?.();
        return;
      }

      applyFrame(p, false, false);
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [open, rendered, maxWidthPx, anchorRef]);

  // Lock page scroll for the entire portal lifetime with scrollbar compensation so the layout never shifts.
  useEffect(() => {
    if (!rendered) return;
    const prevOverflow = document.body.style.overflow;
    const prevPaddingRight = document.body.style.paddingRight;
    const sbw = window.innerWidth - document.documentElement.clientWidth;
    document.body.style.overflow = "hidden";
    if (sbw > 0) {
      const computedPad = parseFloat(getComputedStyle(document.body).paddingRight) || 0;
      document.body.style.paddingRight = `${computedPad + sbw}px`;
    }
    return () => {
      document.body.style.overflow = prevOverflow;
      document.body.style.paddingRight = prevPaddingRight;
    };
  }, [rendered]);

  // Escape closes and window resizes keep the open modal centered cleanly.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onCloseRef.current();
      }
    };
    const onResize = () => {
      const reduced = isReducedMotion();
      toRectRef.current = measureToRect();
      if (anchorRef.current) fromRectRef.current = anchorRef.current.getBoundingClientRect();
      if (settledRef.current && targetRef.current === 1) {
        applyFrame(1, true, reduced);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onResize);
    };
  }, [open, anchorRef]);

  if (!rendered || typeof document === "undefined") return null;

  return createPortal(
    <Box
      data-lenis-prevent=""
      sx={{
        position: "fixed",
        inset: 0,
        zIndex: 1300,
        pointerEvents: "none",
      }}
    >
      <Box
        ref={backdropRef}
        onClick={() => onCloseRef.current()}
        sx={{
          position: "fixed",
          inset: 0,
          backgroundColor: "rgba(0, 0, 0, 0.62)",
          backdropFilter: "blur(6px)",
          WebkitBackdropFilter: "blur(6px)",
        }}
      />
      <Box
        ref={shellRef}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        onClick={(e) => e.stopPropagation()}
        sx={{
          position: "fixed",
          top: 0,
          left: 0,
          border: `1px solid ${MODAL.border}`,
          color: "common.black",
          boxSizing: "border-box",
        }}
      >
        <Box
          ref={ghostRef}
          aria-hidden="true"
          sx={{
            position: "absolute",
            inset: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            pointerEvents: "none",
          }}
        >
          {ghost}
        </Box>
        <Box
          ref={contentRef}
          sx={{
            padding: "1.25rem",
            display: "flex",
            flexDirection: "column",
            gap: "1.5rem",
            boxSizing: "border-box",
            transformOrigin: "center top",
          }}
        >
          <Box ref={headerRef}>{header}</Box>
          <Box ref={bodyRef} sx={{ flex: "1 1 auto", minHeight: 0, minWidth: 0 }}>
            {children}
          </Box>
        </Box>
      </Box>
    </Box>,
    document.body,
  );
}
