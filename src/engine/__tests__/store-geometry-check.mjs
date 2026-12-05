// 点位几何硬判据（Issue #86 / A-08）。
//
// 为什么要有这一层：引擎契约（`check-engine-contract.mjs`）只验指标、守恒与 config 形状，
// A10/A11 的**几何**判据（点位不在中庭/楼板外、楼层归属正确、门口能被定位）此前只在浏览器
// 运行时由 `main.js` 拦，Node 门禁里没有。本文件把这三条变成可执行断言，挂到 `--require` 上。
//
// 与旧 PR #117 的区别（2026-12-02 重写）：#117 用的是已删除的 `BACKDROP / makeSlotAt /
// nearestSlot / ringSlots` 与 `isOnSlab(x,z,margin)` 旧签名；这里全部改走按层布局接口：
//   getLayout(floorId) / pointUnit(store, layout) / matchLayoutShop(store, layout)
//   isOnSlab(x, z, floorId, margin) / inAtriumHole(x, z, floorId, margin)
// 门店楼层一律取 `store.floor`，不再假设三层共用环形槽位。
//
// 口径（docs/CONTRACTS.md §二）：
//   - 点位坐标是权威值，门禁只判定、不改写；
//   - `entrance` 应与该店正面一致；与几何门脸相差 > 4m 时前端只告警，这里同样按「告警」处理。
//
// 已知数据缺陷（登记在案，门禁只 WARN 不 FAIL）：修完数据后从这里删条目，门禁自动恢复硬判。

import {
  getLayout, pointUnit, matchLayoutShop, isOnSlab, inAtriumHole, registerPoints,
  pointInPolygon, distToPolygonEdge,
} from '../../floorPlan.js';

const STORE_MARGIN = 0.4;   // 点位与中庭/楼板边的最小安全距（与 main.js 的门脸 margin 同量级）
const MAX_FACE_GAP = 4;     // CONTRACTS §二：entrance 与几何门脸相差 > 4m 需现场核方向
// 补板只覆盖「单元外扩 0.8m」，所以轮廓外的点位最多允许离轮廓 6m；
// 再远就不是「判读偏差」，而是坐标系错了——不能靠 registerPoints 自动补板把它变成合法。
const PATCH_REACH = 6;

// key = store id。新增条目必须写清依据，否则就是把缺陷藏进白名单。
// #142 的 s02/s10 已按当前 Demo 模型门脸校正；现场米制真值仍待核，
// 但不再以白名单绕过模型几何门禁。后续新增条目同样必须带可复核依据。
export const KNOWN_ENTRANCE_DEFECTS = Object.freeze({});

const fmt = (n) => (Number.isFinite(n) ? n.toFixed(2) : '—');

/**
 * 三条几何硬判据。
 * @param {{stores:Array, floors:Array}} data data/stores.json 的原始结构
 * @returns {{level:'PASS'|'FAIL'|'WARN', code:string, msg:string}[]}
 */
