// The layout is a schematic fit in the checked 7F/8F polygons, not a survey.
export const LOWER = 'f7';
export const UPPER = 'f8';
export const RADIUS = 0.35;
export const EYE = 1.65;
export const BODY_HEIGHT = 1.82;
export const STAIR = {
  bounds: [6.76, 3.33, 11.27, 6.65],
  rampStart: 7.35, rampEnd: 10.24, turn: 10.70,
  lanes: [4.15, 5.83], low: [6.30, 4.15], high: [6.30, 5.83],
};
export const BELT = {
  bounds: [9.79, -7.76, 12.13, 1.56],
  x: 10.96, bottom: -6.69, top: 0.24, speed: 0.82,
  low: [10.96, -8.26], high: [10.96, 2.05],
};
export const CAB = {
  bounds: [5.87, -0.65, 8.53, 1.91],
  x: 7.20, z: 0.60, front: 1.91, rear: -0.65, doorWidth: 1.26,
  low: [7.20, 2.43], high: [7.20, 2.43], centre: [7.20, 0.86],
};
export const STORES = [
  { id: 'b011', label: '太二酸菜鱼', frontage: [[3.943, -4.397], [3.120, -6.939]] },
  { id: 'b003', label: '南京大牌档', frontage: [[12.238, -6.122], [12.154, -3.736]] },
];

export const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
export const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const otherFloor = floor => floor === LOWER ? UPPER : LOWER;
export const inRect = (x, z, [x0, z0, x1, z1], pad = 0) =>
  x >= x0 - pad && x <= x1 + pad && z >= z0 - pad && z <= z1 + pad;
const polygon = ([x0, z0, x1, z1]) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
export const cuts = { [LOWER]: [polygon(CAB.bounds)], [UPPER]: [STAIR, BELT, CAB].map(o => polygon(o.bounds)) };

// All public points use world X, Y, Z in metres. Foot Y is the slab top.
export function connections(floorY, lift) {
  return [
    { id: 'stairs', name: '楼梯', low: STAIR.low, high: STAIR.high, direction: 'both', seconds: 10 },
    { id: 'escalator', name: '扶梯', low: BELT.low, high: BELT.high, direction: 'up', seconds: 14 },
    { id: 'lift', name: '直梯', low: CAB.low, high: CAB.high, direction: 'both', seconds: 19 },
  ].map(({ low, high, ...connection }) => ({
    ...connection,
    from: { floor: LOWER, foot: [low[0], floorY[LOWER], low[1]] },
    to: { floor: UPPER, foot: [high[0], floorY[UPPER], high[1]] },
    state: connection.id === 'lift' && lift.phase !== 'open' ? lift.phase : 'available',
  }));
}

export function planPoint([x, y], align) {
  return [x + (align?.dx ?? 0), -y - (align?.dz ?? 0)];
}

export function stairRoute(up) {
  const { low, high, lanes, turn } = STAIR;
  const route = [low, [turn, lanes[0]], [turn, lanes[1]], high];
  return up ? route : route.reverse();
}

// The same clearance checks are used for search and for every movement increment.
export function createFloorNavigation({ model, isWalkable, plan, align }) {
  const cache = new Map();
  const reserved = [STAIR.bounds, BELT.bounds, CAB.bounds];
  const canStand = (floor, x, z, margin = RADIUS) => isWalkable(model, floor, x, z, margin) &&
    !reserved.some(bounds => inRect(x, z, bounds, margin));
  const canWalk = (floor, a, b) => {
    const n = Math.max(1, Math.ceil(distance(a, b) / 0.035));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      if (!canStand(floor, a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, RADIUS + 0.016)) return false;
    }
    return true;
  };

  const snap = (floor, p, max = 1.5) => {
    if (canStand(floor, ...p)) return p;
    for (let d = 0.15; d <= max + 0.001; d += 0.15) {
      for (let k = 0; k < 32; k++) {
        const t = k * Math.PI / 16;
        const q = [p[0] + d * Math.cos(t), p[1] + d * Math.sin(t)];
        if (canStand(floor, ...q)) return q;
      }
    }
    return null;
  };

  const grid = 0.30;
  const keyOf = (x, z) => `${x},${z}`;
  function gridPath(floor, start, end) {
    const tx = Math.round(end[0] / grid);
    const tz = Math.round(end[1] / grid);
    const sx = Math.round(start[0] / grid);
    const sz = Math.round(start[1] / grid);
    const h = (x, z) => Math.hypot(tx - x, tz - z);
    const fit = ([x, z], exact) => {
      for (let radius = 0; radius <= 2; radius++) {
        for (let i = -radius; i <= radius; i++) for (let j = -radius; j <= radius; j++) {
          if (Math.max(Math.abs(i), Math.abs(j)) !== radius) continue;
          if (canWalk(floor, exact, [(x + i) * grid, (z + j) * grid])) return [x + i, z + j];
        }
      }
      return null;
    };
    const first = fit([sx, sz], start);
    const last = fit([tx, tz], end);
    if (!first || !last) return null;
    const open = [{ cell: first, g: 0, cost: h(...first), parent: null }];
    const visited = new Map([[keyOf(...first), 0]]);
    const directions = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
    for (let step = 0; open.length && step < 22000; step++) {
      open.sort((a, b) => b.cost - a.cost);
      const node = open.pop();
      const [x, z] = node.cell;
      if (visited.get(keyOf(x, z)) !== node.g) continue;
      if (x === last[0] && z === last[1]) {
        const raw = [end];
        for (let cur = node; cur; cur = cur.parent) raw.push(cur.cell.map(v => v * grid));
        raw.push(start);
        raw.reverse();
        const path = [start];
        for (let i = 0; i < raw.length - 1;) {
          let j = Math.min(i + 48, raw.length - 1);
          while (j > i + 1 && !canWalk(floor, raw[i], raw[j])) j--;
          path.push(raw[j]);
          i = j;
        }
        return path;
      }
      for (const [dx, dz] of directions) {
        const nx = x + dx, nz = z + dz;
        const key = keyOf(nx, nz);
        const g = node.g + Math.hypot(dx, dz);
        if (g >= (visited.get(key) ?? Infinity)) continue;
        const edge = `${floor}:${keyOf(x, z)}>${key}`;
        if (!cache.has(edge)) cache.set(edge, canWalk(floor, [x * grid, z * grid], [nx * grid, nz * grid]));
        if (!cache.get(edge)) continue;
        visited.set(key, g);
        open.push({ cell: [nx, nz], g, cost: g + h(nx, nz), parent: node });
      }
    }
    return null;
  }

  function path(floor, a, b) {
    if (!a || !b || !canStand(floor, ...a) || !canStand(floor, ...b)) return null;
    return canWalk(floor, a, b) ? [a, b] : gridPath(floor, a, b);
  }

  function storePosition(store) {
    const raw = plan.corridors.doors.find(d => d.unit === store.id && d.ok)?.door;
    if (!raw) return null;
    const [a, b] = store.frontage.map(p => planPoint(p, align));
    const centre = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    for (const dist of [1.49, 1.24, 1.02, 0.82]) {
      for (const side of [1, -1]) {
        const p = [centre[0] + side * dz / len * dist, centre[1] - side * dx / len * dist];
        if (canStand(UPPER, ...p)) return { point: p, look: centre, basis: 'frontage' };
      }
    }
    const point = snap(UPPER, planPoint(raw, align));
    return point ? { point, look: centre, basis: 'door' } : null;
  }

  return { canStand, canWalk, path, snap, storePosition };
}
