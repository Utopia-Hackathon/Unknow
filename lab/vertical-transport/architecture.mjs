import * as THREE from 'three';
import { LOWER, UPPER, STAIR, BELT, CAB, cuts, clamp } from './layout.mjs';

const palette = {
  plaster: [0xe6e5d9, 0.86, 0],
  tile: [0xbfc8c4, 0.70, 0.04],
  trim: [0xdbca9d, 0.47, 0.46],
  edge: [0x3a5356, 0.56, 0.36],
  metal: [0x86979a, 0.46, 0.48],
  tread: [0x5a6e72, 0.67, 0.35],
  side: [0x234a50, 0.48, 0.22],
  store: [0x9da9a1, 0.90, 0.03],
  dark: [0x142b33, 0.83, 0.12],
};

function makeMaterials() {
  const mat = Object.fromEntries(Object.entries(palette).map(([key, [color, roughness, metalness]]) =>
    [key, new THREE.MeshStandardMaterial({ color, roughness, metalness })]));
  mat.light = new THREE.MeshBasicMaterial({ color: 0xffedbd });
  mat.route = new THREE.MeshBasicMaterial({ color: 0xffc048 });
  mat.glass = new THREE.MeshStandardMaterial({
    color: 0x83b7af, roughness: 0.25, transparent: true, opacity: 0.33, depthWrite: false,
  });
  return mat;
}

const boxGeo = new THREE.BoxGeometry(1, 1, 1);
function box(group, mat, x, y, z, w, h, d) {
  const mesh = new THREE.Mesh(boxGeo, mat);
  mesh.scale.set(w, h, d);
  mesh.position.set(x, y, z);
  group.add(mesh);
  return mesh;
}

function beam(group, mat, a, b, w, d = w) {
  const head = new THREE.Vector3(...a), tail = new THREE.Vector3(...b);
  const dir = tail.clone().sub(head);
  const mesh = box(group, mat, ...(head.add(tail).multiplyScalar(0.5).toArray()), w, dir.length(), d);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return mesh;
}

function polyPath(path, points, reversed = false) {
  const ring = reversed ? [...points].reverse() : points;
  ring.forEach(([x, z], i) => i ? path.lineTo(x, -z) : path.moveTo(x, -z));
  path.closePath();
  return path;
}

export function slabGeometry(poly, holes, depth) {
  const shape = polyPath(new THREE.Shape(), poly);
  shape.holes = holes.map(h => polyPath(new THREE.Path(), h, true));
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  geo.rotateX(-Math.PI / 2);
  return geo;
}

function sign(group, text, sub, { x, y, z, angle = 0, width = 1.7 }) {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 192;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#15343b';
  ctx.fillRect(0, 0, 640, 192);
  ctx.fillStyle = '#e6b96e';
  ctx.fillRect(0, 0, 12, 192);
  ctx.fillStyle = '#fbf6e7';
  ctx.font = 'bold 68px "Microsoft YaHei", sans-serif';
  ctx.fillText(text, 38, 94);
  ctx.fillStyle = '#c4d3cc';
  ctx.font = '29px "Microsoft YaHei", sans-serif';
  ctx.fillText(sub, 40, 152);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide });
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(width, width * 0.3), material);
  plate.position.set(x, y, z);
  plate.rotation.y = angle;
  group.add(plate);
  return plate;
}

function guard(group, mat, a, b, glass = true) {
  const length = Math.hypot(b[0] - a[0], b[2] - a[2]);
  const pieces = Math.max(1, Math.ceil(length / 1.3));
  for (let i = 0; i <= pieces; i++) {
    const t = i / pieces;
    const point = a.map((v, j) => v + (b[j] - v) * t);
    box(group, mat.edge, point[0], point[1] + 0.54, point[2], 0.055, 1.08, 0.055);
  }
  beam(group, mat.trim, [a[0], a[1] + 1.09, a[2]], [b[0], b[1] + 1.09, b[2]], 0.064);
  for (const h of glass ? [0.32, 0.58, 0.84] : [0.25, 0.57, 0.88]) {
    beam(group, glass ? mat.glass : mat.edge, [a[0], a[1] + h, a[2]], [b[0], b[1] + h, b[2]],
      glass ? 0.22 : 0.045, 0.034);
  }
}

