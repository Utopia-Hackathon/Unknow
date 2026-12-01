#!/usr/bin/env node
// 平面 SVG → 结构化 plan.json（两图制重建管线的第一步，2026-11-30，C）
//
// 用户新计划（D015）：每层两张图——① 平面 SVG（只有地块方块，无文字）给 AI 建模用；
// ② 店铺图给每个方块找名字。本脚本只吃 ①，产出几何；名字由 names.json（配店铺图）填。
//
// SVG 格式约定（与 raster-to-svg 描摹产物一致，样例 data/plans/f1/plan.svg）：
//   <svg viewBox="0 0 W H">
//     <g fill="#fdfdfd"> 空场/画外留白（忽略，不建模）44 块
//     <g fill="#dad3fb"> 地块 A（样例里 28 块）
//     <g fill="#e8e9ee"> 地块 B（样例里 59 块）
//   </svg>
//   path 只用 M/L/Z（描摹输出已折线化）；多子路径 = 外轮廓 + 洞。
//
// 用法：
//   node scripts/plan-svg.mjs <plan.svg> [--floor f1] [--out data/plans/f1/plan.json]
//        [--scale 12.8]            # px/m，换算成米（不给就只出 px 坐标）
//        [--names]                 # 顺带生成 names.json 模板（每个方块一行，等店铺图填名）
//        [--indexed]               # 顺带生成 plan-indexed.svg（地块上标 id，命名工作台用）
//        [--check]                 # 只校验已有 plan.json，不解析
//
// 零依赖：Node 内置 fs。解析确定性，谁跑结果都一样。

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join, basename } from 'node:path';

const CLASS_DEFAULT = {
  '#fdfdfd': 'void',   // 画外留白 + 内部空场（走廊/广场），不建模
  '#dad3fb': 'unit',   // 地块 A
  '#e8e9ee': 'unit',   // 地块 B
};

function parseArgs(argv) {
  const o = { svg: null, floor: null, out: null, scale: null, names: false, indexed: false, check: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--floor') o.floor = argv[++i];
    else if (a === '--out') o.out = argv[++i];
    else if (a === '--scale') o.scale = Number(argv[++i]);
    else if (a === '--names') o.names = true;
    else if (a === '--indexed') o.indexed = true;
    else if (a === '--check') o.check = true;
    else if (a === '--strict-names') o.strictNames = true;
    else if (a === '--help' || a === '-h') {
      console.log('用法: node scripts/plan-svg.mjs <plan.svg> [--floor f1] [--out <plan.json>] [--scale px/m] [--names] [--indexed] [--check]');
      process.exit(0);
    } else if (!a.startsWith('--') && !o.svg) o.svg = a;
    else { console.error('未知参数：', a); process.exit(1); }
  }
  return o;
}

// —— 路径解析：M/L/Z（描摹产物就是折线）；其它命令按顶点近似并告警 ——
function parsePath(d) {
  const subpaths = [];
  let cur = null;
  const warned = new Set();
  const tokens = d.match(/[MmLlHhVvZzCcSsQqTtAa]|-?\d*\.?\d+(?:e[-+]?\d+)?/g) || [];
  let i = 0;
  let cx = 0;
  let cy = 0;
  while (i < tokens.length) {
    const t = tokens[i];
    if (/[A-Za-z]/.test(t)) {
      if (t === 'M' || t === 'm') {
        const x = Number(tokens[i + 1]);
        const y = Number(tokens[i + 2]);
        i += 3;
        if (t === 'm') { cx += x; cy += y; } else { cx = x; cy = y; }
        cur = [[cx, cy]];
        subpaths.push(cur);
      } else if (t === 'L' || t === 'l') {
        const x = Number(tokens[i + 1]);
        const y = Number(tokens[i + 2]);
        i += 3;
        if (t === 'l') { cx += x; cy += y; } else { cx = x; cy = y; }
        cur.push([cx, cy]);
      } else if (t === 'Z' || t === 'z') {
        i += 1;
        if (cur && cur.length && (cur[0][0] !== cx || cur[0][1] !== cy)) {
          // 闭合点与起点重合由消费方（多边形）隐含处理，不重复塞点
        }
      } else {
        // 折线化输出不该出现曲线命令；退化处理：把控制点当顶点，保证不丢块
        if (!warned.has(t)) { warned.add(t); console.warn(`[warn] path 含曲线命令 ${t}，按顶点近似处理`); }
        i += 1;
      }
    } else {
      // 数字跟在无命令处（隐式重复上一命令，SVG 允许）：按 L 处理
      const x = Number(tokens[i]);
      const y = Number(tokens[i + 1]);
      i += 2;
      cx = x; cy = y;
      if (cur) cur.push([cx, cy]);
    }
  }
  return subpaths.filter((p) => p.length >= 3);
}

function shoelace(pts) {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    a += pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
  }
  return a / 2;
}

