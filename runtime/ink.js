/**
 * Turn a laid-out SVG into hand-drawn ink.
 *
 * Mermaid owns layout; this module owns the pen. Every drawable is re-sampled
 * from its real geometry (`getPointAtLength`), so curved connectors keep their
 * curve while the ink wobbles, and joints that must stay put — arrow tips, node
 * corners — are pinned.
 *
 * Each outline is written as two overlapping sub-paths inside one `d`. Two
 * slightly disagreeing passes in a single element is what makes a line read as
 * drawn twice rather than as a mechanical stroke, and it costs no extra DOM.
 */
import { createRng, sketchSampledPath } from './sketch.js';
import { hachure } from './fills.js';

const DRAWABLE = 'path,rect,circle,ellipse,line,polygon,polyline';
const SVG_NS = 'http://www.w3.org/2000/svg';

/** Seed derived from the diagram text so a given diagram is stable across renders. */
export function seedFrom(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function sampleOf(el) {
  const tag = el.tagName.toLowerCase();
  const n = (a, d = 0) => {
    const v = el.getAttribute(a);
    if (v === null) return d;
    const parsed = Number.parseFloat(v);
    return Number.isFinite(parsed) ? parsed : d;
  };

  if (tag === 'path') {
    const d = el.getAttribute('d') || '';
    // A `d` may chain several sub-paths (`M…Z M…Z`). `getPointAtLength` walks
    // them as one continuous run, so sampling a multi-loop outline would cut
    // straight across the jump between loops. Sample the first sub-path only.
    const subpaths = d.match(/[Mm][^Mm]*/g) || [];
    const first = subpaths.length > 1 ? subpaths[0] : d;
    const closed = /z\s*$/i.test(first.trim());
    const probe = subpaths.length > 1 ? el.ownerDocument.createElementNS(SVG_NS, 'path') : el;
    if (probe !== el) {
      probe.setAttribute('d', first);
      // Invisible but still laid out: `visibility: hidden` keeps path metrics
      // measurable while `display: none` would not.
      probe.setAttribute('fill', 'none');
      probe.setAttribute('stroke', 'none');
      probe.setAttribute('visibility', 'hidden');
      el.parentNode?.insertBefore(probe, el);
    }
    const len = probe.getTotalLength?.() ?? 0;
    if (!len) {
      if (probe !== el) probe.remove();
      return null;
    }
    // ~26 samples keeps a curve faithful while staying cheap on large diagrams.
    const step = Math.max(1.2, Math.min(9, len / 26));
    const count = Math.max(2, Math.min(140, Math.round(len / step) + 1));
    const points = [];
    for (let i = 0; i < count; i++) {
      const p = probe.getPointAtLength((i / (count - 1)) * len);
      points.push({ x: p.x, y: p.y });
    }
    // Sampling must finish before the probe leaves the tree: a detached path
    // reports zero for every length query.
    if (probe !== el) probe.remove();
    return { points, closed };
  }

  if (tag === 'line') {
    return {
      points: [
        { x: n('x1'), y: n('y1') },
        { x: n('x2'), y: n('y2') },
      ],
      closed: false,
    };
  }

  if (tag === 'polygon' || tag === 'polyline') {
    const raw = (el.getAttribute('points') || '').trim();
    if (!raw) return null;
    const nums = raw.split(/[\s,]+/).map(Number).filter((v) => Number.isFinite(v));
    const points = [];
    for (let i = 0; i + 1 < nums.length; i += 2) points.push({ x: nums[i], y: nums[i + 1] });
    return points.length >= 2 ? { points, closed: tag === 'polygon' } : null;
  }

  if (tag === 'rect') {
    const x = n('x');
    const y = n('y');
    const w = n('width');
    const h = n('height');
    if (w <= 0 || h <= 0) return null;
    const rx = Math.max(0, Math.min(n('rx'), w / 2));
    const ry = Math.max(0, Math.min(n('ry', rx), h / 2));
    if (rx <= 0.5 || ry <= 0.5) {
      return {
        points: [
          { x, y },
          { x: x + w, y },
          { x: x + w, y: y + h },
          { x, y: y + h },
        ],
        closed: true,
      };
    }
    const points = [];
    const arc = (cx, cy, a0, a1, steps = 5) => {
      for (let i = 0; i <= steps; i++) {
        const a = a0 + ((a1 - a0) * i) / steps;
        points.push({ x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry });
      }
    };
    arc(x + rx, y + ry, Math.PI, Math.PI * 1.5);
    arc(x + w - rx, y + ry, Math.PI * 1.5, Math.PI * 2);
    arc(x + w - rx, y + h - ry, 0, Math.PI * 0.5);
    arc(x + rx, y + h - ry, Math.PI * 0.5, Math.PI);
    return { points, closed: true };
  }

  if (tag === 'circle' || tag === 'ellipse') {
    const cx = n('cx');
    const cy = n('cy');
    const rx = tag === 'circle' ? n('r') : n('rx');
    const ry = tag === 'circle' ? n('r') : n('ry');
    if (rx <= 0 || ry <= 0) return null;
    const steps = Math.max(20, Math.min(56, Math.round((rx + ry) * 0.7)));
    const points = [];
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      points.push({ x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry });
    }
    return { points, closed: true };
  }

  return null;
}

