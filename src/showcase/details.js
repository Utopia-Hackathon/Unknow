// 商业呈现层 · 宿主材质升级 + 程序化细节几何
// 几何真源 100% 来自宿主 data/plans + planScene.js，不臆造平面。
// 所有细节按楼层分组（userData.floor），切单层时精确显隐，避免跨层悬空。
import * as THREE from 'three';
import { pointInPolygon } from '../planScene.js';
import { signTexture, toTexture } from './materials.js';

const BOX = new THREE.BoxGeometry(1, 1, 1);
const CYL = new THREE.CylinderGeometry(1, 1, 1, 12);
const DISC = new THREE.CylinderGeometry(1, 1, 1, 10);

/** 通用 InstancedMesh 合批：list = [{p:[x,y,z], s:[w,h,d], ry, rx, rz}] */
function inst(group, geo, mat, list, name, shadow = false) {
  if (!list.length) return null;
  const m = new THREE.InstancedMesh(geo, mat, list.length);
  const o = new THREE.Object3D();
  list.forEach((t, i) => {
    o.position.set(t.p[0], t.p[1], t.p[2]);
    o.scale.set(t.s[0], t.s[1], t.s[2]);
    o.rotation.set(t.rx || 0, t.ry || 0, t.rz || 0);
    o.updateMatrix(); m.setMatrixAt(i, o.matrix);
  });
  m.instanceMatrix.needsUpdate = true;
  m.name = name; m.userData.group = 'showcase-detail';
  m.castShadow = shadow; m.receiveShadow = shadow;
  group.add(m);
  return m;
}

function areaOf(poly) {
  let a = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    a += (poly[j][0] + poly[i][0]) * (poly[j][1] - poly[i][1]);
  }
  return Math.abs(a / 2);
}
function centerOf(poly) {
  return [poly.reduce((s, p) => s + p[0], 0) / poly.length,
          poly.reduce((s, p) => s + p[1], 0) / poly.length];
}
/** 最长边 + 朝外的局部 +z 法向 */
function frontage(poly) {
  const c = centerOf(poly);
  let best = null;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len < 1.6) continue;
    const ux = dx / len, uz = dz / len;
    const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
    let nx = -uz, nz = ux;                 // 局部 +z = (-uz, ux)
    let ry = Math.atan2(-uz, ux);
    if ((mx - c[0]) * nx + (mz - c[1]) * nz < 0) { nx = -nx; nz = -nz; ry += Math.PI; }
    if (!best || len > best.len) best = { len, ux, uz, mx, mz, nx, nz, ry };
  }
  return best;
}

function edgeBoxes(poly, y, height, thickness, alongStep = 0) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len < 0.05) continue;
    out.push({
      p: [(a[0] + b[0]) / 2, y, (a[1] + b[1]) / 2],
      s: [len + 0.02, height, thickness], ry: Math.atan2(-dz, dx),
    });
    if (alongStep > 0) {
      const n = Math.floor(len / alongStep);
      for (let k = 1; k < n; k++) {
        const t = k / n;
        out.push({
          p: [a[0] + dx * t, y, a[1] + dz * t],
          s: [0.05, height, thickness * 1.4], ry: Math.atan2(-dz, dx),
        });
      }
    }
  }
  return out;
}

/* ══════════════════════════════════════════════════════════════
   1. 宿主材质升级：按 userData.kind 换 PBR，保留裁剪面
   ══════════════════════════════════════════════════════════════ */
