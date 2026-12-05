import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import { buildScene } from './scene.js';
import { loadStores, CATALOG_NO_COORDS } from './mockData.js';
import { createFloorView } from './floorView.js';
import { searchStores } from './search.js';
import { createGuide } from './guide.js';
import { createDashboard } from './dashboard.js';
import { createEngineAdapter } from './engineAdapter.js';
import { createWorld } from './engine/index.js';
import { DEMO_SEED, demoConfig } from './demoScenario.js';
import { createPerfMonitor, pixelRatioFor } from './perf.js';
import { loadStorefront } from './texturePipeline.js';
import { isDryRun } from './textureManifest.js';
import { createShell } from './shell.js';
import { buildFloorShops } from './backdropShops.js';
import { buildLevelVerticals } from './verticals.js';
import { isOnSlab, getLayout, registerPoints } from './floorPlan.js';
import { LEVELS, SELECTABLE_LEVELS, ENTRANCES, DATUM } from './building.js';
import { isRepeatPick } from './rideGuard.js';

const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(pixelRatioFor(0));
// 外壳剖切（shell.setCutaway）靠材质级裁剪平面，必须打开这个开关
renderer.localClippingEnabled = true;

const scene = buildScene();
const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 800);
// 两个预设机位：
//   外观（默认）：整栋楼闭合，从东南上方看，主入口所在的南面朝向镜头
//   剖切：D013 的娃娃屋角度，从 +x/+z 斜看进 6–8F
const VIEW_HOME = { x: 62, y: 24, z: 78, tx: 2, ty: -6, tz: 2 };
const VIEW_CUTAWAY = { x: 38, y: 30, z: 46, tx: 4, ty: -6, tz: -2 };
camera.position.set(VIEW_HOME.x, VIEW_HOME.y, VIEW_HOME.z);

const orbit = new OrbitControls(camera, renderer.domElement);
orbit.target.set(VIEW_HOME.tx, VIEW_HOME.ty, VIEW_HOME.tz);
orbit.enableDamping = true;

const pointer = new PointerLockControls(camera, renderer.domElement);

const ui = {
  floorBar: document.getElementById('floor-bar'),
  searchInput: document.getElementById('search-input'),
  searchBtn: document.getElementById('search-btn'),
  results: document.getElementById('results'),
  panel: document.getElementById('panel'),
  viewBtn: document.getElementById('view-btn'),
  stepBtn: document.getElementById('step-btn'),
  nextBtn: document.getElementById('next-btn'),
  cutBtn: document.getElementById('cut-btn'),
  entranceBtn: document.getElementById('entrance-btn'),
  dataBadge: document.getElementById('data-badge'),
};

let stores = [];
let allStores = [];   // 含「只供搜索、无坐标」的名录条目（#170）
let floorView;
let shell;
let guide;
let storeMeshes = new Map();
let viewMode = 'orbit';
let stepMode = false;
let startStoreId = null;
let rideTargetId = null;    // 正在前往的店（#133：同店重复点选不再打断导览）
let cutaway = false;        // 剖切开关，默认关（D014 §3：主演示走封闭外观 + 入口进入）
let startFromEntrance = false; // 「从入口出发」一次性开关（#101）
const keys = new Set();

// 帧率监控（Issue #19 / E-03）。默认不显示 HUD，答辩画面里不能出现调试面板；
// 验收时用 ?debug=1 打开，控制台有 window.__perf.stats() / dump() 可落盘 JSON。
const perf = createPerfMonitor({
  debug: new URLSearchParams(location.search).has('debug'),
  onLevelChange: (levelIndex) => applyQuality(levelIndex),
});

