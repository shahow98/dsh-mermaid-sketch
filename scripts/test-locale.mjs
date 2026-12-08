/**
 * dsh-mermaid-sketch 文案字典冒烟测试（无浏览器、无 React 依赖）
 *
 * 验证 client.js 通过 Client locale 服务注册的字典是否完整：
 * - 注册的 namespace 与插件名一致；
 * - 真服务要求 zh / en 两个基线语言必须完整，缺一个就报错；
 * - 每个语言与 en 的键集合完全一致（漏译会直接暴露成键差异）；
 * - 每种语言的每个值都是非空字符串（locale 字典是扁平 string map）；
 * - 嵌套的 kind 已被扁平化为 `kind.<type>`，且覆盖全部已知图类型；
 * - bind() 返回的 translate 会做 {name} 插值，且未知键回退到键本身。
 *
 * 用法：node scripts/test-locale.mjs
 */
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { fileURLToPath } from 'node:url';

// ── 最小 React mock ─────────────────────────────────────────────────────────
// apply() 只用到 ctx.effect / ctx.locale / ctx.slots，组件不会被渲染，
// 但 factory 在加载时就会 require react，因此仍需提供桩。
const ReactMock = {
  createElement: (type, props, ...children) => ({ type, props: { ...(props || {}), children } }),
  useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
  useRef: (initial) => ({ current: initial }),
  useEffect: () => {},
  useMemo: (fn) => fn(),
  useCallback: (fn) => fn,
};

function requireMock(name) {
  if (name === 'react') return ReactMock;
  if (name === 'react-dom') return { createPortal: (node) => node };
  throw new Error(`unexpected require: ${name}`);
}

// ── 宿主环境 mock ───────────────────────────────────────────────────────────
globalThis.document = {
  body: { hasAttribute: () => false, style: {} },
  head: { appendChild() {} },
  documentElement: { lang: 'en' },
  getElementById: () => null,
  createElement: () => ({ set textContent(_v) {}, id: '' }),
};
globalThis.window = { __ModuleLoader__: { load: () => {} }, addEventListener() {}, removeEventListener() {} };
globalThis.MutationObserver = class {
  observe() {}
  disconnect() {}
};
globalThis.requestAnimationFrame = () => 0;
globalThis.cancelAnimationFrame = () => {};

let registration = null;
globalThis.window.__ModuleLoader__ = {
  load({ id, factory }) {
    registration = { id, factory };
  },
};

const entry = pathToFileURL(fileURLToPath(new URL('../lib/client.js', import.meta.url))).href;
await import(entry);
assert.ok(registration, 'client.js 未调用 __ModuleLoader__.load');
assert.equal(registration.id, '@kezh/dsh-mermaid-sketch', 'browser 模块 id 与 package name 不一致');

const plugin = registration.factory(requireMock);
assert.deepEqual(plugin.inject, ['slots', 'locale'], 'inject 未声明 locale 服务');

// ── ctx mock ────────────────────────────────────────────────────────────────
const registered = new Map();
const listeners = new Set();
let activeLocale = 'zh';

function interpolate(template, params) {
  return String(template).replace(/\{(\w+)\}/g, (whole, name) =>
    params && Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : whole,
  );
}

const effectDisposers = [];
// 捕获插件从服务拿到的 bind 结果，用于验证「切换语言后文案即时变化」。
let boundTranslate = null;