export function checkStoreGeometry(data) {
  if (!Array.isArray(data?.stores) || !data.stores.length
    || !Array.isArray(data?.floors) || !data.floors.length) {
    return [{
      level: 'FAIL',
      code: 'STORE_GEOMETRY_SOURCE',
      msg: 'data/stores.json 缺少点位表或楼层表，无法做几何判定',
    }];
  }

  const { stores, floors } = data;
  // 与运行时同一条路径：先把伸出轮廓的点位登记为补板，否则 s01/s05/s09 会被误判「在楼板外」。
  // 补板本身不是豁免——它只覆盖该单元外扩 0.8m，远处坐标照样判失败。
  registerPoints(stores);

  const floorIds = new Set();
  const badFloors = [];
  for (const f of floors) {
    if (!f || !Number.isInteger(f.level) || f.id !== `f${f.level}` || floorIds.has(f.id)) {
      badFloors.push(`楼层定义 ${f?.id ?? '无 id'} 非法或重复`);
      continue;
    }
    floorIds.add(f.id);
  }

  const offSlab = [];
  const badEntrances = [];
  const warnedEntrances = [];
  const matched = [];
  const unmatched = [];

  for (const [i, s] of stores.entries()) {
    const id = s?.id ?? `stores[${i}]`;
    if (!floorIds.has(s?.floor)) {
      badFloors.push(`${id} → ${s?.floor ?? '无楼层'}`);
      continue;
    }

    // ① 点位在楼板内且不在中庭洞里
    const layout = getLayout(s.floor);
    const inside = pointInPolygon(s.x, s.z, layout.outline);
    if (!inside && distToPolygonEdge(s.x, s.z, layout.outline) > PATCH_REACH) {
      offSlab.push(`${id}（离楼板轮廓 ${distToPolygonEdge(s.x, s.z, layout.outline).toFixed(1)}m，超出补板范围）`);
      badEntrances.push(`${id} 门店落点非法`);
      continue;
    }
    if (!isOnSlab(s.x, s.z, s.floor, STORE_MARGIN) || inAtriumHole(s.x, s.z, s.floor, 0)) {
      offSlab.push(id);
      badEntrances.push(`${id} 门店落点非法`);
      continue;
    }

    // ② 门口：在楼板内、不在中庭、朝向门脸正面、距门脸中心 ≤ 4m
    const e = s.entrance;
    if (!e || !isOnSlab(e.x, e.z, s.floor, 0) || inAtriumHole(e.x, e.z, s.floor, 0)) {
      badEntrances.push(`${id} 门口坐标缺失、在中庭或在楼板外`);
      continue;
    }
    const unit = pointUnit(s, layout);
    const shop = matchLayoutShop(s, layout);
    if (shop) matched.push(id); else unmatched.push(id);

    const facing = (e.x - unit.x) * unit.normal[0] + (e.z - unit.z) * unit.normal[1];
    const gap = Math.hypot(e.x - unit.facePoint[0], e.z - unit.facePoint[1]);
    const wrongDir = facing <= 0;
    const tooFar = gap > MAX_FACE_GAP;
    if (wrongDir || tooFar) {
      const why = `${id} 门口未对准门脸（facing ${fmt(facing)}，距门脸中心 ${fmt(gap)}m）`;
      const known = KNOWN_ENTRANCE_DEFECTS[id];
      if (known) warnedEntrances.push(`${why}；已登记：${known}`);
      else badEntrances.push(why);
    }
  }

  const onSlabResult = {
    code: 'STORE_ON_SLAB',
    level: offSlab.length ? 'FAIL' : 'PASS',
    msg: offSlab.length
      ? `点位在楼板内且避开中庭，违规：${offSlab.join('、')}`
      : `${stores.length} 个点位均在楼板内且避开中庭`,
  };

  const floorResult = {
    code: 'STORE_FLOOR',
    level: badFloors.length ? 'FAIL' : 'PASS',
    msg: badFloors.length
      ? `点位楼层归属与场景楼层一致，违规：${badFloors.join('、')}`
      : `${stores.length} 个点位的 floor 都能对上声明的场景楼层`,
  };

  // 门口：已登记的数据缺陷只告警；未登记的一律 FAIL（白名单不外溢）。
  let entranceLevel = 'PASS';
  if (badEntrances.length) entranceLevel = 'FAIL';
  else if (warnedEntrances.length) entranceLevel = 'WARN';
  const okCount = stores.length - badEntrances.length - warnedEntrances.length;
  const entranceMsg = [
    badEntrances.length
      ? `门口几何违规：${badEntrances.join('；')}`
      : `${okCount}/${stores.length} 个点位的 entrance 合规（在楼板内、朝向门脸、距门脸 ≤ ${MAX_FACE_GAP}m）`,
    warnedEntrances.length ? `已知缺陷 ${warnedEntrances.length} 条（不计失败）：${warnedEntrances.join('；')}` : '',
    unmatched.length ? `未匹配到布局铺位 ${unmatched.length} 个（按朝中庭方向取门脸）：${unmatched.join('、')}` : '',
  ].filter(Boolean).join('｜');

  return [onSlabResult, floorResult, {
    code: 'STORE_ENTRANCE',
    level: entranceLevel,
    msg: entranceMsg,
  }];
}
