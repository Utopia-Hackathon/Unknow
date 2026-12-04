import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { buildArchitecture } from './architecture.mjs';
import { createWorld } from './world.mjs';
import { CAB, EYE, connections, clamp } from './layout.mjs';
import { createRide } from './ride.mjs';

const ui = Object.fromEntries(['view', 'stage', 'status', 'equipment', 'floor', 'surface', 'camera',
  'route-form', 'store', 'follow', 'manual', 'cancel', 'reset', 'controls'].map(id => [id, document.getElementById(id)]));
const surfaceLabel = { floor: '走廊', stairs: '楼梯', escalator: '扶梯运行中', lift: '直梯轿厢' };
const liftLabel = { closed: '关门待命', opening: '正在开门', open: '开门', closing: '正在关门', moving: '运行中' };
const level = floor => floor.slice(1) + 'F';
const debug = new URLSearchParams(location.search).has('debug');

function boot() {
  const world = createWorld();
  const ride = createRide(world);
  const renderer = new THREE.WebGLRenderer({ canvas: ui.view, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.19;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x203940);
  scene.fog = new THREE.FogExp2(0x233e44, 0.013);
  scene.add(new THREE.HemisphereLight(0xf7f7ea, 0x596d71, 2.7));
  const sun = new THREE.DirectionalLight(0xffedd0, 2.0);
  sun.position.set(22, 23, 6);
  scene.add(sun);
  const bounce = new THREE.DirectionalLight(0xc9ecef, 0.82);
  bounce.position.set(-7, 8, -11);
  scene.add(bounce);
  const architecture = buildArchitecture(scene, world.model, world.floorY, world.destinations);

  const overview = new THREE.PerspectiveCamera(36, 1, 0.10, 235);
  const walker = new THREE.PerspectiveCamera(65, 1, 0.045, 165);
  const datum = world.floorY.f7 - 0.3;
  overview.position.set(28.9, datum + 17.9, 24.7);
  const orbit = new OrbitControls(overview, ui.view);
  orbit.target.set(8.75, datum + 2.05, -0.4);
  orbit.minDistance = 11;
  orbit.maxDistance = 55;
  orbit.maxPolarAngle = Math.PI * 0.49;
  orbit.enableDamping = true;
  orbit.update();
  const overviewCuts = [
    new THREE.Plane(new THREE.Vector3(-1, 0, 0), 15.9),
    new THREE.Plane(new THREE.Vector3(1, 0, 0), -1.7),
    new THREE.Plane(new THREE.Vector3(0, 0, -1), 8.5),
    new THREE.Plane(new THREE.Vector3(0, 0, 1), 10.5),
  ];
  // The overview presents a local cutaway. The walking camera restores the full floor geometry.
  let walking = false, yaw = -Math.PI / 2, pitch = 0, dragging = null;
  let lastStatus, lastTarget;
  const keys = new Set();
  const frameTimes = [];
  const clipNone = [];
  const movementKeys = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

  function resize() {
    const { width, height } = ui.stage.getBoundingClientRect();
    renderer.setSize(Math.max(1, width), Math.max(1, height), false);
    for (const camera of [overview, walker]) {
      camera.aspect = width / Math.max(1, height);
      camera.updateProjectionMatrix();
    }
  }
  new ResizeObserver(resize).observe(ui.stage);
  resize();

  function view(firstPerson) {
    walking = firstPerson;
    orbit.enabled = !walking;
    renderer.clippingPlanes = walking ? clipNone : overviewCuts;
    world.model.floors.find(floor => floor.id === 'f8').ceiling.visible = walking;
    ui.camera.textContent = walking ? '查看两层剖视' : '切到第一人称';
    ui.controls.textContent = walking ? 'WASD 移动 · 拖动转头 · E 操作直梯 · Esc 取消导览' : '拖动旋转剖视 · 滚轮缩放';
    keys.clear();
    if (walking) ui.view.focus({ preventScroll: true });
  }

  const mode = () => ui['route-form'].elements.mode.value;
  function select(auto) {
    if (ride.select(ui.store.value, mode(), auto)) view(true);
  }
  ui['route-form'].addEventListener('submit', event => { event.preventDefault(); select(true); });
  ui.manual.addEventListener('click', () => select(false));
  ui.cancel.addEventListener('click', () => { ride.cancel(); if (walking) ui.view.focus({ preventScroll: true }); });
  ui.reset.addEventListener('click', () => { ride.reset(); yaw = -Math.PI / 2; pitch = 0; view(false); });
  ui.camera.addEventListener('click', () => view(!walking));
  ui['route-form'].addEventListener('change', () => {
    if (ride.status.auto || ride.status.steps.length) ride.cancel();
  });

  ui.view.addEventListener('pointerdown', event => {
    if (!walking || event.button !== 0) return;
    ui.view.focus({ preventScroll: true });
    ui.view.setPointerCapture(event.pointerId);
    dragging = [event.clientX, event.clientY];
  });
  ui.view.addEventListener('pointermove', event => {
    if (!dragging) return;
    yaw -= (event.clientX - dragging[0]) * 0.004;
    pitch = clamp(pitch - (event.clientY - dragging[1]) * 0.0036, -0.77, 0.77);
    dragging = [event.clientX, event.clientY];
  });
  for (const ev of ['pointerup', 'lostpointercapture', 'pointercancel']) {
    ui.view.addEventListener(ev, () => { dragging = null; });
  }

  window.addEventListener('keydown', event => {
    if (event.code === 'Escape' && walking) {
      ride.cancel();
      keys.clear();
      return;
    }
    if (!walking || document.activeElement !== ui.view) return;
    if (event.code === 'KeyE' && !event.repeat) {
      ride.interact();
      return;
    }
    if (!movementKeys.has(event.code)) return;
    event.preventDefault();
    if (ride.status.auto) ride.cancel();
    keys.add(event.code);
  });
  window.addEventListener('keyup', event => keys.delete(event.code));
  window.addEventListener('blur', () => keys.clear());
  document.addEventListener('visibilitychange', () => keys.clear());

  function manualVector(dt) {
    if (!walking) return [0, 0];
    yaw += ((keys.has('ArrowLeft') ? 1 : 0) - (keys.has('ArrowRight') ? 1 : 0)) * 1.65 * dt;
    const forward = Number(keys.has('KeyW') || keys.has('ArrowUp')) - Number(keys.has('KeyS') || keys.has('ArrowDown'));
    const right = Number(keys.has('KeyD')) - Number(keys.has('KeyA'));
    return [Math.sin(yaw) * forward - Math.cos(yaw) * right, Math.cos(yaw) * forward + Math.sin(yaw) * right];
  }

  function trackCamera(dt, status) {
    const { p } = ride;
    if (status.face && (status.auto || status.arrived || p.surface === 'escalator')) {
      const [x, z] = status.face;
      if (Math.hypot(x - p.x, z - p.z) > 0.035) {
        const angle = Math.atan2(x - p.x, z - p.z);
        const delta = Math.atan2(Math.sin(angle - yaw), Math.cos(angle - yaw));
        yaw += delta * Math.min(1, dt * 8);
      }
      const angle = status.arrived ? 0.26 : p.surface === 'lift' ? 0.14 :
        p.surface === 'stairs' || p.surface === 'escalator' ? 0.105 : 0;
      pitch += (angle - pitch) * Math.min(1, dt * 7);
    }
    walker.position.set(p.x, p.y + EYE, p.z);
    walker.lookAt(p.x + Math.sin(yaw) * Math.cos(pitch), p.y + EYE + Math.sin(pitch),
      p.z + Math.cos(yaw) * Math.cos(pitch));
  }

  function write(el, content) {
    if (el.textContent !== content) el.textContent = content;
  }

  function updateUi(status) {
    const destination = ui.store.value;
    if (status.steps !== lastStatus || destination !== lastTarget) {
      architecture.drawRoute(status.steps, destination);
      lastStatus = status.steps;
      lastTarget = destination;
    }
    const { p, lift } = ride;
    write(ui.floor, p.surface === 'floor' ? level(p.floor) : p.surface === 'lift' ? '7F–8F' : p.floor === 'f7' ? '7F → 8F' : '8F → 7F');
    write(ui.surface, surfaceLabel[p.surface]);
    const name = ui.store.selectedOptions[0]?.textContent.split(' · ')[0] ?? '';
    write(ui.status, status.arrived ? '已到「' + name + '」门口' : status.message);
    const nearLift = Math.hypot(p.x - CAB.x, p.z - CAB.front) < 2.3;
    const atFloor = lift.phase === 'moving' ? '往 ' + level(lift.target) : level(lift.floor);
    write(ui.equipment, nearLift || mode() === 'lift' ? atFloor + ' 直梯 · ' + liftLabel[lift.phase] : '扶梯常开 · 直梯可呼叫');
    ui.cancel.disabled = !(status.auto || status.steps.length || status.drain);
  }

  for (const id of ['follow', 'manual', 'reset', 'camera']) ui[id].disabled = false;
  view(false);
  let prev = performance.now();
  let frames = 0;
  function loop(now) {
    const ms = Math.max(0, now - prev);
    prev = now;
    if (debug && ms > 0) {
      frameTimes.push(ms);
      if (frameTimes.length > 300) frameTimes.shift();
    }
    ride.tick(ms / 1000, manualVector(Math.min(ms / 1000, 0.05)));
    const status = ride.status;
    architecture.updateEscalator(status.clock);
    architecture.updateLift(ride.lift);
    trackCamera(Math.min(ms / 1000, 0.05), status);
    updateUi(status);
    if (!walking) orbit.update();
    renderer.render(scene, walking ? walker : overview);
    frames++;
    requestAnimationFrame(loop);
  }
  if (debug) {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    window.__verticalLab = {
      snapshot: () => ({
        frames, walking, yaw, pitch, ...ride.status, foot: { ...ride.p }, lift: { ...ride.lift },
        camera: (walking ? walker : overview).position.toArray(), trail: ride.events.slice(),
        connectors: connections(world.floorY, ride.lift), spawn: world.spawn,
        destinations: Object.fromEntries(world.destinations),
        renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
        viewport: [innerWidth, innerHeight], frameTimes: frameTimes.slice(),
      }),
    };
  }
  requestAnimationFrame(loop);
}

try {
  boot();
} catch (error) {
  ui.status.textContent = '场景加载失败 · ' + error.message;
  console.error(error);
}
