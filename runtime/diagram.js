/**
 * Diagram runtime: Mermaid for parsing and layout, then our own ink.
 *
 * Mermaid is bundled here rather than fetched from a CDN so rendering works
 * offline and does not race the network on every diagram.
 */
import mermaid from 'mermaid';
import { handDraw, handDrawMarkers, applyHandwritingFont, freezePaint, seedFrom } from './ink.js';
import { FAMILY, ensureFonts, hasCjk, waitForFonts } from './fonts.js';
import { FONT_CSS } from '../lib/fonts.js';
import { prepareTimelineSource } from './timeline-text.js';

export { FAMILY };

let initialized = false;
let configuredDark = null;

/** Theme values that make Mermaid's own output behave like pencil, not print. */
function themeVariables(dark) {
  const ink = dark ? '#e8e6e3' : '#1f1f1f';
  const muted = dark ? '#a8a5a1' : '#5c5c5c';
  const paper = 'transparent';
  return {
    background: paper,
    primaryColor: dark ? '#2b2b2b' : '#fff9e6',
    primaryTextColor: ink,
    primaryBorderColor: ink,
    secondaryColor: dark ? '#333333' : '#f2f0e6',
    tertiaryColor: dark ? '#262626' : '#faf8f0',
    lineColor: ink,
    textColor: ink,
    mainBkg: dark ? '#2b2b2b' : '#fff9e6',
    nodeBorder: ink,
    nodeTextColor: ink,
    clusterBkg: 'transparent',
    clusterBorder: muted,
    edgeLabelBackground: paper,
    titleColor: ink,
    actorBkg: dark ? '#2b2b2b' : '#fff9e6',
    actorBorder: ink,
    actorTextColor: ink,
    actorLineColor: muted,
    signalColor: ink,
    signalTextColor: ink,
    labelBoxBkgColor: dark ? '#2b2b2b' : '#fff9e6',
    labelBoxBorderColor: ink,
    labelTextColor: ink,
    loopTextColor: ink,
    noteBkgColor: dark ? '#3a3520' : '#fff5ad',
    noteBorderColor: muted,
    noteTextColor: ink,
    sequenceNumberColor: dark ? '#1f1f1f' : '#ffffff',
    fontFamily: FAMILY,
  };
}

export function isDarkDocument(doc) {
  return !!doc?.body?.hasAttribute('data-ds-dark-theme');
}

function configure(dark) {
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    theme: 'base',
    themeVariables: themeVariables(dark),
    fontFamily: FAMILY,
    // Inking happens after layout, so Mermaid's own look should stay neutral and
    // predictable rather than competing with the sketch pass.
    look: 'classic',
    flowchart: { curve: 'basis', htmlLabels: true, padding: 18, nodeSpacing: 46, rankSpacing: 52, useMaxWidth: false },
    sequence: {
      diagramMarginX: 26,
      diagramMarginY: 18,
      actorMargin: 68,
      boxMargin: 10,
      noteMargin: 12,
      messageMargin: 36,
      mirrorActors: false,
      useMaxWidth: false,
    },
    er: { useMaxWidth: false },
    class: { useMaxWidth: false },
    state: { useMaxWidth: false },
    gantt: { useMaxWidth: false },
    pie: { useMaxWidth: false },
    journey: { useMaxWidth: false },
    gitGraph: { useMaxWidth: false },
    mindmap: { useMaxWidth: false },
    timeline: { useMaxWidth: false },
    quadrantChart: { useMaxWidth: false },
    xyChart: { useMaxWidth: false },
    requirement: { useMaxWidth: false },
    c4: { useMaxWidth: false },
    sankey: { useMaxWidth: false },
    packet: { useMaxWidth: false },
    architecture: { useMaxWidth: false },
    radar: { useMaxWidth: false },
    treemap: { useMaxWidth: false },
    block: { useMaxWidth: false },
  });
  initialized = true;
  configuredDark = dark;
}

let idCounter = 0;

/**
 * Renders are serialised.
 *
 * Mermaid mutates shared internal state while rendering, so two diagrams
 * mounting at once can interleave and corrupt each other's output.
 */
