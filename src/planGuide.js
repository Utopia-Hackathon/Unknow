// 新页（/）导览动画控制器（#147 第 2 步 · 路 B，2026-12-03，C）
//
// 与旧页 src/guide.js 平行：旧页吃 floorLayouts/building 的旧契约系；
// 本模块只吃 plan.json + CALIBRATION（路 B：plan 坐标自足），几何全部走 planNavigation.js。
//
// 两种推进方式：
//   fromEntrance(store) —— 按已核实的门口、走廊和设备通行。
//   previewFromCorridor   —— 示意巡览，沿楼层锚点浏览模型。
//   flyToStore(store)    —— 点店跳门口：f8 已命名店才有可信门口点，其余标「数据待补」。
//
// 红线：入口门洞的精确坐标在 plan 系没有权威来源，起点取 corridors.polys 的南缘可走点并如实标注，
// 绝不混用 building.js 的旧契约系 ENTRANCES。

import {
  doorToWorld, snapToWalkable, matchStoreToBlock, doorTargetOf,
  corridorAnchor, buildSameFloorRoute, buildCrossFloorRoute,
} from './planNavigation.js';
import { EYE_H, SLAB_T, floorBaseY } from './planScene.js';
import { canWalkSegment, findWalkRoute } from './planWalking.js';
import { createPlanTransport, rideSequence } from './planTransport.js';

const PATH_LIFT = 0.08;

