#!/usr/bin/env node
// 新平面 ↔ 点位对应工具（#147 第 1 步，2026-12-03，C）
//
// 目的：把 D015 的 data/plans/f*/plan.json（只有方块、无文字）与
// data/plans/f*/names.json（给方块找名字）接到 data/stores.json 的点位上，
// 产出「哪些店能可信落位、门口朝向怎么换算、哪些落不了」的报告。
//
// 红线：
//   1. 只用 unitNo 相等作硬锚点；store.unitNo 待补但 source/note 提到铺位号的，
//      只作 candidate，不作导航依据。
//   2. 名字包含关系只作 diagnostic（诊断），永远不进导览映射。
//   3. 每层少于 3 个可信硬锚点，或间距比不自洽 / RMS 超阈值，则不拟合可用变换，
//      navigable 为空。宁可报「数据待补」，也不编坐标。
//   4. 本工具只读；默认只打印，写文件必须显式 --out。
//
// 用法：
//   node scripts/register-plans.mjs
//   node scripts/register-plans.mjs --json
//   node scripts/register-plans.mjs --out docs/evidence/plan-registration-1203

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const FLOORS = ['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8'];
const MIN_CONFIDENT_ANCHORS = 3;
const MAX_RMS_METERS = 1.0;
const MAX_PAIRWISE_RATIO_SPREAD = 0.15;
const EPS = 1e-9;

const round = (n, digits = 3) => {
  if (!Number.isFinite(n)) return null;
  const k = 10 ** digits;
  return Math.round(n * k) / k;
};

const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const mean = (a) => a.reduce((s, v) => s + v, 0) / (a.length || 1);

export function normalizeUnitNo(value) {
  if (typeof value !== 'string') return '';
  const s = value.trim().toUpperCase().replace(/\s+/g, '');
  if (!s || /^(待补|待核|无|N\/A|NA|-)$/.test(s)) return '';
  return s;
}

export function normalizeName(value) {
  if (typeof value !== 'string') return '';
  return value
    .normalize('NFKC')
    .replace(/[（(][^）)]*[）)]/g, '')
    .replace(/[\s·・\-—_]/g, '')
    .toUpperCase();
}

export function nameCompatible(storeName, blockName) {
  const a = normalizeName(storeName);
  const b = normalizeName(blockName);
  if (!a || !b) return false;
  if (a === b) return true;
  const shorter = a.length <= b.length ? a : b;
  if (shorter.length < 2) return false; // 单字匹配噪声太大
  return a.includes(b) || b.includes(a);
}

export function polygonCentroid(ring) {
  if (!Array.isArray(ring) || ring.length < 3) return null;
  let area = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    const cross = xi * yj - xj * yi;
    area += cross;
    cx += (xi + xj) * cross;
    cy += (yi + yj) * cross;
  }
  if (Math.abs(area) < EPS) return null;
  return [cx / (3 * area), cy / (3 * area)];
}

export function centroidOf(block) {
  if (Array.isArray(block?.centroid) && block.centroid.length >= 2) {
    const x = Number(block.centroid[0]);
    const y = Number(block.centroid[1]);
    if (Number.isFinite(x) && Number.isFinite(y)) return [x, y];
  }
  return polygonCentroid(block?.outer);
}

function textMentionsUnitNo(text, unitNo) {
  if (!unitNo || typeof text !== 'string') return false;
  return text.toUpperCase().includes(unitNo);
}

