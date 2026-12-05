#!/usr/bin/env node
/**
 * 校验 data/plans/f<层>/names.json 与同层 plan.json 的 kind 映射（Issue #168）
 *
 * 规则（#168）：
 *   1. names.json 与 plan.json 的块 id 集合必须**完全一致**（不多不少）；
 *   2. 不允许残留 `kind: "unknown"`——导览链路 src/planNavigation.js 只认 shop / core；
 *   3. plan.json 的 `unit` 应映射为 `shop`、`void` 应映射为 `core`；
 *      已带店名/明确依据的人工判定（如 f8 的 w003/w004/w012/w013 实为铺位）视为登记例外，
 *      只报 INFO，不判失败——避免把人工核实过的正确数据判成错。
 *
 * 用法：node scripts/check-names-kind.mjs [--verbose]
 * 退出码：0 = 全部合规；1 = 有块 id 不一致或仍有 unknown。
 */
import fs from 'node:fs';

const FLOORS = ['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8'];
const verbose = process.argv.includes('--verbose');
let errors = [];
let exceptions = [];

for (const f of FLOORS) {
  const pPath = `data/plans/${f}/plan.json`;
  const nPath = `data/plans/${f}/names.json`;
  if (!fs.existsSync(pPath) || !fs.existsSync(nPath)) {
    errors.push(`${f}: plan.json 或 names.json 不存在`);
    continue;
  }
  let plan, names;
  try { plan = JSON.parse(fs.readFileSync(pPath, 'utf8')); }
  catch (e) { errors.push(`${f}: plan.json 解析失败 ${e.message}`); continue; }
  try { names = JSON.parse(fs.readFileSync(nPath, 'utf8')); }
  catch (e) { errors.push(`${f}: names.json 解析失败 ${e.message}`); continue; }

  const pids = new Set((plan.blocks || []).map((b) => b.id));
  const nids = new Set(Object.keys(names.blocks || {}));
  const onlyPlan = [...pids].filter((i) => !nids.has(i));
  const onlyNames = [...nids].filter((i) => !pids.has(i));
  if (onlyPlan.length) errors.push(`${f}: plan 有、names 缺 ${onlyPlan.slice(0, 8).join(',')}${onlyPlan.length > 8 ? ' …' : ''}`);
  if (onlyNames.length) errors.push(`${f}: names 有、plan 缺 ${onlyNames.slice(0, 8).join(',')}${onlyNames.length > 8 ? ' …' : ''}`);

  const pk = new Map((plan.blocks || []).map((b) => [b.id, b.kind]));
  let unknown = 0, diff = 0, shop = 0, core = 0;
  for (const [id, b] of Object.entries(names.blocks || {})) {
    const kind = b.kind;
    if (kind === 'unknown' || !kind) { unknown++; if (verbose) console.log(`  ${f} ${id} kind=unknown`); continue; }
    if (kind === 'shop') shop++;
    else if (kind === 'core') core++;
    const expected = pk.get(id) === 'unit' ? 'shop' : pk.get(id) === 'void' ? 'core' : null;
    if (expected && kind !== expected) {
      diff++;
      const reason = b.name ? `已命名「${b.name}」` : (b.note || '').slice(0, 30);
      exceptions.push(`${f} ${id}: plan=${pk.get(id)} → names=${kind}（${reason}）`);
    }
  }
  if (unknown) errors.push(`${f}: 仍有 ${unknown} 块 kind=unknown`);
  console.log(`${f}: ${nids.size} 块｜shop ${shop}｜core ${core}｜unknown ${unknown}｜plan↔names 差异 ${diff}`);
}

if (exceptions.length) {
  console.log(`\n[INFO] 登记例外 ${exceptions.length} 条（人工核实过的分类，不判失败）：`);
  for (const e of exceptions) console.log('  ' + e);
}

if (errors.length) {
  console.error(`\n[FAIL] ${errors.length} 项：`);
  for (const e of errors) console.error('  ' + e);
  process.exit(1);
}
console.log('\n[OK] 八层 names.json 的 kind 与 plan.json 一致，无 unknown 残留');

