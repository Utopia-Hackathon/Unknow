import * as THREE from 'three';
import { createShopUnit } from './shopUnit.js';
import { getLayout, pointUnit, matchLayoutShop, slabPatchesFor, inAtriumHole, pointInPolygon, cutForCores, fitToSlab } from './floorPlan.js';

// 铺一层：契约点位 + 背景铺位 + 非商业区域（#102 / #107）。
//
// 数据分工（别再混）：
//   契约点位  ← data/stores.json（B 域）。位置与 entrance 用原值，几何迁就坐标（floorPlan.pointUnit）
//   背景铺位  ← floorLayouts 该层 shops 里没被点位认领的店。**不挂 storeId**，所以不可点击
//   区域      ← floorLayouts 该层 zones（如 3F/4F 停车楼），只铺面、不做体块
//
// 不做等分槽位、不做「空槽位填墙」：那是 11-27 没有逐层布局时的凑数办法，面宽能窄到 1.76m，
// 是「不像商场」的直接原因。现在铺位在哪、多大，由判读数据说了算。
//
// 背景铺位贴图（D014）暂不接：D014 未签、field-1129/bg/ 素材未到。到位后在 texturePipeline
// 加 background 通道，本文件只在「有贴图就 setVisual({texture})」处多一行。

const BACKDROP_COLORS = [0x3f4757, 0x464e5f, 0x3a4251, 0x4a5263, 0x424a5a];

/**
 * @param {object} p
 * @param {object} p level       building.LEVELS 的一项
 * @param {object[]} p.points    data/stores.json 的 stores（全部，函数内按楼层筛）
 * @param {THREE.Group} p.pointGroup    该层契约点位的父节点（已定位到楼板顶面）
 * @param {THREE.Group} p.backdropGroup  该层背景铺位的父节点（已定位到楼板顶面）
 * @param {string} p.floorLabel
 */