// 收集 store ↔ block 的候选对。confidence 三档：confident / candidate / diagnostic。
export function collectCandidates({ plan, names, stores }) {
  const planById = new Map((plan?.blocks ?? []).map((b) => [b.id, b]));
  const named = Object.entries(names?.blocks ?? {});
  const unitToBlocks = new Map();
  for (const [blockId, meta] of named) {
    const unitNo = normalizeUnitNo(meta?.unitNo);
    if (!unitNo) continue;
    if (!unitToBlocks.has(unitNo)) unitToBlocks.set(unitNo, []);
    unitToBlocks.get(unitNo).push(blockId);
  }
  const ambiguousUnitNos = [...unitToBlocks.entries()]
    .filter(([, ids]) => ids.length > 1)
    .map(([unitNo, blockIds]) => ({ unitNo, blockIds }));

  const raw = [];
  const push = (pair) => {
    const block = planById.get(pair.blockId);
    const blockPoint = block ? centroidOf(block) : null;
    const sp = Array.isArray(pair.storePoint) ? pair.storePoint.map(Number) : [];
    if (!blockPoint || sp.length < 2 || sp.some((v) => !Number.isFinite(v))) return;
    raw.push({
      ...pair,
      storePoint: sp,
      blockPoint,
    });
  };

  for (const store of stores ?? []) {
    const storeUnit = normalizeUnitNo(store.unitNo);
    const text = `${store.source ?? ''} ${store.note ?? ''}`;

    // 1) unitNo 硬匹配：必须两边字段都写死且 block 唯一。
    if (storeUnit) {
      const hits = unitToBlocks.get(storeUnit) ?? [];
      if (hits.length === 1) {
        push({
          storeId: store.id,
          blockId: hits[0],
          unitNo: storeUnit,
          confidence: 'confident',
          reason: 'store.unitNo === names.blocks[].unitNo，且 block 唯一',
          storePoint: [store.x, store.z],
        });
      } else if (hits.length > 1) {
        for (const blockId of hits) {
          push({
            storeId: store.id,
            blockId,
            unitNo: storeUnit,
            confidence: 'candidate',
            reason: '铺位号在 names.json 中对应多个 block，不唯一',
            storePoint: [store.x, store.z],
          });
        }
      }
    }

    // 2) source/note 提到铺位号，但 store.unitNo 字段仍是「待补」：候选，不是硬锚点。
    if (!storeUnit) {
      for (const [unitNo, blockIds] of unitToBlocks.entries()) {
        if (!textMentionsUnitNo(text, unitNo)) continue;
        for (const blockId of blockIds) {
          push({
            storeId: store.id,
            blockId,
            unitNo,
            confidence: 'candidate',
            reason: 'store.unitNo 待补，仅 source/note 提及该铺位号',
            storePoint: [store.x, store.z],
          });
        }
      }
    }

    // 3) 名字包含：只作诊断。
    for (const [blockId, meta] of named) {
      if (!meta?.name || meta.kind === 'corridor' || meta.kind === 'core') continue;
      if (!nameCompatible(store.name, meta.name)) continue;
      push({
        storeId: store.id,
        blockId,
        unitNo: normalizeUnitNo(meta.unitNo) || null,
        confidence: 'diagnostic',
        reason: '名字包含关系（name-only），禁止用于导览',
        nameMatch: true,
        storePoint: [store.x, store.z],
      });
    }
  }

  const precedence = { confident: 3, candidate: 2, diagnostic: 1 };
  const dedup = new Map();
  for (const pair of raw) {
    const key = `${pair.storeId}|${pair.blockId}`;
    const prev = dedup.get(key);
    if (!prev) {
      dedup.set(key, { ...pair });
    } else if (precedence[pair.confidence] > precedence[prev.confidence]) {
      // 升级置信度时保留「名字也能对上」这个事实，供 diagnostic 复跑。
      dedup.set(key, { ...pair, nameMatch: !!(prev.nameMatch || pair.nameMatch) });
    } else if (pair.nameMatch) {
      prev.nameMatch = true;
    }
  }

  const pairs = [...dedup.values()].sort((a, b) => {
    const c = precedence[b.confidence] - precedence[a.confidence];
    return c || a.storeId.localeCompare(b.storeId) || a.blockId.localeCompare(b.blockId);
  });
  return {
    pairs,
    ambiguousUnitNos,
    blockCount: (plan?.blocks ?? []).length,
    namedCount: named.filter(([, m]) => !!m?.name).length,
  };
}

