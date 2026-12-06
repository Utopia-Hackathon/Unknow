import { doorToWorld } from './planNavigation.js';
import { canWalkSegment, findWalkRoute, WALK_MARGIN } from './planWalking.js';
import { distToPolygon, EYE_H, FLOOR_H, isWalkable, pointInPolygon, SLAB_T } from './planScene.js';

export const WALK_SPEED = 2;
const BODY_HEIGHT = EYE_H + 0.15;
const SPACE_STEP = 0.08;
const EPSILON = 0.001;
const confirmed = (value) => value?.status === 'verified' &&
  typeof value.evidence === 'string' && Boolean(value.evidence.trim());
const length = (a, b) => Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
const walkLength = (points) => points.slice(1).reduce((sum, point, index) => sum + length(points[index], point), 0);

function platform(model, align, value, modelFit = false) {
  if (!value || (!modelFit && !confirmed(value))) return null;
  const floor = model.floors.find((item) => item.id === value.floor);
  const coords = doorToWorld(value.point, align?.[value.floor]);
  if (!coords || !floor || !isWalkable(model, floor.id, ...coords, WALK_MARGIN)) return null;
  return { x: coords[0], y: floor.y + SLAB_T, z: coords[1], floor: floor.id };
}

function modelPoint(point, floor) {
  if (!Array.isArray(point) || point.length !== 3 || !point.every(Number.isFinite)) return null;
  return { x: point[0], y: point[1], z: point[2], floor };
}

export function clearVerticalTrack(model, from, to, margin = WALK_MARGIN) {
  const steps = Math.max(1, Math.ceil(length(from, to) / SPACE_STEP));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = from.x + (to.x - from.x) * t;
    const y = from.y + (to.y - from.y) * t;
    const z = from.z + (to.z - from.z) * t;
    for (const floor of model.floors) {
      if (y + BODY_HEIGHT <= floor.y || y >= floor.y + FLOOR_H) continue;
      const insideHole = (floor.holesPoly || []).some((hole) =>
        pointInPolygon(x, z, hole) && distToPolygon(x, z, hole) >= margin,
      );
      if (!pointInPolygon(x, z, floor.hull) ||
          distToPolygon(x, z, floor.hull) < margin) return false;
      if (y < floor.y + SLAB_T - EPSILON && !insideHole) return false;
      if (y < floor.y + FLOOR_H && floor.units.some(({ poly, bbox }) =>
        x >= bbox.x0 - margin && x <= bbox.x1 + margin &&
        z >= bbox.z0 - margin && z <= bbox.z1 + margin &&
        (pointInPolygon(x, z, poly) || distToPolygon(x, z, poly) < margin),
      )) return false;
    }
  }
  return true;
}

function motion(stage, from, to, speed) {
  return { stage, from, to, seconds: length(from, to) / speed };
}

function wait(stage, at, seconds) {
  return { stage, from: at, to: at, seconds };
}

function transferFor(model, align, record, modelFit = false) {
  if (!record) return null;
  if ((!confirmed(record) && !modelFit) || !record.id || !['lift', 'escalator'].includes(record.kind)) return null;
  // Scene construction registers the physical shaft or belt after its openings, platforms and fixtures are in place.
  if (!model.transportDevices?.has(record.id)) return null;
  const from = platform(model, align, record.from, modelFit);
  const to = platform(model, align, record.to, modelFit);
  if (!from || !to || from.floor === to.floor) return null;
  const enter = modelPoint(record.track?.[0], from.floor);
  const exit = modelPoint(record.track?.[1], to.floor);
  if (!enter || !exit || Math.abs(enter.y - from.y) > EPSILON || Math.abs(exit.y - to.y) > EPSILON) return null;
  if (record.kind === 'lift' && Math.hypot(enter.x - exit.x, enter.z - exit.z) > EPSILON) return null;
  if (record.kind === 'escalator' && Math.hypot(enter.x - exit.x, enter.z - exit.z) < 1) return null;
  if (![[from, enter], [enter, exit], [exit, to]].every(([a, b]) => clearVerticalTrack(model, a, b))) return null;
  const phases = record.kind === 'lift' ? [
    wait('call', from, 1.2), wait('open', from, 0.55), motion('board', from, enter, WALK_SPEED),
    wait('close', enter, 0.55), motion('ride', enter, exit, 1.6),
    wait('open', exit, 0.55), motion('exit', exit, to, WALK_SPEED),
  ] : [
    motion('board', from, enter, WALK_SPEED), motion('ride', enter, exit, 0.65),
    motion('exit', exit, to, WALK_SPEED),
  ];
  return { id: record.id, kind: record.kind, from, to, phases,
    ...(modelFit ? { modelFit: true, evidence: record.evidence || null } : {}) };
}

function pointsOnFloor(points, y) {
  return points.map((point) => ({ ...point, y }));
}

