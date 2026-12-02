// 新建模主场景（替换旧判读几何，2026-12-02，C）
//
// 结构照 src/main.js（旧演示）：init → 建场景 → 渲染楼层条 → 绑定 UI → animate 循环，
// 相机逻辑也沿用：总览 OrbitControls + 第一人称 PointerLockControls + WASD，
// 只是「能不能站」从旧 isOnSlab 换成新模型的 isWalkable（走廊可走、店铺体块挡人）。
//
// 旧代码保留在 src/main.js + legacy.html，本文件不引用 floorLayouts/building/backdropShops。

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import { buildScene } from './scene.js';
import {
  buildPlanFloors, setPlanLayout, isWalkable, startPointOf, planToWorld,
  FLOOR_H, EYE_H, floorBaseY,
} from './planScene.js';
// 看板与搜索（数据联动 / 决策闭环）：页面换成新建模后这两个入口一度只剩 /legacy.html，
// 主场景反而看不到经营指标——这两块与几何无关，直接复用旧模块（#118 第 3 项已接真引擎）。
import './dashboard.css';
import { createDashboard } from './dashboard.js';
import { loadStores, CATALOG_NO_COORDS } from './mockData.js';
import { searchStores } from './search.js';
import { createPerfMonitor, pixelRatioFor } from './perf.js';
import { createEngineAdapter } from './engineAdapter.js';
import { createWorld } from './engine/index.js';
import { demoConfig } from './demoScenario.js';

const canvas = document.getElementById('scene');
const ui = {
  floorBar: document.getElementById('floor-bar'),
  viewBtn: document.getElementById('view-btn'),
  panel: document.getElementById('panel'),
  badge: document.getElementById('badge'),
  searchInput: document.getElementById('search-input'),
  searchBtn: document.getElementById('search-btn'),
  results: document.getElementById('results'),
  dashBtn: document.getElementById('dash-btn'),
};

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(pixelRatioFor(0));
// 外壳分层用裁剪面（看单层时把 32m 的整体墙裁到该层顶面）
renderer.localClippingEnabled = true;

const scene = buildScene();
// 新建模是封闭室内，补一盏均匀的环境光，避免吊顶下方过暗
scene.add(new THREE.AmbientLight(0xffffff, 0.18));

// 地面：给整体外壳一个落地的参照（不然楼像飘着）
const ground = new THREE.Mesh(
  new THREE.CircleGeometry(220, 64),
  new THREE.MeshStandardMaterial({ color: 0x151d2b, roughness: 1 })
);
ground.rotation.x = -Math.PI / 2;
ground.position.y = -0.02;
scene.add(ground);

const camera = new THREE.PerspectiveCamera(55, 1, 0.08, 800);
const orbit = new OrbitControls(camera, renderer.domElement);
orbit.enableDamping = true;
const pointer = new PointerLockControls(camera, renderer.domElement);

let model = null;
let viewMode = 'orbit';   // 'orbit' | 'firstPerson'
let currentFloor = 'all';
let stores = [];
let loadSource = 'mock';
let dashboard = null;
const keys = new Set();

// 帧率监控（Issue #19 / E-03）：答辩画面不显示调试 HUD，?debug=1 才开；
// check-fps.mjs 通过 window.__perf.dump() 取读数。降档只降像素比，不改交互。
const perf = createPerfMonitor({
  debug: new URLSearchParams(location.search).has('debug'),
  onLevelChange: (levelIndex) => {
    renderer.setPixelRatio(pixelRatioFor(levelIndex));
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  },
});