// 间距比一致性：若同一相似变换成立，任意两对锚点的 |Δplan| / |Δstore| 应基本相同。
export function pairwiseRatios(pairs) {
  const ratios = [];
  for (let i = 0; i < pairs.length; i++) {
    for (let j = i + 1; j < pairs.length; j++) {
      const ds = distance(pairs[i].storePoint, pairs[j].storePoint);
      if (ds < EPS) continue;
      ratios.push(distance(pairs[i].blockPoint, pairs[j].blockPoint) / ds);
    }
  }
  if (!ratios.length) return { count: 0, min: null, max: null, median: null, spread: null, ratios: [] };
  const sorted = [...ratios].sort((a, b) => a - b);
  const min = sorted[0];
  const max = sorted[sorted.length - 1];
  const median = sorted.length % 2
    ? sorted[(sorted.length - 1) / 2]
    : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
  return {
    count: ratios.length,
    min: round(min, 4),
    max: round(max, 4),
    median: round(median, 4),
    spread: ratios.length >= 2 && median > EPS ? round((max - min) / median, 4) : null,
    ratios: ratios.map((v) => round(v, 4)),
  };
}

function fitOnce(pairs, reflect) {
  const a = pairs.map((p) => (reflect ? [p.storePoint[0], -p.storePoint[1]] : p.storePoint));
  const b = pairs.map((p) => p.blockPoint);
  const ma = [mean(a.map((p) => p[0])), mean(a.map((p) => p[1]))];
  const mb = [mean(b.map((p) => p[0])), mean(b.map((p) => p[1]))];
  let dot = 0;
  let cross = 0;
  let den = 0;
  for (let i = 0; i < a.length; i++) {
    const dx = a[i][0] - ma[0];
    const dy = a[i][1] - ma[1];
    dot += dx * (b[i][0] - mb[0]) + dy * (b[i][1] - mb[1]);
    cross += dx * (b[i][1] - mb[1]) - dy * (b[i][0] - mb[0]);
    den += dx * dx + dy * dy;
  }
  if (den < EPS) return { ok: false, reason: 'anchors_coincident' };
  const c = [dot / den, cross / den];
  const scale = Math.hypot(c[0], c[1]);
  const rotationDeg = (Math.atan2(c[1], c[0]) * 180) / Math.PI;
  const tx = mb[0] - (c[0] * ma[0] - c[1] * ma[1]);
  const ty = mb[1] - (c[0] * ma[1] + c[1] * ma[0]);
  const residuals = pairs.map((p, i) => {
    const predicted = [
      c[0] * a[i][0] - c[1] * a[i][1] + tx,
      c[0] * a[i][1] + c[1] * a[i][0] + ty,
    ];
    return {
      storeId: p.storeId,
      blockId: p.blockId,
      predicted: predicted.map((v) => round(v)),
      actual: p.blockPoint.map((v) => round(v)),
      error: round(distance(predicted, p.blockPoint)),
    };
  });
  const rms = Math.sqrt(residuals.reduce((s, r) => s + r.error * r.error, 0) / residuals.length);
  return {
    ok: true,
    reflect,
    scale: round(scale, 6),
    rotationDeg: round(rotationDeg),
    translate: [round(tx), round(ty)],
    residuals,
    rms: round(rms),
    maxResidual: round(Math.max(...residuals.map((r) => r.error))),
  };
}

// 相似变换 b = s·R·a + t；a 用 (store.x, store.z)，b 用 plan.centroid（SVG y 向下）。
// 导航口径禁止镜像（allowReflection=false）；诊断可看镜像是否更好，但永远标 unusable。
export function fitSimilarity(pairs, { allowReflection = false } = {}) {
  if (!Array.isArray(pairs) || pairs.length < 2) {
    return { ok: false, reason: 'need_at_least_2_anchors' };
  }
  const normal = fitOnce(pairs, false);
  if (!allowReflection || !normal.ok) return normal;
  const mirrored = fitOnce(pairs, true);
  if (mirrored.ok && mirrored.rms < normal.rms) return mirrored;
  return normal;
}

