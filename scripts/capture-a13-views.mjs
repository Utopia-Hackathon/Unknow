#!/usr/bin/env node
// A13 整栋楼外观完整性 · 浏览器层取证（2026-11-30，C）
//
// 为什么单独一个脚本：`docs/evidence/A13-REVIEW-1130.md` 里 A 的结论是
// 「代码层/数据层可判，浏览器层在 A 的沙箱里起不了 WebGL，记 SKIP」。
// A13 的五条判据里有四条只能看画面（四墙闭合 / 全顶 / 无穿透 / 入口可进），
// 靠人手拖鼠标摆不出可复现的机位。这个脚本把机位写死，谁跑都是同一组图。
//
// 用法（与 scripts/check-acceptance-cdp.mjs 同一套启动约定）：
//   npm run preview -- --port 4173
//   chrome --remote-debugging-port=9222 --remote-allow-origins=* \
//          --user-data-dir=<独立目录> --no-first-run --no-default-browser-check \
//          --use-gl=angle --use-angle=gl --enable-gpu --ignore-gpu-blocklist \
//          http://localhost:4173/?debug=1
//   node scripts/capture-a13-views.mjs --port 9222 --out docs/evidence/a13-1130
//
// 图片 + manifest.json 落在 --out 目录；manifest 里带渲染器字符串、每个机位的位姿、
// 当时的帧率、以及三项可机判的结果（入口连续性 / 1–5F 不可点 / 控制台错误）。
//
// 边界：**这是 C 侧的证据，不替代 A 的独立复核**（AGENTS §6 / 验收规程）。
// 脚本只读场景、只摆机位，不写业务状态；点按钮走 DOM el.click()，不用 Input 域（见探针的坑 3）。
//
// 零依赖：Node 22 内置 fetch + WebSocket + fs。

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function parseArgs(argv) {
  const o = { port: 9222, out: 'docs/evidence/a13-1130', width: 1440, height: 900, url: '', settle: 900 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--port') o.port = Number(argv[++i]);
    else if (a === '--out') o.out = argv[++i];
    else if (a === '--width') o.width = Number(argv[++i]);
    else if (a === '--height') o.height = Number(argv[++i]);
    else if (a === '--url') o.url = argv[++i];
    else if (a === '--settle') o.settle = Number(argv[++i]);
    else if (a === '--help' || a === '-h') {
      console.log('用法: node scripts/capture-a13-views.mjs [--port 9222] [--out <dir>] [--url <substr>] [--width 1440] [--height 900]');
      process.exit(0);
    }
  }
  return o;
}

async function pickTarget(port, urlHint) {
  const res = await fetch(`http://127.0.0.1:${port}/json/list`);
  if (!res.ok) throw new Error(`CDP /json/list 返回 ${res.status}`);
  const list = await res.json();
  const pages = list.filter((t) => t.type === 'page' && !String(t.url).startsWith('devtools://'));
  if (!pages.length) throw new Error('没有可用的 page target：Chrome 是否只开了空白页？');
  if (urlHint) {
    const hit = pages.find((t) => String(t.url).includes(urlHint));
    if (hit) return hit;
  }
  return pages.find((t) => !String(t.url).startsWith('chrome://')) || pages[0];
}

async function connect(port, urlHint) {
  const target = await pickTarget(port, urlHint);
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  const pending = new Map();
  const errors = [];
  let seq = 0;

  ws.addEventListener('message', (e) => {
    let m;
    try { m = JSON.parse(e.data); } catch { return; }
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
    if (m.method === 'Runtime.exceptionThrown') {
      errors.push(`exception: ${m.params?.exceptionDetails?.exception?.description || m.params?.exceptionDetails?.text}`);
    }
    if (m.method === 'Runtime.consoleAPICalled' && m.params?.type === 'error') {
      errors.push(`console.error: ${(m.params.args || []).map((a) => a.value ?? a.description ?? a.type).join(' ')}`);
    }
  });

  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('WebSocket 连接超时')), 15000);
    ws.addEventListener('open', () => { clearTimeout(t); resolve(); }, { once: true });
    ws.addEventListener('error', () => { clearTimeout(t); reject(new Error('WebSocket 连接失败')); }, { once: true });
  });

  const send = (method, params = {}, timeoutMs = 25000) => new Promise((resolve) => {
    const id = ++seq;
    const timer = setTimeout(() => { pending.delete(id); resolve({ __timeout: method }); }, timeoutMs);
    pending.set(id, (m) => { clearTimeout(timer); resolve(m); });
    ws.send(JSON.stringify({ id, method, params }));
  });

  // 顺序不可调换：不带焦点时 Runtime.evaluate 会静默不返回（探针坑 2）
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.bringToFront');
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });

  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.__timeout) throw new Error(`evaluate 超时（${r.__timeout}）`);
    const det = r.result?.exceptionDetails;
    if (det) throw new Error(det.exception?.description || det.text || 'evaluate 异常');
    return r.result?.result?.value;
  };

  return { ws, send, evaluate, errors };
}

