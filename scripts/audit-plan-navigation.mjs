import { readFileSync } from 'node:fs';
import { buildPlanFloors } from '../src/planScene.js';
import { buildSameFloorRoute, corridorAnchor, doorTargetOf, matchStoreToBlock, planShopBlocks } from '../src/planNavigation.js';
import { createPlanTransport } from '../src/planTransport.js';
import { addPlanEscalators } from '../src/planEscalators.js';

const read = (path) => JSON.parse(readFileSync(new URL(`../data/${path}`, import.meta.url), 'utf8'));
const align = read('plans/CALIBRATION.json').floors;
const plans = Array.from({ length: 8 }, (_, index) => {
  const floor = `f${index + 1}`;
  return { floor, plan: read(`plans/${floor}/plan.json`), names: read(`plans/${floor}/names.json`).blocks };
});
const model = buildPlanFloors(plans, { align });
const navigation = read('plans/NAVIGATION.json');
addPlanEscalators(model, align, navigation.escalatorFits || []);
const transport = createPlanTransport(model, align, navigation);
const catalog = read('stores.json').stores;

const reports = plans.map(({ floor, plan, names }) => {
  const anchor = corridorAnchor(model, floor, plan, align[floor]);
  const named = new Map(planShopBlocks(plan, names));
  const units = plan.blocks.filter((b) => names[b.id]?.kind === 'shop' ||
    (b.kind === 'unit' && !['core', 'corridor', 'void'].includes(names[b.id]?.kind)));
  const byId = new Map();
  for (const block of units) {
    const meta = names[block.id];
    const target = doorTargetOf(model, floor, plan, align[floor], block.id, names);
    const points = anchor && target.ok ? buildSameFloorRoute(model, floor, anchor, target) : [];
    const door = transport.doors.get(`${floor}:${block.id}`);
    const entranceReachable = Boolean(transport.entrance && door && transport.route(transport.entrance, door).length);
    let entranceRoute = '1F 入口待核';
    if (transport.entrance) {
      entranceRoute = !door ? '顾客入口待核' :
        entranceReachable ? '模型线路已连通，待实走' : '走廊或跨层连接待核';
    } else if (!door) entranceRoute += '，顾客入口待核';
    byId.set(block.id, {
      blockId: block.id,
      name: named.get(block.id)?.name ?? null,
      unitNo: meta?.unitNo ?? null,
      hasStandingPoint: target.ok,
      candidateDistance: target.snapped ?? null,
      hasModelWalk: points.length > 0,
      verifiedDoor: Boolean(door),
      entranceReachable,
      modelGap: target.ok ? (points.length ? null : '诊断走廊起点到模型门口找不到连续可走路径') : target.reason,
      entranceRoute,
    });
  }
  const stores = catalog.filter((store) => store.floor === floor).map((store) => {
    const match = matchStoreToBlock(store, names, plan);
    const block = match && !match.ambiguous ? byId.get(match.id) : null;
    return {
      id: store.id, name: store.name, unitNo: store.unitNo ?? null,
      blockId: block?.blockId ?? null, ambiguous: match?.ambiguous ? match.ties : null,
      check: block?.entranceRoute ?? '在原模型确认铺块和顾客入口',
    };
  });
  const blocks = [...byId.values()];
  return {
    floor,
    counts: {
      blocks: blocks.length,
      named: blocks.filter((block) => block.name).length,
      stand: blocks.filter((block) => block.hasStandingPoint).length,
      walk: blocks.filter((block) => block.hasModelWalk).length,
      verifiedDoors: blocks.filter((block) => block.verifiedDoor).length,
      entranceReachable: blocks.filter((block) => block.entranceReachable).length,
      catalog: stores.length,
      catalogMatched: stores.filter((store) => store.blockId).length,
    },
    blocks,
    stores,
  };
});

const totals = Object.fromEntries(Object.keys(reports[0].counts).map((key) =>
  [key, reports.reduce((n, { counts }) => n + counts[key], 0)]));
const allFromEntrance = Boolean(transport.entrance) &&
  totals.blocks > 0 && totals.named === totals.blocks && totals.entranceReachable === totals.blocks &&
  totals.catalogMatched === totals.catalog;
if (process.argv.includes('--json')) console.log(JSON.stringify({
  scope: '1F–8F 模型店铺地块，含未命名 unit，排除已标明的核心区、走廊和挑空。',
  verifiedEntrance: Boolean(transport.entrance),
  enabledTransfers: transport.transfers.length,
  previewTransfers: transport.previews.length,
  allFromEntrance,
  totals,
  reports,
}, null, 2));
else console.table([...reports.map(({ floor, counts }) => ({ floor, ...counts })), { floor: 'total', ...totals }]);

if (process.argv.includes('--require-all') && !allFromEntrance) process.exitCode = 1;
