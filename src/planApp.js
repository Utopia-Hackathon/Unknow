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
  buildPlanFloors, setPlanLayout, firstPersonPoseOf, planToWorld,
  FLOOR_H, SLAB_T, EYE_H, floorBaseY,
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
import { createPlanGuide } from './planGuide.js';
import { canWalkSegment } from './planWalking.js';
import { matchStoreToBlock, planShopBlocks } from './planNavigation.js';
import navigation from '../data/plans/NAVIGATION.json';
import { applyVisualUpgrade } from './visualUpgrade.js';
import { attachShowcase } from './showcase/attach.js';
import { addPlanEscalators } from './planEscalators.js';
import { addPlanEntrance } from './planEntrance.js';
import { addPlanLifts } from './planLifts.js';
import { createPlanLiftRide } from './planLiftRide.js';

const canvas = document.getElementById('scene');
canvas.tabIndex = 0;
let showcase = null;   // 全方位模型呈现层句柄；null = 原始观感
const ui = {
  floorBar: document.getElementById('floor-bar'),
  viewBtn: document.getElementById('view-btn'),
  flightBtn: document.getElementById('flight-btn'),
  flightLevel: document.getElementById('flight-level'),
  panel: document.getElementById('panel'),
  badge: document.getElementById('badge'),
  searchInput: document.getElementById('search-input'),
  searchBtn: document.getElementById('search-btn'),
  results: document.getElementById('results'),
  dashBtn: document.getElementById('dash-btn'),
  entranceBtn: document.getElementById('entrance-btn'),
  walkPreviewBtn: document.getElementById('walk-preview-btn'),
  manualRouteBtn: document.getElementById('manual-route-btn'),
  previewRouteBtn: document.getElementById('preview-route-btn'),
  escalatorBtn: document.getElementById('escalator-btn'),
  escalatorFromFirstBtn: document.getElementById('escalator-first-btn'),
  adjacentEscalatorBtn: document.getElementById('escalator-adjacent-btn'),
  findEscalatorBtn: document.getElementById('find-escalator-btn'),
  findLiftBtn: document.getElementById('find-lift-btn'),
  liftFloors: document.getElementById('lift-floors'),
  recenterBtn: document.getElementById('recenter-btn'),
  cutBtn: document.getElementById('cut-btn'),
  visBtn: document.getElementById('vis-btn'),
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
let viewMode = 'orbit';
let currentFloor = 'all';
let stores = [];
let allStores = [];   // 含「只供搜索、无坐标」的名录条目（#170）
let searchableStores = [];
let selectedStore = null;
let loadSource = 'mock';
let dashboard = null;
let guide = null;
let liftRide = null;
let namesByFloor = {};
let shellCut = false;     // 剖切开关：true 时收起外壳，露出室内
let manualTour = null;
let firstPersonSnapshot = null;
let beforeFlight = null;
const shopsByBlock = new Map();
const keys = new Set();
const forward = new THREE.Vector3();
const right = new THREE.Vector3();
const move = new THREE.Vector3();
const up = new THREE.Vector3(0, 1, 0);
const dragRotation = new THREE.Euler(0, 0, 0, 'YXZ');
const raycaster = new THREE.Raycaster();
const clickPoint = new THREE.Vector2();
const moveKeys = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft', 'Space', 'KeyC',
]);
let pointerGesture = null;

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

// 导览路径可视化：细线 + 节点球，挂在 scene 上，动画结束即清理。
let guideOverlay = null;
const transferHint = document.createElement('div');
transferHint.setAttribute('aria-live', 'polite');
Object.assign(transferHint.style, { position: 'absolute', left: '50%', bottom: '24px', transform: 'translateX(-50%)',
  padding: '8px 14px', background: 'rgba(15,23,42,.92)', border: '1px solid #38bdf8', borderRadius: '8px',
  color: '#e2e8f0', pointerEvents: 'none', display: 'none' });
document.body.appendChild(transferHint);
let previousHint = '';
let hintCountdown = 0;
function updateTransferHint(dt, animating) {
  hintCountdown -= dt;
  if (hintCountdown > 0) return;
  hintCountdown = 0.2;
  let hint = '';
  if (viewMode === 'firstPerson' && currentFloor !== 'all' && !animating) {
    const next = guide?.nearbyTransferFloor(currentFloor, camera.position);
    if (next) hint = `按 E 乘扶梯 → ${next.toUpperCase()}`;
    else if (!manualTour && liftRide?.nearHall(currentFloor, camera.position)) hint = '按 E 呼梯 · 示意电梯厅';
  }
  if (hint === previousHint) return;
  previousHint = hint;
  transferHint.textContent = hint;
  transferHint.style.display = hint ? 'block' : 'none';
}
function clearGuidePath() {
  if (!guideOverlay) return;
  scene.remove(guideOverlay);
  guideOverlay.traverse((o) => { o.geometry?.dispose?.(); o.material?.dispose?.(); });
  guideOverlay = null;
}
function drawGuidePath(points) {
  clearGuidePath();
  if (!points || points.length < 2) return;
  guideOverlay = new THREE.Group();
  guideOverlay.userData.kind = 'plan-guide-overlay';
  // 路线需要在楼板、屋顶和店铺体块之外持续可读；总览时用户从任意角度都应能看见。
  const lineMat = new THREE.LineBasicMaterial({
    color: 0xfbbf24, transparent: true, opacity: 0.94, depthTest: false, depthWrite: false,
  });
  const nodeMat = new THREE.MeshBasicMaterial({
    color: 0xfacc15, depthTest: false, depthWrite: false,
  });
  const nodeGeo = new THREE.SphereGeometry(0.22, 10, 8);
  const verts = points.map((p) => new THREE.Vector3(p.x, (p.y ?? 0) + 0.12, p.z));
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(verts), lineMat);
  line.renderOrder = 1000;
  guideOverlay.add(line);
  for (const p of points) {
    const node = new THREE.Mesh(nodeGeo, nodeMat);
    node.position.set(p.x, (p.y ?? 0) + 0.12, p.z);
    node.renderOrder = 1001;
    guideOverlay.add(node);
  }
  scene.add(guideOverlay);
}