function makeStairs(group, mat, floorY) {
  const base = floorY[LOWER], top = floorY[UPPER], mid = (base + top) / 2;
  const { low, high, bounds, rampStart, rampEnd, turn, lanes } = STAIR;
  const run = rampEnd - rampStart;
  const width = 1.44;
  const count = 12;
  const treadDepth = run / count;
  for (let lane = 0; lane < 2; lane++) {
    const up = lane === 0, y0 = up ? base : mid, y1 = up ? mid : top;
    const z = lanes[lane];
    for (let i = 0; i < count; i++) {
      const y = y0 + (y1 - y0) * (i + 1) / count;
      const x = up ? rampStart + (i + 0.5) * treadDepth : rampEnd - (i + 0.5) * treadDepth;
      box(group, mat.tread, x, y - 0.096, z, treadDepth + 0.013, 0.192, width);
      box(group, mat.trim, x + (up ? -1 : 1) * (treadDepth - 0.022) / 2, y + 0.001, z,
        0.026, 0.007, width - 0.085);
    }
    for (const side of [-1, 1]) {
      const railZ = z + side * 0.73;
      const a = [rampStart, up ? base : top, railZ];
      const b = [rampEnd, mid, railZ];
      guard(group, mat, a, b, false);
      beam(group, mat.side, [a[0], a[1] - 0.15, railZ], [b[0], b[1] - 0.15, railZ], 0.19, 0.13);
      guard(group, mat, [bounds[0], a[1], railZ], a, false);
    }
    const joinWidth = rampStart - bounds[0] + 0.125;
    box(group, mat.tile, rampStart - joinWidth / 2, (up ? base : top) - 0.07, z, joinWidth, 0.14, width);
  }
  const landingLength = bounds[2] - rampEnd;
  box(group, mat.tile, rampEnd + landingLength / 2, mid - 0.085, (lanes[0] + lanes[1]) / 2,
    landingLength, 0.17, bounds[3] - bounds[1] - 0.08);
  guard(group, mat, [bounds[2], mid, bounds[1] + 0.025], [bounds[2], mid, bounds[3] - 0.025]);
  guard(group, mat, [rampEnd, mid, lanes[0] - 0.73], [bounds[2], mid, lanes[0] - 0.73]);
  guard(group, mat, [rampEnd, mid, lanes[1] + 0.73], [bounds[2], mid, lanes[1] + 0.73]);
  for (const z of [bounds[1], bounds[3]]) guard(group, mat, [bounds[0], top, z], [bounds[2], top, z]);
  guard(group, mat, [bounds[2], top, bounds[1]], [bounds[2], top, bounds[3]]);
  guard(group, mat, [bounds[0], top, bounds[1]], [bounds[0], top, high[1] - 0.73]);
  sign(group, '楼梯 ↑', '7F → 8F', { x: 6.46, y: base + 2.62, z: low[1], angle: -Math.PI / 2 });
}

function makeEscalator(group, mat, floorY) {
  const base = floorY[LOWER], top = floorY[UPPER];
  const { bounds, x, bottom, top: crest } = BELT;
  const slope = z => base + (top - base) * clamp((z - bottom) / (crest - bottom), 0, 1);
  for (const side of [-1, 1]) {
    const rail = x + side * 0.79;
    const points = [bounds[1], bottom, crest, bounds[3]].map(z => [rail, slope(z), z]);
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i];
      beam(group, mat.side, [a[0], a[1] - 0.16, a[2]], [b[0], b[1] - 0.16, b[2]], 0.27, 0.21);
      guard(group, mat, a, b);
    }
    guard(group, mat, [x + side * 1.12, top, bounds[1]], [x + side * 1.12, top, bounds[3]]);
  }
  guard(group, mat, [bounds[0], top, bounds[1]], [bounds[2], top, bounds[1]]);
  for (const [z, y] of [[bounds[1] + 0.47, base], [bounds[3] - 0.47, top]]) {
    box(group, mat.metal, x, y - 0.065, z, 1.53, 0.13, 0.97);
    box(group, mat.trim, x, y + 0.005, z + 0.26, 1.46, 0.007, 0.045);
  }
  const steps = 29, beltLength = crest - bottom + 0.52;
  const treads = new THREE.InstancedMesh(boxGeo, mat.tread, steps);
  const noses = new THREE.InstancedMesh(boxGeo, mat.trim, steps);
  treads.frustumCulled = noses.frustumCulled = false;
  group.add(treads, noses);
  const tmp = new THREE.Object3D();
  sign(group, '扶梯 ↑', '上行 · 8F', { x, y: base + 2.73, z: bounds[1] + 0.02, angle: Math.PI });
  return time => {
    for (let i = 0; i < steps; i++) {
      const z = bottom - 0.26 + ((i / steps * beltLength + time * BELT.speed) % beltLength);
      tmp.position.set(x, slope(z) - 0.088, z);
      tmp.scale.set(1.43, 0.176, beltLength / steps + 0.012);
      tmp.updateMatrix();
      treads.setMatrixAt(i, tmp.matrix);
      tmp.position.y += 0.09;
      tmp.position.z -= 0.092;
      tmp.scale.set(1.40, 0.007, 0.018);
      tmp.updateMatrix();
      noses.setMatrixAt(i, tmp.matrix);
    }
    treads.instanceMatrix.needsUpdate = noses.instanceMatrix.needsUpdate = true;
  };
}