const KIND_MAP = {
  'plan-slab': 'floor', 'plan-corridor': 'corridor', 'plan-shop': 'shop',
  'plan-ceiling': 'ceiling', 'plan-roof': 'roof', 'plan-ledge': 'ledge',
  'skirt': 'ledge', 'plan-shell-wall': 'wall', 'plan-facade-podium': 'wall',
  'plan-tower': 'tower', 'plan-tower-crown': 'tower', 'plan-massing': 'tower',
  'plan-atrium-trim': 'trimMetal', 'plan-atrium-light': 'lightStrip',
  'parapet': 'roof', 'entrance-canopy': 'trimMetal', 'plan-skirt': 'ledge',
  'plan-wall': 'wall', 'wall': 'wall', 'shell': 'wall',
  // 宿主自带的幕墙分格几何（InstancedMesh，0..1 UV）：只升级材质，不贴米制纹理
  'plan-facade-low-frame': 'darkMetal',
  'plan-facade-low-glass': 'facadeGlass',
  'plan-facade-low-spandrel': 'spandrel',
  'plan-facade-stone-fin': 'trimMetal',
  'plan-facade-tower-mullion': 'trimMetal',
  'plan-facade-tower-transom': 'darkMetal',
};
// 保留原样：现场门头照片与招牌（#190 入库的 1–5F 裁切版）、F8 样板层、
// 导览叠加层、入口/电梯新功能。这些几何已自带贴图或承担功能读数，换材质会误伤。
const KEEP = new Set([
  'plan-storefront-photo', 'plan-storefront-frame', 'plan-storefront-infill',
  'plan-f8-storefront-photo', 'plan-f8-shop-frame', 'plan-f8-shop-infill',
  'plan-shop-sign', 'plan-f8-shop-sign', 'plan-f8-sample', 'plan-f8-overhead',
  'plan-f8-railing-frame', 'plan-f8-railing-glass', 'plan-f8-floor-tiles',
  'plan-f8-light-strip', 'plan-f8-soffit',
  'plan-demo-entrance', 'plan-entrance-apron',
  'plan-lift-cabin', 'plan-lift-door-panel', 'plan-lift-hall',
  'plan-guide-overlay',
]);

export function upgradeHost(model, M) {
  const saved = new Map();
  const planes = new Set();
  model.group.traverse((o) => {
    if (!o.isMesh && !o.isInstancedMesh) return;
    const k = o.userData?.kind;
    const old = o.material;
    if (!old || Array.isArray(old)) return;
    if (old.clippingPlanes?.length) old.clippingPlanes.forEach((p) => planes.add(p));
    saved.set(o, old);
    if (KEEP.has(k)) return;
    const key = KIND_MAP[k];
    if (key && M[key]) {
      o.material = M[key];
      if (k === 'plan-slab' && /f7|f8/.test(o.userData?.floor || '')) o.material = M.floorDining;
    } else if (o.isInstancedMesh || /escalator|rail|lift/i.test(k || '')) {
      const n = (old.name || '').toLowerCase();
      if (/glass/.test(n)) o.material = M.railGlass;
      else if (/metal|steel|handrail|tread/.test(n)) o.material = M.darkMetal;
    }
    o.castShadow = true; o.receiveShadow = true;
  });
  if (planes.size) {
    const arr = [...planes];
    for (const key of ['wall', 'tower', 'floor', 'floorDining', 'ceiling', 'roof', 'ledge', 'shop']) {
      if (M[key]) { M[key].clippingPlanes = arr; M[key].needsUpdate = true; }
    }
  }
  return saved;
}

export function restoreHost(saved) {
  for (const [o, m] of saved) o.material = m;
}

/* ══════════════════════════════════════════════════════════════
   2. 真实平面 → 店铺门脸（含真实店名灯箱），按层分组
   ══════════════════════════════════════════════════════════════ */
function collectShops(plans, align) {
  const shops = [];
  for (const { floor, plan, names } of plans) {
    const off = align?.[floor] || { dx: 0, dz: 0 };
    for (const b of plan.blocks) {
      const named = names?.[b.id];
      const isShop = b.kind === 'unit' || (b.kind === 'void' && named?.kind === 'shop' && named?.name);
      if (!isShop) continue;
      const poly = b.outer.map(([px, py]) => [px + off.dx, -py - off.dz]);
      if (areaOf(poly) < 14) continue;
      const fr = frontage(poly);
      if (!fr || fr.len < 2.2) continue;
      shops.push({ floor, id: b.id, name: named?.name || '', poly, fr,
                   y: (Number(floor.slice(1)) - 1) * 4 });
    }
  }
  return shops;
}