/** Two disagreeing passes of one outline, concatenated into a single `d`. */
function twoPasses(points, closed, rng, amplitude) {
  return (
    sketchSampledPath(points, rng, { closed, amplitude }) +
    sketchSampledPath(points, rng, { closed, amplitude: amplitude * 0.8 })
  );
}

const isNone = (v) => !v || v === 'none' || v === 'transparent' || v.startsWith('url(');

function opacityOf(el) {
  const o = Number.parseFloat(el.getAttribute('opacity') ?? '1');
  return Number.isFinite(o) ? o : 1;
}

/** Containers that own a filled background in Mermaid's output. */
const FILL_OWNERS = 'g.node, g.cluster, g.actor, g.actor-top, g.actor-bottom, g.classGroup, g.statediagram-state';

/**
 * Decide what colour a closed outline is *meant* to be filled with.
 *
 * Mermaid does not always write the fill onto the shape: for `look: classic`
 * nodes it keeps the background in a stylesheet instead, so the computed value
 * on the outline is `none` while a sibling `<rect>` carries the theme colour.
 * Falling back to the container's own fill keeps the node tinted the way the
 * theme intends, and keeps hatching available.
 */
function fillOwners(svg, { paper = null, palette = true, seed = 1, dark = false } = {}) {
  const owner = new Map();
  const swatches = dark ? PASTELS_DARK : PASTELS;
  let i = 0;
  for (const group of svg.querySelectorAll(FILL_OWNERS)) {
    let color = null;
    for (const el of group.querySelectorAll(DRAWABLE)) {
      const value = el.getAttribute('fill');
      if (!isNone(value)) {
        color = value;
        break;
      }
    }
    // A theme background is a placeholder, not a choice: give the node a paper
    // tint of its own so neighbouring boxes stay tellable apart.
    if (palette && isGenericFill(color, paper)) {
      color = swatches[(seed + i) % swatches.length];
    }
    i++;
    owner.set(group, color || paper);
  }
  return owner;
}

function resolveFill(el, owner, fallback) {
  const own = el.getAttribute('fill');
  const group = el.closest(FILL_OWNERS);
  const inherited = group && owner.has(group) ? owner.get(group) : null;
  if (!isNone(own)) {
    // A node whose outline carries the theme colour still gets the tint.
    if (inherited && isGenericFill(own, fallback)) return inherited;
    return own;
  }
  return inherited || fallback;
}

/**
 * Excalidraw's pastel palette.
 *
 * Mermaid hands every node the same theme background, which makes a hand-drawn
 * diagram read as one grey mass. Cycling these across nodes restores the
 * sketched-on-paper colourfulness — and, because the fill is only ever drawn as
 * hatching, it stays a tint instead of a slab of plastic colour.
 */
const PASTELS = ['#a5d8ff', '#ffec99', '#b2f2bb', '#ffc9c9', '#d0bfff', '#ffd8a8', '#c3fae8', '#e5dbff'];

/** On a dark canvas the same hues have to sit deeper to stay readable. */
const PASTELS_DARK = ['#3b6ea5', '#8f7a22', '#3f8a5a', '#8a4a52', '#6a5aa0', '#8a6338', '#2f7a70', '#55529c'];

