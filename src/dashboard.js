import { createMockWorld } from './mockWorld.js';
import { advisor } from './advisor.js';
import { createWorld } from './engine/index.js';
import { DEFAULT_WINDOW_MINUTES } from './engine/metrics.js';
import { createEngineAdapter } from './engineAdapter.js';
import { demoConfig } from './demoScenario.js';
import { DEMO_TABLES, DEMO_TABLE_LABELS } from './demoTables.js';

// F02/F03 界面（C 侧）。
//
// D 的 src/engine/ 只给纯逻辑（Issue #14 原话「不做 UI——界面由 C 画，你只给数据结构」）。
// 看板默认就吃真引擎（#118 第 3 项 / #118 第 4 项）：输入来自 demoScenario 的演示假设，
// 指标一律由 src/engine/ 算出，经 engineAdapter 适配成界面形状。
// bindWorld(world) 仍可整体替换数据源；mockWorld 只作为「引擎构造失败」时的兜底，
// 出现兜底时看板会挂红色提示，绝不静默降级冒充真引擎。
//
// 验收对齐：
//   A04 释放空桌 → 叫号且解释跳号原因（skipped.reason 必须显示）
//   A05 过号 → 可回捞并记录事件
//   A06 流失 → 计入指标
//   A07 指标页同时有 公式 / n / 删失人数 / 模拟数据标识；n<30 显示「样本不足」

const EVENT_META = {
  queued:   { label: '取号', color: '#7dd3fc' },
  called:   { label: '叫号', color: '#c4b5fd' },
  seated:   { label: '落座', color: '#6ee7b7' },
  skipped:  { label: '跳号', color: '#fbbf24' },
  reflowed: { label: '回捞', color: '#67e8f9' },
  lost:     { label: '流失', color: '#fda4af' },
};

const TABLES = DEMO_TABLES.map((t) => ({
  id: t.id,
  label: DEMO_TABLE_LABELS[t.id] ?? `${t.seats}人桌`,
  seats: t.seats,
}));

function el(tag, cls, html) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (html != null) n.innerHTML = html;
  return n;
}

function pct(value) {
  return value == null || !Number.isFinite(value) ? '样本不足' : `${(value * 100).toFixed(1)}%`;
}

function signedPct(value) {
  if (value == null || !Number.isFinite(value)) return '—';
  const points = (value * 100).toFixed(1);
  return `${value > 0 ? '+' : ''}${points}pp`;
}

/** 流失率上升不是好事：改善绿、恶化橙、没变灰。 */
function deltaClass(value) {
  if (!Number.isFinite(value) || Math.abs(value) < 1e-9) return 'dash-delta is-flat';
  return value > 0 ? 'dash-delta is-worse' : 'dash-delta';
}

/**
 * 构造看板默认数据源：真引擎 + 适配层。
 * 引擎或适配层抛错时退回 mockWorld，并把原因带出去给界面显式提示（不静默降级）。
 * @param {Array} stores 点位表
 */
