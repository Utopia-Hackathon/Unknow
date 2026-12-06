// 商业呈现层 · 程序化 PBR 材质库
// 所有贴图在运行时用 Canvas 生成，不依赖外部图片，保证单文件可离线双击打开。
// UV 口径：宿主 ExtrudeGeometry / ShapeGeometry 用「米制 UV」，repeat 取 0.1~0.3；
//          BoxGeometry / PlaneGeometry 用 0..1 UV，repeat 取 1~26。两者绝不能混。
import * as THREE from 'three';

const REGISTRY = [];          // 可随昼夜切换的材质登记表
let anisotropy = 8;

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return { c, x: c.getContext('2d') };
}
function toTexture(c, rx = 1, ry = 1, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.anisotropy = anisotropy;
  t.needsUpdate = true;
  return t;
}
function noise(x, w, h, amount = 12, alpha = 0.05) {
  for (let i = 0; i < amount * 90; i++) {
    const px = Math.random() * w, py = Math.random() * h;
    x.fillStyle = `rgba(0,0,0,${Math.random() * alpha})`;
    x.fillRect(px, py, 1 + Math.random() * 2, 1 + Math.random() * 2);
  }
}

/* ── 米制 UV 贴图（每 4~8 米一个循环） ─────────────────────────── */
function stoneFloorTexture() {
  const { c, x } = makeCanvas(512, 512);
  x.fillStyle = '#d8d3c8'; x.fillRect(0, 0, 512, 512);
  const g = x.createLinearGradient(0, 0, 512, 512);
  g.addColorStop(0, 'rgba(255,255,255,.16)'); g.addColorStop(1, 'rgba(90,80,70,.10)');
  x.fillStyle = g; x.fillRect(0, 0, 512, 512);
  const cols = ['#b9b2a4', '#a8a196', '#e7e3da', '#928a7c', '#cfc7b8', '#8d8f8a'];
  for (let i = 0; i < 620; i++) {
    const px = Math.random() * 512, py = Math.random() * 512, r = 1.5 + Math.random() * 6;
    x.save(); x.translate(px, py); x.rotate(Math.random() * Math.PI);
    x.beginPath(); x.ellipse(0, 0, r, r * (0.4 + Math.random() * 0.6), 0, 0, Math.PI * 2);
    x.fillStyle = cols[(Math.random() * cols.length) | 0]; x.globalAlpha = 0.35 + Math.random() * 0.35;
    x.fill(); x.restore();
  }
  x.globalAlpha = 1;
  x.strokeStyle = 'rgba(90,84,74,.28)'; x.lineWidth = 2.4;
  for (let i = 0; i <= 512; i += 128) {
    x.beginPath(); x.moveTo(i, 0); x.lineTo(i, 512); x.stroke();
    x.beginPath(); x.moveTo(0, i); x.lineTo(512, i); x.stroke();
  }
  noise(x, 512, 512, 10, 0.05);
  return c;
}
function ceilingTexture() {
  const { c, x } = makeCanvas(512, 512);
  x.fillStyle = '#2a2f36'; x.fillRect(0, 0, 512, 512);
  x.strokeStyle = 'rgba(160,170,180,.22)'; x.lineWidth = 3;
  for (let i = 0; i <= 512; i += 64) {
    x.beginPath(); x.moveTo(i, 0); x.lineTo(i, 512); x.stroke();
    x.beginPath(); x.moveTo(0, i); x.lineTo(512, i); x.stroke();
  }
  for (let i = 32; i < 512; i += 128) for (let j = 32; j < 512; j += 128) {
    const g = x.createRadialGradient(i, j, 2, i, j, 15);
    g.addColorStop(0, '#fff3d0'); g.addColorStop(0.4, '#8d8572'); g.addColorStop(1, '#2a2f36');
    x.fillStyle = g; x.beginPath(); x.arc(i, j, 13, 0, Math.PI * 2); x.fill();
  }
  return c;
}
function woodTexture() {
  const { c, x } = makeCanvas(256, 256);
  x.fillStyle = '#6b4a30'; x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 90; i++) {
    const y = Math.random() * 256;
    x.strokeStyle = `rgba(${30 + Math.random() * 50},${18 + Math.random() * 30},10,${0.08 + Math.random() * 0.2})`;
    x.lineWidth = 0.6 + Math.random() * 2.4;
    x.beginPath(); x.moveTo(0, y);
    for (let px = 0; px <= 256; px += 16) x.lineTo(px, y + Math.sin(px * 0.05 + i) * 3);
    x.stroke();
  }
  return c;
}