let queue = Promise.resolve();
function serialized(task) {
  const run = queue.then(task, task);
  // Keep the chain alive after a rejection so one bad diagram cannot wedge the
  // queue for every later diagram.
  queue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

/**
 * Render `code` to a hand-drawn SVG string.
 *
 * Resolves to `{ svg, type }`; rejects with Mermaid's own message on a parse
 * error so the card can show the source and a reason.
 */
export function render(code, { dark = false, doc = globalThis.document } = {}) {
  return serialized(() => renderOnce(code, dark, doc));
}

async function renderOnce(code, dark, doc) {
  if (!initialized || configuredDark !== dark) configure(dark);
  ensureFonts(doc, FONT_CSS);
  // Mermaid sizes nodes by measuring text; measuring before the handwriting face
  // is in place leaves labels overflowing their boxes. Chinese needs its own face
  // fetched first, so it gets a wider budget on that first (cached-afterward) load.
  await waitForFonts(doc, hasCjk(code) ? 4000 : 2000, code);

  // Timeline is the one diagram whose line breaking has to be done before
  // layout, because node heights are measured from it (see timeline-text.js).
  const type = detectType(code);
  const source = type === 'timeline' ? prepareTimelineSource(code, { doc, family: FAMILY }) : code;

  const id = `dsh-sketch-${++idCounter}`;
  const { svg } = await mermaid.render(id, source.trim());

  // Parse into a host that is laid out but not visible. `display:none` would
  // give every path zero length, so it is parked off-screen instead.
  const host = doc.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText =
    'position:absolute;left:-99999px;top:0;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none';
  host.innerHTML = svg;
  doc.body.appendChild(host);
  try {
    const el = host.querySelector('svg');
    if (!el) throw new Error('Mermaid produced no SVG.');
    // Mermaid paints through a stylesheet whose selectors would fight the inked
    // geometry, so it has to go — but its computed paint is baked onto the
    // elements first, or every shape would fall back to a solid black fill.
    freezePaint(el);
    el.querySelectorAll('style').forEach((node) => node.remove());
    el.removeAttribute('style');
    applyHandwritingFont(el, FAMILY);

    const seed = seedFrom(code);
    handDrawMarkers(el, { seed });
    handDraw(el, { seed, amplitude: 0.85, hatch: true, dark, paper: dark ? '#2b2b2b' : '#fff9e6' });

    const box = el.getBBox();
    const viewBox = el.getAttribute('viewBox');
    if (!viewBox && box.width > 0 && box.height > 0) {
      el.setAttribute('viewBox', `${box.x - 8} ${box.y - 8} ${box.width + 16} ${box.height + 16}`);
    }
    // Mermaid often emits fixed pixel dimensions; dropping them lets the diagram
    // scale to the card instead of overflowing it.
    el.setAttribute('width', '100%');
    el.removeAttribute('height');
    el.style.height = 'auto';
    el.style.overflow = 'visible';

    const vb = (el.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
    const hasBox = vb.length === 4 && vb[2] > 0 && vb[3] > 0;
    const naturalW = hasBox ? Math.round(vb[2]) : 0;
    // The inline card always shows the *whole* diagram: `width:100%` shrinks a
    // wide one to fit the column, so nothing is cut off or needs scrolling.
    // Capping at the natural viewBox width stops a narrow diagram from being
    // upscaled (a 152px flowchart stretched across a 596px card tripled its
    // 16px labels to 62px). Detail work happens in the fullscreen viewer.
    el.style.maxWidth = hasBox ? `${naturalW}px` : '100%';

    const type = detectType(code);
    el.setAttribute('data-diagram-type', type);
    return { svg: el.outerHTML, type };
  } finally {
    host.remove();
  }
}

const TYPE_RULES = [
  [/^\s*(?:flowchart|graph)\b/i, 'flowchart'],
  [/^\s*sequenceDiagram\b/i, 'sequence'],
  [/^\s*classDiagram/i, 'class'],
  [/^\s*stateDiagram/i, 'state'],
  [/^\s*erDiagram/i, 'er'],
  [/^\s*gantt\b/i, 'gantt'],
  [/^\s*pie\b/i, 'pie'],
  [/^\s*journey\b/i, 'journey'],
  [/^\s*timeline\b/i, 'timeline'],
  [/^\s*mindmap\b/i, 'mindmap'],
  [/^\s*gitGraph\b/i, 'gitGraph'],
  [/^\s*quadrantChart\b/i, 'quadrant'],
  [/^\s*requirementDiagram\b/i, 'requirement'],
  [/^\s*C4\w+/i, 'c4'],
  [/^\s*block-beta\b/i, 'block'],
  [/^\s*packet-beta\b/i, 'packet'],
  [/^\s*architecture-beta\b/i, 'architecture'],
  [/^\s*sankey-beta\b/i, 'sankey'],
  [/^\s*xychart-beta\b/i, 'xychart'],
  [/^\s*zenuml\b/i, 'zenuml'],
];

export function detectType(code) {
  for (const [re, name] of TYPE_RULES) if (re.test(code)) return name;
  return 'mermaid';
}

/** Language tokens this plugin draws. */
export const LANGS = ['mermaid', 'mermaidjs', 'mmd'];
