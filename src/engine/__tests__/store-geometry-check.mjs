import { BACKDROP, isOnSlab, makeSlotAt, nearestSlot, ringSlots } from '../../floorPlan.js';

// 与当前 main 的 buildShops 和 CONTRACTS §二的点位口径一致。
const SLOT_COUNT = 26;
const SLOT_DEPTH = 5.5;
const STORE_MARGIN = 0.4;
const MAX_FACE_GAP = 4;

function onSlab(point, margin = 0) {
  return Number.isFinite(point?.x) && Number.isFinite(point?.z)
    && isOnSlab(point.x, point.z, margin);
}

export function checkStoreGeometry(data) {
  if (!Array.isArray(data?.stores) || !data.stores.length || !Array.isArray(data.floors) || !data.floors.length) {
    return [{ level: 'FAIL', code: 'STORE_GEOMETRY_SOURCE', msg: 'data/stores.json 缺少点位或楼层表' }];
  }

  const { floors, stores } = data;
  const floorIds = new Set();
  const badFloors = [];
  for (const floor of floors) {
    if (!floor || !Number.isInteger(floor.level) || floor.id !== `f${floor.level}`
      || !Object.hasOwn(BACKDROP, floor.id) || floorIds.has(floor.id)) {
      badFloors.push(`楼层定义 ${floor?.id ?? '无 id'} 非法或重复`);
      continue;
    }
    floorIds.add(floor.id);
  }

  const slots = ringSlots(SLOT_COUNT, SLOT_DEPTH);
  const offSlab = [];
  const badEntrances = [];
  for (const [i, store] of stores.entries()) {
    const id = store?.id ?? `stores[${i}]`;
    if (!floorIds.has(store?.floor)) badFloors.push(`${id} → ${store?.floor ?? '无楼层'}`);

    if (!onSlab(store, STORE_MARGIN)) {
      offSlab.push(id);
      badEntrances.push(`${id} 门店落点非法`);
      continue;
    }
    const entrance = store.entrance;
    if (!onSlab(entrance)) {
      badEntrances.push(`${id} 门口坐标缺失、在中庭或在楼板外`);
      continue;
    }
    const reference = nearestSlot(slots, store.x, store.z);
    const { face, rotY } = makeSlotAt(store.x, store.z, reference, SLOT_DEPTH);
    const facing = (entrance.x - store.x) * Math.sin(rotY) + (entrance.z - store.z) * Math.cos(rotY);
    const gap = Math.hypot(entrance.x - face.x, entrance.z - face.z);
    if (facing <= 0 || gap > MAX_FACE_GAP) {
      badEntrances.push(`${id} 门口未对准门脸（距门脸中心 ${gap.toFixed(2)}m）`);
    }
  }

  return [
    ['STORE_ON_SLAB', offSlab, '点位在楼板内且避开中庭'],
    ['STORE_FLOOR', badFloors, '点位楼层归属与已声明的场景楼层一致'],
    ['STORE_ENTRANCE', badEntrances, '门口落在楼板内、位于门店正面且距门脸中心不超过 4m'],
  ].map(([code, failures, description]) => ({
    code,
    level: failures.length ? 'FAIL' : 'PASS',
    msg: failures.length ? `${description}，违规：${failures.join('、')}` : `${stores.length} 个${description}`,
  }));
}
