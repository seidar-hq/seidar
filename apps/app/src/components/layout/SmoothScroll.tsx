"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import Lenis from "lenis";
import "lenis/dist/lenis.css";

// Gliding page scroll for wheel, trackpad and touch (syncTouch: a swipe eases out like the wheel
// instead of the phone's own fling; pulling down at the top still refreshes the page). Nested
// scroll areas (tables, the agent chat) scroll natively,
// and anything inside a MUI dialog, menu or popover is left alone so their scroll locks keep working.
const OVERLAY = ".MuiModal-root, .MuiPopover-root, .MuiPopper-root, .MuiDialog-root, [data-lenis-prevent]";

/** Phones draw their overlay scrollbar only for native scrolling, so touch gets its own indicator. */
const TOUCH = "(pointer: coarse)";
const IDLE_MS = 900;

/** Tolerance (px) for subpixel DPI rounding on nested scroll boundaries. */
const SCROLL_EPS = 2;
/** Window (ms) where a continuous wheel gesture keeps its owner ("page" vs "inner") across card junctions. */
const GESTURE_LOCK_MS = 140;

function isScrollOverflow(v: string) {
  return v === "auto" || v === "scroll" || v === "overlay";
}

function canPageScroll(dy: number): boolean {
  return dy > 0
    ? window.scrollY + window.innerHeight < document.documentElement.scrollHeight - SCROLL_EPS
    : window.scrollY > SCROLL_EPS;
}

/** Walk up from `target` to find the nearest inner container that can still scroll along the gesture axis. */
function findScrollable(target: EventTarget | null, dx: number, dy: number): HTMLElement | null {
  if (dx === 0 && dy === 0) return null;
  let el: HTMLElement | null =
    target instanceof Element ? (target as HTMLElement) : target instanceof Node ? target.parentElement : null;
  const horiz = Math.abs(dx) > Math.abs(dy);
  while (el && el !== document.body && el !== document.documentElement) {
    if (horiz) {
      if (el.scrollWidth > el.clientWidth + SCROLL_EPS && isScrollOverflow(getComputedStyle(el).overflowX)) {
        const can = dx > 0 ? el.scrollLeft + el.clientWidth < el.scrollWidth - SCROLL_EPS : el.scrollLeft > SCROLL_EPS;
        if (can) return el;
      }
    } else if (el.scrollHeight > el.clientHeight + SCROLL_EPS && isScrollOverflow(getComputedStyle(el).overflowY)) {
      const can = dy > 0 ? el.scrollTop + el.clientHeight < el.scrollHeight - SCROLL_EPS : el.scrollTop > SCROLL_EPS;
      if (can) return el;
    }
    el = el.parentElement;
  }
  return null;
}

export default function SmoothScroll() {
  const lenis = useRef<Lenis | null>(null);
  const thumb = useRef<HTMLDivElement | null>(null);
  const pathname = usePathname();

  useEffect(() => {
    // Pull-to-refresh and nested containers: hand control directly to the browser without Lenis
    // inertia fighting native nested scrolling.
    let native = false;
    let lastWheelAt = 0;
    let lastDir = 0;
    let gestureOwner: "page" | "inner" | null = null;
    let pointerX = 0;
    let pointerY = 0;
    let hasPointer = false;
    const coarse = window.matchMedia(TOUCH);
    const onPointerMove = (e: PointerEvent) => {
      if (hasPointer && Math.hypot(e.clientX - pointerX, e.clientY - pointerY) > 16) {
        gestureOwner = null;
      }
      pointerX = e.clientX;
      pointerY = e.clientY;
      hasPointer = true;
    };
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    const stopSmooth = () => {
      const cur = lenis.current;
      if (!cur) return;
      if (cur.isSmooth || Math.abs(cur.targetScroll - window.scrollY) > 0.5) {
        cur.scrollTo(window.scrollY, { immediate: true, force: true });
      }
    };
    const handOff = ({ deltaX, deltaY, event }: { deltaX: number; deltaY: number; event: Event }) => {
      if (event.type.startsWith("touch")) {
        if (event.type === "touchstart") {
          native = false;
          return true;
        }
        if (event.type === "touchmove" && !native) {
          if (
            (deltaY < 0 && (lenis.current?.animatedScroll ?? window.scrollY) <= 0) ||
            !!findScrollable(event.target, deltaX, deltaY)
          ) {
            native = true;
            stopSmooth();
          }
        }
        const handled = !native;
        if (event.type === "touchend") native = false;
        return handled;
      }
      if (event.target instanceof Element && event.target.closest(OVERLAY)) {
        gestureOwner = null;
        stopSmooth();
        return false;
      }
      const now = performance.now();
      const dir = Math.sign(deltaY);
      const continuing = dir !== 0 && dir === lastDir && now - lastWheelAt < GESTURE_LOCK_MS;
      lastWheelAt = now;
      if (dir !== 0) lastDir = dir;
      if (continuing && gestureOwner === "page" && Math.abs(deltaY) >= Math.abs(deltaX) && canPageScroll(deltaY)) {
        return true;
      }
      if (findScrollable(event.target, deltaX, deltaY)) {
        gestureOwner = "inner";
        stopSmooth();
        return false;
      }
      gestureOwner = "page";
      return true;
    };
    const l = new Lenis({
      virtualScroll: handOff,
      autoRaf: true,
      lerp: 0.085,
      wheelMultiplier: 1,
      syncTouch: true,
      syncTouchLerp: 0.075,
      touchInertiaExponent: 1.7,
      touchMultiplier: 1,
      allowNestedScroll: false,
      naiveDimensions: true,
      stopInertiaOnNavigate: true,
      prevent: (node) => !!node.closest?.(OVERLAY),
    });
    lenis.current = l;

    // Scroll indicator on touch screens: shown while the page moves, faded out when it rests.
    let idle: ReturnType<typeof setTimeout> | undefined;
    const onScroll = () => {
      const el = thumb.current;
      if (!el || !coarse.matches) return;
      const view = window.innerHeight;
      const total = document.documentElement.scrollHeight;
      if (total <= view + 1) return;
      const h = Math.max(32, (view / total) * view);
      const top = (window.scrollY / (total - view)) * (view - h);
      el.style.height = `${h}px`;
      el.style.transform = `translateY(${Math.min(view - h, Math.max(0, top))}px)`;
      el.style.opacity = "1";
      clearTimeout(idle);
      idle = setTimeout(() => {
        if (thumb.current) thumb.current.style.opacity = "0";
      }, IDLE_MS);
    };
    l.on("scroll", onScroll);

    return () => {
      clearTimeout(idle);
      window.removeEventListener("pointermove", onPointerMove);
      l.destroy();
      lenis.current = null;
    };
  }, []);

  // New page: start at the top without gliding there.
  useEffect(() => {
    lenis.current?.scrollTo(0, { immediate: true });
  }, [pathname]);

  return (
    <div
      ref={thumb}
      aria-hidden
      style={{
        position: "fixed",
        top: 0,
        right: 2,
        width: 3,
        height: 0,
        borderRadius: 3,
        background: "rgba(255, 255, 255, 0.45)",
        opacity: 0,
        transition: "opacity 250ms ease",
        pointerEvents: "none",
        zIndex: 2000,
      }}
    />
  );
}
