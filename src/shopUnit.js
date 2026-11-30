import * as THREE from 'three';
import { createSignTexture, createPendingBadgeTexture } from './texturePipeline.js';

// 铺位单元（原 storefront.js，C-01 / D008）。
//
// 一个单元 = 一块任意多边形地面轮廓拉成的体块 + 正面招牌 + 门脸。
// 轮廓由 floorPlan.pointUnit()（契约点位）或 floorPlan.getLayout()（背景铺位）给出——
// 真实商场的铺位是沿走廊切出来的，CGV 是 10×14m 的大块，不是等宽小方块。
//
// 三种 kind：
//   point     契约点位（stores.json）。挂 storeId，可点击、可高亮、可贴门头照、带「数据待补」角标
//   backdrop  背景铺位（floorLayouts）。**不挂 storeId**——main.js 的点击处理查不到店就返回，
//             所以「不可点击、不弹店卡、不触发导航」是天然成立的（A13-5）
//   filler    纯填充墙，无招牌
//
// 仍然不做店内陈设、家具、玻璃反射（D008 明确排除）。

const BACKDROP_SIGN = [256, 64]; // 背景铺位招牌用小一档的纹理：224 家 × 256×64 才装得下显存

/**
 * @param {object} opts
 * @param {string} opts.name 店名
 * @param {string} [opts.category] 业态（画在招牌副行）
 * @param {string} [opts.floorLabel] 楼层名
 * @param {string} [opts.floorId] 楼层 id
 * @param {string} [opts.storeId] 契约点位 id（只有 point 才有）
 * @param {number[][]} opts.poly 地面轮廓 [[x,z],...]（世界坐标，米）
 * @param {{x:number,z:number,w:number}} opts.face 正面（朝走廊）的中点与面宽
 * @param {number} opts.rotY 正面朝向
 * @param {number} [opts.height] 体块高度
 * @param {number} [opts.color] 墙体颜色
 * @param {boolean} [opts.interactive] 是否参与高亮/待补样式（= 是否有 storeId）
 * @param {boolean} [opts.withSign] 是否画招牌
 * @param {boolean} [opts.topSign] 是否画顶部吊牌（俯视时唯一能读的招牌；背景铺位关掉省 draw call）
 * @param {THREE.MeshStandardMaterial} [opts.bodyMaterial] 共享墙体材质（背景铺位共用一个）
 * @param {string} [opts.kind] 'point' | 'backdrop' | 'filler'
 */