function bbox(pts) {
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

function centroid(pts) {
  const n = pts.length;
  return [
    pts.reduce((s, p) => s + p[0], 0) / n,
    pts.reduce((s, p) => s + p[1], 0) / n,
  ];
}

function parseSvg(text) {
  const vb = (text.match(/viewBox="([\d.\s-]+)"/) || [])[1];
  const [vx, vy, vw, vh] = (vb || '0 0 0 0').trim().split(/\s+/).map(Number);
  const groups = [];
  const gRe = /<g([^>]*)>([\s\S]*?)<\/g>/g;
  let m;
  while ((m = gRe.exec(text))) {
    const attrs = m[1];
    const body = m[2];
    const fill = (attrs.match(/fill="([^"]+)"/) || [])[1] || null;
    const paths = [...body.matchAll(/<path[^>]*\sd="([^"]+)"/g)].map((pm) => pm[1]);
    if (paths.length) groups.push({ fill, paths });
  }
  return { viewBox: { x: vx, y: vy, w: vw, h: vh }, groups };
}

function touchesBorder(pts, viewBox, tol = 2) {
  return pts.some(([x, y]) => (
    x <= viewBox.x + tol || y <= viewBox.y + tol
    || x >= viewBox.x + viewBox.w - tol || y >= viewBox.y + viewBox.h - tol
  ));
}

function buildPlan(svgText, { floor, scale }) {
  const { viewBox, groups } = parseSvg(svgText);
  // 换算：scale 给了就把 px 除成米（y 仍向下，原点=画布左上；建模时再转）。
  // 只允许经过 toM 一次——历史上 conv 与 convR 各除过一次，出过 /scale² 的错。
  const toM = (v) => (scale ? Math.round((v / scale) * 1000) / 1000 : Math.round(v * 10) / 10);
  const mapM = (p) => [toM(p[0]), toM(p[1])];
  const blocks = [];
  const outside = [];
  let n = 0; // unit 编号
  let w = 0; // void 编号
  for (const g of groups) {
    const kind = CLASS_DEFAULT[(g.fill || '').toLowerCase()] || 'unit';
    for (const d of g.paths) {
      const subs = parsePath(d);
      if (!subs.length) continue;
      // 最大的子路径当外轮廓，其余当洞（描摹产物：外轮廓面积最大）
      subs.sort((a, b) => Math.abs(shoelace(b)) - Math.abs(shoelace(a)));
      const outer = subs[0];
      const holes = subs.slice(1);
      // 白色分两种：触到画布边 = 画外（不建模）；完全在画内 = 内部空场（走廊/中庭，铺楼板）
      if (kind === 'void') {
        if (touchesBorder(outer, viewBox)) { outside.push(outer); continue; }
        w += 1;
        const id = `w${String(w).padStart(3, '0')}`;
        const bb = bbox(outer);
        const c = centroid(outer);
        blocks.push({
          id,
          kind: 'void',
          fill: g.fill,
          areaPx: Math.round(Math.abs(shoelace(outer)) * 10) / 10,
          bbox: { x0: toM(bb.x0), y0: toM(bb.y0), x1: toM(bb.x1), y1: toM(bb.y1) },
          centroid: mapM(c),
          outer: outer.map(mapM),
          holes: holes.map((h) => h.map(mapM)),
        });
        continue;
      }
      n += 1;
      const id = `b${String(n).padStart(3, '0')}`;
      const area = Math.abs(shoelace(outer)) - holes.reduce((s, h) => s + Math.abs(shoelace(h)), 0);
      const bb = bbox(outer);
      const c = centroid(outer);
      blocks.push({
        id,
        kind,
        fill: g.fill,
        areaPx: Math.round(area * 10) / 10,
        bbox: { x0: toM(bb.x0), y0: toM(bb.y0), x1: toM(bb.x1), y1: toM(bb.y1) },
        centroid: mapM(c),
        outer: outer.map(mapM),
        holes: holes.map((h) => h.map(mapM)),
      });
    }
  }
  const plan = {
    floor,
    source: 'svg-plan',
    generatedAt: new Date().toISOString(),
    viewBox: scale
      ? { x: toM(viewBox.x), y: toM(viewBox.y), w: toM(viewBox.w), h: toM(viewBox.h) }
      : viewBox,
    coordinate: scale ? 'meters' : 'svg-px',
    scale: scale || null, // px per meter
    note: scale
      ? `坐标单位=米（SVG像素/${scale}）；y 向下、原点=画布左上（SVG 口径），建模时再转 y-up`
      : '坐标=SVG 像素（未标定）；建模前需标定 scale（px/m）',
    outsideCount: outside.length,
    blocks,
  };
  return plan;
}

function writeNamesTemplate(plan, file) {
  const names = {
    floor: plan.floor,
    note: '每个方块一行：name=店铺名（对着 shops/ 里的店铺图填）、photo=相对路径、kind=shop|core|corridor|void|unknown、note=备注。填完跑 node scripts/plan-svg.mjs --check 校验。',
    blocks: {},
  };
  for (const b of plan.blocks) {
    names.blocks[b.id] = { name: null, photo: null, kind: 'unknown', note: '' };
  }
  writeFileSync(file, JSON.stringify(names, null, 2));
  console.log(`命名模板 → ${file}（${plan.blocks.length} 行）`);
}

function writeIndexedSvg(plan, file) {
  const { viewBox } = plan;
  // 字号随图幅走：坐标可能是米（58.5 宽）也可能是 px（1000 宽），写死 11 会在米制下糊满全图
  // 字号随图幅走：下限也用图幅的比例，不能写死像素值（米制图幅 58.5 宽会被 6 撑爆）
  const fs = Math.max(viewBox.w / 220, Math.round((viewBox.w / 70) * 100) / 100);
  const parts = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${viewBox.w}" height="${viewBox.h}" viewBox="0 0 ${viewBox.w} ${viewBox.h}" font-family="sans-serif">`);
  parts.push(`<rect width="100%" height="100%" fill="#fdfdfd"/>`);
  for (const b of plan.blocks) {
    const pts = b.outer.map(([x, y]) => `${x},${y}`).join(' ');
    const fill = b.kind === 'void' ? '#ffffff' : b.fill;
    parts.push(`<polygon points="${pts}" fill="${fill}" stroke="#334" stroke-width="1"/>`);
    for (const h of b.holes) {
      parts.push(`<polygon points="${h.map(([x, y]) => `${x},${y}`).join(' ')}" fill="#fdfdfd" stroke="#334" stroke-width="0.5"/>`);
    }
    const [cx, cy] = b.centroid;
    parts.push(`<text x="${cx}" y="${cy}" font-size="${fs}" text-anchor="middle" fill="#111">${b.id}</text>`);
  }
  parts.push('</svg>');
  writeFileSync(file, parts.join('\n'));
  console.log(`编号图 → ${file}`);
}

function checkPlan(planFile, { strictNames = false } = {}) {
  const plan = JSON.parse(readFileSync(planFile, 'utf8'));
  const problems = [];
  const warns = [];
  const ids = new Set();
  for (const b of plan.blocks) {
    if (ids.has(b.id)) problems.push(`id 重复：${b.id}`);
    ids.add(b.id);
    if (!b.outer || b.outer.length < 3) problems.push(`${b.id} 外轮廓点数 < 3`);
    if (!(b.areaPx > 0)) problems.push(`${b.id} 面积 ${b.areaPx} 非正`);
    if (b.centroid.some((v) => !Number.isFinite(v))) problems.push(`${b.id} 质心非数`);
  }
  const namesFile = join(dirname(planFile), 'names.json');
  if (existsSync(namesFile)) {
    const names = JSON.parse(readFileSync(namesFile, 'utf8'));
    for (const b of plan.blocks) {
      const row = names.blocks?.[b.id];
      if (!row) { problems.push(`names.json 缺 ${b.id}`); continue; }
      if (!row.name && row.kind !== 'void' && row.kind !== 'corridor') {
        // 收集期允许多个 unknown；重建前用 --strict-names 收紧（未命名不得进场景）
        (strictNames ? problems : warns).push(`${b.id} 未命名（kind=${row.kind}，等店铺图）`);
      }
      if (row.photo && !existsSync(join(dirname(namesFile), row.photo))) {
        problems.push(`${b.id} 的 photo 不存在：${row.photo}`);
      }
    }
  }
  if (warns.length) console.log(`[WARN] 未命名 ${warns.length} 块（重建前须清零）：${warns.slice(0, 5).join('；')}${warns.length > 5 ? ' …' : ''}`);
  if (problems.length) {
    console.error(`[FAIL] ${planFile}：${problems.length} 项`);
    for (const p of problems.slice(0, 30)) console.error('  -', p);
    process.exit(1);
  }
  console.log(`[OK] ${planFile}：${plan.blocks.length} 块结构合规${warns.length ? `，${warns.length} 块待命名` : '，命名齐全'}`);
}

function main() {
  const o = parseArgs(process.argv.slice(2));
  if (o.check) {
    if (!o.svg) { console.error('--check 需要传 plan.json 路径'); process.exit(1); }
    checkPlan(o.svg, { strictNames: o.strictNames });
    return;
  }
  if (!o.svg || !existsSync(o.svg)) { console.error('SVG 不存在：', o.svg); process.exit(1); }
  const floor = o.floor || basename(o.svg).replace(/\.svg$/i, '');
  const out = o.out || join('data', 'plans', floor, 'plan.json');
  const plan = buildPlan(readFileSync(o.svg, 'utf8'), { floor, scale: o.scale });
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(plan, null, 1));

  const byKind = {};
  for (const b of plan.blocks) byKind[b.kind] = (byKind[b.kind] || 0) + 1;
  console.log(`plan.json → ${out}：${plan.blocks.length} 块 ${JSON.stringify(byKind)}｜坐标 ${plan.coordinate}${plan.scale ? ` ${plan.scale}px/m` : ''}`);

  if (o.names) writeNamesTemplate(plan, join(dirname(out), 'names.json'));
  if (o.indexed) writeIndexedSvg(plan, join(dirname(out), 'plan-indexed.svg'));
}

main();