const FLOOR_ACCENT = {
  f1: '#e0bd7d', f2: '#c9a9e0', f3: '#8fd3c4', f4: '#f0a9b8',
  f5: '#9ec6f0', f6: '#f2c98a', f7: '#b9d68f', f8: '#f0a878',
};

function buildShopfronts(root, M, plans, align) {
  const shops = collectShops(plans, align);
  const buckets = new Map();
  for (const s of shops) {
    if (!buckets.has(s.floor)) buckets.set(s.floor, {
      glass: [], mullion: [], doorFrame: [], signBox: [], canopy: [], plinth: [], signs: [],
    });
    const B = buckets.get(s.floor);
    const { fr, y } = s;
    const L = Math.min(fr.len * 0.9, 16);
    const n = 0.14;
    const px = fr.mx + fr.nx * n, pz = fr.mz + fr.nz * n, ry = fr.ry;
    B.glass.push({ p: [px, y + 1.62, pz], s: [L, 2.5, 0.07], ry });
    B.plinth.push({ p: [px, y + 0.22, pz], s: [L, 0.34, 0.16], ry });
    B.canopy.push({ p: [px + fr.nx * 0.12, y + 3.52, pz + fr.nz * 0.12], s: [L + 0.3, 0.09, 0.46], ry });
    B.signBox.push({ p: [px, y + 3.12, pz], s: [L * 0.94, 0.62, 0.13], ry });
    const nm = Math.max(2, Math.floor(L / 1.55));
    for (let k = 0; k <= nm; k++) {
      const t = (k / nm - 0.5) * L;
      B.mullion.push({ p: [px + fr.ux * t, y + 1.66, pz + fr.uz * t], s: [0.055, 2.56, 0.11], ry });
    }
    B.doorFrame.push({ p: [px, y + 1.3, pz + 0.02], s: [L * 0.28, 2.6, 0.14], ry });
    if (s.name) B.signs.push({ name: s.name, px, pz, ry, L, y, floor: s.floor, fr });
  }

  let made = 0;
  for (const [floor, B] of buckets) {
    const fg = new THREE.Group(); fg.name = 'SHOPFRONT/' + floor; fg.userData.floor = floor;
    inst(fg, BOX, M.shopGlass, B.glass, 'SHOP/GLASS');
    inst(fg, BOX, M.trimMetal, B.mullion, 'SHOP/MULLION');
    inst(fg, BOX, M.darkMetal, B.doorFrame, 'SHOP/DOOR');
    inst(fg, BOX, M.darkMetal, B.signBox, 'SHOP/SIGNBOX');
    inst(fg, BOX, M.trimMetal, B.canopy, 'SHOP/CANOPY');
    inst(fg, BOX, M.ledge, B.plinth, 'SHOP/PLINTH');
    for (const sg of B.signs) {
      if (made >= 120) break;
      const tex = toTexture(signTexture(sg.name, FLOOR_ACCENT[floor] || '#d9b26a',
        `ZHENGHONG CITY  ·  ${floor.toUpperCase()}`), 1, 1);
      const mat = M.sign.clone();
      mat.map = tex; mat.emissiveMap = tex; mat.emissive = new THREE.Color(0xffffff);
      const w = Math.min(sg.L * 0.9, 11);
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(w, 0.56), mat);
      plane.position.set(sg.px + sg.fr.nx * 0.085, sg.y + 3.12, sg.pz + sg.fr.nz * 0.085);
      plane.rotation.y = sg.ry;
      plane.userData.floor = floor;
      fg.add(plane); made++;
    }
    root.add(fg);
  }
  return { shopCount: shops.length, namedSigns: made };
}

/* ══════════════════════════════════════════════════════════════
   3. 中庭栏板 / 层间灯带 / 筒灯 / 包柱，按层分组
   ══════════════════════════════════════════════════════════════ */