export function createPlanTransport(model, align = {}, data = {}) {
  const entries = (key) => data?.version === 1 && Array.isArray(data[key]) ? data[key] : [];
  const entranceRecord = entries('entrances').find((entry) => entry?.id === data.defaultEntrance);
  const entrance = entranceRecord?.floor === 'f1' ? platform(model, align, entranceRecord) : null;
  const doors = new Map();
  for (const door of entries('doors')) {
    const point = platform(model, align, door);
    if (point && door.blockId) doors.set(`${point.floor}:${door.blockId}`, point);
  }
  const transfers = entries('transfers').map((entry) => transferFor(model, align, entry)).filter(Boolean);
  const previews = [...(model.escalatorPreviews || []), ...(model.liftPreviews || [])]
    .map((entry) => transferFor(model, align, entry, true)).filter(Boolean);

  function nearby(floor, position, { preview = false } = {}) {
    const distance = ({ from }) => Math.hypot(position.x - from.x, position.z - from.z);
    return (preview ? previews : transfers)
      .filter((entry) => entry.from.floor === floor && distance(entry) <= 1.25 &&
        canWalkSegment(model, floor, position, entry.from))
      .sort((a, b) => distance(a) - distance(b));
  }

  function routeWith(from, to, allowed) {
    const nodes = [from, to, ...allowed.flatMap((transfer) => [transfer.from, transfer.to])];
    const costs = nodes.map(() => Infinity);
    const paths = nodes.map(() => null);
    const visited = new Set();
    costs[0] = 0;
    paths[0] = [];
    while (visited.size < nodes.length) {
      let next = -1;
      for (let i = 0; i < nodes.length; i++) {
        if (!visited.has(i) && Number.isFinite(costs[i]) && (next < 0 || costs[i] < costs[next])) next = i;
      }
      if (next < 0) return [];
      if (next === 1) return paths[next];
      visited.add(next);
      const current = nodes[next];
      for (let i = 1; i < nodes.length; i++) {
        if (visited.has(i) || costs[next] >= costs[i]) continue;
        const other = nodes[i];
        let action;
        let seconds;
        if (current.floor === other.floor) {
          const points = pointsOnFloor(findWalkRoute(model, current.floor, current, other), current.y);
          if (!points.length) continue;
          action = { kind: 'walk', floor: current.floor, points };
          seconds = walkLength(points) / WALK_SPEED;
        } else {
          const transfer = allowed.find((item) => item.from === current && item.to === other);
          if (!transfer) continue;
          action = transfer;
          seconds = transfer.phases.reduce((sum, phase) => sum + phase.seconds, 0);
        }
        if (costs[next] + seconds < costs[i]) {
          costs[i] = costs[next] + seconds;
          paths[i] = [...paths[next], action];
        }
      }
    }
    return [];
  }

  function route(from, to, kind) {
    const allowed = kind ? transfers.filter((transfer) => transfer.kind === kind) : transfers;
    return routeWith(from, to, allowed);
  }

  function previewRoute(floor, {
    origin, destination, adjacentOnly = false, longOnly = false, ascendingOnly = false, kind = 'escalator',
  } = {}) {
    const choices = previews.filter(({ from, to, kind: candidateKind }) => {
      const adjacent = Math.abs(from.y - to.y) <= FLOOR_H + EPSILON;
      return (!kind || candidateKind === kind) && (!adjacentOnly || adjacent) && (!longOnly || !adjacent) &&
        (!ascendingOnly || to.y > from.y);
    });
    const lowest = choices.reduce((best, option) => !best || option.from.y < best.from.y ? option : best, null);
    const startFloor = floor === 'all' ? lowest?.from.floor : floor;
    const departures = choices.filter(({ from }) => from.floor === startFloor);
    const preferred = departures.find(({ from, to }) => destination ? (destination.y > from.y) === (to.y > from.y) : to.y > from.y);
    const start = preferred ?? departures[0];
    if (!start) return [];
    const up = start.to.y > start.from.y;
    const direction = choices.filter(({ from, to }) => (to.y > from.y) === up);
    if (destination) return routeWith(origin ?? start.from, destination, choices);
    const endpoints = [...direction].sort((a, b) => up ? b.to.y - a.to.y : a.to.y - b.to.y);
    for (const { to } of endpoints) {
      const actions = routeWith(origin ?? start.from, to, direction);
      if (actions.length) return actions;
    }
    return [];
  }

  return { entrance, transfers, previews, doors, nearby, route, previewRoute };
}

export function rideSequence(actions) {
  return actions.flatMap((action) => {
    if (action.kind !== 'walk') return action.phases.map((phase, index) => ({
      ...phase,
      device: action.kind,
      lands: index === action.phases.length - 1,
    }));
    return action.points.slice(1).map((point, index) => motion('walk', action.points[index], point, WALK_SPEED));
  });
}
