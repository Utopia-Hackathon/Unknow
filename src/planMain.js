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

function focusBounds(b, { all = false } = {}) {
  const r = Math.max(b.w, b.d) * 0.9 + 12;
  camera.position.set(r * 0.85, all ? r * 0.8 : b.topY + r * 0.35, r * 0.95);
  orbit.target.set(0, all ? b.topY * 0.35 : b.topY * 0.25, 0);
  orbit.update();
}

async function init() {
  const plans = await loadPlans();
  if (!plans.length) {
    note.innerHTML = '<b>没有可用的 plan.json</b>：先把每层平面 SVG 放进 data/plans/f&lt;层&gt;/plan.svg，再跑 node scripts/plan-svg.mjs 解析。';
    return;
  }
  const model = buildPlanModel(plans);
  scene.add(model.group);

  const stats = planStats(plans);
  console.info('[plan] 层统计', JSON.stringify(stats));
  window.__plan = { model, stats, camera };

  // 楼层按钮：有 plan.json 的层才出
  const opts = [{ id: 'all', name: '全部' }, ...plans.map((p) => ({ id: p.floor, name: p.floor.toUpperCase() }))];
  let current = 'all';
  const buttons = [];
  for (const o of opts) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = o.name;
    b.addEventListener('click', () => {
      current = o.id;
      setPlanFloor(model, o.id);
      buttons.forEach((x) => x.classList.toggle('active', x.dataset.f === o.id));
      if (o.id === 'all') focusBounds(model.bounds, { all: true });
      else {
        const f = model.floors.find((x) => x.floor === o.id);
        camera.position.set(model.bounds.w * 0.7, (f?.y || 0) + FLOOR_H + model.bounds.w * 0.45, model.bounds.d * 0.7);
        orbit.target.set(0, (f?.y || 0) + 1, 0);
        orbit.update();
      }
    });
    b.dataset.f = o.id;
    bar.appendChild(b);
    buttons.push(b);
  }
  const tag = document.createElement('span');
  tag.className = 'tag';
  tag.textContent = `plan.json × ${plans.length}｜units ${plans.reduce((s, p) => s + (stats[p.floor]?.unit || 0), 0)}｜scale 暂按各层 plan.json`;
  bar.appendChild(tag);

  buttons[0].classList.add('active');
  setPlanFloor(model, 'all');
  focusBounds(model.bounds, { all: true });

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
