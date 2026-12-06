import * as THREE from 'three';
import { SLAB_T } from './planScene.js';
import { canWalkSegment } from './planWalking.js';

export function addPlanEntrance(model, records = []) {
  if (model.demoEntrance) return model.demoEntrance;
  const record = records.find((entry) => entry.status === 'model-fit' && entry.evidence && entry.floor === 'f1');
  const floor = model.floors.find((entry) => entry.id === 'f1');
  if (!record || !floor || !Array.isArray(record.region) || record.region.length < 3 ||
      ![record.wallPoint, record.outside, record.inside].every((point) =>
        Array.isArray(point) && point.length === 2 && point.every(Number.isFinite)) ||
      !Number.isFinite(record.width) || record.width <= 1 || !Number.isFinite(record.height)) return null;

  let best = null;
  for (let index = 0; index < model.hull.length; index += 1) {
    const a = model.hull[index];
    const b = model.hull[(index + 1) % model.hull.length];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const length = Math.hypot(dx, dz);
    if (length < record.width) continue;
    const along = ((record.wallPoint[0] - a[0]) * dx + (record.wallPoint[1] - a[1]) * dz) / length;
    if (along < record.width / 2 || along > length - record.width / 2) continue;
    const x = a[0] + dx * along / length;
    const z = a[1] + dz * along / length;
    const distance = Math.hypot(record.wallPoint[0] - x, record.wallPoint[1] - z);
    if (!best || distance < best.distance) best = { index, dx: dx / length, dz: dz / length, length, along, distance };
  }
  const wall = model.shell.children.find((entry) => entry.userData.kind === 'plan-shell-wall' && entry.userData.edgeIndex === best?.index);
  if (!wall || best.distance > 0.5 || record.height >= wall.geometry.parameters.height) return null;
  const previous = floor.walkRegions || [];
  floor.walkRegions = [...previous, record.region];
  const outside = { x: record.outside[0], z: record.outside[1], y: floor.y + SLAB_T, floor: floor.id };
  const inside = { x: record.inside[0], z: record.inside[1], y: floor.y + SLAB_T, floor: floor.id };
  if (!canWalkSegment(model, floor.id, outside, inside)) {
    floor.walkRegions = previous;
    return null;
  }

  const height = wall.geometry.parameters.height;
  const thickness = wall.geometry.parameters.depth;
  const frame = new THREE.Group();
  frame.userData = { kind: 'plan-demo-entrance', status: record.status, source: record.id };
  const addPiece = (from, to, bottom, top) => {
    if (to - from < 0.001) return;
    const piece = new THREE.Mesh(new THREE.BoxGeometry(to - from, top - bottom, thickness), wall.material);
    const shift = (from + to) / 2 - best.length / 2;
    piece.position.set(wall.position.x + best.dx * shift, (bottom + top) / 2, wall.position.z + best.dz * shift);
    piece.rotation.y = wall.rotation.y;
    frame.add(piece);
  };
  const left = best.along - record.width / 2;
  const right = best.along + record.width / 2;
  addPiece(0, left, 0, height);
  addPiece(right, best.length, 0, height);
  addPiece(left, right, record.height, height);
  model.shell.remove(wall);
  wall.geometry.dispose();
  model.shell.add(frame);

  const shape = new THREE.Shape();
  record.region.forEach(([x, z], index) => (index === 0 ? shape.moveTo(x, -z) : shape.lineTo(x, -z)));
  shape.closePath();
  const geometry = new THREE.ShapeGeometry(shape);
  geometry.rotateX(-Math.PI / 2);
  const apron = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: 0xb4b9c3, roughness: 0.95, side: THREE.DoubleSide }));
  apron.position.y = floor.y + SLAB_T + 0.006;
  apron.userData = { kind: 'plan-entrance-apron', source: record.id };
  floor.group.add(apron);
  model.demoEntrance = { id: record.id, name: record.name, status: record.status, evidence: record.evidence, outside, inside };
  return model.demoEntrance;
}
