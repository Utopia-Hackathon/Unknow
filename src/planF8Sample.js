import * as THREE from 'three';
import names from '../data/plans/f8/names.json' with { type: 'json' };
import { addBoxes } from './planMesh.js';
import { createSignTexture } from './texturePipeline.js';

const PHOTO_SOURCES = {
  b011: 'field-1129/s02-taier.webp',
  b004: 'field-1129/s03-manyu.webp',
  b010: 'field-1129/s05-panggeliang.webp',
};
const PHOTOS = typeof __PLAN_STOREFRONT_PHOTOS__ === 'undefined' ? {} : __PLAN_STOREFRONT_PHOTOS__;

// 12-02 标注平面：w001 南边经西南转角，门面为选定轮廓，实际门洞待核。
// 采用源图顶点定位。将来 #141 重描时，旧锚点消失就不放这组构件。
const ATRIUM = { id: 'w001', from: [2.302, -13.263], to: [14.125, -11.045] };
const FRONTAGES = [
  { id: 'b011', from: [3.943, -4.397], to: [3.12, -6.939] },
  { id: 'b003', from: [12.238, -6.122], to: [12.154, -3.736] },
  { id: 'b004', from: [13.756, -30.962], to: [11.868, -31.292] },
  { id: 'b010', from: [-25.417, 13.879], to: [-26.072, 13.879] },
];

function edgeOf(a, b) {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const dx = (b[0] - a[0]) / length;
  const dz = (b[1] - a[1]) / length;
  return {
    length,
    angle: Math.atan2(-dz, dx),
    point(t, offset = 0) { return [a[0] + dx * t + dz * offset, a[1] + dz * t - dx * offset]; },
  };
}

function along(edge, t, y, size, offset = 0) {
  const [x, z] = edge.point(t, offset);
  return { center: [x, y, z], size, angle: edge.angle };
}

function indexOf(poly, point) {
  return poly.findIndex(([x, y]) => x === point[0] && y === point[1]);
}

function walkableEdge(block, toWorld, canWalk) {
  const candidates = [];
  for (let i = 0; i < block.outer.length; i += 1) {
    const a = block.outer[i];
    const b = block.outer[(i + 1) % block.outer.length];
    const wa = toWorld(a);
    const wb = toWorld(b);
    for (const [from, to] of [[wa, wb], [wb, wa]]) {
      const edge = edgeOf(from, to);
      if (edge.length < 0.9) continue;
      if (!canWalk(...edge.point(edge.length / 2, 0.45), 0.18)) continue;
      candidates.push(edge);
    }
  }
  candidates.sort((a, b) => b.length - a.length);
  return candidates[0] || null;
}

function railingSpans(a, b, opening) {
  if (!opening) return [[a, b]];
  const { from, to, width } = opening;
  const length = Math.hypot(to.x - from.x, to.z - from.z);
  const dx = (to.x - from.x) / length;
  const dz = (to.z - from.z) / length;
  const local = ([x, z]) => [
    (x - from.x) * dx + (z - from.z) * dz,
    -(x - from.x) * dz + (z - from.z) * dx,
  ];
  const start = local(a);
  const end = local(b);
  let lo = 0;
  let hi = 1;
  for (const [axis, min, max] of [[0, -0.12, length + 0.12], [1, -width / 2, width / 2]]) {
    const delta = end[axis] - start[axis];
    if (Math.abs(delta) < 1e-6) {
      if (start[axis] < min || start[axis] > max) return [[a, b]];
      continue;
    }
    const t0 = (min - start[axis]) / delta;
    const t1 = (max - start[axis]) / delta;
    lo = Math.max(lo, Math.min(t0, t1));
    hi = Math.min(hi, Math.max(t0, t1));
    if (hi <= lo) return [[a, b]];
  }
  const at = (t) => a.map((value, i) => value + (b[i] - value) * t);
  return [[a, at(lo)], [at(hi), b]].filter(([startPoint, endPoint]) =>
    Math.hypot(endPoint[0] - startPoint[0], endPoint[1] - startPoint[1]) > 0.08);
}