export function buildFloorShops({ level, points, pointGroup, backdropGroup, floorLabel }) {
  const layout = getLayout(level.id);
  const pointUnits = new Map();
  const result = { levelId: level.id, pointUnits, pointCount: 0, backdropCount: 0, skippedInAtrium: [], skippedForCore: [], cutForCore: [], insetForSlab: [], movedForSlab: [], skippedOffSlab: [], patches: [] };

  // —— 1) 契约点位 ——
  const mine = points.filter((s) => s.floor === level.id);
  const claimed = new Set();
  for (const s of mine) {
    const unit = pointUnit(s, layout);
    const matched = matchLayoutShop(s, layout);
    if (matched) claimed.add(layout.shops.indexOf(matched));
    result.patches.push(...slabPatchesFor([s], layout));
    const shop = createShopUnit({
      storeId: s.id, name: s.name, category: s.category,
      floorLabel, floorId: level.id, kind: 'point',
      poly: unit.poly, face: { x: unit.facePoint[0], z: unit.facePoint[1], w: unit.w }, rotY: unit.rotY,
      height: unit.height, color: 0x424b5d, interactive: true,
    });
    pointGroup.add(shop.group);
    pointUnits.set(s.id, shop);
  }
  result.pointCount = mine.length;

  // —— 2) 背景铺位 ——
  // 墙体与门脸材质全层共用；招牌纹理每家一张（256×64）。
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x424b5d, roughness: 0.88, metalness: 0.04 });
  const frontMat = new THREE.MeshStandardMaterial({
    color: 0x191d24, roughness: 0.95, emissive: 0x4a3a24, emissiveIntensity: 0.45,
  });
  let ci = 0;
  for (const shop of layout.shops) {
    if (claimed.has(shop.idx)) continue;
    // 判读误差：店心落在中庭洞里、又不在岛台/补板上——画出来就是悬在中庭上方。
    // 这类不画、登记名单（见返回值 skippedInAtrium），等 #106 正交图校正后恢复，不悄悄挪位置。
    const onIsland = layout.islands.some((isl) => pointInPolygon(shop.x, shop.z, isl.polygon));
    if (inAtriumHole(shop.x, shop.z, level.id) && !onIsland) {
      result.skippedInAtrium.push(shop.name);
      continue;
    }
    // 垂直核优先：矩形框住了扶梯/电梯核或入口大堂，就把朝核的一侧切掉让位
    let poly = shop.poly;
    const cut = cutForCores(poly, level.id);
    if (cut === null) { result.skippedForCore.push(shop.name); continue; }
    if (cut !== poly) { poly = cut; result.cutForCore.push(shop.name); }
    // 再收进楼板：判读矩形贴外墙的一排常有角伸到轮廓外，不收就是一只盒子悬在楼外。
    // 切核之后形状仍是轴对齐矩形，按包围盒中心等比内收即可。
    const fit = fitToSlab(poly, level.id);
    if (fit === null) { result.skippedOffSlab.push(shop.name); continue; }
    if (fit.scale < 1) {
      poly = fit.poly;
      result.insetForSlab.push(`${shop.name}×${fit.scale.toFixed(2)}`);
    } else if (fit.shift > 0) {
      poly = fit.poly;
      result.movedForSlab.push(`${shop.name} ${fit.shift.toFixed(1)}m`);
    }
    // 门脸点：切过的矩形按朝向重新求正面中点与面宽
    const xs = poly.map((p) => p[0]);
    const zs = poly.map((p) => p[1]);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const cz = (Math.min(...zs) + Math.max(...zs)) / 2;
    const alongX = shop.normal[1] === 0; // 朝东/西的店，面宽沿 z
    const half = alongX ? (Math.max(...xs) - Math.min(...xs)) / 2 : (Math.max(...zs) - Math.min(...zs)) / 2;
    const w = alongX ? Math.max(...zs) - Math.min(...zs) : Math.max(...xs) - Math.min(...xs);
    const unit = createShopUnit({
      name: shop.name, floorLabel, floorId: level.id, kind: 'backdrop',
      poly,
      face: { x: cx + shop.normal[0] * half, z: cz + shop.normal[1] * half, w },
      rotY: Math.atan2(shop.normal[0], shop.normal[1]),
      height: 3, color: BACKDROP_COLORS[ci % BACKDROP_COLORS.length],
      interactive: false, topSign: false,
      bodyMaterial: bodyMat, frontMaterial: frontMat,
    });
    backdropGroup.add(unit.group);
    ci += 1;
  }
  result.backdropCount = ci;

  // —— 3) 非商业区域（停车楼）——
  for (const zn of layout.zones) {
    if (zn.type !== 'parking') continue;
    const shape = new THREE.Shape();
    zn.polygon.forEach(([x, z], i) => (i === 0 ? shape.moveTo(x, z) : shape.lineTo(x, z)));
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.04, bevelEnabled: false });
    geo.rotateX(Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({ color: 0x39404c, roughness: 0.95 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.userData = { kind: 'zone', zoneType: zn.type, floorId: level.id };
    // 车位分隔线：细长白条沿区域长边排一列，够读出「停车场」即可
    const xs = zn.polygon.map((p) => p[0]);
    const zs = zn.polygon.map((p) => p[1]);
    const x0 = Math.min(...xs) + 1.2;
    const x1 = Math.max(...xs) - 1.2;
    const z0 = Math.min(...zs) + 1.2;
    const z1 = Math.max(...zs) - 1.2;
    const lineMat = new THREE.MeshStandardMaterial({ color: 0xd8d2c6, roughness: 0.9 });
    for (let z = z0; z <= z1; z += 2.5) {
      const line = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 0.03, 0.12), lineMat);
      line.position.set((x0 + x1) / 2, 0.05, z);
      mesh.add(line);
    }
    backdropGroup.add(mesh);
  }

  return result;
}