function resize() {
  const w = canvas.clientWidth || window.innerWidth;
  const h = canvas.clientHeight || window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

function setMessage(html) {
  if (ui.panel) ui.panel.innerHTML = html;
}

async function loadPlans() {
  const plans = [];
  for (let i = 1; i <= 8; i++) {
    const floor = `f${i}`;
    try {
      const res = await fetch(`./data/plans/${floor}/plan.json`, { cache: 'no-store' });
      if (!res.ok) continue;
      plans.push({ floor, plan: await res.json() });
    } catch { /* 该层未出图 */ }
  }
  let align = null;
  try {
    const r = await fetch('./data/plans/CALIBRATION.json', { cache: 'no-store' });
    if (r.ok) align = (await r.json()).floors;
  } catch { /* 无对齐表也能跑 */ }
  return { plans, align };
}

// ── 机位 ────────────────────────────────────────────────
function frameAll() {
  const b = model.bounds;
  const span = Math.max(b.w, b.d);
  const top = b.towerTopY || b.topY; // 有塔楼时按塔顶取景，否则塔会被裁掉半截
  const dist = Math.max(span, top * 0.9);
  camera.position.set(dist * 0.95, top * 0.72, dist * 1.05);
  orbit.target.set(0, top * 0.42, 0);
  orbit.update();
}

function frameFloor(floorId) {
  const f = model.floors.find((it) => it.id === floorId);
  if (!f) return;
  const b = model.bounds;
  const span = Math.max(b.w, b.d);
  camera.position.set(span * 0.62, f.y + span * 0.66, span * 0.72);
  orbit.target.set(0, f.y + 1.5, 0);
  orbit.update();
}

// ── 分层显示 ────────────────────────────────────────────
function applyLayout() {
  if (!model) return;
  if (currentFloor === 'all') {
    setPlanLayout(model, null, { all: true });
  } else {
    setPlanLayout(model, currentFloor, { firstPerson: viewMode === 'firstPerson' });
  }
}

function setFloor(floorId, { fromButton = true } = {}) {
  currentFloor = floorId;
  applyLayout();
  highlightFloorButton(floorId);
  if (viewMode === 'firstPerson' && floorId !== 'all') {
    placeFirstPerson(floorId);
  } else if (fromButton) {
    if (floorId === 'all') frameAll();
    else frameFloor(floorId);
  }
  const name = floorId === 'all' ? '全部楼层' : floorId.toUpperCase();
  setMessage(`已切到 <strong>${name}</strong>${viewMode === 'firstPerson' ? '（第一人称，WASD 走动）' : ''}`);
}

function highlightFloorButton(floorId) {
  if (!ui.floorBar) return;
  [...ui.floorBar.querySelectorAll('button')].forEach((b) => {
    b.classList.toggle('active', b.dataset.floor === floorId);
  });
}

function renderFloorBar() {
  if (!ui.floorBar) return;
  ui.floorBar.innerHTML = '';
  const opts = [{ id: 'all', name: '全部' }, ...model.floors.map((f) => ({ id: f.id, name: f.id.toUpperCase() }))];
  for (const o of opts) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = o.name;
    btn.dataset.floor = o.id;
    btn.addEventListener('click', () => setFloor(o.id));
    ui.floorBar.appendChild(btn);
  }
  highlightFloorButton(currentFloor);
}

// ── 第一人称 ────────────────────────────────────────────
function placeFirstPerson(floorId) {
  const f = model.floors.find((it) => it.id === floorId);
  if (!f) return;
  const [x, z] = startPointOf(model, floorId);
  camera.position.set(x, f.y + EYE_H, z);
  camera.lookAt(x, f.y + EYE_H, z - 6);
}

function setViewMode(mode) {
  viewMode = mode;
  if (mode === 'firstPerson') {
    orbit.enabled = false;
    if (currentFloor === 'all') {
      currentFloor = model.floors[0].id;
      highlightFloorButton(currentFloor);
    }
    applyLayout();
    placeFirstPerson(currentFloor);
    ui.viewBtn.textContent = '切换到总览';
    setMessage('第一人称：<strong>点击画面</strong>锁定鼠标，WASD 走动，Esc 退出');
  } else {
    pointer.unlock();
    orbit.enabled = true;
    applyLayout();
    frameFloor(currentFloor === 'all' ? model.floors[0].id : currentFloor);
    if (currentFloor !== 'all') frameFloor(currentFloor);
    ui.viewBtn.textContent = '切换到第一人称';
    setMessage('总览：拖拽旋转，滚轮缩放');
  }
}

