import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { isWalkable, SLAB_T } from '../../src/planScene.js';
import { slabGeometry } from './architecture.mjs';
import { createWorld } from './world.mjs';
import { createRide } from './ride.mjs';
import { BELT, CAB, STAIR, RADIUS, LOWER, UPPER, cuts, distance, stairRoute } from './layout.mjs';

const world = createWorld();
const modes = ['stairs', 'escalator', 'lift'];
const xy = p => [p.x, p.z];

function waitFor(ride, predicate, seconds = 52) {
  for (let frame = 0; frame < seconds * 60; frame++) {
    const previous = { ...ride.p };
    if (predicate()) return;
    ride.tick(1 / 60);
    const p = ride.p;
    assert.ok(Math.hypot(p.x - previous.x, p.z - previous.z, p.y - previous.y) < 0.10,
      'no frame jumps across the transition');
    assert.ok(ride.clearance(p.x, p.y, p.z, p.surface), 'passenger volume clears the upper slab opening');
    if (p.surface === 'floor') {
      assert.equal(p.y, world.floorY[p.floor]);
      assert.ok(world.nav.canStand(p.floor, p.x, p.z));
    }
    if (ride.lift.phase === 'moving') assert.equal(ride.lift.openness, 0);
  }
  assert.fail(JSON.stringify({ p: ride.p, status: ride.status.message, last: ride.events.slice(-5) }));
}

function walk(ride, points) {
  assert.ok(points?.length, 'manual route has a walkable approach');
  for (const point of points) {
    let remaining = distance(xy(ride.p), point);
    for (let i = 0; remaining > 0.002 && i < 2600; i++) {
      const { x, z } = ride.p;
      ride.tick(Math.min(1 / 60, remaining / 2), [point[0] - x, point[1] - z]);
      remaining = distance(xy(ride.p), point);
    }
    assert.ok(remaining <= 0.002, JSON.stringify({ point, p: ride.p, remaining }));
  }
}

test('transport openings stay outside shops, exterior walls and existing voids', () => {
  for (const connector of [STAIR, BELT, CAB]) {
    const [x0, z0, x1, z1] = connector.bounds;
    for (const floor of [LOWER, UPPER]) {
      assert.ok(world.nav.canStand(floor, ...(floor === LOWER ? connector.low : connector.high)));
      for (let x = x0; x <= x1; x += 0.1) for (let z = z0; z <= z1; z += 0.1) {
        assert.ok(isWalkable(world.model, floor, x, z, 0.03), `${floor} ${x},${z}`);
      }
    }
  }
});

test('the rendered upper slab has open stair, belt and elevator apertures beside supported exits', () => {
  const floor = world.model.floors.find(f => f.id === UPPER);
  const mesh = new Mesh(slabGeometry(floor.hull, [...floor.holesPoly, ...cuts[UPPER]], SLAB_T),
    new MeshBasicMaterial({ side: DoubleSide }));
  mesh.position.y = floor.y;
  mesh.updateMatrixWorld(true);
  const castDown = (x, z) => new Raycaster(new Vector3(x, world.floorY[UPPER] + 1, z),
    new Vector3(0, -1, 0)).intersectObject(mesh);
  for (const connector of [STAIR, BELT, CAB]) {
    const [x0, z0, x1, z1] = connector.bounds;
    assert.equal(castDown((x0 + x1) * 0.5, (z0 + z1) * 0.5).length, 0);
    const [hit] = castDown(...connector.high);
    assert.ok(hit && Math.abs(hit.point.y - world.floorY[UPPER]) < 1e-6);
  }
  mesh.geometry.dispose();
  mesh.material.dispose();
});

for (const mode of modes) for (const id of ['b011', 'b003']) {
  test(`7F → ${mode} → 8F ${id}, continuous from shared spawn`, () => {
    const ride = createRide(world);
    assert.deepEqual(xy(ride.p), world.spawn);
    assert.ok(ride.select(id, mode, true));
    waitFor(ride, () => ride.status.arrived === id);
    assert.equal(ride.p.floor, UPPER);
    assert.ok(distance(xy(ride.p), world.destinations.get(id).point) < 0.02);
    for (const evt of ['boarded', 'landed', 'arrived']) {
      assert.ok(ride.events.some(e => e.name === evt && e.via === mode));
    }
    assert.deepEqual(ride.events.filter(e => e.name === 'boarded').map(e => e.via), [mode]);
  });
}

