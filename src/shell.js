import * as THREE from 'three';
import { MASSING, LEVELS, FLOOR_H, ENTRANCES } from './building.js';
import { createSignTexture } from './texturePipeline.js';

// 建筑外壳（C-01 / D011 §1 → #102 指令①② / D014 §3）。
//
// 旧做法（D013）：一个 56×52 的盒子只砌两面墙、屋顶盖一半，等于把娃娃屋永远剖开。
// 队长现场看过后否掉：「从外观把它封闭了，进去看不就行了吗」。
// 现在：按 building.MASSING 的每个体块建**四面闭合 + 全顶**的外壳，在入口处开门洞；
// 剖切不再是默认，降为 setCutaway 开关（用两个裁剪平面切掉朝相机的 +x/+z 两面，效果同 D013）。
//
// 外墙不贴 official/building-1~6 的实拍照片：那六张是 780×520 的透视实景照，
// 贴到几十米宽的立面上会糊成一片，而且第三方摄影作品不能进交付贴图（《真实性声明》第三条）。
// 这里只取它们的立面配色与分带规律，程序化画出幕墙；六张照片继续作为外观依据留在素材包里。

const WALL_T = 0.3;       // 墙厚
const PARAPET_H = 1.2;    // 女儿墙高
const DOOR_DEPTH = 0.6;  // 门洞处墙体厚度（比普通墙厚一点，门框才有立体感）

// 立面纹理：一层楼一个循环（窗带 + 石材带）。repeat 按实际层数铺。
// 刻意画得「粗」：远处看时密集竖线会糊成格栅噪点，反而比不画难看得多。
// 一层 4m 对 64px，一个纹理单元就是一层，竖向上不会被压扁。
function createFacadeTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const ctx = c.getContext('2d');

  // 石材底色：暖灰，比场景的背景亮一档但别抢店铺招牌的视线
  ctx.fillStyle = '#8f8a80';
  ctx.fillRect(0, 0, 128, 64);

  // 玻璃窗带（占一层高度的 40%）
  ctx.fillStyle = '#2f3b4a';
  ctx.fillRect(0, 24, 128, 24);

  // 窗带里只留两条竖梃（每 64px 一条），不画密集窗格
  ctx.fillStyle = 'rgba(143,138,128,.6)';
  for (let x = 0; x < 128; x += 64) ctx.fillRect(x, 24, 3, 24);

  // 层间阴影线：拉出楼层关系
  ctx.fillStyle = 'rgba(0,0,0,.22)';
  ctx.fillRect(0, 22, 128, 3);
  ctx.fillRect(0, 47, 128, 2);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

// 每段墙单独 clone 纹理：各段尺寸不同，共用一个 repeat 会有一段被拉扁。
function facadeMaterial(width, height) {
  const tex = createFacadeTexture();
  tex.repeat.set(Math.max(1, Math.round(width / 6)), Math.max(1, height / FLOOR_H));
  // DoubleSide 不是可选项：墙是「站在楼里往外看」时唯一的边界。
  // 默认 FrontSide 时，从室内看过去命中背面 → 被剔除 → 墙变透明，抬头就是夜空，
  // A13-1「四面墙闭合」在浏览器层会被读成「没墙」。代价只是墙的填充率翻倍，可忽略。
  return new THREE.MeshStandardMaterial({
    map: tex, roughness: 0.88, metalness: 0.05, side: THREE.DoubleSide,
  });
}

