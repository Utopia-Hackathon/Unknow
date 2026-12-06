import * as THREE from 'three';

// 视觉升级模块（本地试验，2026-12-06）。
// 目标：让新建模（planApp.js + planScene.js 驱动）从「灰模观感」升级为有氛围的商场预览。
// 只改材质 / 灯光 / 加氛围物件；不改几何布局、不改 plan.json 数据、不动导览导航逻辑。
// 通过 ?vis=high 开启，默认不加载 → A13 取证与既有验收读数保持不变。
//
// 真实性边界：新增元素都是氛围增强（天空/地面/灯带/绿植/幕墙质感），
// 不新增塔楼、不宣称精确复刻，只提升「像不像商场」的观感。

const mark = (o) => { o.userData = { ...o.userData, visualUpgrade: true }; return o; };

// ——— 1. 渐变天空 ———
function makeSky(scene, camera) {
  const sky = mark(new THREE.Mesh(
    new THREE.SphereGeometry(700, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
      uniforms: {
        topColor: { value: new THREE.Color(0x1a3a6b) },
        midColor: { value: new THREE.Color(0x6ba3c9) },
        horizon: { value: new THREE.Color(0xf2c184) },
        bottomColor: { value: new THREE.Color(0x2a2f38) },
      },
      vertexShader: `varying vec3 vDir;
        void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `varying vec3 vDir;
        uniform vec3 topColor, midColor, horizon, bottomColor;
        void main(){
          float h = vDir.y;
          // 暖色只压在很窄的地平线带；俯视时画面上方也不会整片橙
          vec3 c = mix(midColor, topColor, smoothstep(0.0, 0.6, h));
          float band = 1.0 - smoothstep(0.0, 0.12, abs(h));
          c = mix(c, horizon, band * 0.75);
          c = mix(bottomColor, c, smoothstep(-0.35, -0.02, h));
          gl_FragColor = vec4(c, 1.0);
        }`,
    })
  ));
  sky.onBeforeRender = () => sky.position.copy(camera.position);
  sky.renderOrder = -1000;
  sky.frustumCulled = false;
  scene.add(sky);
  scene.fog = new THREE.FogExp2(0x1b2740, 0.0014);
  return sky;
}

// ——— 2. 广场地面（石板铺装） ———
function plazaTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const x = c.getContext('2d');
  x.fillStyle = '#4a4f56'; x.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 512; i += 64) {
    for (let j = 0; j < 512; j += 64) {
      const shift = (j / 64) % 2 ? 32 : 0;
      x.fillStyle = ((i / 64 + j / 64) % 2 === 0) ? '#585e66' : '#50565e';
      x.fillRect(i + shift + 1, j + 1, 62, 62);
      x.fillStyle = 'rgba(255,255,255,.03)'; x.fillRect(i + shift + 3, j + 3, 58, 4);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(18, 18);
  t.anisotropy = 8;
  return t;
}

function makeGround(scene, baseY) {
  const ground = mark(new THREE.Mesh(
    new THREE.PlaneGeometry(500, 500),
    new THREE.MeshStandardMaterial({ map: plazaTexture(), roughness: 0.95, metalness: 0.02 })
  ));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = baseY - 0.15;
  scene.add(ground);
}

// ——— 3. 灯光：暖主光 + 冷补光 ———
function enhanceLights(scene) {
  const warm = mark(new THREE.DirectionalLight(0xffd2a0, 0.9));
  warm.position.set(40, 52, 60); scene.add(warm);
  const fill = mark(new THREE.DirectionalLight(0x9fc4ff, 0.4));
  fill.position.set(-46, 30, -28); scene.add(fill);
  scene.traverse((o) => {
    if (o.isAmbientLight) o.intensity = 0.4;
    if (o.isHemisphereLight) o.intensity = 0.6;
  });
}

// ——— 4. 远景城市剪影 ———
function makeSkyline(scene, baseY) {
  let seed = 20261206;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const group = mark(new THREE.Group());
  // 远景用 Basic 材质：不受暖主光影响，避免被照成橙色大板；保持暗蓝灰退到背景
  const mat = new THREE.MeshBasicMaterial({ color: 0x273243, fog: true });
  const litMat = new THREE.MeshBasicMaterial({ color: 0x344257, fog: true });
  for (let i = 0; i < 16; i++) {
    const ang = (i / 16) * Math.PI * 2 + rnd() * 0.3;
    const r = 180 + rnd() * 120;          // 推远，退成天际线剪影
    const w = 12 + rnd() * 20, d = 12 + rnd() * 20, h = 10 + rnd() * 28; // 压矮
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), i % 3 === 0 ? litMat : mat);
    b.position.set(Math.cos(ang) * r, baseY + h / 2 - 4, Math.sin(ang) * r);
    group.add(b);
  }
  scene.add(group);
}

// ——— 5. 材质改色：灰模 → 暖色商场 ———
// 共享材质，遍历一次改到即可。按当前颜色精确匹配，避免误伤。
function enhanceMaterials(model) {
  const seen = new Set();
  let changed = 0;
  model.group.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      if (!m.color || seen.has(m.uuid)) continue;
      seen.add(m.uuid);
      const hex = m.color.getHex();
      let next = null;
      if (hex === 0x9c93c4) next = 0xb08a6a;       // shopA 淡紫 → 暖木棕
      else if (hex === 0x8b94a6) next = 0xa89984;  // shopB 蓝灰 → 暖灰
      else if (hex === 0xc8ccd4) next = 0xe2ddd2;  // slab 冷灰 → 暖石
      else if (hex === 0xb4b9c3) next = 0xd0c9ba;  // corridor → 浅米
      else if (hex === 0x6f7683) next = 0x8a8274;  // ledge → 暖灰
      else if (hex === 0xd9d5cc) next = 0xcfc8ba;  // 外墙米白 → 暖灰石
      else if (hex === 0xc7c2b8) next = 0xbdb5a6;  // 屋顶 → 暖灰
      else if (hex === 0x66879e) next = 0x5d7f96;  // 幕墙玻璃 → 深蓝灰
      if (next !== null) { m.color.setHex(next); changed++; }
    }
  });
  return changed;
}

// ——— 6. 楼层灯带：沿每层楼板轮廓描边（提升纵向层次） ———
function makeLightBands(model) {
  const group = mark(new THREE.Group());
  const lineMat = new THREE.LineBasicMaterial({ color: 0xffd08a, transparent: true, opacity: 0.55, fog: false });
  for (const floor of model.floors) {
    const y = floor.baseY ?? floor.y ?? null;
    if (typeof y !== 'number' || !floor.hull) continue;
    const pts = floor.hull.map(([x, z]) => new THREE.Vector3(x, y + 0.06, z));
    if (pts.length < 2) continue;
    pts.push(pts[0].clone());
    group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), lineMat));
  }
  if (group.children.length) model.group.add(group);
  return group.children.length;
}

export function applyVisualUpgrade(view) {
  const { scene, camera, model } = view;
  makeSky(scene, camera);
  const baseY = 0; // 新页 1F 地面在 y=0（floorBaseY(0)）
  makeGround(scene, baseY);
  enhanceLights(scene);
  // 远景剪影在俯视机位下只会变成孤立的板子，关闭（保留函数备查，不调用）
  // makeSkyline(scene, baseY);
  const matsChanged = enhanceMaterials(model);
  const bands = makeLightBands(model);
  scene.userData.visualUpgrade = true;
  return { applied: true, matsChanged, bands };
}