async function loadPlans() {
  const inlineNode = document.getElementById('inline-plan-data');
  if (inlineNode) {
    try {
      const inline = JSON.parse(inlineNode.textContent);
      const plans = [];
      for (let i = 1; i <= 8; i++) {
        const floor = `f${i}`;
        if (!inline[floor]?.plan) continue;
        namesByFloor[floor] = inline[floor].names;
        plans.push({ floor, plan: inline[floor].plan, names: inline[floor].names?.blocks });
      }
      return { plans, align: inline.CALIBRATION?.floors ?? null };
    } catch (error) {
      console.error('[plan] 内嵌平面数据解析失败，回退 fetch', error);
    }
  }
  const plans = [];
  for (let i = 1; i <= 8; i++) {
    const floor = `f${i}`;
    try {
      const res = await fetch(`./data/plans/${floor}/plan.json`, { cache: 'no-store' });
      if (!res.ok) continue;
      const plan = await res.json();
      // 命名表（#147 路 B）：用于「点店跳门口」的店名↔block 匹配；没有就当 0 命名，不硬配。
      try {
        const nr = await fetch(`./data/plans/${floor}/names.json`, { cache: 'no-store' });
        if (nr.ok) namesByFloor[floor] = await nr.json();
      } catch { /* 该层无命名表 */ }
      plans.push({ floor, plan, names: namesByFloor[floor]?.blocks });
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
  if (currentFloor === 'all' || viewMode === 'flight') {
    setPlanLayout(model, null, { all: true });
  } else {
    setPlanLayout(model, currentFloor, { firstPerson: viewMode === 'firstPerson' });
  }
  // 剖切：单层视图默认把外壳裁掉，露出室内；「剖切」按钮再切一次状态。
  applyShellCut();
}

function applyShellCut() {
  if (!model) return;
  if (currentFloor === 'all' || viewMode === 'flight') {
    model.setShellCut(shellCut || viewMode === 'flight' ? 0.01 : null);
  } else {
    const floorY = model.floors.find((f) => f.id === currentFloor)?.y ?? 0;
    model.setShellCut(shellCut ? floorY : floorY + FLOOR_H);
  }
  if (ui.cutBtn) {
    ui.cutBtn.textContent = shellCut ? '关闭剖切' : '剖切外壳';
    ui.cutBtn.setAttribute('aria-pressed', String(shellCut));
  }
}

function ensureInteriorView() {
  if (shellCut) return;
  shellCut = true;
  applyShellCut();
}

function setFloor(floorId, { fromButton = true, preservePose = false } = {}) {
  // “全部”是楼体总览，不是可以行走的楼层；回到总览后再次进入第一人称会落在 1F。
  if (floorId === 'all' && viewMode === 'firstPerson' && fromButton) {
    setViewMode('orbit');
  }
  currentFloor = floorId;
  guide?.setVisibleFloor?.(floorId);
  applyLayout();
  highlightFloorButton(floorId);
  if (viewMode === 'firstPerson' && floorId !== 'all' && !preservePose) {
    placeFirstPerson(floorId);
  } else if (fromButton && viewMode === 'orbit') {
    if (floorId === 'all') frameAll();
    else frameFloor(floorId);
  }
  const name = floorId === 'all' ? '全部楼层' : floorId.toUpperCase();
  if (fromButton) setMessage(`已切到 <strong>${name}</strong>${viewMode === 'firstPerson' ? '（第一人称，WASD 走动）' : ''}`);
  showcase?.setFloor(floorId);   // 呈现层细节按楼层显隐，避免跨层悬空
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
    btn.addEventListener('click', () => showFloor(o.id));
    ui.floorBar.appendChild(btn);
  }
  highlightFloorButton(currentFloor);
}

function showFloor(floorId) {
  if (holdViewForLift()) return;
  if (guide?.isAnimating()) {
    stopGuide();
    if (guide.isAnimating()) return;
  }
  if (viewMode === 'flight') exitFlight();
  // 查看楼层时保留手动路线和行走机位。
  if ((manualTour || floorId === 'all') && viewMode === 'firstPerson') setViewMode('orbit');
  setFloor(floorId);
}

// ── 第一人称 ────────────────────────────────────────────
function placeFirstPerson(floorId) {
  const f = model.floors.find((it) => it.id === floorId);
  if (!f) return;
  const pose = firstPersonPoseOf(model, floorId);
  if (!pose) return;
  camera.position.set(pose.x, f.y + SLAB_T + EYE_H, pose.z);
  camera.lookAt(pose.lookAt.x, pose.lookAt.y, pose.lookAt.z);
  orbit.target.set(pose.lookAt.x, pose.lookAt.y, pose.lookAt.z);
}

function capturePose() {
  return {
    floor: currentFloor,
    position: camera.position.clone(),
    quaternion: camera.quaternion.clone(),
    target: orbit.target.clone(),
  };
}

function restorePose(snapshot) {
  camera.position.copy(snapshot.position);
  camera.quaternion.copy(snapshot.quaternion);
  orbit.target.copy(snapshot.target);
}

function updateViewButtons() {
  ui.viewBtn.textContent = viewMode === 'orbit' ? '切换到第一人称' : '切换到总览';
  ui.flightBtn.textContent = viewMode === 'flight' ? '退出自由飞行' : '自由飞行';
  ui.flightBtn.setAttribute('aria-pressed', String(viewMode === 'flight'));
  ui.flightLevel.hidden = viewMode !== 'flight';
}

function setViewMode(mode, { preservePose = false } = {}) {
  const previousMode = viewMode;
  if (previousMode === 'flight') {
    exitFlight();
    if (viewMode === mode && !preservePose) return;
  }
  keys.clear();
  if (pointer.isLocked) pointer.unlock();
  if (mode === 'orbit' && viewMode === 'firstPerson') firstPersonSnapshot = capturePose();
  viewMode = mode;
  orbit.enabled = mode === 'orbit';
  if (mode === 'firstPerson') {
    const saved = !preservePose && manualTour && firstPersonSnapshot;
    const floor = saved?.floor || (currentFloor === 'all' ? model.floors[0].id : currentFloor);
    setFloor(floor, { fromButton: false, preservePose: preservePose || Boolean(saved) });
    if (saved) restorePose(saved);
    setMessage('第一人称 · 左键拖动转头，WASD / 方向键走动，靠近梯口按 E；Esc 返回总览');
  } else {
    setFloor('all', { fromButton: false });
    frameAll();
    setMessage(manualTour
      ? '总览 · 拖拽旋转，滚轮缩放。黄色路线保持可见，切回第一人称继续走。'
      : '总览 · 拖拽旋转，滚轮缩放。选楼层后可点店铺体块。');
  }
  updateViewButtons();
}

function enterFlight() {
  beforeFlight = { mode: viewMode, pose: capturePose() };
  pointerGesture = null;
  keys.clear();
  if (pointer.isLocked) pointer.unlock();
  if (viewMode === 'orbit') {
    if (manualTour && firstPersonSnapshot) restorePose(firstPersonSnapshot);
    else placeFirstPerson(currentFloor === 'all' ? model.floors[0].id : currentFloor);
  }
  viewMode = 'flight';
  orbit.enabled = false;
  setFloor('all', { fromButton: false });
  updateViewButtons();
  updateFlightLevel();
  canvas.focus();
  setMessage('自由飞行 · 左键拖动转头，WASD 平移，空格上升，C 下降，Esc 返回。可飞入中庭查看各层。');
}

function exitFlight() {
  if (!beforeFlight) return;
  const { mode, pose } = beforeFlight;
  beforeFlight = null;
  viewMode = mode;
  orbit.enabled = mode === 'orbit';
  pointerGesture = null;
  keys.clear();
  if (pointer.isLocked) pointer.unlock();
  restorePose(pose);
  setFloor(pose.floor, { fromButton: false, preservePose: true });
  updateViewButtons();
  setMessage(mode === 'firstPerson' ? '已返回步行机位，WASD 走动，靠近梯口按 E。' : '已返回总览，拖拽可旋转。');
}

function updateFlightLevel() {
  const below = model.floors.findLast(({ y }) => camera.position.y >= y);
  const value = camera.position.y >= model.bounds.topY ? '屋顶上方' : below?.id.toUpperCase();
  if (ui.flightLevel.value !== value) ui.flightLevel.value = value || '';
}

function updateMovement(dt) {
  if (viewMode === 'orbit' || (viewMode === 'firstPerson' && currentFloor === 'all') || keys.size === 0) return;
  camera.getWorldDirection(forward);
  forward.y = 0;
  forward.normalize();
  right.crossVectors(forward, up).normalize();
  move.set(0, 0, 0);
  if (keys.has('KeyW') || keys.has('ArrowUp')) move.add(forward);
  if (keys.has('KeyS') || keys.has('ArrowDown')) move.sub(forward);
  if (keys.has('KeyD') || keys.has('ArrowRight')) move.add(right);
  if (keys.has('KeyA') || keys.has('ArrowLeft')) move.sub(right);
  if (viewMode === 'flight') {
    camera.position.addScaledVector(move.normalize(), 7.8 * dt);
    const vertical = Number(keys.has('Space')) - Number(keys.has('KeyC'));
    camera.position.y = THREE.MathUtils.clamp(camera.position.y + vertical * 6 * dt, 0.45, model.bounds.towerTopY + 12);
    updateFlightLevel();
    return;
  }
  if (move.lengthSq() === 0) return;
  move.normalize().multiplyScalar(4.2 * dt);

  const nx = camera.position.x + move.x;
  const nz = camera.position.z + move.z;
  const ok = (x, z) => {
    const next = { x, z };
    return liftRide?.permitsStep(currentFloor, camera.position, next) ||
      canWalkSegment(model, currentFloor, camera.position, next);
  };
  if (ok(nx, nz)) {
    camera.position.x = nx;
    camera.position.z = nz;
  } else {
    if (ok(nx, camera.position.z)) camera.position.x = nx;
    if (ok(camera.position.x, nz)) camera.position.z = nz;
  }
  const f = model.floors.find((it) => it.id === currentFloor);
  if (f) camera.position.y = f.y + SLAB_T + EYE_H;
}

// ── 搜索（点位数据来自 data/stores.json，与几何解耦）──────────
// 点位坐标不能从旧判读系直接搬过来（两套坐标系没有对应点，搬就是编坐标）。
// 已命名且有平面门脸候选的店可以从模型内导航；仅收录店名但无坐标的条目只做搜索提示。
const VERIFIED_LABEL = {
  observed: '现场核实',
  public: '位置示意（未现场核）',
  unverified: '示意位置，待现场核实',
};

function storeAtPointer(event) {
  const rect = canvas.getBoundingClientRect();
  clickPoint.set(
    (event.clientX - rect.left) / rect.width * 2 - 1,
    1 - (event.clientY - rect.top) / rect.height * 2,
  );
  raycaster.setFromCamera(clickPoint, camera);
  const hit = raycaster.intersectObject(model.group, true).find(({ object, point }) => {
    for (let parent = object; parent; parent = parent.parent) {
      if (!parent.visible) return false;
    }
    return !object.material?.clippingPlanes?.some((plane) => plane.distanceToPoint(point) < 0);
  });
  if (!hit) return null;
  const { object, instanceId } = hit;
  const blockId = object.userData.blockId ?? object.userData.blockIds?.[instanceId];
  if (!blockId) return null;
  for (let parent = object; parent; parent = parent.parent) {
    const { floor } = parent.userData;
    if (floor) return { floor, blockId, store: shopsByBlock.get(`${floor}:${blockId}`) };
  }
  return null;
}

function pickStore(s) {
  if (holdViewForLift()) return;
  if (guide?.isAnimating()) {
    stopGuide();
    if (guide.isAnimating()) return;
  }
  if (viewMode === 'flight') exitFlight();
  selectedStore = s;
  guide?.cancel();
  ensureInteriorView();
  const known = model.floors.some((f) => f.id === s.floor);
  const floorName = model.floors.find((f) => f.id === s.floor)?.id?.toUpperCase() || s.floor;
  // #147 路 B：先尝试在新平面上落门口并跳过去；落不了如实标「数据待补」，不硬搬 stores 示意坐标。
  if (guide) {
    const r = guide.flyToStore(s);
    if (r.ok) {
      const preview = r.frontage || r.target?.source === 'model-frontage'
        ? '门面预览 · 模型位置待现场核对'
        : `店门预览 · ${r.target?.verifiedDoor ? '顾客入口已核实' : '平面门口候选'}${
          r.target?.snapped ? `（吸附 ${r.target.snapped.toFixed(2)}m）` : ''}`;
      setMessage(
        `<strong>${s.name}</strong><br/>${floorName} · ${s.category || ''}<br/>`
        + `<span class="dim">${preview}</span>`
      );
      return;
    }
    if (r.match?.ambiguous) {
      renderStoreButtons(
        r.match.ties.map((id) => shopsByBlock.get(`${s.floor}:${id}`)).filter(Boolean),
        { showBlock: true },
      );
      setMessage(`<strong>${s.name}</strong><br/>有多个对应铺位，请选一个查看。`);
      return;
    }
    if (known) setFloor(s.floor);
    setMessage(
      `<strong>${s.name}</strong><br/>${floorName} · ${s.category || ''}<br/>`
      + `<span class="dim">数据待补：${r.reason}。未使用示意坐标硬落，暂只切层看门店卡</span>`
    );
    return;
  }
  if (known) setFloor(s.floor);
  setMessage(
    `<strong>${s.name}</strong><br/>${floorName} · ${s.category || ''}<br/>`
    + `<span class="dim">来源 ${s.source} · ${VERIFIED_LABEL[s.verified] || s.verified || '—'}`
    + `${known ? '' : '｜该层还没有平面数据'}｜点位坐标待现场核实，路径导览见“旧演示”</span>`
  );
}

function renderStoreButtons(matches, { showBlock = false } = {}) {
  if (!ui.results) return;
  ui.results.replaceChildren(...matches.map((store) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'result-item';
    btn.textContent = `${store.name} · ${store.floor.toUpperCase()}${showBlock ? ` · ${store.unitNo || store.blockId}` : ''}`;
    btn.addEventListener('click', () => pickStore(store));
    return btn;
  }));
}