function addRailing(group, outline, ground, openings = []) {
  const frames = [];
  const glazing = [];
  const railHeight = 1.1;
  let spans = outline.slice(1).map((b, i) => [outline[i], b]);
  for (const opening of openings) spans = spans.flatMap(([a, b]) => railingSpans(a, b, opening));
  for (const [a, b] of spans) {
    const edge = edgeOf(a, b);
    const fields = Math.max(1, Math.ceil(edge.length / 1.35));
    const width = edge.length / fields;
    for (let field = 0; field < fields; field++) {
      frames.push(along(edge, width * field, ground + 0.54, [0.055, 1.08, 0.07]));
      glazing.push(along(edge, width * (field + 0.5), ground + 0.55, [width - 0.06, 0.88, 0.025]));
    }
    frames.push(along(edge, edge.length, ground + 0.54, [0.055, 1.08, 0.07]));
    frames.push(along(edge, edge.length / 2, ground + railHeight, [edge.length + 0.025, 0.055, 0.08]));
  }
  addBoxes(group, 'plan-f8-railing-frame', new THREE.MeshStandardMaterial({
    color: 0x4b4d4e, roughness: 0.53,
  }), frames);
  addBoxes(group, 'plan-f8-railing-glass', new THREE.MeshStandardMaterial({
    color: 0xaad8d8, transparent: true, opacity: 0.28, depthWrite: false, roughness: 0.32,
  }), glazing);
}

function inWalkway(canWalk, { center: [x, , z], size: [w, , d], angle }) {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return [-1, 0, 1].every((a) => [-1, 0, 1].every((b) => {
    const u = a * w / 2;
    const v = b * d / 2;
    return canWalk(x + u * cos + v * sin, z - u * sin + v * cos, 0.12);
  }));
}

function addWalkway(group, overhead, ground, ceilingY, toWorld, canWalk) {
  const tiles = [];
  // 以平面坐标铺格，随本层校准平移；接近中庭或店铺的瓷砖由可行走边界裁掉。
  for (let x = 1.5; x < 13; x += 0.75) {
    for (let z = 4; z < 14; z += 0.75) {
      const [wx, wz] = toWorld([x, -z]);
      const box = { center: [wx, ground, wz], size: [0.735, 0.022, 0.735], angle: 0 };
      if (inWalkway(canWalk, box)) tiles.push(box);
    }
  }
  addBoxes(group, 'plan-f8-floor-tiles', new THREE.MeshStandardMaterial({
    color: 0xd3c5ad, roughness: 0.56,
  }), tiles);
  const soffits = [];
  const lights = [];
  const spine = [[2, -13], [2, -10.25], [3.28, -7.85], [4.6, -6.15], [11.9, -6.15]].map(toWorld);
  for (let i = 1; i < spine.length; i++) {
    const edge = edgeOf(spine[i - 1], spine[i]);
    const header = along(edge, edge.length / 2, ceilingY - 0.18, [edge.length - 0.07, 0.24, 0.51]);
    if (!inWalkway(canWalk, header)) continue;
    soffits.push(header);
    lights.push(along(edge, edge.length / 2, ceilingY - 0.31, [edge.length - 0.25, 0.03, 0.055]));
  }
  addBoxes(overhead, 'plan-f8-soffit', new THREE.MeshStandardMaterial({
    color: 0xb9946d, roughness: 0.68,
  }), soffits);
  addBoxes(overhead, 'plan-f8-light-strip', new THREE.MeshBasicMaterial({ color: 0xffe8c4 }), lights);
}

