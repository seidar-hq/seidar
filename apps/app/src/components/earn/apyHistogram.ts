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
 * Builds a non-empty APY distribution histogram using log1p-spaced bins so clustered
 * low/mid DeFi yields keep resolution alongside high-APY tails, every bar represents
 * at least one vault/pool, and the TVL-weighted average marker maps accurately onto
 * the rendered buckets.
 */
export function buildApyHistogram(
  values: number[],
  weightedApy: number | null,
  maxBars = 12,
): ApyHistogram {
  const valid = values
    .filter((v) => Number.isFinite(v) && v >= 0)
    .sort((a, b) => a - b);

  if (!valid.length) {
    return { buckets: [], minApy: null, maxApy: null, markerPct: null };
  }

  const lo = valid[0];
  const hi = valid[valid.length - 1];

  if (hi - lo < 0.05) {
    return {
      buckets: [
        {
          min: lo,
          max: hi,
          count: valid.length,
          heightPct: 100,
          label: `${lo.toFixed(1)}%`,
        },
      ],
      minApy: lo,
      maxApy: hi,
      markerPct: weightedApy != null && Number.isFinite(weightedApy) ? 50 : null,
    };
  }

  const logLo = Math.log1p(lo);
  const logHi = Math.log1p(hi);
  const logStep = (logHi - logLo) / maxBars;

  const raw = Array.from({ length: maxBars }, (_, i) => {
    const min = i === 0 ? lo : Math.expm1(logLo + i * logStep);
    const max = i === maxBars - 1 ? hi : Math.expm1(logLo + (i + 1) * logStep);
    return { min, max, count: 0 };
  });

  for (const v of valid) {
    const idx = Math.min(maxBars - 1, Math.max(0, Math.floor((Math.log1p(v) - logLo) / logStep)));
    raw[idx].count += 1;
  }

  const populated = raw.filter((b) => b.count > 0);
  const maxCount = Math.max(1, ...populated.map((b) => b.count));

  const buckets: ApyHistogramBucket[] = populated.map((b) => ({
    min: b.min,
    max: b.max,
    count: b.count,
    heightPct: Math.max(24, Math.round((b.count / maxCount) * 100)),
    label: fmtRange(b.min, b.max),
  }));

  let markerPct: number | null = null;
  if (weightedApy != null && Number.isFinite(weightedApy) && buckets.length > 0) {
    const m = buckets.length;
    if (m === 1) {
      markerPct = 50;
    } else if (weightedApy <= buckets[0].min) {
      markerPct = 4;
    } else if (weightedApy >= buckets[m - 1].max) {
      markerPct = 96;
    } else {
      let pos = 50;
      for (let i = 0; i < m; i++) {
        const b = buckets[i];
        if (weightedApy >= b.min && weightedApy <= b.max) {
          const frac = (weightedApy - b.min) / Math.max(b.max - b.min, 1e-6);
          pos = ((i + frac) / m) * 100;
          break;
        }
        if (i < m - 1 && weightedApy > b.max && weightedApy < buckets[i + 1].min) {
          pos = ((i + 1) / m) * 100;
          break;
        }
      }
      markerPct = Math.max(4, Math.min(96, pos));
    }
  }

  return { buckets, minApy: lo, maxApy: hi, markerPct };
}
