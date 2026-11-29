// 楼层布局预览：把 floorLayouts.js 的数据渲染成 SVG，供人工确认「拓扑对不对」。
// 用法：node scripts/preview-floor-layout.mjs [f8]  → 输出 /tmp/layout-<floor>.svg
import { writeFileSync } from 'node:fs';
import { FLOOR_LAYOUTS } from '../src/floorLayouts.js';

const want = process.argv[2] || 'f8';
const L = FLOOR_LAYOUTS[want];
if (!L) { console.error('没有该层：', want); process.exit(1); }

const S = 13;                 // px per meter
const PAD = 40;
const xs = L.outline.map(p => p[0]);
const zs = L.outline.map(p => p[1]);
const minX = Math.min(...xs), maxX = Math.max(...xs);
const minZ = Math.min(...zs), maxZ = Math.max(...zs);
const W = Math.ceil((maxX - minX) * S + PAD * 2);
const H = Math.ceil((maxZ - minZ) * S + PAD * 2);
const tx = (x) => PAD + (x - minX) * S;
const tz = (z) => PAD + (z - minZ) * S;

const poly = (pts) => pts.map(([x, z]) => `${tx(x).toFixed(1)},${tz(z).toFixed(1)}`).join(' ');

const esc = (s) => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

const parts = [];
parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="-apple-system,'Noto Sans CJK SC','Source Han Sans SC',sans-serif">`);
parts.push(`<rect width="100%" height="100%" fill="#ffffff"/>`);
parts.push(`<text x="${PAD}" y="26" font-size="16" font-weight="600" fill="#222">${esc(L.name)} — 布局判读预览</text>`);
parts.push(`<text x="${PAD}" y="44" font-size="11" fill="#666">来源：${esc(L.source)}｜比例 ${S}px/m｜原点=中庭中心</text>`);

// 外轮廓
parts.push(`<polygon points="${poly(L.outline)}" fill="#eef2f7" stroke="#5f6b7a" stroke-width="2"/>`);

// 中庭
if (L.atrium.cx !== undefined) {
  const a = L.atrium;
  parts.push(`<ellipse cx="${tx(a.cx)}" cy="${tz(a.cz)}" rx="${a.rx * S}" ry="${a.rz * S}" fill="#ffffff" stroke="#94a3b8" stroke-width="1.5" stroke-dasharray="6 4"/>`);
  parts.push(`<text x="${tx(a.cx)}" y="${tz(a.cz) + 4}" font-size="11" fill="#94a3b8" text-anchor="middle">中庭</text>`);
} else {
  parts.push(`<polygon points="${poly(L.atrium)}" fill="#ffffff" stroke="#94a3b8" stroke-width="1.5" stroke-dasharray="6 4"/>`);
}

// 垂直交通
for (const v of L.verticals) {
  const color = v.type === 'escalator' ? '#0ea5e9' : v.type === 'elevator' ? '#8b5cf6' : '#f59e0b';
  const w = v.type === 'elevator' ? 12 : 10;
  parts.push(`<rect x="${tx(v.x) - w / 2}" y="${tz(v.z) - w / 2}" width="${w}" height="${w}" rx="2" fill="${color}" opacity="0.85"/>`);
  if (v.label) parts.push(`<text x="${tx(v.x)}" y="${tz(v.z) - w / 2 - 3}" font-size="8" fill="${color}" text-anchor="middle">${esc(v.label)}</text>`);
}

// 店铺
for (const s of L.shops) {
  const w = s.w * S, d = s.d * S;
  const x = tx(s.x) - w / 2, y = tz(s.z) - d / 2;
  parts.push(`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${d.toFixed(1)}" fill="#dbeafe" stroke="#3b82f6" stroke-width="1"/>`);
  const lines = [];
  if (s.name.length > 5) { lines.push(s.name.slice(0, Math.ceil(s.name.length / 2))); lines.push(s.name.slice(Math.ceil(s.name.length / 2))); }
  else lines.push(s.name);
  const startY = tz(s.z) - (lines.length - 1) * 5 + 1;
  lines.forEach((ln, i) => parts.push(`<text x="${tx(s.x)}" y="${startY + i * 10}" font-size="8.5" fill="#1e3a8a" text-anchor="middle">${esc(ln)}</text>`));
  if (s.unit) parts.push(`<text x="${tx(s.x)}" y="${y + d + 9}" font-size="7" fill="#64748b" text-anchor="middle">${esc(s.unit)}</text>`);
}

// 指北 + 比例尺
parts.push(`<text x="${W - 30}" y="30" font-size="12" fill="#475569" text-anchor="middle">北↑</text>`);
const barX = PAD, barY = H - 14;
parts.push(`<line x1="${barX}" y1="${barY}" x2="${barX + 10 * S}" y2="${barY}" stroke="#475569" stroke-width="2"/>`);
parts.push(`<text x="${barX + 5 * S}" y="${barY - 4}" font-size="10" fill="#475569" text-anchor="middle">10 m</text>`);

if (L.note) parts.push(`<text x="${PAD}" y="${H - 30}" font-size="10" fill="#b45309">备注：${esc(L.note)}</text>`);

parts.push('</svg>');
const out = `/tmp/layout-${want}.svg`;
writeFileSync(out, parts.join('\n'), 'utf8');
console.log('已输出', out, `(${W}x${H})`);
console.log(`轮廓 ${L.outline.length} 点｜中庭 ${L.atrium ? '有' : '无'}｜垂直交通 ${L.verticals.length} 处｜店铺 ${L.shops.length} 家`);
