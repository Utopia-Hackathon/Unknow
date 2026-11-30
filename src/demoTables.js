// 桌位 → 门店的假设表（#118 第 3 项）。
//
// 为什么需要这张表：引擎的 `createWorld(config)` 按 `table.storeId` 把桌位和客流归到具体门店
// （`prepareInputs()` 与 `simulation.js` 的 `person.storeId === table.storeId`）。
// 桌位不写 storeId 时，整条客流在引擎里就是「无门店」，看板也就没法把事件落到具体店铺——
// 演示里会看到「流失 22 人」但事件流一条都点不到店。
//
// 这里的选择是**显式假设**，不是实测数据：
//   - docs/RESEARCH.md 没有店内核位/桌数，METRICS_DEF 也没有按店拆分的口径；
//   - 因此四个演示桌位各挂一家店，取值按「火锅类门店更大、等位更久」的常识分配，
//     仅用于让「门店 → 排队 → 流失」这条链路在界面上成立。
// 数据来源变更时（B 交付店内核位）替换本表即可，看板与引擎都不用改。

/** 演示桌位假设：id 决定看板卡片，seats 决定桌型匹配，storeId 决定归属门店。 */
export const DEMO_TABLES = Object.freeze([
  { id: 't1', seats: 2, storeId: 's01', availableAt: 10 }, // 巴奴毛肚火锅（8F）
  { id: 't2', seats: 2, storeId: 's07', availableAt: 16 }, // 麻布食堂（7F）
  { id: 't3', seats: 4, storeId: 's01', availableAt: 13 }, // 巴奴毛肚火锅（8F）
  { id: 't4', seats: 6, storeId: 's02', availableAt: 19 }, // 太二酸菜鱼（8F）
]);

/** 看板桌位卡的中文标签（纯展示，与引擎无关）。 */
export const DEMO_TABLE_LABELS = Object.freeze({
  t1: '2人桌 · 巴奴',
  t2: '2人桌 · 麻布',
  t3: '4人桌 · 巴奴',
  t4: '6人桌 · 太二',
});