export function registerFloor({ floor, plan, names, stores }) {
  const collected = collectCandidates({ plan, names, stores });
  const { pairs, ambiguousUnitNos, blockCount, namedCount } = collected;
  const confident = pairs.filter((p) => p.confidence === 'confident');
  const candidates = pairs.filter((p) => p.confidence === 'candidate');
  const namePairs = pairs.filter((p) => p.nameMatch || p.confidence === 'confident');
  const confidentRatios = pairwiseRatios(confident);
  const diagnosticRatios = pairwiseRatios(namePairs);

  let status = 'ok';
  let blocker = null;
  let transform = null;
  let navigable = [];

  if (!names) {
    status = 'no_names';
    blocker = 'names.json 不存在，无法给方块找名字';
  } else if (confident.length < MIN_CONFIDENT_ANCHORS) {
    status = 'insufficient_anchors';
    blocker = `可信硬锚点 ${confident.length}/${MIN_CONFIDENT_ANCHORS}，不足拟合`;
  } else if (confidentRatios.spread != null && confidentRatios.spread > MAX_PAIRWISE_RATIO_SPREAD) {
    status = 'inconsistent_geometry';
    blocker = `间距比离散度 ${confidentRatios.spread} > ${MAX_PAIRWISE_RATIO_SPREAD}`;
  } else {
    transform = fitSimilarity(confident, { allowReflection: false });
    if (!transform.ok) {
      status = 'inconsistent_geometry';
      blocker = `拟合失败：${transform.reason}`;
      transform = null;
    } else if (transform.rms > MAX_RMS_METERS) {
      status = 'inconsistent_geometry';
      blocker = `残差 RMS ${transform.rms}m > ${MAX_RMS_METERS}m`;
    } else {
      navigable = confident.map((p) => ({
        storeId: p.storeId,
        blockId: p.blockId,
        unitNo: p.unitNo,
        storePoint: p.storePoint.map((v) => round(v)),
        blockPoint: p.blockPoint.map((v) => round(v)),
      }));
    }
  }

  // 两对点可以唯一确定相似变换但残差恒为 0，不能拿来「证明」一致；诊断至少 3 对。
  const diagnosticFit = namePairs.length >= 3
    ? fitSimilarity(namePairs, { allowReflection: true })
    : { ok: false, reason: 'need_at_least_3_pairs_for_diagnostic' };
  return {
    floor,
    status,
    blocker,
    counts: { blockCount, namedCount, pairCount: pairs.length, confident: confident.length, candidate: candidates.length },
    confidentPairs: confident,
    candidatePairs: candidates,
    confidentRatios,
    diagnostic: {
      pairs: namePairs,
      ratios: diagnosticRatios,
      fit: diagnosticFit,
      usable: false,
      note: '仅用于说明误差量级；名字匹配没有铺位号硬键，禁止用于导览',
    },
    transform,
    navigable,
    ambiguousUnitNos,
  };
}

function loadJson(file) {
  if (!existsSync(file)) return null;
  return JSON.parse(readFileSync(file, 'utf8'));
}

export function buildReport(rootDir = process.cwd()) {
  const storesData = loadJson(join(rootDir, 'data', 'stores.json'));
  if (!storesData) throw new Error('data/stores.json 不存在');
  const stores = storesData.stores ?? [];
  const floors = {};
  for (const f of FLOORS) {
    const plan = loadJson(join(rootDir, 'data', 'plans', f, 'plan.json'));
    if (!plan) continue;
    const names = loadJson(join(rootDir, 'data', 'plans', f, 'names.json'));
    floors[f] = registerFloor({
      floor: f,
      plan,
      names,
      stores: stores.filter((s) => s.floor === f),
    });
  }
  const list = Object.values(floors);
  return {
    generatedAt: new Date().toISOString(),
    rules: {
      hardKey: 'unitNo',
      minConfidentAnchors: MIN_CONFIDENT_ANCHORS,
      maxRmsMeters: MAX_RMS_METERS,
      maxPairwiseRatioSpread: MAX_PAIRWISE_RATIO_SPREAD,
      reflectionAllowedForNavigation: false,
    },
    summary: {
      floorsWithPlan: list.length,
      floorsReady: list.filter((f) => f.status === 'ok').length,
      confidentAnchors: list.reduce((s, f) => s + f.counts.confident, 0),
      navigableStores: list.reduce((s, f) => s + f.navigable.length, 0),
    },
    floors,
  };
}

