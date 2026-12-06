import * as THREE from 'three';
import {
  STOREFRONT_TEXTURES,
  storefrontTextureKey,
} from './storefrontTextureManifest.js';
import { addBoxes } from './planMesh.js';
import { createSignTexture } from './texturePipeline.js';

export const STOREFRONT_TARGET_PER_FLOOR = 5;

const INLINED_PHOTOS = typeof __PLAN_STOREFRONT_PHOTOS__ === 'undefined'
  ? {}
  : __PLAN_STOREFRONT_PHOTOS__;
const HAS_INLINED_PHOTOS = typeof __PLAN_STOREFRONT_PHOTOS__ !== 'undefined';
const SAFE_PHOTO_ROOT = /^(field-1129|storefront-normalized|promo)\//;

function edgeOf(a, b) {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (length < 1e-6) return null;
  const dx = (b[0] - a[0]) / length;
  const dz = (b[1] - a[1]) / length;
  return {
    length,
    angle: Math.atan2(-dz, dx),
    point(t, offset = 0) {
      return [a[0] + dx * t + dz * offset, a[1] + dz * t - dx * offset];
    },
  };
}

function boxAlong(edge, t, y, size, offset = 0) {
  const [x, z] = edge.point(t, offset);
  return { center: [x, y, z], size, angle: edge.angle };
}

function walkableEdge(block, toWorld, canWalk) {
  const candidates = [];
  for (let index = 0; index < block.outer.length; index += 1) {
    const a = block.outer[index];
    const b = block.outer[(index + 1) % block.outer.length];
    const wa = toWorld(a);
    const wb = toWorld(b);
    for (const [from, to] of [[wa, wb], [wb, wa]]) {
      const edge = edgeOf(from, to);
      if (!edge || edge.length < 0.9) continue;
      if (!canWalk(...edge.point(edge.length / 2, 0.45), 0.18)) continue;
      candidates.push(edge);
    }
  }
  candidates.sort((a, b) => b.length - a.length);
  return candidates[0] || null;
}

function validatePhotoPath(path) {
  return typeof path === 'string' &&
    path.length > 0 &&
    !path.startsWith('/') &&
    !path.includes('..') &&
    SAFE_PHOTO_ROOT.test(path);
}

export function validateStorefrontManifest(
  entries = STOREFRONT_TEXTURES,
  { floors = ['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8'] } = {},
) {
  const errors = [];
  const byKey = new Map();
  const allowedFloors = new Set(floors);
  for (const [index, entry] of entries.entries()) {
    const label = `entry[${index}]`;
    if (!allowedFloors.has(entry?.floor)) errors.push(`${label} floor 非法`);
    if (!String(entry?.blockId || '').trim()) errors.push(`${label} blockId 为空`);
    if (!String(entry?.name || '').trim()) errors.push(`${label} name 为空`);
    if (!validatePhotoPath(entry?.file)) errors.push(`${label} file 不是允许目录下的安全相对路径`);
    if (!String(entry?.source || '').trim()) errors.push(`${label} source 为空`);
    if (!String(entry?.placement || '').trim()) errors.push(`${label} placement 为空`);
    if (!allowedFloors.has(entry?.floor) || !String(entry?.blockId || '').trim()) continue;
    const key = storefrontTextureKey(entry.floor, entry.blockId);
    if (byKey.has(key)) errors.push(`${label} 与 ${byKey.get(key).sourceKey} 重复：${key}`);
    else byKey.set(key, { ...entry, sourceKey: label });
  }
  return { ok: errors.length === 0, errors, byKey };
}

export function storefrontPhotoUrl(entry) {
  if (!entry?.file) return null;
  const key = storefrontTextureKey(entry.floor, entry.blockId);
  if (INLINED_PHOTOS[key]) return INLINED_PHOTOS[key];
  // 生产单文件只使用构建期确认存在的内嵌图；开发服务器才按 public 路径加载。
  return HAS_INLINED_PHOTOS ? null : `./assets/zhenghongcheng/${entry.file}`;
}

