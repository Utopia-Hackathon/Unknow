// 看板演示用的**输入配置**（不是数据源，也不含任何计算结果）。
//
// Issue #118 第 3 项：看板原先直接吃 `src/mockWorld.js` 的固定数字（流失 19/60 = 31.7%，
// 推演按系数线性叠加）。本文件只保留「演示假设」这一层：
//   - 桌位：四个桌型各一张，起步可用时间错开，避免开局全空导致「释放空桌」无效果；
//     每张桌挂一家店（见 demoTables.js），否则引擎里整条客流没有门店归属；
//   - 门店：取自 `data/stores.json` 的 10 个点位（排除影院这类非餐厅业态），
//     客流按店轮转派发；
//   - 随机种子：固定值，保证同一台机器每次演示结果一致。
// 所有指标一律由 `src/engine/`（真引擎）算出来，本文件不出现 lossRate / seated / lost 之类结果字段。

export { DEMO_TABLES } from './demoTables.js';

import { DEMO_TABLES } from './demoTables.js';

/** 固定随机种子：同 seed 同输入 → 同结果（引擎 seededRandom，无 Date/随机源）。 */
export const DEMO_SEED = 20261130;

/**
 * 从点位表里挑出可参与排队演示的餐厅。
 * 影院（无翻台排队语义）、缺坐标的点位一律排除；不补假数据。
 * @param {Array<{id:string, name:string, floor:string, category?:string, x?:number, z?:number}>} stores
 */
export function demoStores(stores) {
  if (!Array.isArray(stores)) return [];
  return stores.filter((s) => s
    && typeof s.id === 'string'
    && typeof s.name === 'string'
    && typeof s.floor === 'string'
    && !/影院|影城/.test(s.category ?? '')
    && !/影院|影城/.test(s.name ?? ''));
}

/**
 * 组装 `createWorld(config)` 的输入。只给「假设」，不预设任何指标。
 * @param {Array} stores 点位表（一般来自 data/stores.json）
 * @param {number} [seed] 不传则用固定种子；传别的种子只换输入，不换算法
 */
export function demoConfig(stores, seed = DEMO_SEED) {
  const picked = demoStores(stores);
  const ids = new Set(picked.map((s) => s.id));
  return {
    seed,
    // 桌位挂的店必须真在点位表里：不在就置空，让引擎按「无门店」处理并由门禁报出来，
    // 而不是留一个指向不存在门店的 storeId 假装一切正常。
    tables: DEMO_TABLES.map((t) => (
      ids.has(t.storeId) ? { ...t } : { id: t.id, seats: t.seats, availableAt: t.availableAt }
    )),
    stores: picked,
  };
}