export function createShopUnit(opts) {
  const {
    name, category = '', floorLabel = '', floorId, storeId,
    poly, face, rotY,
    height = 3, color = 0x424b5d, interactive = !!storeId, withSign = true,
    topSign = interactive, bodyMaterial = null, frontMaterial = null, kind = storeId ? 'point' : 'backdrop',
  } = opts;

  const group = new THREE.Group();
  group.userData = { storeId, name, floorId, kind };

  // —— 体块：把铺位轮廓拉成棱柱 ——
  const shape = new THREE.Shape();
  poly.forEach(([x, z], i) => (i === 0 ? shape.moveTo(x, z) : shape.lineTo(x, z)));
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
  // 同楼板：Extrude 在 XY 面挤出 +Z，rotateX(π/2) 后 (u,v,w) → (u,-w,v)，
  // 所以直接传 (x,z)，挤出方向朝下，y ∈ [-height, 0]。
  geo.rotateX(Math.PI / 2);
  geo.computeVertexNormals();

  const bodyMat = bodyMaterial || new THREE.MeshStandardMaterial({ color, roughness: 0.88, metalness: 0.04 });
  const body = new THREE.Mesh(geo, bodyMat);
  body.position.y = height; // 抬到地面之上
  group.add(body);

  // 体块地面轮廓的中心：吊牌和角标都挂在这儿，跟 withSign 无关
  const centerX = poly.reduce((a, p) => a + p[0], 0) / poly.length;
  const centerZ = poly.reduce((a, p) => a + p[1], 0) / poly.length;

  // 招牌/门脸材质在 withSign 块里创建，但 setVisual / setHighlight 在块外要用，
  // 所以先声明在函数作用域，块内只赋值。
  let signMat = null;
  let frontMat = null;

  if (withSign) {
    // —— 正面：招牌带 + 门脸暗面 ——
    // 招牌贴在正面中点，朝走廊。宽度取实际面宽，所以窄铺位的招牌也窄。
    const signW = Math.max(1.2, face.w * 0.88);
    const signH = Math.min(0.85, height * 0.3);
    const size = interactive ? null : BACKDROP_SIGN;

    const signTex = createSignTexture({ name, category, _floorLabel: floorLabel }, size);
    signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissiveMap: signTex,
      emissive: 0xffffff,
      emissiveIntensity: 0.9,
      roughness: 0.6,
      metalness: 0.05,
    });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(signW, signH), signMat);
    sign.position.set(face.x, height - signH / 2 - 0.08, face.z);
    sign.rotation.y = rotY;
    // 沿朝向法线往外挪一点，避免和墙面 z-fighting
    sign.position.x += Math.sin(rotY) * 0.06;
    sign.position.z += Math.cos(rotY) * 0.06;
    group.add(sign);

    // 门脸暗面：招牌以下的墙，压暗一档，让人看出「门在这儿」
    const frontH = height - signH - 0.16;
    frontMat = frontMaterial || new THREE.MeshStandardMaterial({
      color: 0x191d24, roughness: 0.95, emissive: 0x4a3a24, emissiveIntensity: 0.45,
    });
    const front = new THREE.Mesh(new THREE.PlaneGeometry(signW * 0.96, frontH), frontMat);
    front.position.set(face.x, frontH / 2 + 0.05, face.z);
    front.rotation.y = rotY;
    front.position.x += Math.sin(rotY) * 0.05;
    front.position.z += Math.cos(rotY) * 0.05;
    group.add(front);

    if (topSign) {
      // —— 顶部吊牌：俯视时唯一能读的招牌 ——
      // 用 Box 的 +y 面贴图而不是旋转过的 Plane——Plane 转 90° 后 UV 是反的，字会倒着。
      const topTex = createSignTexture({ name, category: '', _floorLabel: '' });
      const topSideMat = new THREE.MeshStandardMaterial({ color: 0x3c4048, roughness: 0.8 });
      const topFaceMat = new THREE.MeshStandardMaterial({
        map: topTex, emissiveMap: topTex, emissive: 0xffffff,
        emissiveIntensity: 1.0, roughness: 0.7,
      });
      const top = new THREE.Mesh(
        new THREE.BoxGeometry(Math.max(2.2, Math.min(3.6, face.w * 0.85)), 0.06, 1.0),
        [topSideMat, topSideMat, topFaceMat, topSideMat, topSideMat, topSideMat]
      );
      top.position.set(centerX, height + 0.05, centerZ);
      top.rotation.y = Math.PI; // 顶面 UV 的 v 朝下，转半圈字才正
      group.add(top);
    }
  }

  // 每个子 mesh 都带身份：Raycaster 命中的是子 mesh，不是 group。
  // 背景铺位/填充的 storeId 是 undefined——点击处理查不到店即返回。
  group.traverse((o) => {
    if (o.isMesh) o.userData = { ...group.userData };
  });

  const unit = { group, kind, storeId, name, poly, height, signMat, frontMat, bodyMat };

  if (!interactive) {
    // 背景铺位 / 填充：没有交互件，setVisual / setHighlight 是空函数，调用方不用分支
    return { ...unit, setVisual() {}, setHighlight() {}, badge: null };
  }

  // 「数据待补」角标（D008 / A03）
  const badge = new THREE.Sprite(new THREE.SpriteMaterial({
    map: createPendingBadgeTexture(), transparent: true, depthTest: false,
  }));
  badge.scale.set(1.6, 0.4, 1);
  badge.position.set(centerX, height + 0.75, centerZ);
  badge.visible = false;
  group.add(badge);

  const baseColor = color;
  let highlighted = false;

  // 契约 §四：setStoreVisual(storeId, { color, texture, pending })
  // badgeText 是 C-05 加的 dry-run 角标：参考素材必须醒目标出，不进交付
  function setVisual({ color: newColor, texture, pending, badgeText } = {}) {
    if (badgeText) {
      badge.material.map?.dispose();
      badge.material.map = createPendingBadgeTexture(badgeText);
      badge.material.needsUpdate = true;
      badge.scale.set(2.1, 0.42, 1);
      badge.visible = true;
    }
    if (typeof pending === 'boolean') {
      badge.visible = pending;
      bodyMat.color.setHex(pending ? 0x4b5563 : baseColor);
      if (signMat) signMat.emissiveIntensity = pending ? 0.15 : 0.9;
      if (frontMat) frontMat.color.setHex(pending ? 0x333a44 : 0x1b222c);
    }
    if (typeof newColor === 'number') bodyMat.color.setHex(newColor);
    if (texture && frontMat) {
      // 有实拍贴图时贴到正面那块暗面上（招牌留在它上面，形成门头 + 店名的层次）
      frontMat.map = texture;
      frontMat.color.setHex(0xffffff);
      frontMat.needsUpdate = true;
    }
  }

  // 高亮：招牌灯箱提亮 + 门脸暖光，不做整块涂色（体块大了会像块黄油）
  function setHighlight(on) {
    if (highlighted === on || !signMat) return;
    highlighted = on;
    signMat.emissiveIntensity = on ? 1.5 : 0.9;
    signMat.emissive.setHex(on ? 0xe0b060 : 0xffffff);
    // 门脸只提一点暖光，不要跟着招牌一起拉满——拉满会糊成一片橙色
    frontMat.emissive.setHex(on ? 0x5a4020 : 0x4a3a24);
    frontMat.emissiveIntensity = on ? 0.45 : 0.3;
  }

  return { ...unit, setVisual, setHighlight, badge };
}
