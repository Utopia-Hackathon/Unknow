import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

// 看板首屏用例（#118 / #126 后续）。
//
// 两条判据都来自 2026-11-30 真浏览器实测，都在 main 上曾经不成立：
//   1. 首屏指标可用：开板预跑 60 分钟时 n=19 → 「样本不足」，推演 delta 恒为「—」。
//   2. 首屏事件流同源：事件在预跑**之前**取 → 事件流停在开局 2 条取号事件，
//      而指标已是满窗口的「n=41 / 流失 22 人」——同屏自相矛盾。
//
// 只用最小 DOM stub，不依赖浏览器：判据是「状态 + 指标卡文本」，与像素无关。
class StubNode {
  constructor(tag) {
    this.tag = tag; this.className = ''; this._html = ''; this.children = [];
    this._listeners = {}; this.textContent = ''; this.value = undefined; this.hidden = false;
    this._classes = new Set(); this._byId = {};
    const self = this;
    this.classList = {
      add: (...c) => c.forEach((x) => self._classes.add(x)),
      remove: (...c) => c.forEach((x) => self._classes.delete(x)),
      contains: (c) => self._classes.has(c),
    };
  }
  set innerHTML(v) {
    this._html = String(v); this.children = []; this._byId = {};
    const re = /<(\w+)\b[^>]*\bid="([^"]+)"[^>]*>/g;
    let m;
    while ((m = re.exec(this._html))) {
      const child = new StubNode(m[1]);
      const vr = /\bvalue="([^"]*)"/.exec(m[0]);
      if (vr) child.value = vr[1];
      this.children.push(child); this._byId[m[2]] = child;
    }
  }
  get innerHTML() { return this._html; }
  appendChild(n) { this.children.push(n); return n; }
  addEventListener(ev, fn) { (this._listeners[ev] ||= []).push(fn); }
  querySelector(sel) { return sel.startsWith('#') ? (this._byId[sel.slice(1)] || null) : null; }
  click() { (this._listeners.click || []).forEach((f) => f()); }
}
globalThis.document = { createElement: (tag) => new StubNode(tag) };

function collectHTML(node) {
  let s = node._html || '';
  for (const c of node.children) s += collectHTML(c);
  return s;
}

const { createDashboard } = await import('./dashboard.js');
const { DEMO_TABLES } = await import('./demoTables.js');

test('首屏指标可用：开板后 sampleSize 达标，不显示「样本不足」', () => {
  const root = new StubNode('div');
  const state = createDashboard({ root, stores: [] }).getState();
  assert.equal(state.source, 'engine', '默认数据源必须是真引擎');
  assert.ok(
    state.metrics.sampleSize >= 30,
    `首屏样本量 ${state.metrics.sampleSize} < 30：必然显示「样本不足」，A06/A07 浏览器判据过不了`,
  );
  assert.ok(Number.isFinite(state.metrics.lossRate), '首屏必须给出流失率数值');
  assert.ok(!/>样本不足</.test(collectHTML(root)), '首屏指标卡不应出现「样本不足」');
});

test('首屏事件流与指标同源：流失条数 == detail.lost，事件数不止开局两条', () => {
  const root = new StubNode('div');
  const { events, metrics } = createDashboard({ root, stores: [] }).getState();
  assert.ok(events.length > 2, `首屏事件流只有 ${events.length} 条：事件是在预跑前取的，见 #118`);
  const lostInStream = events.filter((e) => e.type === 'lost').length;
  assert.equal(lostInStream, metrics.detail.lost, '事件流流失条数必须与指标 detail.lost 一致');
  const seatedInStream = events.filter((e) => e.type === 'seated').length;
  assert.equal(seatedInStream, metrics.detail.seated, '事件流落座条数必须与指标 detail.seated 一致');
});

test('首屏推演可用：delta 是数值，不是「—」', () => {
  const root = new StubNode('div');
  createDashboard({ root, stores: [] });
  const delta = (collectHTML(root).match(/dash-delta">([^<]*)</) || [])[1] ?? '';
  assert.match(delta, /[-+]\d+\.\dpp/, `推演 delta 应为 ±x.xpp，实际「${delta}」`);
});

test('首屏事件全部可归到演示门店（不缺 storeId）', () => {
  // 必须传真实点位表：demoConfig() 会校验桌位挂的店是否在点位表里，
  // 传空表会让 t1/t4 的 storeId 被置空（那是防造假的设计，不是缺陷）。
  // #170：只取有坐标的契约点位；无坐标名录条目不参与排队演示
  const stores = JSON.parse(readFileSync(new URL('../data/stores.json', import.meta.url), 'utf8')).stores
    .filter((s) => Number.isFinite(s.x) && Number.isFinite(s.z));
  const root = new StubNode('div');
  const { events } = createDashboard({ root, stores }).getState();
  const arrivalEvents = events.filter((e) => ['queued', 'seated', 'lost'].includes(e.type));
  assert.ok(arrivalEvents.length > 0);
  const orphans = arrivalEvents.filter((e) => e.storeId === undefined);
  assert.deepEqual(orphans.map((e) => e.personId), [], '取号/落座/流失事件必须带 storeId，否则落不到具体店');
  const storeIds = new Set(stores.map((s) => s.id));
  for (const e of arrivalEvents) {
    assert.ok(storeIds.has(e.storeId), `事件归属 ${e.storeId} 不在点位表里（不许指向不存在的门店）`);
  }
});

test('桌位卡与演示假设同源：标签来自 demoTables，不另写一份', () => {
  const root = new StubNode('div');
  createDashboard({ root, stores: [] });
  const labels = [...collectHTML(root).matchAll(/dash-table-name">([^<]*)</g)].map((m) => m[1]);
  assert.equal(labels.length, DEMO_TABLES.length);
  assert.ok(labels.some((l) => l.includes('巴奴')), '桌位卡应带门店名，便于把事件落到具体店');
});