const SHOTS = [];
function saveShot(outDir, name, base64) {
  const file = join(outDir, `${name}.png`);
  writeFileSync(file, Buffer.from(base64, 'base64'));
  SHOTS.push({ name, file, bytes: Buffer.from(base64, 'base64').length });
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  mkdirSync(opts.out, { recursive: true });

  let cdp;
  try {
    cdp = await connect(opts.port, opts.url);
  } catch (e) {
    console.error(`[FATAL] 连不上 Chrome：${e.message}`);
    console.error('提示：Chrome 必须用独立 --user-data-dir 启动，并带 --remote-debugging-port');
    process.exit(2);
  }
  const { send, evaluate, errors } = cdp;

  const shot = async (name) => {
    const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    if (r.__timeout || !r.result?.data) throw new Error(`截图失败：${name}`);
    saveShot(opts.out, name, r.result.data);
    console.log(`  图 ${name}.png`);
  };

  await send('Emulation.setDeviceMetricsOverride', {
    width: opts.width, height: opts.height, deviceScaleFactor: 1, mobile: false,
  });

  // —— 等应用就绪：__view 必到；legacy 另有 __sceneReport、新页另有 __scene3d ——
  const ready = await (async () => {
    for (let i = 0; i < 60; i++) {
      const ok = await evaluate('!!window.__view && (!!window.__sceneReport || !!window.__scene3d)').catch(() => false);
      if (ok) return true;
      await sleep(500);
    }
    return false;
  })();
  if (!ready) {
    console.error('[FATAL] 页面 30s 内没有铺完（window.__view 缺失，或既无 __sceneReport 也无 __scene3d）。');
    console.error('提示：脚本支持两页——新页开 http://127.0.0.1:4173/?debug=1（A13 自 12-03 起在新页取证），');
    console.error('      旧演示页开 http://127.0.0.1:4173/legacy.html?debug=1，或用 --url 指定目标页。');
    process.exit(2);
  }

  // 两页适配：legacy 有 __sceneReport，新页有 __scene3d。
  // 注意不能再用 `__view.floorView` 判：新页补了 floorView 兼容垫片（带 compat:'plan'），
  // 只看存不存在会把新页误标成 legacy。
  const pageKind = await evaluate(`window.__sceneReport && !window.__scene3d ? 'legacy' : 'plan'`);
  console.log(`[info] 页面类型：${pageKind}`);
  const setFloor = (id) => evaluate(`(() => {
    const v = window.__view;
    if (v.floorView && typeof v.floorView.setFloor === 'function') { v.floorView.setFloor(${JSON.stringify(id)}); return 'legacy'; }
    window.__scene3d.setFloor(${JSON.stringify(id)});
    return 'plan';
  })()`);
  const getFloor = () => evaluate(`(() => {
    const v = window.__view;
    return v.floorView && typeof v.floorView.getFloor === 'function' ? v.floorView.getFloor() : v.getFloor();
  })()`);

  const env = await evaluate(`(() => {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    const dbg = gl && gl.getExtension('WEBGL_debug_renderer_info');
    return JSON.stringify({
      renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : (gl ? 'webgl(no debug ext)' : 'NO WEBGL'),
      ua: navigator.userAgent,
      dpr: window.devicePixelRatio,
      url: location.href,
    });
  })()`).then(JSON.parse);
  console.log(`渲染器：${env.renderer}`);

  // 隐藏调试 HUD（照理说 --debug 才有；有就藏，取证图里不能出现调试面板）
  await evaluate(`(() => { const h = document.getElementById('perf-hud'); if (h) h.style.display = 'none'; return true; })()`);
  await sleep(600);

  const fps = async () => evaluate(`(window.__perf ? window.__perf.stats().fpsMedian : null)`);
  const floorTop = async (id) => evaluate(`(() => {
    const v = window.__view;
    if (v.floorView && typeof v.floorView.getFloorTop === 'function') return v.floorView.getFloorTop(${JSON.stringify(id)});
    return typeof v.floorTop === 'function' ? v.floorTop(${JSON.stringify(id)}) : null;
  })()`);
  const setPose = async (p, t) => {
    await evaluate(`window.__view.setPose([${p.join(',')}], [${t.join(',')}])`);
    await sleep(opts.settle);
  };

  // ── A13-1 / A13-2：四向外观 + 俯视 ─────────────────────────────
  // 机位相对体块中心（≈2,-1），半径 62–70m、高 20–24m：四个面都要看全，且不贴到墙上。
  await setFloor('all');
  await sleep(400);
  const VIEWS = [
    { name: 'a13-1-exterior-south', p: [2, 22, 74], t: [2, -4, 0], why: '主入口面（南）' },
    { name: 'a13-1-exterior-east', p: [76, 22, 2], t: [2, -4, 0], why: '东立面' },
    { name: 'a13-1-exterior-north', p: [2, 22, -76], t: [2, -4, 0], why: '北立面' },
    { name: 'a13-1-exterior-west', p: [-70, 22, 2], t: [2, -4, 0], why: '西立面' },
    { name: 'a13-1-exterior-ne', p: [58, 26, -58], t: [2, -6, 0], why: '东北角（斜看两面墙的接缝）' },
    { name: 'a13-2-roof-top', p: [2, 96, 6], t: [2, -4, -1], why: '俯视看屋顶是否露天' },
  ];
  const poses = [];
  for (const v of VIEWS) {
    await setPose(v.p, v.t);
    await shot(v.name);
    poses.push({ ...v, fps: await fps() });
  }

  // ── A13-3：进入楼内，贴外墙走三面，看有没有透空/穿模 ─────────────
  // 单层视图 + 第一人称：eye = 楼板顶 + 1.6m，站位离外墙 1–2m（贴墙走）。
  // 用 setFloor 辅助函数切层：新页楼层按钮文字是「F8」（不是「8F」），按 textContent 找会落空。
  await setFloor('f8');
  await sleep(600);
  await evaluate(`(() => {
    const btn = [...document.querySelectorAll('button')].find((b) => b.textContent.includes('切换到第一人称'));
    if (btn) btn.click();
    return !!btn;
  })()`);
  await sleep(800);

  const top8 = await floorTop('f8');
  const INSIDE = [
    { name: 'a13-3-inside-south-wall', p: [2, top8 + 1.6, 7], look: [2, top8 + 0.5, 18.4], why: '南墙与楼板交接（主入口一侧，看有没有空带）' },
    { name: 'a13-3-inside-east-wall', p: [19, top8 + 1.6, -2], look: [29, top8 + 0.5, -5], why: '东墙与楼板交接' },
    { name: 'a13-3-inside-north-wall', p: [2, top8 + 1.6, -11], look: [2, top8 + 0.5, -21.5], why: '北墙与楼板交接' },
    { name: 'a13-3-inside-atrium', p: [2, top8 + 1.6, 6], look: [6, top8 + 0.4, -4], why: '中庭边俯看（栏杆/洞口）' },
  ];
  for (const v of INSIDE) {
    await evaluate(`(() => { const c = window.__view.camera; c.position.set(${v.p.join(',')}); c.lookAt(${v.look.join(',')}); return true; })()`);
    await sleep(opts.settle);
    await shot(v.name);
    poses.push({ name: v.name, p: v.p, t: v.look, why: v.why, fps: await fps() });
  }

  // ── A13-5 行为层：1–5F 铺位点了不该出店卡 ──────────────────────
  await setFloor('f1');
  await sleep(500);
  const panelBefore = await evaluate(`document.getElementById('panel')?.innerHTML || ''`);
  const clickRes = await send('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: Math.round(opts.width / 2), y: Math.round(opts.height / 2), button: 'left', clickCount: 1,
  }, 8000);
  await send('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: Math.round(opts.width / 2), y: Math.round(opts.height / 2), button: 'left', clickCount: 1,
  }, 8000);
  await sleep(700);
  const panelAfter = await evaluate(`document.getElementById('panel')?.innerHTML || ''`);
  const noStoreCard = clickRes.__timeout ? null : panelBefore === panelAfter;

  // 点击只能说明「这一下没反应」，说明不了「1–5F 的点位不可点」。
  // 补一条场景层断言：带 storeId 的体块（点进去才会出店卡）只可能出现在 6–8F。
  const storeIdByFloor = JSON.parse(await evaluate(`(() => {
    const out = {};
    window.__view.scene.traverse((o) => {
      if (!o.isMesh || !o.userData?.storeId) return;
      const f = o.userData.floorId || 'unknown';
      out[f] = (out[f] || 0) + 1;
    });
    return JSON.stringify(out);
  })()`));

  // ── A13-4：从主入口连续走到 8F（不切层），途中取样 ────────────────
  // 注意：这一项的判据是「从入口连续上行」，不是「楼层变成 f8」。
  // 新页若 1F 真实入口坐标未对位（#181），fromEntrance 会 ok:false、只显示「路线待核」；
  // 此时若照旧去点搜索结果，pickStore 会走 flyToStore（点店跳门口），楼层一样变 f8，
  // 于是「跳转」被当成「连续上行」——这是假绿。所以必须先确认真的开跑了导览。
  await setFloor('all');
  await sleep(400);
  await setPose([2, 22, 74], [2, -4, 0]);
  const entranceClicked = await evaluate(`(() => {
    const b = document.getElementById('entrance-btn')
      || [...document.querySelectorAll('button')].find((x) => /从入口出发|从 1F 出发/.test(x.textContent));
    if (!b) return false;
    b.click();
    return true;
  })()`);
  await sleep(300);
  // 注意两步：入口按钮只是「进入入口模式」，还要搜索并点选目标店才真正开跑（两页都是）。
  // 所以先点按钮 → 搜店 → 点结果，再判断是不是「从入口连续上行」。
  await evaluate(`(() => {
    const i = document.getElementById('search-input');
    i.value = '巴奴';
    document.getElementById('search-btn').click();
    return true;
  })()`);
  await sleep(500);
  const rideStart = Date.now();
  await evaluate(`(() => {
    const r = [...document.querySelectorAll('#results .result-item')][0];
    if (r) r.click();
    return !!r;
  })()`);
  await sleep(200);
  // 区分「从入口连续上行」vs「点店瞬移」：
  //   - 真导览：刚开始，相机仍在低层（1F 附近 y≈1.8），且 animating=true；
  //   - 新页 pickStore 走 flyToStore：相机瞬间到目标层（f8 y≈29），animating 可能已结束。
  // 只判 animating 会两边都误判（flyToStore 也是瞬时动画），所以加「相机还在低层」。
  const probe = JSON.parse(await evaluate(`JSON.stringify({
    animating: window.__view.getAnimating?.() === true,
    y: window.__view.getPose().p[1],
    panel: (document.getElementById('panel')?.textContent || '').trim().slice(0, 80)
  })`) || '{}');
  // 判据只用「相机还在低层」：legacy 的 __view 没有 getAnimating（只有 scene/camera/orbit/getPose），
  // 依赖它会两边都判 false。而 y 两页都有：真导览刚起步在 1F（y≈1.8），点店瞬移已到目标层（f8 y≈29）。
  const rideStarted = !!entranceClicked && Number.isFinite(Number(probe.y)) && Number(probe.y) < 12;
  let rideSkip = null;
  // 这两个在 if/else 之外也要用（manifest.checks 与收尾打印），所以提前声明。
  const rideShots = [];
  let endFloor = 'all';
  if (!rideStarted) {
    rideSkip = {
      clickedEntranceButton: !!entranceClicked,
      animating: probe.animating === true,
      cameraY: Number(probe.y),
      panel: await evaluate(`document.getElementById('panel')?.textContent?.trim().slice(0, 160) || ''`),
    };
    console.warn('[skip] A13-4 未启动「从入口」导览，已跳过途中取证与到站图（避免把 flyToStore 当连续上行）：', rideSkip.panel);
  } else {
  // 途中取证：每 0.6s 采一次 floor + 位姿，前 6 次各落一张图，楼层一到目标就停。
  // 轮询必须与采样同一次读取（#133，2026-12-02）：此前是「先拍 6 张、再开始等楼层」，
  // 页面其它状态把楼层占住后会打印「终点 f8」，而 7 张图字节完全相同——证据看着过了，其实没走。
  const rideDeadline = Date.now() + 30000;
  for (let i = 0; Date.now() < rideDeadline; i++) {
    await sleep(600);
    const floor = await getFloor();
    const pose = await evaluate(`JSON.stringify(window.__view.getPose())`);
    let name = null;
    if (i < 6) {
      name = `a13-4-ride-${String(i + 1).padStart(2, '0')}`;
      await shot(name);
    }
    rideShots.push({
      name,
      ms: Date.now() - rideStart,
      floor,
      pose: JSON.parse(pose || 'null'),
      panel: await evaluate(`document.getElementById('panel')?.textContent?.trim().slice(0, 80) || ''`),
    });
    endFloor = floor;
    if (floor && floor !== 'all') break;
  }
  await sleep(800);
  await shot('a13-4-arrive');
  }
  const arrivePanel = rideStarted
    ? await evaluate(`document.getElementById('panel')?.textContent?.trim().slice(0, 120) || ''`)
    : (rideSkip?.panel || '');
  if (rideStarted) {
    await evaluate(`(() => {
      const b = document.getElementById('entrance-btn')
        || [...document.querySelectorAll('button')].find((x) => /从入口出发|从 1F 出发/.test(x.textContent));
      if (b) b.click();
      return true;
    })()`);
  }

  // 收尾：把页面还原到「全部视图 + 总览」，否则紧接着跑 check-acceptance-cdp 会因为
  // 还在第一人称而误报 A01（层按钮在第一人称下不接管镜头）。探针默认假设页面是刚加载的。
  await evaluate(`(() => {
    const b = [...document.querySelectorAll('button')].find((x) => x.textContent.includes('切换到总览'));
    if (b) b.click();
    return true;
  })()`);
  await sleep(400);
  await setFloor('all');
  await sleep(400);

  const manifest = {
    what: 'A13 整栋楼外观完整性 · 浏览器层取证（C 侧，不替代 A 的独立复核）',
    capturedAt: new Date().toISOString(),
    env,
    viewport: { width: opts.width, height: opts.height },
    poses,
    checks: {
      a13_5_noStoreCardOn1F: noStoreCard,
      a13_5_storeIdMeshesByFloor: storeIdByFloor,
      a13_5_panelBefore: panelBefore.slice(0, 200),
      a13_4_started: rideStarted,
      a13_4_skip: rideSkip,
      a13_4_finalFloor: endFloor,
      a13_4_arrivePanel: arrivePanel,
      consoleErrors: errors,
    },
    ride: rideShots,
    shots: SHOTS,
  };
  writeFileSync(join(opts.out, 'manifest.json'), JSON.stringify(manifest, null, 2));

  console.log('\n── 结果 ──');
  console.log(`截图 ${SHOTS.length} 张 → ${opts.out}`);
  console.log(`A13-5 1F 铺位点击无店卡：${noStoreCard === null ? 'SKIP（Input 域超时）' : noStoreCard ? 'PASS' : 'FAIL'}`);
  console.log(`A13-5 带 storeId 的体块按层分布：${JSON.stringify(storeIdByFloor)}`);
  const rideFloors = [...new Set(rideShots.map((r) => r.floor))];
  const ridePoses = new Set(rideShots.map((r) => JSON.stringify(r.pose?.p || [])));
  if (!rideStarted) {
    console.log(`A13-4 入口连续导航：SKIP（未启动，不产出证据）——${rideSkip?.panel || '原因未取到'}`);
    console.log('       未启动时不再点搜索结果，避免 flyToStore 跳门口被误读成「连续上行」。');
  } else {
    console.log(`A13-4 入口连续导航：floor ${rideFloors.join(' → ') || '—'}｜采样 ${rideShots.length} 次 / 30s｜不同位姿 ${ridePoses.size}`);
  }
  console.log(`控制台错误：${errors.length ? errors.length + ' 条\n  ' + errors.join('\n  ') : '0 条'}`);
  console.log(`渲染器：${env.renderer}`);
  if (rideStarted) {
    if (endFloor === 'all' || !endFloor) console.log('注意：30s 内没落到目标层，入口导航可能中断——看 a13-4-ride-* 图。');
    if (ridePoses.size < 3) console.log('注意：途中位姿几乎不变（<3 个）——入口导览没在走，读 manifest.ride 的 panel 文案。');
  }

  process.exit(0);
}

main().catch((e) => {
  console.error(`[FATAL] ${e.message}`);
  process.exit(1);
});