const rgbOf = (value) => {
  const m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(value || '');
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
  const h = /^#([0-9a-f]{6})$/i.exec(value || '');
  if (h) {
    const n = Number.parseInt(h[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  return null;
};

const near = (a, b) => Math.abs(a[0] - b[0]) < 8 && Math.abs(a[1] - b[1]) < 8 && Math.abs(a[2] - b[2]) < 8;

/** Same colour written two different ways? Used to spot a fill that is just paper. */
function sameColour(a, b) {
  if (!a || !b) return false;
  const ca = rgbOf(a);
  const cb = rgbOf(b);
  if (ca && cb) return near(ca, cb);
  return String(a).toLowerCase() === String(b).toLowerCase();
}

/**
 * Is this the theme's own background, i.e. a colour nobody chose deliberately?
 *
 * Mermaid reports the same colour as `#fff9e6` or `rgb(255, 249, 230)` depending
 * on the path it took, so the paper is matched numerically — a string compare
 * silently misses and leaves every node the colour of the page.
 */
function isGenericFill(value, paper) {
  if (!value) return true;
  const c = rgbOf(value);
  if (!c) return false;
  const p = paper ? rgbOf(paper) : null;
  if (p && near(c, p)) return true;
  // Near-white / near-cream backgrounds carry no intent worth preserving.
  if (c[0] > 235 && c[1] > 230 && c[2] > 205) return true;
  // Same on a dark canvas: a near-background fill is a placeholder.
  return c[0] < 60 && c[1] < 60 && c[2] < 60;
}

/**
 * Element whose geometry we may rewrite in place.
 *
 * Only `<path>` can take an arbitrary `d`; every other primitive has to be
 * swapped for one.
 */
function asPath(el, d) {
  const tag = el.tagName.toLowerCase();
  if (tag === 'path') {
    el.setAttribute('d', d);
    return el;
  }
  const path = el.ownerDocument.createElementNS(SVG_NS, 'path');
  for (const attr of el.attributes) path.setAttribute(attr.name, attr.value);
  // rx/ry describe a rounded rect and no longer mean anything on a path.
  path.removeAttribute('rx');
  path.removeAttribute('ry');
  path.setAttribute('d', d);
  el.replaceWith(path);
  return path;
}

/**
 * Ink every drawable inside `svg`.
 *
 * `svg` must be attached to a rendered document: the sampling relies on the
 * browser's own path metrics.
 */
export function handDraw(svg, { seed = 1, amplitude = 0.85, hatch = true, hatchGap = 7, paper = null, dark = false } = {}) {
  const base = seed >>> 0;
  const doc = svg.ownerDocument;
  const owners = fillOwners(svg, { paper, seed: base, dark });
  // Snapshot first: we are mutating the tree as we go.
  const shapes = [...svg.querySelectorAll(DRAWABLE)];
  let clipRoot = null;
  // Clip ids must be unique per document, not just per call: a page can hold
  // several hand-drawn diagrams, and two `defs` defining the same id would make
  // the browser resolve `url(#…)` to whichever came first — pointing a shape at
  // another shape's silhouette.
  let clipSerial = handDraw.serial || 0;

  shapes.forEach((original, index) => {
    if (!original.isConnected) return;
    const inMarker = !!original.closest('marker');
    const sample = sampleOf(original);
    if (!sample || sample.points.length < 2) return;
    const { points, closed } = sample;

    const seedFor =
      base + Math.round(points[0].x * 31 + points[0].y * 17) + index * 7919;
    const rng = createRng(seedFor);
    const amp = inMarker ? Math.max(0.28, amplitude * 0.4) : amplitude;

    const fillAttr = resolveFill(original, owners, paper);
    const fillOpacity = opacityOf(original);
    const strokeWidth = Number.parseFloat(original.getAttribute('stroke-width') ?? '0') || 1.2;

    const path = asPath(original, twoPasses(points, closed, rng, amp));
    path.setAttribute('data-sketch', '1');
    if (!inMarker) {
      path.setAttribute('stroke-linecap', 'round');
      path.setAttribute('stroke-linejoin', 'round');
    }

    // A flat fill reads as a plastic shape next to sketchy outlines, so solid
    // fills become hatching: the same ink, drawn as shading.
    // A fill that merely repeats the paper colour is not a tint at all — some
    // outlines have no owning group, so the fallback hands them the canvas
    // colour. Hatching in the paper colour would be invisible in both themes,
    // so those shapes borrow a tint of their own instead.
    const bare = !fillAttr || sameColour(fillAttr, paper);
    const tint = bare ? (dark ? PASTELS_DARK : PASTELS)[(seedFor >>> 0) % 8] : fillAttr;
    const fillable = hatch && !inMarker && closed && points.length > 3 && !isNone(tint || '');
    if (!fillable) {
      if (closed) path.setAttribute('fill', 'none');
      return;
    }
    // Hatching is clipped to the shape as it was laid out, but the border the
    // reader sees is the displaced ink, which wanders off that geometry by up to
    // `amp`. Rather than guess how far, the shading is also cut by `clipPath`s
    // holding the very strokes we just drew.
    //
    // The outline is *two* disagreeing passes, and clipping by their union is
    // not enough: both loops run the same way, so a point in the gap between
    // them is wound twice and the browser still calls it "inside" — hatch then
    // fills that gap, which at a sharp corner (a diamond apex) reads as shading
    // poking out past the border. Nesting one clip per pass intersects them, so
    // a stroke is only painted where it lies inside *both* passes.
    const passes = (path.getAttribute('d') || '').split(/(?=M)/).filter(Boolean);
    const shading = hachure(points, { gap: hatchGap, inset: strokeWidth * 0.5 });
    if (!shading) {
      path.setAttribute('fill', 'none');
      return;
    }
    const ghost = doc.createElementNS(SVG_NS, 'path');
    ghost.setAttribute('d', shading);
    ghost.setAttribute('fill', 'none');
    // The tint *is* the shading: Excalidraw builds fills out of the fill colour
    // itself, so hatching carries the pastel at near-full strength.
    ghost.setAttribute('stroke', tint);
    ghost.setAttribute('stroke-width', String(Math.max(1.1, strokeWidth * 0.9)));
    ghost.setAttribute('stroke-linecap', 'round');
    ghost.setAttribute('opacity', String(Math.min(1, fillOpacity) * 0.85));
    ghost.setAttribute('pointer-events', 'none');
    ghost.setAttribute('data-sketch-shade', '1');

    if (!clipRoot) {
      clipRoot = doc.createElementNS(SVG_NS, 'defs');
      clipRoot.setAttribute('data-sketch-clips', '1');
      svg.insertBefore(clipRoot, svg.firstChild);
    }
    // One clip per pass. `clip-path` takes a single reference, so a second pass
    // is applied on a wrapper group: nested clips intersect, which is what we
    // want — shading must lie inside every pass to be painted.
    const makeClip = (d) => {
      const clipId = `dshmsk-clip-${clipSerial++}`;
      const clipPath = doc.createElementNS(SVG_NS, 'clipPath');
      clipPath.setAttribute('id', clipId);
      const clipShape = doc.createElementNS(SVG_NS, 'path');
      clipShape.setAttribute('d', d);
      clipPath.appendChild(clipShape);
      clipRoot.appendChild(clipPath);
      return clipId;
    };

    let layer = ghost;
    if (passes.length > 1) {
      layer = doc.createElementNS(SVG_NS, 'g');
      layer.setAttribute('clip-path', `url(#${makeClip(passes[0])})`);
      layer.appendChild(ghost);
    }
    ghost.setAttribute('clip-path', `url(#${makeClip(passes.length > 1 ? passes[1] : passes[0])})`);

    // The hatching is computed in the shape's own coordinate system, so it has
    // to be transformed exactly like the outline it belongs to. Mermaid hangs
    // the placement offset on the primitive itself rather than on an ancestor,
    // and a bare sibling would ignore it: the shading then lands one whole node
    // away and looks like it escaped the border.
    const placement = path.getAttribute('transform');
    if (placement) layer.setAttribute('transform', placement);

    // Insert the layer only — moving `ghost` out of it would drop the second
    // clip and leave the shading free to cross the border.
    path.parentNode?.insertBefore(layer, path);
    path.setAttribute('fill', 'none');
  });

  handDraw.serial = clipSerial;
  return svg;
}

/**
 * Redraw Mermaid's `<marker>` arrowheads.
 *
 * Markers carry their own tiny coordinate system, so their geometry is inked
 * independently of the edge that references them.
 */
export function handDrawMarkers(svg, { seed = 1 } = {}) {
  for (const marker of svg.querySelectorAll('marker')) {
    let i = 0;
    for (const shape of marker.querySelectorAll('path,polygon,polyline')) {
      const sample = sampleOf(shape);
      if (!sample || sample.points.length < 2) continue;
      const box = shape.getBBox?.();
      if (!box || (box.width < 0.4 && box.height < 0.4)) continue;
      const rng = createRng(seed + Math.round(box.width * 13 + box.height * 7) + i * 104729);
      // Arrowheads are small filled wedges: wobble the edges, keep the fill.
      const amp = Math.max(0.25, Math.min(box.width, box.height) * 0.05);
      const path = asPath(shape, sketchSampledPath(sample.points, rng, { closed: sample.closed, amplitude: amp }));
      path.setAttribute('stroke-linejoin', 'round');
      path.setAttribute('stroke-linecap', 'round');
      i++;
    }
  }
  return svg;
}

/**
 * Bake Mermaid's computed paint into presentation attributes.
 *
 * Mermaid paints through a stylesheet that we remove, because its selectors
 * would otherwise win over the inked geometry. Once it is gone an element falls
 * back to SVG defaults — black fill, no stroke — so every drawable would turn
 * into a filled blob. Copying the *computed* values onto the elements first
 * keeps the drawing intact and leaves the stylesheet free to be dropped.
 *
 * Only paint is copied. Geometry, transforms and layout stay where they are.
 */
export function freezePaint(svg) {
  const win = svg.ownerDocument.defaultView;
  if (!win) return svg;

  const copy = (el, props) => {
    const computed = win.getComputedStyle(el);
    for (const prop of props) {
      const value = computed.getPropertyValue(prop);
      if (!value) continue;
      el.setAttribute(prop, value);
    }
  };

  const PAINT = ['stroke', 'stroke-width', 'stroke-opacity', 'stroke-dasharray', 'stroke-dashoffset', 'fill', 'fill-opacity', 'opacity', 'stroke-miterlimit'];
  for (const el of svg.querySelectorAll(DRAWABLE)) copy(el, PAINT);

  // Labels are HTML inside foreignObject: `color` and the font survive the
  // stylesheet removal only if they are inline on each carrier element.
  for (const el of svg.querySelectorAll('text, tspan')) copy(el, ['fill', 'font-size', 'font-weight', 'font-family', 'text-anchor', 'opacity']);

  // Mermaid sizes every box around its labels, so the label's text metrics have
  // to stay exactly as measured. Two things threaten that once the stylesheet is
  // gone: the HTML carrier inherits whatever `font-size` the surrounding page
  // happens to have (14px in a chat card, 16px in the fullscreen viewer), and a
  // bare `<p>` regrows the browser's default `margin: 1em 0`. The second one is
  // what pushes a single line of text out of its box: 24px of line plus two 16px
  // margins is 56px inside a 24px-tall foreignObject, so the glyphs slide down
  // under whatever Mermaid paints next. Pin every metric that affects layout.
  const LABEL_BOX = 'foreignObject div, foreignObject span, foreignObject p, foreignObject th, foreignObject td, foreignObject li, foreignObject label';
  for (const el of svg.querySelectorAll(LABEL_BOX)) {
    const computed = win.getComputedStyle(el);
    const color = computed.getPropertyValue('color');
    if (color) el.style.color = color;
    el.style.fontSize = computed.getPropertyValue('font-size') || '16px';
    el.style.lineHeight = computed.getPropertyValue('line-height') || '1.5';
    el.style.fontWeight = computed.getPropertyValue('font-weight') || '400';
    el.style.textAlign = computed.getPropertyValue('text-align') || 'center';
    el.style.margin = '0';
    el.style.padding = '0';
    el.style.boxSizing = 'border-box';
  }
  // Mermaid wraps the label in `div > span > p`, which is not valid nesting: the
  // block `<p>` inside an inline `<span>` makes the engine synthesise an extra
  // anonymous block box, so the carrier grows to 40px inside a 24px-tall
  // foreignObject even with every margin zeroed. Centring the content and
  // pinning the carrier to the box height removes the surplus instead of
  // letting it push the glyphs downward.
  for (const div of svg.querySelectorAll('foreignObject > div, foreignObject > span')) {
    div.style.display = 'flex';
    div.style.alignItems = 'center';
    div.style.justifyContent = 'center';
    div.style.width = '100%';
    div.style.height = '100%';
    div.style.whiteSpace = 'pre';
  }
  for (const p of svg.querySelectorAll('foreignObject p')) p.style.display = 'block';
  // Mermaid lets labels bleed past the foreignObject box; the SVG default is
  // `hidden`, which would clip a slightly-too-wide handwriting glyph.
  for (const fo of svg.querySelectorAll('foreignObject')) fo.setAttribute('overflow', 'visible');
  return svg;
}

/** Point the whole diagram at the handwriting font stack. */
export function applyHandwritingFont(svg, family) {
  svg.style.fontFamily = family;
  const targets = svg.querySelectorAll(
    'text, tspan, foreignObject div, foreignObject span, foreignObject p, foreignObject th, foreignObject td, foreignObject li, foreignObject label',
  );
  for (const el of targets) el.style.fontFamily = family;
  return svg;
}
