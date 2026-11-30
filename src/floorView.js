import * as THREE from 'three';
import { getLayout } from './floorPlan.js';
import { LEVELS, BOUNDS, VERTICAL_CORES, FLOOR_H, MASSING } from './building.js';

// 楼层可见性 + 楼板几何。D007 / 契约 §四 setFloor：只切可见性，不重建场景。
//
// 重整前所有楼层共用一块 ExtrudeGeometry（floorPlan.OUTLINE 挖 ATRIUM），三层长一个样。
// 现在每层按 building.LEVELS + floorLayouts 各自建：轮廓、中庭、岛台、补板都来自该层判读。
//
// setFloor 接受任意场景层（f1–f8）或 'all'。楼层按钮只列 selectable 的 6–8F（A13），
// 但入口进入、跨层导航、第一人称都会切到 1–5F，所以这里不限制。
//
// 三个已知坑：
//   1. 楼板顶面在 level.y + 0.15（板厚 0.3），叠加层画在 +0.04 会被吞掉；
//   2. 运行时改 material.transparent 必须 needsUpdate = true，否则着色器不重编译；
//   3. Raycaster 不跳过 visible=false 的对象，调用方要自己过滤隐藏楼层。

export const FLOOR_TOPS = {}; // levelId -> y（楼板顶面高度），供 guide.js 画光圈用

const SLAB_THICKNESS = 0.3;