export function selectFloorStorefronts({
  floor,
  names = {},
  blocks = [],
  manifest = STOREFRONT_TEXTURES,
} = {}) {
  const blockIds = new Set(blocks.filter((block) => block?.kind === 'unit').map((block) => block.id));
  const validated = validateStorefrontManifest(manifest);
  const shops = Object.entries(names)
    .filter(([blockId, meta]) =>
      blockIds.has(blockId) &&
      meta?.kind === 'shop' &&
      String(meta.name || '').trim(),
    )
    .map(([blockId, meta]) => ({
      blockId,
      name: String(meta.name).trim(),
      texture: validated.byKey.get(storefrontTextureKey(floor, blockId)) || null,
    }));
  return {
    shops,
    targetedCount: Math.min(shops.length, STOREFRONT_TARGET_PER_FLOOR),
    photoCount: shops.filter((shop) => shop.texture).length,
  };
}

function addPhoto(group, entry, edge, ground) {
  if (typeof document === 'undefined') return false;
  const url = storefrontPhotoUrl(entry.texture);
  if (!url) return false;
  const texture = new THREE.TextureLoader().load(url);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const photo = new THREE.Mesh(
    new THREE.PlaneGeometry(edge.length - 0.14, 2.45),
    new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide }),
  );
  const [x, z] = edge.point(edge.length / 2, 0.12);
  photo.position.set(x, ground + 1.35, z);
  photo.rotation.y = edge.angle + Math.PI;
  photo.userData = {
    kind: 'plan-storefront-photo',
    floor: entry.floor,
    blockId: entry.blockId,
    name: entry.name,
    source: entry.texture.source,
    placement: entry.texture.placement,
    file: entry.texture.file,
  };
  group.add(photo);
  return true;
}

function addSign(group, entry, edge, ground) {
  if (typeof document === 'undefined') return;
  const map = createSignTexture({ name: entry.name }, [256, 64]);
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(edge.length - 0.18, 0.49),
    new THREE.MeshBasicMaterial({ map }),
  );
  const [x, z] = edge.point(edge.length / 2, 0.111);
  sign.position.set(x, ground + 2.9, z);
  sign.rotation.y = edge.angle + Math.PI;
  sign.userData = { kind: 'plan-shop-sign', floor: entry.floor, blockId: entry.blockId };
  group.add(sign);
}

export function buildFloorStorefronts({
  floor,
  blocks,
  names = {},
  ground,
  toWorld,
  canWalk,
  manifest = STOREFRONT_TEXTURES,
}) {
  const selection = selectFloorStorefronts({ floor, names, blocks, manifest });
  if (!selection.shops.length) return null;

  const group = new THREE.Group();
  group.userData = {
    kind: 'plan-storefronts',
    floor,
    frontages: [],
    photoFrontages: [],
    targetCount: STOREFRONT_TARGET_PER_FLOOR,
  };
  const frames = [];
  const infills = [];

  for (const entry of selection.shops) {
    const block = blocks.find((item) => item.id === entry.blockId && item.kind === 'unit');
    if (!block) continue;
    const edge = walkableEdge(block, toWorld, canWalk);
    if (!edge) continue;
    const { blockId } = entry;
    infills.push({ ...boxAlong(edge, edge.length / 2, ground + 1.35, [edge.length - 0.14, 2.45, 0.04], 0.033), blockId });
    for (const position of [0.12, edge.length / 2, edge.length - 0.12]) {
      frames.push({ ...boxAlong(edge, position, ground + 1.38, [0.11, 2.72, 0.08], 0.059), blockId });
    }
    frames.push({ ...boxAlong(edge, edge.length / 2, ground + 2.62, [edge.length - 0.10, 0.20, 0.08], 0.059), blockId });
    group.userData.frontages.push(entry.blockId);
    addSign(group, entry, edge, ground);
    if (entry.texture && addPhoto(group, entry, edge, ground)) {
      group.userData.photoFrontages.push(entry.blockId);
    }
  }

  if (!infills.length) return null;
  addBoxes(group, 'plan-storefront-infill', new THREE.MeshStandardMaterial({
    color: 0x5c574e,
    roughness: 0.36,
  }), infills);
  addBoxes(group, 'plan-storefront-frame', new THREE.MeshStandardMaterial({
    color: 0x937450,
    roughness: 0.57,
  }), frames);
  return { group, selection };
}