/* ── 0..1 UV 贴图（每个构件一张完整图） ────────────────────────── */
function curtainWallTexture() {
  const { c, x } = makeCanvas(512, 512);
  const g = x.createLinearGradient(0, 0, 512, 512);
  g.addColorStop(0, '#243747'); g.addColorStop(0.45, '#43617a'); g.addColorStop(1, '#1a2a38');
  x.fillStyle = g; x.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 8; i++) for (let j = 0; j < 6; j++) {
    x.fillStyle = `rgba(150,195,220,${0.06 + Math.random() * 0.14})`;
    x.fillRect(i * 64 + 3, j * 85.33 + 3, 58, 79);
  }
  for (let k = -2; k < 8; k++) {
    x.save(); x.translate(k * 90, 0); x.rotate(-0.32);
    const lg = x.createLinearGradient(0, 0, 42, 0);
    lg.addColorStop(0, 'rgba(255,255,255,0)');
    lg.addColorStop(0.5, 'rgba(220,240,255,.13)');
    lg.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = lg; x.fillRect(0, -220, 42, 900); x.restore();
  }
  x.fillStyle = '#0c141c';
  for (let i = 0; i <= 512; i += 64) x.fillRect(i - 2, 0, 4, 512);
  for (let j = 0; j <= 512; j += 85.33) x.fillRect(0, j - 2, 512, 4);
  return c;
}
function brushedMetalTexture(base = '#b9a071') {
  const { c, x } = makeCanvas(256, 256);
  x.fillStyle = base; x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 900; i++) {
    const y = Math.random() * 256;
    x.strokeStyle = `rgba(255,255,255,${Math.random() * 0.10})`;
    x.lineWidth = Math.random() * 1.2;
    x.beginPath(); x.moveTo(0, y); x.lineTo(256, y + (Math.random() - 0.5) * 2); x.stroke();
  }
  return c;
}
function shopGlassTexture() {
  const { c, x } = makeCanvas(512, 256);
  const g = x.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, '#1b2630'); g.addColorStop(0.28, '#4a4436');
  g.addColorStop(0.75, '#8a7350'); g.addColorStop(1, '#241f19');
  x.fillStyle = g; x.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 9; i++) {
    x.fillStyle = `rgba(255,214,150,${0.05 + Math.random() * 0.13})`;
    x.fillRect(20 + i * 56, 60 + Math.random() * 60, 34, 120);
  }
  x.fillStyle = 'rgba(15,20,26,.55)';
  for (let i = 0; i <= 512; i += 64) x.fillRect(i - 2, 0, 4, 256);
  x.fillStyle = 'rgba(220,230,240,.10)'; x.fillRect(0, 0, 512, 12);
  x.fillStyle = '#1a1c20'; x.fillRect(0, 240, 512, 16);
  return c;
}
function plazaTexture() {
  const { c, x } = makeCanvas(512, 512);
  x.fillStyle = '#8e8b84'; x.fillRect(0, 0, 512, 512);
  x.strokeStyle = 'rgba(60,58,54,.45)'; x.lineWidth = 3;
  for (let i = 0; i <= 512; i += 64) {
    x.beginPath(); x.moveTo(i, 0); x.lineTo(i, 512); x.stroke();
    x.beginPath(); x.moveTo(0, i); x.lineTo(512, i); x.stroke();
  }
  noise(x, 512, 512, 16, 0.10);
  return c;
}
function asphaltTexture() {
  const { c, x } = makeCanvas(256, 256);
  x.fillStyle = '#25282c'; x.fillRect(0, 0, 256, 256);
  noise(x, 256, 256, 30, 0.22);
  return c;
}
function roofDeckTexture() {
  const { c, x } = makeCanvas(512, 512);
  x.fillStyle = '#5a6169'; x.fillRect(0, 0, 512, 512);
  const g = x.createLinearGradient(0, 0, 512, 512);
  g.addColorStop(0, 'rgba(255,255,255,.07)'); g.addColorStop(1, 'rgba(20,26,32,.12)');
  x.fillStyle = g; x.fillRect(0, 0, 512, 512);
  // 屋面大板分格（每格约 2m）
  x.strokeStyle = 'rgba(24,30,36,.55)'; x.lineWidth = 3;
  for (let i = 0; i <= 512; i += 128) {
    x.beginPath(); x.moveTo(i, 0); x.lineTo(i, 512); x.stroke();
    x.beginPath(); x.moveTo(0, i); x.lineTo(512, i); x.stroke();
  }
  // 设备区色块 / 检修盖板
  x.fillStyle = 'rgba(160,170,180,.13)';
  for (let i = 0; i < 16; i++) {
    const px = 24 + Math.random() * 440, py = 24 + Math.random() * 440;
    x.fillRect(px, py, 20 + Math.random() * 44, 14 + Math.random() * 30);
  }
  noise(x, 512, 512, 14, 0.09);
  return c;
}

