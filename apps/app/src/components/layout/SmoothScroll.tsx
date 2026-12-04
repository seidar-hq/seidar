"use client";

import { Suspense, useCallback, useEffect, useRef } from "react";
import { usePathname, useSearchParams } from "next/navigation";

export type IframeTouchScrollDetail = {
  deltaY: number;
  phase: "start" | "move" | "end";
};

function ScrollRouteReset({ onReset }: { onReset: () => void }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const event = searchParams.get("event") ?? "";
  const round = searchParams.get("round") ?? "";
  const token = searchParams.get("token") ?? "";
  const address = searchParams.get("address") ?? "";
  const pool = searchParams.get("pool") ?? "";
  const vault = searchParams.get("vault") ?? "";
  const market = searchParams.get("market") ?? "";
  const id = searchParams.get("id") ?? "";
  const routeKey = `${pathname}|${event}|${round}|${token}|${address}|${pool}|${vault}|${market}|${id}`;
  const prevKey = useRef<string | null>(null);

  useEffect(() => {
    if (prevKey.current !== null && prevKey.current !== routeKey) {
      onReset();
    }
    prevKey.current = routeKey;
  }, [routeKey, onReset]);

  return null;
}

/**
 * Pure native browser scrolling — no JS wheel/touch hijacking or RAF scroll loops.
 * Only resets scroll position on route/query changes and bridges vertical touch drags
 * out of same-origin TradingView iframes.
 */
export default function SmoothScroll() {
  const pathname = usePathname();
  const prevPathname = useRef(pathname);

  const resetToTop = useCallback(() => {
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "instant" });
    }
  }, []);

  useEffect(() => {
    const onIframeTouchScroll = (e: Event) => {
      const detail = (e as CustomEvent<IframeTouchScrollDetail>).detail;
      if (!detail || detail.phase !== "move" || !detail.deltaY) return;
      window.scrollBy({ top: detail.deltaY, behavior: "instant" });
    };

    window.addEventListener("seidar:iframe-touch-scroll", onIframeTouchScroll as EventListener);
    return () => {
      window.removeEventListener("seidar:iframe-touch-scroll", onIframeTouchScroll as EventListener);
    };
  }, []);

  useEffect(() => {
    if (prevPathname.current !== pathname) {
      prevPathname.current = pathname;
      resetToTop();
    }
  }, [pathname, resetToTop]);

  return (
    <Suspense fallback={null}>
      <ScrollRouteReset onReset={resetToTop} />
    </Suspense>
  );
}
