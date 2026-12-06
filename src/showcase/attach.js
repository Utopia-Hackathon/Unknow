// 可同步呈现层 · 最小挂载模块（宿主入口 planApp.js 专用）
//
// 设计约束（对应仓库现有功能，合入时一条都不能省）：
//  1. 不接管渲染循环、不换 OrbitControls / PointerLockControls、不碰 guide.js / 看板 / 搜索；
//  2. 只做「材质替换 + 程序化细节几何 + 渲染器属性」，全部可通过 detach() 原样回退；
//  3. 保留现场门头照片贴图；把宿主 clippingPlanes 转挂到新共享材质，切单层不穿模；
//  4. 细节按 userData.floor 分组，宿主 setFloor() 末尾一行联动；
//  5. 不写入 data/stores.json，不新增导航节点，不隐藏屋顶盖板（A13 口径）。
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildMaterials, applyMode } from './materials.js';
import {
  upgradeHost, restoreHost, buildShowcaseDetails, setDetailFloor,
} from './details.js';

/**
 * 渲染器属性（纯赋值，不动渲染循环）。
 * 不开 ACES/SRGB，PBR 材质会发灰；不开 localClippingEnabled 宿主切层直接失效
 * —— 宿主 planApp.js 本来就已开启，这里只是幂等兜底。
 */
export function applyRendererPreset(renderer, { shadows = false } = {}) {
  const saved = {
    outputColorSpace: renderer.outputColorSpace,
    toneMapping: renderer.toneMapping,
    toneMappingExposure: renderer.toneMappingExposure,
    shadowEnabled: renderer.shadowMap.enabled,
    shadowType: renderer.shadowMap.type,
  };
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.localClippingEnabled = true;
  renderer.shadowMap.enabled = shadows;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  return saved;
}

/**
 * 挂到宿主场景。
 * @returns {{setFloor,setMode,detach,stats,detailRoot,M}}
 */
export function attachShowcase({ scene, renderer, model, plans, align, opts = {} }) {
  const rendererSaved = applyRendererPreset(renderer, opts);

  const M = buildMaterials(renderer);
  const savedMats = upgradeHost(model, M);

  // 环境反射：玻璃 / 金属的质变关键。纯加法，detach 时还原。
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
  const oldEnv = scene.environment;
  const oldEnvIntensity = scene.environmentIntensity ?? 1;
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.85;

  const { root, shopInfo, counts } = buildShowcaseDetails(model, M, plans, align, {
    atriumX: 9.02, atriumZ: 15.18, atriumRx: 6.47, atriumRz: 6.34, roofY: 32,
  });
  // 与仓库自带 ?vis=high（src/visualUpgrade.js）共存时，它已经生成了天空、广场地面、
  // 暖冷补光和城市远景；这里只保留建筑本体细节，避免双地面 z-fighting 与灯光叠加过曝。
  // 几何来自共享常量，故只从场景图摘除、不 dispose。
  if (scene.userData.visualUpgrade) {
    const site = root.getObjectByName('SITE');
    if (site) root.remove(site);
  }
  scene.add(root);

  // 宿主 scene.js 是常亮暖光；夜景模式把它压暗，让灯带 / 橱窗 / 亮窗成为主光。
  // 记录原值，detach() 完整还原，不永久改动宿主灯光。
  const lights = [];
  scene.traverse((o) => {
    if (o.isAmbientLight || o.isHemisphereLight || o.isDirectionalLight) {
      lights.push({ o, i: o.intensity });
    }
  });
  const bgSaved = scene.background?.isColor ? scene.background.clone() : scene.background;
  function setMode(mode) {
    applyMode(M, mode);
    const night = mode === 'night';
    for (const { o, i } of lights) o.intensity = night ? i * 0.24 : i;
    if (bgSaved?.isColor) {
      scene.background = night ? bgSaved.clone().multiplyScalar(0.45) : bgSaved.clone();
    }
  }

  const stats = { ...shopInfo, ...counts, floors: model.floors.length };

  return {
    M, detailRoot: root, stats,
    /** 宿主 setFloor() 末尾调用一行即可 */
    setFloor(floorId) { setDetailFloor(root, floorId); },
    /** 可选：昼夜（宿主没有昼夜开关时默认日光） */
    setMode,
    /** 完整回退到宿主原始呈现，用于 A/B 或紧急回滚 */
    detach() {
      restoreHost(savedMats);
      scene.remove(root);
      for (const { o, i } of lights) o.intensity = i;
      if (bgSaved) scene.background = bgSaved.isColor ? bgSaved.clone() : bgSaved;
      scene.environment = oldEnv;
      scene.environmentIntensity = oldEnvIntensity;
      renderer.outputColorSpace = rendererSaved.outputColorSpace;
      renderer.toneMapping = rendererSaved.toneMapping;
      renderer.toneMappingExposure = rendererSaved.toneMappingExposure;
      renderer.shadowMap.enabled = rendererSaved.shadowEnabled;
      renderer.shadowMap.type = rendererSaved.shadowType;
      envRT.dispose(); pmrem.dispose();
      // 细节几何多为模块级共享常量（BOX/CYL/DISC），不能逐个 dispose，
      // 摘出场景图后交由 GC 处理即可。
    },
  };
}