function addFrontages(group, blocks, ground, toWorld, canWalk) {
  const frames = [];
  const infills = [];
  const drawings = [];
  const covered = new Set();

  for (const { id, from, to } of FRONTAGES) {
    const block = blocks.find((item) => item.id === id && item.kind === 'unit');
    if (!block) continue;

    let edge = null;
    const start = indexOf(block.outer, from);
    if (start >= 0 && indexOf(block.outer, to) === (start + 1) % block.outer.length) {
      edge = edgeOf(toWorld(from), toWorld(to));
      if (!canWalk(...edge.point(edge.length / 2, 0.45), 0.18)) {
        edge = edgeOf(toWorld(to), toWorld(from));
      }
      if (!canWalk(...edge.point(edge.length / 2, 0.45), 0.18)) edge = null;
    }

    // 模型候选门点附近可能没有走廊；改找这间铺位朝向公共走廊的最长边，
    // 不穿过店铺把照片贴到背面。
    if (!edge) edge = walkableEdge(block, toWorld, canWalk);
    if (!edge) continue;

    drawings.push({ id, edge });
    covered.add(id);
  }

  // 8F 店铺名称相对完整。没有现场门头照片的已命名店铺也生成文字门面，
  // 让楼层呈现为商场走廊，而不是裸露体块。
  for (const [id, data] of Object.entries(names.blocks)) {
    if (!data.name || data.kind !== 'shop' || covered.has(id)) continue;
    const block = blocks.find((item) => item.id === id && item.kind === 'unit');
    if (!block) continue;
    const edge = walkableEdge(block, toWorld, canWalk);
    if (!edge) continue;
    drawings.push({ id, edge });
    covered.add(id);
  }

  for (const { id, edge } of drawings) {
    const { length } = edge;
    // 预览机位从门面沿走廊一侧退开，逐点检查可站性；给导览使用，不改变碰撞或路径终点。
    let view = null;
    for (let distance = 0.8; distance <= 5.001; distance += 0.2) {
      const [x, z] = edge.point(length / 2, distance);
      if (!canWalk(x, z, 0.35)) break;
      const [lookX, lookZ] = edge.point(length / 2, 0.12);
      view = { x, z, lookAt: { x: lookX, y: ground + 1.35, z: lookZ } };
    }
    if (view) group.userData.frontageViews[id] = view;
    infills.push({ ...along(edge, length / 2, ground + 1.35, [length - 0.14, 2.45, 0.04], 0.033), blockId: id });
    for (const position of [0.12, length / 2, length - 0.12]) {
      frames.push({ ...along(edge, position, ground + 1.38, [0.11, 2.72, 0.08], 0.059), blockId: id });
    }
    frames.push({ ...along(edge, length / 2, ground + 2.62, [length - 0.10, 0.20, 0.08], 0.059), blockId: id });

    if (typeof document !== 'undefined') {
      // 照片与店名均有来源，门面仍使用模型候选位置。
      // 数据 URL 随单文件一起交付，避免 file:// 下额外读取图片失败。
      const photoUrl = PHOTOS[`f8:${id}`] || PHOTOS[id];
      if (photoUrl) {
        const map = new THREE.TextureLoader().load(photoUrl);
        map.colorSpace = THREE.SRGBColorSpace;
        if (id === 'b010') {
          // 原照片右下角拍到了邻店，只取 512×384 归一图上胖哥俩的招牌区域。
          map.offset.set(80 / 512, 1 - 318 / 384);
          map.repeat.set(350 / 512, 137 / 384);
        }
        const photo = new THREE.Mesh(
          new THREE.PlaneGeometry(length - 0.14, 2.45),
          new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide }),
        );
        const [x, z] = edge.point(length / 2, 0.12);
        photo.position.set(x, ground + 1.35, z);
        photo.rotation.y = edge.angle + Math.PI;
        photo.userData = { kind: 'plan-f8-storefront-photo', blockId: id, source: PHOTO_SOURCES[id], position: 'model-candidate' };
        group.add(photo);
      }
      const name = names.blocks[id]?.name;
      if (name) {
        const map = createSignTexture({ name }, [256, 64]);
        const sign = new THREE.Mesh(new THREE.PlaneGeometry(length - 0.18, 0.49), new THREE.MeshBasicMaterial({ map }));
        const [x, z] = edge.point(length / 2, 0.111);
        sign.position.set(x, ground + 2.9, z);
        sign.rotation.y = edge.angle + Math.PI;
        sign.userData = { kind: 'plan-f8-shop-sign', blockId: id };
        group.add(sign);
      }
    }
    group.userData.frontages.push(id);
  }
  addBoxes(group, 'plan-f8-shop-infill', new THREE.MeshStandardMaterial({
    color: 0x5c574e, roughness: 0.36,
  }), infills);
  addBoxes(group, 'plan-f8-shop-frame', new THREE.MeshStandardMaterial({
    color: 0x937450, roughness: 0.57,
  }), frames);
}

export function buildF8Sample({ blocks, ground, ceilingY, toWorld, canWalk, hasAtrium }) {
  const atrium = blocks.find((block) => block.id === ATRIUM.id && block.kind === 'void');
  if (!atrium || !hasAtrium) return null;
  const start = indexOf(atrium.outer, ATRIUM.from);
  const end = indexOf(atrium.outer, ATRIUM.to);
  if (start < 0 || end <= start) return null;
  const group = new THREE.Group();
  group.userData = { kind: 'plan-f8-sample', atrium: ATRIUM.id, frontages: [], frontageViews: {} };
  const overhead = new THREE.Group();
  overhead.userData.kind = 'plan-f8-overhead';
  overhead.visible = false;
  group.add(overhead);
  const outline = atrium.outer.slice(start, end + 1).map(toWorld);
  const openings = [];
  const setLandingOpening = (opening) => {
    if (opening) openings.push(opening);
    for (const mesh of group.children.filter((child) => child.userData.kind?.startsWith('plan-f8-railing'))) {
      group.remove(mesh);
      mesh.dispose();
      mesh.material.dispose();
    }
    addRailing(group, outline, ground, openings);
  };
  setLandingOpening();
  addWalkway(group, overhead, ground, ceilingY, toWorld, canWalk);
  addFrontages(group, blocks, ground, toWorld, canWalk);
  return { group, overhead, setLandingOpening };
}