export function createPlanGuide({
  camera, controls, model, plans, align, namesByFloor = {}, navigation,
  onFloorChange, onStep, onMessage, onShellCut, onManualStart,
}) {
  const planByFloor = new Map(plans.map((p) => [p.floor, p.plan]));
  const transport = createPlanTransport(model, align, navigation);
  const floorOrder = (id) => Number(String(id || '').replace(/^f/, '')) || 0;

  let animation = null;
  let physical = null;
  let manualTrip = null;
  let visibleFloor = 'all';
  let drawPathFactory = null;
  let clearPathFactory = null;

  // 导览路径可视化交给 planApp 注入（本模块不 import three，保持纯逻辑可单测）。
  function drawPath(points) { drawPathFactory?.(points); }
  function clearOverlay() { clearPathFactory?.(); }

  function startRide(points, { finalFloor, label } = {}) {
    if (physical || !points || points.length === 0) return false;
    clearOverlay();
    drawPath(points);
    // 跨层途中保持「全部」视图：否则切层会把上升过程切成瞬移。
    if (points.some((p) => floorOrder(p.floor) !== floorOrder(points[0].floor))) {
      onFloorChange?.('all');
      visibleFloor = 'all';
      // 收起外壳：不剖切时相机在楼内看到的是灰墙内表面，看不出「在上行」。
      onShellCut?.(true);
    }
    animation = { points, index: 0, t: 0, finalFloor, label };
    onStep?.(points[0], 0, points.length);
    return true;
  }

  /**
   * 退后站定：从门口点沿「门←质心」方向后退，直到能框住店面。
   * 直接站在吸附点上，镜头贴脸只能看到一面墙（旧页 standPointFor 踩过同样的问题）。
   * 退的距离逐步加大，每一步都要 isWalkable；退不开就退回门口点（不硬穿店铺）。
   */
  function standOff(model, floorId, target) {
    const c = target.blockCenter;
    if (!c) return { x: target.x, z: target.z, lookAt: { x: target.x, y: target.y + 1.5, z: target.z } };
    const dx = target.x - c[0];
    const dz = target.z - c[1];
    const len = Math.hypot(dx, dz) || 1;
    const ux = dx / len;
    const uz = dz / len;
    let best = { x: target.x, z: target.z, d: 0 };
    for (let d = 1.5; d <= 6; d += 0.5) {
      const x = target.x + ux * d;
      const z = target.z + uz * d;
      if (!canWalkSegment(model, floorId, target, { x, z })) break;
      best = { x, z, d };
    }
    return {
      x: best.x, z: best.z,
      lookAt: { x: c[0], y: target.y + 1.5, z: c[1] }, // 看向店铺质心，而不是门口那面墙
      d: best.d,
    };
  }

  /** 解析某店的门口终点；返回 ok:false 时调用方显示「数据待补」。 */
  function resolveTarget(store, { preferFrontage = false } = {}) {
    const floor = store?.floor;
    const plan = planByFloor.get(floor);
    if (!plan) return { ok: false, reason: '该层还没有平面数据' };
    const match = matchStoreToBlock(store, namesByFloor[floor]?.blocks || {}, plan);
    if (!match) return { ok: false, reason: '该店在新平面上还没有命名块' };
    if (match.ambiguous) return { ok: false, floor, match, reason: '店名对应多个铺位' };
    const verifiedDoor = transport.doors.get(`${floor}:${match.id}`);
    if (verifiedDoor) {
      const block = plan.blocks.find((item) => item.id === match.id);
      return { ...verifiedDoor, ok: true, store, match, verifiedDoor,
        blockCenter: doorToWorld(block?.centroid, align?.[floor]) };
    }
    const t = doorTargetOf(model, floor, plan, align?.[floor], match.id, namesByFloor[floor]?.blocks, { preferFrontage });
    if (!t.ok) return { ok: false, reason: t.reason, floor, match };
    return { ...t, store, match };
  }

  /**
   * A13-4：从 1F 主走廊南缘连续上行到目标店。
   * 不传 store 时只走到 6F 主走廊（A13-4 的「进入并上到 6F 以上」下限）。
   */
  function previewFromCorridor(store = null) {
    const f1plan = planByFloor.get('f1');
    if (!f1plan) return { ok: false, reason: '没有 1F 平面数据' };
    const entrance = corridorAnchor(model, 'f1', f1plan, align?.f1, { prefer: 'south' });
    if (!entrance) return { ok: false, reason: '1F 主走廊没有可走起点，数据待补' };

    let target = null;
    if (store) {
      const r = resolveTarget(store);
      if (!r.ok) return r;
      target = r;
    } else {
      // 无目标店：上到 6F 走廊
      const f6plan = planByFloor.get('f6');
      const a = f6plan ? corridorAnchor(model, 'f6', f6plan, align?.f6, { prefer: 'center' }) : null;
      if (!a) return { ok: false, reason: '6F 主走廊没有可走落点，数据待补' };
      target = { floor: 'f6', x: a.x, z: a.z, note: a.note };
    }

    // 每层取一个走廊锚点作为层间折点；落点都来自 plan 面，不是编坐标。
    const anchors = { f1: entrance };
    const lo = 2;
    const hi = floorOrder(target.floor);
    for (let n = lo; n <= hi; n += 1) {
      const p = planByFloor.get(`f${n}`);
      const a = p ? corridorAnchor(model, `f${n}`, p, align?.[`f${n}`], { prefer: 'center' }) : null;
      if (a) anchors[`f${n}`] = a;
    }
    const cross = buildCrossFloorRoute(model, anchors, 'f1', target.floor);
    if (cross.length < 2) return { ok: false, reason: '跨层折点不足，数据待补' };

    // 末段：从目标层走廊锚点走到店门口，节点过 isWalkable 二次过滤。
    // buildSameFloorRoute 只产出平面点，必须补 y——否则最后一段 b.y-a.y = NaN，相机会变 NaN。
    const last = cross[cross.length - 1];
    const tailY = floorBaseY(floorOrder(target.floor) - 1) + PATH_LIFT;
    // 末点用「退后站定」：直接站门口会贴脸看墙，退几步才看得见店面。
    // 无目标店（走廊锚点）时没有 blockCenter，就用锚点本身，别调 standOff（否则 lookAt.y 会 NaN）。
    const stand = target.blockCenter
      ? standOff(model, target.floor, { ...target, y: tailY })
      : { x: target.x, z: target.z, lookAt: { x: target.x, y: tailY + 1.5, z: target.z } };
    const tail = buildSameFloorRoute(model, target.floor, { x: last.x, z: last.z }, { x: stand.x, z: stand.z })
      .map((p) => ({ ...p, y: tailY }));
    if (!tail.length) return { ok: false, reason: '目标楼层走廊待核' };
    const points = [...cross, ...tail.slice(1)];
    points[points.length - 1] = {
      ...points[points.length - 1],
      lookAt: stand.lookAt,
      store: target.store || null,
    };
    return {
      ok: startRide(points, { finalFloor: target.floor, label: target.store?.name || `${target.floor.toUpperCase()} 走廊` }),
      startNote: entrance.note,
    };
  }

  function pose(point, next = point, followSlope = false, explicitLookAt = null) {
    camera.position.set(point.x, point.y + EYE_H, point.z);
    if (explicitLookAt) {
      camera.lookAt(explicitLookAt.x, explicitLookAt.y, explicitLookAt.z);
      controls?.target?.set(explicitLookAt.x, explicitLookAt.y, explicitLookAt.z);
      return;
    }
    const dx = next.x - point.x;
    const dz = next.z - point.z;
    const distance = Math.hypot(dx, dz);
    if (distance > 1e-5) {
      const pitch = followSlope ? Math.max(-0.52, Math.min(0.26, (next.y - point.y) / distance)) : 0;
      const look = { x: point.x + dx * 4 / distance, y: point.y + EYE_H + pitch * 4, z: point.z + dz * 4 / distance };
      camera.lookAt(look.x, look.y, look.z);
      controls?.target?.set(look.x, look.y, look.z);
    }
  }

  function physicalRoute(store, from, kind) {
    const target = resolveTarget(store);
    if (!target.ok) return target;
    if (!target.verifiedDoor) return { ok: false, reason: '该店顾客入口待现场确认' };
    const actions = transport.route(from, target.verifiedDoor, kind);
    if (!actions.length) return { ok: false, reason: '走廊或跨层连接待核' };
    const sequence = rideSequence(actions);
    const points = sequence.length ? [sequence[0].from, ...sequence.map(({ to }) => to)] : [from];
    return { ok: true, target, actions, sequence, points };
  }

  function fromEntrance(store, { manual = false, kind } = {}) {
    if (physical) return { ok: false, reason: '请先到站或停止当前路线' };
    if (!transport.entrance) return { ok: false, reason: '1F 真实入口门洞和通道待现场确认' };
    if (!store) return { ok: false, reason: '请先搜索并选择目标店铺' };
    const planned = physicalRoute(store, transport.entrance, kind);
    if (!planned.ok) return planned;
    cancel();
    drawPath(planned.points);
    pose(transport.entrance, planned.points[1]);
    onFloorChange?.(transport.entrance.floor, true);
    onManualStart?.();
    if (manual) {
      manualTrip = {
        ...planned,
        currentFloor: planned.actions[0]?.from?.floor || transport.entrance.floor,
        nextTransferCursor: 0,
        activeTransferIndex: -1,
      };
    } else {
      physical = { sequence: planned.sequence, index: 0, elapsed: 0, store, manual: false };
    }
    return planned;
  }

  function manualTransferActions() {
    if (!manualTrip) return [];
    return manualTrip.actions.filter((action) => action.kind === 'escalator' || action.kind === 'lift');
  }

  function nextManualTransfer() {
    if (!manualTrip) return null;
    const cursor = Number.isInteger(manualTrip.nextTransferCursor) ? manualTrip.nextTransferCursor : 0;
    return manualTrip.actions.slice(cursor)
      .find((action) => action.kind === 'escalator' || action.kind === 'lift') ?? null;
  }

  function nearbyTransfer(floor, position) {
    if (isAnimating()) return null;
    if (manualTrip && !manualTrip.finished) {
      const expected = nextManualTransfer();
      if (!expected || expected.from.floor !== floor) return null;
      return transport.nearby(floor, position)
        .find((candidate) => candidate === expected)
        ?? transport.nearby(floor, position, { preview: true })
          .find((candidate) => candidate === expected)
        ?? null;
    }
    return transport.nearby(floor, position, { preview: true })
      .find(({ kind }) => kind === 'escalator') ?? null;
  }

  function boardNearby(floor, position) {
    const transfer = nearbyTransfer(floor, position);
    if (!transfer) return false;
    const from = { ...position, floor, y: transfer.from.y };
    let approach = [from, transfer.from];
    if (!canWalkSegment(model, floor, from, transfer.from)) {
      const points = findWalkRoute(model, floor, from, transfer.from);
      if (!points.length) return false;
      approach = [{ ...from }, ...points.slice(1).map((point) => ({ ...point, y: transfer.from.y }))];
    }
    const sequence = rideSequence([{ kind: 'walk', points: approach }, transfer]);
    if (!manualTrip || manualTrip.finished) {
      clearOverlay();
      drawPath([sequence[0].from, ...sequence.map(({ to }) => to)]);
      physical = { sequence, index: 0, elapsed: 0, preview: '扶梯试乘' };
    } else {
      const actionIndex = manualTrip.actions.indexOf(transfer);
      if (actionIndex < 0) return false;
      manualTrip.activeTransferIndex = actionIndex;
      physical = { sequence, index: 0, elapsed: 0, manual: true };
    }
    return true;
  }

  function manualOrigin() {
    if (model.demoEntrance) {
      const { outside, inside, name } = model.demoEntrance;
      return { origin: outside, lookAt: inside, startNote: `${name} · 模型位置待现场核对` };
    }
    const f1plan = planByFloor.get('f1');
    if (!f1plan) return null;
    const anchor = corridorAnchor(model, 'f1', f1plan, align?.f1, { prefer: 'south' });
    const firstFloor = model.floors.find(({ id }) => id === 'f1');
    if (!anchor || !firstFloor) return null;
    return { origin: { ...anchor, floor: 'f1', y: firstFloor.y + SLAB_T }, startNote: anchor.note };
  }

  function planManualActions(origin, target) {
    if (target.floor === 'f1') {
      const points = buildSameFloorRoute(model, 'f1', origin, target)
        .map((point) => ({ ...point, y: origin.y }));
      return points.length ? [{ kind: 'walk', floor: 'f1', points }] : [];
    }
    // 优先逐层上行，再尝试已建的长扶梯。无论走哪条，每段都要步行到梯口。
    for (const adjacentOnly of [true, false]) {
      const actions = transport.previewRoute('f1', { origin, destination: target, adjacentOnly, ascendingOnly: true });
      let floor = 'f1';
      for (const action of actions) {
        if (action.kind !== 'escalator') continue;
        if (action.from.floor !== floor || floorOrder(action.to.floor) <= floorOrder(floor)) break;
        floor = action.to.floor;
      }
      if (floor === target.floor) return actions;
    }
    return [];
  }

  /** 从入口起步，每按一次 E 只乘下一段扶梯。 */
  function startManualTour(store) {
    if (isAnimating()) return { ok: false, reason: '请先结束当前导览' };
    if (!store) return { ok: false, reason: '请先搜索并选择目标店铺' };
    let target = resolveTarget(store);
    if (!target.ok) return target;
    const start = manualOrigin();
    if (!start) return { ok: false, reason: '1F 模型入口没有可走起点' };
    const { origin, lookAt, startNote } = start;
    let actions = planManualActions(origin, target);
    if (!actions.length && target.source === 'plan-door') {
      const frontage = resolveTarget(store, { preferFrontage: true });
      if (frontage.ok) {
        actions = planManualActions(origin, frontage);
        if (actions.length) target = frontage;
      }
    }
    if (!actions.length) return { ok: false, reason: '入口到目标门面缺少连续可走通道' };

    const sequence = rideSequence(actions);
    const points = sequence.length
      ? [sequence[0].from, ...sequence.map(({ to }) => to)]
      : [origin, { x: target.x, y: target.y, z: target.z, floor: target.floor }];
    if (Math.hypot(points.at(-1).x - target.x, points.at(-1).z - target.z) > 1e-6) {
      points.push({ x: target.x, y: target.y, z: target.z, floor: target.floor });
    }

    cancel();
    manualTrip = {
      target,
      actions,
      origin,
      currentFloor: 'f1',
      nextTransferCursor: 0,
      activeTransferIndex: -1,
    };
    drawPath(points);
    pose(origin, lookAt ?? sequence[0]?.to ?? target);
    onFloorChange?.('f1', true);
    onManualStart?.();

    const transfers = manualTransferActions();
    return {
      ok: true,
      startFloor: 'f1',
      targetFloor: target.floor,
      steps: transfers.length,
      origin,
      target,
      startNote,
    };
  }

  function manualTourStatus() {
    if (!manualTrip) return { active: false };
    const transfers = manualTransferActions();
    const cursor = Number.isInteger(manualTrip.nextTransferCursor) ? manualTrip.nextTransferCursor : 0;
    const next = nextManualTransfer();
    return {
      active: !manualTrip.finished,
      finished: Boolean(manualTrip.finished),
      currentFloor: manualTrip.currentFloor,
      targetFloor: manualTrip.target.floor,
      targetName: manualTrip.target.store?.name || null,
      target: {
        x: manualTrip.target.x,
        y: manualTrip.target.y,
        z: manualTrip.target.z,
        floor: manualTrip.target.floor,
      },
      steps: transfers.length,
      completedTransfers: manualTrip.actions.slice(0, cursor)
        .filter((action) => action.kind === 'escalator' || action.kind === 'lift').length,
      nextFloor: next?.to.floor ?? null,
      nextFrom: next?.from ?? null,
      nextId: next?.id ?? null,
      riding: Boolean(physical?.manual),
    };
  }

  function manualRouteTrace() {
    if (!manualTrip) return [];
    return manualTrip.actions.map((action) => action.kind === 'walk'
      ? {
        kind: 'walk',
        floor: action.floor,
        points: action.points.map(({ x, y, z, floor }) => ({ x, y, z, floor })),
      }
      : {
        kind: action.kind,
        id: action.id,
        from: { ...action.from },
        to: { ...action.to },
      });
  }

  function approachTransfer(floor, position, kind) {
    if (isAnimating()) return { ok: false, reason: '请先结束当前导览' };
    const device = kind === 'lift' ? '直梯' : '扶梯';
    const distance = ({ from }) => Math.hypot(position.x - from.x, position.z - from.z);
    const choices = transport.previews.filter((entry) => entry.kind === kind && entry.from.floor === floor)
      .sort((a, b) => distance(a) - distance(b));
    for (const { from, to, phases } of choices) {
      const points = buildSameFloorRoute(model, floor, position, from).map((point) => ({ ...point, y: from.y }));
      if (!points.length) continue;
      const belt = phases.find(({ stage }) => stage === 'board').to;
      const sequence = rideSequence([{ kind: 'walk', points }]);
      sequence.push({
        stage: 'arrive', from, to: from, seconds: 0.25,
        lookAt: { x: belt.x, y: from.y + EYE_H - 0.45, z: belt.z },
      });
      cancel();
      drawPath(points);
      physical = { sequence, index: 0, elapsed: 0, approachFloor: to.floor, approachDevice: device };
      return { ok: true };
    }
    return { ok: false, reason: `当前位置没有可走到的${device}入口，可换一段走廊再试` };
  }

  function previewEscalator(floor, { startOnFirst = false, store = null, adjacentOnly = false } = {}) {
    if (physical) return { ok: false, reason: '请先到站或停止当前路线' };
    let origin;
    let destination;
    if (startOnFirst) {
      floor = 'f1';
      const first = corridorAnchor(model, floor, planByFloor.get(floor), align?.[floor]);
      if (first) origin = { ...first, floor, y: SLAB_T };
      if (store) {
        const target = resolveTarget(store);
        if (!target.ok) return target;
        destination = { ...target, y: floorBaseY(floorOrder(target.floor) - 1) + SLAB_T };
      }
    }
    const actions = transport.previewRoute(floor, { origin, destination, adjacentOnly, longOnly: !startOnFirst });
    if (!actions.length) return {
      ok: false,
      reason: startOnFirst ? '1F 模型走廊到目标的扶梯路线未连通' : '请切换到 4F、6F 或 8F 试乘',
    };
    let sequence = rideSequence(actions);
    if (!sequence.length) return { ok: false, reason: '已到试走终点' };
    if (store && destination?.blockCenter) {
      const stand = standOff(model, destination.floor, destination);
      const tail = buildSameFloorRoute(
        model,
        destination.floor,
        { x: destination.x, z: destination.z },
        { x: stand.x, z: stand.z },
      ).map((point) => ({ ...point, y: destination.y }));
      const last = tail.at(-1) || destination;
      const tailPhases = tail.slice(1).map((point, index) => {
        const from = tail[index];
        return {
          stage: 'walk',
          from,
          to: point,
          seconds: Math.hypot(point.x - from.x, point.y - from.y, point.z - from.z) / 2,
        };
      });
      tailPhases.push({
        stage: 'arrive',
        from: last,
        to: last,
        seconds: 0.45,
        lookAt: stand.lookAt,
      });
      sequence = [...sequence, ...tailPhases];
    }
    cancel();
    drawPath([sequence[0].from, ...sequence.map(({ to }) => to)]);
    pose(sequence[0].from, sequence[0].to);
    onFloorChange?.(sequence[0].from.floor, true);
    onManualStart?.();
    physical = {
      sequence, index: 0, elapsed: 0,
      preview: adjacentOnly ? '逐层扶梯试乘' : '扶梯试走',
      previewTarget: destination?.store?.name,
    };
    return { ok: true };
  }

  const stageText = {
    walk: '沿走廊步行', call: '呼梯并等候', open: '等厅门开启',
    board: '登梯', close: '等轿厢关门', ride: '乘梯中', exit: '出梯',
    arrive: '到达店铺门口',
  };

  function finishPhysical() {
    const { manual, cancelled, store, preview, previewTarget, approachFloor, approachDevice } = physical;
    physical = null;
    onShellCut?.(false);
    if (!manual || cancelled) clearOverlay();
    if (cancelled) onManualStart?.();
    onMessage?.(cancelled ? '已到安全平台，可继续手动漫游' :
      approachDevice === '直梯' ? '到达示意电梯厅，按 E 呼梯' :
      approachFloor ? `到达扶梯入口，按 E 乘梯到 ${approachFloor.toUpperCase()}` :
      previewTarget ? `已到达 ${previewTarget} 的模型门口候选` :
        preview ? '已到达扶梯平台（模型拟合），可拖动转头、WASD 继续走' :
        manual ? '已下梯，继续沿路线步行' : `已到达 ${store.name} 顾客入口`);
  }

  // 到站保持原地，优先沿出梯方向看向可继续行走的空间。
  function faceLandingWalkway(from, to) {
    const heading = Math.atan2(to.z - from.z, to.x - from.x);
    const turns = [0, 30, -30, 60, -60, 90, -90, 120, -120, 150, -150, 180];
    for (const distance of [3, 1.5, 0.75]) {
      for (const turn of turns) {
        const angle = heading + turn * Math.PI / 180;
        const ahead = {
          x: to.x + Math.cos(angle) * distance,
          z: to.z + Math.sin(angle) * distance,
        };
        if (canWalkSegment(model, to.floor, to, ahead)) {
          pose(to, { ...ahead, y: to.y });
          return;
        }
      }
    }
  }

  function updatePhysical(dt) {
    let remaining = dt;
    while (physical && remaining >= 0) {
      const part = physical.sequence[physical.index];
      if (!part) {
        finishPhysical();
        return false;
      }
      if (physical.elapsed === 0) {
        if (part.stage === 'board') {
          onFloorChange?.('all', true);
          onShellCut?.(true);
        }
        onMessage?.(physical.approachFloor ? `正沿本层走廊前往${physical.approachDevice}入口` :
          physical.preview ? `${physical.preview}（模型拟合） · ${stageText[part.stage]}` : stageText[part.stage]);
      }
      const time = Math.min(remaining, part.seconds - physical.elapsed);
      physical.elapsed += time;
      remaining -= time;
      const t = part.seconds ? Math.min(1, physical.elapsed / part.seconds) : 1;
      const { from, to } = part;
      const point = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t,
        z: from.z + (to.z - from.z) * t };
      pose(
        point,
        to,
        part.device === 'escalator' && part.stage === 'ride',
        part.lookAt,
      );
      if (t < 1) return true;
      physical.index += 1;
      physical.elapsed = 0;
      if (part.lands) {
        if (physical.manual && manualTrip) {
          const actionIndex = manualTrip.activeTransferIndex;
          if (Number.isInteger(actionIndex) && actionIndex >= manualTrip.nextTransferCursor) {
            manualTrip.nextTransferCursor = actionIndex + 1;
          }
          manualTrip.activeTransferIndex = -1;
          manualTrip.currentFloor = to.floor;
        }
        onFloorChange?.(to.floor, true);
        onShellCut?.(false);
        if (part.device === 'escalator' && (physical.cancelled || physical.index === physical.sequence.length)) {
          faceLandingWalkway(from, to);
        }
        if (physical.cancelled) {
          finishPhysical();
          return false;
        }
      }
    }
    return Boolean(physical);
  }

  /** 点店跳门口：已命名地块的模型门口预览。 */
  function flyToStore(store) {
    if (physical) return { ok: false, reason: '当前正在导览' };
    const r = resolveTarget(store);
    const floor = model.floors.find(({ id }) => id === r.floor);
    const facade = floor?.group?.children.find(({ userData }) => userData.kind === 'plan-f8-sample');
    const view = facade?.userData.frontageViews?.[r.match?.id];
    if (!r.ok && !view) return r;
    const y = floor.y;
    // 有样板门面时从走廊正面取景；其余店沿模型门口候选点退后取景。
    const stand = view ?? standOff(model, r.floor, { ...r, y });
    const point = {
      x: stand.x, z: stand.z, y: y + SLAB_T, floor: r.floor,
      lookAt: stand.lookAt,
      store,
    };
    if (visibleFloor !== 'all' && visibleFloor !== r.floor) onFloorChange?.(r.floor);
    return { ok: startRide([point], { finalFloor: r.floor, label: store.name }), target: { ...r, stand }, frontage: Boolean(view) };
  }

  /** 同层导览：两店之间（都在 f8 已命名）沿走廊折线走。 */
  function guideBetween(fromStore, toStore) {
    const a = resolveTarget(fromStore);
    const b = resolveTarget(toStore);
    if (!a.ok || !b.ok || a.floor !== b.floor) return { ok: false, reason: '两店不在同一层或数据待补' };
    const stand = standOff(model, b.floor, { ...b, y: floorBaseY(floorOrder(b.floor) - 1) });
    const pts = buildSameFloorRoute(model, a.floor, { x: a.x, z: a.z }, { x: stand.x, z: stand.z })
      .map((p) => ({ ...p, y: floorBaseY(floorOrder(a.floor) - 1) + PATH_LIFT }));
    if (!pts.length) return { ok: false, reason: '两店之间的走廊待核' };
    pts[pts.length - 1].lookAt = stand.lookAt;
    return { ok: startRide(pts, { finalFloor: b.floor, label: `${fromStore.name} → ${toStore.name}` }) };
  }

  function previewWalkToStore(store, position = null) {
    const target = resolveTarget(store);
    if (!target.ok) return target;
    const plan = planByFloor.get(target.floor);
    const from = position ?? corridorAnchor(model, target.floor, plan, align?.[target.floor]);
    if (!from) return { ok: false, reason: '该层走廊缺少可走起点' };
    const y = floorBaseY(floorOrder(target.floor) - 1) + SLAB_T;
    const points = buildSameFloorRoute(model, target.floor, from, target).map((point) => ({ ...point, y }));
    if (!points.length) return { ok: false, reason: '起点到模型门口缺少连续可走通道' };
    onFloorChange?.(target.floor, true);
    const ok = startRide(points, { finalFloor: target.floor, label: store.name });
    return { ok, points };
  }

  function setPathFactory(draw, clear) { drawPathFactory = draw; clearPathFactory = clear; }

  function cancel() {
    if (physical) {
      const part = physical.sequence[physical.index];
      if (part?.device && ['board', 'close', 'ride', 'open', 'exit'].includes(part.stage) &&
          visibleFloor === 'all') {
        physical.cancelled = true;
        manualTrip = null;
        return 'landing';
      }
      physical = null;
    }
    manualTrip = null;
    animation = null;
    clearOverlay();
    onShellCut?.(false);
    return 'stopped';
  }

  function isAnimating() { return !!animation || !!physical; }

  /** 动画收尾：恢复外壳（按当前层重新裁）+ 切到目标层。 */
  function finish(final) {
    animation = null;
    clearOverlay();
    onShellCut?.(false);
    if (final && visibleFloor !== final) {
      onFloorChange?.(final);
      visibleFloor = final;
    }
  }

  /** 每帧推进；返回是否仍在动画中。全程相机 y 由 waypoints 插值，不切层不传送。 */
  function update(dt, options = {}) {
    if (physical) return updatePhysical(dt);
    if (manualTrip && !manualTrip.finished && options.onFoot !== false) {
      const target = manualTrip.target;
      const store = target.store;
      if (target.floor === manualTrip.currentFloor &&
          Math.hypot(camera.position.x - target.x, camera.position.z - target.z) <= 0.65) {
        manualTrip.finished = true;
        onMessage?.(`已到达 ${store.name} ${target.verifiedDoor ? '顾客入口' : '模型门面'}`);
      }
    }
    if (!animation) return false;
    const wp = animation.points;
    if (animation.index >= wp.length - 1 && animation.t >= 1) {
      finish(animation.finalFloor);
      return false;
    }
    const i = animation.index;
    const a = wp[i];
    const b = wp[Math.min(i + 1, wp.length - 1)];
    const segLen = Math.hypot(b.x - a.x, b.z - a.z, b.y - a.y) || 1;
    animation.t = Math.min(1, animation.t + (dt * 6.5) / Math.max(segLen, 2.2));
    const k = animation.t * animation.t * (3 - 2 * animation.t);

    camera.position.x = a.x + (b.x - a.x) * k;
    camera.position.y = a.y + (b.y - a.y) * k + EYE_H;
    camera.position.z = a.z + (b.z - a.z) * k;

    const la = b.lookAt || a.lookAt;
    if (la) {
      controls?.target?.set(la.x, la.y, la.z);
    } else {
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz) || 1;
      controls?.target?.set(b.x + (dx / len) * 4, b.y + 1.2, b.z + (dz / len) * 4);
    }
    controls?.update?.();

    if (animation.t >= 1) {
      animation.index += 1;
      animation.t = 0;
      if (animation.index >= wp.length - 1) {
        finish(animation.finalFloor);
        return false;
      }
    }
    return true;
  }

  return {
    fromEntrance, previewFromCorridor, previewEscalator, previewWalkToStore, flyToStore, guideBetween,
    resolveTarget, boardNearby, startManualTour, manualTourStatus, manualRouteTrace,
    walkToEscalator: (floor, position) => approachTransfer(floor, position, 'escalator'),
    walkToLift: (floor, position) => approachTransfer(floor, position, 'lift'),
    nearbyTransferFloor: (floor, position) => nearbyTransfer(floor, position)?.to.floor ?? null,
    update, isAnimating, cancel, setPathFactory,
    setVisibleFloor: (id) => { visibleFloor = id; },
  };
}