function buildAtriumDetails(root, M, model) {
  for (const f of model.floors) {
    const y = f.y;
    const fg = new THREE.Group(); fg.name = 'FLOORDETAIL/' + f.id; fg.userData.floor = f.id;
    const railGlass = [], handrail = [], railLight = [], posts = [], columns = [];
    const edgeLight = [], downlights = [];

    for (const a of (f.atriums || [])) {
      const poly = a.poly;
      const c = centerOf(poly);
      const inner = poly.map(([x, z]) => [x + (c[0] - x) * 0.018, z + (c[1] - z) * 0.018]);
      for (const e of edgeBoxes(inner, y + 0.62, 1.04, 0.055)) railGlass.push(e);
      for (const e of edgeBoxes(inner, y + 1.16, 0.075, 0.11)) handrail.push(e);
      for (const e of edgeBoxes(inner, y + 0.10, 0.045, 0.075)) railLight.push(e);
      for (let i = 0; i < inner.length; i++) {
        const a0 = inner[i], b0 = inner[(i + 1) % inner.length];
        const len = Math.hypot(b0[0] - a0[0], b0[1] - a0[1]);
        const n = Math.max(1, Math.floor(len / 2.6));
        for (let k = 0; k < n; k++) {
          const t = k / n;
          posts.push({ p: [a0[0] + (b0[0] - a0[0]) * t, y + 0.6, a0[1] + (b0[1] - a0[1]) * t],
                       s: [0.055, 1.2, 0.055] });
        }
      }
      if (a.primary) {
        const n = Math.min(10, poly.length);
        for (let k = 0; k < n; k += 2) {
          const p = poly[k];
          columns.push({ p: [p[0], y + 1.9, p[1]], s: [0.34, 3.8, 0.34] });
        }
      }
    }
    for (const e of edgeBoxes(f.hull, y + 3.88, 0.075, 0.10)) edgeLight.push(e);

    const xs = f.hull.map((p) => p[0]), zs = f.hull.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
    let count = 0;
    for (let x = x0 + 2; x < x1 - 1 && count < 190; x += 4.2) {
      for (let z = z0 + 2; z < z1 - 1 && count < 190; z += 4.2) {
        if (!pointInPolygon(x, z, f.hull)) continue;
        if ((f.atriums || []).some((a) => pointInPolygon(x, z, a.poly))) continue;
        downlights.push({ p: [x, y + 3.78, z], s: [0.16, 0.02, 0.16] }); count++;
      }
    }

    inst(fg, BOX, M.railGlass, railGlass, 'ATRIUM/RAIL_GLASS');
    inst(fg, BOX, M.trimMetal, handrail, 'ATRIUM/HANDRAIL');
    inst(fg, BOX, M.lightStrip, railLight, 'ATRIUM/RAIL_LIGHT');
    inst(fg, BOX, M.darkMetal, posts, 'ATRIUM/POSTS');
    inst(fg, CYL, M.trimMetal, columns, 'ATRIUM/COLUMNS', true);
    inst(fg, BOX, M.ledCool, edgeLight, 'FLOOR/EDGE_LIGHT');
    inst(fg, DISC, M.ledWarm, downlights, 'CEILING/DOWNLIGHT');
    root.add(fg);
  }
}

/* ══════════════════════════════════════════════════════════════
   4. 玻璃穹顶（主中庭轴上方，只在总览显示）
   ══════════════════════════════════════════════════════════════ */
