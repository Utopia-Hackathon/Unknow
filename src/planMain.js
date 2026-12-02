// 平面建模预览入口（D015 两图制，plan.html 用）。
//
// 只干一件事：把 data/plans/f*/plan.json 建成 3D，供核对「建模对不对」。
// 没有搜索、没有导航、没有看板、没有贴图——那些等建模定稿后按 D015 §5 逐步接回。
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { buildScene } from './scene.js';
import { buildPlanModel, setPlanFloor, planStats, FLOOR_H } from './planModel.js';

const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

const scene = buildScene();
const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 800);
const orbit = new OrbitControls(camera, renderer.domElement);
orbit.enableDamping = true;

const bar = document.getElementById('bar');
const note = document.getElementById('note');

function resize() {
  const w = canvas.clientWidth || window.innerWidth;
  const h = canvas.clientHeight || window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

async function loadPlans() {
  const plans = [];
  for (let i = 1; i <= 8; i++) {
    const floor = `f${i}`;
    try {
      const res = await fetch(`./data/plans/${floor}/plan.json`, { cache: 'no-store' });
      if (!res.ok) continue;
      plans.push({ floor, plan: await res.json() });
    } catch {
      // 该层还没出 SVG，跳过
    }
  }
  return plans;
}

function camFor(b, { all }) {
  const span = Math.max(b.w, b.d);
  if (all) {
    camera.position.set(span * 0.95, b.topY + span * 0.85, span * 1.05);
    orbit.target.set(0, b.topY * 0.4, 0);
  } else {
    camera.position.set(span * 0.62, b.topY + span * 0.62, span * 0.72);
    orbit.target.set(0, b.topY * 0.2, 0);
  }
  orbit.update();
}

async function init() {
  const plans = await loadPlans();
  if (!plans.length) {
    note.innerHTML = '<b>没有可用的 plan.json</b>：先把每层平面 SVG 放进 data/plans/f&lt;层&gt;/plan.svg，再跑 node scripts/plan-svg.mjs。';
    return;
  }
  // 层间对齐表（可选）：scripts/plan-align.mjs 生成，缺失就按各层包围盒中心直接叠
  let align = null;
  try {
    const r = await fetch('./data/plans/CALIBRATION.json', { cache: 'no-store' });
    if (r.ok) align = (await r.json()).floors;
  } catch { /* 没有对齐表也能跑 */ }
  const model = buildPlanModel(plans, { align });
  scene.add(model.group);

  const stats = planStats(plans);
  console.info('[plan] 对齐表', align ? '已载入' : '无');
  console.info('[plan] 层统计', JSON.stringify(stats));
  window.__plan = { model, stats, camera, orbit };

  let current = 'all';
  let shellOn = false;
  const floorButtons = [];

  const apply = (id) => {
    current = id;
    setPlanFloor(model, id, { shell: shellOn });
    for (const b of floorButtons) b.classList.toggle('active', b.dataset.f === id);
    const s = id === 'all' ? null : stats[id];
    const plan = plans.find((p) => p.floor === id)?.plan;
    note.innerHTML = id === 'all'
      ? `全部 ${plans.length} 层｜units ${plans.reduce((a, p) => a + (stats[p.floor]?.unit || 0), 0)}｜`
        + '几何全部来自 <b>data/plans/f*/plan.json</b>（平面 SVG 描摹），无名字、无贴图。左键旋转，滚轮缩放。'
      : `<b>${id.toUpperCase()}</b>｜unit ${s?.unit ?? 0}｜void ${s?.void ?? 0}｜${plan?.calibration || ''}｜包围盒 ${plan?.viewBox.w}×${plan?.viewBox.h} m`;
  };

  const mkBtn = (id, name) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = name;
    b.dataset.f = id;
    b.addEventListener('click', () => {
      apply(id);
      camFor(model.bounds, { all: id === 'all' });
    });
    bar.appendChild(b);
    floorButtons.push(b);
    return b;
  };

  mkBtn('all', '全部');
  for (const p of plans) mkBtn(p.floor, p.floor.toUpperCase());

  // 外壳开关（默认关：看地块；开了看体量闭合）
  const shellBtn = document.createElement('button');
  shellBtn.type = 'button';
  shellBtn.textContent = '外壳：关';
  shellBtn.addEventListener('click', () => {
    shellOn = !shellOn;
    shellBtn.textContent = shellOn ? '外壳：开' : '外壳：关';
    setPlanFloor(model, current, { shell: shellOn });
  });
  bar.appendChild(shellBtn);

  const tag = document.createElement('span');
  tag.className = 'tag';
  tag.textContent = `plan.json × ${plans.length}｜层高 ${FLOOR_H}m`;
  bar.appendChild(tag);

  apply('all');
  camFor(model.bounds, { all: true });

  const clock = new THREE.Clock();
  function animate() {
    orbit.update();
    renderer.render(scene, camera);
    requestAnimationFrame(animate);
  }
  animate();
  void clock;
}

init();
