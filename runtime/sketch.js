/**
 * Hand-drawn geometry primitives.
 *
 * The visual language is Excalidraw's: every stroke is drawn twice with a
 * slightly different random seed, the two passes never quite agree, and a
 * straight edge is allowed to bow a little. Endpoints stay exact so arrowheads
 * and node connections still land where the layout put them.
 */

/** Small, fast, deterministic PRNG so a given diagram always looks the same. */
export function createRng(seed) {
  let s = (seed >>> 0) || 0x9e3779b9;
  return function rng() {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

const f = (n) => {
  const r = Math.round(n * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
};

/**
 * Low-frequency displacement profile in [-1, 1].
 *
 * Per-point white noise reads as a jittery scan rather than a hand-drawn line;
 * interpolating between a handful of random anchors gives the gentle bow a
 * real pen makes over a long stroke.
 */
export function noiseProfile(count, rng, knots) {
  if (count <= 0) return [];
  const k = Math.max(2, Math.min(knots ?? 5, count));
  const anchors = Array.from({ length: k }, () => (rng() - 0.5) * 2);
  const out = new Array(count);
  const span = k - 1;
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0 : (i / (count - 1)) * span;
    const i0 = Math.floor(t);
    const i1 = Math.min(span, i0 + 1);
    const w = t - i0;
    const s = w * w * (3 - 2 * w);
    out[i] = anchors[i0] * (1 - s) + anchors[i1] * s;
  }
  return out;
}

/** Offset sampled points along their normals; endpoints stay pinned. */
export function wobblePoints(points, { rng, amplitude = 1.1, closed = false, knots }) {
  const n = points.length;
  if (n < 2 || amplitude === 0) return points.map((p) => ({ x: p.x, y: p.y }));
  const profile = noiseProfile(n, rng, knots);
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    const p = points[i];
    if (!closed && (i === 0 || i === n - 1)) {
      out[i] = { x: p.x, y: p.y };
      continue;
    }
    const prev = points[i === 0 ? n - 1 : i - 1];
    const next = points[i === n - 1 ? 0 : i + 1];
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const t = n === 1 ? 0 : i / (n - 1);
    // Taper towards the ends of an open stroke so joins stay tight.
    const env = closed ? 1 : Math.min(1, Math.sin(Math.PI * t) * 2.4);
    const off = profile[i] * amplitude * env;
    out[i] = { x: p.x + nx * off, y: p.y + ny * off };
  }
  return out;
}

/** Catmull-Rom through the points, emitted as cubic beziers. */
export function smoothPath(points, closed = false) {
  const n = points.length;
  if (n === 0) return '';
  if (n === 1) return `M${f(points[0].x)},${f(points[0].y)}`;
  if (n === 2) {
    return `M${f(points[0].x)},${f(points[0].y)}L${f(points[1].x)},${f(points[1].y)}`;
  }
  const at = (i) => {
    if (closed) return points[(i + n) % n];
    return points[Math.max(0, Math.min(n - 1, i))];
  };
  let d = `M${f(points[0].x)},${f(points[0].y)}`;
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const p0 = at(i - 1);
    const p1 = at(i);
    const p2 = at(i + 1);
    const p3 = at(i + 2);
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = p2.y - (p3.y - p1.y) / 6;
    d += `C${f(c1x)},${f(c1y)} ${f(c2x)},${f(c2y)} ${f(p2.x)},${f(p2.y)}`;
  }
  if (closed) d += 'Z';
  return d;
}

/**
 * One hand-drawn stroke from `a` to `b`.
 *
 * Both endpoints are exact; the two control points are nudged, which is what
 * gives a nominally straight edge its slight bow without moving the joints.
 */
export function sketchSegment(a, b, rng, amplitude = 1.1, bow = 1) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 0.01) return '';
  const amp = Math.min(amplitude, len / 6);
  const j = () => (rng() - 0.5) * 2;
  const bowAmt = bow * amp * j() * 0.55;
  const nx = -dy / len;
  const ny = dx / len;
  const c1 = {
    x: a.x + dx / 3 + nx * (amp * j() * 0.9 + bowAmt),
    y: a.y + dy / 3 + ny * (amp * j() * 0.9 + bowAmt),
  };
  const c2 = {
    x: a.x + (dx * 2) / 3 + nx * (amp * j() * 0.9 + bowAmt),
    y: a.y + (dy * 2) / 3 + ny * (amp * j() * 0.9 + bowAmt),
  };
  return `C${f(c1.x)},${f(c1.y)} ${f(c2.x)},${f(c2.y)} ${f(b.x)},${f(b.y)}`;
}

/**
 * Stroked outline of a polygon, corners pinned.
 *
 * Keeping every vertex exact is what preserves a diamond's sharp points while
 * still looking drawn rather than plotted.
 */
export function sketchPolygonPath(points, rng, { closed = true, amplitude = 1.1 } = {}) {
  const n = points.length;
  if (n < 2) return '';
  let d = `M${f(points[0].x)},${f(points[0].y)}`;
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    const seg = sketchSegment(a, b, rng, amplitude, 0.8);
    if (seg) d += seg;
  }
  if (closed) d += 'Z';
  return d;
}

/** Opened-out corners of a rectangle, optionally with arc points at the corners. */
export function rectPoints(x, y, w, h, radius = 0) {
  const r = Math.max(0, Math.min(radius, Math.min(w, h) / 2));
  if (r <= 0.5) {
    return [
      { x, y },
      { x: x + w, y },
      { x: x + w, y: y + h },
      { x, y: y + h },
    ];
  }
  const pts = [];
  const steps = 3;
  const corner = (cx, cy, from, to) => {
    for (let i = 0; i <= steps; i++) {
      const a = from + ((to - from) * i) / steps;
      pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
    }
  };
  corner(x + r, y + r, Math.PI, Math.PI * 1.5);
  corner(x + w - r, y + r, Math.PI * 1.5, Math.PI * 2);
  corner(x + w - r, y + h - r, 0, Math.PI * 0.5);
  corner(x + r, y + h - r, Math.PI * 0.5, Math.PI);
  return pts;
}

/** Sampled parametric ellipse, used for circles and ellipses. */
export function ellipsePoints(cx, cy, rx, ry, steps = 40) {
  const pts = [];
  const n = Math.max(12, Math.min(steps, Math.round((rx + ry) * 0.9)));
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    pts.push({ x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry });
  }
  return pts;
}

/**
 * Re-draw an arbitrary path through resampled, displaced points.
 *
 * Used for edges and any shape whose geometry is already a path: the shape is
 * preserved, only the ink wobbles.
 */
export function sketchSampledPath(points, rng, { closed = false, amplitude = 0.9 } = {}) {
  if (points.length < 2) return '';
  const moved = wobblePoints(points, { rng, amplitude, closed, knots: 4 });
  return smoothPath(moved, closed);
}

/** Two short strokes forming an open arrowhead, Excalidraw style. */
export function sketchArrowHead(tip, from, rng, size = 11) {
  const dx = tip.x - from.x;
  const dy = tip.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const angle = Math.PI / 7;
  const out = [];
  for (const sign of [-1, 1]) {
    const ca = Math.cos(angle * sign);
    const sa = Math.sin(angle * sign);
    const bx = tip.x - (ux * ca - uy * sa) * size;
    const by = tip.y - (ux * sa + uy * ca) * size;
    out.push(sketchSegment({ x: bx, y: by }, tip, rng, 0.9, 0.6));
  }
  const a = out[0];
  const b = out[1];
  return a && b ? `M${f(tip.x)},${f(tip.y)}${a}M${f(tip.x)},${f(tip.y)}${b}` : '';
}