function buildDome(root, M, cx, cz, rx, rz, baseY) {
  const g = new THREE.Group(); g.name = 'DOME'; g.userData.allOnly = true;
  const rise = 4.3;
  const shell = new THREE.Mesh(
    new THREE.SphereGeometry(1, 56, 20, 0, Math.PI * 2, 0, Math.PI / 2), M.glass);
  shell.scale.set(rx, rise, rz); shell.position.set(cx, baseY, cz);
  shell.name = 'DOME/GLASS'; g.add(shell);

  const ribs = new THREE.Group();
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * Math.PI * 2;
    const pts = [];
    for (let s = 0; s <= 8; s++) {
      const t = (s / 8) * (Math.PI / 2);
      pts.push(new THREE.Vector3(
        cx + rx * Math.cos(t) * Math.cos(a), baseY + rise * Math.sin(t),
        cz + rz * Math.cos(t) * Math.sin(a)));
    }
    ribs.add(new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 12, 0.045, 5, false), M.trimMetal));
  }
  for (let s = 1; s <= 4; s++) {
    const t = (s / 5) * (Math.PI / 2);
    const torus = new THREE.Mesh(new THREE.TorusGeometry(1, 0.038, 6, 72), M.trimMetal);
    torus.rotation.x = Math.PI / 2;
    torus.scale.set(rx * Math.cos(t), rz * Math.cos(t), 1);
    torus.position.set(cx, baseY + rise * Math.sin(t), cz);
    ribs.add(torus);
  }
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.11, 8, 72), M.darkMetal);
  ring.rotation.x = Math.PI / 2; ring.scale.set(rx, rz, 1);
  ring.position.set(cx, baseY + 0.02, cz); ribs.add(ring);
  g.add(ribs);

  // 采光顶基座：环形铺装 + 灯环 + 绿植，避免穹顶孤立地戳在空屋面上
  const deck = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.22, 64), M.ledge);
  deck.scale.set(rx * 1.32, 1, rz * 1.32);
  deck.position.set(cx, baseY - 0.10, cz); g.add(deck);
  const deckLight = new THREE.Mesh(new THREE.TorusGeometry(1, 0.055, 6, 72), M.lightStrip);
  deckLight.rotation.x = Math.PI / 2;
  deckLight.scale.set(rx * 1.33, rz * 1.33, 1);
  deckLight.position.set(cx, baseY + 0.03, cz); g.add(deckLight);
  const shrubs = [], boxes = [];
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    const r = rx * 1.18;
    shrubs.push({
      p: [cx + Math.cos(a) * r, baseY + 0.32, cz + Math.sin(a) * r * (rz / rx)],
      s: [0.62, 0.62, 0.62],
    });
  }
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2, r = rx * 2.4;
    boxes.push({
      p: [cx + Math.cos(a) * r, baseY + 0.55, cz + Math.sin(a) * r * (rz / rx)],
      s: [2.6, 1.1, 2.0], ry: a,
    });
  }
  inst(g, new THREE.IcosahedronGeometry(1, 1), M.foliage, shrubs, 'DOME/SHRUBS', true);
  inst(g, BOX, M.darkMetal, boxes, 'DOME/EQUIPMENT', true);
  root.add(g);
  return g;
}

/* ══════════════════════════════════════════════════════════════
   5. 垂吊美陈 / 绿植 / 观景盒 / 互动平台
   ══════════════════════════════════════════════════════════════ */
