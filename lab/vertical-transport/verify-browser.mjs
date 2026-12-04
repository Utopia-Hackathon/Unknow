import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.LAB_PLAYWRIGHT || 'playwright');
const dist = fileURLToPath(new URL('./dist/', import.meta.url));
const out = resolve(process.argv[2] || join(dist, '..', 'artifacts'));
const viewport = { width: 1440, height: 900 };
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'application/javascript' };
await mkdir(out, { recursive: true });

const server = createServer(async (req, res) => {
  const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
  const file = resolve(dist, '.' + (pathname === '/' ? '/index.html' : pathname));
  if (!file.startsWith(resolve(dist) + sep)) return res.writeHead(404).end();
  try {
    const bytes = await readFile(file);
    res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream' });
    res.end(bytes);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${server.address().port}/?debug=1`;
let context;
const errors = [];
const result = { viewport, cases: [], errors };
const report = name => console.log(name);
const feet = ({ foot }) => [foot.x, foot.y, foot.z];
const dist2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const stats = frameTimes => {
  const sorted = frameTimes.slice(-180).sort((a, b) => a - b);
  return {
    frames: sorted.length,
    fpsMedian: +(1000 / sorted[Math.floor(sorted.length / 2)]).toFixed(1),
    p95Ms: +sorted[Math.floor(sorted.length * 0.95)].toFixed(1),
  };
};

try {
  const software = process.env.LAB_SOFTWARE === '1';
  const args = software ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : [];
  context = await chromium.launchPersistentContext(join(out, 'browser-profile'), {
    channel: process.env.LAB_CHANNEL || 'chrome', headless: true, viewport, deviceScaleFactor: 1,
    args: [...args, '--disable-background-timer-throttling', '--disable-renderer-backgrounding'],
  });
  const page = context.pages()[0] || await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('response', response => {
    if (response.status() >= 400 && response.url().startsWith(url.split('/?')[0])) errors.push(response.url());
  });
  const snapshot = () => page.evaluate(() => window.__verticalLab.snapshot());
  const expect = (expr, arg, timeout = 35000) => page.waitForFunction(expr, arg, { timeout, polling: 'raf' });

  async function open() {
    await page.goto(url, { waitUntil: 'load' });
    await expect(() => window.__verticalLab?.snapshot().frames >= 4, null, 16000);
  }
  async function choose(via, id = 'b011', auto = true) {
    await page.locator('#store').selectOption(id);
    await page.locator('label:has(input[value="' + via + '"])').click();
    await page.locator(auto ? '#follow' : '#manual').click();
  }
  async function shot(name) {
    await page.screenshot({ path: join(out, name + '.png'), animations: 'disabled' });
  }

  await open();
  result.renderer = (await snapshot()).renderer;
  await shot('01-剖视总览');
  report('WebGL: ' + result.renderer);
  for (const [index, via] of ['stairs', 'escalator', 'lift'].entries()) {
    if (index > 0) await open();
    const start = await snapshot();
    await choose(via);
    await expect(w => window.__verticalLab.snapshot().foot.surface === w, via, 34000);
    if (via === 'lift') {
      await expect(y => {
        const s = window.__verticalLab.snapshot();
        return s.lift.phase === 'moving' && s.foot.y >= y + 0.50;
      }, start.foot.y);
    } else {
      await expect(y => window.__verticalLab.snapshot().foot.y >= y + 0.4, start.foot.y);
    }
    const mid = await snapshot();
    await shot('0' + (index + 2) + '-' + via);
    await expect(() => window.__verticalLab.snapshot().arrived === 'b011', null, 55000);
    const end = await snapshot();
    assert.equal(end.foot.floor, 'f8');
    assert.equal(end.foot.surface, 'floor');
    assert.ok(mid.foot.y >= start.foot.y && mid.foot.y < end.foot.y);
    assert.deepEqual(end.trail.filter(e => e.name === 'boarded').map(e => e.via), [via]);
    assert.ok(end.trail.some(e => e.name === 'landed' && e.via === via && e.to === 'f8'));
    assert.ok(Math.abs(end.camera[1] - end.foot.y - 1.65) < 1e-7);
    result.cases.push({ via, start: feet(start), inTransit: feet(mid), end: feet(end),
      seconds: +(end.clock - start.clock).toFixed(2), ...stats(end.frameTimes), events: end.trail });
    report(via + ' → b011: ' + JSON.stringify({ end: feet(end), ...stats(end.frameTimes) }));
  }
  await expect(() => {
    const { foot, face, yaw } = window.__verticalLab.snapshot();
    const target = Math.atan2(face[0] - foot.x, face[1] - foot.z);
    return Math.abs(Math.atan2(Math.sin(yaw - target), Math.cos(yaw - target))) < 0.06;
  }, null, 4500);
  await shot('05-到达太二');

  await open();
  await choose('stairs', 'b003');
  await expect(() => window.__verticalLab.snapshot().arrived === 'b003', null, 55000);
  const atOtherStore = await snapshot();
  await page.keyboard.down('s');
  await expect(a => {
    const { x, z } = window.__verticalLab.snapshot().foot;
    return Math.hypot(x - a.x, z - a.z) > 0.22;
  }, atOtherStore.foot, 5000);
  await page.keyboard.up('s');
  const moved = await snapshot();
  assert.equal(moved.foot.floor, 'f8');
  assert.equal(moved.foot.y, atOtherStore.foot.y);
  result.cases.push({ via: 'stairs', secondary: 'b003', manualKey: 'S',
    manualDistance: dist2([moved.foot.x, moved.foot.z], [atOtherStore.foot.x, atOtherStore.foot.z]) });
  report('b003 → manual keyboard movement PASS');

  await open();
  await choose('lift');
  await expect(() => {
    const s = window.__verticalLab.snapshot();
    return s.foot.surface === 'lift' && s.lift.phase === 'moving';
  }, null);
  await page.keyboard.press('Escape');
  await expect(() => {
    const s = window.__verticalLab.snapshot();
    return s.foot.floor === 'f8' && s.foot.surface === 'floor' && !s.drain;
  }, null);
  const released = await snapshot();
  assert.equal(released.arrived, null);
  result.cases.push({ via: 'lift', cancel: 'Escape', result: released.foot, events: released.trail });
  report('Escape during elevator ride → 8F landing PASS');
  assert.deepEqual(errors, []);
} finally {
  await context?.close();
  await new Promise(resolve => server.close(resolve));
  await writeFile(join(out, 'browser-evidence.json'), JSON.stringify(result, null, 2));
}
