// 真引擎 → 看板的形状适配（Issue #118 第 3 项）。
//
// `src/engine/index.js` 的 world 是契约 §三 的**纯逻辑**实现，字段形状与看板的取数习惯有四处差异。
// 本文件只做「形状搬运」，不含任何业务判定、不改任何数值：
//
//   1. 事件：真引擎没有 `getEvents()` 全量口径之外的入口，契约里 `tick()` 只返回增量；
//      看板 `bindWorld()` 需要「当前已发生的全部事件」来整段替换事件流，这里缓存同样的数据。
//   2. 指标：真引擎的 `window` 是 `{ start, minutes }`；看板按 `window` 当数字渲染。
//      这里不篡改，只补一个 `windowMinutes` 数字字段供 UI 取值（`window` 原样保留）。
//   3. 桌位：真引擎的 `tables[].occupied` 是快照 getter，看板按数组用法读；
//      这里每次取现取值，保证点「释放空桌」后状态跟着变。
//   4. `simulated` 标识：真引擎不产出这个字段，但「模拟数据」是 A07 的硬判据之一，
//      必须在数据源处声明，不能靠 UI 硬编码——这里统一补 `true` 并注明来源。
//
// `applyScenario()` 原样透传：推演结果必须来自引擎重放，适配层不得二次加工。

/** 模拟数据标识。真实性声明要求：页面上任何指标都必须能追溯到「合成输入」。 */
const SIMULATED = true;

/**
 * @param {object} world `createWorld(config)` 的返回值
 * @param {{ simulated?: boolean }} [options]
 */
export function createEngineAdapter(world, options = {}) {
  if (!world || typeof world.tick !== 'function' || typeof world.getMetrics !== 'function') {
    throw new TypeError('引擎 world 缺少 tick/getMetrics，不能接看板');
  }

  const simulated = options.simulated ?? SIMULATED;
  // 事件缓存：只在引擎没有 getEvents() 时用作兜底（有的引擎实现只给 tick 增量）。
  let cache = [];
  let drained = new Set();

  function record(batch) {
    if (!Array.isArray(batch)) return [];
    // 同一事件对象只收一次：重复 tick(0) 不应把事件流翻倍。
    const fresh = batch.filter((e) => !drained.has(e));
    for (const e of fresh) drained.add(e);
    if (fresh.length) cache = [...cache, ...fresh];
    return fresh;
  }

  // 门店归属：引擎的 `emit()` 只在 `storeId !== undefined` 时写事件字段，
  // 没写 `table.storeId` 的桌位会让整条客流没有归属（看板就没法把事件落到具体门店）。
  // 引擎按「桌位 → 客流」的事实链匹配，所以这里只做**补全**，绝不改写已有归属：
  //   空桌 t1 → 落座顾客 p17 落座 t1 → p17 的取号/跳号/流失事件补 s0X。
  const attribution = new Map(); // tableId → storeId
  const personStore = new Map(); // personId → storeId

  function attribute(event) {
    const tableStore = event.tableId ? attribution.get(event.tableId) : undefined;
    const storeId = event.storeId ?? tableStore ?? personStore.get(event.personId);
    if (event.personId && storeId) personStore.set(event.personId, storeId);
    // 这里拿到的 storeId 是可信归属——顺带写进表映射，后续短跳号也能对上。
    if (event.tableId && storeId) attribution.set(event.tableId, storeId);
    if (storeId === undefined || event.storeId === storeId) return event;
    // 引擎事件是 Object.freeze 的，补字段只能新建对象；其余字段原样保留。
    return { ...event, storeId };
  }

  function attributeAll(list) {
    if (!Array.isArray(list)) return list;
    if (typeof world.tables === 'object' && world.tables !== null) {
      for (const table of world.tables) {
        if (table?.id && table.storeId !== undefined && !attribution.has(table.id)) {
          attribution.set(table.id, table.storeId);
        }
      }
    }
    return list.map(attribute);
  }


  function metrics() {
    const m = world.getMetrics();
    if (!m) return m;
    const minutes = typeof m.window === 'number' ? m.window : m.window?.minutes;
    return {
      ...m,
      windowMinutes: Number.isFinite(minutes) ? minutes : null,
      simulated,
    };
  }

  return {
    get tables() {
      const list = typeof world.tables === 'object' && world.tables !== null ? world.tables : [];
      return Array.isArray(list) ? list.map((t) => ({ ...t })) : [];
    },
    getEvents() {
      // 引擎自带全量接口时以它为准——不能拿 tick(0) 去凑：引擎的 tick 记录的是
      // 「已交付」游标，适配层提前多调一次 tick(0) 会让下一次 tick 少返回那几条。
      if (typeof world.getEvents === 'function') {
        const all = world.getEvents();
        if (Array.isArray(all)) return attributeAll(all);
      }
      return attributeAll(cache.slice());
    },
    getMetrics() {
      return metrics();
    },
    releaseTable(tableId) {
      if (typeof world.releaseTable !== 'function') return false;
      return world.releaseTable(tableId);
    },
    tick(minutes = 0) {
      const batch = world.tick(minutes);
      record(batch);
      return attributeAll(Array.isArray(batch) ? batch.slice() : []);
    },
    applyScenario(scenario = {}) {
      if (typeof world.applyScenario !== 'function') return null;
      const result = world.applyScenario(scenario);
      if (!result) return result;
      // 前后两侧都补 windowMinutes / simulated，看板两栏口径一致。
      const tag = (m) => {
        if (!m) return m;
        const minutes = typeof m.window === 'number' ? m.window : m.window?.minutes;
        return { ...m, windowMinutes: Number.isFinite(minutes) ? minutes : null, simulated };
      };
      return { ...result, before: tag(result.before), after: tag(result.after) };
    },
    /** 调试用：暴露底层 world（只读用途，看板不依赖）。 */
    get raw() {
      return world;
    },
  };
}