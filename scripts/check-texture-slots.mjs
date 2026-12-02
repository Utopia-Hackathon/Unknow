#!/usr/bin/env node
// 贴图槽位到位率检查（Issue #107 C1 复盘）
//
// 为什么需要它：
//   #84 的缺图保护（vite 扫描 field-1129/ + storefrontUrl 查清单）避免了一堆 404，
//   但也带来一个副作用——**素材没落盘时，一切静默**：
//   build 绿、单测绿、控制台干净，场景里却是 8 个门头全文字招牌。
//   A 在 PR #109 里正是这么发现的：「field-1129 在仓库里是 0 个文件，没有一条报错」。
//
//   本脚本把「到位率」从隐性变成显性、可判定：写了 file 却没文件、又不在已知清单里 → exit 1。
//
// 用法：
//   node scripts/check-texture-slots.mjs          # 报告 + 未知缺失时 exit 1
//   node scripts/check-texture-slots.mjs --json   # 机器可读

import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { TEXTURES } from '../src/textureManifest.js';

const BASE = resolve(process.cwd(), 'public/assets/zhenghongcheng');
const asJson = process.argv.includes('--json');

// 已知合法缺图：这些槽位的交付图不存在是「记录在案的状态」，不是漏了。
// 新增条目必须写清依据，否则就是把缺陷藏进白名单。
const KNOWN_MISSING = {
  s04: '原件为炉小哥（已关店），接替品牌朴饱饱暂无门头素材（PR #109 / #107）',
};

export function scanTextureSlots(base = BASE) {
  const rows = [];
  for (const [id, e] of Object.entries(TEXTURES)) {
    // 到位率看**交付图**（normFile，512×384 归一幅）；file 是原始证据，只用于溯源。
    const file = e.normFile || e.file || null;
    const origin = e.file || null;
    const exists = file ? existsSync(resolve(base, file)) : false;
    let status;
    if (!file) status = 'sign';
    else if (exists) status = 'ok';
    else if (KNOWN_MISSING[id]) status = 'known';
    else status = 'missing';
    // 归一幅在、但原始证据不在 → 证据链断了，单独标出来（不影响到位率，但要可见）。
    const originMissing = !!origin && !existsSync(resolve(base, origin));
    rows.push({ id, file, origin, originMissing, status, note: KNOWN_MISSING[id] || null });
  }
  const total = rows.length;
  const ok = rows.filter((r) => r.status === 'ok').length;
  const sign = rows.filter((r) => r.status === 'sign').length;
  const known = rows.filter((r) => r.status === 'known').length;
  const missing = rows.filter((r) => r.status === 'missing');
  const brokenOrigin = rows.filter((r) => r.originMissing);
  const rate = total ? Math.round((ok / total) * 100) : 0;
  return { rows, total, ok, sign, known, missing, brokenOrigin, rate };
}

function main() {
  const { rows, total, ok, sign, known, missing, brokenOrigin, rate } = scanTextureSlots();
  if (asJson) {
    console.log(JSON.stringify({ total, ok, sign, known, missing: missing.length, brokenOrigin: brokenOrigin.length, rate, rows }, null, 2));
  } else {
    for (const r of rows) {
      const mark = r.status === 'ok' ? '✓' : r.status === 'sign' ? '–' : r.status === 'known' ? '!' : '✗';
      const tail = r.originMissing ? '  原始证据缺失' : '';
      console.log(`${mark} ${r.id}  ${String(r.file || '（文字招牌）').padEnd(38)} ${r.status}${r.note ? `  ${r.note}` : ''}${tail}`);
    }
    console.log(`\n贴图到位：${ok}/${total}（${rate}%）｜文字招牌 ${sign}｜已知缺图 ${known}｜**未知缺失 ${missing.length}**`);
    if (brokenOrigin.length) {
      console.log(`原始证据缺 ${brokenOrigin.length} 条（不影响渲染，但溯源会断）：${brokenOrigin.map((r) => r.id).join('、')}`);
    }
  }
  if (missing.length) {
    console.error('\n[FAIL] 以下槽位写了交付图但文件不存在，且不在已知缺图清单里：');
    for (const m of missing) console.error(`  ${m.id} → ${m.file}`);
    console.error('通常意味着归一幅没生成（node scripts/normalize-textures.mjs），或被"合法留空"的设计掩盖了。');
    console.error('若确属已知缺图，请在脚本 KNOWN_MISSING 里登记依据，不要直接忽略。');
    process.exit(1);
  }
  if (!asJson) console.log('[OK] 无未知缺失');
}

// 被 check-assets.mjs 导入时只导出函数，不执行、不退出；直接运行时才走 main。
import { fileURLToPath } from 'node:url';
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