// 降档只降画质，不降交互：像素比先降，L2 再让场景侧关掉次要细节。
function applyQuality(levelIndex) {
  renderer.setPixelRatio(pixelRatioFor(levelIndex));
  const w = canvas.clientWidth || window.innerWidth;
  const h = canvas.clientHeight || window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  // floorView / shell 在 init() 里才创建；降档可能在它之前触发，用可选调用。
  // L2 关次要细节；回升到 L0/L1 时恢复（#91 允许回升一档，否则细节永远回不来）。
  const detail = levelIndex >= 2 ? 2 : 0;
  if (typeof floorView?.setDetailLevel === 'function') floorView.setDetailLevel(detail);
  if (typeof shell?.setDetailLevel === 'function') shell.setDetailLevel(detail);
}

function resize() {
  const w = canvas.clientWidth || window.innerWidth;
  const h = canvas.clientHeight || window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

function setMessage(text, kind = 'info') {
  if (!ui.panel) return;
  ui.panel.className = `hud-panel ${kind}`;
  ui.panel.innerHTML = text;
}

function disposeGroup(group) {
  if (!group) return;
  group.traverse((o) => {
    if (o.isMesh) {
      o.geometry?.dispose();
      if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
      else o.material?.dispose();
    }
  });
  group.clear();
}

function clearShops() {
  for (const level of LEVELS) {
    // 共享材质会被多个 mesh 重复 dispose，three 对已释放材质是幂等的，无副作用
    disposeGroup(floorView?.getGroup(level.id));
    disposeGroup(floorView?.getBackdropGroup(level.id));
  }
  storeMeshes = new Map();
}

// 铺一层：契约点位 + 背景铺位 + 停车区 + 本层垂直交通（backdropShops / verticals）。
function buildShops() {
  clearShops();
  const report = [];

  for (const level of LEVELS) {
    const res = buildFloorShops({
      level,
      points: stores,
      pointGroup: floorView.getGroup(level.id),
      backdropGroup: floorView.getBackdropGroup(level.id),
      floorLabel: level.name,
    });
    for (const [id, unit] of res.pointUnits) storeMeshes.set(id, unit);
    const v = buildLevelVerticals({
      level, group: floorView.getBackdropGroup(level.id), floorLabel: level.name,
    });
    report.push({
      level: level.id, points: res.pointCount, backdrop: res.backdropCount, ...v,
      skippedInAtrium: res.skippedInAtrium, cutForCore: res.cutForCore, skippedForCore: res.skippedForCore,
      insetForSlab: res.insetForSlab, movedForSlab: res.movedForSlab, skippedOffSlab: res.skippedOffSlab,
    });
  }

  // 贴图按 textureManifest.js 加载（单一真源）。
  // 缺图/坏图不静默吞：单店降级文字招牌 + pending 角标，其余店正常。
  const dryRun = isDryRun();
  if (dryRun) {
    // dry-run 只用于管线自测，显示的是第三方媒体参考素材，必须醒目声明
    document.body.classList.add('texture-dryrun');
    const banner = document.createElement('div');
    banner.className = 'dryrun-banner';
    banner.textContent = '纹理 dry-run · 当前显示的是第三方媒体参考素材，非交付贴图';
    document.body.appendChild(banner);
  }
  for (const s of stores) {
    loadStorefront(s.id).then((r) => {
      const entry = storeMeshes.get(s.id);
      if (!entry) return;
      if (r.texture) {
        entry.setVisual({ texture: r.texture, badgeText: r.dry ? '参考素材' : null });
      } else if (r.status === 'failed') {
        // 贴图坏了 → 文字招牌 + 「数据待补」角标（Issue #43 要求）
        entry.setVisual({ pending: true });
      }
    });
  }

  // 一行汇总，便于验收时核对「每层铺了多少」；不是错误，不用 error
  console.info('[scene] 铺位汇总', JSON.stringify(report));
  window.__sceneReport = report;
}

function highlightFloorButton(floorId) {
  if (!ui.floorBar) return;
  [...ui.floorBar.querySelectorAll('button')]
    .forEach((b) => b.classList.toggle('active', b.dataset.floor === floorId));
}

function goTo(view) {
  camera.position.set(view.x, view.y, view.z);
  orbit.target.set(view.tx, view.ty, view.tz);
  orbit.update();
}

// 切层时相机跟着楼层走（A01：保留水平视角、只挪高度）。
function focusFloor(floorId) {
  if (viewMode !== 'orbit') return; // 第一人称由玩家自己走，不抢镜头
  if (floorId === 'all') {
    // 剖切时屋顶一并收起：裁剪平面切完屋顶只剩一角悬在半空
    shell?.setRoofVisible(!cutaway);
    goTo(cutaway ? VIEW_CUTAWAY : VIEW_HOME);
    return;
  }
  const top = floorView.getFloorTop(floorId);
  if (typeof top !== 'number') return;
  // 站在中庭南侧上方朝北看：前景是中庭洞（空的），对面一整排铺位的正面进画面。
  // 机位放到环外的话，最近的那排铺位会变成一堵墙挡住全部。
  shell?.setRoofVisible(false);
  const [ax, az] = DATUM.atriumAxis;
  camera.position.set(ax, top + 11, az + 13);
  orbit.target.set(ax, top + 1.2, az - 10);
  orbit.update();
}

function renderFloorBar() {
  if (!ui.floorBar) return;
  ui.floorBar.innerHTML = '';
  // 只列可导览层（A13：选择器仍只列 6–8F）；1–5F 是场景层，由入口/导航/第一人称进入
  const opts = [{ id: 'all', name: '全部' }, ...SELECTABLE_LEVELS];
  for (const f of opts) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = f.name;
    btn.dataset.floor = f.id;
    btn.addEventListener('click', () => {
      floorView.setFloor(f.id, { showShops: cutaway });
      guide.setVisibleFloor(f.id);
      highlightFloorButton(f.id);
      focusFloor(f.id);
      setMessage(f.id === 'all'
        ? (cutaway ? '全部楼层（剖切视图）' : '整栋楼外观：点击主入口进入，或开「剖切」看内部')
        : `已切到 ${f.name}`);
    });
    ui.floorBar.appendChild(btn);
  }
  highlightFloorButton('all');
}