export function formatMarkdown(report) {
  const lines = [
    '# 新平面 ↔ 点位对应报告（#147 第 1 步）',
    '',
    `- 生成时间：${report.generatedAt}`,
    `- 硬键：${report.rules.hardKey}；每层至少 ${report.rules.minConfidentAnchors} 个唯一硬锚点`,
    `- 判据：间距比离散度 ≤ ${report.rules.maxPairwiseRatioSpread}，RMS ≤ ${report.rules.maxRmsMeters}m，禁止镜像`,
    `- 汇总：${report.summary.floorsReady}/${report.summary.floorsWithPlan} 层可落位；硬锚点 ${report.summary.confidentAnchors} 个；可导览点位 ${report.summary.navigableStores} 个`,
    '',
    '| 楼层 | 状态 | 硬锚点 | 可导览 | 阻塞原因 |',
    '| --- | --- | ---: | ---: | --- |',
  ];
  for (const [floor, f] of Object.entries(report.floors)) {
    lines.push(`| ${floor} | ${f.status} | ${f.counts.confident} | ${f.navigable.length} | ${f.blocker ?? '—'} |`);
  }
  lines.push('', '## 候选对明细', '');
  for (const [floor, f] of Object.entries(report.floors)) {
    lines.push(`### ${floor}`, '');
    if (!f.counts.pairCount) {
      lines.push('无可匹配候选。', '');
      continue;
    }
    lines.push('| 点位 | 方块 | 铺位号 | 置信 | 依据 |');
    lines.push('| --- | --- | --- | --- | --- |');
    const seen = new Set();
    for (const p of [...f.confidentPairs, ...f.candidatePairs, ...f.diagnostic.pairs]) {
      const key = `${p.storeId}|${p.blockId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      lines.push(`| ${p.storeId} | ${p.blockId} | ${p.unitNo ?? '—'} | ${p.confidence} | ${p.reason} |`);
    }
    lines.push('');
    if (f.diagnostic.pairs.length >= 2) {
      const r = f.diagnostic.ratios;
      lines.push(`- 诊断间距比：${r.ratios.join(' / ')}（离散度 ${r.spread ?? '—'}）`);
      if (f.diagnostic.fit.ok) {
        lines.push(`- 诊断拟合：尺度 ${f.diagnostic.fit.scale}、旋转 ${f.diagnostic.fit.rotationDeg}°、RMS ${f.diagnostic.fit.rms}m${f.diagnostic.fit.reflect ? '（镜像）' : ''}；**不可用于导览**`);
      }
      lines.push('');
    }
  }
  lines.push('## 结论', '');
  if (report.summary.navigableStores === 0) {
    lines.push('当前没有任何点位可以可信落到新平面上。不得接第一人称导览、点店跳转或入口进入；需先补铺位号硬键或实测锚点。');
  } else {
    lines.push(`仅 ${report.summary.navigableStores} 个点位进入可导览清单，其余保持「数据待补」。`);
  }
  lines.push('');
  return lines.join('\n');
}

function parseArgs(argv) {
  const o = { root: process.cwd(), out: null, json: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--root') o.root = resolve(argv[++i]);
    else if (argv[i] === '--out') o.out = resolve(argv[++i]);
    else if (argv[i] === '--json') o.json = true;
    else if (argv[i] === '--help') {
      console.log('用法：node scripts/register-plans.mjs [--root <目录>] [--out <目录>] [--json]');
      process.exit(0);
    } else {
      console.error(`未知参数：${argv[i]}`);
      process.exit(2);
    }
  }
  return o;
}

function main() {
  const opt = parseArgs(process.argv.slice(2));
  const report = buildReport(opt.root);
  if (opt.out) {
    mkdirSync(opt.out, { recursive: true });
    writeFileSync(join(opt.out, 'registration-report.json'), `${JSON.stringify(report, null, 2)}\n`);
    writeFileSync(join(opt.out, 'registration-report.md'), formatMarkdown(report));
    console.log(`→ ${opt.out}/registration-report.json`);
    console.log(`→ ${opt.out}/registration-report.md`);
  }
  if (opt.json) console.log(JSON.stringify(report, null, 2));
  else console.log(formatMarkdown(report));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
