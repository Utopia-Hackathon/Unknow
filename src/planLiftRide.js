import { EYE_H, SLAB_T } from './planScene.js';
import { canWalkSegment, WALK_MARGIN } from './planWalking.js';

const DOOR_SECONDS = 0.65;
const TRAVEL_SPEED = 2.8;

/** One modeled car. Walking remains under player control at both landings. */
export function createPlanLiftRide({ model, camera, onFloorChange, onMessage }) {
  const lift = model.lifts?.[0];
  if (!lift) return null;
  const top = new Map(model.floors.filter(({ id }) => lift.floors.includes(id))
    .map(({ id, y }) => [id, y + SLAB_T]));
  const { footprint, threshold, landing } = lift;
  const cabinClearance = WALK_MARGIN + 0.13;
  let floor = lift.floors[0];
  let phase = 'idle';
  let seconds = 0;
  let destination = null;
  let boarded = false;
  let carrying = false;

  function inPassage({ x, z }) {
    return x >= threshold.x - WALK_MARGIN - 0.3 && x <= footprint.xMax - cabinClearance &&
      z >= footprint.zMin + cabinClearance && z <= footprint.zMax - cabinClearance;
  }

  function inCabin(position) {
    return inPassage(position) && position.x >= threshold.x + 0.18;
  }

  function nearHall(at, position) {
    return top.has(at) && Math.hypot(position.x - landing.x, position.z - landing.z) <= 1.4 &&
      canWalkSegment(model, at, position, landing);
  }

  function enter(stage) {
    phase = stage;
    seconds = 0;
  }

  function call(at, position) {
    if (!nearHall(at, position)) return false;
    if (phase === 'idle' || (phase === 'open' && floor !== at)) {
      destination = at;
      if (phase === 'open') enter('closing');
      else enter('calling');
      onMessage('正在呼梯 · 2 号电梯厅示意');
    } else if (phase === 'open' && floor === at) {
      onMessage('厅门已打开，向前走进轿厢后选择楼层。');
    }
    return true;
  }

  function select(at, playerFloor) {
    if (phase !== 'open' || playerFloor !== floor || !inCabin(camera.position) || !top.has(at) || at === floor) {
      return false;
    }
    carrying = true;
    destination = at;
    enter('closing');
    onMessage(`关门中 · 前往 ${at.toUpperCase()}`);
    return true;
  }

  function update(dt, playerFloor) {
    seconds += dt;
    if (phase === 'calling' || phase === 'riding') {
      const y0 = top.get(floor);
      const y1 = top.get(destination);
      const t = Math.min(1, seconds / Math.max(0.55, Math.abs(y1 - y0) / TRAVEL_SPEED));
      const y = y0 + (y1 - y0) * t;
      lift.setCabinY(y);
      if (carrying) camera.position.y = y + EYE_H;
      if (t === 1) {
        floor = destination;
        destination = null;
        if (carrying) onFloorChange(floor);
        enter('opening');
      }
    } else if (phase === 'opening') {
      const openness = Math.min(1, seconds / DOOR_SECONDS);
      lift.setDoor(floor, openness);
      if (openness === 1) {
        enter('open');
        onMessage(carrying ? `已到 ${floor.toUpperCase()}，厅门已开，可走出轿厢。` :
          '厅门已打开，向前走进轿厢后选择楼层。');
        carrying = false;
      }
    } else if (phase === 'closing') {
      const openness = Math.max(0, 1 - seconds / DOOR_SECONDS);
      lift.setDoor(floor, openness);
      if (openness === 0) {
        enter(carrying ? 'riding' : destination ? 'calling' : 'idle');
        if (carrying) {
          onFloorChange('all');
          onMessage(`乘梯中 · 前往 ${destination.toUpperCase()}`);
        }
      }
    } else if (phase === 'open' && floor === playerFloor) {
      if (inCabin(camera.position) && !boarded) {
        boarded = true;
        onMessage('已进入轿厢，请在选层面板选择楼层。');
      }
      if (boarded && camera.position.x < threshold.x - WALK_MARGIN - 0.1) {
        boarded = false;
        enter('closing');
        onMessage(`${floor.toUpperCase()} 已出梯，可继续步行。`);
      }
    }
    return carrying;
  }

  function status(playerFloor) {
    return {
      phase, floor, destination, floors: lift.floors,
      aboard: phase === 'open' && floor === playerFloor && inCabin(camera.position),
    };
  }

  return {
    call, select, update, status, nearHall,
    blocksView: (at, position) => carrying ||
      (phase === 'open' && at === floor && inPassage(position) && position.x >= threshold.x - WALK_MARGIN),
    permitsStep: (at, from, to) => phase === 'open' && at === floor && inPassage(from) && inPassage(to),
  };
}