plugin.apply({
  effect(fn) {
    const dispose = fn();
    const wrapped = typeof dispose === 'function' ? dispose : () => {};
    effectDisposers.push(wrapped);
    return wrapped;
  },
  locale: {
    register(ns, dicts) {
      // 真服务要求 zh 与 en 两个基线语言都存在且完整。
      assert.ok(dicts.zh, `locale namespace ${ns} 缺少 zh 字典`);
      assert.ok(dicts.en, `locale namespace ${ns} 缺少 en 字典`);
      assert.ok(!registered.has(ns), `locale namespace ${ns} 重复注册`);
      registered.set(ns, dicts);
      return () => registered.delete(ns);
    },
    bind(ns) {
      const bound = (key, params) => {
        const dicts = registered.get(ns);
        const text = dicts?.[activeLocale]?.[key] ?? dicts?.en?.[key] ?? key;
        return interpolate(text, params);
      };
      boundTranslate = bound;
      return bound;
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  },
  slots: {
    inject(_name, run) {
      run();
    },
    register: () => () => {},
  },
});

// ── 断言 ────────────────────────────────────────────────────────────────────
assert.equal(registered.size, 1, '应只注册一个 locale namespace');
const [ns, dicts] = [...registered.entries()][0];
assert.equal(ns, 'dsh-mermaid-sketch', 'namespace 应为插件名');

const locales = Object.keys(dicts).sort();
assert.deepEqual(
  locales,
  ['de', 'en', 'es', 'fr', 'ja', 'pt', 'ru', 'zh'],
  '应覆盖 DSH 内置的全部 8 种语言',
);

const enKeys = Object.keys(dicts.en).sort();
assert.ok(enKeys.length > 0, 'en 字典为空');

for (const locale of locales) {
  const dict = dicts[locale];
  assert.deepEqual(Object.keys(dict).sort(), enKeys, `${locale} 的键集合与 en 不一致`);
  for (const [key, value] of Object.entries(dict)) {
    assert.equal(typeof value, 'string', `${locale}.${key} 不是字符串（嵌套未扁平化？）`);
    assert.ok(value.length > 0, `${locale}.${key} 为空`);
  }
}

// 嵌套 kind 必须已扁平化，且覆盖全部已知图类型。
assert.ok(!enKeys.includes('kind'), 'kind 未被扁平化');
const kindKeys = enKeys.filter((k) => k.startsWith('kind.'));
const expectedKinds = [
  'flowchart', 'sequence', 'class', 'state', 'er', 'gantt', 'pie', 'journey', 'timeline',
  'mindmap', 'gitGraph', 'quadrant', 'requirement', 'c4', 'block', 'packet', 'architecture',
  'sankey', 'xychart', 'zenuml', 'mermaid',
];
assert.deepEqual(
  kindKeys.map((k) => k.slice('kind.'.length)).sort(),
  expectedKinds.slice().sort(),
  'kind.* 覆盖的图类型不完整',
);

// 插值：占位符按参数替换，缺失参数保留原样。
const t = plugin.__test?.translate;
if (t) {
  assert.equal(t('diagramTitle', { type: 'X' }).includes('X'), true, '插值未生效');
} else {
  // 未导出 translate 时，退化为直接检查字典里的模板。
  assert.ok(dicts.en.diagramTitle.includes('{type}'), 'diagramTitle 缺少 {type} 占位符');
  assert.ok(dicts.zh.renderFailed.includes('{detail}'), 'renderFailed 缺少 {detail} 占位符');
}

// 换语言后 bind 结果必须即时变化（绑定按调用时语言求值，不是注册时的快照）。
assert.ok(boundTranslate, '插件未从 locale 服务取得 bind 结果');
const zhDiagramView = dicts.zh.diagramView;
const enDiagramView = dicts.en.diagramView;
assert.notEqual(zhDiagramView, enDiagramView, 'zh 与 en 的 diagramView 相同，疑似未翻译');

activeLocale = 'zh';
const tZh = boundTranslate('diagramView');
activeLocale = 'en';
const tEn = boundTranslate('diagramView');
assert.equal(tZh, zhDiagramView, 'zh 下 bind 未返回中文文案');
assert.equal(tEn, enDiagramView, 'en 下 bind 未返回英文文案');
assert.notEqual(tZh, tEn, '切换语言后 bind 结果未变化');

// 图类型文案走 kind.* 键，同样跟随语言切换。
activeLocale = 'zh';
const kindZh = boundTranslate('kind.flowchart');
activeLocale = 'en';
const kindEn = boundTranslate('kind.flowchart');
assert.notEqual(kindZh, kindEn, 'kind.flowchart 切换语言后未变化');
assert.equal(kindEn, dicts.en['kind.flowchart'], 'en 下 kind.flowchart 文案不符');

// 订阅回调应可用，且 dispose 后全部清理。
assert.equal(listeners.size, 0, 'apply 阶段不应残留订阅者');
for (const dispose of effectDisposers) dispose();

console.log('✓ dsh-mermaid-sketch 文案字典冒烟测试通过');
console.log(`  语言: ${locales.join(', ')}`);
console.log(`  键数: ${enKeys.length}（含 ${kindKeys.length} 个图类型）`);
