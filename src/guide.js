import * as THREE from 'three';
import { isOnSlab, pointUnit, getLayout } from './floorPlan.js';
import { ENTRANCES, LEVELS, SELECTABLE_LEVELS, nearestCore, ESCALATOR_RUN } from './building.js';

// 导览：高亮 + 地面光圈 + 路径 + 相机插值移动（D007 / 契约 §四）。
// 三种推进方式并存：连续自动走（默认）、逐点确认（讲解开关）、点击门店跳转（常驻，不依赖寻路）。
// 注意：楼板顶面在 level.y + 0.15，光圈与路径必须画在其上方，否则被楼板吞掉。
//
// 跨层（#101）：路径沿 building.VERTICAL_CORES 逐层上升/下降——先走到本层最近的扶梯核，
// 在核位上升到相邻层，再走到目标店。不再在原地上上下下，画面里有一段真实的「沿扶梯上行」。
// 入口（#102 / A13-4）：fromEntrance 从主入口门外出发，穿过门洞、经大堂、乘扶梯到目标层，
// 全程连续镜头，不切层不传送。到达终点后才切到目标层。
// 真正的跨层寻路（A*/图搜索）不在本单范围——#101 明确；走廊折线等 #106 的 corridors 到位再接。

const PATH_LIFT = 0.08;      // 相对楼板顶面的抬高
const RING_LIFT = 0.10;
const NODE_LIFT = 0.12;