function buildFeatures(root, M, cx, cz) {
  // 贯穿中庭的垂吊（只在总览）
  const hang = new THREE.Group(); hang.name = 'FEATURES/HANGING'; hang.userData.allOnly = true;
  const linePos = [], drops = [];
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2, r = 1.2 + (i % 5) * 0.95;
    const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
    const top = 31.2, bottom = 7 + (i % 6) * 2.6;
    linePos.push(x, top, z, x, bottom, z);
    drops.push({ p: [x, bottom - 0.18, z], s: [0.2, 0.34, 0.2] });
  }
  const lg = new THREE.BufferGeometry();
  lg.setAttribute('position', new THREE.Float32BufferAttribute(linePos, 3));
  hang.add(new THREE.LineSegments(lg,
    new THREE.LineBasicMaterial({ color: 0xffe0ae, transparent: true, opacity: 0.55 })));
  inst(hang, new THREE.OctahedronGeometry(1, 0), M.ledWarm, drops, 'FEATURES/DROPS');
  root.add(hang);

  // 绿植按层分组
  for (let fl = 1; fl <= 8; fl++) {
    const floor = 'f' + fl, y = (fl - 1) * 4;
    const fg = new THREE.Group(); fg.name = 'GREENERY/' + floor; fg.userData.floor = floor;
    const planters = [], leaves = [];
    for (const s of [-1, 1]) for (let k = 0; k < 3; k++) {
      const x = cx + s * (3.6 + k * 1.15), z = cz - 2 + k * 1.7;
      planters.push({ p: [x, y + 0.32, z], s: [1.0, 0.62, 1.0] });
      leaves.push({ p: [x, y + 0.95, z], s: [0.62, 0.62, 0.62] });
    }
    inst(fg, CYL, M.ledge, planters, 'FEATURES/PLANTERS', true);
    inst(fg, new THREE.IcosahedronGeometry(1, 1), M.foliage, leaves, 'FEATURES/LEAVES', true);
    root.add(fg);
  }

  // 正弘之眼（7F）
  const eye = new THREE.Group(); eye.name = 'FEATURES/EYE'; eye.userData.floor = 'f7';
  const ex = cx, ey = 24 + 1.75, ez = cz + 7.2;
  const box = new THREE.Mesh(new THREE.BoxGeometry(7.4, 3.1, 2.5), M.railGlass);
  box.position.set(ex, ey, ez); eye.add(box);
  const frame = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(7.4, 3.1, 2.5)),
    new THREE.LineBasicMaterial({ color: 0xe6cd9a }));
  frame.position.copy(box.position); eye.add(frame);
  const eLight = new THREE.Mesh(new THREE.BoxGeometry(7.5, 0.06, 2.6), M.lightStrip);
  eLight.position.set(ex, 24 + 0.12, ez); eye.add(eLight);
  root.add(eye);

  // 4F / 6F 互动平台
  for (const fl of [4, 6]) {
    const y = (fl - 1) * 4;
    const pg = new THREE.Group(); pg.name = `FEATURES/PLAT_${fl}F`; pg.userData.floor = `f${fl}`;
    for (const s of [-1, 1]) {
      const x = cx + s * 4.6;
      const deck = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.22, 2.4), M.trimMetal);
      deck.position.set(x, y + 0.9, cz - 1.5); pg.add(deck);
      const glow = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.05, 2.5), M.ledCool);
      glow.position.set(x, y + 1.03, cz - 1.5); pg.add(glow);
    }
    root.add(pg);
  }
}

/* ══════════════════════════════════════════════════════════════
   6. 室外环境（只在总览显示）
   ══════════════════════════════════════════════════════════════ */
function buildSite(root, M, bounds) {
  const g = new THREE.Group(); g.name = 'SITE'; g.userData.allOnly = true;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(420, 420), M.plaza);
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.06;
  ground.receiveShadow = true; g.add(ground);

  for (const [x, z, w, d] of [[0, -58, 260, 13], [0, 62, 260, 13], [-52, 2, 13, 200], [52, 2, 13, 200]]) {
    const road = new THREE.Mesh(new THREE.BoxGeometry(w, 0.04, d), M.road);
    road.position.set(x, -0.035, z); g.add(road);
  }
  const marks = [];
  for (let x = -120; x < 120; x += 7) {
    marks.push({ p: [x, -0.008, -58], s: [3.4, 0.012, 0.16] });
    marks.push({ p: [x, -0.008, 62], s: [3.4, 0.012, 0.16] });
  }
  inst(g, BOX, new THREE.MeshBasicMaterial({ color: 0xdedbd2 }), marks, 'SITE/MARKINGS');

  const trunks = [], crowns = [], poles = [], lamps = [];
  for (let i = 0; i < 34; i++) {
    const x = -46 + (i % 17) * 5.8, z = i < 17 ? -50.5 : 68.5;
    trunks.push({ p: [x, 1.5, z], s: [0.22, 3.0, 0.22] });
    crowns.push({ p: [x, 3.9, z], s: [1.5, 1.5, 1.5] });
    if (i % 3 === 0) {
      poles.push({ p: [x + 2.6, 2.4, z], s: [0.1, 4.8, 0.1] });
      lamps.push({ p: [x + 2.6, 4.85, z], s: [0.5, 0.16, 0.5] });
    }
  }
  inst(g, CYL, M.trunk, trunks, 'SITE/TRUNKS', true);
  inst(g, new THREE.IcosahedronGeometry(1, 1), M.foliage, crowns, 'SITE/CROWNS', true);
  inst(g, CYL, M.darkMetal, poles, 'SITE/POLES');
  inst(g, BOX, M.ledWarm, lamps, 'SITE/LAMPS');

  const pool = new THREE.Mesh(new THREE.CircleGeometry(9, 48), M.water);
  pool.rotation.x = -Math.PI / 2; pool.position.set(6, 0.012, bounds.minZ - 6);
  g.add(pool);

  const city = [];
  let v = 20261206;
  const rand = () => (v = (v * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 46; i++) {
    const a = (i / 46) * Math.PI * 2, r = 105 + rand() * 65;
    const h = 12 + rand() * 58;
    city.push({ p: [Math.cos(a) * r, h / 2, Math.sin(a) * r],
                s: [8 + rand() * 12, h, 8 + rand() * 12] });
  }
  inst(g, BOX, M.city, city, 'SITE/CITY');
  root.add(g);
  return g;
}

