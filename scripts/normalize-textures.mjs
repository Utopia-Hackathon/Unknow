#!/usr/bin/env node
// 门头贴图批量归一（#118 第 6 项 / D008 §2）。
//
// 为什么单独一步：field-1129/ 是**现场原始证据**，1200×900 直转，体量 43–148KB、影调各异；
// 直接拿来铺门头，视觉上是「拼贴」而不是一条商业街。D008 要求统一 512×384 + 亮度/对比度
// 归一 + 轻微降饱和，但**不能原地重编码**——docs/evidence 与 field-collection-log.json
// 里的 photoSha256 记录的是原始 webp 的哈希，改原图就把 B 的证据链打断了。
//
// 所以本脚本只「读原图、写新目录」：
//   public/assets/zhenghongcheng/<原目录>/xxx.webp  →  storefront-normalized/<id>.webp
// 原图一个字节都不动；manifest 的 file 仍指原图（与 field-collection-log 逐字一致），
// 场景加载的 normFile 指这里生成的归一幅，来源仍可追。
//
// 用法：
//   node scripts/normalize-textures.mjs              # 按 manifest 全量生成
//   node scripts/normalize-textures.mjs --check      # 只检查产物尺寸/体积，不写文件
//   node scripts/normalize-textures.mjs --id s01     # 只做一个槽位（调试）

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { TEXTURES } from '../src/textureManifest.js';

export const OUT_DIR = 'public/assets/zhenghongcheng/storefront-normalized';
export const TARGET_W = 512;
export const TARGET_H = 384;
const QUALITY = 82;

const ASSET_ROOT = resolve(process.cwd(), 'public/assets/zhenghongcheng');

function magick(args) {
  // ImageMagick 7 同时提供 magick / convert；优先 magick，缺了退回 convert（6.x）。
  try {
    execFileSync('magick', args, { stdio: 'pipe' });
  } catch (err) {
    if (err.code === 'ENOENT') execFileSync('convert', args, { stdio: 'pipe' });
    else throw err;
  }
}

/** 取原图路径（manifest.file）。 */
export function sourcePath(entry) {
  return resolve(ASSET_ROOT, entry.file);
}

/** 归一化命令：等比放大到铺满 4:3 → 取中段 → 归一亮度/对比度 → 降饱和到 96% → webp。 */
export function normalizeArgs(src, dst) {
  return [
    src,
    '-resize', `${TARGET_W}x${TARGET_H}^`,
    '-gravity', 'center',
    '-extent', `${TARGET_W}x${TARGET_H}`,
    '-normalize',
    '-modulate', '100,96',
    '-quality', String(QUALITY),
    '-define', 'webp:method=6',
    dst,
  ];
}

function probe(file) {
  if (!existsSync(file)) return null;
  const size = statSync(file).size;
  let dims = null;
  try {
    dims = execFileSync('identify', ['-format', '%wx%h', file], { encoding: 'utf8' }).trim();
  } catch { /* 没有 identify 就只报体积 */ }
  return { size, dims };
}

function main() {
  const argv = process.argv.slice(2);
  const checkOnly = argv.includes('--check');
  const idIdx = argv.indexOf('--id');
  const onlyId = idIdx >= 0 ? argv[idIdx + 1] : null;

  if (!checkOnly) mkdirSync(resolve(process.cwd(), OUT_DIR), { recursive: true });

  const rows = [];
  for (const [id, entry] of Object.entries(TEXTURES)) {
    if (onlyId && id !== onlyId) continue;
    if (!entry.file) { rows.push({ id, status: 'sign' }); continue; }
    const src = sourcePath(entry);
    // 原始证据缺失 = 该槽位合法留空（如 s04 已关店、无门头），不是本脚本的失败。
    if (!existsSync(src)) { rows.push({ id, status: 'sign', file: entry.file }); continue; }
    const dst = resolve(process.cwd(), OUT_DIR, `${id}.webp`);
    if (!checkOnly) {
      mkdirSync(dirname(dst), { recursive: true });
      magick(normalizeArgs(src, dst));
    }
    const out = probe(dst);
    const okSize = out?.dims === `${TARGET_W}x${TARGET_H}`;
    rows.push({ id, status: okSize ? 'ok' : 'bad', dims: out?.dims || null, bytes: out?.size || 0 });
  }

  let bad = 0;
  for (const r of rows) {
    const mark = r.status === 'ok' ? '✓' : r.status === 'sign' ? '–' : '✗';
    if (r.status !== 'ok' && r.status !== 'sign') bad += 1;
    console.log(`${mark} ${r.id}  ${r.status.padEnd(8)} ${r.dims || '—'} ${r.bytes ? `${(r.bytes / 1024).toFixed(1)}KB` : ''}`);
  }
  const done = rows.filter((r) => r.status === 'ok').length;
  console.log(`\n归一完成 ${done}/${rows.length}｜输出 ${OUT_DIR}｜目标 ${TARGET_W}×${TARGET_H}`);
  if (bad) process.exit(1);
}

// 直接跑才执行（被单测 import 时不跑）
if (process.argv[1] && process.argv[1].endsWith('normalize-textures.mjs')) main();