function toggleCutaway() {
  cutaway = !cutaway;
  shell?.setCutaway(cutaway);
  if (ui.cutBtn) ui.cutBtn.textContent = cutaway ? '剖切：开' : '剖切：关';
  if (floorView.getFloor() === 'all') {
    floorView.setFloor('all', { showShops: cutaway });
    focusFloor('all');
    setMessage(cutaway ? '剖切视图：朝相机的两面外墙已切开，可看 6–8F 内部' : '已恢复封闭外观');
  } else {
    setMessage(cutaway ? '剖切已开（切回「全部」可见效果）' : '剖切已关');
  }
}

// 点中一家店：跳转 / 导览 / 从入口出发，三选一（D007）。搜索命中的唯一结果也走这里。
function pickStore(s) {
  // #133：唯一命中会自动出动作（#118-4），结果行本身仍可点。用户（或取证脚本）再点一次时，
  // pickStore 会二次执行，而 startFromEntrance 已在第一次被消费成 false，于是落到 flyToStore，
  // 把正在跑的入口导览覆盖成瞬移——真机实测表现为「点了从入口出发，镜头不动/直接跳到 8F」。
  // 同店 + 动画在跑 = 重复触发，直接忽略；换一家店仍会正常改道。规则见 src/rideGuard.js。
  if (isRepeatPick({ targetId: s.id, rideTargetId, animating: guide?.isAnimating?.() })) return;

  guide.highlightStore(s.id);
  if (startFromEntrance) {
    // #101：从主入口出发，穿门洞、经大堂、乘扶梯到目标店，全程连续镜头
    startFromEntrance = false;
    if (ui.entranceBtn) ui.entranceBtn.textContent = '从入口出发';
    const ok = guide.fromEntrance(s.id, { stepMode });
    if (ok) setMessage(`从主入口前往「${s.name}」${stepMode ? '（讲解模式：点下一步继续）' : ''}`);
    startStoreId = s.id;
    rideTargetId = s.id;
    return;
  }
  if (startStoreId && startStoreId !== s.id) {
    const ok = guide.guideTo(startStoreId, s.id, { stepMode });
    if (ok) {
      setMessage(`从「${stores.find((x) => x.id === startStoreId)?.name}」前往「${s.name}」${stepMode ? '（讲解模式：点下一步继续）' : ''}`);
    }
  } else {
    const ok = guide.flyToStore(s.id);
    setMessage(ok ? `镜头飞近「${s.name}」门口` : `「${s.name}」缺少 entrance 坐标，数据待补`);
  }
  startStoreId = s.id;
  rideTargetId = s.id;
}