// 多边形挤出成薄板（带可选的洞）。洞可以是椭圆 {cx,cz,rx,rz}（中庭）或矩形 {x0,x1,z0,z1}（扶梯核开口）。
// Extrude 在 XY 平面挤出 +Z，rotateX(π/2) 之后 (u, v, w) → (u, -w, v)，
// 所以 shape 直接传 (x, z)，挤出方向自然朝下（y ∈ [-t, 0]）。
function slabGeometry(poly, holes = []) {
  const shape = new THREE.Shape();
  poly.forEach(([x, z], i) => (i === 0 ? shape.moveTo(x, z) : shape.lineTo(x, z)));
  shape.closePath();
  for (const h of holes) {
    const hole = new THREE.Path();
    if (h.rx !== undefined) {
      hole.absellipse(h.cx, h.cz, h.rx, h.rz, 0, Math.PI * 2, true);
    } else {
      hole.moveTo(h.x0, h.z0);
      hole.lineTo(h.x1, h.z0);
      hole.lineTo(h.x1, h.z1);
      hole.lineTo(h.x0, h.z1);
      hole.closePath();
    }
    shape.holes.push(hole);
  }
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: SLAB_THICKNESS,
    bevelEnabled: false,
    curveSegments: 48,
  });
  geo.rotateX(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

// 地砖纹理：纯色楼板看起来像一块塑料板，加了分格才像商场地面。
// 一格 1.2m，浅缝深砖，靠 UV 重复铺满，不用贴大图。
function createFloorTiles() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#333a45';
  ctx.fillRect(0, 0, 128, 128);
  // 砖面轻微色差，避免整片死平
  ctx.fillStyle = '#363d49';
  ctx.fillRect(2, 2, 60, 60);
  ctx.fillRect(66, 66, 60, 60);
  ctx.fillStyle = '#2e3540';
  ctx.fillRect(66, 2, 60, 60);
  ctx.fillRect(2, 66, 60, 60);
  // 缝
  ctx.strokeStyle = 'rgba(15,20,28,.85)';
  ctx.lineWidth = 2;
  ctx.strokeRect(0, 0, 64, 64);
  ctx.strokeRect(64, 0, 64, 64);
  ctx.strokeRect(0, 64, 64, 64);
  ctx.strokeRect(64, 64, 64, 64);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

/**
 * @param {object[]} levels  building.LEVELS
 * @param {THREE.Scene} scene
 * @param {object} [opts] 保留参数位（补板已由 floorPlan.registerPoints 并入布局）
 */
export function createFloorView(levels, scene) {
  const frames = new Map();  // levelId -> { slabMeshes, surfaceMats, markers, rails, pointGroup, backdropGroup }
  const tiles = createFloorTiles();
  // ExtrudeGeometry 的 UV 直接用米做单位（WorldUVGenerator），所以 repeat = 1/砖格边长。
  tiles.repeat.set(1 / 1.2, 1 / 1.2);

  const ringGeo = new THREE.RingGeometry(0.94, 1.0, 72);
  const handGeo = new THREE.RingGeometry(0.985, 1.015, 96);
  const postGeo = new THREE.BoxGeometry(0.08, 1.05, 0.08);

  for (const level of levels) {
    const L = getLayout(level.id);
    const top = level.y + SLAB_THICKNESS / 2;
    FLOOR_TOPS[level.id] = top;

    // —— 楼板：轮廓挖中庭 + 补板 + 岛台 ——
    const slabMeshes = [];
    const surfaceMats = [];
    const addSlab = (geo, y) => {
      const mat = new THREE.MeshStandardMaterial({
        map: tiles, color: 0xffffff, transparent: true, opacity: 1,
        side: THREE.DoubleSide, roughness: 0.88, metalness: 0.04,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(0, y, 0);
      mesh.userData = { kind: 'slab', floorId: level.id };
      scene.add(mesh);
      slabMeshes.push(mesh);
      surfaceMats.push(mat);
    };
    // 楼板在扶梯核处开方口：扶梯斜升段从这穿过去，镜头沿扶梯上升时不再隔着楼板
    const coreHoles = VERTICAL_CORES
      .filter((c) => c.type === 'escalator' && c.floors.includes(level.id))
      .map((c) => ({ x0: c.x - 1.6, x1: c.x + 1.6, z0: c.z - 1.6, z1: c.z + 1.6 }));
    addSlab(slabGeometry(L.outline, [L.atrium, ...coreHoles]), top);
    // 补板压低 1cm，避免与主楼板重叠处 z-fighting
    for (const p of L.patches) {
      addSlab(slabGeometry(p.polygon), top - 0.01);
    }
    for (const isl of L.islands) {
      addSlab(slabGeometry(isl.polygon), top);
    }

    // —— 吊顶：第一人称时必须有一层天花 ——
    // 单层视图里屋顶是收起来的（俯视要走光），所以从楼里抬头看到的是夜空，
    // 读起来像「只有一块地板浮在空中」。吊顶放在上一层楼板的底面高度（8F 就是屋顶面），
    // 挖掉中庭洞与扶梯口，和楼板同一套几何；只给第一人称开（总览俯视会被它挡住）。
    // 材质带一点自发光：室内没有顶灯，纯靠环境光会把天花压成一块黑。
    const ceiling = new THREE.Mesh(
      slabGeometry(L.outline, [L.atrium, ...coreHoles]),
      new THREE.MeshStandardMaterial({
        color: 0xd6d0c2, roughness: 0.92, metalness: 0.02,
        emissive: 0x4a4234, emissiveIntensity: 0.55, side: THREE.DoubleSide,
      })
    );
    ceiling.position.set(0, level.y + FLOOR_H - 0.05, 0);
    ceiling.userData = { kind: 'ceiling', floorId: level.id };
    ceiling.visible = false;
    scene.add(ceiling);

    // —— 裙板：判读轮廓比外墙小时，轮廓与外墙之间有一条「没楼板的空带」——
    //    判读轮廓是照斜拍导览牌取的，普遍比实际楼板小一圈（1F 南侧实测差约 6m）。
    //    站在楼里回头看到的就是一条通往楼下的黑洞。这里在外壳footprint 上铺一块低 8cm 的暗色板，
    //    空带里看到的是「低一阶的暗地面」，不再是空洞；真楼板在的地方被盖住，看不见它。
    //    只在单层视图开：'全部' 视图楼板是半透明的，多一层暗板会把整个剖切视图压黑。
    const skirt = new THREE.Mesh(
      slabGeometry(MASSING[0].footprint, [L.atrium]),
      new THREE.MeshStandardMaterial({
        map: tiles, color: 0x6d7480, roughness: 0.95, metalness: 0.02, side: THREE.DoubleSide,
      })
    );
    skirt.position.set(0, top - 0.08, 0);
    skirt.userData = { kind: 'skirt', floorId: level.id };
    skirt.visible = false;
    scene.add(skirt);

    // —— 中庭边缘光带：贴着洞口走一圈，读作中庭栏杆的灯 ——
    const ring = new THREE.Mesh(ringGeo, new THREE.MeshStandardMaterial({
      color: 0x3a3325, emissive: 0xd9b46a, emissiveIntensity: 0.5,
      side: THREE.DoubleSide, transparent: true, opacity: 0.9,
    }));
    ring.rotation.x = -Math.PI / 2;
    ring.scale.set(L.atrium.rx, L.atrium.rz, 1);
    ring.position.set(L.atrium.cx, top + 0.02, L.atrium.cz);
    ring.userData.floorId = level.id;
    scene.add(ring);

    // —— 中庭栏杆：矮柱一圈 + 顶部扶手。有栏杆才读得出「这是中庭」——
    //    柱子用 InstancedMesh，8 层 × 28 根也只是一个 draw call。
    const rails = new THREE.Group();
    rails.userData = { kind: 'rails', floorId: level.id };
    const postMat = new THREE.MeshStandardMaterial({
      color: 0x5b6474, roughness: 0.5, metalness: 0.4,
      emissive: 0x1a2230, emissiveIntensity: 0.4,
    });
    const POSTS = 28;
    const posts = new THREE.InstancedMesh(postGeo, postMat, POSTS);
    const m = new THREE.Matrix4();
    for (let i = 0; i < POSTS; i++) {
      const a = (i / POSTS) * Math.PI * 2;
      m.makeTranslation(
        L.atrium.cx + Math.cos(a) * L.atrium.rx,
        top + 0.52,
        L.atrium.cz + Math.sin(a) * L.atrium.rz
      );
      posts.setMatrixAt(i, m);
    }
    posts.instanceMatrix.needsUpdate = true;
    rails.add(posts);
    const hand = new THREE.Mesh(handGeo, new THREE.MeshStandardMaterial({ color: 0x7a8494, roughness: 0.4, metalness: 0.5 }));
    hand.rotation.x = -Math.PI / 2;
    hand.scale.set(L.atrium.rx, L.atrium.rz, 1);
    hand.position.set(L.atrium.cx, top + 1.02, L.atrium.cz);
    rails.add(hand);
    scene.add(rails);

    // —— 中庭井衬：只看单层时，洞口往下不能露出外墙内侧的幕墙横条纹（读起来像一口条纹井）——
    //    在洞里挂 5m 深的暗色井筒 + 底盖，读作「下面还有楼」。「全部」视图不显示，免得挡住下层。
    const liner = new THREE.Group();
    liner.userData = { kind: 'atrium-liner', floorId: level.id };
    const linerMat = new THREE.MeshStandardMaterial({ color: 0x0d1219, roughness: 1, side: THREE.BackSide });
    const tubeH = 5;
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, tubeH, 48, 1, true), linerMat);
    // 圆柱几何本身已是 tubeH 高，只缩放水平截面成椭圆——y 再乘 tubeH 会变成 25m 高的黑墙
  tube.scale.set(L.atrium.rx, 1, L.atrium.rz);
    tube.position.set(L.atrium.cx, top - tubeH / 2, L.atrium.cz);
    liner.add(tube);
    const cap = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.MeshStandardMaterial({ color: 0x0d1219, roughness: 1 }));
    cap.rotation.x = -Math.PI / 2;
    cap.scale.set(L.atrium.rx, L.atrium.rz, 1);
    cap.position.set(L.atrium.cx, top - tubeH, L.atrium.cz);
    liner.add(cap);
    scene.add(liner);

    // —— 铺位分组：契约点位与背景铺位分开，便于「总览只显示点位」——
    const pointGroup = new THREE.Group();
    pointGroup.position.y = top;
    pointGroup.userData = { floorId: level.id, kind: 'point-group' };
    scene.add(pointGroup);
    const backdropGroup = new THREE.Group();
    backdropGroup.position.y = top;
    backdropGroup.userData = { floorId: level.id, kind: 'backdrop-group' };
    scene.add(backdropGroup);

    frames.set(level.id, { slabMeshes, surfaceMats, ring, rails, liner, ceiling, skirt, pointGroup, backdropGroup });
  }

  let current = 'all';
  let detailLevel = 0;
  let cutaway = false;
  let ceilingOn = false;  // 只在第一人称开：总览俯视会被吊顶挡住

  /**
   * 切层。floorId 为 'all' 或任一场景层。
   * @param {string} floorId
   * @param {{showShops?: boolean}} [opts] 'all' 视图下是否显示背景铺位
   *   （封闭外壳里看不到内部，默认不画；剖切视图与跨层导航途中才画）
   */
  function setFloor(floorId, { showShops = false } = {}) {
    if (floorId !== 'all' && !frames.has(floorId)) return false;
    current = floorId;
    const isAll = floorId === 'all';

    for (const [id, fr] of frames) {
      const visible = isAll || id === floorId;
      for (const mesh of fr.slabMeshes) mesh.visible = visible;
      fr.ring.visible = visible;
      fr.rails.visible = visible;
      fr.liner.visible = visible && !isAll;
      fr.ceiling.visible = visible && ceilingOn && !isAll;
      fr.skirt.visible = visible && !isAll;
      fr.pointGroup.visible = visible;
      fr.backdropGroup.visible = visible && (!isAll || showShops);

      // 「全部」视图：楼板要能透过去看下层——摘掉贴图、换浅色半透明；单层再挂回去。
      for (const mat of fr.surfaceMats) {
        const wantTransparent = isAll;
        if (mat.transparent !== wantTransparent) {
          mat.transparent = wantTransparent;
          mat.needsUpdate = true; // 坑 2：必须重编译着色器
        }
        if (wantTransparent) {
          mat.map = null;
          mat.color.setHex(0x9fb0c6);
          mat.opacity = 0.16;
        } else {
          mat.map = tiles;
          mat.color.setHex(0xffffff);
          mat.opacity = 1;
        }
        mat.needsUpdate = true;
        mat.depthWrite = !wantTransparent; // 半透明叠多层会互相遮挡
      }
    }
    applyDetail();
    return true;
  }

  // L2 降档钩子：中庭光带是纯装饰，掉帧时先关它
  function applyDetail() {
    for (const [, fr] of frames) {
      fr.ring.visible = detailLevel < 2 && (current === 'all' || fr.ring.userData.floorId === current);
    }
  }

  function setDetailLevel(level) {
    detailLevel = level;
    applyDetail();
  }

  /**
   * 吊顶开关（第一人称用）。关的时候楼板/铺位照常，只是抬头能看到夜空。
   * 吊顶与「全部」视图互斥：俯视时天花正好横在相机与楼板之间。
   */
  function setCeilingVisible(on) {
    ceilingOn = !!on;
    for (const [id, fr] of frames) {
      fr.ceiling.visible = ceilingOn && current !== 'all' && current === id;
    }
  }

  return {
    setFloor,
    setDetailLevel,
    setCeilingVisible,
    getCeilingVisible: () => ceilingOn,
    getDetailLevel: () => detailLevel,
    getFloor: () => current,
    getGroup: (floorId) => frames.get(floorId)?.pointGroup,
    getBackdropGroup: (floorId) => frames.get(floorId)?.backdropGroup,
    getFloorTop: (floorId) => FLOOR_TOPS[floorId],
    floors: () => [...frames.keys()],
    bounds: BOUNDS,
  };
}