// 1F 临街界面：整栋楼只有幕墙分带的话，远看就是一块米色板，读不出「这是个商场」。
// 落地层改成深色玻璃 + 竖梃 + 底部一条暖光（柜台灯），与上部幕墙分带明确断色。
// 只画材质，不加体量、不落具体品牌——门店真招牌在楼里，立面不做假招牌。
function createRetailTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const ctx = c.getContext('2d');
  // 玻璃底色
  ctx.fillStyle = '#1b2430';
  ctx.fillRect(0, 0, 128, 64);
  // 玻璃背后的暖光：上暗下亮，像店内有灯
  const g = ctx.createLinearGradient(0, 10, 0, 64);
  g.addColorStop(0, 'rgba(120,96,58,.25)');
  g.addColorStop(1, 'rgba(206,164,96,.55)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 10, 128, 54);
  // 竖梃：每 32px 一根，落地到顶
  ctx.fillStyle = 'rgba(24,28,34,.95)';
  for (let x = 0; x < 128; x += 32) ctx.fillRect(x, 0, 3, 64);
  // 横档：上部 1/4 一道，门头高度对得上
  ctx.fillStyle = 'rgba(30,34,40,.9)';
  ctx.fillRect(0, 12, 128, 3);
  // 踢脚（石材）
  ctx.fillStyle = '#6f6a60';
  ctx.fillRect(0, 60, 128, 4);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function retailMaterial(width) {
  const tex = createRetailTexture();
  tex.repeat.set(Math.max(1, Math.round(width / 8)), 1);
  return new THREE.MeshStandardMaterial({
    map: tex, roughness: 0.35, metalness: 0.25,
    emissive: 0x2a1f10, emissiveIntensity: 0.55, side: THREE.DoubleSide,
  });
}

/**
 * 一面墙：从 a 到 b（地面轮廓上的一条边），高 height，底在 y0。
 * 若 door 落在这条边上，墙被分成 左段 / 右段 / 门楣 三块，给门洞留出开口。
 * matFor(width, height) 决定这段墙用什么材质（落地层玻璃 / 上部幕墙）。
 * 返回 { meshes, materials }。
 */
function buildWall(a, b, y0, height, door, mats, matFor = facadeMaterial) {
  const group = new THREE.Group();
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const len = Math.hypot(dx, dz) || 1;
  const ux = dx / len;
  const uz = dz / len;
  const rotY = Math.atan2(-dz, dx); // BoxGeometry 的局部 x 轴转到 a→b 方向
  const cy = y0 + height / 2;

  // 沿边放一段：从 s 到 e（沿边距离）
  const piece = (s, e, top, bottom, thick, depthOffset = 0) => {
    const L = e - s;
    if (L < 0.05 || top - bottom < 0.05) return null;
    const h = top - bottom;
    const mat = matFor(L, h);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(L, h, thick), mat);
    const mx = a[0] + ux * (s + L / 2);
    const mz = a[1] + uz * (s + L / 2);
    mesh.position.set(mx, bottom + h / 2, mz);
    mesh.rotation.y = rotY;
    mesh.userData = { kind: 'wall' };
    group.add(mesh);
    mats.push(mat);
    return mesh;
  };

  if (!door) {
    piece(0, len, y0 + height, y0, WALL_T);
    return group;
  }

  // 门洞：在边上的投影位置 t，宽 door.width，从地面到 door.height
  const t = Math.max(0, Math.min(len, door.t));
  const ds = t - door.width / 2;
  const de = t + door.width / 2;
  piece(0, ds, y0 + height, y0, WALL_T);
  piece(de, len, y0 + height, y0, WALL_T);
  piece(ds, de, y0 + height, y0 + door.height, DOOR_DEPTH); // 门楣
  return group;
}

