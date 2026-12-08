/**
 * Hand-drawn fill patterns.
 *
 * Excalidraw never fills a shape with flat ink by default; it hatches it with
 * closely spaced strokes. These generators emit the stroke geometry for a given
 * outline so fills inherit the same wobble as the outline itself.
 */
import { f } from './util.js';

export const FILL_STYLES = ['hachure', 'cross-hatch', 'zigzag', 'dots', 'solid'];

/**
 * Winding number of `points` around `(x, y)`.
 *
 * SVG fills with the *non-zero* rule, so "inside" is not the parity of the
 * crossings: a path that doubles back on itself (Mermaid's `[[subroutine]]`
 * outline is one path that runs out to the inner bar and returns) winds twice
 * over the same ground. Pairing crossings two-at-a-time — the even-odd rule —
 * then flips inside/outside at the wrong points and sends hatching outside the
 * shape, which is what made shading poke past node borders.
 */
export function windingAt(points, x, y) {
  let w = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const q = points[(i + 1) % points.length];
    const side = (q.x - p.x) * (y - p.y) - (x - p.x) * (q.y - p.y);
    if (p.y <= y) {
      if (q.y > y && side > 0) w++;
    } else if (q.y <= y && side < 0) w--;
  }
  return w;
}

/** Clip a line spanning the shape's bbox to the polygon, keeping the inside runs. */
function clipLine(points, a, b) {
  const ix = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const q = points[(i + 1) % points.length];
    const d1 = (q.x - p.x) * (a.y - p.y) - (q.y - p.y) * (a.x - p.x);
    const d2 = (q.x - p.x) * (b.y - p.y) - (q.y - p.y) * (b.x - p.x);
    if (d1 * d2 > 0) continue;
    const d3 = (p.y - a.y) * (b.x - a.x) - (p.x - a.x) * (b.y - a.y);
    const d4 = (q.y - a.y) * (b.x - a.x) - (q.x - a.x) * (b.y - a.y);
    if (d3 * d4 > 0) continue;
    const den = (b.x - a.x) * (q.y - p.y) - (b.y - a.y) * (q.x - p.x);
    if (Math.abs(den) < 1e-9) continue;
    // Solve a + t(b - a) = p + u(q - p) for t; cross both sides with (q - p).
    const t = ((p.x - a.x) * (q.y - p.y) - (p.y - a.y) * (q.x - p.x)) / den;
    if (t < 0 || t > 1) continue;
    ix.push({ t, p: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t } });
  }
  if (ix.length < 2) return [];
  ix.sort((u, v) => u.t - v.t);
  // Crossings only split the line into candidate intervals; which of those are
  // filled is decided by testing a probe point with the same rule the browser
  // will use when it fills the outline.
  const runs = [];
  let open = null;
  for (let i = 0; i <= ix.length; i++) {
    const t0 = i === 0 ? 0 : ix[i - 1].t;
    const t1 = i === ix.length ? 1 : ix[i].t;
    if (t1 - t0 <= 1e-6) continue;
    const mid = (t0 + t1) / 2;
    if (windingAt(points, a.x + (b.x - a.x) * mid, a.y + (b.y - a.y) * mid) === 0) {
      open = null;
      continue;
    }
    const from = i === 0 ? { x: a.x, y: a.y } : ix[i - 1].p;
    const to = i === ix.length ? { x: b.x, y: b.y } : ix[i].p;
    if (open) open[1] = to;
    else {
      open = [from, to];
      runs.push(open);
    }
  }
  return runs;
}

function bboxOf(points) {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of points) {
    if (p.x < x0) x0 = p.x;
    if (p.y < y0) y0 = p.y;
    if (p.x > x1) x1 = p.x;
    if (p.y > y1) y1 = p.y;
  }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}

const line = (a, b) => `M${f(a.x)},${f(a.y)}L${f(b.x)},${f(b.y)}`;

