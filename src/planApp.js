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
import { addPlanEscalators } from './planEscalators.js';

const canvas = document.getElementById('scene');
canvas.tabIndex = 0;
const ui = {
  floorBar: document.getElementById('floor-bar'),
  viewBtn: document.getElementById('view-btn'),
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
  recenterBtn: document.getElementById('recenter-btn'),
  cutBtn: document.getElementById('cut-btn'),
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
let allStores = [];   // 含「只供搜索、无坐标」的名录条目（#170）
let searchableStores = [];
let selectedStore = null;
let loadSource = 'mock';
let dashboard = null;
let guide = null;
let namesByFloor = {};
let shellCut = false;     // 剖切开关：true 时收起外壳，露出室内
let manualTour = null;
let firstPersonSnapshot = null;
const keys = new Set();
let dragLook = null;
let suppressLockClick = false;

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
let hintFloor = null;
let hintCountdown = 0;
function updateTransferHint(dt, animating) {
  hintCountdown -= dt;
  if (hintCountdown > 0) return;
  hintCountdown = 0.2;
  const next = viewMode === 'firstPerson' && currentFloor !== 'all' && !animating
    ? guide?.nearbyTransferFloor?.(currentFloor, { x: camera.position.x, z: camera.position.z }) ?? null : null;
  if (next === hintFloor) return;
  hintFloor = next;
  transferHint.textContent = next ? `按 E 乘扶梯至 ${next.toUpperCase()}（模型示意）` : '';
  transferHint.style.display = next ? 'block' : 'none';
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
  if (currentFloor === 'all') {
    setPlanLayout(model, null, { all: true });
  } else {
    setPlanLayout(model, currentFloor, { firstPerson: viewMode === 'firstPerson' });
  }
  // 剖切：单层视图默认把外壳裁掉，露出室内；「剖切」按钮再切一次状态。
  applyShellCut();
}

function applyShellCut() {
  if (!model) return;
  if (currentFloor === 'all') {
    model.setShellCut(null);
    return;
  }
  const floorY = model.floors.find((f) => f.id === currentFloor)?.y ?? 0;
  // 单层默认只保留墙到本层顶面，隐藏高层与塔楼；开启剖切后再把本层以上的墙全部裁掉。
  model.setShellCut(shellCut ? floorY : floorY + FLOOR_H);
}

function ensureInteriorView() {
  if (shellCut) return;
  shellCut = true;
  applyShellCut();
  if (ui.cutBtn) ui.cutBtn.textContent = '关闭剖切';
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
  } else if (fromButton) {
    if (floorId === 'all') frameAll();
    else frameFloor(floorId);
  }
  const name = floorId === 'all' ? '全部楼层' : floorId.toUpperCase();
  if (fromButton) setMessage(`已切到 <strong>${name}</strong>${viewMode === 'firstPerson' ? '（第一人称，WASD 走动）' : ''}`);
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
    btn.addEventListener('click', () => {
      if (guide?.isAnimating()) { stopGuide(); return; }
      guide?.cancel();
      setFloor(o.id);
    });
    ui.floorBar.appendChild(btn);
  }
  highlightFloorButton(currentFloor);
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

