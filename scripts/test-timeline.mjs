/**
 * `timeline` 换行预处理冒烟测试（无浏览器、无 Mermaid）。
 *
 * 直接测 runtime/timeline-text.js 的纯函数行为，覆盖真实踩过的坑：
 * - `<br/>` / `<br />` / `<BR>` 必须归一成 Mermaid 认得的 `<br>`；
 * - 中文没有空格，必须能按字断开，不能整句当一个词；
 * - 西文不切单词，超长单词才强制切；
 * - 已手工换行且放得下的段落保持原样；
 * - 冒号语义（period:event，多 event 再用冒号分隔）不能被破坏；
 * - 非 timeline 图形（流程图等）源码必须逐字节不变。
 *
 * 这里不传 doc，走的是「无 canvas 的估算字宽」分支 —— 断点位置的断言因此在
 * 允许范围内放宽（只查「是否断过」「断点是否合法」），不复刻像素宽度。
 *
 * 用法：node scripts/test-timeline.mjs
 */
import assert from 'node:assert/strict';
import { prepareTimelineSource } from '../runtime/timeline-text.js';

const run = (code) => prepareTimelineSource(code);

// ── 1. 自闭合 <br/> 必须被识别 ──────────────────────────────────────────────
{
  const out = run('timeline\n    title t\n    2026-01 : 甲<br/>乙\n    2026-02 : 丙<br />丁\n    2026-03 : 戊<BR>己');
  assert.ok(!/<br\s*\/?>/i.test(out.replace(/<br>/g, '')), '不应残留自闭合 br');
  assert.ok(out.includes('甲<br>乙'), '<br/> 应归一为 <br>');
  assert.ok(out.includes('丙<br>丁'), '<br /> 应归一为 <br>');
  assert.ok(out.includes('戊<br>己'), '<BR> 应归一为 <br>');
}

// ── 2. 无空格的超长中文必须断开，且不丢字 ──────────────────────────────────
{
  const label = '国家发展规划法正式施行并配套实施细则同步发布';
  const out = run(`timeline\n    2026-01 : ${label}`);
  assert.ok(out.includes('<br>'), '超长中文必须被断行');
  const body = out.split(':').slice(1).join(':');
  assert.equal(body.replace(/<br>/g, '').replace(/\s+/g, ''), label, '断行不能增删字符');
  for (const line of body.split('<br>')) {
    assert.ok(line.trim().length > 0, '不应产生空行');
  }
}

// ── 3. 西文按单词断开，不切碎单词 ─────────────────────────────────────────
{
  const label = 'The national development plan takes effect immediately';
  const out = run(`timeline\n    2026-01 : ${label}`);
  assert.ok(out.includes('<br>'), '超宽西文必须断行');
  const lines = out.split(':').slice(1).join(':').split('<br>').map((s) => s.trim());
  const words = label.split(' ');
  for (const line of lines) {
    for (const word of line.split(/\s+/)) {
      assert.ok(words.includes(word), `断行切碎了单词: ${word}`);
    }
  }
  assert.equal(
    out.replace(/<br>/g, ' ').replace(/\s+/g, ' ').replace(/^timeline\s+/, '').trim(),
    `2026-01 : ${label}`.replace(/\s+/g, ' ').trim(),
    '断行不能增删单词',
  );
}

// ── 4. 放得下的手工换行保持原样 ───────────────────────────────────────────
{
  const out = run('timeline\n    2026-Q1 : 甲<br>乙<br>丙\n    2026-Q2 : 丁');
  assert.ok(out.includes('甲<br>乙<br>丙'), '短行不应被重排');
  assert.ok(out.includes('2026-Q2 : 丁'));
}

// ── 5. 冒号语义：period:event 与多 event 都要保住 ─────────────────────────
{
  const out = run('timeline\n    section 第一节\n    2026-01 : 甲 : 乙\n    2026-04 : 丙');
  assert.ok(out.startsWith('timeline'), '首行不能被改写');
  assert.ok(out.includes('section 第一节'));
  const line = out.split('\n').find((l) => l.includes('2026-01'));
  assert.ok(line.includes(' : '), '多 event 的冒号分隔必须保留');
  assert.ok(!/^\s*:/.test(line), 'period 不能被吃掉');
}

// ── 6. title / section / 注释行不动 ──────────────────────────────────────
{
  const code = 'timeline\n    title 标题里可以有: 冒号\n    section 阶段: 一\n    2026-01 : 甲';
  const out = run(code);
  assert.ok(out.includes('title 标题里可以有: 冒号'), 'title 行必须原样保留');
  assert.ok(out.includes('section 阶段: 一'), 'section 行必须原样保留');
}

// ── 7. 非 timeline 源码逐字节不变 ────────────────────────────────────────
{
  const code = 'flowchart LR\n    A[Start here] --> B{Decide now}\n    B --> C[Ship it and wrap nothing]';
  assert.equal(run(code), code, '非 timeline 图不应被修改');
}

// ── 8. 幂等：再次处理不应继续累积变化 ────────────────────────────────────
{
  const once = run('timeline\n    2026-01 : 国家发展规划法正式施行并配套实施细则同步发布');
  const twice = run(once);
  assert.equal(twice, once, '预处理必须幂等');
}

console.log('timeline-text  ok  8 checks');