export function createGuide({ scene, camera, controls, stores, floorView, storeMeshes, onStep, onFloorChange }) {
  const storeById = new Map(stores.map((s) => [s.id, s]));

  const group = new THREE.Group();
  group.name = 'guide-overlay';
  scene.add(group);

  const ringGeo = new THREE.RingGeometry(0.9, 1.15, 32);
  const nodeGeo = new THREE.SphereGeometry(0.16, 12, 8);
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xfacc15, side: THREE.DoubleSide, transparent: true, opacity: 0.9 });
  const pathMat = new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.75 });
  const nodeMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });

  let highlighted = null;
  let animation = null;   // { waypoints, index, t, stepMode, finalFloor, paused }
  let visibleFloor = 'all';

  function clearOverlay() {
    while (group.children.length) {
      const c = group.children.pop();
      if (c.geometry && c.geometry !== ringGeo && c.geometry !== nodeGeo) c.geometry.dispose();
    }
  }

  function unhighlight() {
    if (!highlighted) return;
    const entry = storeMeshes.get(highlighted);
    if (entry?.setHighlight) {
      entry.setHighlight(false);
    } else if (entry?.mat) {
      entry.mat.emissive?.setHex(0x000000);
      entry.mat.emissiveIntensity = 1;
    }
    highlighted = null;
  }

  function highlightStore(storeId) {
    unhighlight();
    const s = storeById.get(storeId);
    const entry = storeMeshes.get(storeId);
    if (!s || !entry) return false;
    if (entry.setHighlight) {
      entry.setHighlight(true);
    } else if (entry.mat?.emissive) {
      entry.mat.emissive.setHex(0xf59e0b);
      entry.mat.emissiveIntensity = 0.65;
    }
    highlighted = storeId;

    const top = floorView.getFloorTop(s.floor);
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(s.x, top + RING_LIFT, s.z);
    group.add(ring);
    return true;
  }

  function addPathSegment(a, b, y) {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.01) return;
    const seg = new THREE.Mesh(new THREE.BoxGeometry(len, 0.04, 0.16), pathMat);
    seg.position.set((a.x + b.x) / 2, y, (a.z + b.z) / 2);
    seg.rotation.y = -Math.atan2(dz, dx);
    group.add(seg);
  }

  const levelY = (floorId) => floorView.getFloorTop(floorId) + PATH_LIFT;
  const levelIndex = (floorId) => LEVELS.findIndex((l) => l.id === floorId);

  // 同层：L 形路径（保留 11-27 起的行为，A02 证据沿用）
  function sameFloor(from, to) {
    const y = levelY(from.floor);
    return [
      { x: from.x, z: from.z, y, floor: from.floor },
      { x: to.x, z: from.z, y, floor: from.floor },
      { x: to.x, z: to.z, y, floor: to.floor },
    ];
  }

  // 任意两点之间的路径；跨楼层时沿扶梯核逐层升降。
  // 每上一层是三段：走到扶梯口 → 沿斜升段上行到上一层 → 走回扶梯口。
  // 比原地上行更像「乘扶梯」，镜头在斜升段上自然抬头看向上一层。
  function route(from, to) {
    if (from.floor === to.floor) return sameFloor(from, to);
    const fi = levelIndex(from.floor);
    const ti = levelIndex(to.floor);
    if (fi < 0 || ti < 0) return sameFloor(from, to);

    const pts = [{ x: from.x, z: from.z, y: levelY(from.floor), floor: from.floor }];
    const push = (p) => {
      const last = pts[pts.length - 1];
      if (last && Math.hypot(last.x - p.x, last.z - p.z) < 0.01 && Math.abs(last.y - p.y) < 0.01) return;
      pts.push(p);
    };
    let cur = { floor: from.floor, x: from.x, z: from.z };
    const dir = Math.sign(ti - fi);
    for (let i = fi; i !== ti; i += dir) {
      const next = LEVELS[i + dir];
      const core = nearestCore(cur.x, cur.z, cur.floor);
      if (!core) break; // 该层没有扶梯核：退化为原地上行
      const [cx, cz] = core ? [core.x, core.z] : [cur.x, cur.z];
      push({ x: cx, z: cz, y: levelY(cur.floor), floor: cur.floor });               // 扶梯口（本层）
      if (core && core.dir && i + dir >= 0 && i + dir < LEVELS.length) {
        const [dx, dz] = core.dir;
        push({ x: cx + dx * ESCALATOR_RUN, z: cz + dz * ESCALATOR_RUN, y: levelY(next.id), floor: next.id }); // 斜升段顶端
      } else {
        push({ x: cx, z: cz, y: levelY(next.id), floor: next.id });
      }
      push({ x: cx, z: cz, y: levelY(next.id), floor: next.id });                    // 走回扶梯口（上一层）
      cur = { floor: next.id, x: cx, z: cz };
    }
    pts.push(...sameFloor(cur, to).slice(1));
    return pts;
  }

  function drawPath(points) {
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i];
      const b = points[i + 1];
      if (Math.abs(b.y - a.y) > 0.5) continue; // 垂直段不画地面线
      addPathSegment(a, b, a.y);
    }
    for (const p of points) {
      const node = new THREE.Mesh(nodeGeo, nodeMat);
      node.position.set(p.x, p.y + NODE_LIFT, p.z);
      group.add(node);
    }
  }

  // 进入相机动画。跨层途中保持「全部」视图并显示各层铺位，否则上升时两侧是空楼板。
  function startRide(points, { stepMode = false, finalFloor, focusId = null } = {}) {
    clearOverlay();
    if (focusId) highlightStore(focusId);
    drawPath(points);

    const multiFloor = points.some((p) => p.floor !== points[0].floor);
    if (multiFloor || visibleFloor !== finalFloor) {
      floorView.setFloor('all', { showShops: true });
      onFloorChange?.('all');
    }
    animation = { waypoints: points, index: 0, t: 0, stepMode, paused: stepMode, finalFloor };
    onStep?.(points[0], 0, points.length);
    return true;
  }

  // 飞近店铺的站位：站在**门脸正前方**，退到能框下整间店面的距离。
  // 按门脸朝向退（而不是按「门口→店心」的方向退）：后者会把镜头退进店铺体块里面，画面是俯视店顶。
  function standPointFor(s) {
    const top = floorView.getFloorTop(s.floor);
    const u = pointUnit(s, getLayout(s.floor));
    const [nx, nz] = u.normal;
    let stand = 6.5;
    let px = u.facePoint[0] + nx * stand;
    let pz = u.facePoint[1] + nz * stand;
    for (; stand >= 2.5; stand -= 0.5) {
      px = u.facePoint[0] + nx * stand;
      pz = u.facePoint[1] + nz * stand;
      if (isOnSlab(px, pz, s.floor, 0.3)) break;
    }
    return {
      x: px, z: pz, y: top + 0.1, floor: s.floor,
      lookAt: { x: s.x, y: top + 1.5, z: s.z },
    };
  }

  // 连续自动走 / 逐点确认。onStep(node, index, total) 供 UI 显示进度。
  function guideTo(fromId, toId, { stepMode = false } = {}) {
    const from = storeById.get(fromId);
    const to = storeById.get(toId);
    if (!from || !to) return false;
    if (!from.entrance || !to.entrance) return false;

    const points = route(
      { ...from, x: from.entrance.x, z: from.entrance.z },
      { ...to, x: to.entrance.x, z: to.entrance.z }
    );
    // 终点改成门口对面的站位：镜头停在店门口 1.6m 处只能看见一面墙，退几步才看得到门头
    points[points.length - 1] = standPointFor(to);
    return startRide(points, { stepMode, finalFloor: to.floor, focusId: toId });
  }

  /**
   * 从主入口出发（#101 / A13-4）。
   * @param {string|null} toId 目标店；为空时只进入并上到第一个可导览层（6F）
   */
  function fromEntrance(toId = null, { stepMode = false } = {}) {
    const e = ENTRANCES[0];
    if (!e) return false;
    const y0 = levelY(e.floor);
    const pts = [
      { x: e.outside.x, z: e.outside.z, y: y0, floor: e.floor },  // 门外
      { x: e.x, z: e.z, y: y0, floor: e.floor },                  // 穿过门洞
      { x: e.inside.x, z: e.inside.z, y: y0, floor: e.floor },   // 大堂
    ];
    let target;
    let focusId = null;
    const to = toId ? storeById.get(toId) : null;
    if (to && to.entrance) {
      target = { floor: to.floor, x: to.entrance.x, z: to.entrance.z };
      focusId = toId;
    } else {
      const dest = SELECTABLE_LEVELS[0];
      const core = nearestCore(e.inside.x, e.inside.z, e.floor);
      target = { floor: dest.id, x: core ? core.x : e.inside.x, z: core ? core.z : e.inside.z };
    }
    pts.push(...route({ floor: e.floor, x: e.inside.x, z: e.inside.z }, target).slice(1));
    if (to && to.entrance) pts[pts.length - 1] = standPointFor(to); // 终点退到门口对面，看得见门头
    return startRide(pts, { stepMode, finalFloor: target.floor, focusId });
  }

  // 点击门店跳转：不依赖寻路，落点参考 entrance，但相机要退后几步并对准店铺，
  // 否则镜头贴脸、画面被放大的店铺和光圈占满（答辩观感差）。
  function flyToStore(storeId) {
    const s = storeById.get(storeId);
    if (!s || !s.entrance) return false;

    clearOverlay();
    highlightStore(storeId);
    const target = standPointFor(s);
    target.y = floorView.getFloorTop(s.floor) + 1.7;
    animation = {
      waypoints: [target], index: 0, t: 0, stepMode: false, paused: false,
      finalFloor: s.floor,
    };
    if (visibleFloor !== 'all' && visibleFloor !== s.floor) {
      floorView.setFloor(s.floor);
      onFloorChange?.(s.floor);
    }
    return true;
  }

  function nextStep() {
    if (!animation?.paused) return false;
    animation.paused = false;
    animation.t = 0;
    return true;
  }

  function setVisibleFloor(id) {
    visibleFloor = id;
  }

  function stop() {
    animation = null;
    clearOverlay();
    unhighlight();
  }

  // 中断相机动画，但保留高亮与路径。
  // 用户在漫游途中拖一下鼠标，就不该被镜头拽着走——
  // 一操作就交还控制权，这是「点完店铺动不了」的根因：
  // 动画每帧覆盖 camera.position，用户拖拽被立刻盖掉。
  function cancelAnimation() {
    if (!animation) return false;
    animation = null;
    return true;
  }

  // 每帧推进；返回是否仍处于动画中。
  function update(dt) {
    if (!animation) return false;
    const wp = animation.waypoints;
    if (animation.index >= wp.length - 1 && animation.t >= 1) {
      finishRide();
      return false;
    }
    if (animation.paused) return true;

    const i = animation.index;
    const a = wp[i];
    const b = wp[Math.min(i + 1, wp.length - 1)];
    const vertical = Math.hypot(b.x - a.x, b.z - a.z) < 0.01 && Math.abs(b.y - a.y) > 0.5;
    // 每段等速：长段慢一点、短段快一点，按长度给时长（下限 0.35，保证讲解模式能看清）
    const segLen = Math.hypot(b.x - a.x, b.z - a.z, b.y - a.y) || 1;
    animation.t = Math.min(1, animation.t + (dt * 6.5) / Math.max(segLen, 2.2));
    const k = animation.t * animation.t * (3 - 2 * animation.t); // smoothstep

    // 相机 y 跟着插值：跨层时沿扶梯连续上升，不再一步跳到上层
    camera.position.x = a.x + (b.x - a.x) * k;
    camera.position.y = a.y + (b.y - a.y) * k + 1.6;
    camera.position.z = a.z + (b.z - a.z) * k;

    if (a.lookAt || b.lookAt) {
      // 飞近店铺 / 导览最后一段：视线对准门头，而不是段尾节点本身
      const la = b.lookAt || a.lookAt;
      controls?.target?.set(la.x, la.y, la.z);
    } else if (vertical) {
      // 垂直段：看向再往前一个节点，否则视线垂直朝下，画面是一片踏板
      const next = wp[i + 2];
      if (next) {
        controls?.target?.set(next.x, Math.max(b.y, camera.position.y) + 0.6, next.z);
      }
    } else {
      // 水平段：视线看向「段尾再往前 4m」，而不是段尾节点本身——
      // 盯着段尾的话，快到时视线必然垂直朝下（镜头就在它正上方 0.4m）
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz) || 1;
      controls?.target?.set(b.x + (dx / len) * 4, b.y + 1.2, b.z + (dz / len) * 4);
    }
    controls?.update?.();

    if (animation.t >= 1) {
      animation.index += 1;
      animation.t = 0;
      if (animation.stepMode && animation.index < wp.length - 1) {
        animation.paused = true;
        onStep?.(wp[animation.index], animation.index, wp.length);
      }
      if (animation.index >= wp.length - 1) {
        finishRide();
        return false;
      }
    }
    return true;
  }

  // 到达终点：切到目标层，楼板恢复实色、背景铺位保留
  function finishRide() {
    const finalFloor = animation.finalFloor;
    animation = null;
    if (finalFloor && floorView.getFloor() !== finalFloor) {
      floorView.setFloor(finalFloor);
      onFloorChange?.(finalFloor);
    }
  }

  return {
    highlightStore,
    flyToStore,
    guideTo,
    fromEntrance,
    nextStep,
    setVisibleFloor,
    stop,
    cancelAnimation,
    update,
    clearOverlay,
    isAnimating: () => !!animation,
    isPaused: () => !!animation?.paused,
  };
}
