export type XYPoint = { x: number; y: number };

export type BaselineSegment = {
  side: "above" | "below";
  linePath: string;
  areaPath: string;
};

/**
 * Splits a chart polyline at `baselineY` into contiguous `above` (y <= baselineY)
 * and `below` (y > baselineY) segments with interpolated crossing points so each
 * segment draws its own stroke and area-to-baseline gradient cleanly with no seams.
 */
export function splitBaselineSegments(coords: XYPoint[], baselineY: number): BaselineSegment[] {
  if (coords.length < 2) return [];

  const EPS = 1e-4;
  type RawSeg = { side: "above" | "below"; pts: XYPoint[] };
  const raw: RawSeg[] = [];

  const pushEdge = (side: "above" | "below", a: XYPoint, b: XYPoint) => {
    const last = raw[raw.length - 1];
    if (last && last.side === side) {
      const tail = last.pts[last.pts.length - 1];
      if (Math.abs(tail.x - a.x) > 1e-3 || Math.abs(tail.y - a.y) > 1e-3) {
        last.pts.push(a);
      }
      last.pts.push(b);
    } else {
      raw.push({ side, pts: [a, b] });
    }
  };

  for (let i = 0; i < coords.length - 1; i++) {
    const a = coords[i];
    const b = coords[i + 1];
    const da = a.y - baselineY;
    const db = b.y - baselineY;

    if (da <= EPS && db <= EPS) {
      pushEdge("above", a, b);
    } else if (da >= -EPS && db >= -EPS) {
      pushEdge("below", a, b);
    } else {
      const denom = b.y - a.y;
      const t = Math.abs(denom) > 1e-9 ? (baselineY - a.y) / denom : 0.5;
      const mid: XYPoint = { x: a.x + t * (b.x - a.x), y: baselineY };
      pushEdge(da < 0 ? "above" : "below", a, mid);
      pushEdge(db < 0 ? "above" : "below", mid, b);
    }
  }

  return raw.map(({ side, pts }) => {
    const linePath = pts
      .map((p, idx) => `${idx === 0 ? "M" : "L"}${p.x.toFixed(2)},${p.y.toFixed(2)}`)
      .join(" ");
    const first = pts[0];
    const last = pts[pts.length - 1];
    const areaPath = `${linePath} L${last.x.toFixed(2)},${baselineY.toFixed(2)} L${first.x.toFixed(2)},${baselineY.toFixed(2)} Z`;
    return { side, linePath, areaPath };
  });
}