test('manual stairs return and independent cabin calls work from 8F', () => {
  const ride = createRide(world);
  assert.ok(ride.select('b011', 'stairs', true));
  waitFor(ride, () => ride.status.arrived === 'b011');
  walk(ride, world.nav.path(UPPER, xy(ride.p), STAIR.high));
  const down = stairRoute(false);
  down[down.length - 1] = [STAIR.low[0] - 0.045, STAIR.low[1]];
  walk(ride, down);
  assert.equal(ride.p.floor, LOWER);

  walk(ride, world.nav.path(LOWER, xy(ride.p), CAB.low));
  assert.ok(ride.interact());
  waitFor(ride, () => ride.lift.floor === LOWER && ride.lift.phase === 'open');
  walk(ride, [CAB.centre]);
  assert.ok(ride.interact());
  waitFor(ride, () => ride.lift.floor === UPPER && ride.lift.phase === 'open');
  walk(ride, [[CAB.x, CAB.high[1] + 0.02]]);
  assert.equal(ride.p.floor, UPPER);
  walk(ride, [CAB.centre]);
  assert.ok(ride.interact());
  waitFor(ride, () => ride.lift.floor === LOWER && ride.lift.phase === 'open');
  walk(ride, [[CAB.x, CAB.low[1] + 0.02]]);
  assert.equal(ride.p.floor, LOWER);
});

test('closed hall door is solid and the opening does not allow an early ride', () => {
  const ride = createRide(world);
  walk(ride, world.nav.path(LOWER, xy(ride.p), CAB.low));
  for (let i = 0; i < 80; i++) ride.tick(1 / 60, [0, -1]);
  assert.equal(ride.p.surface, 'floor');
  assert.ok(ride.p.z > CAB.front);
  assert.ok(ride.interact());
  for (let i = 0; i < 165; i++) ride.tick(1 / 60, [0, -1]);
  assert.equal(ride.p.surface, 'floor');
});

test('cancellation while on a moving connector yields to manual on the next landing', () => {
  for (const via of ['escalator', 'lift']) {
    const ride = createRide(world);
    ride.select('b011', via, true);
    waitFor(ride, () => ride.p.surface === via && (via === 'escalator' || ride.lift.phase === 'moving'));
    ride.cancel();
    assert.ok(ride.status.drain);
    waitFor(ride, () => !ride.status.drain);
    assert.equal(ride.p.floor, UPPER);
    assert.equal(ride.p.surface, 'floor');
    assert.equal(ride.status.arrived, null);
  }
});

test('replacing the destination while waiting at a landing does not queue an old arrival', () => {
  const ride = createRide(world);
  ride.select('b011', 'lift', true);
  waitFor(ride, () => ride.lift.phase === 'moving' && ride.p.surface === 'floor');
  ride.select('b003', 'stairs', true);
  waitFor(ride, () => ride.status.arrived === 'b003');
  assert.deepEqual(ride.events.filter(e => e.name === 'arrived').map(e => e.store), ['b003']);
});

test('drop recovery, diagonal wall and middle atrium edge keep feet on supported ground', () => {
  const ride = createRide(world);
  ride.select('b011', 'stairs', true);
  waitFor(ride, () => ride.status.arrived === 'b011');
  ride.cancel();
  const beforeDrop = { ...ride.p };
  ride.tick(3, [-1, 0.23]);
  assert.ok(distance(xy(beforeDrop), xy(ride.p)) <= 0.1001);
  const store = world.destinations.get('b011');
  const p = ride.p;
  for (let i = 0; i < 90; i++) ride.tick(1 / 60, [store.look[0] - p.x, store.look[1] - p.z]);
  assert.ok(distance(xy(p), store.look) > RADIUS);
  assert.ok(world.nav.canStand(UPPER, p.x, p.z));

  for (let i = 0; i < 150; i++) ride.tick(1 / 60, [0, 1]);
  assert.ok(world.nav.canStand(UPPER, p.x, p.z));
  assert.equal(p.surface, 'floor');
  assert.equal(p.y, world.floorY[UPPER]);
});