/* ── 店铺招牌灯箱（真实店名） ──────────────────────────────────── */
export function signTexture(name, accent = '#d9b26a', sub = 'ZHENGHONG CITY') {
  const { c, x } = makeCanvas(1024, 224);
  const g = x.createLinearGradient(0, 0, 1024, 224);
  g.addColorStop(0, '#10141a'); g.addColorStop(0.55, '#1c222b'); g.addColorStop(1, '#0d1117');
  x.fillStyle = g; x.fillRect(0, 0, 1024, 224);
  x.strokeStyle = accent; x.lineWidth = 5; x.strokeRect(7, 7, 1010, 210);
  x.strokeStyle = 'rgba(255,255,255,.18)'; x.lineWidth = 1; x.strokeRect(15, 15, 994, 194);
  const lg = x.createLinearGradient(0, 0, 160, 0);
  lg.addColorStop(0, accent + '00'); lg.addColorStop(1, accent + '55');
  x.fillStyle = lg; x.fillRect(20, 20, 150, 184);
  const label = String(name || '').trim();
  const size = label.length > 16 ? 60 : label.length > 10 ? 76 : 96;
  x.font = `600 ${size}px "WenQuanYi Micro Hei", "Noto Sans CJK SC", system-ui, sans-serif`;
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.shadowColor = accent; x.shadowBlur = 26;
  x.fillStyle = '#f7f3ea'; x.fillText(label, 512, 98, 940);
  x.shadowBlur = 0;
  x.font = '500 25px system-ui, sans-serif';
  x.fillStyle = accent;
  x.fillText(sub, 512, 174, 900);
  return c;
}

function reg(mat, day = {}, night = {}) { REGISTRY.push({ mat, day, night }); return mat; }

