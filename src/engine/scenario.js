// 参数推演（D010 / A07 / #140）。
//
// 三种可推演参数：加桌、降到达率、延长耐心。
//
// 加桌有两种口径，**互不替代**：
//   addTables  —— 显式指定桌型张数（契约口径，测试与 A07 早期读数用它，行为不变）；
//   addSeats   —— 按「瓶颈桌型」自动配桌（#140 根治口径）：先看当前窗口里哪一档客人在流失，
//                 再补那一档的桌子；加第二张时重新判定，所以高段仍有边际，不会卡在「只加 6 人桌」。
//
// 为什么需要 addSeats：旧口径固定加 6 人桌，实测加到 2 张就饱和（0/1/2/4/8 → −4.8/−15.1/−21.1/
// −21.1/−21.1pp），评委把滑块从 4 拖到 8 看不到变化。根因不是 bug，是模型里剩余流失来自 2/4 人桌，
// 再加 6 人桌接不住。addSeats 让「加桌」始终加在最缺的那档上。

import { DEFAULT_WINDOW_MINUTES } from './metrics.js';
import { createSimulation } from './simulation.js';

const SCENARIO_KEYS = ['addTables', 'addSeats', 'dropArrivalRate', 'extendPatience'];
const MAX_ADD_SEATS = 32; // 与看板滑块上限（8）留足余量；纯防御，不参与业务判断

function compare(before, after) {
  const lossRate = before.lossRate === null || after.lossRate === null ? null : after.lossRate - before.lossRate;
  const avgWait = before.aux.avgWait === null || after.aux.avgWait === null
    ? null : after.aux.avgWait - before.aux.avgWait;
  return {
    before,
    after,
    delta: { lossRate, avgWait },
    relDelta: lossRate === null || before.lossRate === 0 ? null : lossRate / before.lossRate,
  };
}

function replay(inputs, policy, minutes, releases = []) {
  const simulation = createSimulation(inputs, policy);
  for (const { t, tableId } of releases) {
    if (t > minutes || t >= DEFAULT_WINDOW_MINUTES) break;
    simulation.advanceTo(t);
    simulation.releaseTable(tableId);
  }
  simulation.advanceTo(minutes);
  return simulation;
}

function run(inputs, policy, minutes, releases = []) {
  return replay(inputs, policy, minutes, releases).getMetrics(DEFAULT_WINDOW_MINUTES);
}

function parseTables(input) {
  // 看板传增加的 2 人桌张数，契约也允许按桌型指定张数。
  const entries = typeof input === 'number' ? [['2人桌', input]] : Object.entries(input);
  return entries.map(([type, count]) => {
    const match = /^([1-9]\d*)(?:人桌)?$/.exec(type);
    const seats = Number(match?.[1]);
    if (!Number.isSafeInteger(seats) || !Number.isSafeInteger(count) || count < 0) {
      throw new RangeError('加桌参数需要有效的桌型与非负整数张数');
    }
    return { seats, count };
  }).filter(({ count }) => count > 0);
}

function withChanges(inputs, { addTables = [], dropArrivalRate = 0, extendPatience = 0 }) {
  const tables = [...inputs.tables];
  const ids = new Set(tables.map(({ id }) => id));
  const storeId = tables.length ? tables[0].storeId : inputs.arrivals[0]?.storeId;
  let serial = 0;
  for (const { seats, count } of addTables) {
    for (let added = 0; added < count; added += 1) {
      let id;
      do {
        id = `scenario-table-${++serial}`;
      } while (ids.has(id));
      tables.push({ id, seats, storeId, availableAt: 0 });
    }
  }

  const arrivals = inputs.arrivals
    .filter(({ arrivalRoll }) => arrivalRoll >= dropArrivalRate)
    .map((person) => ({ ...person, patience: person.patience + extendPatience }));
  return { ...inputs, tables, arrivals };
}

const CANDIDATE_SEATS = [2, 4, 6]; // 商场常见桌型；也是 stores.json / 看板桌位的取值范围

/**
 * 当前窗口里「哪一档客人在流失」。
 * 一次重放取：queued 事件带 partySize，lost 事件只有 personId，所以先建 person→partySize 索引。
 * 只用于说明「流失集中在哪里」，不直接决定加什么桌——那是 planAddTables 的贪心判定。
 * @returns {Map<number, number>} seats → 流失人数（没有流失时为空 Map）
 */
export function lostByPartySize(inputs, minutes, releases = [], addTables = []) {
  const sim = replay(withChanges(inputs, { addTables }), 'matching', minutes, releases);
  const sizeOf = new Map();
  for (const e of sim.events) {
    if (e.type === 'queued' && Number.isSafeInteger(e.partySize)) sizeOf.set(e.personId, e.partySize);
  }
  const lost = new Map();
  for (const e of sim.events) {
    if (e.type !== 'lost') continue;
    const seats = sizeOf.get(e.personId);
    if (!seats) continue;
    lost.set(seats, (lost.get(seats) || 0) + 1);
  }
  return lost;
}

