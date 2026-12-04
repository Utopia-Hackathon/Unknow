import { buildPlanFloors, floorBaseY, isWalkable, SLAB_T } from '../../src/planScene.js';
import f7 from '../../data/plans/f7/plan.json' with { type: 'json' };
import f8 from '../../data/plans/f8/plan.json' with { type: 'json' };
import calibration from '../../data/plans/CALIBRATION.json' with { type: 'json' };
import { LOWER, UPPER, STORES, STAIR, BELT, CAB, createFloorNavigation } from './layout.mjs';

export function createWorld() {
  const model = buildPlanFloors([{ floor: LOWER, plan: f7 }, { floor: UPPER, plan: f8 }],
    { align: calibration.floors });
  const datum = floorBaseY(6);
  for (const floor of model.floors) {
    floor.y += datum;
    floor.group.position.y = datum;
  }
  const floorY = Object.fromEntries(model.floors.map(f => [f.id, f.y + SLAB_T]));
  const nav = createFloorNavigation({ model, isWalkable, plan: f8, align: calibration.floors.f8 });
  const destinations = new Map(STORES.flatMap(store => {
    const end = nav.storePosition(store);
    return end ? [[store.id, end]] : [];
  }));
  // Start in a public corridor on the same level for all three comparison runs.
  const candidates = [[13, 4.1], [7.7, 7.35], [6.3, 2.4], [16, 0], [4, -0.8]];
  const spawn = candidates.map(p => nav.snap(LOWER, p, 1.8)).find(p => p &&
    [STAIR, BELT, CAB].every(connector => nav.path(LOWER, p, connector.low)));
  if (!spawn) throw new Error('样板下层接驳点没有通过连通性检查');
  return { model, floorY, nav, destinations, spawn };
}