function doors(group, mat, y, z, thickness) {
  const width = CAB.doorWidth / 2;
  const panels = [-1, 1].map(side => box(group, mat.metal, CAB.x + side * width / 2, y + 1.1, z,
    width - 0.014, 2.2, thickness));
  const seal = box(group, mat.dark, CAB.x, y + 1.1, z, 0.022, 2.2, thickness * 0.75);
  return openness => {
    for (const [i, panel] of panels.entries()) panel.position.x = CAB.x + (i ? 1 : -1) * (width / 2 + width * openness);
    seal.visible = openness < 0.002;
  };
}

function makeElevator(group, mat, floorY) {
  const base = floorY[LOWER], top = floorY[UPPER];
  const [x0, z0, x1, z1] = CAB.bounds;
  const h = top - base + 2.65, centerY = base + h / 2;
  const span = x1 - x0;
  const depth = z1 - z0;
  for (const x of [x0 + 0.06, x1 - 0.06]) {
    box(group, mat.glass, x, centerY, CAB.z, 0.115, h, depth);
    for (const z of [z0, z1]) box(group, mat.edge, x, centerY, z, 0.12, h, 0.12);
  }
  box(group, mat.dark, CAB.x, centerY, z0, span, h, 0.14);
  const stops = [[LOWER, base], [UPPER, top]].map(([floor, level]) => {
    const jamb = (span - CAB.doorWidth) / 2;
    for (const side of [-1, 1]) {
      box(group, mat.side, CAB.x + side * (CAB.doorWidth + jamb) / 2, level + 1.14, z1,
        jamb, 2.28, 0.22);
    }
    box(group, mat.edge, CAB.x, level + 2.36, z1, span, 0.20, 0.24);
    box(group, mat.trim, CAB.x, level - 0.035, z1 + 0.075, CAB.doorWidth, 0.070, 0.31);
    box(group, mat.light, x1 - 0.36, level + 1.06, z1 + 0.13, 0.087, 0.15, 0.026);
    sign(group, '直梯', floor.toUpperCase() + ' · 呼梯 E', { x: CAB.x, y: level + 2.68, z: z1 + 0.135 });
    return [floor, doors(group, mat, level, z1 - 0.03, 0.085)];
  });
  const cabin = new THREE.Group();
  group.add(cabin);
  box(cabin, mat.tile, CAB.x, -0.064, CAB.z + 0.045, 2.22, 0.128, 2.34);
  box(cabin, mat.side, CAB.x, 1.16, CAB.rear + 0.13, 2.20, 2.32, 0.10);
  for (const side of [-1, 1]) {
    const x = CAB.x + side * 1.08;
    box(cabin, mat.plaster, x, 1.17, CAB.z + 0.025, 0.10, 2.34, 2.22);
    box(cabin, mat.trim, x - side * 0.075, 0.88, CAB.z + 0.10, 0.09, 0.059, 1.72);
    box(cabin, mat.side, CAB.x + side * 0.855, 1.17, CAB.front - 0.235, 0.446, 2.34, 0.10);
  }
  box(cabin, mat.side, CAB.x, 2.28, CAB.front - 0.235, CAB.doorWidth, 0.16, 0.10);
  box(cabin, mat.plaster, CAB.x, 2.37, CAB.z, 2.23, 0.14, 2.35);
  box(cabin, mat.light, CAB.x, 2.289, CAB.z, 1.69, 0.022, 1.52);
  box(cabin, mat.edge, CAB.x + 0.80, 1.36, CAB.front - 0.299, 0.19, 0.48, 0.025);
  for (const y of [1.29, 1.44]) {
    box(cabin, mat.light, CAB.x + 0.80, y, CAB.front - 0.32, 0.044, 0.043, 0.019);
  }
  const carDisplay = [[LOWER, '7F'], [UPPER, '8F']].map(([floor, number]) => [floor, sign(cabin, number, '目的楼层',
    { x: CAB.x, y: 2.09, z: CAB.front - 0.291, angle: Math.PI, width: 1.03 })]);
  const inner = doors(cabin, mat, 0, CAB.front - 0.17, 0.052);
  return lift => {
    cabin.position.y = lift.y;
    inner(lift.openness);
    for (const [floor, display] of carDisplay) display.visible = floor === lift.target;
    for (const [floor, show] of stops) show(lift.floor === floor ? lift.openness : 0);
  };
}