function lossRateWith(inputs, minutes, releases, addTables) {
  const m = run(withChanges(inputs, { addTables }), 'matching', minutes, releases);
  return m.lossRate;
}

/**
 * 把 N 张桌按「瓶颈」逐张分配：#140 的根治口径。
 *
 * 做法是**一步前瞻的贪心**：每加一张前，分别试 2/4/6 人桌各加一张、重放同样窗口，
 * 取能把流失压得最低的那一档；压不动就停（说明已饱和，再加只是多摆桌子）。
 * 为什么不按「哪档流失最多」直接加：5 人聚会能坐 6 人桌、1 人也能坐任何桌，
 * 按人数分档会加出「5 人桌」「1 人桌」这种既不存在、也不改善的桌型。
 *
 * @returns {{seats:number, count:number}[]} 与 addTables 同构，可直接交给 withChanges；
 *          条数可能少于请求张数——差额即「饱和后加不动的部分」。
 */
export function planAddTables(inputs, total, minutes, releases = []) {
  const added = []; // [{seats, count:1}, ...]，逐张记录，便于合并
  let best = lossRateWith(inputs, minutes, releases, added);
  for (let i = 0; i < total; i += 1) {
    let pickSeats = null;
    let pickLoss = best;
    for (const seats of CANDIDATE_SEATS) {
      const candidate = [...added, { seats, count: 1 }];
      const loss = lossRateWith(inputs, minutes, releases, candidate);
      // lossRate 可能为 null（样本不足）：这类候选不参与比较，避免用 null 当 0
      if (loss === null || best === null) continue;
      if (loss < pickLoss - 1e-12) { pickLoss = loss; pickSeats = seats; }
    }
    if (pickSeats == null) break; // 已饱和：任何桌型再加都不降流失
    added.push({ seats: pickSeats, count: 1 });
    best = pickLoss;
  }
  // 合并同桌型
  const merged = new Map();
  for (const { seats } of added) merged.set(seats, (merged.get(seats) || 0) + 1);
  return [...merged].map(([seats, count]) => ({ seats, count }));
}

export function applyScenario(inputs, live, releases, options) {
  if (!SCENARIO_KEYS.some((key) => Object.hasOwn(options, key))) {
    // D010 策略对照：独立跑完整窗口，共用客流、桌位、耐心和用餐时长。
    const before = run(inputs, 'fifo', DEFAULT_WINDOW_MINUTES);
    const after = run(inputs, 'matching', DEFAULT_WINDOW_MINUTES);
    return compare(before, after);
  }

  const { addSeats } = options;
  if (addSeats !== undefined
    && (!Number.isSafeInteger(addSeats) || addSeats < 0 || addSeats > MAX_ADD_SEATS)) {
    throw new RangeError(`加桌张数需为 0–${MAX_ADD_SEATS} 的整数`);
  }
  const dropArrivalRate = options.dropArrivalRate ?? 0;
  const extendPatience = options.extendPatience ?? 0;
  if (!Number.isFinite(dropArrivalRate) || dropArrivalRate < 0 || dropArrivalRate > 1
    || !Number.isFinite(extendPatience) || extendPatience < 0) {
    throw new RangeError('到达率降幅需在 0 到 1 之间，延长的耐心分钟数需为有限非负数');
  }

  const before = live.getMetrics(DEFAULT_WINDOW_MINUTES);
  // addSeats 要在基线窗口内逐张判定，依赖 before.window.minutes，必须放在 before 之后。
  // 两个加桌口径互斥：传了 addSeats 就忽略 addTables，避免「既按桌型又按瓶颈」的歧义。
  const addTables = addSeats !== undefined
    ? (addSeats > 0 ? planAddTables(inputs, addSeats, before.window.minutes, releases) : [])
    : parseTables(options.addTables ?? 0);

  const changes = {};
  if (addTables.length) changes.addTables = addTables;
  if (dropArrivalRate) changes.dropArrivalRate = dropArrivalRate;
  if (extendPatience) changes.extendPatience = extendPatience;
  const active = Object.keys(changes);
  if (!active.length) {
    const same = compare(before, before);
    same.plan = { addTables: [], requestedSeats: addSeats ?? null };
    return same;
  }

  // 参数推演以当前观察窗口为基线，重放相同的人工释放操作。
  const measure = (change) => run(withChanges(inputs, change), 'matching', before.window.minutes, releases);
  const plan = { addTables: changes.addTables ?? [], requestedSeats: addSeats ?? null };
  const result = { ...compare(before, measure(changes)), plan };
  if (active.length > 1) {
    result.comparisons = Object.fromEntries(active.map((key) => [key, {
      ...compare(before, measure({ [key]: changes[key] })),
      // 单项结果也带 plan，且与单独调用 applyScenario({[key]: ...}) 完全一致
      plan: { addTables: key === 'addTables' ? changes.addTables : [], requestedSeats: null },
    }]));
  }
  return result;
}
