/**
 * dsh-mermaid-sketch — Client half.
 *
 * Registers a `conversation.chat.markdown.fence` layer for the `mermaid` fence
 * languages. Replacing the plain code block here — rather than finding `<pre>`
 * nodes from a MutationObserver, the way dsh-mermaid does — means the card is
 * owned by the chat renderer: it mounts and unmounts with the message, needs no
 * global observers, and never races the streaming markdown.
 *
 * The heavy runtime (Mermaid plus the sketch engine, several megabytes) is a
 * separate ESM asset served by the host half and imported on first diagram, so a
 * session that never shows a diagram never downloads it.
 *
 * Interaction mirrors dsh-mermaid: 图形 / 源码 toggle, fullscreen viewer with
 * zoom and fit, SVG download, and dark-mode following.
 */
window.__ModuleLoader__.load({
  id: '@kezh/dsh-mermaid-sketch',
  factory(require) {
    const React = require('react');
    const ReactDOM = require('react-dom');
    const h = React.createElement;

    const RUNTIME_PATH = '/dsh-mermaid-sketch/mermaid-sketch-runtime.js';
    const RUNTIME_REV = '__RUNTIME_REV__';

    /** Fence languages this card claims. */
    const LANGS = ['mermaid', 'mermaidjs', 'mmd'];

    /** Guards that keep a pathological fence from freezing the chat. */
    const MAX_CHARS = 20000;
    const MAX_LINES = 300;
    const MAX_ZOOM = 4;
    const MIN_ZOOM = 0.25;

    // ── runtime loading ──────────────────────────────────────────────────────
    // A lazy singleton: the promise is cached, and cleared on failure so a
    // transient error does not poison every later diagram in the session.
    let runtimePromise = null;
    function loadRuntime() {
      if (!runtimePromise) {
        runtimePromise = import(`${RUNTIME_PATH}?rev=${RUNTIME_REV}`).catch((error) => {
          runtimePromise = null;
          throw error;
        });
      }
      return runtimePromise;
    }

    // ── labels ───────────────────────────────────────────────────────────────
    // Resolved from the document language rather than the locale service: the
    // namespace type is declared per plugin, and a chat card only needs the two
    // languages DSH ships as baselines.
    const LABELS = {
      en: {
        viewOptions: 'Diagram view options',
        diagramView: 'Diagram',
        codeView: 'Source',
        fullscreen: 'Fullscreen',
        downloadSvg: 'Download SVG',
        viewerLabel: 'Hand-drawn diagram fullscreen viewer',
        viewerTitle: '{type} \u00b7 sketch',
        zoomOut: 'Zoom out',
        resetZoom: 'Reset zoom to 100%',
        zoomIn: 'Zoom in',
        fitWindow: 'Fit to window',
        closeViewer: 'Close fullscreen viewer',
        rendering: 'Sketching diagram\u2026',
        rendered: 'Hand-drawn diagram rendered.',
        renderFailed: 'Diagram rendering failed: {detail}',
        renderFailedStatus: 'Diagram rendering failed. Source code is shown.',
        tooLong: 'Diagram not rendered: source length {actual} characters exceeds the {limit} character limit.',
        tooManyLines: 'Diagram not rendered: source has {actual} lines and exceeds the {limit} line limit.',
        diagramTitle: 'Hand-drawn {type} diagram',
        downloaded: 'SVG downloaded.',
        kind: {
          flowchart: 'flowchart',
          sequence: 'sequence diagram',
          class: 'class diagram',
          state: 'state diagram',
          er: 'ER diagram',
          gantt: 'Gantt chart',
          pie: 'pie chart',
          journey: 'journey',
          timeline: 'timeline',
          mindmap: 'mindmap',
          gitGraph: 'git graph',
          quadrant: 'quadrant chart',
          requirement: 'requirement diagram',
          c4: 'C4 diagram',
          block: 'block diagram',
          packet: 'packet diagram',
          architecture: 'architecture diagram',
          sankey: 'sankey diagram',
          xychart: 'XY chart',
          zenuml: 'sequence diagram',
          mermaid: 'diagram',
        },
      },
      'zh-CN': {
        viewOptions: '图形视图选项',
        diagramView: '图形',
        codeView: '源码',
        fullscreen: '全屏',
        downloadSvg: '下载 SVG',
        viewerLabel: '手绘图全屏查看',
        viewerTitle: '{type} \u00b7 手绘',
        zoomOut: '缩小',
        resetZoom: '恢复到 100%',
        zoomIn: '放大',
        fitWindow: '适应窗口',
        closeViewer: '关闭全屏查看',
        rendering: '正在手绘渲染图形\u2026',
        rendered: '手绘图已渲染。',
        renderFailed: '图形渲染失败：{detail}',
        renderFailedStatus: '图形渲染失败，已显示源代码。',
        tooLong: '图形未渲染：源码长度为 {actual} 字符，超过 {limit} 字符限制。',
        tooManyLines: '图形未渲染：源码共 {actual} 行，超过 {limit} 行限制。',
        diagramTitle: '手绘 {type}',
        downloaded: 'SVG 已下载。',
        kind: {
          flowchart: '流程图',
          sequence: '时序图',
          class: '类图',
          state: '状态图',
          er: 'ER 图',
          gantt: '甘特图',
          pie: '饼图',
          journey: '旅程图',
          timeline: '时间线',
          mindmap: '思维导图',
          gitGraph: 'Git 图',
          quadrant: '象限图',
          requirement: '需求图',
          c4: 'C4 图',
          block: '块图',
          packet: '分组图',
          architecture: '架构图',
          sankey: '桑基图',
          xychart: 'XY 图',
          zenuml: '时序图',
          mermaid: '图',
        },
      },
    };

    function activeLanguage() {
      const raw = String(
        (typeof document !== 'undefined' && document.documentElement.lang) || navigator.language || 'en',
      ).toLowerCase();
      return raw === 'zh' || raw.startsWith('zh-') ? 'zh-CN' : 'en';
    }

    function translate(key, params) {
      const lang = activeLanguage();
      const dict = LABELS[lang] || LABELS.en;
      const template = dict[key] ?? LABELS.en[key] ?? key;
      if (typeof template !== 'string') return key;
      return template.replace(/\{(\w+)\}/g, (whole, name) =>
        Object.prototype.hasOwnProperty.call(params || {}, name) ? String(params[name]) : whole,
      );
    }

    function kindLabel(type) {
      const lang = activeLanguage();
      const dict = LABELS[lang] || LABELS.en;
      return dict.kind[type] || LABELS.en.kind[type] || type;
    }

    function isDark() {
      return !!document.body?.hasAttribute('data-ds-dark-theme');
    }

    // ── styles ───────────────────────────────────────────────────────────────
    // Namespaced so they cannot collide with dsh-mermaid or the chat's own
    // `.dsh-mmd-*` family, which may be installed alongside.
    const CSS = `
.dsh-msk-card{position:relative;margin:8px 0 10px;border:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.25));border-radius:10px;background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.06));overflow:hidden}
.dsh-msk-bar{display:flex;align-items:center;gap:8px;padding:6px 8px;border-bottom:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.18));background:var(--dsw-alias-bg-layer-1,transparent)}
.dsh-msk-badge{display:inline-flex;align-items:center;gap:5px;padding:1px 7px;border-radius:999px;font-size:11px;line-height:18px;font-weight:600;letter-spacing:.2px;color:var(--dsw-alias-label-secondary,#666);background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.1));border:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.2))}
.dsh-msk-badge svg{width:12px;height:12px;flex:none}
.dsh-msk-actions{display:flex;align-items:center;gap:6px;margin-left:auto}
.dsh-msk-btn{appearance:none;display:inline-flex;align-items:center;justify-content:center;gap:4px;min-width:24px;height:24px;padding:0 6px;border:1px solid transparent;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary,#666);font-size:12px;line-height:1;cursor:pointer;transition:background .12s ease,color .12s ease}
.dsh-msk-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.14));color:var(--dsw-alias-label-primary,#222)}
.dsh-msk-btn:active{background:var(--dsw-alias-interactive-bg-active,rgba(127,127,127,.22))}
.dsh-msk-btn:focus-visible{outline:2px solid var(--dsw-alias-button-primary-fill,#4c8dff);outline-offset:1px}
.dsh-msk-btn[aria-pressed='true']{background:var(--dsw-alias-bg-layer-1,rgba(127,127,127,.12));color:var(--dsw-alias-label-primary,#222);border-color:var(--dsw-alias-border-l1,rgba(127,127,127,.28))}
.dsh-msk-btn svg{width:14px;height:14px}
.dsh-msk-body{position:relative;padding:10px 12px;overflow:auto}
.dsh-msk-pane{display:flex;align-items:center;justify-content:center;min-height:60px}
/* The inline card always fits the whole diagram into the column; users open the
   fullscreen viewer when they want to inspect detail at 1:1. */
.dsh-msk-pane svg{display:block;width:100%;height:auto}
.dsh-msk-body[data-view='code']{padding:0}
.dsh-msk-body[data-view='code'] pre{margin:0;border:0;border-radius:0;background:transparent}
.dsh-msk-state{display:flex;align-items:center;gap:8px;padding:14px;font-size:12px;color:var(--dsw-alias-label-tertiary,#888)}
.dsh-msk-dot{width:6px;height:6px;border-radius:50%;background:currentColor;animation:dsh-msk-pulse 1s ease-in-out infinite}
@keyframes dsh-msk-pulse{0%,100%{opacity:.25}50%{opacity:1}}
.dsh-msk-error{padding:10px 12px;font-size:12px;line-height:1.6;color:var(--dsw-alias-state-error-primary,#d33);border-bottom:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.18))}
.dsh-msk-sr{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}
.dsh-msk-viewer{position:fixed;inset:0;z-index:2147483000;display:flex;flex-direction:column;background:var(--dsw-alias-bg-layer-1,#fff)}
.dsh-msk-viewer-bar{display:flex;align-items:center;gap:8px;padding:8px 12px;border-bottom:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.2));flex:none}
.dsh-msk-viewer-title{margin-right:auto;font-size:13px;font-weight:600;color:var(--dsw-alias-label-primary,#222)}
.dsh-msk-viewer-stage{flex:1;min-height:0;overflow:auto;padding:24px;background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.04));overscroll-behavior:contain}
.dsh-msk-viewer-stage svg{display:block;max-width:none}
/* margin:auto centres a diagram that fits the stage but, unlike flex
   centring, still leaves the start of an overflowing one reachable. */
.dsh-msk-viewer-spacer{position:relative;margin:auto}
/* The canvas is scaled from its top-left corner so it stays flush with the
   spacer, which carries the scaled pixel size. Scaling from the centre would
   shift the drawing off the spacer and out of view. */
.dsh-msk-viewer-canvas{transform-origin:0 0}
`;

    let stylesInstalled = false;
    function useStyles() {
      React.useEffect(() => {
        if (stylesInstalled) return undefined;
        stylesInstalled = true;
        const style = document.createElement('style');
        style.setAttribute('data-dsh-mermaid-sketch', 'card');
        style.textContent = CSS;
        document.head.appendChild(style);
        return undefined;
      }, []);
    }

    // ── icons ────────────────────────────────────────────────────────────────
    const IconPen = () =>
      h(
        'svg',
        { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
        h('path', { d: 'M12 19l7-7 3 3-7 7-3-3z' }),
        h('path', { d: 'M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z' }),
        h('path', { d: 'M2 2l7.586 7.586' }),
        h('circle', { cx: 11, cy: 11, r: 2 }),
      );
    const IconCode = () =>
      h(
        'svg',
        { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
        h('polyline', { points: '16 18 22 12 16 6' }),
        h('polyline', { points: '8 6 2 12 8 18' }),
      );
    const IconExpand = () =>
      h(
        'svg',
        { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
        h('path', { d: 'M15 3h6v6' }),
        h('path', { d: 'M9 21H3v-6' }),
        h('path', { d: 'M21 3l-7 7' }),
        h('path', { d: 'M3 21l7-7' }),
      );
    const IconDownload = () =>
      h(
        'svg',
        { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
        h('path', { d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4' }),
        h('polyline', { points: '7 10 12 15 17 10' }),
        h('line', { x1: 12, y1: 15, x2: 12, y2: 3 }),
      );
    const IconClose = () =>
      h(
        'svg',
        { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
        h('path', { d: 'M18 6L6 18' }),
        h('path', { d: 'M6 6l12 12' }),
      );
    const IconZoomIn = () =>
      h(
        'svg',
        { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
        h('circle', { cx: 11, cy: 11, r: 7 }),
        h('line', { x1: 11, y1: 8, x2: 11, y2: 14 }),
        h('line', { x1: 8, y1: 11, x2: 14, y2: 11 }),
        h('line', { x1: 20, y1: 20, x2: 16.5, y2: 16.5 }),
      );
    const IconZoomOut = () =>
      h(
        'svg',
        { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
        h('circle', { cx: 11, cy: 11, r: 7 }),
        h('line', { x1: 8, y1: 11, x2: 14, y2: 11 }),
        h('line', { x1: 20, y1: 20, x2: 16.5, y2: 16.5 }),
      );
    const IconFit = () =>
      h(
        'svg',
        { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
        h('path', { d: 'M8 3H5a2 2 0 0 0-2 2v3' }),
        h('path', { d: 'M16 3h3a2 2 0 0 1 2 2v3' }),
        h('path', { d: 'M8 21H5a2 2 0 0 1-2-2v-3' }),
        h('path', { d: 'M16 21h3a2 2 0 0 0 2-2v-3' }),
      );

    // ── helpers ──────────────────────────────────────────────────────────────
    function downloadSvg(svg, name) {
      try {
        const blob = new Blob(['<?xml version="1.0" encoding="UTF-8"?>\n', svg], {
          type: 'image/svg+xml;charset=utf-8',
        });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = `${name || 'diagram'}.svg`;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        // Revoking immediately can cancel the download in some browsers.
        setTimeout(() => URL.revokeObjectURL(url), 10000);
        return true;
      } catch {
        return false;
      }
    }

    function ToolbarButton({ label, pressed, onClick, children }) {
      return h(
        'button',
        {
          type: 'button',
          className: 'dsh-msk-btn',
          title: label,
          'aria-label': label,
          ...(pressed === undefined ? {} : { 'aria-pressed': pressed }),
          onClick,
        },
        children,
      );
    }

    /** Renders the inked SVG string; the markup comes from our own runtime. */
    function SketchPane({ svg, title }) {
      // The SVG is produced by the runtime from Mermaid's output, never by user
      // markup: Mermaid runs with `securityLevel: 'strict'`, which sanitises
      // labels, and `dangerouslySetInnerHTML` is what lets us inject the drawing.
      return h('div', {
        className: 'dsh-msk-pane',
        role: 'img',
        'aria-label': title,
        dangerouslySetInnerHTML: { __html: svg },
      });
    }

    // ── fullscreen viewer ────────────────────────────────────────────────────
    function Viewer({ svg, title, typeLabel, onClose }) {
      const [zoom, setZoom] = React.useState(1);
      const [size, setSize] = React.useState(null);
      const stageRef = React.useRef(null);

      React.useEffect(() => {
        const onKey = (event) => {
          if (event.key === 'Escape') {
            event.stopPropagation();
            onClose();
            return;
          }
          if (event.key === '+' || event.key === '=') setZoom((z) => Math.min(MAX_ZOOM, z * 1.2));
          if (event.key === '-' || event.key === '_') setZoom((z) => Math.max(MIN_ZOOM, z / 1.2));
          if (event.key === '0') setZoom(1);
        };
        document.addEventListener('keydown', onKey, true);
        return () => document.removeEventListener('keydown', onKey, true);
      }, [onClose]);

      /**
       * Mermaid writes `width="100%"` on its root SVG, which is right inside the
       * chat bubble but degenerate in a centred flex stage: the SVG collapses to
       * the 300px fallback and the drawing shrinks to a stamp. Reading the
       * viewBox gives us the drawing's own size, so the stage can hand it real
       * pixels and `fit` has something meaningful to scale against.
       */
      const measure = React.useCallback(() => {
        const stage = stageRef.current;
        const svgEl = stage && stage.querySelector('svg');
        if (!svgEl) return null;
        const box = svgEl.viewBox && svgEl.viewBox.baseVal;
        const w = box && box.width ? box.width : svgEl.getBoundingClientRect().width;
        const hh = box && box.height ? box.height : svgEl.getBoundingClientRect().height;
        if (!w || !hh) return null;
        return { w, h: hh };
      }, []);

      const fit = React.useCallback((box) => {
        const stage = stageRef.current;
        const dims = box || measure();
        if (!stage || !dims) return;
        const availW = stage.clientWidth - 48;
        const availH = stage.clientHeight - 48;
        setZoom(Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.min(availW / dims.w, availH / dims.h))));
      }, [measure]);

      // Size the canvas and fit it once the drawing is actually in the DOM.
      React.useEffect(() => {
        const dims = measure();
        if (!dims) return;
        setSize(dims);
        fit(dims);
      }, [measure, fit]);

      /**
       * Wheel-to-zoom.
       *
       * React's synthetic `onWheel` is registered passively at the root, so it
       * cannot `preventDefault()` and the page would scroll while the diagram
       * zooms. The listener is therefore attached natively with
       * `{ passive: false }`.
       *
       * Zoom is anchored on the pointer: the point under the cursor keeps its
       * position, which is what makes wheel zooming feel like it targets what
       * you are looking at instead of the centre of the stage.
       */
      const zoomRef = React.useRef(zoom);
      const anchorRef = React.useRef(null);

      React.useEffect(() => {
        const stage = stageRef.current;
        if (!stage) return undefined;
        const onWheel = (event) => {
          // Always handle it ourselves: ctrl+wheel is browser page zoom, plain
          // wheel would scroll the stage.
          event.preventDefault();
          const current = zoomRef.current;
          // Exponential steps keep a fixed ratio per notch; clamping the
          // exponent stops trackpads from flinging through the whole range.
          const delta = Math.max(-1, Math.min(1, event.deltaY / 100));
          const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, current * Math.exp(-delta * 0.25)));
          if (Math.abs(next - current) < 1e-4) return;
          // Measure against the canvas rather than assuming it sits flush with
          // the scroll origin: the stage has padding and the spacer is centred
          // with `margin:auto`, so the drawing starts at a non-zero offset that
          // also changes with zoom. Using the live rect keeps the anchored point
          // exact in both the centred and the overflowing case.
          const canvas = stage.querySelector('.dsh-msk-viewer-canvas');
          const canvasRect = canvas ? canvas.getBoundingClientRect() : stage.getBoundingClientRect();
          const px = event.clientX - canvasRect.left;
          const py = event.clientY - canvasRect.top;
          anchorRef.current = {
            offsetX: px / current,
            offsetY: py / current,
            clientX: event.clientX,
            clientY: event.clientY,
            next,
          };
          zoomRef.current = next;
          setZoom(next);
        };
        stage.addEventListener('wheel', onWheel, { passive: false });
        return () => stage.removeEventListener('wheel', onWheel);
      }, []);

      // Runs before paint so the anchored point does not visibly jump.
      React.useLayoutEffect(() => {
        zoomRef.current = zoom;
        const anchor = anchorRef.current;
        const stage = stageRef.current;
        if (!anchor || !stage) return;
        anchorRef.current = null;
        const canvas = stage.querySelector('.dsh-msk-viewer-canvas');
        if (!canvas) return;
        // Move the scroll box so the anchored content point lands back under the
        // cursor. The canvas rect shifts one-for-one against scroll, so a single
        // correction is exact; when the drawing is smaller than the stage the
        // scroll range is zero and the browser simply keeps it centred.
        const rect = canvas.getBoundingClientRect();
        const targetX = anchor.clientX - (rect.left + anchor.offsetX * anchor.next);
        const targetY = anchor.clientY - (rect.top + anchor.offsetY * anchor.next);
        if (targetX || targetY) {
          stage.scrollLeft = stage.scrollLeft - targetX;
          stage.scrollTop = stage.scrollTop - targetY;
        }
      }, [zoom]);

      const content = h(
        'div',
        { className: 'dsh-msk-viewer', role: 'dialog', 'aria-modal': true, 'aria-label': translate('viewerLabel') },
        h(
          'div',
          { className: 'dsh-msk-viewer-bar' },
          h('span', { className: 'dsh-msk-viewer-title' }, translate('viewerTitle', { type: typeLabel })),
          h(ToolbarButton, { label: translate('zoomOut'), onClick: () => setZoom((z) => Math.max(MIN_ZOOM, z / 1.2)) }, h(IconZoomOut)),
          h(ToolbarButton, { label: translate('resetZoom'), onClick: () => setZoom(1) }, `${Math.round(zoom * 100)}%`),
          h(ToolbarButton, { label: translate('zoomIn'), onClick: () => setZoom((z) => Math.min(MAX_ZOOM, z * 1.2)) }, h(IconZoomIn)),
          h(ToolbarButton, { label: translate('fitWindow'), onClick: () => fit() }, h(IconFit)),
          h(ToolbarButton, { label: translate('closeViewer'), onClick: onClose }, h(IconClose)),
        ),
        h(
          'div',
          { className: 'dsh-msk-viewer-stage', ref: stageRef },
          // Two layers on purpose: `transform: scale()` does not affect layout,
          // so scaling the canvas alone leaves the stage with the *unscaled*
          // scroll area and the magnified drawing becomes unreachable. The
          // outer spacer carries the scaled pixel size to give the stage real
          // overflow; the inner canvas holds the drawing at natural size.
          h(
            'div',
            {
              className: 'dsh-msk-viewer-spacer',
              style: {
                width: size ? `${size.w * zoom}px` : undefined,
                height: size ? `${size.h * zoom}px` : undefined,
              },
            },
            h('div', {
              className: 'dsh-msk-viewer-canvas',
              style: {
                transform: `scale(${zoom})`,
                width: size ? `${size.w}px` : undefined,
                height: size ? `${size.h}px` : undefined,
              },
              dangerouslySetInnerHTML: { __html: svg },
            }),
          ),
        ),
      );

      return ReactDOM.createPortal ? ReactDOM.createPortal(content, document.body) : content;
    }

    // ── the fence layer ──────────────────────────────────────────────────────
    function SketchFence({ lang, code, streaming, children }) {
      useStyles();

      const source = typeof code === 'string' ? code : '';
      const lineCount = source ? source.split('\n').length : 0;
      const tooLong = source.length > MAX_CHARS;
      const tooManyLines = lineCount > MAX_LINES;
      // A diagram is only worth drawing once the fence is complete; mid-stream
      // text would almost always fail to parse.
      const blocked = streaming || tooLong || tooManyLines || !source.trim();

      const [view, setView] = React.useState('diagram');
      const [fullscreen, setFullscreen] = React.useState(false);
      const [state, setState] = React.useState({ status: 'idle' });
      const [dark, setDark] = React.useState(isDark);
      const [downloaded, setDownloaded] = React.useState(false);

      // Re-render on theme flip: the ink colours are baked into the SVG.
      React.useEffect(() => {
        if (!document.body) return undefined;
        const observer = new MutationObserver(() => setDark(isDark()));
        observer.observe(document.body, { attributes: true, attributeFilter: ['data-ds-dark-theme'] });
        return () => observer.disconnect();
      }, []);

      // Re-render on language change so the accessible labels follow the UI.
      React.useEffect(() => {
        const root = document.documentElement;
        if (!root) return undefined;
        const observer = new MutationObserver(() => setState((s) => (s.status === 'ok' ? { ...s } : s)));
        observer.observe(root, { attributes: true, attributeFilter: ['lang'] });
        return () => observer.disconnect();
      }, []);

      React.useEffect(() => {
        if (blocked) return undefined;
        let cancelled = false;
        setState((prev) => (prev.status === 'ok' ? prev : { status: 'rendering' }));

        // Deferred one tick: a fence often re-renders a few times while the
        // message settles, and drawing each intermediate version wastes work.
        const timer = setTimeout(() => {
          loadRuntime()
            .then((runtime) => runtime.render(source, { dark }))
            .then((result) => {
              if (cancelled) return;
              setState({ status: 'ok', svg: result.svg, type: result.type });
            })
            .catch((error) => {
              if (cancelled) return;
              setState({ status: 'error', detail: String(error?.message || error || 'unknown error') });
            });
        }, 60);

        return () => {
          cancelled = true;
          clearTimeout(timer);
        };
      }, [source, blocked, dark]);

      const typeLabel = kindLabel(state.status === 'ok' ? state.type : 'mermaid');
      // While the fence is incomplete, or the source is too large, hand the plain
      // code block back to the chat renderer.
      if (blocked) return children;
      // `children` is rendered at most once per render, as the HOC contract requires.
      if (view === 'code') {
        return h(
          'div',
          { className: 'dsh-msk-card', 'data-view': 'code' },
          h(
            'div',
            { className: 'dsh-msk-bar' },
            h('span', { className: 'dsh-msk-badge' }, h(IconPen), typeLabel),
            h(
              'div',
              { className: 'dsh-msk-actions', role: 'group', 'aria-label': translate('viewOptions') },
              h(ToolbarButton, { label: translate('diagramView'), pressed: false, onClick: () => setView('diagram') }, h(IconPen)),
              h(ToolbarButton, { label: translate('codeView'), pressed: true, onClick: () => setView('code') }, h(IconCode)),
            ),
          ),
          h('div', { className: 'dsh-msk-body', 'data-view': 'code' }, children),
        );
      }

      const ok = state.status === 'ok';
      const body = h(
        'div',
        { className: 'dsh-msk-body', 'data-view': 'diagram' },
        !ok &&
          h(
            'div',
            { className: 'dsh-msk-state', 'data-state': state.status },
            state.status === 'rendering' && h('span', { className: 'dsh-msk-dot' }),
            h('span', null, state.status === 'error' ? translate('renderFailedStatus') : translate('rendering')),
          ),
        ok && h(SketchPane, { svg: state.svg, title: translate('diagramTitle', { type: typeLabel }) }),
      );

      return h(
        'div',
        {
          className: 'dsh-msk-card',
          'data-view': 'diagram',
          'data-state': state.status,
        },
        h(
          'div',
          { className: 'dsh-msk-bar' },
          h('span', { className: 'dsh-msk-badge' }, h(IconPen), typeLabel),
          h(
            'div',
            { className: 'dsh-msk-actions', role: 'group', 'aria-label': translate('viewOptions') },
            h(ToolbarButton, { label: translate('diagramView'), pressed: true, onClick: () => setView('diagram') }, h(IconPen)),
            h(ToolbarButton, { label: translate('codeView'), pressed: false, onClick: () => setView('code') }, h(IconCode)),
            ok && h(ToolbarButton, { label: translate('fullscreen'), onClick: () => setFullscreen(true) }, h(IconExpand)),
            ok &&
              h(
                ToolbarButton,
                {
                  label: translate('downloadSvg'),
                  onClick: () => {
                    if (downloadSvg(state.svg, `${state.type || 'diagram'}`)) {
                      setDownloaded(true);
                      setTimeout(() => setDownloaded(false), 2000);
                    }
                  },
                },
                h(IconDownload),
              ),
          ),
        ),
        state.status === 'error' && h('div', { className: 'dsh-msk-error' }, translate('renderFailed', { detail: state.detail })),
        body,
        // Screen-reader status, in the same spirit as dsh-mermaid's live region.
        h('span', { className: 'dsh-msk-sr', role: 'status', 'aria-live': 'polite' }, ok ? translate('rendered') : ''),
        downloaded ? h('span', { className: 'dsh-msk-sr', role: 'status', 'aria-live': 'polite' }, translate('downloaded')) : null,
        fullscreen && ok ? h(Viewer, { svg: state.svg, typeLabel, onClose: () => setFullscreen(false) }) : null,
      );
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        // One registration per language token: the slot dispatches on the fence
        // language, and a wildcard layer would claim every code block.
        for (const lang of LANGS) {
          ctx.slots.inject('conversation.chat.markdown.fence', () =>
            ctx.slots.register(
              { name: 'conversation.chat.markdown.fence', id: `dsh-mermaid-sketch:${lang}`, key: lang, order: 100 },
              SketchFence,
            ),
          );
        }
      },
    };
  },
});
