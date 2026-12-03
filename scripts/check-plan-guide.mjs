#!/usr/bin/env node
// 新页（/）导览 A13-4 探针（#147 第 2 步 · 路 B）。
//
// 与旧页 check-a13-ride.mjs 平行，但验的是新页 plan 坐标自足链路：
//   1. 点「从入口出发」后进入动画，全程 floor='all'（不切层、不传送）；
//   2. 相机 y 单调上升、单帧不跳变（层间连续上行，A13-4 口径）；
//   3. 相机位置逐帧变化（不是卡住；旧页曾出现「7 张同字节」假绿）；
//   4. 到终点后落到目标层 floor ∈ {f6,f7,f8}。
//
// 零依赖：Node 22 fetch + WebSocket（同源 check-fps / check-a13-ride）。
// 用法：
//   npx vite preview --port 4173
//   chromium --headless=new --remote-debugging-port=9444 --no-first-run \
//     --user-data-dir=/tmp/plan-guide-cdp http://127.0.0.1:4173/
//   node scripts/check-plan-guide.mjs --port 9444 --out /tmp/plan-guide
// 退出码：0 通过 / 1 断言失败 / 2 环境未就绪（不算判定）

import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const DEFAULTS = {
  port: 9444,
  url: 'http://127.0.0.1:4173/',
  samples: 26,
  interval: 500,
  out: null,
  json: false,
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function parseArgs(argv) {
  const o = { ...DEFAULTS };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = () => argv[++i];
    if (a === '--port') o.port = Number(val());
    else if (a === '--url') o.url = val();
    else if (a === '--samples') o.samples = Number(val());
    else if (a === '--interval') o.interval = Number(val());
    else if (a === '--out') o.out = val();
    else if (a === '--json') o.json = true;
    else if (a === '--help' || a === '-h') {
      console.log('用法: node scripts/check-plan-guide.mjs [--port 9444] [--url <url>] [--samples 26] [--interval 500] [--out <dir>] [--json]');
      process.exit(0);
    }
  }
  return o;
}

async function connect(port, url) {
  let list;
  try {
    const res = await fetch(`http://127.0.0.1:${port}/json/list`);
    if (!res.ok) throw new Error(`/json/list 返回 ${res.status}`);
    list = await res.json();
  } catch (e) {
    throw new Error(`连不上 CDP ${port}：${e.message}`);
  }
  const pages = list.filter((t) => t.type === 'page' && !String(t.url).startsWith('devtools://'));
  if (!pages.length) throw new Error('没有可用 page target');
  let hostPort = '';
  try { const u = new URL(url); hostPort = `${u.hostname}:${u.port || 80}`; } catch { /* ignore */ }
  const target = (hostPort && pages.find((t) => String(t.url).includes(hostPort)))
    || pages.find((t) => !String(t.url).startsWith('chrome://')) || pages[0];

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  const pending = new Map();
  let seq = 0;
  ws.addEventListener('message', (e) => {
    let m; try { m = JSON.parse(e.data); } catch { return; }
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  });
  await new Promise((done, fail) => {
    const t = setTimeout(() => fail(new Error('WebSocket 连接超时')), 15000);
    ws.addEventListener('open', () => { clearTimeout(t); done(); }, { once: true });
    ws.addEventListener('error', () => { clearTimeout(t); fail(new Error('WebSocket 失败')); }, { once: true });
  });
  const send = (method, params = {}, timeoutMs = 20000) => new Promise((done) => {
    const id = ++seq;
    const timer = setTimeout(() => { pending.delete(id); done({ __timeout: method }); }, timeoutMs);
    pending.set(id, (m) => { clearTimeout(timer); done(m); });
    ws.send(JSON.stringify({ id, method, params }));
  });
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.bringToFront');
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.__timeout) throw new Error(`evaluate 超时：${expression.slice(0, 60)}`);
    const ex = r.result?.exceptionDetails;
    if (ex) throw new Error(`页面异常：${ex.exception?.description || ex.text}`);
    return r.result?.result?.value;
  };
  return { ws, send, evaluate };
}

const SNAP = `(() => {
  const v = window.__view;
  if (!v) return null;
  return JSON.stringify({
    floor: v.getFloor(),
    p: v.getPose().p.map((n) => +n.toFixed(2)),
    animating: v.getAnimating(),
    panel: (document.getElementById('panel')?.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 160),
  });
})()`;

