import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { createPlanLiftRide } from './planLiftRide.js';
import { EYE_H, SLAB_T } from './planScene.js';

test('厅门只在轿厢到站后允许通过，进轿厢选层后连续上升并保留出梯通道', () => {
  const hull = [[0, 0], [12, 0], [12, 12], [0, 12]];
  const landing = { x: 3, z: 6 };
  const passage = { x: 3.7, z: 6 };
  const cabin = { x: 5, z: 6 };
  const doors = new Map();
  let cabinY = SLAB_T;
  const floors = ['f1', 'f2', 'f3'];
  const model = {
    floors: floors.map((id, i) => ({ id, y: 4 * i, hull, holesPoly: [], units: [] })),
    lifts: [{
      landing, floors,
      footprint: { xMin: 4, xMax: 6, zMin: 5, zMax: 7 },
      threshold: { x: 4, zMin: 5, zMax: 7 },
      setDoor: (floor, amount) => doors.set(floor, amount),
      setCabinY: (y) => { cabinY = y; },
    }],
  };
  const camera = { position: new Vector3(landing.x, SLAB_T + EYE_H, landing.z) };
  let playerFloor = 'f1';
  const ride = createPlanLiftRide({ model, camera, onMessage() {}, onFloorChange: (id) => { playerFloor = id; } });
  const advance = (phase) => {
    for (let i = 0; i < 400 && ride.status(playerFloor).phase !== phase; i += 1) ride.update(0.05, playerFloor);
    assert.equal(ride.status(playerFloor).phase, phase);
  };

  assert.equal(ride.permitsStep('f1', passage, cabin), false);
  assert.equal(ride.call('f1', camera.position), true);
  advance('open');
  assert.equal(doors.get('f1'), 1);
  assert.equal(ride.select('f3', 'f1'), false, '厅外不能选层');
  assert.equal(ride.permitsStep('f1', passage, cabin), true);
  assert.equal(ride.permitsStep('f2', passage, cabin), false);
  assert.equal(ride.permitsStep('f1', cabin, { x: 5, z: 7.1 }), false, '轿厢侧壁无出口');

  camera.position.x = cabin.x;
  ride.update(0.05, playerFloor);
  assert.equal(ride.select('f3', 'f1'), true);
  advance('riding');
  ride.update(0.3, playerFloor);
  assert.equal(playerFloor, 'all');
  assert.ok(cabinY > SLAB_T && cabinY < 8 + SLAB_T);
  assert.equal(camera.position.y, cabinY + EYE_H);
  assert.equal(doors.get('f1'), 0);
  advance('open');
  assert.equal(playerFloor, 'f3');
  assert.equal(doors.get('f3'), 1);
  assert.equal(ride.permitsStep('f3', cabin, passage), true);
  camera.position.x = landing.x;
  ride.update(0.05, playerFloor);
  advance('idle');
  assert.equal(doors.get('f3'), 0);
});