export function buildMaterials(renderer) {
  anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  REGISTRY.length = 0;
  const M = {};

  const stoneMap = toTexture(stoneFloorTexture(), 0.3, 0.3);
  const ceilMap = toTexture(ceilingTexture(), 0.15, 0.15);
  const woodMap = toTexture(woodTexture(), 0.25, 0.25);
  const wallMap = toTexture(curtainWallTexture(), 1, 1);
  const metalMap = toTexture(brushedMetalTexture(), 1, 1);
  const glassMap = toTexture(shopGlassTexture(), 1, 1);
  const plazaMap = toTexture(plazaTexture(), 26, 26);
  const roadMap = toTexture(asphaltTexture(), 8, 8);
  const roofMap = toTexture(roofDeckTexture(), 0.10, 0.10);   // 米制 UV：约 10m 一循环

  M.floor = reg(new THREE.MeshStandardMaterial({
    map: stoneMap, color: 0xffffff, roughness: 0.36, metalness: 0.04,
    envMapIntensity: 0.8, side: THREE.DoubleSide,
  }), { color: 0xffffff }, { color: 0xa9adb6 });
  M.floorDining = reg(new THREE.MeshStandardMaterial({
    map: woodMap, color: 0xffffff, roughness: 0.55, metalness: 0.02, side: THREE.DoubleSide,
  }), { color: 0xffffff }, { color: 0xb5a89a });
  M.corridor = reg(new THREE.MeshStandardMaterial({
    map: stoneMap, color: 0xf2eee6, roughness: 0.42, side: THREE.DoubleSide,
  }), { color: 0xf2eee6 }, { color: 0x9fa3ac });
  M.shop = reg(new THREE.MeshStandardMaterial({
    color: 0xd8d2c8, roughness: 0.62, metalness: 0.08,
  }), { color: 0xd8d2c8 }, { color: 0x90939c });
  M.ceiling = reg(new THREE.MeshStandardMaterial({
    map: ceilMap, color: 0xb9bfc6, roughness: 0.8, metalness: 0.12, side: THREE.DoubleSide,
  }), { color: 0xb9bfc6 }, { color: 0x666c76 });

  // 大面墙不贴纹理：宿主 UV 类型混杂，靠 PBR 反射 + 现成竖梃横梃几何出幕墙质感
  M.wall = reg(new THREE.MeshStandardMaterial({
    color: 0x50697c, roughness: 0.24, metalness: 0.5,
    envMapIntensity: 1.45, side: THREE.DoubleSide,
  }), { color: 0x50697c }, { color: 0x46627d });
  M.tower = reg(new THREE.MeshStandardMaterial({
    color: 0x3e5b73, roughness: 0.17, metalness: 0.6, envMapIntensity: 1.85,
  }), { color: 0x3e5b73 }, { color: 0x375672 });
  M.spandrel = reg(new THREE.MeshStandardMaterial({
    map: wallMap, color: 0x9babb9, roughness: 0.35, metalness: 0.42,
    envMapIntensity: 1.2, side: THREE.DoubleSide,
  }), { color: 0x9babb9 }, { color: 0x44586b });

  M.roof = reg(new THREE.MeshStandardMaterial({
    map: roofMap, color: 0xc6ccd2, roughness: 0.78, metalness: 0.18,
    side: THREE.DoubleSide, envMapIntensity: 0.7,
  }), { color: 0xc6ccd2 }, { color: 0x565f6a });
  M.ledge = reg(new THREE.MeshStandardMaterial({
    color: 0xc9c3b6, roughness: 0.55, metalness: 0.06, side: THREE.DoubleSide,
  }), { color: 0xc9c3b6 }, { color: 0x8f9299 });
  M.trimMetal = reg(new THREE.MeshStandardMaterial({
    map: metalMap, color: 0xe6cd9a, roughness: 0.28, metalness: 0.88, envMapIntensity: 1.6,
  }), { color: 0xe6cd9a }, { color: 0xc2a470 });
  M.darkMetal = reg(new THREE.MeshStandardMaterial({
    color: 0x29313a, roughness: 0.38, metalness: 0.82, envMapIntensity: 1.2,
  }), { color: 0x29313a }, { color: 0x222a34 });

  M.glass = new THREE.MeshPhysicalMaterial({
    color: 0xbcd8e6, metalness: 0.0, roughness: 0.08,
    transmission: 0.82, thickness: 0.35, ior: 1.46,
    transparent: true, opacity: 0.72, side: THREE.DoubleSide,
    envMapIntensity: 1.7, clearcoat: 0.9, clearcoatRoughness: 0.06,
  });
  M.railGlass = new THREE.MeshPhysicalMaterial({
    color: 0xa9c8d6, metalness: 0.05, roughness: 0.12,
    transmission: 0.68, thickness: 0.2, ior: 1.45,
    transparent: true, opacity: 0.42, side: THREE.DoubleSide,
    envMapIntensity: 1.5, depthWrite: false,
  });
  // 裙房首层玻璃：夜景暖内透，压低不透明度避免透出后方白墙
  M.facadeGlass = reg(new THREE.MeshStandardMaterial({
    color: 0x7ba0b4, roughness: 0.14, metalness: 0.3,
    emissive: 0xffa851, emissiveIntensity: 0.04,
    transparent: true, opacity: 0.9, side: THREE.DoubleSide, envMapIntensity: 1.7,
  }), { color: 0x7ba0b4, emissiveIntensity: 0.03 },
     { color: 0x4e6f82, emissiveIntensity: 0.36 });

  M.shopGlass = reg(new THREE.MeshStandardMaterial({
    map: glassMap, color: 0xffffff, roughness: 0.16, metalness: 0.22,
    emissive: 0xffb765, emissiveMap: glassMap, emissiveIntensity: 0.28,
    side: THREE.DoubleSide, envMapIntensity: 1.3,
  }), { emissiveIntensity: 0.16 }, { emissiveIntensity: 1.35 });

  M.lightStrip = reg(new THREE.MeshBasicMaterial({
    color: 0x8a939c, toneMapped: false, side: THREE.DoubleSide,
  }), { color: 0x8a939c }, { color: 0xffd08a });
  M.ledWarm = reg(new THREE.MeshBasicMaterial({
    color: 0x8f8677, toneMapped: false,
  }), { color: 0x8f8677 }, { color: 0xffb865 });
  M.ledCool = reg(new THREE.MeshBasicMaterial({
    color: 0x718ba0, toneMapped: false,
  }), { color: 0x718ba0 }, { color: 0x6fc4ff });

  M.sign = new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 0.34, metalness: 0.16,
    emissive: 0xffffff, emissiveIntensity: 0.42, side: THREE.DoubleSide,
  });
  M.plaza = reg(new THREE.MeshStandardMaterial({
    map: plazaMap, color: 0xe5e2dc, roughness: 0.82, metalness: 0.02,
  }), { color: 0xe5e2dc }, { color: 0x757a82 });
  M.road = reg(new THREE.MeshStandardMaterial({
    map: roadMap, color: 0x9aa0a6, roughness: 0.9,
  }), { color: 0x9aa0a6 }, { color: 0x565b62 });

  M.green = new THREE.MeshStandardMaterial({ color: 0x4c6b45, roughness: 0.92 });
  M.foliage = reg(new THREE.MeshStandardMaterial({ color: 0x5c8050, roughness: 0.88 }),
    { color: 0x5c8050 }, { color: 0x2b3d2e });
  M.trunk = new THREE.MeshStandardMaterial({ color: 0x4b3a2b, roughness: 0.95 });
  M.water = new THREE.MeshPhysicalMaterial({
    color: 0x2f6d84, roughness: 0.08, metalness: 0.25,
    transparent: true, opacity: 0.82, envMapIntensity: 1.8,
  });
  // 城市远景剪影：不受光照，昼夜只换色，避免夜景变成亮灰白方块抢主体
  M.city = reg(new THREE.MeshBasicMaterial({
    color: 0x7d8fa3, transparent: true, opacity: 0.18, depthWrite: false, fog: true,
  }), { color: 0x7d8fa3, opacity: 0.18 }, { color: 0x1d2b3d, opacity: 0.36 });
  // 塔楼亮窗：日光收敛成深灰格，夜景点亮暖白
  M.window = reg(new THREE.MeshBasicMaterial({
    color: 0x6a7c8c, toneMapped: false, side: THREE.DoubleSide,
  }), { color: 0x6a7c8c }, { color: 0xffd9a0 });
  M._maps = { stoneMap, wallMap, metalMap, ceilMap, woodMap, glassMap, plazaMap, roadMap };
  return M;
}

export function applyMode(M, mode) {
  const key = mode === 'night' ? 'night' : 'day';
  for (const r of REGISTRY) {
    const cfg = r[key] || {};
    if (cfg.color !== undefined) r.mat.color.setHex(cfg.color);
    if (cfg.emissiveIntensity !== undefined) r.mat.emissiveIntensity = cfg.emissiveIntensity;
    if (cfg.opacity !== undefined) r.mat.opacity = cfg.opacity;
  }
  M.sign.emissiveIntensity = mode === 'night' ? 1.25 : 0.34;
  M.glass.opacity = mode === 'night' ? 0.58 : 0.72;
  M.facadeGlass.opacity = mode === 'night' ? 0.97 : 0.9;
}

export { toTexture };
