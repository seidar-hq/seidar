"use client";

import { useEffect, useState } from "react";
import { PREDICT_ENABLED } from "@/lib/features";

export const SEARCH_TOPICS = [
  "tokens",
  "anything",
  "perps",
  ...(PREDICT_ENABLED ? (["predictions"] as const) : []),
  "traders",
  "lending markets",
  "vaults",
] as const;

/** Types, holds, and erases each word while `active` is true; freezes cleanly for reduced motion. */
export function useTypewriter(words: readonly string[], active = true): string {
  const [wordIdx, setWordIdx] = useState(0);
  const [charCount, setCharCount] = useState(words[0]?.length ?? 0);
  const [deleting, setDeleting] = useState(false);
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const word = words[wordIdx % words.length] ?? "";

  useEffect(() => {
    if (!active || reduced || !words.length) return;
    let delay = deleting ? 36 : 68;
    if (!deleting && charCount === word.length) delay = 1650;
    else if (deleting && charCount === 0) delay = 260;

    const timer = setTimeout(() => {
      if (!deleting) {
        if (charCount < word.length) {
          setCharCount((c) => c + 1);
        } else {
          setDeleting(true);
        }
      } else if (charCount > 0) {
        setCharCount((c) => c - 1);
      } else {
        setDeleting(false);
        setWordIdx((i) => (i + 1) % words.length);
      }
    }, delay);

    return () => clearTimeout(timer);
  }, [active, reduced, words, word, charCount, deleting]);

  if (reduced) return words[0] ?? "";
  return word.slice(0, charCount);
}