function showResult(result) {
  if (!ui.results) return;
  ui.results.innerHTML = '';
  if (result.status === 'found') {
    for (const s of result.matches) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'result-item';
      btn.textContent = `${s.name} · ${LEVELS.find((f) => f.id === s.floor)?.name || s.floor}`;
      btn.addEventListener('click', () => pickStore(s));
      ui.results.appendChild(btn);
    }
    if (result.matches.length === 1) {
      // #118-4：只搜到一家就直接出动作。首屏提示是「搜索店名生成导览路径」——
      // 搜索完还要再点一下小条目才动，演示时会以为搜索没反应。
      pickStore(result.matches[0]);
    } else {
      setMessage(result.message, 'ok');
    }
  } else if (result.status === 'noCoords') {
    const c = result.matches[0];
    setMessage(`<strong>数据待补</strong><br/>${c.note}<br/><span class="dim">来源：${c.source}；未虚构点位坐标</span>`, 'warn');
    // DEF-003（A 独立复核）：结果区也要有反馈，否则视线停在列表里会以为没反应
    if (ui.results) {
      ui.results.innerHTML = '';
      const row = document.createElement('div');
      row.className = 'result-empty dim';
      row.textContent = `${c.name} · 数据待补（未虚构坐标）`;
      ui.results.appendChild(row);
    }
  } else if (result.status === 'notFound') {
    setMessage(result.message, 'warn');
  } else {
    setMessage(result.message);
  }
}

function doSearch() {
  const q = ui.searchInput?.value || '';
  showResult(searchStores(q, allStores, CATALOG_NO_COORDS, SELECTABLE_LEVELS));
}

function setViewMode(mode) {
  viewMode = mode;
  if (mode === 'firstPerson') {
    orbit.enabled = false;
    floorView.setCeilingVisible(true);
    // 抬头看中庭洞时，屋顶不能收起来——收起后洞里就是夜空，「室内」立刻穿帮。
    // 屋顶在头顶 2–3m 以上，站在楼里不挡视线。
    shell?.setRoofVisible(true);
    // 从当前所在层进入；「全部」视图时落到 1F 大堂（主入口里面），不站到半空。
    let cur = floorView.getFloor();
    if (cur === 'all') {
      cur = 'f1';
      floorView.setFloor(cur);
      guide.setVisibleFloor(cur);
      highlightFloorButton('all');
      shell?.setRoofVisible(false);
    }
    const top = floorView.getFloorTop(cur);
    const e = ENTRANCES[0];
    let px = 0;
    let pz = 8;
    if (cur === e?.floor) { px = e.inside.x; pz = e.inside.z; }
    else {
      const a = getLayout(cur).atrium;
      px = a.cx;
      pz = a.cz + a.rz + 3;
    }
    camera.position.set(px, (typeof top === 'number' ? top : 0) + 1.6, pz);
    // 镜头朝商场里面看：不重置朝向的话，进场第一眼是上一段动画留下的俯视近墙
    camera.lookAt(px, (typeof top === 'number' ? top : 0) + 1.4, pz - 10);
    // 不自动 lock：一旦锁定鼠标，UI 按钮全部点不到（只能 Esc）。
    // 改为点画面才锁，保证「下一步 / 讲解模式」等按钮随时可用。
    setMessage('第一人称：<strong>点击画面</strong>锁定鼠标漫游，WASD 移动，Esc 退出', 'ok');
  } else {
    pointer.unlock();
    orbit.enabled = true;
    floorView.setCeilingVisible(false);
    focusFloor(floorView.getFloor());
    setMessage('已切回总览视角');
  }
  if (ui.viewBtn) ui.viewBtn.textContent = mode === 'orbit' ? '切换到第一人称' : '切换到总览';
}

