#!/usr/bin/env node
// 生成 backup/MANIFEST.tsv：全仓库逐文件清单（路径 / git blob sha / 字节数）
//
// 为什么用 git blob sha 而不是 sha256：
//   1. git 原生校验，恢复后 `git hash-object <path>` 一行就能比，不需要额外工具；
//   2. 与 docs/BACKUP_RESTORE.md §二 的锚点表同一套口径，避免两套哈希互相打架；
//   3. blob sha 由内容决定（sha1("blob <len>\0"+content)），换行/编码差异也会被发现。
//
// 用法：
//   node backup/gen-manifest.mjs            # 用 HEAD
//   node backup/gen-manifest.mjs main       # 用指定 ref
//   node backup/gen-manifest.mjs <sha> > backup/MANIFEST.tsv
//
// 依赖：本地 git 仓库（CI checkout 即满足）；不需要 token、不联网。

import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const ref = process.argv[2] || 'HEAD';

let raw;
try {
  // -r 递归 / -l 带字节数；输出：<mode> blob <sha> <size>\t<path>
  raw = execFileSync('git', ['ls-tree', '-r', '-l', ref], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
} catch (e) {
  console.error(`[FATAL] git ls-tree ${ref} 失败：${e.message}`);
  console.error('        确认当前目录在 git 仓库内，且该 ref 的对象已存在（浅克隆需先 fetch）。');
  process.exit(1);
}

const rows = [];
let totalBytes = 0;

for (const line of raw.split('\n')) {
  if (!line.trim()) continue;
  const tab = line.indexOf('\t');
  if (tab < 0) continue;
  const meta = line.slice(0, tab).trim().split(/\s+/);
  const path = line.slice(tab + 1);
  // meta = [mode, type, sha, size]
  if (meta[1] !== 'blob') continue; // 跳过 submodule / tree
  const [, , sha, sizeStr] = meta;
  const size = sizeStr === '-' ? 0 : Number(sizeStr);
  totalBytes += size;
  rows.push([path, sha, size]);
}

rows.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));

const header = [
  `# MANIFEST — 正弘城 3D 导览 全仓库文件清单`,
  `# ref: ${ref}`,
  `# files: ${rows.length}`,
  `# total_bytes: ${totalBytes}`,
  `# 校验方式: git hash-object <path> 应等于第 2 列`,
  `# 重新生成: node backup/gen-manifest.mjs <ref> > backup/MANIFEST.tsv`,
  `path\tblob_sha\tbytes`,
].join('\n');

const body = rows.map((r) => r.join('\t')).join('\n');
const out = `${header}\n${body}\n`;

if (process.stdout.isTTY) {
  writeFileSync('backup/MANIFEST.tsv', out);
  console.error(`[OK] 写入 backup/MANIFEST.tsv：${rows.length} 个文件，${(totalBytes / 1048576).toFixed(1)} MiB`);
} else {
  process.stdout.write(out);
}
