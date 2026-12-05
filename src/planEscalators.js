import * as THREE from 'three';
import { doorToWorld } from './planNavigation.js';
import { SLAB_T, isWalkable } from './planScene.js';
import { clearVerticalTrack } from './planTransport.js';
import { WALK_MARGIN } from './planWalking.js';

function vector(point) {
  return new THREE.Vector3(point.x, point.y, point.z);
}

function rail(group, start, end, width, height, material) {
  const a = vector(start);
  const b = vector(end);
  const direction = b.clone().sub(a);
  const across = new THREE.Vector3(-direction.z, 0, direction.x).normalize();
  const up = new THREE.Vector3().crossVectors(direction, across).normalize();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, direction.length()), material);
  mesh.position.copy(a).lerp(b, 0.5);
  mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(across, up, direction.normalize()));
  group.add(mesh);
}

function makeStairs(group, a, b, yaw, width, material) {
  const horizontal = Math.hypot(b.x - a.x, b.z - a.z);
  const count = Math.ceil((b.y - a.y) / 0.16);
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(width, 0.23, horizontal / count + 0.012), material, count);
  const step = new THREE.Object3D();
  step.rotation.y = yaw;
  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count;
    step.position.copy(vector(a)).lerp(vector(b), t);
    step.position.y -= 0.115;
    step.updateMatrix();
    mesh.setMatrixAt(i, step.matrix);
  }
  group.add(mesh);
}

function addPair(model, align, record) {
  const stop = ({ floor, point }) => {
    const level = model.floors.find(({ id }) => id === floor);
    const coords = doorToWorld(point, align?.[floor]);
    return level && coords ? { x: coords[0], y: level.y + SLAB_T, z: coords[1], floor } : null;
  };
  const from = stop(record.lower.approach);
  const start = stop(record.lower.belt);
  const end = stop(record.upper.belt);
  const to = stop(record.upper.approach);
  if (![from, start, end, to].every(Boolean)) return;
  const length = Math.hypot(end.x - start.x, end.z - start.z);
  const width = record.width ?? 2.5;
  const laneOffset = width / 4;
  if (!length || end.y <= start.y || !Number.isFinite(width) || width < 2.1) return;
  const dx = (end.x - start.x) / length;
  const dz = (end.z - start.z) / length;
  const offset = (p, n, height = 0) => ({ ...p, x: p.x - dz * n, z: p.z + dx * n, y: p.y + height });
  // Leave space for both lanes, the outer glass and the sides of the landing decks.
  for (const [n, margin] of [
    [-width / 2, 0.05], [-laneOffset, WALK_MARGIN],
    [laneOffset, WALK_MARGIN], [width / 2, 0.05],
  ]) {
    const points = [from, start, end, to].map((point) => offset(point, n));
    if (![points[0], points[3]].every((p) => isWalkable(model, p.floor, p.x, p.z, margin))) return;
    if (!points.slice(1).every((p, i) => clearVerticalTrack(model, points[i], p, margin))) return;
  }

  const group = new THREE.Group();
  group.userData = { kind: 'plan-escalator-pair', floors: [from.floor, to.floor] };
  const steel = new THREE.MeshStandardMaterial({ color: 0x7d8388, roughness: 0.34, metalness: 0.65 });
  const tread = new THREE.MeshStandardMaterial({ color: 0x34383c, roughness: 0.8 });
  const handrail = new THREE.MeshStandardMaterial({ color: 0x222428, roughness: 0.54 });
  const glass = new THREE.MeshStandardMaterial({
    color: 0xb3ced4, roughness: 0.16, transparent: true, opacity: 0.25, depthWrite: false,
  });
  const path = [from, start, end, to];
  const yaw = Math.atan2(dx, dz);
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1];
    const b = path[i];
    const sloped = i === 2;
    rail(group, offset(a, 0, sloped ? -0.25 : -0.09), offset(b, 0, sloped ? -0.25 : -0.09),
      width, sloped ? 0.28 : 0.17, steel);
    // Leave the open ends of the belt clear for passengers.
    for (const n of [-width / 2, 0, width / 2]) {
      rail(group, offset(a, n, 0.46), offset(b, n, 0.46), 0.035, 0.83, glass);
      rail(group, offset(a, n, 0.91), offset(b, n, 0.91), 0.075, 0.08, handrail);
    }
  }

  const toPlatform = (p) => ({
    floor: p.floor, point: [p.x - (align?.[p.floor]?.dx || 0), -p.z - (align?.[p.floor]?.dz || 0)],
  });
  const trackPoint = (p) => [p.x, p.y, p.z];
  for (const [direction, n] of [['up', -laneOffset], ['down', laneOffset]]) {
    const lane = path.map((point) => offset(point, n));
    makeStairs(group, lane[1], lane[2], yaw, width / 2 - 0.13, tread);
    const [a, b, c, d] = direction === 'up' ? lane : lane.reverse();
    const id = `${record.id}-${direction}`;
    model.transportDevices.add(id);
    model.escalatorPreviews.push({
      id, kind: 'escalator', from: toPlatform(a), to: toPlatform(d),
      track: [trackPoint(b), trackPoint(c)],
    });
  }
  model.group.add(group);
  model.floors.find(({ id }) => id === to.floor)?.setLandingOpening?.({ from: end, to, width: width + 0.12 });
  return group;
}

export function addPlanEscalators(model, align, records) {
  model.transportDevices ??= new Set();
  model.escalatorPreviews = [];
  model.escalatorMeshes = records.map((record) => addPair(model, align, record)).filter(Boolean);
}