// 第一人称走路：分轴试探，撞到店铺/墙就沿墙滑
function updateFirstPerson(dt) {
  if (viewMode !== 'firstPerson') return;
  if (currentFloor === 'all') return;
  const speed = 4.2 * dt;
  const forward = new THREE.Vector3();
  camera.getWorldDirection(forward);
  forward.y = 0;
  if (forward.lengthSq() < 1e-6) return;
  forward.normalize();
  const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
  const move = new THREE.Vector3();
  if (keys.has('KeyW')) move.add(forward);
  if (keys.has('KeyS')) move.sub(forward);
  if (keys.has('KeyD')) move.add(right);
  if (keys.has('KeyA')) move.sub(right);
  if (move.lengthSq() === 0) return;
  move.normalize().multiplyScalar(speed);

  const nx = camera.position.x + move.x;
  const nz = camera.position.z + move.z;
  const ok = (x, z) => isWalkable(model, currentFloor, x, z, 0.4);
  if (ok(nx, nz)) {
    camera.position.x = nx;
    camera.position.z = nz;
  } else {
    if (ok(nx, camera.position.z)) camera.position.x = nx;
    if (ok(camera.position.x, nz)) camera.position.z = nz;
  }
  const f = model.floors.find((it) => it.id === currentFloor);
  if (f) camera.position.y = f.y + EYE_H;
}

// ── 搜索（点位数据来自 data/stores.json，与几何解耦）──────────
// 新建模还没有店铺命名（D015 第二阶段），点位坐标也不能从旧判读系直接搬过来
// （两套坐标系没有对应点，搬就是编坐标）。所以搜索在这里只做**定位到层 + 门店卡**，
// 不生成 3D 路径；逐点导览仍在 /legacy.html。宁可比旧版少一个动作，也不假装能导。
const VERIFIED_LABEL = {
  observed: '现场核实',
  public: '位置示意（未现场核）',
  unverified: '示意位置，待现场核实',
};

function pickStore(s) {
  const known = model.floors.some((f) => f.id === s.floor);
  if (known) setFloor(s.floor);
  const floorName = model.floors.find((f) => f.id === s.floor)?.id?.toUpperCase() || s.floor;
  setMessage(
    `<strong>${s.name}</strong><br/>${floorName} · ${s.category || ''}<br/>`
    + `<span class="dim">来源 ${s.source} · ${VERIFIED_LABEL[s.verified] || s.verified || '—'}`
    + `${known ? '' : '｜该层还没有平面数据'}｜点位坐标待现场核实，路径导览见“旧演示”</span>`
  );
}

function showResult(result) {
  if (!ui.results) return;
  ui.results.innerHTML = '';
  if (result.status === 'found') {
    for (const s of result.matches) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'result-item';
      btn.textContent = `${s.name} · ${s.floor.toUpperCase()}`;
      btn.addEventListener('click', () => pickStore(s));
      ui.results.appendChild(btn);
    }
    // 只搜到一家就直接出动作（#118 第 4 项：搜索完还要再点一下，演示时像没反应）
    if (result.matches.length === 1) pickStore(result.matches[0]);
    else setMessage(result.message);
  } else if (result.status === 'noCoords') {
    const c = result.matches[0];
    setMessage(`<strong>数据待补</strong><br/>${c.note}<br/><span class="dim">来源：${c.source}；未虚构点位坐标</span>`);
    const row = document.createElement('div');
    row.className = 'result-empty dim';
    row.textContent = `${c.name} · 数据待补（未虚构坐标）`;
    ui.results.appendChild(row);
  } else if (result.status === 'notFound') {
    setMessage(result.message);
  } else {
    setMessage(result.message);
  }
}

