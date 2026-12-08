export type ApyHistogramBucket = {
  min: number;
  max: number;
  count: number;
  heightPct: number;
  label: string;
};

export type ApyHistogram = {
  buckets: ApyHistogramBucket[];
  minApy: number | null;
  maxApy: number | null;
  markerPct: number | null;
};

function fmtRange(min: number, max: number): string {
  const a = min.toFixed(1);
  const b = max.toFixed(1);
  return a === b ? `${a}%` : `${a}–${b}%`;
}

/**
 * Builds a full 12-bar log1p-spaced APY distribution histogram so low/mid DeFi yields
 * keep resolution alongside high-APY tails, empty bins stay visible as subtle low bars
 * (no empty gaps), and the TVL-weighted average dashed marker maps accurately onto the scale.
 */
export function buildApyHistogram(
  values: number[],
  weightedApy: number | null,
  barCount = 12,
): ApyHistogram {
  const valid = values
    .filter((v) => Number.isFinite(v) && v >= 0)
    .sort((a, b) => a - b);

  if (!valid.length) {
    return {
      buckets: Array.from({ length: barCount }, (_, i) => ({
        min: i * 2,
        max: (i + 1) * 2,
        count: 0,
        heightPct: 14,
        label: fmtRange(i * 2, (i + 1) * 2),
      })),
      minApy: null,
      maxApy: null,
      markerPct: null,
    };
  }

  const lo = valid[0];
  const rawHi = valid[valid.length - 1];
  const hi = Math.max(rawHi, lo + 2);

  const logLo = Math.log1p(lo);
  const logHi = Math.log1p(hi);
  const logSpan = Math.max(logHi - logLo, 1e-6);
  const logStep = logSpan / barCount;

  const raw = Array.from({ length: barCount }, (_, i) => {
    const min = i === 0 ? lo : Math.expm1(logLo + i * logStep);
    const max = i === barCount - 1 ? hi : Math.expm1(logLo + (i + 1) * logStep);
    return { min, max, count: 0 };
  });

  for (const v of valid) {
    const idx = Math.min(barCount - 1, Math.max(0, Math.floor((Math.log1p(v) - logLo) / logStep)));
    raw[idx].count += 1;
  }

  const maxCount = Math.max(1, ...raw.map((b) => b.count));

  const buckets: ApyHistogramBucket[] = raw.map((b) => ({
    min: b.min,
    max: b.max,
    count: b.count,
    heightPct: b.count > 0 ? Math.max(22, Math.round((b.count / maxCount) * 100)) : 10,
    label: fmtRange(b.min, b.max),
  }));

  const markerPct =
    weightedApy != null && Number.isFinite(weightedApy)
      ? Math.max(4, Math.min(96, ((Math.log1p(Math.max(0, weightedApy)) - logLo) / logSpan) * 100))
      : null;

  return { buckets, minApy: lo, maxApy: rawHi, markerPct };
}
