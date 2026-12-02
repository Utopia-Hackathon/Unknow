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

const canvas = document.getElementById('scene');
const ui = {
  floorBar: document.getElementById('floor-bar'),
  viewBtn: document.getElementById('view-btn'),
  panel: document.getElementById('panel'),
  badge: document.getElementById('badge'),
};

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
// 外壳分层用裁剪面（看单层时把 32m 的整体墙裁到该层顶面）
renderer.localClippingEnabled = true;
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
const keys = new Set();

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
  camera.position.set(span * 0.95, b.topY + span * 0.9, span * 1.05);
  orbit.target.set(0, b.topY * 0.45, 0);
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

function bindUI() {
  ui.viewBtn?.addEventListener('click', () => setViewMode(viewMode === 'orbit' ? 'firstPerson' : 'orbit'));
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

  currentFloor = 'all';
  applyLayout();
  renderFloorBar();
  bindUI();
  frameAll();
  if (ui.badge) {
    const units = plans.reduce((s, p) => s + p.plan.blocks.filter((b) => b.kind === 'unit').length, 0);
    ui.badge.textContent = `新建模 · ${plans.length} 层 · ${units} 店铺体块 · ${FLOOR_H}m/层`;
  }
  setMessage('新建模：<strong>点楼层</strong>看单层（高于该层的自动隐藏），<strong>切第一人称</strong>走进通道；Esc 回总览');

  const clock = new THREE.Clock();
  function animate() {
    const dt = Math.min(clock.getDelta(), 0.05);
    updateFirstPerson(dt);
    if (viewMode === 'orbit') orbit.update();
    renderer.render(scene, camera);
    requestAnimationFrame(animate);
  }
  animate();

  window.__scene3d = { model, scene, camera, setFloor, setViewMode, planToWorld, floorBaseY };
}

init();
