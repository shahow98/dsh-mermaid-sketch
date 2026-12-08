/**
 * Font faces for the hand-drawn look.
 *
 * Excalifont is Excalidraw's own handwriting face (SIL OFL 1.1). It ships as
 * seven unicode-range subsets, inlined by the build as data URIs so rendering
 * needs no extra request and cannot be broken by CORS.
 *
 * The subsets are declared as *separate families* stacked in one font-family
 * list rather than as one family with `unicode-range`. Per-glyph fallback across
 * a family list does exactly what the subsets are for, and it keeps working even
 * if a subset's range metadata drifts.
 *
 * Chinese uses Xiaolai (小赖字体, SIL OFL 1.1) — the same CJK handwriting face
 * Excalidraw uses. Its full cut is 21 MB, and even a GB2312 subset is 1.4 MB, so
 * it is *not* inlined: the build emits `SketchCJK` as an @font-face pointing at a
 * separately served, immutably cached woff2. Browsers only fetch a face once a
 * rendered glyph needs it, so Latin-only diagrams never download it.
 */

const SUBSET_FAMILIES = ['SketchSub0', 'SketchSub1', 'SketchSub2', 'SketchSub3', 'SketchSub4', 'SketchSub5', 'SketchSub6'];

/** CSS family list, primary first, then the Excalifont subsets, then CJK and generic. */
export const FAMILY = [
  'DSH Sketch Hand',
  ...SUBSET_FAMILIES,
  'SketchCJK',
  'Xiaolai',
  'Segoe Print',
  'Bradley Hand',
  'LXGW WenKai',
  'KaiTi',
  'STKaiti',
  'Kaiti SC',
  'Comic Sans MS',
  'cursive',
]
  .map((n) => (n.includes(' ') ? `"${n}"` : n))
  .join(', ');

/** True when the text has any glyph the CJK face is needed for. */
export function hasCjk(text) {
  return /[\u3000-\u303f\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(text || '');
}

let registered = false;

/**
 * Install the @font-face rules once per document.
 *
 * Idempotent on purpose: several diagram cards mount at once and each would
 * otherwise try to add the same faces.
 */
export function ensureFonts(doc, fontCss) {
  if (registered || !doc || !fontCss) return false;
  registered = true;
  try {
    if (doc.querySelector('style[data-dsh-mermaid-sketch="fonts"]')) return true;
    const style = doc.createElement('style');
    style.setAttribute('data-dsh-mermaid-sketch', 'fonts');
    style.textContent = fontCss;
    doc.head.appendChild(style);
  } catch {
    registered = false;
    return false;
  }
  return true;
}

/**
 * Wait for the handwriting faces before measuring.
 *
 * Mermaid measures text to size its nodes; if the font swaps in after layout the
 * labels overflow their boxes, so the sketch pass waits here — but never longer
 * than `timeout`, because a diagram that renders late is worse than one that
 * renders in the fallback face.
 *
 * `sample` is the diagram source. When it contains CJK, the Xiaolai face is
 * explicitly requested (it is a separate network fetch) and awaited under the
 * same budget; a Latin-only diagram skips that entirely.
 */
export async function waitForFonts(doc, timeout = 2000, sample = '') {
  const faces = doc?.fonts;
  if (!faces?.load) return;
  const guard = new Promise((resolve) => setTimeout(resolve, timeout));
  const loads = [faces.load(`16px "SketchSub0"`, 'M').catch(() => {})];
  if (hasCjk(sample)) {
    // Load the exact glyphs the diagram will draw, so one request covers labels.
    const probe = (sample.match(/[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/g) || []).slice(0, 64).join('');
    loads.push(faces.load(`16px SketchCJK`, probe || '中').catch(() => {}));
  }
  try {
    await Promise.race([Promise.all(loads), guard]);
    await Promise.race([faces.ready, guard]);
  } catch {
    /* best-effort: the fallback stack still renders */
  }
}
