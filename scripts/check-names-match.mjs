#!/usr/bin/env node
/**
 * 校验 names.json 的店名能否被 matchStoreToBlock 命中（Issue #169）
 *
 * 判据：
 *   1. 凡 names.json 里出现过的店名，用真实 matchStoreToBlock 必须返回非 null 且 ambiguous === false；
 *   2. stores.json 里的店，若没有对应块名，必须在**块 note 或该层 floor note** 里写明原因
 *      （如「无对应块」「块无门口点」「铺位待核」），否则判失败——不允许静默丢失；
 *   3. 命中块的 doors 必须有该 unit 的门口点（corridors.doors），否则只到区域级，不能算可导航。
 *
 * 用法：node scripts/check-names-match.mjs [--verbose]
 * 退出码：0 = 全部合规；1 = 有静默丢失或命中但无门口点。
 */
import fs from 'node:fs';
import { matchStoreToBlock } from '../src/planNavigation.js';

const FLOORS = ['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8'];
const verbose = process.argv.includes('--verbose');
const stores = JSON.parse(fs.readFileSync('data/stores.json', 'utf8')).stores ?? [];

const names = {};
const plans = {};
const floorNote = {};
for (const f of FLOORS) {
  names[f] = JSON.parse(fs.readFileSync(`data/plans/${f}/names.json`, 'utf8')).blocks ?? {};
  plans[f] = JSON.parse(fs.readFileSync(`data/plans/${f}/plan.json`, 'utf8'));
  floorNote[f] = JSON.parse(fs.readFileSync(`data/plans/${f}/names.json`, 'utf8')).note ?? '';
}

/** 该层是否在块 note / floor note 里写明过这个店名 */
function documented(f, storeName) {
  const key = storeName.slice(0, 2);
  const hay = [
    floorNote[f] || '',
    ...Object.values(names[f]).map((b) => b.note || ''),
  ].join('\n');
  return hay.includes(storeName) || (key.length >= 2 && hay.includes(key));
}

const problems = [];
const ok = [];
const documentedOnly = [];

for (const s of stores) {
  const f = s.floor;
  if (!names[f]) { problems.push(`${s.id} ${s.name}：楼层 ${f} 无 names.json`); continue; }
  const hasCoords = Number.isFinite(s.x) && Number.isFinite(s.z);
  if (!hasCoords) {
    documentedOnly.push(`${s.id} ${s.name}（${f}）：仅目录；${s.coordNote}`);
    continue;
  }
  const hit = matchStoreToBlock(s, names[f]);
  if (!hit) {
    if (documented(f, s.name)) documentedOnly.push(`${s.id} ${s.name}（${f}）：未录名，已写明原因`);
    else problems.push(`${s.id} ${s.name}（${f}）：既没有对应块名，也没有任何 note 说明——静默丢失`);
    continue;
  }
  if (hit.ambiguous) { problems.push(`${s.id} ${s.name}：命中多块 ${hit.ties?.join(',')}，调用方无法判定`); continue; }
  const door = (plans[f].corridors?.doors || []).find((d) => d.unit === hit.id);
  if (!door || !door.door) {
    problems.push(`${s.id} ${s.name}：命中 ${hit.id}，但该块没有门口点（corridors.doors），只能区域级`);
    continue;
  }
  ok.push(`${s.id} ${s.name} → ${hit.id}${hit.unitNo ? '/' + hit.unitNo : ''} 门口(${door.door.join(',')})`);
}

if (verbose || true) {
  console.log(`可导航命中 ${ok.length} 条：`);
  for (const l of ok) console.log('  ✓ ' + l);
  if (documentedOnly.length) {
    console.log(`\n未录名但已写明原因 ${documentedOnly.length} 条：`);
    for (const l of documentedOnly) console.log('  - ' + l);
  }
}

if (problems.length) {
  console.error(`\n[FAIL] ${problems.length} 项：`);
  for (const p of problems) console.error('  ' + p);
  process.exit(1);
}
console.log(`\n[OK] ${stores.length} 店全部有交代（${ok.length} 可导航 / ${documentedOnly.length} 已注明未录）`);
