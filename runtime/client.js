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
    /** Arrow-key pan distance in CSS pixels. */
    const PAN_STEP = 80;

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
    // Authored here, published through the Client locale service (ctx.locale)
    // during apply(). Authoring keeps the per-diagram-type names nested under
    // `kind` for readability; registration flattens them to `kind.<type>` keys,
    // because a locale dictionary is a flat map of string keys.
    //
    // `en` is required verbatim as the safety net: before the service is
    // injected (or in a bare test harness) translate() still returns readable
    // English instead of a raw key.
    const LOCALE_NS = 'dsh-mermaid-sketch';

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
      zh: {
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
      ja: {
        viewOptions: '図の表示オプション',
        diagramView: '図',
        codeView: 'ソース',
        fullscreen: '全画面',
        downloadSvg: 'SVG をダウンロード',
        viewerLabel: '手描き図の全画面ビューア',
        viewerTitle: '{type} · 手描き',
        zoomOut: '縮小',
        resetZoom: '100% に戻す',
        zoomIn: '拡大',
        fitWindow: 'ウィンドウに合わせる',
        closeViewer: '全画面ビューアを閉じる',
        rendering: '図を手描き風に描画中…',
        rendered: '手描き図を描画しました。',
        renderFailed: '図の描画に失敗しました：{detail}',
        renderFailedStatus: '図の描画に失敗しました。ソースコードを表示しています。',
        tooLong: '図を描画しません：ソースの長さが {actual} 文字で、{limit} 文字の上限を超えています。',
        tooManyLines: '図を描画しません：ソースが {actual} 行で、{limit} 行の上限を超えています。',
        diagramTitle: '手描きの{type}',
        downloaded: 'SVG をダウンロードしました。',
        kind: {
          flowchart: 'フローチャート',
          sequence: 'シーケンス図',
          class: 'クラス図',
          state: '状態図',
          er: 'ER 図',
          gantt: 'ガントチャート',
          pie: '円グラフ',
          journey: 'ジャーニー',
          timeline: 'タイムライン',
          mindmap: 'マインドマップ',
          gitGraph: 'Git グラフ',
          quadrant: 'クアドラント図',
          requirement: '要件図',
          c4: 'C4 図',
          block: 'ブロック図',
          packet: 'パケット図',
          architecture: 'アーキテクチャ図',
          sankey: 'サンキー図',
          xychart: 'XY チャート',
          zenuml: 'シーケンス図',
          mermaid: '図',
        },
      },
      de: {
        viewOptions: 'Diagrammansicht-Optionen',
        diagramView: 'Diagramm',
        codeView: 'Quelltext',
        fullscreen: 'Vollbild',
        downloadSvg: 'SVG herunterladen',
        viewerLabel: 'Vollbildbetrachter für Handzeichnungsdiagramme',
        viewerTitle: '{type} · handgezeichnet',
        zoomOut: 'Verkleinern',
        resetZoom: 'Auf 100 % zurücksetzen',
        zoomIn: 'Vergrößern',
        fitWindow: 'An Fenster anpassen',
        closeViewer: 'Vollbildbetrachter schließen',
        rendering: 'Diagramm wird handgezeichnet…',
        rendered: 'Handgezeichnetes Diagramm gerendert.',
        renderFailed: 'Diagramm-Rendering fehlgeschlagen: {detail}',
        renderFailedStatus: 'Diagramm-Rendering fehlgeschlagen. Quelltext wird angezeigt.',
        tooLong: 'Diagramm nicht gerendert: Quelltextlänge {actual} Zeichen überschreitet das Limit von {limit} Zeichen.',
        tooManyLines: 'Diagramm nicht gerendert: Quelltext hat {actual} Zeilen und überschreitet das Limit von {limit} Zeilen.',
        diagramTitle: 'Handgezeichnetes {type}',
        downloaded: 'SVG heruntergeladen.',
        kind: {
          flowchart: 'Flussdiagramm',
          sequence: 'Sequenzdiagramm',
          class: 'Klassendiagramm',
          state: 'Zustandsdiagramm',
          er: 'ER-Diagramm',
          gantt: 'Gantt-Diagramm',
          pie: 'Kreisdiagramm',
          journey: 'Journey',
          timeline: 'Zeitstrahl',
          mindmap: 'Mindmap',
          gitGraph: 'Git-Graph',
          quadrant: 'Quadrantendiagramm',
          requirement: 'Anforderungsdiagramm',
          c4: 'C4-Diagramm',
          block: 'Blockdiagramm',
          packet: 'Paketdiagramm',
          architecture: 'Architekturdiagramm',
          sankey: 'Sankey-Diagramm',
          xychart: 'XY-Diagramm',
          zenuml: 'Sequenzdiagramm',
          mermaid: 'Diagramm',
        },
      },
      es: {
        viewOptions: 'Opciones de vista del diagrama',
        diagramView: 'Diagrama',
        codeView: 'Código',
        fullscreen: 'Pantalla completa',
        downloadSvg: 'Descargar SVG',
        viewerLabel: 'Visor a pantalla completa del diagrama dibujado a mano',
        viewerTitle: '{type} · dibujado a mano',
        zoomOut: 'Reducir',
        resetZoom: 'Restablecer al 100 %',
        zoomIn: 'Ampliar',
        fitWindow: 'Ajustar a la ventana',
        closeViewer: 'Cerrar el visor a pantalla completa',
        rendering: 'Dibujando el diagrama…',
        rendered: 'Diagrama dibujado a mano representado.',
        renderFailed: 'Error al representar el diagrama: {detail}',
        renderFailedStatus: 'Error al representar el diagrama. Se muestra el código fuente.',
        tooLong: 'Diagrama no representado: el código tiene {actual} caracteres y supera el límite de {limit}.',
        tooManyLines: 'Diagrama no representado: el código tiene {actual} líneas y supera el límite de {limit}.',
        diagramTitle: '{type} dibujado a mano',
        downloaded: 'SVG descargado.',
        kind: {
          flowchart: 'diagrama de flujo',
          sequence: 'diagrama de secuencia',
          class: 'diagrama de clases',
          state: 'diagrama de estados',
          er: 'diagrama ER',
          gantt: 'diagrama de Gantt',
          pie: 'gráfico circular',
          journey: 'journey',
          timeline: 'línea de tiempo',
          mindmap: 'mapa mental',
          gitGraph: 'gráfico de Git',
          quadrant: 'gráfico de cuadrantes',
          requirement: 'diagrama de requisitos',
          c4: 'diagrama C4',
          block: 'diagrama de bloques',
          packet: 'diagrama de paquetes',
          architecture: 'diagrama de arquitectura',
          sankey: 'diagrama de Sankey',
          xychart: 'gráfico XY',
          zenuml: 'diagrama de secuencia',
          mermaid: 'diagrama',
        },
      },
      fr: {
        viewOptions: 'Options d’affichage du diagramme',
        diagramView: 'Diagramme',
        codeView: 'Source',
        fullscreen: 'Plein écran',
        downloadSvg: 'Télécharger le SVG',
        viewerLabel: 'Visionneuse plein écran du diagramme dessiné à la main',
        viewerTitle: '{type} · dessiné à la main',
        zoomOut: 'Réduire',
        resetZoom: 'Revenir à 100 %',
        zoomIn: 'Agrandir',
        fitWindow: 'Ajuster à la fenêtre',
        closeViewer: 'Fermer la visionneuse plein écran',
        rendering: 'Dessin du diagramme…',
        rendered: 'Diagramme dessiné à la main rendu.',
        renderFailed: 'Échec du rendu du diagramme : {detail}',
        renderFailedStatus: 'Échec du rendu du diagramme. Le code source est affiché.',
        tooLong: 'Diagramme non rendu : la source fait {actual} caractères et dépasse la limite de {limit}.',
        tooManyLines: 'Diagramme non rendu : la source fait {actual} lignes et dépasse la limite de {limit}.',
        diagramTitle: '{type} dessiné à la main',
        downloaded: 'SVG téléchargé.',
        kind: {
          flowchart: 'organigramme',
          sequence: 'diagramme de séquence',
          class: 'diagramme de classes',
          state: 'diagramme d’états',
          er: 'diagramme ER',
          gantt: 'diagramme de Gantt',
          pie: 'diagramme circulaire',
          journey: 'parcours',
          timeline: 'chronologie',
          mindmap: 'carte mentale',
          gitGraph: 'graphe Git',
          quadrant: 'diagramme de quadrant',
          requirement: 'diagramme d’exigences',
          c4: 'diagramme C4',
          block: 'diagramme de blocs',
          packet: 'diagramme de paquets',
          architecture: 'diagramme d’architecture',
          sankey: 'diagramme de Sankey',
          xychart: 'graphique XY',
          zenuml: 'diagramme de séquence',
          mermaid: 'diagramme',
        },
      },
      ru: {
        viewOptions: 'Параметры просмотра диаграммы',
        diagramView: 'Диаграмма',
        codeView: 'Исходный код',
        fullscreen: 'Полный экран',
        downloadSvg: 'Скачать SVG',
        viewerLabel: 'Полноэкранный просмотр рисованной диаграммы',
        viewerTitle: '{type} · от руки',
        zoomOut: 'Уменьшить',
        resetZoom: 'Вернуть 100 %',
        zoomIn: 'Увеличить',
        fitWindow: 'По размеру окна',
        closeViewer: 'Закрыть полноэкранный просмотр',
        rendering: 'Рисуем диаграмму…',
        rendered: 'Рисованная диаграмма отрисована.',
        renderFailed: 'Не удалось отрисовать диаграмму: {detail}',
        renderFailedStatus: 'Не удалось отрисовать диаграмму. Показан исходный код.',
        tooLong: 'Диаграмма не отрисована: длина исходника {actual} символов превышает лимит {limit}.',
        tooManyLines: 'Диаграмма не отрисована: в исходнике {actual} строк, это больше лимита {limit}.',
        diagramTitle: 'Рисованная диаграмма: {type}',
        downloaded: 'SVG скачан.',
        kind: {
          flowchart: 'блок-схема',
          sequence: 'диаграмма последовательности',
          class: 'диаграмма классов',
          state: 'диаграмма состояний',
          er: 'ER-диаграмма',
          gantt: 'диаграмма Ганта',
          pie: 'круговая диаграмма',
          journey: 'путь пользователя',
          timeline: 'временная шкала',
          mindmap: 'интеллект-карта',
          gitGraph: 'граф Git',
          quadrant: 'квадрантная диаграмма',
          requirement: 'диаграмма требований',
          c4: 'диаграмма C4',
          block: 'блочная диаграмма',
          packet: 'диаграмма пакетов',
          architecture: 'архитектурная диаграмма',
          sankey: 'диаграмма Санкей',
          xychart: 'XY-диаграмма',
          zenuml: 'диаграмма последовательности',
          mermaid: 'диаграмма',
        },
      },
      pt: {
        viewOptions: 'Opções de visualização do diagrama',
        diagramView: 'Diagrama',
        codeView: 'Código',
        fullscreen: 'Tela cheia',
        downloadSvg: 'Baixar SVG',
        viewerLabel: 'Visualizador em tela cheia do diagrama desenhado à mão',
        viewerTitle: '{type} · desenhado à mão',
        zoomOut: 'Reduzir',
        resetZoom: 'Voltar a 100%',
        zoomIn: 'Ampliar',
        fitWindow: 'Ajustar à janela',
        closeViewer: 'Fechar o visualizador em tela cheia',
        rendering: 'Desenhando o diagrama…',
        rendered: 'Diagrama desenhado à mão renderizado.',
        renderFailed: 'Falha ao renderizar o diagrama: {detail}',
        renderFailedStatus: 'Falha ao renderizar o diagrama. O código-fonte está sendo exibido.',
        tooLong: 'Diagrama não renderizado: o código tem {actual} caracteres e excede o limite de {limit}.',
        tooManyLines: 'Diagrama não renderizado: o código tem {actual} linhas e excede o limite de {limit}.',
        diagramTitle: '{type} desenhado à mão',
        downloaded: 'SVG baixado.',
        kind: {
          flowchart: 'fluxograma',
          sequence: 'diagrama de sequência',
          class: 'diagrama de classes',
          state: 'diagrama de estados',
          er: 'diagrama ER',
          gantt: 'gráfico de Gantt',
          pie: 'gráfico de pizza',
          journey: 'jornada',
          timeline: 'linha do tempo',
          mindmap: 'mapa mental',
          gitGraph: 'grafo Git',
          quadrant: 'gráfico de quadrante',
          requirement: 'diagrama de requisitos',
          c4: 'diagrama C4',
          block: 'diagrama de blocos',
          packet: 'diagrama de pacotes',
          architecture: 'diagrama de arquitetura',
          sankey: 'diagrama de Sankey',
          xychart: 'gráfico XY',
          zenuml: 'diagrama de sequência',
          mermaid: 'diagrama',
        },
      },
    };

    /**
     * Flatten the authored `LABELS` shape into the flat string map a locale
     * dictionary expects, turning `{ kind: { flowchart: '流程图' } }` into
     * `{ 'kind.flowchart': '流程图' }`.
     *
     * @param dict one language's authored labels.
     * @returns a flat namespace dictionary.
     */
    function flattenDict(dict) {
      const flat = {};
      for (const [key, value] of Object.entries(dict)) {
        if (value && typeof value === 'object') {
          for (const [inner, text] of Object.entries(value)) flat[`${key}.${inner}`] = text;
        } else {
          flat[key] = value;
        }
      }
      return flat;
    }

    /** Dictionaries published to the locale service, built once at module load. */
    const LOCALE_DICTS = Object.fromEntries(
      Object.entries(LABELS).map(([locale, dict]) => [locale, flattenDict(dict)]),
    );

    // Populated by apply() once the locale service is injected. Read at call
    // time so a card rendered before activation still translates later.
    let translateImpl = null;
    let localeSubscribe = null;

    function interpolate(template, params) {
      if (typeof template !== 'string') return template;
      return template.replace(/\{(\w+)\}/g, (whole, name) =>
        Object.prototype.hasOwnProperty.call(params || {}, name) ? String(params[name]) : whole,
      );
    }

    function translate(key, params) {
      if (translateImpl) {
        const text = translateImpl(key, params);
        // The service echoes the key when no dictionary matched; the bundled
        // English reads better than a raw key.
        if (typeof text === 'string' && text !== key) return text;
      }
      return interpolate(LABELS.en[key] ?? key, params);
    }

    function kindLabel(type) {
      return translate(`kind.${type}`);
    }

    /**
     * Re-render on a language switch. The bound translate reads the active
     * locale at call time, but a mounted card only repaints when React
     * re-renders, so the locale revision becomes a cheap render dependency.
     *
     * @returns the current locale revision, used to invalidate memoized copy.
     */
    function useLocaleRevision() {
      const [revision, setRevision] = React.useState(0);
      React.useEffect(() => {
        if (!localeSubscribe) return undefined;
        return localeSubscribe(() => setRevision((n) => n + 1));
      }, []);
      return revision;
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
/* cursor:grab is the only affordance telling the user the stage is pannable:
   the wheel is spent on zoom, so drag is how an overflowing drawing is reached. */
.dsh-msk-viewer-stage{flex:1;min-height:0;overflow:auto;padding:24px;background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.04));overscroll-behavior:contain;cursor:grab}
.dsh-msk-viewer-stage[data-panning]{cursor:grabbing;user-select:none}
.dsh-msk-viewer-stage[data-panning] *{user-select:none}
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
          // Arrow keys pan the same scroll box the mouse drag moves, so the
          // viewer is usable without a pointer.
          const panStep = event.shiftKey ? PAN_STEP * 4 : PAN_STEP;
          const panDelta =
            event.key === 'ArrowLeft' ? [-panStep, 0]
              : event.key === 'ArrowRight' ? [panStep, 0]
                : event.key === 'ArrowUp' ? [0, -panStep]
                  : event.key === 'ArrowDown' ? [0, panStep]
                    : null;
          if (panDelta) {
            const stage = stageRef.current;
            if (!stage) return;
            event.preventDefault();
            stage.scrollLeft += panDelta[0];
            stage.scrollTop += panDelta[1];
          }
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

      /**
       * Drag-to-pan.
       *
       * The wheel is spent on zoom, so dragging is the only pointer gesture left
       * for reaching a drawing that overflows the stage once zoomed in. The drag
       * moves the native scroll box instead of adding a `translate()`: the
       * overflow is already real (the spacer carries the scaled pixel size), and
       * scrolling natively keeps the wheel-anchored zoom correction and the
       * scrollbars honest.
       *
       * Touch is deliberately not intercepted — the browser already pans a
       * scroll container on touch, and synthesising a second scroll would double
       * the movement. Only mouse and pen get the custom drag.
       */
      React.useEffect(() => {
        const stage = stageRef.current;
        if (!stage) return undefined;
        let drag = null;

        const onPointerDown = (event) => {
          if (event.pointerType === 'touch' || event.button !== 0) return;
          // A click on a link inside the drawing is navigation, not a pan.
          const target = event.target;
          if (target && typeof target.closest === 'function' && target.closest('a')) return;
          drag = {
            id: event.pointerId,
            x: event.clientX,
            y: event.clientY,
            left: stage.scrollLeft,
            top: stage.scrollTop,
            moved: false,
          };
          stage.setAttribute('data-panning', '');
        };

        const onPointerMove = (event) => {
          if (!drag || event.pointerId !== drag.id) return;
          const dx = event.clientX - drag.x;
          const dy = event.clientY - drag.y;
          // A small dead zone keeps ordinary clicks (and accidental jitter on
          // press) from nudging the view or stealing pointer capture.
          if (!drag.moved && Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
          if (!drag.moved) {
            drag.moved = true;
            try {
              stage.setPointerCapture(drag.id);
            } catch {
              /* capture is a nicety; the stage listener still sees the moves */
            }
          }
          event.preventDefault();
          stage.scrollLeft = drag.left - dx;
          stage.scrollTop = drag.top - dy;
        };

        const endDrag = (event) => {
          if (!drag || (event && event.pointerId !== drag.id)) return;
          if (drag.moved) {
            try {
              stage.releasePointerCapture(drag.id);
            } catch {
              /* already released by the browser */
            }
          }
          drag = null;
          stage.removeAttribute('data-panning');
        };

        stage.addEventListener('pointerdown', onPointerDown);
        stage.addEventListener('pointermove', onPointerMove);
        stage.addEventListener('pointerup', endDrag);
        stage.addEventListener('pointercancel', endDrag);
        return () => {
          stage.removeEventListener('pointerdown', onPointerDown);
          stage.removeEventListener('pointermove', onPointerMove);
          stage.removeEventListener('pointerup', endDrag);
          stage.removeEventListener('pointercancel', endDrag);
        };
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

      // Re-render on a language switch so the labels follow the UI. Subscribing
      // to the locale service is exact: observing <html lang> only caught the
      // attribute flip, which the service does not always perform per switch.
      const localeRevision = useLocaleRevision();
      void localeRevision;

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
      inject: ['slots', 'locale'],
      apply(ctx) {
        // Publish the copy through the Client locale service so DSH's language
        // preference drives the card. ctx.effect re-registers on a plugin reload
        // and unregisters on dispose.
        ctx.effect(() => ctx.locale.register(LOCALE_NS, LOCALE_DICTS), 'locale: sketch card copy');
        translateImpl = ctx.locale.bind(LOCALE_NS);
        localeSubscribe = (fn) => ctx.locale.subscribe(fn);
        ctx.effect(
          () => () => {
            translateImpl = null;
            localeSubscribe = null;
          },
          'locale: release sketch card bindings',
        );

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