function doSearch() {
  const q = ui.searchInput?.value || '';
  showResult(searchStores(q, stores, CATALOG_NO_COORDS, model.floors));
}

function bindUI() {
  ui.viewBtn?.addEventListener('click', () => setViewMode(viewMode === 'orbit' ? 'firstPerson' : 'orbit'));
  ui.searchBtn?.addEventListener('click', doSearch);
  ui.searchInput?.addEventListener('keydown', (e) => { if (e.key === 'Enter') doSearch(); });
  ui.dashBtn?.addEventListener('click', () => dashboard?.open());
  canvas.addEventListener('click', () => {
    if (viewMode === 'firstPerson' && !pointer.isLocked) pointer.lock();
  });
  pointer.addEventListener('unlock', () => {
    if (viewMode === 'firstPerson') setViewMode('orbit');
  });
  window.addEventListener('keydown', (e) => {
    keys.add(e.code);
    if (e.key === 'Escape') {
      if (viewMode === 'firstPerson') setViewMode('orbit');
    }
    // 数字键 1..8 直接切层，0 = 全部
    if (/^Digit[0-8]$/.test(e.code)) {
      const n = Number(e.code.slice(5));
      const id = n === 0 ? 'all' : `f${n}`;
      if (id === 'all' || model.floors.some((f) => f.id === id)) setFloor(id);
    }
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
}

async function init() {
  const { plans, align } = await loadPlans();
  if (!plans.length) {
    setMessage('<strong>没有平面数据</strong>：data/plans/f*/plan.json 缺失');
    return;
  }
  model = buildPlanFloors(plans, { align });
  scene.add(model.group);

  // 点位表：看板与搜索共用。缺失时 loadStores 回退占位数据并把 source 带出来，
  // 界面按 source 提示，不把示意值说成实测（A09/A10 口径）。
  const loaded = await loadStores();
  stores = loaded.stores;
  loadSource = loaded.source;

  currentFloor = 'all';
  applyLayout();
  renderFloorBar();
  bindUI();
  frameAll();
  if (ui.badge) {
    const units = plans.reduce((s, p) => s + p.plan.blocks.filter((b) => b.kind === 'unit').length, 0);
    const towers = model.towers?.length ? ` · ${model.towers.length} 塔楼（体量示意）` : '';
    ui.badge.textContent = `新建模 · ${plans.length} 层 · ${units} 店铺体块 · ${FLOOR_H}m/层${towers}`;
  }
  if (loadSource !== 'file') {
    setMessage('点位数据未就绪：<strong>data/stores.json</strong> 读取失败，搜索与看板使用占位数据');
  } else {
    setMessage('新建模：<strong>点楼层</strong>看单层（高于该层的自动隐藏），<strong>切第一人称</strong>走进通道；Esc 回总览');
  }

  // 经营看板：默认吃真引擎（#118 第 3 项），与旧演示共用同一模块。
  dashboard = createDashboard({ root: document.getElementById('dashboard'), stores });
  window.__dashboard = dashboard;

  const params = new URLSearchParams(window.location.search);
  const seed = Number(params.get('seed'));
  if (Number.isInteger(seed) && seed > 0) {
    dashboard.bindWorld(createEngineAdapter(createWorld(demoConfig(stores.slice(), seed))));
  }
  if (params.get('dash') === '1') dashboard.open();

  const clock = new THREE.Clock();
  function animate(ts) {
    const dt = Math.min(clock.getDelta(), 0.05);
    perf.frame(ts);
    updateFirstPerson(dt);
    if (viewMode === 'orbit') orbit.update();
    renderer.render(scene, camera);
    requestAnimationFrame(animate);
  }
  requestAnimationFrame(animate);

  window.__scene3d = { model, scene, camera, setFloor, setViewMode, planToWorld, floorBaseY };
  window.__perf = perf;
}

init();
