/**
 * Timeline label pre-layout.
 *
 * Mermaid's timeline renderer has its own line breaker (`wrap` inside the
 * timeline chunk), and it is much weaker than the rest of Mermaid:
 *
 *   - it splits on `/(\s+|<br>)/`, so `<br/>` and `<br />` — the self-closing
 *     forms almost everyone writes — are *not* recognised as breaks and stay
 *     glued to the text;
 *   - it splits on whitespace only, so a Chinese sentence, which has no spaces,
 *     is one atomic "word" and can never be broken, no matter how wide it is.
 *
 * The two together are why a CJK timeline collapses: every label stays on a
 * single line, overflows its 150px node, and neighbours paint over each other.
 *
 * The layout cannot be fixed after the fact — node heights are measured from the
 * wrapped line count *during* layout, so a too-short node is baked into the
 * geometry and the later ink pass has nothing correct to draw. So the source is
 * rewritten before it reaches Mermaid: normalise every `<br>` variant to the one
 * token Mermaid understands, then insert explicit breaks at plausible points
 * using real measured text width.
 */

/** Mermaid's timeline node text box; `wrap()` is called with this width. */
const NODE_TEXT_WIDTH = 150;

/**
 * Wrap to slightly less than the node width: Mermaid measures the result again
 * with `getComputedTextLength` and would insert its own break — at a bad spot —
 * if a line came out a hair too wide.
 */
const TARGET_WIDTH = NODE_TEXT_WIDTH - 10;

/** Font size Mermaid lays timeline labels out at. */
const FONT_SIZE = 16;

/** Characters that must not start a line (CJK 避头) or end one (避尾). */
const NO_LINE_START = /^[、。，．,.；;：:！!？?）)\]】》」』”’·…—~%‰℃"']$/;
const NO_LINE_END = /[（(\[【《「『“‘]$/;

const CJK = /[\u2e80-\u303f\u3040-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef]/;
/** Latin-1 characters that act as CJK-style separators, notably the 间隔号 `·`. */
const CJK_LIKE = /[\u00b7\u2014\u2026]/;

/**
 * Split one run of text into break-eligible units.
 *
 * CJK breaks per character, Latin per word: breaking an English word mid-way
 * reads as damage, while not breaking between Chinese characters leaves the
 * exact bug being fixed. Whitespace becomes its own unit so a line can end
 * there without swallowing the space.
 */
function tokenize(text) {
  const units = [];
  let latin = '';
  for (const ch of text) {
    if (CJK.test(ch) || CJK_LIKE.test(ch)) {
      if (latin) units.push(latin), (latin = '');
      units.push(ch);
    } else if (/\s/.test(ch)) {
      if (latin) units.push(latin), (latin = '');
      units.push(' ');
    } else {
      latin += ch;
    }
  }
  if (latin) units.push(latin);
  return units;
}

/** A text measurer for the handwriting face, or a width estimate if canvas is unavailable. */
function createMeasurer(doc, family) {
  let ctx = null;
  try {
    const canvas = doc.createElement('canvas');
    ctx = canvas.getContext('2d');
    if (ctx) ctx.font = `${FONT_SIZE}px ${family}`;
  } catch {
    ctx = null;
  }
  const fallback = (ch) => (CJK.test(ch) ? FONT_SIZE : FONT_SIZE * 0.55);
  return (text) => {
    if (ctx) {
      const w = ctx.measureText(text).width;
      if (Number.isFinite(w) && w > 0) return w;
    }
    let w = 0;
    for (const ch of text) w += fallback(ch);
    return w;
  };
}

/** Greedy wrap with a minimal CJK 避头尾 rule. */
function wrapSegment(segment, measure, width) {
  const units = tokenize(segment.trim());
  if (!units.length) return [];
  const lines = [];
  let line = '';

  const flush = () => {
    const text = line.trimEnd();
    if (text) lines.push(text);
    line = '';
  };

  for (const unit of units) {
    if (unit === ' ') {
      if (line && !line.endsWith(' ')) line += ' ';
      continue;
    }
    const candidate = line + unit;
    if (!line || measure(candidate) <= width) {
      line = candidate;
      continue;
    }
    // `unit` does not fit. Trailing punctuation and a lone closing bracket are
    // worse at the start of the next line than a hair over the edge here.
    if (NO_LINE_START.test(unit) && measure(candidate) <= width * 1.18) {
      line = candidate;
      continue;
    }
    // An opening bracket at the end of a line orphans the text it introduces.
    if (NO_LINE_END.test(line.trimEnd())) {
      const opener = line.trimEnd().slice(-1);
      line = line.trimEnd().slice(0, -1);
      flush();
      line = opener + unit;
      continue;
    }
    // A single Latin word wider than the node still has to break somewhere.
    flush();
    line = unit;
    while (measure(line) > width && line.length > 1) {
      let cut = line.length - 1;
      while (cut > 1 && measure(line.slice(0, cut)) > width) cut--;
      lines.push(line.slice(0, cut));
      line = line.slice(cut);
    }
  }
  flush();
  return lines;
}

/** Rewrite one timeline label (already `<br>`-normalised). */
function rewrapLabel(text, measure) {
  return text
    .split('<br>')
    .map((segment) => {
      const lines = wrapSegment(segment, measure, TARGET_WIDTH);
      return lines.length ? lines.join('<br>') : '';
    })
    .filter((segment) => segment !== '')
    .join('<br>');
}

/**
 * `period` may carry several events (`2026-03 : a : b`). The first colon splits
 * period from events; the rest split events from each other. Empty entries are
 * preserved so a stray `:` cannot silently merge two labels.
 */
function rewrapLine(line, measure) {
  const colon = line.indexOf(':');
  if (colon < 0) return line;
  const head = line.slice(0, colon);
  const events = line
    .slice(colon + 1)
    .split(':')
    .map((event) => rewrapLabel(event, measure) || event.trim());
  return `${head}: ${events.join(' : ')}`;
}

const SKIP_LINE = /^\s*(?:timeline\b|title\b|section\b|accTitle\b|accDescr\b|%%|$)/i;

/**
 * Prepare timeline source for Mermaid.
 *
 * Returns the original string unchanged when nothing needed fixing, so a
 * well-formed diagram keeps its exact seed (and therefore its exact ink).
 */
export function prepareTimelineSource(code, { doc = globalThis.document, family = 'sans-serif' } = {}) {
  const lines = String(code).split(/\r?\n/);

  // 1. Normalise `<br/>` / `<br />` / `<BR>` to the single token Mermaid's
  //    timeline `wrap()` actually breaks on.
  let normalized = false;
  const step1 = lines.map((line) => {
    const next = line.replace(/<br\s*\/?\s*>/gi, '<br>');
    if (next !== line) normalized = true;
    return next;
  });

  // 2. Break labels that are too wide to fit a node. Segments the author already
  //    broke by hand are left untouched unless they overflow on their own.
  const measure = createMeasurer(doc, family);
  return step1
    .map((line) => (SKIP_LINE.test(line) ? line : rewrapLine(line, measure)))
    .join('\n');
}