function showResult(result) {
  if (!ui.results) return;
  ui.results.innerHTML = '';
  if (result.status === 'found') {
    renderStoreButtons(result.matches);
    // 只搜到一家就直接出动作（#118 第 4 项：搜索完还要再点一下，演示时像没反应）
    if (result.matches.length === 1) pickStore(result.matches[0]);
    else setMessage(result.message);
  } else if (result.status === 'noCoords') {
    const c = result.matches[0];
    setMessage(`<strong>数据待补</strong><br/>${c.coordNote || c.note}<br/><span class="dim">来源：${c.source || '楼层导览牌'}；未虚构点位坐标</span>`);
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
  showResult(searchStores(q, searchableStores, CATALOG_NO_COORDS, model.floors));
}

function stopGuide() {
  const status = guide?.cancel();
  setMessage(status === 'landing' ? '正在乘梯，到站后交还控制' : '已取消导览，可自由查看');
  syncManualTourStatus();
}

function syncManualTourStatus() {
  const status = guide?.manualTourStatus?.();
  manualTour = status?.active ? status : null;
  const label = manualTour ? '停止手动路线' : '沿路线手动走';
  if (ui.manualRouteBtn && ui.manualRouteBtn.textContent !== label) {
    ui.manualRouteBtn.textContent = label;
    ui.manualRouteBtn.classList.toggle('tour-active', !!manualTour);
    ui.manualRouteBtn.setAttribute('aria-pressed', manualTour ? 'true' : 'false');
  }
  return status;
}

function startAtEntrance() {
  if (guide?.isAnimating()) { stopGuide(); if (guide.isAnimating()) return; }
  const entry = model.demoEntrance;
  if (!entry) { setMessage('1F 模型大门未就绪'); return; }
  if (viewMode === 'flight') exitFlight();
  guide?.cancel();
  syncManualTourStatus();
  shellCut = false;
  const { outside, inside } = entry;
  setFloor(outside.floor, { fromButton: false, preservePose: true });
  setViewMode('firstPerson', { preservePose: true });
  camera.position.set(outside.x, outside.y + EYE_H, outside.z);
  camera.lookAt(inside.x, inside.y + EYE_H, inside.z);
  orbit.target.set(inside.x, inside.y + EYE_H, inside.z);
  canvas.focus();
  setMessage(
    '<strong>1F 大门外</strong><br/>WASD 走进大门，左键拖动转头。<br/>'
    + '<span class="dim">大门位置为模型拟合，待现场对位。</span>'
  );
}

function startManualRoute() {
  if (guide?.isAnimating()) { stopGuide(); return; }
  if (manualTour) {
    guide?.cancel();
    manualTour = null;
    syncManualTourStatus();
    setMessage('已停止手动跨层路线，可重新搜索目标店后开始');
    return;
  }
  if (!selectedStore) {
    setMessage('<strong>请先选择目标店</strong><br/><span class="dim">可搜索“太二”等已命名店铺，再点“沿路线手动走”。</span>');
    return;
  }
  if (viewMode === 'flight') exitFlight();
  if (model.demoEntrance) shellCut = false;
  guide?.cancel();
  const result = guide?.startManualTour?.(selectedStore);
  if (!result?.ok) {
    setMessage(`<strong>手动路线未就绪</strong><br/><span class="dim">${result?.reason || '导航模块未就绪'}</span>`);
    return;
  }
  syncManualTourStatus();
  canvas.focus();
  const targetFloor = String(result.targetFloor || selectedStore.floor || '').toUpperCase();
  setMessage(
    `<strong>从 1F 模型入口走向 ${selectedStore.name}</strong><br/>`
    + `目标 ${targetFloor}，共 ${result.steps} 段设备。沿黄色路线走，靠近梯口按 <strong>E</strong>；`
    + '到站后继续步行至下一段扶梯。<br/>'
    + `<span class="dim">${result.startNote}。切换到总览可查看完整路线，再切回继续。</span>`
  );
}

function holdViewForLift() {
  if (!liftRide?.blocksView(currentFloor, camera.position)) return false;
  setMessage(liftRide.status(currentFloor).aboard ? '请先选择楼层，或走出轿厢。' : '请等厅门开启，再走出轿厢。');
  return true;
}

function findLift() {
  if (guide?.isAnimating()) { stopGuide(); return; }
  if (manualTour) { setMessage('请先停止扶梯手动路线，再找本层直梯。'); return; }
  if (viewMode !== 'firstPerson') setViewMode('firstPerson');
  const result = guide?.walkToLift(currentFloor, camera.position);
  if (!result?.ok) setMessage(result?.reason || '本层没有可用直梯');
  canvas.focus();
}

function bindLiftFloors() {
  if (!liftRide) return;
  for (const floor of liftRide.status(currentFloor).floors) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = floor.toUpperCase();
    button.dataset.floor = floor;
    button.addEventListener('click', () => {
      if (!liftRide.select(floor, currentFloor)) return;
      keys.clear();
      if (pointer.isLocked) pointer.unlock();
      canvas.focus();
    });
    ui.liftFloors.append(button);
  }
}

