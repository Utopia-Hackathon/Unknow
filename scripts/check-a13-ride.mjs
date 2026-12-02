#!/usr/bin/env node
// A13-4「从 1F 入口连续走到目标店」的可复现断言（Issue #133）。
//
// 为什么需要它：这条判据此前只能靠人看录屏；真机实测（#130 → #133）出现
// 「点『从入口出发』→ 搜店 → 点结果，镜头不动 / 直接跳 8F」时，
// `capture-a13-views.mjs` 抓的 7 张「途中 / 到达」图**字节完全相同**，
// 但脚本照样打印「终点楼层 f8」——证据看起来通过，实际没走。
// 本脚本把三件事变成可判定的：
//   1. 入口导览有没有被后续点击顶掉（面板文案 + 位姿是否连续变化）；
//   2. 相机有没有真的穿门洞进楼（z 变小、y 抬升）；
//   3. 沿途截图是不是真的不同（sha 去重，直接回应「7 张同字节」）。
//
// 用法：
//   npm run preview -- --port 4173
//   chrome --remote-debugging-port=9444 --remote-allow-origins=* \
//          --user-data-dir=<独立目录> --no-first-run http://127.0.0.1:4173/legacy.html
//   node scripts/check-a13-ride.mjs --port 9444
//   node scripts/check-a13-ride.mjs --port 9444 --out /tmp/a13-ride --json
//
// 零依赖：Node 22 内置 fetch + WebSocket（与 check-fps / check-acceptance-cdp 同源）。
//
// 退出码：0 全通过 / 1 有断言失败 / 2 环境或页面没准备好（不算判定）

import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const DEFAULTS = {
  port: 9444,
  url: 'http://127.0.0.1:4173/legacy.html',
  width: 1440,
  height: 900,
  samples: 34,      // 34 × 500ms = 17s：入口到 8F 实测约 13–15s（8 段扶梯逐层爬升），留 2s 余量
  interval: 500,
  store: '巴奴',     // 唯一命中 → 自动出动作（#118-4），随后脚本会再点一次结果行复现 #133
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
    else if (a === '--width') o.width = Number(val());
    else if (a === '--height') o.height = Number(val());
    else if (a === '--samples') o.samples = Number(val());
    else if (a === '--interval') o.interval = Number(val());
    else if (a === '--store') o.store = val();
    else if (a === '--out') o.out = val();
    else if (a === '--json') o.json = true;
    else if (a === '--help' || a === '-h') {
      console.log('用法: node scripts/check-a13-ride.mjs [--port 9444] [--url <url>] [--samples 34] [--interval 500] [--out <dir>] [--json]');
      process.exit(0);
    }
  }
  return o;
}

async function pickTarget(port, url) {
  let list;
  try {
    const res = await fetch(`http://127.0.0.1:${port}/json/list`);
    if (!res.ok) throw new Error(`/json/list 返回 ${res.status}`);
    list = await res.json();
  } catch (e) {
    throw new Error(`连不上 CDP 端口 ${port}：${e.message}\n先确认 Chrome 带 --remote-debugging-port=${port} --user-data-dir=<独立目录> 起。`);
  }
  const pages = list.filter((t) => t.type === 'page' && !String(t.url).startsWith('devtools://'));
  if (!pages.length) throw new Error('没有可用的 page target：Chrome 可能只开了空白页');
  let hostPort = '';
  try {
    const u = new URL(url);
    hostPort = `${u.hostname}:${u.port || (u.protocol === 'https:' ? 443 : 80)}`;
  } catch { /* url 非法交给 navigate 报错 */ }
  if (hostPort) {
    const hit = pages.find((t) => String(t.url).includes(hostPort));
    if (hit) return hit;
  }
  return pages.find((t) => !String(t.url).startsWith('chrome://')) || pages[0];
}

