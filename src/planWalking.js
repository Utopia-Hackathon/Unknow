import { isWalkable, WALL_T } from './planScene.js';

export const WALK_MARGIN = 0.35;
const ROUTE_MARGIN = 0.55;
const ENDPOINT_APPROACH = 1.5;
const CELL = 0.45;
const OFFSETS = [
  [-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1],
];
const grids = new WeakMap();

function pointEdgeDistanceSq(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
  return (px - ax - t * dx) ** 2 + (pz - az - t * dz) ** 2;
}

function crossesEdge(a, b, cx, cz, dx, dz) {
  const abx = b.x - a.x;
  const abz = b.z - a.z;
  const cdx = dx - cx;
  const cdz = dz - cz;
  const determinant = abx * cdz - abz * cdx;
  if (Math.abs(determinant) < 1e-12) return false;
  const t = ((cx - a.x) * cdz - (cz - a.z) * cdx) / determinant;
  const u = ((cx - a.x) * abz - (cz - a.z) * abx) / determinant;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1;
}

function nearPolygon(a, b, polygon, margin) {
  const minX = Math.min(a.x, b.x) - margin;
  const maxX = Math.max(a.x, b.x) + margin;
  const minZ = Math.min(a.z, b.z) - margin;
  const maxZ = Math.max(a.z, b.z) + margin;
  const radiusSq = margin ** 2;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [cx, cz] = polygon[j];
    const [dx, dz] = polygon[i];
    if (Math.max(cx, dx) < minX || Math.min(cx, dx) > maxX ||
        Math.max(cz, dz) < minZ || Math.min(cz, dz) > maxZ) continue;
    if (crossesEdge(a, b, cx, cz, dx, dz) ||
        pointEdgeDistanceSq(cx, cz, a.x, a.z, b.x, b.z) < radiusSq ||
        pointEdgeDistanceSq(dx, dz, a.x, a.z, b.x, b.z) < radiusSq ||
        pointEdgeDistanceSq(a.x, a.z, cx, cz, dx, dz) < radiusSq ||
        pointEdgeDistanceSq(b.x, b.z, cx, cz, dx, dz) < radiusSq) return true;
  }
  return false;
}

/** Sweeps the same body radius for the keyboard and for planned route segments. */
export function canWalkSegment(model, floorId, a, b, margin = WALK_MARGIN) {
  const floor = model.floors.find((item) => item.id === floorId);
  if (!floor || !a || !b || ![a.x, a.z, b.x, b.z].every(Number.isFinite)) return false;
  if (!isWalkable(model, floorId, a.x, a.z, margin) || !isWalkable(model, floorId, b.x, b.z, margin)) return false;
  if (floor.walkRegions?.length && nearPolygon(a, b, floor.hull, margin + WALL_T)) {
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.08));
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      if (!isWalkable(model, floorId, a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, margin)) return false;
    }
    return true;
  }
  if (nearPolygon(a, b, floor.hull, margin + WALL_T)) return false;
  if (floor.holesPoly?.some((hole) => nearPolygon(a, b, hole, margin))) return false;
  return !floor.units.some(({ poly, bbox }) => (
    Math.min(a.x, b.x) <= bbox.x1 + margin && Math.max(a.x, b.x) >= bbox.x0 - margin &&
    Math.min(a.z, b.z) <= bbox.z1 + margin && Math.max(a.z, b.z) >= bbox.z0 - margin &&
    nearPolygon(a, b, poly, margin)
  ));
}

function floorGrid(model, floor, margin) {
  const cached = grids.get(floor);
  if (cached?.has(margin)) return cached.get(margin);
  const outline = [...floor.hull, ...(floor.walkRegions || []).flat()];
  const xs = outline.map(([x]) => x);
  const zs = outline.map(([, z]) => z);
  const x0 = Math.min(...xs);
  const z0 = Math.min(...zs);
  const width = Math.ceil((Math.max(...xs) - x0) / CELL) + 1;
  const height = Math.ceil((Math.max(...zs) - z0) / CELL) + 1;
  const cells = new Uint8Array(width * height);
  const edges = new Map();
  const point = (id) => ({ x: x0 + id % width * CELL, z: z0 + Math.floor(id / width) * CELL });
  function valid(id) {
    if (!cells[id]) {
      const { x, z } = point(id);
      cells[id] = isWalkable(model, floor.id, x, z, margin) ? 1 : 2;
    }
    return cells[id] === 1;
  }
  function edge(id, next) {
    const key = Math.min(id, next) * cells.length + Math.max(id, next);
    if (!edges.has(key)) edges.set(key, canWalkSegment(model, floor.id, point(id), point(next), margin));
    return edges.get(key);
  }
  function nearby(p, endpointMargin) {
    const ix = Math.round((p.x - x0) / CELL);
    const iz = Math.round((p.z - z0) / CELL);
    const found = [];
    for (let z = Math.max(0, iz - 3); z <= Math.min(height - 1, iz + 3); z++) {
      for (let x = Math.max(0, ix - 3); x <= Math.min(width - 1, ix + 3); x++) {
        const id = z * width + x;
        const candidate = point(id);
        if (valid(id) && (endpointMargin === margin || distance(p, candidate) <= ENDPOINT_APPROACH) &&
            canWalkSegment(model, floor.id, p, candidate, endpointMargin)) found.push(id);
      }
    }
    return found;
  }
  const grid = { width, height, size: cells.length, point, valid, edge, nearby };
  if (!cached) grids.set(floor, new Map([[margin, grid]]));
  else cached.set(margin, grid);
  return grid;
}