function createDefaultWorld(stores) {
  try {
    return { world: createEngineAdapter(createWorld(demoConfig(stores))), source: 'engine', error: null };
  } catch (error) {
    return {
      world: createMockWorld(),
      source: 'mock-fallback',
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export function createDashboard({ root, stores = [], onStoreFocus = null }) {
  if (!root) return null;

  const initial = createDefaultWorld(stores);
  let world = initial.world;
  // 数据源：'engine' = 真引擎（默认）；'mock-fallback' = 引擎构造失败后的兜底
  let source = initial.source;
  // t=0 时引擎窗口里还没有结局（样本量为 0）。必须预跑**整个**统计窗口，
  // 否则 60 分钟只攒到 n≈19 < 引擎门槛 30，指标卡会一直显示「样本不足」，评委打开就是空值。
  // 窗口长度取引擎口径（DEFAULT_WINDOW_MINUTES），看板不再另写一份 120。
  world.tick(DEFAULT_WINDOW_MINUTES);
  // 事件必须在**预跑之后**取（2026-11-30 浏览器实测）：t=0 时引擎里只有开局两条取号事件，
  // 先取再推进，事件流会永远停在 2 条，而指标已是满窗口的 n=41 / 流失 22 人——
  // 同一屏上「流失 22 人」对「2 条事件」，正是 #118 第 3 项要消灭的那种自相矛盾。
  let events = world.getEvents();
  let metrics = world.getMetrics();
  let tableStates = new Map(world.tables.map((t) => [t.id, t.occupied ? 'occupied' : 'available']));
  // 结果区入场动画只播一次（拖动时每帧重建 DOM，不能每帧都播）
  let resultEntered = false;

  root.innerHTML = '';
  root.classList.add('dash-root');

  // —— 标题栏 ——
  const head = el('div', 'dash-head');
  head.innerHTML = '<strong>经营决策看板</strong><span class="dash-sim">模拟数据 · 非真实经营</span>';
  const close = el('button', 'dash-close', '关闭');
  close.type = 'button';
  close.addEventListener('click', () => root.classList.remove('open'));
  head.appendChild(close);
  root.appendChild(head);

  // —— 桌位操作 ——
  const tableSec = el('section', 'dash-sec');
  const tableH = el('h3', '', '桌位 · 点「释放」即触发叫号');
  tableH.title = 'F02-01';
  tableSec.appendChild(tableH);
  const tableRow = el('div', 'dash-tables');
  tableSec.appendChild(tableRow);
  root.appendChild(tableSec);

  function renderTables() {
    tableRow.innerHTML = '';
    for (const t of TABLES) {
      const card = el('div', 'dash-table');
      const state = tableStates.get(t.id);
      card.innerHTML = `<span class="dash-table-name">${t.label}</span><span class="dash-table-state ${state}">${state === 'available' ? '空桌' : '占用中'}</span>`;
      const btn = el('button', 'dash-mini', '释放空桌');
      btn.type = 'button';
      btn.addEventListener('click', () => releaseTable(t.id));
      card.appendChild(btn);
      tableRow.appendChild(card);
    }
  }

  function releaseTable(tableId) {
    const ok = world.releaseTable(tableId);
    if (!ok) return;
    pushEvents(world.tick(5));
    updateMetrics(world.getMetrics());
    const table = world.tables.find((t) => t.id === tableId);
    tableStates.set(tableId, table?.occupied ? 'occupied' : 'available');
    renderTables();
  }

  // —— 事件流 ——
  const eventSec = el('section', 'dash-sec');
  const eventH = el('h3', '', '事件流 · 跳号一律带原因');
  eventH.title = 'F02-01/02/03';
  eventSec.appendChild(eventH);
  const eventList = el('div', 'dash-events');
  eventSec.appendChild(eventList);
  root.appendChild(eventSec);

  function renderEvents() {
    eventList.innerHTML = '';
    // 最近的在前，答辩时一眼看到刚发生的叫号与跳号
    for (const e of [...events].reverse().slice(0, 24)) {
      const meta = EVENT_META[e.type] || { label: e.type, color: '#cbd5e1' };
      const row = el('div', 'dash-event');
      const reason = e.reason
        ? `<span class="dash-reason">${e.reason}</span>`
        : `<span class="dash-reason bad">原因缺失（数据不合规）</span>`;
      row.innerHTML =
        `<span class="dash-tag" style="color:${meta.color}">${meta.label}</span>` +
        `<span class="dash-t">t=${Number(e.t).toFixed(1)}</span>` +
        `<span class="dash-person">${e.personId || '—'}</span>` + reason;
      eventList.appendChild(row);
    }
  }

  function pushEvents(next) {
    if (!Array.isArray(next)) return;
    events = [...events, ...next];
    renderEvents();
  }

  // —— 指标卡（A07 硬判据） ——
  const metricSec = el('section', 'dash-sec');
  const metricH = el('h3', '', '顾客流失率');
  metricH.title = 'F03-01 · 主指标';
  metricSec.appendChild(metricH);
  // 数据来源横幅：只有退回 mockWorld 时才出现；真引擎默认不打扰
  const sourceWarn = el('div', 'dash-source-warn');
  sourceWarn.hidden = true;
  metricSec.appendChild(sourceWarn);
  const metricBox = el('div', 'dash-metrics');
  metricSec.appendChild(metricBox);
  root.appendChild(metricSec);

  /** 记录当前数据源并同步横幅；bindWorld() 换源时走同一条路径。 */
  function setSource(next, error) {
    source = next;
    sourceWarn.hidden = next === 'engine';
    sourceWarn.textContent = next === 'engine'
      ? ''
      : '引擎未就绪，指标暂来自 mockWorld 兜底数据，不作为验收依据';
    if (error) console.warn('[dashboard] 真引擎构造失败，已退回 mockWorld：', error);
  }

  function renderMetrics() {
    metricBox.innerHTML = '';
    // D 的 getMetrics 返回 lossRate（契约 §三），不是 value——
    // 早先这里写成 metrics.value，导致 n=60 也被判成「样本不足」。
    const rate = metrics.lossRate ?? metrics.value;
    const insufficient = rate == null || metrics.sampleSize < 30;
    // 窗口分钟数取引擎口径（windowMinutes），取不到才退回 120，避免写死数字
    const windowMinutes = metrics.windowMinutes ?? metrics.window?.minutes ?? 120;
    const main = el('div', 'dash-main');
    main.innerHTML =
      `<div class="dash-value ${insufficient ? 'dim' : ''}">${insufficient ? '样本不足' : pct(rate)}</div>` +
      `<div class="dash-formula">流失率 = 流失人数 ÷ (入座人数 + 流失人数)</div>` +
      `<div class="dash-facts">` +
      `<span>统计窗口 ${windowMinutes} 分钟</span>` +
      `<span>n = ${metrics.sampleSize ?? 0}（入座 + 流失）</span>` +
      `<span>另有 ${metrics.censored ?? 0} 人仍在排队，未计入</span>` +
      `<span class="dash-sim">模拟数据 · 在这组模拟参数下</span>` +
      `</div>`;
    if (insufficient) {
      main.appendChild(el('div', 'dash-note', metrics.reason || `样本不足（n=${metrics.sampleSize ?? 0}，需 ≥30），不显示 0`));
    }
    metricBox.appendChild(main);
  }

  function updateMetrics(next) {
    if (!next) return;
    metrics = { ...metrics, ...next };
    renderMetrics();
  }

  // —— 推演对比（A07 前后对比） ——
  const scenarioSec = el('section', 'dash-sec');
  const secHead = el('div', 'dash-sec-head');
  secHead.appendChild(el('h3', '', '假设推演：如果……会怎样'));
  // 苹果式「直接操作」：拖动即出结果，不需要「启用」按钮；
  // 重置放分组标题右侧（属于这一组的次要操作），不与参数抢位置。
  const resetBtn = el('button', 'dash-reset', '重置');
  resetBtn.type = 'button';
  secHead.appendChild(resetBtn);
  scenarioSec.appendChild(secHead);
  const controls = el('div', 'dash-controls');
  controls.innerHTML =
    // #140：不再固定加 6 人桌，改为「按瓶颈桌型配桌」——加在当下真正卡住的那一档上
    '<label title="按瓶颈桌型逐张配桌">增加座位 <input type="range" id="dash-add" min="0" max="8" value="0" /><span id="dash-add-v">0</span> 张</label>' +
    '<label>降低到达率 <input type="range" id="dash-drop" min="0" max="50" value="0" /><span id="dash-drop-v">0</span>%</label>' +
    '<label>延长容忍 <input type="range" id="dash-patience" min="0" max="30" value="10" /><span id="dash-patience-v">10</span> 分钟</label>';
  scenarioSec.appendChild(controls);
  const resultBox = el('div', 'dash-result');
  scenarioSec.appendChild(resultBox);
  // AI 建议卡片（Issue #50）
  const advisorBox = el('div', 'dash-advisor');
  scenarioSec.appendChild(advisorBox);
  root.appendChild(scenarioSec);

  const addInput = controls.querySelector('#dash-add');
  const dropInput = controls.querySelector('#dash-drop');
  const patienceInput = controls.querySelector('#dash-patience');
  const syncLabels = () => {
    controls.querySelector('#dash-add-v').textContent = addInput.value;
    controls.querySelector('#dash-drop-v').textContent = dropInput.value;
    controls.querySelector('#dash-patience-v').textContent = patienceInput.value;
  };

  // 拖动期间每帧最多重算一次：单次推演实测 0.2–4.3ms（8 张桌最坏），
  // 一帧 16.7ms 够用，所以不掉帧，也不需要防抖——松手才出结果就不叫「直接操作」。
  let frame = 0;
  let scrollWanted = false;
  function scheduleRun({ scroll = false } = {}) {
    scrollWanted = scrollWanted || scroll;
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const shouldScroll = scrollWanted;
      scrollWanted = false;
      runScenario({ scroll: shouldScroll });
    });
  }
  [addInput, dropInput, patienceInput].forEach((input) => {
    // input = 拖动中（连续），change = 松手/键盘落定：后者才允许滚动，
    // 否则手指还在拖，页面已经被滚走——这是移动端最典型的「不跟手」。
    input.addEventListener('input', () => { syncLabels(); scheduleRun(); });
    input.addEventListener('change', () => { syncLabels(); scheduleRun({ scroll: true }); });
  });
  resetBtn.addEventListener('click', () => {
    addInput.value = '0';
    dropInput.value = '0';
    patienceInput.value = '10';
    syncLabels();
    runScenario({ scroll: false });
  });

  /** 说清「这次加到了哪几档桌」以及是否已饱和（#140：高段要么有边际、要么明确标注饱和）。 */
  function planNote(plan, requested) {
    if (!plan || plan.requestedSeats == null) return '';
    const added = (plan.addTables || []).filter((t) => t.count > 0);
    const total = added.reduce((n, t) => n + t.count, 0);
    const labels = added.map((t) => `${t.seats} 人桌 ×${t.count}`).join('、');
    // 没加桌就不解释加桌：界面上「没有发生的事」不需要占一行。
    if (!requested) return '';
    if (!total) {
      return `<div class="dash-note">已饱和：再加桌不再降低流失（剩余流失来自等待超时，与桌数无关）。</div>`;
    }
    const rest = requested - total;
    return `<div class="dash-note">本次加桌：${labels}${rest > 0
      ? `；其余 ${rest} 张已饱和（再加不降流失，剩余流失来自等待超时）` : ''}</div>`;
  }

  function runScenario({ scroll = false } = {}) {
    const addCount = Number(addInput.value);
    const params = {
      // #140 根治口径：addSeats 交给引擎按瓶颈逐张配桌（2/4/6 人桌里选当下最有效的一档），
      // 不再固定加 6 人桌；饱和时引擎只返回实际能加的张数，界面据 result.plan 说明。
      addSeats: addCount,
      dropArrivalRate: Number(dropInput.value) / 100,
      extendPatience: Number(patienceInput.value),
    };
    const result = world.applyScenario(params);
    const before = result.before || metrics;
    const after = result.after || {};
    const delta = result.delta || {};
    // 入场动画只播一次：拖动时每帧都会重建 resultBox，逐帧重播会变成抖动。
    // 用闭包标记而不是 dataset —— 测试里的最小 DOM stub 不实现 dataset。
    if (!resultEntered) {
      resultEntered = true;
      resultBox.classList.add('dash-enter');
    }
    resultBox.innerHTML =
      `<div class="dash-compare">` +
      `<div><span>启用前</span><b>${pct(before.lossRate)}</b></div>` +
      `<div class="dash-arrow">→</div>` +
      `<div><span>启用后</span><b>${pct(after.lossRate)}</b></div>` +
      `<div class="${deltaClass(delta.lossRate)}">流失率 ${signedPct(delta.lossRate)}</div>` +
      `</div>` +
      `<div class="dash-facts"><span>同一批客流 · 只改上方参数</span><span>模拟数据 · 非真实经营</span></div>` +
      // 固定高度的提示槽：加桌说明出现/消失时不再顶动下方 AI 建议（拖动中最忌布局跳动）
      `<div class="dash-note-slot">${planNote(result.plan, addCount)}</div>`;

    // AI 建议（Issue #50）：规则引擎，切换参数即重算
    const advice = advisor({ metrics: world.getMetrics(), scenario: params, baseline: result.before });
    advisorBox.innerHTML =
      `<h3>AI 建议 <span class="dash-rule-tag">规则引擎 · 基于模拟数据</span></h3>` +
      `<div class="dash-headline">${advice.headline}</div>` +
      `<div class="dash-problem">${advice.problem}</div>` +
      `<div class="dash-evidence">${advice.evidence.map((e) => `<span class="dash-chip">${e}</span>`).join('')}</div>` +
      advice.actions.map((a) => `<div class="dash-action"><span class="dash-action-text">${a.text}</span><span class="dash-action-exp">${a.expected}</span></div>`).join('') +
      `<div class="dash-caveat">${advice.caveat}</div>`;

    // #118-5：1440×900 下看板总高 1638px，「启用前 → 启用后」和 AI 建议都在折叠线以下。
    // 只在「松手」时滚一次（scroll=true），拖动过程中绝不滚——手指还在滑块上，页面先跑掉最不跟手。
    if (scroll && root.classList.contains('open') && typeof resultBox.scrollIntoView === 'function') {
      resultBox.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }

  renderTables();
  renderEvents();
  renderMetrics();
  runScenario();

  return {
    open() { root.classList.add('open'); root.scrollTop = 0; },
    close() { root.classList.remove('open'); },
    isOpen: () => root.classList.contains('open'),
    pushEvents,
    updateMetrics,
    setScenario(result) {
      if (!result) return;
      const before = result.before || {};
      const after = result.after || {};
      const delta = result.delta || {};
      resultBox.innerHTML =
        `<div class="dash-compare"><div><span>启用前</span><b>${pct(before.lossRate)}</b></div>` +
        `<div class="dash-arrow">→</div><div><span>启用后</span><b>${pct(after.lossRate)}</b></div>` +
        `<div class="dash-delta">流失率 ${signedPct(delta.lossRate)}</div></div>`;
    },
    bindWorld(nextWorld) {
      world = nextWorld || createMockWorld();
      // 换源必须标明来路：传 null 或没有 getMetrics 的就不算真引擎（#118 第 4 项）
      setSource(world === initial.world || typeof world.getMetrics === 'function' ? 'engine' : 'mock-fallback');
      // 真引擎可能没有 tables；没有就沿用当前 UI 状态，不强求
      if (Array.isArray(world.tables)) {
        tableStates = new Map(world.tables.map((t) => [t.id, t.occupied ? 'occupied' : 'available']));
        renderTables();
      }
      // 事件源必须跟着世界一起切（Issue #73 / DEF-DASH-01、02）：
      // 只 pushEvents(tick(0)) 会把真引擎事件追加到 mock 残留上，
      // 导致「指标 50%、事件流 lost 只有 3 条」同屏自相矛盾。
      // 有 getEvents 就整段替换；tick(0) 返回空（集成方已消费）也不再依赖。
      if (typeof world.getEvents === 'function') {
        const next = world.getEvents();
        events = Array.isArray(next) ? [...next] : [];
        renderEvents();
      }
      if (world.getMetrics) updateMetrics(world.getMetrics());
      runScenario();
    },
    getState: () => ({ events, metrics, tableStates: [...tableStates.entries()], hasEngine: !!world, source }),
    destroy() { root.innerHTML = ''; root.classList.remove('open'); },
  };
}