async function connect(port, url) {
  const target = await pickTarget(port, url);
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  const pending = new Map();
  let seq = 0;

  ws.addEventListener('message', (e) => {
    let m;
    try { m = JSON.parse(e.data); } catch { return; }
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  });

  await new Promise((done, fail) => {
    const t = setTimeout(() => fail(new Error('WebSocket 连接超时（15s）')), 15000);
    ws.addEventListener('open', () => { clearTimeout(t); done(); }, { once: true });
    ws.addEventListener('error', () => { clearTimeout(t); fail(new Error('WebSocket 连接失败')); }, { once: true });
  });

  const send = (method, params = {}, timeoutMs = 20000) =>
    new Promise((done) => {
      const id = ++seq;
      const timer = setTimeout(() => { pending.delete(id); done({ __timeout: method }); }, timeoutMs);
      pending.set(id, (m) => { clearTimeout(timer); done(m); });
      ws.send(JSON.stringify({ id, method, params }));
    });

  // 顺序不可调换（Chrome ≥136 / 无焦点时 evaluate 会静默超时）
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.bringToFront');
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });

  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.__timeout) throw new Error(`Runtime.evaluate 超时：${expression.slice(0, 60)}`);
    const ex = r.result?.exceptionDetails;
    if (ex) throw new Error(`页面内异常：${ex.exception?.description || ex.text}`);
    return r.result?.result?.value;
  };

  return { ws, send, evaluate, target };
}

const SNAP_EXPR = `(() => {
  const v = window.__view;
  if (!v) return null;
  const pose = v.getPose ? v.getPose() : null;
  const floor = v.floorView && v.floorView.getFloor ? v.floorView.getFloor() : null;
  return JSON.stringify({
    floor,
    p: pose ? pose.p.map((n) => +n.toFixed(2)) : null,
    t: pose ? pose.t.map((n) => +n.toFixed(2)) : null,
    panel: (document.getElementById('panel')?.textContent || '').replace(/\\s+/g, ' ').trim(),
    results: document.querySelectorAll('.result-item').length,
  });
})()`;

async function waitForPage(evaluate, timeoutMs = 30000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      const ok = await evaluate("document.readyState === 'complete' && !!window.__view");
      if (ok) return true;
    } catch { /* 导航中，继续等 */ }
    await sleep(300);
  }
  return false;
}

function sha(buf) {
  return createHash('sha1').update(buf).digest('hex').slice(0, 12);
}

function uniq(list) {
  return [...new Set(list)];
}