function setViewMode(mode, { preservePose = false } = {}) {
  const previousMode = viewMode;
  viewMode = mode;
  if (mode === 'firstPerson') {
    orbit.enabled = false;
    // 第一人称站在楼内；保留完整外壳只会看到内表面，必须先露出当前层。
    ensureInteriorView();
    if (currentFloor === 'all') {
      currentFloor = firstPersonSnapshot?.floor ?? model.floors[0].id;
      guide?.setVisibleFloor?.(currentFloor);
      highlightFloorButton(currentFloor);
    }
    applyLayout();
    const restoreManualPose = manualTour?.active && firstPersonSnapshot?.floor === currentFloor;
    if (restoreManualPose) {
      camera.position.copy(firstPersonSnapshot.position);
      camera.quaternion.copy(firstPersonSnapshot.quaternion);
      orbit.target.copy(firstPersonSnapshot.target);
    } else if (!preservePose) {
      placeFirstPerson(currentFloor);
    }
    ui.viewBtn.textContent = '切换到总览';
    setMessage('第一人称：<strong>左拖转头</strong>，WASD / 方向键走动，E 乘梯；Esc 返回总览');
  } else {
    if (previousMode === 'firstPerson') {
      // 手动路线切到总览时必须保留楼层与机位，回第一人称才能沿原路线继续。
      firstPersonSnapshot = {
        floor: currentFloor === 'all' ? (manualTour?.currentFloor ?? model.floors[0].id) : currentFloor,
        position: camera.position.clone(),
        quaternion: camera.quaternion.clone(),
        target: orbit.target.clone(),
      };
    }
    if (currentFloor !== 'all') {
      currentFloor = 'all';
      guide?.setVisibleFloor?.(currentFloor);
      highlightFloorButton(currentFloor);
    }
    pointer.unlock();
    orbit.enabled = true;
    applyLayout();
    frameAll();
    ui.viewBtn.textContent = '切换到第一人称';
    setMessage(manualTour?.active
      ? '总览：拖拽旋转，滚轮缩放；黄色路线会穿过楼板保持可见，切回第一人称可继续走'
      : '总览：拖拽旋转，滚轮缩放');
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
  if (keys.has('KeyW') || keys.has('ArrowUp')) move.add(forward);
  if (keys.has('KeyS') || keys.has('ArrowDown')) move.sub(forward);
  if (keys.has('KeyD') || keys.has('ArrowRight')) move.add(right);
  if (keys.has('KeyA') || keys.has('ArrowLeft')) move.sub(right);
  if (move.lengthSq() === 0) return;
  move.normalize().multiplyScalar(speed);

  const nx = camera.position.x + move.x;
  const nz = camera.position.z + move.z;
  const ok = (x, z) => canWalkSegment(model, currentFloor, camera.position, { x, z });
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

function pickStore(s) {
  selectedStore = s;
  if (guide?.isAnimating()) { stopGuide(); return; }
  guide?.cancel();
  ensureInteriorView();
  const known = model.floors.some((f) => f.id === s.floor);
  const floorName = model.floors.find((f) => f.id === s.floor)?.id?.toUpperCase() || s.floor;
  // #147 路 B：先尝试在新平面上落门口并跳过去；落不了如实标「数据待补」，不硬搬 stores 示意坐标。
  if (guide) {
    const r = guide.flyToStore(s);
    if (r.ok) {
      const preview = r.frontage ? '门面样板 · 模型位置待现场核对' :
        `店门预览 · 模型门口点来自平面数据${r.target?.snapped ? `（吸附 ${r.target.snapped.toFixed(2)}m）` : ''}`;
      setMessage(
        `<strong>${s.name}</strong><br/>${floorName} · ${s.category || ''}<br/>`
        + `<span class="dim">${preview}</span>`
      );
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
  if (ui.manualRouteBtn) {
    ui.manualRouteBtn.textContent = manualTour ? '停止手动路线' : '沿路线手动走';
    ui.manualRouteBtn.classList.toggle('tour-active', !!manualTour);
    ui.manualRouteBtn.setAttribute('aria-pressed', manualTour ? 'true' : 'false');
  }
  return manualTour;
}

function showModelEntranceInfo() {
  const floor = 'F1';
  setMessage(
    '<strong>1F 模型入口</strong><br/>'
    + '起点取自主走廊南缘的可走模型点，门洞精确位置仍待现场核对。<br/>'
    + `<span class="dim">${floor} 选好目标店后，点击“沿路线手动走”：WASD 到梯口，按 E 乘梯，逐层到 8F；总览可查看同一路线。</span>`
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
  ensureInteriorView();
  guide?.cancel();
  const result = guide?.startManualTour?.(selectedStore);
  if (!result?.ok) {
    setMessage(`<strong>手动路线未就绪</strong><br/><span class="dim">${result?.reason || '导航模块未就绪'}</span>`);
    return;
  }
  syncManualTourStatus();
  const targetFloor = String(result.targetFloor || selectedStore.floor || '').toUpperCase();
  setMessage(
    `<strong>从 1F 模型入口走向 ${selectedStore.name}</strong><br/>`
    + `目标 ${targetFloor}，共 ${result.steps} 段设备。沿黄色路线走，靠近梯口按 <strong>E</strong>；`
    + '到站后继续自行前往下一段扶梯，<strong>不会自动瞬移或跳层</strong>。<br/>'
    + '<span class="dim">入口为模型走廊点，非现场核验门洞；可用“切换到总览”查看完整路线，再切回继续。</span>'
  );
}

function bindUI() {
  ui.viewBtn?.addEventListener('click', () => {
    if (guide?.isAnimating()) { stopGuide(); return; }
    setViewMode(viewMode === 'orbit' ? 'firstPerson' : 'orbit');
  });
  ui.entranceBtn?.addEventListener('click', showModelEntranceInfo);
  ui.manualRouteBtn?.addEventListener('click', startManualRoute);
  ui.escalatorBtn?.addEventListener('click', () => {
    if (guide?.isAnimating()) { stopGuide(); return; }
    ensureInteriorView();
    const result = guide?.previewEscalator(currentFloor);
    if (!result?.ok) setMessage(result?.reason || '扶梯待加载');
  });
  ui.escalatorFromFirstBtn?.addEventListener('click', () => {
    if (guide?.isAnimating()) { stopGuide(); return; }
    ensureInteriorView();
    const result = guide?.previewEscalator('f1', { startOnFirst: true, store: selectedStore });
    if (!result?.ok) setMessage(result?.reason || '扶梯待加载');
  });
  ui.adjacentEscalatorBtn?.addEventListener('click', () => {
    if (guide?.isAnimating()) { stopGuide(); return; }
    ensureInteriorView();
    const result = guide?.previewEscalator('f1', { startOnFirst: true, adjacentOnly: true });
    if (!result?.ok) setMessage(result?.reason || '扶梯待加载');
  });
  ui.findEscalatorBtn?.addEventListener('click', () => {
    if (guide?.isAnimating()) { stopGuide(); return; }
    if (viewMode !== 'firstPerson' || currentFloor === 'all') {
      setMessage('请先切到第一人称，再找本层扶梯');
      return;
    }
    const result = guide?.walkToEscalator?.(currentFloor, { x: camera.position.x, z: camera.position.z });
    if (!result?.ok) setMessage(result?.reason || '本层扶梯路线待核');
  });
  ui.recenterBtn?.addEventListener('click', () => {
    if (guide?.isAnimating()) stopGuide();
    guide?.cancel();
    keys.clear();
    if (viewMode !== 'firstPerson') setViewMode('firstPerson');
    else placeFirstPerson(currentFloor === 'all' ? 'f1' : currentFloor);
    setMessage(`已回到 <strong>${currentFloor === 'all' ? 'F1' : currentFloor.toUpperCase()}</strong> 中庭机位；左拖转头，WASD / 方向键走动`);
  });
  ui.walkPreviewBtn?.addEventListener('click', () => {
    if (guide?.isAnimating()) { stopGuide(); return; }
    if (!selectedStore) { setMessage('请先搜索并选择目标店铺'); return; }
    ensureInteriorView();
    guide.cancel();
    const from = viewMode === 'firstPerson' && currentFloor === selectedStore.floor ?
      { x: camera.position.x, z: camera.position.z } : null;
    const result = guide.previewWalkToStore(selectedStore, from);
    setMessage(result.ok ? '同层试走：沿模型可走面前往门口候选点' : `<strong>路线待核</strong>：${result.reason}`);
  });
  ui.previewRouteBtn?.addEventListener('click', () => {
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
    if (ui.cutBtn) ui.cutBtn.textContent = shellCut ? '关闭剖切' : '剖切外壳';
    setMessage(shellCut ? '剖切：收起外壳，露出当前层室内' : '外壳恢复');
  });
  ui.searchBtn?.addEventListener('click', doSearch);
  ui.searchInput?.addEventListener('keydown', (e) => { if (e.key === 'Enter') doSearch(); });
  ui.dashBtn?.addEventListener('click', () => dashboard?.open());
  // 拖动看周围也能工作，包含禁止 pointer lock 的内嵌浏览器。
  canvas.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || viewMode !== 'firstPerson' || pointer.isLocked || guide?.isAnimating()) return;
    dragLook = { id: event.pointerId, x: event.clientX, y: event.clientY, distance: 0 };
    canvas.setPointerCapture?.(event.pointerId);
    canvas.focus();
  });
  canvas.addEventListener('pointermove', (event) => {
    if (!dragLook || dragLook.id !== event.pointerId || pointer.isLocked) return;
    const dx = event.clientX - dragLook.x;
    const dy = event.clientY - dragLook.y;
    dragLook.x = event.clientX;
    dragLook.y = event.clientY;
    dragLook.distance += Math.hypot(dx, dy);
    const rotation = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ');
    rotation.y -= dx * 0.002;
    rotation.x = Math.max(-Math.PI / 2 + 0.01, Math.min(Math.PI / 2 - 0.01, rotation.x - dy * 0.002));
    camera.quaternion.setFromEuler(rotation);
  });
  canvas.addEventListener('pointerup', (event) => {
    if (dragLook?.id !== event.pointerId) return;
    suppressLockClick = dragLook.distance > 3;
    dragLook = null;
  });
  canvas.addEventListener('pointercancel', () => { dragLook = null; });
  canvas.addEventListener('click', () => {
    // 导览进行中：点画面 = 中断导览、交还控制（不然用户想自己看却被镜头拽着走）
    if (guide?.isAnimating()) { stopGuide(); return; }
    if (suppressLockClick) { suppressLockClick = false; return; }
    if (viewMode === 'firstPerson' && !pointer.isLocked) pointer.lock();
  });
  // Pointer lock may be unavailable in embedded browsers. Losing it must not
  // silently eject the user from first person; drag-look remains available.
  pointer.addEventListener('unlock', () => {
    dragLook = null;
    keys.clear();
    canvas.focus();
  });
  window.addEventListener('keydown', (e) => {
    if (e.target?.matches?.('input, textarea, select')) return;
    if (e.code === 'KeyE' && viewMode === 'firstPerson' && !e.repeat) {
      const boarded = guide?.boardNearby(currentFloor, { x: camera.position.x, z: camera.position.z });
      if (boarded) {
        keys.clear();
        if (pointer.isLocked) pointer.unlock();
        canvas.focus();
      }
    }
    keys.add(e.code);
    if (e.key === 'Escape') {
      // Esc 先取消导览，再退出第一人称；导览优先（它接管相机时 WASD 已停）
      if (guide?.isAnimating()) stopGuide();
      else if (viewMode === 'firstPerson') { guide?.cancel(); setViewMode('orbit'); }
    }
    // 数字键 1..8 直接切层，0 = 全部
    if (/^Digit[0-8]$/.test(e.code)) {
      if (guide?.isAnimating()) { stopGuide(); return; }
      const n = Number(e.code.slice(5));
      const id = n === 0 ? 'all' : `f${n}`;
      if (id === 'all' || model.floors.some((f) => f.id === id)) { guide?.cancel(); setFloor(id); }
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
  scene.add(model.group);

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
    const covered = new Set(stores.filter((store) => store.floor === floor).flatMap((store) => {
      const hit = matchStoreToBlock(store, names, plan);
      return hit?.ties ?? [];
    }));
    const added = new Set();
    for (const [blockId, block] of planShopBlocks(plan, names)) {
      if (covered.has(blockId) || added.has(block.name)) continue;
      // 平面命名块有可解析的门脸候选，不伪造 x/z；用显式 navigable 标记让搜索
      // 与「仅目录、无坐标」区分开。
      searchableStores.push({ id: `${floor}:${blockId}`, blockId, name: block.name, floor, navigable: true });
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
    const animating = guide?.update(dt) || false;
    syncManualTourStatus();
    updateTransferHint(dt, animating);
    if (!animating) updateFirstPerson(dt); // 导览接管相机时不跑 WASD，避免打架
    if (viewMode === 'orbit' && !animating) orbit.update();
    renderer.render(scene, camera);
    requestAnimationFrame(animate);
  }
  requestAnimationFrame(animate);

  window.__scene3d = { model, scene, camera, setFloor, setViewMode, planToWorld, floorBaseY };
  window.__guide = guide;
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