/* ══════════════════════════════════════════════════════════════
   7. 塔楼亮窗：基于宿主 towerFootprints 的真实矩形与标高
   ══════════════════════════════════════════════════════════════ */
function buildTowerWindows(root, M, model) {
  const g = new THREE.Group(); g.name = 'TOWER_WINDOWS'; g.userData.allOnly = true;
  const win = [];
  let seed = 20261206;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const t of (model.towers || [])) {
    const outline = [[t.x0, t.z0], [t.x1, t.z0], [t.x1, t.z1], [t.x0, t.z1]];
    const cx = (t.x0 + t.x1) / 2, cz = (t.z0 + t.z1) / 2;
    for (let s = 0; s < 4; s++) {
      const a = outline[s], b = outline[(s + 1) % 4];
      const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz);
      if (L < 1) continue;
      const ux = dx / L, uz = dz / L;
      let ox = -uz, oz = ux;
      const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
      if ((mx - cx) * ox + (mz - cz) * oz < 0) { ox = -ox; oz = -oz; }
      const cols = Math.max(1, Math.floor(L / 1.62));
      const rows = Math.max(1, Math.floor((t.height - 32) / 2.95));
      for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
        if (rnd() > 0.34) continue;
        const px = a[0] + ux * L * ((c + 0.5) / cols) + ox * 0.075;
        const pz = a[1] + uz * L * ((c + 0.5) / cols) + oz * 0.075;
        win.push({
          p: [px, 32 + (r + 0.5) * 2.95, pz],
          s: [L / cols * 0.72, 2.0, 0.02], ry: Math.atan2(-uz, ux),
        });
      }
    }
  }
  inst(g, BOX, M.window, win, 'TOWER/WINDOWS');
  root.add(g);
  return g;
}

/* ══════════════════════════════════════════════════════════════
   组装 + 楼层显隐
   ══════════════════════════════════════════════════════════════ */
export function buildShowcaseDetails(model, M, plans, align, opts = {}) {
  const root = new THREE.Group(); root.name = 'SHOWCASE_DETAILS';
  const cx = opts.atriumX ?? 9.02, cz = opts.atriumZ ?? 15.18;
  const rx = opts.atriumRx ?? 6.47, rz = opts.atriumRz ?? 6.34;
  const roofY = opts.roofY ?? 32;

  const shopInfo = buildShopfronts(root, M, plans, align);
  buildAtriumDetails(root, M, model);
  buildDome(root, M, cx, cz, rx, rz, roofY);
  buildFeatures(root, M, cx, cz);
  buildTowerWindows(root, M, model);
  buildSite(root, M, model.bounds);
  return { root, shopInfo, counts: countObjects(root) };
}

/** floorId: 'all' 或 'f1'…'f8' */
export function setDetailFloor(root, floorId) {
  const all = floorId === 'all';
  root.children.forEach((g) => {
    // 总览：全部显示（含穹顶 / 垂吊 / 场地）；单层：只留该层分组，
    // allOnly 分组没有 floor 标记，自然隐藏。
    g.visible = all ? true : (g.userData.floor === floorId);
  });
}

function countObjects(root) {
  let meshes = 0, instances = 0;
  root.traverse((o) => {
    if (o.isInstancedMesh) { meshes++; instances += o.count; }
    else if (o.isMesh || o.isLineSegments) meshes++;
  });
  return { meshes, instances };
}

export { frontage, edgeBoxes };
