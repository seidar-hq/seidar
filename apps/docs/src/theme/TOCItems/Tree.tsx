import React, {useMemo} from 'react';
import Link from '@docusaurus/Link';

type TocHeading = {
  id: string;
  value: string;
  children?: TocHeading[];
};

type TOCItemTreeProps = {
  toc: TocHeading[];
  className?: string;
  linkClassName?: string;
};

type RowMeta = {
  depth: number;
  prevDepth: number | null;
  nextDepth: number | null;
  first: boolean;
  last: boolean;
};

type CssVars = React.CSSProperties & Record<`--${string}`, string>;

// Keep these in sync with the rail geometry in custom.css. Values are in CSS
// pixels, matching the visual proportions of the reference outline.
const RAIL_X = 8;
const RAIL_STEP = 8;
const TEXT_INDENT = 20;
const TEXT_STEP = 12;
const CURVE_HEIGHT = 12;
// The curve sits slightly below the row boundary, matching the reference
// outline, so the rails trim by different amounts above and below it.
const CURVE_TOP = 16 / 3;
const CURVE_BOTTOM = CURVE_HEIGHT - CURVE_TOP;
// Control points cross the midline so the curve turns tightly at the rails and
// runs nearly horizontal through the middle, matching the reference outline.
const CURVE_TENSION = 8.1;
const CURVE_PAD = 1;
const RAIL_COLOR = 'rgba(255, 255, 255, 0.09)';

function collectRowMeta(toc: TocHeading[]): RowMeta[] {
  const depths: number[] = [];
  const walk = (items: TocHeading[], depth: number) => {
    for (const item of items) {
      depths.push(depth);
      if (item.children?.length) {
        walk(item.children, depth + 1);
      }
    }
  };
  walk(toc, 0);
  return depths.map((depth, index) => ({
    depth,
    prevDepth: index > 0 ? depths[index - 1] : null,
    nextDepth: index < depths.length - 1 ? depths[index + 1] : null,
    first: index === 0,
    last: index === depths.length - 1,
  }));
}

// A boundary between heading levels gets a rounded S-curve connecting the
// previous row's rail to this row's rail. The rail line itself is trimmed by
// half the curve height on either side of the boundary so the curve takes over
// seamlessly.
function curveVars(prevDepth: number | null, depth: number): CssVars | null {
  if (prevDepth === null || prevDepth === depth) {
    return null;
  }
  const leftX = RAIL_X + prevDepth * RAIL_STEP;
  const rightX = RAIL_X + depth * RAIL_STEP;
  const dx = Math.abs(rightX - leftX);
  const width = dx + CURVE_PAD * 2;
  const left = Math.min(leftX, rightX) - CURVE_PAD;
  // The 1px rail stroke is drawn at integer x, so its center is x + 0.5.
  const startX = leftX + 0.5 - left;
  const endX = rightX + 0.5 - left;
  const path = `M${startX} 0 C${startX} ${CURVE_TENSION} ${endX} ${CURVE_HEIGHT - CURVE_TENSION} ${endX} ${CURVE_HEIGHT}`;
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${width}' height='${CURVE_HEIGHT}' viewBox='0 0 ${width} ${CURVE_HEIGHT}' fill='none'><path d='${path}' stroke='${RAIL_COLOR}' stroke-width='1'/></svg>`;
  return {
    '--toc-curve-left': `${left}px`,
    '--toc-curve-width': `${width}px`,
    '--toc-curve': `url("data:image/svg+xml,${encodeURIComponent(svg)}")`,
  };
}

function TOCItemTree({toc, className, linkClassName}: TOCItemTreeProps) {
  const rowMeta = useMemo(() => collectRowMeta(toc), [toc]);
  const cursor = {index: 0};

  const renderItems = (items: TocHeading[], depth: number): React.ReactNode =>
    items.map((heading) => {
      const meta = rowMeta[cursor.index++];
      const vars: CssVars = {
        '--toc-x': `${RAIL_X + depth * RAIL_STEP}px`,
        '--toc-pad': `${TEXT_INDENT + depth * TEXT_STEP}px`,
        '--toc-trim-top': meta.prevDepth !== null && meta.prevDepth !== depth ? `${CURVE_BOTTOM}px` : '0px',
        '--toc-trim-bottom': meta.nextDepth !== null && meta.nextDepth !== depth ? `${CURVE_TOP}px` : '0px',
        ...(curveVars(meta.prevDepth, depth) ?? {}),
      };
      const hasCurve = meta.prevDepth !== null && meta.prevDepth !== depth;
      const children = heading.children?.length ? heading.children : null;
      return (
        <li
          key={heading.id}
          style={vars}
          data-toc-depth={depth}
          data-toc-first={meta.first ? '' : undefined}
          data-toc-last={meta.last ? '' : undefined}
          data-toc-curve={hasCurve ? '' : undefined}>
          <Link
            to={`#${heading.id}`}
            className={linkClassName ?? undefined}
            // Developer-provided heading HTML, so assume it's safe.
            dangerouslySetInnerHTML={{__html: heading.value}}
          />
          {children ? <ul>{renderItems(children, depth + 1)}</ul> : null}
        </li>
      );
    });

  if (!toc.length) {
    return null;
  }

  return <ul className={className}>{renderItems(toc, 0)}</ul>;
}

export default React.memo(TOCItemTree);