export function createShell(scene) {
  const group = new THREE.Group();
  group.userData = { kind: 'shell' };
  const mats = [];           // 所有外壳材质：剖切时统一挂裁剪平面
  const clipMats = [];       // 走剖切的材质（玻璃门除外：门洞本来就透）
  const entranceMeshes = [];
  const parapets = [];
  const roofs = [];

  const baseY = LEVELS[0].y;                                  // 1F 地面
  const topY = LEVELS[LEVELS.length - 1].y + FLOOR_H;           // 8F 之上一个层高 = 屋顶面
  const wallH = topY - baseY;

  for (const block of MASSING) {
    const poly = block.footprint;
    const n = poly.length;

    // —— 四面墙：每条边一面；离入口最近的那条边开门洞 ——
    const doors = ENTRANCES;
    let wallGroup = new THREE.Group();    let best = { dist: Infinity, edge: -1, entrance: null, t: 0 };
    for (let i = 0; i < n; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % n];
      for (const e of doors) {
        const dx = b[0] - a[0];
        const dz = b[1] - a[1];
        const len2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((e.x - a[0]) * dx + (e.z - a[1]) * dz) / len2));
        const px = a[0] + dx * t;
        const pz = a[1] + dz * t;
        const dist = Math.hypot(e.x - px, e.z - pz);
        if (dist < best.dist) best = { dist, edge: i, entrance: e, t: t * Math.sqrt(len2), px, pz };
      }
    }

    for (let i = 0; i < n; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % n];
      const door = best.edge === i
        ? { t: best.t, width: best.entrance.width, height: best.entrance.height }
        : null;
      // 落地层与上部两段材质不同（临街玻璃 / 幕墙分带）：门洞只开在落地层。
      // 门高 4m = 一个层高，正好落在落地段内；门楣那段高度为 0，piece() 自己会跳过。
      wallGroup.add(buildWall(a, b, baseY, FLOOR_H, door, mats, retailMaterial));
      wallGroup.add(buildWall(a, b, baseY + FLOOR_H, wallH - FLOOR_H, null, mats, facadeMaterial));
    }
    group.add(wallGroup);

    // —— 屋顶：整块盖住平面轮廓 ——
    const roofShape = new THREE.Shape();
    poly.forEach(([x, z], i) => (i === 0 ? roofShape.moveTo(x, z) : roofShape.lineTo(x, z)));
    roofShape.closePath();
    const roofMat = new THREE.MeshStandardMaterial({ color: 0xd8d2c6, roughness: 0.92, side: THREE.DoubleSide });
    const roof = new THREE.Mesh(new THREE.ShapeGeometry(roofShape), roofMat);
    roof.rotation.x = Math.PI / 2;
    roof.position.y = topY;
    roof.userData = { kind: 'roof' };
    mats.push(roofMat);
    clipMats.push(roofMat);
    roofs.push(roof);
    group.add(roof);

    // 屋顶女儿墙：一圈薄板，从斜上方看给建筑一个收边（缺了会像纸片）
    const parapetMat = new THREE.MeshStandardMaterial({ color: 0xe4ded2, roughness: 0.9, side: THREE.DoubleSide });
    mats.push(parapetMat);
    clipMats.push(parapetMat);
    for (let i = 0; i < n; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % n];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      const p = new THREE.Mesh(new THREE.BoxGeometry(len, PARAPET_H, 0.3), parapetMat);
      p.position.set((a[0] + b[0]) / 2, topY + PARAPET_H / 2, (a[1] + b[1]) / 2);
      p.rotation.y = Math.atan2(-dz, dx);
      p.userData = { kind: 'parapet' };
      parapets.push(p);
      group.add(p);
    }

    // —— 入口：门洞里的玻璃门 + 雨棚 + 「入口」招牌 ——
    if (best.entrance) {
      const e = best.entrance;
      // 门的朝外法线：由边向量右转得到（轮廓顺时针时指向外侧）
      const a = poly[best.edge];
      const b = poly[(best.edge + 1) % n];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len = Math.hypot(dx, dz) || 1;
      let nx = dz / len;
      let nz = -dx / len;
      // 外侧 = 远离体块中心的那一侧
      const cx = poly.reduce((s, p) => s + p[0], 0) / n;
      const cz = poly.reduce((s, p) => s + p[1], 0) / n;
      if (nx * (best.px - cx) + nz * (best.pz - cz) < 0) { nx = -nx; nz = -nz; }

      const doorMat = new THREE.MeshStandardMaterial({
        color: 0x9fc4d8, transparent: true, opacity: 0.35, roughness: 0.15, metalness: 0.2,
      });
      const door = new THREE.Mesh(new THREE.PlaneGeometry(e.width, e.height), doorMat);
      door.position.set(best.px, baseY + e.height / 2, best.pz);
      door.rotation.y = Math.atan2(nx, nz);
      door.userData = { kind: 'entrance', entranceId: e.id };
      entranceMeshes.push(door);
      group.add(door);

      // 雨棚：从门洞往外伸 3m 的一块薄板
      const canopyMat = new THREE.MeshStandardMaterial({ color: 0xe4ded2, roughness: 0.9 });
      const canopy = new THREE.Mesh(new THREE.BoxGeometry(e.width + 2, 0.25, 3), canopyMat);
      canopy.position.set(best.px + nx * 1.5, baseY + e.height + 0.6, best.pz + nz * 1.5);
      canopy.rotation.y = Math.atan2(nx, nz);
      canopy.userData = { kind: 'entrance-canopy' };
      mats.push(canopyMat);
      group.add(canopy);

      // 「主入口」招牌：挂在门楣外侧
      const signTex = createSignTexture({ name: e.label, category: '', _floorLabel: '' });
      const signMat = new THREE.MeshStandardMaterial({
        map: signTex, emissiveMap: signTex, emissive: 0xffffff, emissiveIntensity: 0.9, roughness: 0.6,
      });
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(6, 1.2), signMat);
      sign.position.set(best.px + nx * 0.35, baseY + e.height + 1.9, best.pz + nz * 0.35);
      sign.rotation.y = Math.atan2(nx, nz);
      sign.userData = { kind: 'entrance', entranceId: e.id };
      entranceMeshes.push(sign);
      mats.push(signMat);
      group.add(sign);
    }
  }

  scene.add(group);

  // —— 剖切：两个裁剪平面，切掉体块中心 +x / +z 两侧，朝向初始机位的两面墙就没了 ——
  // 只挂在外壳材质上，楼板和铺位不受影响（D013 的娃娃屋效果）。
  const all = MASSING.flatMap((b) => b.footprint);
  const ccx = all.reduce((s, p) => s + p[0], 0) / all.length;
  const ccz = all.reduce((s, p) => s + p[1], 0) / all.length;
  const planes = [
    new THREE.Plane(new THREE.Vector3(-1, 0, 0), ccx),
    new THREE.Plane(new THREE.Vector3(0, 0, -1), ccz),
  ];

  function setCutaway(on) {
    for (const m of mats) {
      m.clippingPlanes = on ? planes : [];
      m.needsUpdate = true; // 挂/摘裁剪平面都要重编译着色器
    }
  }

  return {
    group,
    setVisible(v) { group.visible = v; },
    entranceMeshes,
    // 切单层时把屋顶收起来：相机在楼层上方俯视，屋顶正好横在视线上。
    setRoofVisible(v) { for (const r of roofs) r.visible = v; },
    // 剖切开关（D013 的娃娃屋效果），默认关闭。需 renderer.localClippingEnabled = true。
    setCutaway,
    // 降级用：只留墙，去掉女儿墙（远景细节）
    setDetailLevel(level) {
      for (const p of parapets) p.visible = level < 2;
    },
  };
}