async function waitReady(evaluate, timeoutMs = 30000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { if (await evaluate("document.readyState === 'complete' && !!window.__view")) return true; } catch { /* 导航中 */ }
    await sleep(300);
  }
  return false;
}
const sha = (s) => createHash('sha1').update(s).digest('hex').slice(0, 12);

async function main() {
  const opt = parseArgs(process.argv.slice(2));
  const { send, evaluate, ws } = await connect(opt.port, opt.url);
  const nav = await send('Page.navigate', { url: opt.url });
  if (nav.error) throw new Error(`导航失败：${nav.error.message}`);
  await sleep(600);
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1440, height: 900, deviceScaleFactor: 1, mobile: false,
  });
  if (!await waitReady(evaluate)) throw new Error('页面未就绪：等不到 window.__view（确认打开的是新页 /，且无 console error）');
  await sleep(500);

  // 点「从入口出发」
  await evaluate("document.getElementById('entrance-btn').click()");
  await sleep(200);

  const rows = [];
  for (let i = 0; i < opt.samples; i += 1) {
    const raw = await evaluate(SNAP);
    if (raw) rows.push(JSON.parse(raw));
    await sleep(opt.interval);
  }

  const active = rows.filter((r) => r.animating);
  const problems = [];
  if (!active.length) problems.push('没有进入导览动画（点「从入口出发」没反应？）');

  // 1) 动画期间全程 floor='all'
  const nonAll = active.filter((r) => r.floor !== 'all');
  if (active.length && nonAll.length) {
    problems.push(`动画期间有 ${nonAll.length}/${active.length} 帧 floor≠all（应为 all，不切层）`);
  }
  // 2) y 单调不降、单帧不跳变（层间落差 4m，阈值放宽到 4.5m）
  let maxJump = 0;
  for (let i = 1; i < active.length; i += 1) {
    const d = active[i].p[1] - active[i - 1].p[1];
    if (d < -0.3) problems.push(`第 ${i} 帧 y 下降 ${d.toFixed(2)}m（不应下降）`);
    maxJump = Math.max(maxJump, Math.abs(d));
  }
  if (maxJump > 4.6) problems.push(`单帧 y 跳变 ${maxJump.toFixed(2)}m（疑似传送）`);
  // 3) 位置确实在动：不同 pose 数 > 3
  const poses = rows.map((r) => r.p.join(','));
  const uniqPoses = new Set(poses).size;
  if (uniqPoses < 4) problems.push(`只有 ${uniqPoses} 个不同机位（疑似卡住/假绿）`);
  // 4) 终点落在 6/7/8F
  const finalFloor = rows[rows.length - 1]?.floor;
  if (!['f6', 'f7', 'f8'].includes(finalFloor)) {
    problems.push(`终点楼层 ${finalFloor}，应为 f6/f7/f8`);
  }
  if (maxJump <= 4.6 && active.length) {
    // 上升的相机 y 起点应 < 终点（真的从 1F 上到高层）
    const y0 = active[0].p[1];
    const y1 = active[active.length - 1].p[1];
    if (y1 - y0 < 4) problems.push(`相机 y 只升了 ${(y1 - y0).toFixed(2)}m（应 ≥4m，真的上行）`);
  }

  const summary = {
    at: new Date().toISOString(),
    url: opt.url,
    frames: rows.length,
    activeFrames: active.length,
    uniqPoses,
    maxFrameYJump: +maxJump.toFixed(2),
    finalFloor,
    panel: rows[rows.length - 1]?.panel || '',
    problems,
    pass: problems.length === 0,
  };

  if (opt.out) {
    mkdirSync(resolve(opt.out), { recursive: true });
    writeFileSync(resolve(opt.out, 'plan-guide-report.json'), JSON.stringify({ summary, rows }, null, 2));
  }
  console.log(`新页导览 A13-4：${summary.pass ? 'PASS' : 'FAIL'}｜帧 ${rows.length}｜动画帧 ${active.length}｜不同机位 ${uniqPoses}｜最大 y 跳变 ${summary.maxFrameYJump}m｜终点 ${finalFloor}`);
  for (const p of problems) console.error('  ! ' + p);
  if (opt.json) console.log(JSON.stringify(summary));
  ws.close();
  process.exit(summary.pass ? 0 : 1);
}

main().catch((e) => { console.error('环境/页面未就绪：' + e.message); process.exit(2); });