function bindUI() {
  ui.searchBtn?.addEventListener('click', doSearch);
  ui.searchInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') doSearch();
  });
  ui.viewBtn?.addEventListener('click', () => setViewMode(viewMode === 'orbit' ? 'firstPerson' : 'orbit'));
  ui.stepBtn?.addEventListener('click', () => {
    stepMode = !stepMode;
    if (ui.stepBtn) ui.stepBtn.textContent = stepMode ? '讲解模式：开' : '讲解模式：关';
    setMessage(stepMode ? '讲解模式已开：路径分段暂停，点「下一步」继续' : '讲解模式已关：连续自动走');
  });
  ui.nextBtn?.addEventListener('click', () => guide.nextStep());
  ui.cutBtn?.addEventListener('click', toggleCutaway);
  ui.entranceBtn?.addEventListener('click', () => {
    startFromEntrance = !startFromEntrance;
    if (ui.entranceBtn) ui.entranceBtn.textContent = startFromEntrance ? '从入口出发 ✓（再点取消）' : '从入口出发';
    setMessage(startFromEntrance ? '已选「从入口出发」：搜索并点选目标店，镜头从主入口连续走到该店' : '已取消从入口出发');
  });

  // 用户一动手就把镜头控制权交还给他。
  // 自动漫游每帧覆盖 camera.position，不中断的话拖拽和滚轮全被盖掉——
  // 表现就是「点完一家店之后画面动不了」。
  canvas.addEventListener('mousedown', () => guide?.cancelAnimation());
  canvas.addEventListener('wheel', () => guide?.cancelAnimation(), { passive: true });

  // Esc：中断漫游 + 退回总览。给用户一条明确的退出路径，
  // 免得飞近之后不知道该点哪儿才能恢复。
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    guide?.cancelAnimation();
    if (viewMode === 'firstPerson') {
      setViewMode('orbit');
      return;
    }
    if (floorView.getFloor() !== 'all') {
      floorView.setFloor('all', { showShops: cutaway });
      guide.setVisibleFloor('all');
      highlightFloorButton('all');
      focusFloor('all');
      setMessage('已回到总览（Esc）');
    }
  });
  pointer.addEventListener('unlock', () => {
    if (viewMode === 'firstPerson') setViewMode('orbit');
  });
  window.addEventListener('keydown', (e) => keys.add(e.code));
  window.addEventListener('keyup', (e) => keys.delete(e.code));
}

// 第一人称移动：贴地，限制在**当前层**的楼板范围内，不穿墙、不掉出楼板、不走进中庭。
function updateFirstPerson(dt) {
  if (viewMode !== 'firstPerson') return;
  const speed = 6 * dt;
  const forward = new THREE.Vector3();
  camera.getWorldDirection(forward);
  forward.y = 0;
  forward.normalize();
  const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
  const move = new THREE.Vector3();
  if (keys.has('KeyW')) move.add(forward);
  if (keys.has('KeyS')) move.sub(forward);
  if (keys.has('KeyD')) move.add(right);
  if (keys.has('KeyA')) move.sub(right);
  if (move.lengthSq() === 0) return;
  move.normalize().multiplyScalar(speed);

  const floorId = floorView.getFloor();
  if (floorId === 'all') return;
  // 分轴试探：贴着墙走的时候还能沿着墙滑动，不会一下卡死。
  const nx = camera.position.x + move.x;
  const nz = camera.position.z + move.z;
  if (isOnSlab(nx, nz, floorId, 0.9)) {
    camera.position.x = nx;
    camera.position.z = nz;
  } else {
    if (isOnSlab(nx, camera.position.z, floorId, 0.9)) camera.position.x = nx;
    if (isOnSlab(camera.position.x, nz, floorId, 0.9)) camera.position.z = nz;
  }

  const top = floorView.getFloorTop(floorId);
  if (typeof top === 'number') camera.position.y = top + 1.6;
}

