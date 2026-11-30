import * as THREE from 'three';
import { createSignTexture } from './texturePipeline.js';
import { VERTICAL_CORES, DATUM, FLOOR_H, ESCALATOR_RUN, LEVELS } from './building.js';

// 垂直交通：按 building.VERTICAL_CORES 建，一根核在每层各出一段。
// 几何挂在各层的分组下，所以切层时跟着该层显示/隐藏；跨层段（扶梯斜升）只建在「本层 → 上一层」。
//
// 为什么按核而不按每层判读的 verticals：判读的扶梯位置每层略有出入，而现实中同一组扶梯
// 在各层是同一条轴线。导航（guide.js）跨层走的也是这些核，画面和路径才对得上。
//
// 拓扑级：扶梯升起方向取「背离中庭」，长度 7m 对应一个层高 4m。方向与长度未经实测。

const RISE = FLOOR_H;
const RUN = ESCALATOR_RUN;

// 扶梯：倾斜踏板 + 侧栏 + 玻璃挡板，够读出方向即可
function createEscalator() {
  const g = new THREE.Group();
  const stepMat = new THREE.MeshStandardMaterial({ color: 0xc0b9ac, roughness: 0.6, metalness: 0.35 });
  const railMat = new THREE.MeshStandardMaterial({ color: 0x5a564e, roughness: 0.5, metalness: 0.4 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x9fc4d8, transparent: true, opacity: 0.28, roughness: 0.15, metalness: 0.2,
  });
  const slope = Math.hypot(RUN, RISE);
  const angle = Math.atan2(RISE, RUN);

  // 踏面中心在 (0, RISE/2, RUN/2)：底端在本层核位，顶端在上一层
  const step = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.18, slope), stepMat);
  step.position.set(0, RISE / 2, RUN / 2);
  step.rotation.x = -angle;
  g.add(step);

  for (const sx of [-0.9, 0.9]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.16, slope), railMat);
    rail.position.set(sx, RISE / 2 + 1.0, RUN / 2);
    rail.rotation.x = -angle;
    g.add(rail);
    const glass = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.0, slope), glassMat);
    glass.position.set(sx, RISE / 2 + 0.5, RUN / 2);
    glass.rotation.x = -angle;
    g.add(glass);
  }
  g.userData = { kind: 'escalator' };
  return g;
}

// 电梯厅：带两扇门的方盒 + 楼层牌
function createElevatorBank(floorLabel) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(3.8, 3.1, 2.2),
    new THREE.MeshStandardMaterial({ color: 0x807a6e, roughness: 0.85 })
  );
  body.position.y = 1.55;
  g.add(body);

  const doorMat = new THREE.MeshStandardMaterial({
    color: 0x9aa4b5, roughness: 0.3, metalness: 0.6,
    emissive: 0x33405a, emissiveIntensity: 0.55,
  });
  for (const dx of [-0.9, 0.9]) {
    const door = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 2.2), doorMat);
    door.position.set(dx, 1.2, 1.12);
    g.add(door);
  }

  const signTex = createSignTexture({ name: '电梯厅', category: '', _floorLabel: floorLabel });
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(2.4, 0.5),
    new THREE.MeshStandardMaterial({
      map: signTex, emissiveMap: signTex, emissive: 0xffffff, emissiveIntensity: 0.7,
    })
  );
  sign.position.set(0, 2.78, 1.12);
  g.add(sign);

  g.userData = { kind: 'elevator' };
  return g;
}

/**
 * 给某一层建它的垂直交通段。group 已定位到该层楼板顶面。
 * @returns {{escalators:number, elevators:number}}
 */
export function buildLevelVerticals({ level, group, floorLabel }) {
  let escalators = 0;
  let elevators = 0;
  const idx = LEVELS.findIndex((l) => l.id === level.id);
  const upper = idx >= 0 ? LEVELS[idx + 1] || null : null;

  for (const core of VERTICAL_CORES) {
    if (!core.floors.includes(level.id)) continue;

    if (core.type === 'elevator') {
      const lift = createElevatorBank(floorLabel);
      lift.position.set(core.x, 0, core.z);
      // 朝中庭方向开门
      lift.rotation.y = Math.atan2(DATUM.atriumAxis[0] - core.x, DATUM.atriumAxis[1] - core.z);
      group.add(lift);
      elevators += 1;
      continue;
    }

    if (core.type !== 'escalator') continue;
    // 本层的落脚平台
    const landing = new THREE.Mesh(
      new THREE.BoxGeometry(2.2, 0.06, 2.2),
      new THREE.MeshStandardMaterial({ color: 0x8f8a80, roughness: 0.8 })
    );
    landing.position.set(core.x, 0.03, core.z);
    landing.userData = { kind: 'escalator-landing', coreId: core.id };
    group.add(landing);

    // 本层 → 上一层的斜升段（顶层没有）
    if (upper && core.floors.includes(upper.id)) {
      const esc = createEscalator();
      // 升起方向取 building.VERTICAL_CORES 里登记的 dir（按「全楼铺位损失最小」选定）
      const [dx, dz] = core.dir || [1, 0];
      esc.position.set(core.x, 0, core.z);
      esc.rotation.y = Math.atan2(dx, dz);
      group.add(esc);
      escalators += 1;
    }
  }
  return { escalators, elevators };
}