export function buildArchitecture(scene, model, floorY, destinations) {
  const mat = makeMaterials();
  const transport = new THREE.Group();
  const arrows = new THREE.Group();
  scene.add(transport, arrows);
  for (const part of model.floors) {
    scene.add(part.group);
    part.group.visible = true;
    part.ceiling.visible = false;
    if (part.overhead) part.overhead.visible = true;
    for (const mesh of part.group.children) {
      if (mesh.userData.kind === 'plan-shop') mesh.material = mat.store;
      if (mesh.userData.kind === 'plan-ledge') mesh.visible = false;
      if (mesh.userData.kind === 'plan-slab') {
        mesh.geometry.dispose();
        mesh.geometry = slabGeometry(part.hull, [...part.holesPoly, ...cuts[part.id]], 0.3);
        mesh.material = mat.tile;
      }
    }
  }
  const overviewMat = new THREE.MeshBasicMaterial({ color: 0x123339, side: THREE.DoubleSide });
  const tray = new THREE.Mesh(new THREE.PlaneGeometry(300, 300), overviewMat);
  tray.rotation.x = -Math.PI / 2;
  tray.position.y = floorY[LOWER] - 1.0;
  scene.add(tray);
  makeStairs(transport, mat, floorY);
  const updateEscalator = makeEscalator(transport, mat, floorY);
  const updateLift = makeElevator(transport, mat, floorY);
  for (const [id, goal] of destinations) {
    const marker = new THREE.Mesh(new THREE.RingGeometry(0.40, 0.46, 40), mat.route);
    marker.rotation.x = -Math.PI / 2;
    marker.position.set(goal.point[0], floorY[UPPER] + 0.014, goal.point[1]);
    marker.visible = false;
    marker.userData.store = id;
    transport.add(marker);
  }
  function drawRoute(steps, target) {
    for (const child of [...arrows.children]) arrows.remove(child);
    for (const marker of transport.children) {
      if (marker.userData.store) marker.visible = marker.userData.store === target && steps.length > 0;
    }
    for (const { points, floor, kind } of steps) {
      if (kind === 'escalator') {
        beam(arrows, mat.route, [BELT.x, floorY[LOWER] + 0.15, BELT.bottom],
          [BELT.x, floorY[UPPER] + 0.15, BELT.top], 0.074);
      }
      if (kind === 'stairs') {
        const { low, high, rampStart, rampEnd, turn, lanes } = STAIR;
        const y0 = floorY[LOWER] + 0.145, y1 = floorY[UPPER] + 0.145, ym = (y0 + y1) / 2;
        const points3 = [[low[0], y0, low[1]], [rampStart, y0, lanes[0]], [rampEnd, ym, lanes[0]],
          [turn, ym, lanes[0]], [turn, ym, lanes[1]], [rampEnd, ym, lanes[1]],
          [rampStart, y1, lanes[1]], [high[0], y1, high[1]]];
        for (let i = 1; i < points3.length; i++) beam(arrows, mat.route, points3[i - 1], points3[i], 0.071);
      }
      if (!points) continue;
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i];
        if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.015) continue;
        const y = floorY[floor] + 0.035;
        box(arrows, mat.route, (a[0] + b[0]) / 2, y, (a[1] + b[1]) / 2,
          0.12, 0.017, Math.hypot(b[0] - a[0], b[1] - a[1]))
          .rotation.y = Math.atan2(b[0] - a[0], b[1] - a[1]);
      }
    }
  }
  return { updateEscalator, updateLift, drawRoute };
}
