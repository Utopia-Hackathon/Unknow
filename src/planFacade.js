import * as THREE from 'three';
import { addBoxes } from './planMesh.js';

function edgeBox(a, b, y, height, depth, offset, start = 0, end = 1, overhang = 0) {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const length = Math.hypot(dx, dz);
  const t = (start + end) / 2;
  // 轮廓逆时针，右法线朝外。从同一轮廓推导玻璃、分格与翼片的位置。
  return {
    center: [a[0] + dx * t + dz / length * offset, y, a[1] + dz * t - dx / length * offset],
    size: [length * (end - start) + overhang, height, depth],
    angle: Math.atan2(-dz, dx),
  };
}

/** 裙房外皮。上部沿用浅色墙体，玻璃是日光下的外观近似。 */
export function buildPodiumFacade(hull, levels, floorHeight) {
  const group = new THREE.Group();
  group.userData.kind = 'plan-facade-podium';
  const bases = [];
  const panes = [];
  const ribs = [];
  const ribbons = [];
  const lowHeight = Math.min(2, levels) * floorHeight;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i];
    const b = hull[(i + 1) % hull.length];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length < 1e-6) continue;
    bases.push(edgeBox(a, b, lowHeight / 2, lowHeight, 0.16, 0.09, 0, 1, 0.03));
    const columns = Math.max(1, Math.round(length / 1.92));
    const gap = Math.min(0.045 / length, 0.24 / columns);
    for (let col = 0; col < columns; col++) {
      for (let row = 0; row < Math.min(levels, 2) * 2; row++) {
        const pitch = floorHeight / 2;
        panes.push(edgeBox(a, b, (row + 0.5) * pitch, pitch - 0.13, 0.08, 0.18,
          col / columns + gap, (col + 1) / columns - gap));
      }
    }
    for (let level = 1; level < levels; level++) {
      const lower = level < 2;
      const trim = lower ? ribs : ribbons;
      const height = lower ? 0.2 : 0.44;
      const depth = lower ? 0.22 : 0.43;
      trim.push(edgeBox(a, b, level * floorHeight - height / 2, height, depth, 0.15, 0, 1, 0.09));
    }
    ribbons.push(edgeBox(a, b, levels * floorHeight - 0.12, 0.24, 0.27, 0.11, 0, 1, 0.06));
  }
  addBoxes(group, 'plan-facade-low-frame', new THREE.MeshStandardMaterial({
    color: 0x38464d, roughness: 0.62,
  }), bases);
  addBoxes(group, 'plan-facade-low-glass', new THREE.MeshStandardMaterial({
    color: 0x639399, roughness: 0.32, metalness: 0.08,
  }), panes);
  addBoxes(group, 'plan-facade-low-spandrel', new THREE.MeshStandardMaterial({
    color: 0x839392, roughness: 0.69,
  }), ribs);
  addBoxes(group, 'plan-facade-stone-fin', new THREE.MeshStandardMaterial({
    color: 0xf0eee6, roughness: 0.75,
  }), ribbons);
  return group;
}

/** 塔楼幕墙只给定节距，不据此推断实楼层数。与塔楼共用显隐和高度上限。 */
export function addTowerFacade(massing, towers, podiumHeight) {
  const mullions = [];
  const transoms = [];
  for (const { x0, x1, z0, z1, height } of towers) {
    const visibleHeight = height - podiumHeight - 0.7;
    if (visibleHeight <= 0) continue;
    const outline = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
    for (let side = 0; side < outline.length; side++) {
      const a = outline[side];
      const b = outline[(side + 1) % outline.length];
      const width = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (!width) continue;
      const columns = Math.max(1, Math.round(width / 1.62));
      const rows = Math.max(1, Math.round(visibleHeight / 2.95));
      for (let col = 0; col < columns; col++) {
        mullions.push(edgeBox(a, b, podiumHeight + visibleHeight / 2, visibleHeight, 0.11, 0.048,
          col / columns, col / columns, col === 0 ? 0.22 : 0.075));
      }
      for (let row = 1; row < rows; row++) {
        transoms.push(edgeBox(a, b, podiumHeight + row / rows * visibleHeight,
          row % 4 === 0 ? 0.18 : 0.09, 0.11, 0.071, 0, 1, 0.13));
      }
    }
  }
  addBoxes(massing, 'plan-facade-tower-mullion', new THREE.MeshStandardMaterial({
    color: 0x9aabb4, roughness: 0.55,
  }), mullions);
  addBoxes(massing, 'plan-facade-tower-transom', new THREE.MeshStandardMaterial({
    color: 0x445d6e, roughness: 0.53,
  }), transoms);
}