async function main() {
  const opt = parseArgs(process.argv.slice(2));
  const { send, evaluate, ws } = await connect(opt.port, opt.url);

  const nav = await send('Page.navigate', { url: opt.url });
  if (nav.error) throw new Error(`导航失败：${nav.error.message}`);
  await sleep(600);
  await send('Emulation.setDeviceMetricsOverride', {
    width: opt.width, height: opt.height, deviceScaleFactor: 1, mobile: false,
  });
  // 视口 override 在导航后补一次，否则读数可能是窗口实际尺寸
  if (!await waitForPage(evaluate)) throw new Error('页面没有就绪：等不到 window.__view（确认打开的是 legacy.html，且控制台无错）');
  await sleep(800);

  // 1) 从入口出发
  await evaluate("document.getElementById('entrance-btn').click()");
  const armed = await evaluate("document.getElementById('entrance-btn').textContent");
  if (!/✓/.test(String(armed))) throw new Error(`「从入口出发」没有切换成已选状态，读到：${armed}`);

  // 2) 搜唯一命中（自动出动作），随后立刻再点一次结果行 —— 复现 #133 的二次触发
  await evaluate(`(() => {
    const input = document.getElementById('search-input');
    input.value = ${JSON.stringify(opt.store)};
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('search-btn').click();
  })()`);
  await sleep(150);
  const clickedAgain = await evaluate(`(() => {
    const rows = document.querySelectorAll('.result-item');
    if (!rows.length) return false;
    rows[0].click();
    return true;
  })()`);

  // 3) 逐帧采样
  const rows = [];
  if (opt.out) mkdirSync(resolve(opt.out), { recursive: true });
  for (let i = 0; i < opt.samples; i++) {
    await sleep(opt.interval);
    const raw = await evaluate(SNAP_EXPR);
    const snap = raw ? JSON.parse(raw) : null;
    const shot = await send('Page.captureScreenshot', { format: 'png', fromSurface: true });
    const b64 = shot.result?.data || '';
    const buf = Buffer.from(b64, 'base64');
    const row = {
      i,
      t: +((i + 1) * opt.interval / 1000).toFixed(1),
      floor: snap?.floor ?? null,
      p: snap?.p ?? null,
      panel: snap?.panel ?? null,
      shotBytes: buf.length,
      shotSha: buf.length ? sha(buf) : null,
    };
    rows.push(row);
    if (opt.out && buf.length) {
      writeFileSync(resolve(opt.out, `ride-${String(i + 1).padStart(2, '0')}-${row.shotSha}.png`), buf);
    }
  }

  // —— 断言 ——
  const poses = rows.filter((r) => Array.isArray(r.p)).map((r) => r.p.map((n) => n.toFixed(1)).join(','));
  const shas = rows.filter((r) => r.shotSha).map((r) => r.shotSha);
  const panels = rows.map((r) => r.panel || '');
  const ys = rows.filter((r) => Array.isArray(r.p)).map((r) => r.p[1]);
  const zs = rows.filter((r) => Array.isArray(r.p)).map((r) => r.p[2]);

  const checks = [
    {
      id: 'ride-not-cancelled',
      desc: '入口导览没被二次点选顶掉（全程不出现「镜头飞近」）',
      pass: panels.length > 0 && panels.every((p) => !p.includes('镜头飞近')),
      detail: panels.find((p) => p.includes('镜头飞近')) || '未出现',
    },
    {
      id: 'camera-continuous',
      desc: '相机位姿连续变化（≥4 个不同位姿）',
      pass: uniq(poses).length >= 4,
      detail: `${uniq(poses).length} 个不同位姿 / ${poses.length} 次采样`,
    },
    {
      id: 'entered-building',
      desc: '真的穿门洞进楼（z < 16 且 y 抬升 > 1 层）',
      pass: zs.some((z) => z < 16) && (Math.max(...ys) - Math.min(...ys)) > 4,
      detail: `z ${Math.min(...zs).toFixed(1)}…${Math.max(...zs).toFixed(1)}｜y 抬升 ${(Math.max(...ys) - Math.min(...ys)).toFixed(1)}m`,
    },
    {
      id: 'shots-differ',
      desc: '沿途截图确实不同（≥4 个不同 sha）',
      pass: uniq(shas).length >= 4,
      detail: `${uniq(shas).length} 个不同 sha / ${shas.length} 张`,
    },
    {
      id: 'arrived-target-floor',
      desc: '终点切到目标层（f8）',
      pass: rows.some((r) => r.floor === 'f8'),
      detail: `floor 序列 ${uniq(rows.map((r) => r.floor)).join(' → ')}`,
    },
  ];

  const failed = checks.filter((c) => !c.pass);
  if (opt.json) {
    console.log(JSON.stringify({ url: opt.url, store: opt.store, clickedAgain, rows, checks, pass: !failed.length }, null, 2));
  } else {
    console.log(`A13-4 入口连续导航（#133）｜${opt.url}`);
    console.log(`  门店「${opt.store}」唯一命中 → 自动出动作；随后再点结果行：${clickedAgain ? '是（复现 #133）' : '否（无结果行）'}`);
    console.log('');
    console.log('   t      floor  pose(x,y,z)                 面板');
    for (const r of rows) {
      const p = r.p ? `${r.p[0].toFixed(1)},${r.p[1].toFixed(1)},${r.p[2].toFixed(1)}` : '—';
      console.log(`  ${String(r.t).padStart(4)}s  ${String(r.floor).padEnd(5)}  ${p.padEnd(26)} ${(r.panel || '').slice(0, 26)}`);
    }
    console.log('');
    for (const c of checks) console.log(`  ${c.pass ? 'PASS' : 'FAIL'}  ${c.id.padEnd(20)} ${c.desc}｜${c.detail}`);
    console.log('');
    console.log(failed.length ? `结论：${failed.length} 项失败` : '结论：全部通过');
    if (opt.out) console.log(`截图与清单：${opt.out}`);
  }

  ws.close();
  process.exit(failed.length ? 1 : 0);
}

main().catch((e) => {
  console.error(`无法执行取证：${e.message}`);
  process.exit(2);
});