const raycaster = new THREE.Raycaster();
// 拖动旋转松手时浏览器也会补一个 click，不区分的话会误触发「跳到这家店」。
// 记下按下位置，移动超过 6px 就当拖拽，不当作点击。
let downPoint = null;
canvas.addEventListener('pointerdown', (ev) => {
  downPoint = { x: ev.clientX, y: ev.clientY };
});

function visibleStoreGroups() {
  // 坑 3：Raycaster 不跳过 visible=false 的对象，必须手动过滤隐藏楼层。
  return [...storeMeshes.values()]
    .filter(({ group }) => {
      let o = group;
      while (o) {
        if (!o.visible) return false;
        o = o.parent;
      }
      return true;
    })
    .map(({ group }) => group);
}

function onCanvasClick(ev) {
  if (downPoint && Math.hypot(ev.clientX - downPoint.x, ev.clientY - downPoint.y) > 6) return;
  if (viewMode === 'firstPerson') {
    if (!pointer.isLocked) pointer.lock();
    return;
  }
  const rect = canvas.getBoundingClientRect();
  const ndc = new THREE.Vector2(
    ((ev.clientX - rect.left) / rect.width) * 2 - 1,
    -((ev.clientY - rect.top) / rect.height) * 2 + 1
  );
  raycaster.setFromCamera(ndc, camera);

  // 入口优先：点主入口（门/招牌）→ 连续镜头进入并上到 6F（A13-4）
  const hitEntrance = raycaster.intersectObjects(shell?.entranceMeshes || [], false)[0];
  if (hitEntrance && hitEntrance.object.visible) {
    const e = ENTRANCES.find((x) => x.id === hitEntrance.object.userData.entranceId);
    if (e && guide.fromEntrance(null, { stepMode })) {
      setMessage(`从<strong>${e.label}</strong>进入：经大堂乘扶梯到 ${SELECTABLE_LEVELS[0].name}（连续镜头）${stepMode ? '（讲解模式：点下一步继续）' : ''}`);
    }
    return;
  }

  // 体块是一个 group（墙/招牌/光带/角标），所以要递归命中再逐级查父链，
  // 并且只认 mesh——否则会点到「数据待补」角标那个 Sprite。
  const hits = raycaster.intersectObjects(visibleStoreGroups(), true).filter((h) => h.object.isMesh);
  if (!hits.length) return;
  const store = hits[0].object.userData;
  const s = stores.find((x) => x.id === store.storeId);
  if (!s) return;
  guide.highlightStore(s.id);
  startStoreId = s.id;
  if (!s.entrance) {
    setMessage(`<strong>${s.name}</strong><br/>缺少 entrance 坐标，点击跳转不可用（数据待补）`, 'warn');
  } else {
    guide.flyToStore(s.id);
    // RISK-005（A 独立复核）：public 直译让评委以为位置已核实，改成中文档位说明
    const VERIFIED_LABEL = {
      observed: '现场核实',
      public: '位置示意（未现场核）',
      unverified: '示意位置，待现场核实',
    };
    setMessage(`<strong>${s.name}</strong><br/>${LEVELS.find((f) => f.id === s.floor)?.name || ''} · ${s.category || ''}<br/><span class="dim">来源 ${s.source} · ${VERIFIED_LABEL[s.verified] || s.verified}</span>`);
  }
}