/** Hatching at `angle` degrees, `gap` apart, clipped to the outline. */
export function hachure(outline, { gap = 7, angle = -41, inset = 0 } = {}) {
  const bb = bboxOf(outline);
  if (!Number.isFinite(bb.x0) || bb.w <= 0 || bb.h <= 0) return '';
  const rad = (angle * Math.PI) / 180;
  const dx = Math.cos(rad);
  const dy = Math.sin(rad);
  // Project the bbox corners onto the perpendicular axis to find sweep bounds.
  const cx = (bb.x0 + bb.x1) / 2;
  const cy = (bb.y0 + bb.y1) / 2;
  const radius = Math.hypot(bb.w, bb.h) / 2 + 2;
  const px = -dy;
  const py = dx;
  let d = '';
  for (let off = -radius; off <= radius; off += gap) {
    const mx = cx + px * off;
    const my = cy + py * off;
    const a = { x: mx - dx * radius, y: my - dy * radius };
    const b = { x: mx + dx * radius, y: my + dy * radius };
    for (const [p, q] of clipLine(outline, a, b)) {
      // Pull each hatch line's ends in slightly so the pattern reads as separate
      // strokes rather than a printed screen. `inset` adds to that: the visible
      // border is the *displaced* outline, which can sit a pixel inside the
      // polygon the hatching was clipped to, so stopping exactly on the
      // geometry would leave strokes peeking out along the edge.
      const len = Math.hypot(q.x - p.x, q.y - p.y);
      if (len < 0.5) continue;
      const shrink = Math.min(Math.max(1.2, inset), len / 4);
      const ux = (q.x - p.x) / len;
      const uy = (q.y - p.y) / len;
      d += line({ x: p.x + ux * shrink, y: p.y + uy * shrink }, { x: q.x - ux * shrink, y: q.y - uy * shrink });
    }
  }
  return d;
}

export function crossHatch(outline, { gap = 9 } = {}) {
  return hachure(outline, { gap, angle: -41 }) + hachure(outline, { gap, angle: 41 });
}

/** Continuous back-and-forth strokes, clipped per scan line. */
export function zigzag(outline, { gap = 8 } = {}) {
  const bb = bboxOf(outline);
  if (!Number.isFinite(bb.x0) || bb.w <= 0) return '';
  let d = '';
  let flip = false;
  for (let y = bb.y0 + gap / 2; y < bb.y1; y += gap) {
    const a = { x: bb.x0 - 2, y };
    const b = { x: bb.x1 + 2, y };
    for (const [p, q] of clipLine(outline, a, b)) {
      const from = flip ? q : p;
      const to = flip ? p : q;
      d += line(from, to);
    }
    flip = !flip;
  }
  return d;
}

export function solidOutline(outline) {
  if (outline.length < 3) return '';
  let d = `M${f(outline[0].x)},${f(outline[0].y)}`;
  for (let i = 1; i < outline.length; i++) d += `L${f(outline[i].x)},${f(outline[i].y)}`;
  return `${d}Z`;
}

export function dots(outline, { gap = 9, size = 1.5 } = {}) {
  const bb = bboxOf(outline);
  if (!Number.isFinite(bb.x0)) return '';
  let d = '';
  let row = 0;
  for (let y = bb.y0 + gap / 2; y < bb.y1; y += gap, row++) {
    const shift = row % 2 ? gap / 2 : 0;
    for (let x = bb.x0 + gap / 2 + shift; x < bb.x1; x += gap) {
      if (!pointInPolygon(outline, x, y)) continue;
      d += `M${f(x - size)},${f(y)}a${f(size)},${f(size)} 0 1,0 ${f(size * 2)},0a${f(size)},${f(size)} 0 1,0 ${f(-size * 2)},0`;
    }
  }
  return d;
}

export function pointInPolygon(points, x, y) {
  return windingAt(points, x, y) !== 0;
}

export function fillPath(style, outline) {
  switch (style) {
    case 'cross-hatch':
      return crossHatch(outline);
    case 'zigzag':
      return zigzag(outline);
    case 'dots':
      return dots(outline);
    case 'solid':
      return solidOutline(outline);
    default:
      return hachure(outline);
  }
}
