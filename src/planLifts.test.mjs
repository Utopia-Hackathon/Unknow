import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildPlanFloors, isWalkable } from './planScene.js';
import { addPlanEscalators } from './planEscalators.js';
import { addPlanLifts } from './planLifts.js';
import { createPlanTransport } from './planTransport.js';

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));

test('模型拟合电梯在八层生成安全井口，并提供相邻层上下行', () => {
  const floors = Array.from({ length: 8 }, (_, index) => {
    const floor = `f${index + 1}`;
    return { floor, plan: read(`../data/plans/${floor}/plan.json`),
      names: read(`../data/plans/${floor}/names.json`).blocks };
  });
  const align = read('../data/plans/CALIBRATION.json').floors;
  const navigation = read('../data/plans/NAVIGATION.json');
  const model = buildPlanFloors(floors, { align });
  addPlanEscalators(model, align, navigation.escalatorFits);
  assert.equal(addPlanLifts(model, align, navigation.liftFits), 8);
  const [liftModel] = model.lifts;
  assert.equal(liftModel.id, 'model-lift-hall-2');
  assert.deepEqual(liftModel.landing, { x: 7, z: -9 });
  assert.deepEqual(liftModel.threshold, { x: 8.2, zMin: -9.8, zMax: -8.2 });
  assert.deepEqual(liftModel.footprint, { xMin: 8.2, xMax: 9.8, zMin: -9.8, zMax: -8.2 });
  const firstHall = model.liftModels.find(({ userData }) => userData.floor === 'f1');
  const panels = firstHall.children.filter(({ userData }) => userData.kind === 'plan-lift-door-panel');
  assert.equal(panels.length, 2);
  const closed = panels.map(({ position }) => position.z);
  assert.equal(model.setLiftDoor('f1', 0.5), true);
  const halfway = panels.map(({ position }) => position.z);
  assert.equal(model.setLiftDoor('f1', 1), true);
  const opened = panels.map(({ position }) => position.z);
  assert.ok(opened[0] < halfway[0] && halfway[0] < closed[0]);
  assert.ok(opened[1] > halfway[1] && halfway[1] > closed[1]);
  assert.equal(model.setLiftDoor('f1', 0), true);
  assert.deepEqual(panels.map(({ position }) => position.z), closed);
  assert.equal(model.setLiftDoor('missing', 1), false);
  assert.equal(model.setLiftDoor('f1', NaN), false);
  assert.equal(model.setLiftCabin(4.3), true);
  assert.equal(model.liftCabin.position.y, 4.3);
  assert.equal(liftModel.setCabinY(0.3), true);
  assert.equal(model.liftCabin.position.y, 0.3);
  assert.equal(liftModel.setDoor('f2', 0.5), true);
  assert.equal(model.setLiftCabin(NaN), false);
  for (const floor of model.floors) {
    assert.equal(isWalkable(model, floor.id, 9, -9), false, `${floor.id} 井口不可步行进入`);
    assert.equal(isWalkable(model, floor.id, 7, -9), true, `${floor.id} 候梯位置可站立`);
  }
  const transport = createPlanTransport(model, align, navigation);
  const lifts = transport.previews.filter(({ kind }) => kind === 'lift');
  assert.equal(lifts.length, 14);
  assert.equal(transport.previews.filter(({ kind }) => kind === 'escalator').length, 18);
  assert.ok(lifts.every((lift) => lift.modelFit && lift.evidence &&
    lift.phases.map(({ stage }) => stage).join(',') === 'call,open,board,close,ride,open,exit'));
  assert.equal(transport.transfers.length, 0, '模型拟合不得冒充现场核实交通数据');
  const start = lifts.find(({ id }) => id.endsWith('f1-f2')).from;
  const end = lifts.find(({ id }) => id.endsWith('f7-f8')).to;
  const route = transport.previewRoute('f1', { origin: start, destination: end, kind: 'lift' });
  assert.equal(route.filter(({ kind }) => kind === 'lift').length, 7);
});