function enqueue(heap, item) {
  let index = heap.length;
  heap.push(item);
  while (index > 0) {
    const parent = (index - 1) >> 1;
    if (heap[parent].score <= item.score) break;
    heap[index] = heap[parent];
    index = parent;
  }
  heap[index] = item;
}

function dequeue(heap) {
  const first = heap[0];
  const last = heap.pop();
  if (heap.length === 0) return first;
  let index = 0;
  while (index * 2 + 1 < heap.length) {
    let child = index * 2 + 1;
    if (child + 1 < heap.length && heap[child + 1].score < heap[child].score) child++;
    if (last.score <= heap[child].score) break;
    heap[index] = heap[child];
    index = child;
  }
  heap[index] = last;
  return first;
}

const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** Finds a route on the drawn floor and verifies shortcuts before using them. */
export function findWalkRoute(model, floorId, from, to) {
  const floor = model.floors.find((item) => item.id === floorId);
  if (!floor || !from || !to ||
      !isWalkable(model, floorId, from.x, from.z, WALK_MARGIN) ||
      !isWalkable(model, floorId, to.x, to.z, WALK_MARGIN)) return [];
  const annotate = (points) => points.map((point) => ({ ...point, floor: floorId }));
  if (distance(from, to) < 1e-6) return annotate([from]);
  const padded = findRouteWithMargin(model, floor, from, to, ROUTE_MARGIN);
  const route = padded.length ? padded : findRouteWithMargin(model, floor, from, to, WALK_MARGIN);
  return annotate(route);
}

function findRouteWithMargin(model, floor, from, to, margin) {
  const floorId = floor.id;
  const canWalk = (a, b, clearance = margin) => canWalkSegment(model, floorId, a, b, clearance);
  const startMargin = isWalkable(model, floorId, from.x, from.z, margin) ? margin : WALK_MARGIN;
  const endMargin = isWalkable(model, floorId, to.x, to.z, margin) ? margin : WALK_MARGIN;
  if (startMargin === margin && endMargin === margin && canWalk(from, to)) {
    return distance(from, to) < 1e-6 ? [from] : [from, to];
  }

  const grid = floorGrid(model, floor, margin);
  const starts = grid.nearby(from, startMargin);
  const goals = new Set(grid.nearby(to, endMargin));
  if (!starts.length || !goals.size) return [];
  const costs = new Float64Array(grid.size).fill(Infinity);
  const parents = new Int32Array(grid.size).fill(-1);
  const open = [];
  for (const id of starts) {
    const point = grid.point(id);
    costs[id] = distance(from, point);
    enqueue(open, { id, cost: costs[id], score: costs[id] + distance(point, to) });
  }

  while (open.length) {
    const { id, cost } = dequeue(open);
    if (cost !== costs[id]) continue;
    if (goals.has(id)) {
      const points = [to];
      for (let node = id; node >= 0; node = parents[node]) points.push(grid.point(node));
      points.push(from);
      points.reverse();
      const route = [from];
      for (let anchor = 0; anchor < points.length - 1;) {
        let next = points.length - 1;
        while (next > anchor + 1) {
          const endpoint = (anchor === 0 && startMargin < margin) ||
            (next === points.length - 1 && endMargin < margin);
          if ((!endpoint || distance(points[anchor], points[next]) <= ENDPOINT_APPROACH) &&
              canWalk(points[anchor], points[next], endpoint ? WALK_MARGIN : margin)) break;
          next--;
        }
        route.push(points[next]);
        anchor = next;
      }
      return route;
    }
    for (const [dx, dz] of OFFSETS) {
      const x = id % grid.width + dx;
      const z = Math.floor(id / grid.width) + dz;
      if (x < 0 || x >= grid.width || z < 0 || z >= grid.height) continue;
      const next = z * grid.width + x;
      const nextCost = cost + CELL * Math.hypot(dx, dz);
      if (nextCost >= costs[next] || !grid.valid(next) || !grid.edge(id, next)) continue;
      costs[next] = nextCost;
      parents[next] = id;
      enqueue(open, { id: next, cost: nextCost, score: nextCost + distance(grid.point(next), to) });
    }
  }
  return [];
}
