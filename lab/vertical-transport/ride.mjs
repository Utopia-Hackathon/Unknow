import {
  LOWER, UPPER, STAIR, BELT, CAB, RADIUS, BODY_HEIGHT, inRect, clamp, distance, otherFloor, stairRoute,
} from './layout.mjs';

const WALK_SPEED = 2.0;
const MAX_STEP = 0.055;
const ARRIVE = 0.0001;
const DOOR_SECONDS = 0.55;
const CAR_SPEED = 1.55;
const inLane = (z, lane) => Math.abs(z - lane) <= 0.38;

export function createRide({ floorY, nav, destinations, spawn }) {
  const rise = floorY[UPPER] - floorY[LOWER];
  const p = { x: spawn[0], y: floorY[LOWER], z: spawn[1], floor: LOWER, surface: 'floor' };
  const lift = { floor: UPPER, target: UPPER, y: floorY[UPPER], phase: 'closed', openness: 0 };
  const events = [];
  let tour = null;
  let preview = [];
  let message = '选择店铺和上楼方式';
  let arrived = null;
  let drain = false;
  let clock = 0;
  let face = null;

  const position = () => [p.x, p.z];
  const record = (name, extra = {}) => {
    events.push({ name, at: clock, floor: p.floor, ...extra });
    if (events.length > 80) events.shift();
  };
  const contact = (surface, y, floor = p.floor) => ({ surface, y, floor });
  const ground = (floor, x, z) => nav.canStand(floor, x, z) ? contact('floor', floorY[floor], floor) : null;

  function stairAt(x, z) {
    const low = inLane(z, STAIR.lanes[0]);
    const high = inLane(z, STAIR.lanes[1]);
    if (x < STAIR.low[0] - 0.035) {
      if (low && p.y < floorY[LOWER] + 0.04) return ground(LOWER, x, z);
      if (high && p.y > floorY[UPPER] - 0.04) return ground(UPPER, x, z);
      return null;
    }
    if (x > STAIR.turn + 0.10 || (!low && !high && x < STAIR.rampEnd + 0.06)) return null;
    if (z < STAIR.lanes[0] - 0.38 || z > STAIR.lanes[1] + 0.38) return null;
    const t = clamp((x - STAIR.rampStart) / (STAIR.rampEnd - STAIR.rampStart), 0, 1);
    const y = floorY[LOWER] + rise * (low ? t * 0.5 : high ? 1 - t * 0.5 : 0.5);
    return Math.abs(y - p.y) <= 0.12 ? contact('stairs', y) : null;
  }

  function liftAt(x, z) {
    const open = lift.phase === 'open';
    const inDoor = Math.abs(x - CAB.x) <= CAB.doorWidth / 2 - RADIUS;
    if (z >= CAB.high[1] + 0.015) return open && inDoor ? ground(lift.floor, x, z) : null;
    if (z < CAB.rear + RADIUS || Math.abs(x - CAB.x) > 0.74) return null;
    if (z > CAB.front - 0.16 && (!open || !inDoor)) return null;
    return contact('lift', lift.y);
  }

  function supportAt(x, z, transfer) {
    if (p.surface === 'stairs') return stairAt(x, z);
    if (p.surface === 'lift') return liftAt(x, z);
    if (p.surface === 'escalator') return null;
    if (!transfer) return ground(p.floor, x, z);

    const point = p.floor === LOWER ? STAIR.low : STAIR.high;
    if (x > point[0] && x > p.x && p.x <= point[0] + 0.075 && p.x >= point[0] - 0.17 &&
        inLane(z, point[1]) && inLane(p.z, point[1])) {
      return stairAt(x, z);
    }
    if (p.floor === LOWER && p.z <= BELT.low[1] + 0.05 && p.z >= BELT.low[1] - 0.17 &&
        z > BELT.low[1] && z > p.z && Math.abs(p.x - BELT.x) <= 0.39 && Math.abs(x - BELT.x) <= 0.39 &&
        nav.canStand(UPPER, x, BELT.high[1] + 0.02)) {
      return contact('escalator', floorY[LOWER]);
    }
    if (lift.phase === 'open' && lift.floor === p.floor && p.z >= CAB.low[1] - 0.04 &&
        p.z <= CAB.low[1] + 0.17 && z < CAB.low[1] &&
        Math.abs(x - CAB.x) <= CAB.doorWidth / 2 - RADIUS) {
      return liftAt(x, z);
    }
    return ground(p.floor, x, z);
  }

  function step(x, z, transfer) {
    const next = supportAt(x, z, transfer);
    if (!next || !clearance(x, next.y, z, next.surface)) return false;
    if (next.surface !== p.surface) record(next.surface === 'floor' ? 'landed' : 'boarded',
      { via: next.surface === 'floor' ? p.surface : next.surface, to: next.floor });
    Object.assign(p, { x, z, ...next });
    return true;
  }

  function clearance(x, y, z, surface) {
    const upper = floorY[UPPER];
    if (y + BODY_HEIGHT <= upper - 0.3 || y >= upper - 0.00001) return true;
    const opening = { stairs: STAIR.bounds, escalator: BELT.bounds, lift: CAB.bounds }[surface];
    return Boolean(opening && inRect(x, z, opening, -RADIUS));
  }

  function move(dx, dz, slide = false, transfer = true) {
    if (p.surface === 'escalator' || (p.surface === 'lift' && lift.phase !== 'open')) return;
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / MAX_STEP));
    const x = dx / steps, z = dz / steps;
    for (let i = 0; i < steps; i++) {
      if (p.surface === 'escalator') return;
      if (step(p.x + x, p.z + z, transfer)) continue;
      if (!slide) return;
      if (Math.abs(x) > 0.00001) step(p.x + x, p.z, transfer);
      if (Math.abs(z) > 0.00001) step(p.x, p.z + z, transfer);
    }
  }

  function toward(target, dt, transfer = true) {
    const dx = target[0] - p.x, dz = target[1] - p.z;
    const d = Math.hypot(dx, dz);
    if (d <= ARRIVE) return true;
    face = target;
    const amount = Math.min(d, WALK_SPEED * dt);
    move(dx / d * amount, dz / d * amount, false, transfer);
    return distance(position(), target) <= ARRIVE;
  }

  function liftPhase(phase) {
    if (lift.phase === phase) return;
    lift.phase = phase;
    record('lift-' + phase, { atFloor: lift.floor, target: lift.target });
  }

  function requestLift(floor) {
    if (lift.phase === 'moving' || lift.phase === 'closing' || lift.phase === 'opening') return false;
    if (lift.floor === floor) {
      lift.target = floor;
      if (lift.phase === 'closed') liftPhase('opening');
      return true;
    }
    const occupiedThreshold = p.surface === 'lift' && p.z >= CAB.front - RADIUS;
    if (occupiedThreshold) return false;
    lift.target = floor;
    liftPhase(lift.openness > 0 ? 'closing' : 'moving');
    return true;
  }

  function updateLift(dt) {
    if (lift.phase === 'opening') {
      lift.openness = Math.min(1, lift.openness + dt / DOOR_SECONDS);
      if (lift.openness === 1) liftPhase('open');
    }
    if (lift.phase === 'closing') {
      lift.openness = Math.max(0, lift.openness - dt / DOOR_SECONDS);
      if (lift.openness === 0) liftPhase('moving');
    }
    if (lift.phase === 'moving') {
      const target = floorY[lift.target], delta = target - lift.y;
      lift.y += Math.sign(delta) * Math.min(Math.abs(delta), CAR_SPEED * dt);
      if (Math.abs(lift.y - target) < 0.00001) {
        lift.y = target;
        lift.floor = lift.target;
        liftPhase('opening');
      }
    }
    if (p.surface === 'lift') p.y = lift.y;
  }

  function updateBelt(dt) {
    if (p.surface !== 'escalator') return;
    p.z = Math.min(BELT.high[1] + 0.02, p.z + BELT.speed * dt);
    p.y = floorY[LOWER] + rise * clamp((p.z - BELT.bottom) / (BELT.top - BELT.bottom), 0, 1);
    face = [p.x, p.z + 3];
    if (p.z >= BELT.high[1] && nav.canStand(UPPER, p.x, p.z)) {
      Object.assign(p, contact('floor', floorY[UPPER], UPPER));
      record('landed', { via: 'escalator', to: UPPER });
      drain = false;
    }
  }

  function prepare(id, mode) {
    const goal = destinations.get(id);
    if (!goal || p.surface !== 'floor') return null;
    if (p.floor === UPPER) {
      const final = nav.path(UPPER, position(), goal.point);
      return final ? [{ kind: 'walk', floor: UPPER, points: final }] : null;
    }
    const connector = { stairs: STAIR, escalator: BELT, lift: CAB }[mode];
    if (!connector) return null;
    const first = nav.path(LOWER, position(), connector.low);
    const last = nav.path(UPPER, connector.high, goal.point);
    return first && last ? [
      { kind: 'walk', floor: LOWER, points: first }, { kind: mode, floor: LOWER },
      { kind: 'walk', floor: UPPER, points: last },
    ] : null;
  }

  function select(id, mode, follow = false) {
    if (p.surface !== 'floor') {
      cancel();
      message = '到达平台后可重新选路线';
      return false;
    }
    cancel();
    arrived = null;
    const steps = prepare(id, mode);
    preview = steps ?? [];
    if (!steps) {
      message = '路线待核';
      return false;
    }
    if (follow) {
      tour = { id, mode, steps, index: 0, waypoint: 1, stage: 'call', stale: 0 };
      message = '正在沿路线前进';
      record('guide-started', { store: id, via: mode });
    } else {
      message = mode === 'lift' ? '沿指引走，靠近直梯按 E 呼梯' : '沿指引走到梯口';
    }
    return true;
  }

  function cancel() {
    if (tour) record('guide-cancelled');
    tour = null;
    preview = [];
    arrived = null;
    face = null;
    drain = p.surface === 'escalator' || (p.surface === 'lift' && lift.phase !== 'open');
    message = drain ? '到站后恢复手动' : '可手动漫游';
  }

  function waypoint(points, dt) {
    const next = points[tour.waypoint];
    if (!next) return true;
    if (toward(next, dt, tour.steps[tour.index].kind !== 'walk')) tour.waypoint++;
    return tour.waypoint >= points.length;
  }

  function guidedLift(dt) {
    if (tour.stage === 'call') {
      requestLift(LOWER);
      if (lift.floor === LOWER && lift.phase === 'open') tour.stage = 'enter';
    } else if (tour.stage === 'enter' && toward(CAB.centre, dt)) {
      if (p.surface === 'lift' && requestLift(UPPER)) {
        tour.stage = 'ride';
        face = [CAB.x, CAB.front + 1];
      }
    } else if (tour.stage === 'ride' && lift.floor === UPPER && lift.phase === 'open') {
      tour.stage = 'leave';
    } else if (tour.stage === 'leave') {
      toward([CAB.x, CAB.high[1] + 0.05], dt);
      return p.surface === 'floor' && p.floor === UPPER;
    }
    return false;
  }

  function updateTour(dt) {
    if (!tour) return;
    const action = tour.steps[tour.index];
    const before = position();
    const oldStage = tour.stage;
    let done = false;
    if (action.kind === 'walk') done = waypoint(action.points, dt);
    if (action.kind === 'stairs') {
      const points = stairRoute(true);
      points[points.length - 1] = [STAIR.high[0] - 0.055, STAIR.high[1]];
      done = waypoint(points, dt) && p.floor === UPPER;
    }
    if (action.kind === 'escalator') {
      if (p.surface === 'floor' && p.floor === LOWER) toward([BELT.x, BELT.low[1] + 0.18], dt);
      done = p.surface === 'floor' && p.floor === UPPER;
    }
    if (action.kind === 'lift') done = guidedLift(dt);

    const waiting = (action.kind === 'lift' && (tour.stage === 'call' || tour.stage === 'ride')) ||
      (action.kind === 'escalator' && p.surface === 'escalator');
    if (waiting || oldStage !== tour.stage || distance(before, position()) > 0.0005) tour.stale = 0;
    else tour.stale += dt;
    if (!done && tour.stale > 2.0) {
      record('route-blocked', { via: action.kind, position: [...position()] });
      cancel();
      message = '路线待核，已停在可站位置';
      return;
    }
    if (!done) return;
    tour.index++;
    tour.waypoint = 1;
    tour.stale = 0;
    if (tour.index === tour.steps.length) {
      arrived = tour.id;
      face = destinations.get(tour.id).look;
      record('arrived', { store: tour.id, via: tour.mode });
      tour = null;
      message = '已到店门口';
    }
  }

  function tick(delta, manual = [0, 0]) {
    const dt = clamp(delta, 0, 0.05);
    clock += dt;
    updateLift(dt);
    updateBelt(dt);
    if (drain && p.surface === 'lift' && lift.phase === 'open') toward([CAB.x, CAB.high[1] + 0.07], dt);
    if (drain && p.surface === 'floor') {
      drain = false;
      message = '已到平台，可手动漫游';
    }
    if (tour) updateTour(dt);
    else if (!drain && p.surface !== 'escalator') {
      const len = Math.hypot(...manual);
      if (len > 0) {
        face = null;
        move(manual[0] / len * WALK_SPEED * dt, manual[1] / len * WALK_SPEED * dt, true);
      }
    }
  }

  function interact() {
    if (tour || drain) return false;
    if (p.surface === 'lift' && lift.phase === 'open') {
      if (requestLift(otherFloor(lift.floor))) {
        message = '直梯前往 ' + lift.target.toUpperCase();
        return true;
      }
      message = '请站到轿厢内再选层';
      return false;
    }
    if (p.surface === 'floor' && distance(position(), CAB.low) < 1.75) {
      if (requestLift(p.floor)) message = '直梯已呼叫，开门后可走入';
      return true;
    }
    return false;
  }

  function reset() {
    Object.assign(p, { x: spawn[0], y: floorY[LOWER], z: spawn[1], floor: LOWER, surface: 'floor' });
    Object.assign(lift, { floor: UPPER, target: UPPER, y: floorY[UPPER], phase: 'closed', openness: 0 });
    drain = false;
    arrived = null;
    cancel();
    message = '选择店铺和上楼方式';
    record('reset');
  }

  return {
    select, cancel, tick, interact, reset, p, lift, events, clearance,
    get status() { return { message, arrived, drain, auto: Boolean(tour), face, steps: preview, clock }; },
  };
}
