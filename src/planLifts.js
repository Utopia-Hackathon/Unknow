import * as THREE from 'three';
import { SLAB_T, isWalkable } from './planScene.js';
import { canWalkSegment, WALK_MARGIN } from './planWalking.js';

export function addPlanLifts(model, align, records = []) {
  if (model.liftModels) return model.liftModels.length;
  model.transportDevices ??= new Set();
  model.liftPreviews = [];
  model.liftModels = [];
  model.lifts = [];
  const landingDoors = new Map();
  let cabin = null;
  let cabinBounds = null;
  for (const record of records) {
    if (record.status !== 'model-fit' || !record.id || !record.evidence ||
        !Array.isArray(record.center) || !Array.isArray(record.landing) ||
        !Array.isArray(record.floors) || record.floors.length < 2) continue;
    const [x, z] = record.center;
    const [landingX, landingZ] = record.landing;
    const half = record.width / 2;
    const levels = record.floors.map((id) => model.floors.find((floor) => floor.id === id));
    if (![x, z, landingX, landingZ, half].every(Number.isFinite) || half <= WALK_MARGIN ||
        levels.some((floor) => !floor?.addShaftOpening) ||
        levels.some((floor) => !isWalkable(model, floor.id, x, z, half + WALK_MARGIN + 0.2) ||
          !isWalkable(model, floor.id, landingX, landingZ, WALK_MARGIN) ||
          !canWalkSegment(model, floor.id, { x: landingX, z: landingZ }, { x, z }))) continue;

    const polygon = [[x - half, z - half], [x + half, z - half],
      [x + half, z + half], [x - half, z + half]];
    const metal = new THREE.MeshStandardMaterial({ color: 0x96918a, roughness: 0.45, metalness: 0.45 });
    const doorMaterial = new THREE.MeshStandardMaterial({ color: 0x7e807d, roughness: 0.38, metalness: 0.55 });
    for (const floor of levels) {
      floor.addShaftOpening(polygon);
      const entrance = new THREE.Group();
      entrance.userData = { kind: 'plan-lift-hall', floor: floor.id, source: record.id, status: record.status };
      for (const side of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.6, 0.12), metal);
        post.position.set(x - half, floor.y + SLAB_T + 1.3, z + side * half);
        entrance.add(post);
      }
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.14, record.width + 0.12), metal);
      lintel.position.set(x - half, floor.y + SLAB_T + 2.6, z);
      entrance.add(lintel);
      const panels = [-1, 1].map((side) => {
        const panel = new THREE.Mesh(new THREE.BoxGeometry(0.07, 2.45, half - 0.025), doorMaterial);
        panel.position.set(x - half + 0.02, floor.y + SLAB_T + 1.225, z + side * record.width / 4);
        panel.userData = { kind: 'plan-lift-door-panel', floor: floor.id, side };
        entrance.add(panel);
        return panel;
      });
      landingDoors.set(floor.id, { panels, center: z, width: record.width });
      floor.group.add(entrance);
      model.liftModels.push(entrance);
    }
    if (!cabin) {
      cabin = new THREE.Group();
      cabin.position.set(x, levels[0].y + SLAB_T, z);
      cabin.userData = { kind: 'plan-lift-cabin', source: record.id, status: record.status };
      const cabinMaterial = new THREE.MeshStandardMaterial({ color: 0x646764, roughness: 0.5, metalness: 0.35 });
      const addCabinPart = (size, position) => {
        const part = new THREE.Mesh(new THREE.BoxGeometry(...size), cabinMaterial);
        part.position.set(...position);
        cabin.add(part);
      };
      addCabinPart([record.width - 0.14, 0.08, record.width - 0.14], [0, 0.04, 0]);
      addCabinPart([0.06, 2.35, record.width - 0.14], [half - 0.1, 1.175, 0]);
      for (const side of [-1, 1]) {
        addCabinPart([record.width - 0.14, 2.35, 0.06], [0, 1.175, side * (half - 0.1)]);
      }
      model.group.add(cabin);
      cabinBounds = [levels[0].y + SLAB_T, levels.at(-1).y + SLAB_T];
      model.liftCabin = cabin;
    }
    const toPlan = (floor) => ({ floor: floor.id,
      point: [landingX - (align?.[floor.id]?.dx || 0), -landingZ - (align?.[floor.id]?.dz || 0)] });
    for (let index = 0; index < levels.length - 1; index += 1) {
      for (const [from, to] of [[levels[index], levels[index + 1]], [levels[index + 1], levels[index]]]) {
        const id = `${record.id}-${from.id}-${to.id}`;
        model.transportDevices.add(id);
        model.liftPreviews.push({ id, kind: 'lift', from: toPlan(from), to: toPlan(to),
          track: [[x, from.y + SLAB_T, z], [x, to.y + SLAB_T, z]],
          status: record.status, evidence: record.evidence });
      }
    }
    model.lifts.push({
      id: record.id,
      floors: [...record.floors],
      center: { x, z },
      width: record.width,
      half,
      landing: { x: landingX, z: landingZ },
      threshold: { x: x - half, zMin: z - half, zMax: z + half },
      footprint: { xMin: x - half, xMax: x + half, zMin: z - half, zMax: z + half },
      status: record.status,
      setDoor: (floorId, openness) => model.setLiftDoor(floorId, openness),
      setCabinY: (worldY) => model.setLiftCabin(worldY),
    });
  }
  model.setLiftDoor = (floorId, openness) => {
    const door = landingDoors.get(floorId);
    if (!door || !Number.isFinite(openness)) return false;
    const amount = Math.max(0, Math.min(1, openness));
    for (const panel of door.panels) {
      panel.position.z = door.center + panel.userData.side * (door.width / 4 + amount * door.width / 2);
    }
    return true;
  };
  model.setLiftCabin = (worldY) => {
    if (!cabin || !Number.isFinite(worldY)) return false;
    cabin.position.y = Math.max(cabinBounds[0], Math.min(cabinBounds[1], worldY));
    return true;
  };
  return model.liftModels.length;
}