function syncLiftFloors() {
  const status = liftRide?.status(viewMode === 'firstPerson' ? currentFloor : null);
  const hidden = !status?.aboard;
  if (ui.liftFloors.hidden === hidden) return;
  ui.liftFloors.hidden = hidden;
  if (!hidden) {
    for (const button of ui.liftFloors.querySelectorAll('button')) button.disabled = button.dataset.floor === status.floor;
  }
}

function bindUI() {
  const bindNavigation = (button, action) => button.addEventListener('click', () => {
    if (!holdViewForLift()) action();
  });
  ui.viewBtn?.addEventListener('click', () => {
    if (holdViewForLift()) return;
    if (guide?.isAnimating()) { stopGuide(); return; }
    setViewMode(viewMode === 'orbit' ? 'firstPerson' : 'orbit');
  });
  ui.flightBtn?.addEventListener('click', () => {
    if (holdViewForLift()) return;
    if (guide?.isAnimating()) { setMessage('到站后可切换自由飞行'); return; }
    if (viewMode === 'flight') exitFlight();
    else enterFlight();
  });
  bindNavigation(ui.entranceBtn, startAtEntrance);
  bindNavigation(ui.manualRouteBtn, startManualRoute);
  bindNavigation(ui.findLiftBtn, findLift);
  bindNavigation(ui.escalatorBtn, () => {
    if (guide?.isAnimating()) { stopGuide(); return; }
    ensureInteriorView();
    const result = guide?.previewEscalator(currentFloor);
    if (!result?.ok) setMessage(result?.reason || '扶梯待加载');
  });
  bindNavigation(ui.escalatorFromFirstBtn, () => {
    if (guide?.isAnimating()) { stopGuide(); return; }
    ensureInteriorView();
    const result = guide?.previewEscalator('f1', { startOnFirst: true, store: selectedStore });
    if (!result?.ok) setMessage(result?.reason || '扶梯待加载');
  });
  bindNavigation(ui.adjacentEscalatorBtn, () => {
    if (guide?.isAnimating()) { stopGuide(); return; }
    ensureInteriorView();
    const result = guide?.previewEscalator('f1', { startOnFirst: true, adjacentOnly: true });
    if (!result?.ok) setMessage(result?.reason || '扶梯待加载');
  });
  bindNavigation(ui.findEscalatorBtn, () => {
    if (guide?.isAnimating()) { stopGuide(); return; }
    if (viewMode !== 'firstPerson' || currentFloor === 'all') {
      setMessage('请先切到第一人称，再找本层扶梯');
      return;
    }
    const result = guide?.walkToEscalator?.(currentFloor, { x: camera.position.x, z: camera.position.z });
    if (!result?.ok) setMessage(result?.reason || '本层扶梯路线待核');
  });
  bindNavigation(ui.recenterBtn, () => {
    if (guide?.isAnimating()) { stopGuide(); if (guide.isAnimating()) return; }
    guide?.cancel();
    keys.clear();
    if (viewMode !== 'firstPerson') setViewMode('firstPerson');
    else placeFirstPerson(currentFloor === 'all' ? 'f1' : currentFloor);
    setMessage(`已回到 <strong>${currentFloor === 'all' ? 'F1' : currentFloor.toUpperCase()}</strong> 中庭机位；左拖转头，WASD / 方向键走动`);
  });
  bindNavigation(ui.walkPreviewBtn, () => {
    if (guide?.isAnimating()) { stopGuide(); return; }
    if (!selectedStore) { setMessage('请先搜索并选择目标店铺'); return; }
    ensureInteriorView();
    guide.cancel();
    const from = viewMode === 'firstPerson' && currentFloor === selectedStore.floor ?
      { x: camera.position.x, z: camera.position.z } : null;
    const result = guide.previewWalkToStore(selectedStore, from);
    setMessage(result.ok ? '同层试走：沿模型可走面前往门口候选点' : `<strong>路线待核</strong>：${result.reason}`);
  });
  bindNavigation(ui.previewRouteBtn, () => {
    if (guide?.isAnimating()) { stopGuide(); return; }
    guide?.cancel();
    ensureInteriorView();
    const r = guide?.previewFromCorridor();
    if (r?.ok) {
      setMessage(`<strong>楼层巡览（示意）</strong>：从 1F 主走廊南缘浏览楼层布局<br/>`
        + `<span class="dim">${r.startNote || ''}；Esc 或点击画面可取消</span>`);
    } else {
      setMessage(`<strong>楼层巡览暂不可用</strong><br/><span class="dim">${r?.reason || '导览未就绪'}</span>`);
    }
  });
  ui.cutBtn?.addEventListener('click', () => {
    shellCut = !shellCut;
    applyShellCut();
    setMessage(shellCut ? '已剖切外壳，可查看室内' : '外壳已恢复');
  });
  ui.searchBtn?.addEventListener('click', doSearch);
  ui.searchInput?.addEventListener('keydown', (e) => { if (e.key === 'Enter') doSearch(); });
  // 视觉增强切换：重载并带 ?vis=high（增强只在加载时应用一次，标准版零改动）
  ui.visBtn?.addEventListener('click', () => {
    const url = new URL(window.location.href);
    if (url.searchParams.get('vis') === 'high') url.searchParams.delete('vis');
    else url.searchParams.set('vis', 'high');
    window.location.href = url.toString();
  });
  ui.dashBtn?.addEventListener('click', () => dashboard?.open());
  // 旋转、平移相机与点选店铺共用画布，拖动结束不触发点选。
  canvas.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || pointer.isLocked) return;
    pointerGesture = { id: event.pointerId, x: event.clientX, y: event.clientY, distance: 0 };
    if (viewMode !== 'orbit') canvas.setPointerCapture?.(event.pointerId);
    canvas.focus();
  });
  canvas.addEventListener('pointermove', (event) => {
    if (pointerGesture?.id !== event.pointerId || pointer.isLocked) return;
    const dx = event.clientX - pointerGesture.x;
    const dy = event.clientY - pointerGesture.y;
    pointerGesture.x = event.clientX;
    pointerGesture.y = event.clientY;
    pointerGesture.distance += Math.hypot(dx, dy);
    if (viewMode === 'orbit' || guide?.isAnimating()) return;
    dragRotation.setFromQuaternion(camera.quaternion);
    dragRotation.y -= dx * 0.002;
    dragRotation.x = THREE.MathUtils.clamp(dragRotation.x - dy * 0.002, -Math.PI / 2 + 0.01, Math.PI / 2 - 0.01);
    camera.quaternion.setFromEuler(dragRotation);
  });
  canvas.addEventListener('pointercancel', () => { pointerGesture = null; });
  canvas.addEventListener('click', (event) => {
    const wasDrag = (pointerGesture?.distance ?? 0) > 4;
    pointerGesture = null;
    if (wasDrag) return;
    if (guide?.isAnimating()) { stopGuide(); return; }
    if (pointer.isLocked) return;
    const hit = storeAtPointer(event);
    if (hit?.store) { pickStore(hit.store); return; }
    if (hit) {
      setMessage(`<strong>${hit.floor.toUpperCase()} · ${hit.blockId}</strong><br/>数据待补：这个铺位暂未登记店名。`);
      return;
    }
    if (viewMode === 'firstPerson' && !pointer.isLocked) pointer.lock();
  });
  // Pointer lock may be unavailable in embedded browsers. Losing it must not
  // silently eject the user from first person; drag-look remains available.
  pointer.addEventListener('unlock', () => {
    pointerGesture = null;
    keys.clear();
  });
  window.addEventListener('keydown', (e) => {
    if (e.target?.matches?.('input, textarea, select, [contenteditable], #dashboard button')) return;
    if (document.getElementById('dashboard')?.classList.contains('open')) return;
    if (moveKeys.has(e.code) && viewMode !== 'orbit' && !(e.code === 'Space' && e.target?.matches?.('button'))) {
      if (viewMode === 'flight' || (e.code !== 'Space' && e.code !== 'KeyC')) {
        keys.add(e.code);
        e.preventDefault();
      }
    }
    if (e.code === 'KeyE' && viewMode === 'firstPerson' && !e.repeat) {
      const boarded = guide?.boardNearby(currentFloor, { x: camera.position.x, z: camera.position.z });
      if (boarded) {
        keys.clear();
        if (pointer.isLocked) pointer.unlock();
        canvas.focus();
      } else if (!manualTour && !guide?.isAnimating() && liftRide?.call(currentFloor, camera.position)) {
        if (pointer.isLocked) pointer.unlock();
        canvas.focus();
      } else if (manualTour && !guide?.isAnimating()) {
        setMessage('请沿黄色路线走近下一段梯口，再按 E。');
      }
    }
    if (e.key === 'Escape') {
      if (guide?.isAnimating()) stopGuide();
      else if (viewMode === 'flight') exitFlight();
      else if (viewMode === 'firstPerson' && !holdViewForLift()) setViewMode('orbit');
    }
    // 数字键 1..8 直接切层，0 = 全部
    if (/^Digit[0-8]$/.test(e.code)) {
      const n = Number(e.code.slice(5));
      const id = n === 0 ? 'all' : `f${n}`;
      if (id === 'all' || model.floors.some((f) => f.id === id)) showFloor(id);
    }
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  window.addEventListener('blur', () => keys.clear());
}

async function init() {
  const { plans, align } = await loadPlans();
  if (!plans.length) {
    setMessage('<strong>没有平面数据</strong>：data/plans/f*/plan.json 缺失');
    return;
  }
  model = buildPlanFloors(plans, { align });
  addPlanEscalators(model, align, navigation.escalatorFits || []);
  addPlanEntrance(model, navigation.entranceFits);
  addPlanLifts(model, align, navigation.liftFits);
  scene.add(model.group);

  // 视觉增强（可选）：默认关闭，?vis=high 开启。只改材质/灯光/氛围，不改几何与数据。
  const visHigh = new URLSearchParams(window.location.search).get('vis') === 'high';
  if (ui.visBtn) ui.visBtn.textContent = visHigh ? '标准模型' : '视觉增强';
  if (visHigh) {
    try { window.__visualUpgrade = applyVisualUpgrade({ scene, camera, model }); }
    catch (err) { console.warn('[visualUpgrade] 升级未完全应用：', err); }
  }

  // 全方位模型呈现层：PBR 材质、环境反射、程序化细节几何。不改几何布局、
  // 不改 plan.json / stores.json、不接管渲染循环、不碰导览与看板。
  // ?sc0=1 回退原始观感（A/B 与验收取证）；?scnight=1 夜景。
  const scParams = new URLSearchParams(window.location.search);
  if (!scParams.has('sc0')) {
    showcase = attachShowcase({ scene, renderer, model, plans, align });
    showcase.setFloor(currentFloor);
    if (scParams.get('scnight') === '1') showcase.setMode('night');
  }

  // 点位表：看板与搜索共用。缺失时 loadStores 回退占位数据并把 source 带出来，
  // 界面按 source 提示，不把示意值说成实测（A09/A10 口径）。
  const loaded = await loadStores();
  allStores = loaded.stores;
  // 几何/看板只吃有坐标的点位；无坐标的名录条目（coordNote 说明）只给搜索用（#170）
  stores = allStores.filter((s) => Number.isFinite(s.x) && Number.isFinite(s.z));
  loadSource = loaded.source;
  searchableStores = [...allStores];
  for (const { floor, plan } of plans) {
    const names = namesByFloor[floor]?.blocks;
    const covered = new Map();
    for (const store of allStores.filter((item) => item.floor === floor)) {
      const hit = matchStoreToBlock(store, names, plan);
      for (const id of hit?.ties ?? []) {
        if (!covered.has(id)) covered.set(id, store);
      }
    }
    const added = new Set();
    for (const [blockId, block] of planShopBlocks(plan, names)) {
      const store = {
        ...covered.get(blockId), id: `${floor}:${blockId}`, name: block.name, unitNo: block.unitNo,
        blockId, floor, navigable: true,
      };
      shopsByBlock.set(store.id, store);
      if (covered.has(blockId) || added.has(block.name)) continue;
      searchableStores.push(store);
      added.add(block.name);
    }
  }

  currentFloor = 'all';
  applyLayout();
  renderFloorBar();

  // 新页导览（#147 路 B）：只在 plan 坐标系里落点，不混 stores 示意坐标。
  guide = createPlanGuide({
    camera, controls: orbit, model, plans, align, namesByFloor, navigation,
    onFloorChange: (id, preservePose) => setFloor(id, { fromButton: false, preservePose }),
    onStep: () => {},
    onMessage: (html) => setMessage(html),
    onManualStart: () => setViewMode('firstPerson', { preservePose: true }),
    // 导览期间临时收起外壳（否则相机在楼内只看到灰墙内表面）；
    // 结束后按当前层与用户自己的剖切开关恢复。
    onShellCut: (hide) => {
      if (!model) return;
      if (hide) model.setShellCut(0.01);
      else applyShellCut();
    },
  });
  guide.setPathFactory(drawGuidePath, clearGuidePath);
  liftRide = createPlanLiftRide({
    model, camera, onMessage: setMessage,
    onFloorChange: (id) => {
      keys.clear();
      setFloor(id, { fromButton: false, preservePose: true });
      if (id === 'all') model.setShellCut(0.01);
    },
  });
  bindLiftFloors();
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

  let lastFrame;
  function animate(ts) {
    const dt = lastFrame === undefined ? 0 : Math.min((ts - lastFrame) / 1000, 0.05);
    lastFrame = ts;
    perf.frame(ts);
    const liftMoving = liftRide?.update(dt, viewMode === 'firstPerson' ? currentFloor : null);
    const animating = liftMoving || guide?.update(dt, { onFoot: viewMode === 'firstPerson' && currentFloor !== 'all' });
    syncManualTourStatus();
    updateTransferHint(dt, animating);
    if (!animating) updateMovement(dt);
    syncLiftFloors();
    if (viewMode === 'orbit' && !animating) orbit.update();
    renderer.render(scene, camera);
    requestAnimationFrame(animate);
  }
  requestAnimationFrame(animate);

  window.__scene3d = { model, scene, camera, setFloor, setViewMode, planToWorld, floorBaseY };
  window.__guide = guide;
  window.__liftRide = { getStatus: () => liftRide?.status(currentFloor) ?? null };
  window.__manualTour = {
    getStatus: () => syncManualTourStatus(),
    getTrace: () => guide?.manualRouteTrace?.() ?? [],
  };
  window.__perf = perf;
  // 楼板基准面（本层地面 y）。legacy 的 floorView.getFloorTop 返回 level.y + 半板厚，
  // 新页取 floorBaseY(index)，两者差 0.15m，对 A13-3「眼高 +1.6m 看墙板交接」无影响。
  const floorTopOf = (floorId) => {
    const i = model.floors.findIndex((f) => f.id === floorId);
    return i < 0 ? null : floorBaseY(i);
  };

  // 与旧页 __view 对齐的只读探针接口（新页导览取证用）：不暴露写操作。
  window.__view = {
    // 只读引用：A13 取证脚本要遍历场景 / 直接摆相机，与 legacy 页 main.js 的 __view 同名同义。
    scene, camera,
    getFloor: () => currentFloor,
    getMode: () => viewMode,
    getPose: () => ({
      p: [camera.position.x, camera.position.y, camera.position.z],
      t: [orbit.target.x, orbit.target.y, orbit.target.z],
    }),
    getAnimating: () => !!guide?.isAnimating?.(),
    // 固定机位：A13 取证（scripts/capture-a13-views.mjs）靠它复现同一张图。
    // 与 legacy 页 main.js 的同名钩子同语义：只读引用 + 摆相机，不参与业务逻辑。
    // 没有它，取证脚本只能拖拽凑机位，拍不出「改前/改后同机位」。
    setPose: (p, t) => {
      camera.position.set(p[0], p[1], p[2]);
      orbit.target.set(t[0], t[1], t[2]);
      orbit.update();
    },
    // 楼板基准面（本层地面 y），见上方 floorTopOf 的语义说明。
    floorTop: floorTopOf,
    // legacy `__view.floorView` 兼容垫片（队长 12-06 拍板补，见 #167 收尾记录）。
    // 旧探针 / 取证脚本按 legacy 名字调 floorView.setFloor / getFloorTop / getFloor，
    // 新页没有独立的楼层视图模块，这里把三者映射到本页同义实现：
    //   setFloor    → setFloor(id)，与 __scene3d.setFloor 同一入口（默认 fromButton=true）
    //   getFloor    → currentFloor
    //   getFloorTop → floorTopOf，即 __view.floorTop（与 legacy 差 0.15m 半板厚）
    // compat 标记用来区分「真 legacy 楼层视图模块」与「本页别名」：
    // capture-a13-views.mjs 的页面类型探测据此不会把新页误标成 legacy。
    floorView: {
      compat: 'plan',
      setFloor: (id) => setFloor(id),
      getFloor: () => currentFloor,
      getFloorTop: (floorId) => floorTopOf(floorId),
    },
  };
}

init();