async function init() {
  const loaded = await loadStores();
  // 名录里「只供搜索」的条目（x/z 为 null，coordNote 说明原因）不进几何/引擎，
  // 否则 floorView / registerPoints / 引擎会拿到 NaN 坐标。
  allStores = loaded.stores;
  stores = allStores.filter((s) => Number.isFinite(s.x) && Number.isFinite(s.z));

  // 楼层来自 building.LEVELS（8 层场景层），不再用 stores.json 的 floors 建楼板；
  // 那份只列 6–8F，是「点位层」表。点位必须落在它声明的楼层上，这里先校验。
  const known = new Set(LEVELS.map((l) => l.id));
  stores = stores.filter((s) => known.has(s.floor));
  registerPoints(stores); // 伸出轮廓的点位 → 显式补板

  floorView = createFloorView(LEVELS, scene);
  shell = createShell(scene);
  buildShops();
  floorView.setFloor('all');
  guide = createGuide({
    scene, camera, controls: orbit, stores, floorView, storeMeshes,
    onStep: (node, i, total) => setMessage(`导览进度 ${i + 1}/${total}（讲解模式，点「下一步」继续）`),
    onFloorChange: (id) => {
      // 楼层按钮只有 6–8F：进入 1–5F 时按钮全部不亮
      highlightFloorButton(SELECTABLE_LEVELS.some((l) => l.id === id) ? id : null);
    },
  });
  renderFloorBar();
  bindUI();
  canvas.addEventListener('click', onCanvasClick);
  if (ui.dataBadge) {
    ui.dataBadge.textContent = loaded.source === 'file'
      ? '点位：data/stores.json'
      : '点位：占位示意值（待 B 现场核实）';
  }
  const clock = new THREE.Clock();
  function animate(ts) {
    const dt = Math.min(clock.getDelta(), 0.05);
    perf.frame(ts);
    updateFirstPerson(dt);
    guide.update(dt);
    if (viewMode === 'orbit') orbit.update();
    renderer.render(scene, camera);
    requestAnimationFrame(animate);
  }
  requestAnimationFrame(animate);

  // F02/F03 看板：默认吃真引擎（输入 = demoScenario 假设，指标由 src/engine/ 算出），
  // 门店直接传点位表——影院等不适合排队的点位由 demoScenario.demoStores 过滤。
  const dashboard = createDashboard({ root: document.getElementById('dashboard'), stores });
  document.getElementById('dash-btn')?.addEventListener('click', () => dashboard.open());
  window.__dashboard = dashboard; // 调试/联调入口：window.__dashboard.bindWorld(world)

  // 取证/调试钩子（与 __sceneReport / __perf / __dashboard 同一约定）：只读引用 + 固定机位，
  // 不参与业务逻辑。A13 的浏览器层复核（四向外观、俯视、贴墙走）靠 UI 按钮摆不出同一机位，
  // scripts/capture-a13-views.mjs 用 setPose 复现；姿态固定，谁跑都是同一张图。
  window.__view = {
    scene, camera, renderer, floorView, shell, orbit,
    setPose(p, t) {
      camera.position.set(p[0], p[1], p[2]);
      orbit.target.set(t[0], t[1], t[2]);
      orbit.update();
    },
    getPose() {
      return { p: camera.position.toArray(), t: orbit.target.toArray() };
    },
  };

  // 演示直达：?dash=1 打开看板，?seed=<n> 换一组客流（换种子只换输入，不换算法）。
  // 默认种子的结果与单测/check-dashboard-engine.mjs 一致，便于答辩时对账。
  const params = new URLSearchParams(window.location.search);
  const seed = Number(params.get('seed'));
  if (Number.isInteger(seed) && seed > 0 && seed !== DEMO_SEED) {
    dashboard.bindWorld(createEngineAdapter(createWorld(demoConfig(stores.slice(), seed))));
  }
  if (params.get('dash') === '1') dashboard.open();


  setMessage('点击<strong>主入口</strong>进入商场；或搜索店名生成导览路径', 'ok');
}

init();