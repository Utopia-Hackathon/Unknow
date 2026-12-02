import test from 'node:test';
import assert from 'node:assert/strict';
import { TEXTURES, TEXTURE_IDS } from './textureManifest.js';
import { verifyImage, detectFormat } from './imageFormat.js';

// Issue #43 验收：映射表与 v2.1 id 对齐 + 假 PNG 拦截。

test('TEXTURES 10 条与 v2.1 id 一一对应', () => {
  const keys = Object.keys(TEXTURES).sort();
  assert.deepEqual(keys, [...TEXTURE_IDS].sort());
  assert.equal(keys.length, 10);
});

test('每条 file 为 null 或安全相对路径', () => {
  for (const [id, entry] of Object.entries(TEXTURES)) {
    assert.ok(typeof entry.source === 'string' || entry.source === null, `${id} source 类型不对`);
    if (entry.file != null) {
      assert.ok(typeof entry.file === 'string' && entry.file.length > 0, `${id} file 为空串`);
      assert.ok(!entry.file.startsWith('/') && !entry.file.includes('..'), `${id} file 不是安全相对路径：${entry.file}`);
      // 交付贴图绝不指向 storefronts（第三方媒体图）
      assert.ok(!entry.file.startsWith('storefronts/'), `${id} 交付贴图指向媒体图，违反 D013`);
    }
  }
});

test('CGV 已切现场门头，麻布走 promo 效果图', () => {
  // 11-29 现场拍到 CGV 灯箱后，s10 从「文字招牌降级」切为真门头；缺图时仍可退回 sign。
  // file 是原始证据（与 field-collection-log 的 manifestFile 逐字一致），normFile 才是交付图。
  assert.equal(TEXTURES.s10.file, 'field-1129/s10-cgv.webp', 'CGV 现场照已到，应使用真门头');
  assert.equal(TEXTURES.s10.normFile, 'storefront-normalized/s10.webp', '交付贴图应是 512×384 归一幅');
  assert.equal(TEXTURES.s10.source, '现场 2026-11-29');
  assert.equal(TEXTURES.s10.fallback, 'sign', '文件缺失时仍应退回文字招牌');
  assert.ok(TEXTURES.s07.file.startsWith('promo/'), '麻布原始素材应是 promo 商家效果图');
});

test('交付贴图与原始证据分离（file 保原图，normFile 指归一幅）', () => {
  for (const [id, entry] of Object.entries(TEXTURES)) {
    assert.ok(entry.normFile, `${id} 缺 normFile：场景会退回未归一的原图`);
    assert.ok(entry.normFile.startsWith('storefront-normalized/'), `${id} normFile 应指向归一幅`);
    assert.notEqual(entry.normFile, entry.file, `${id} 交付图不能等于原始证据`);
  }
});

test('dryRunFile 最多指向参考素材，不作为交付贴图', () => {
  for (const entry of Object.values(TEXTURES)) {
    if (entry.dryRunFile) {
      assert.ok(entry.dryRunFile.startsWith('storefronts/'), `参考素材应来自 storefronts/：${entry.dryRunFile}`);
      assert.notEqual(entry.dryRunFile, entry.file);
    }
  }
});

// —— 假 PNG 拦截 ——

function bytes(...values) { return new Uint8Array(values); }

test('魔数识别 PNG / JPEG / WEBP', () => {
  assert.equal(detectFormat(bytes(0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0))?.fmt, 'png');
  assert.equal(detectFormat(bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0))?.fmt, 'jpeg');
  const webp = new Uint8Array(12);
  webp.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
  webp.set([0x57, 0x45, 0x42, 0x50], 8); // WEBP
  assert.equal(detectFormat(webp)?.fmt, 'webp');
});

test('假 PNG（实为 WEBP）被拦下并给出可读原因', () => {
  const fake = new Uint8Array(16);
  fake.set([0x52, 0x49, 0x46, 0x46], 0);
  fake.set([0x57, 0x45, 0x42, 0x50], 8);
  const result = verifyImage(fake, 's01-banu.png');
  assert.equal(result.ok, false);
  assert.match(result.reason, /魔数与后缀不符/);
});

test('HTML fallback 被拦下，不是静默黑块', () => {
  const html = new TextEncoder().encode('<!DOCTYPE html><html>...</html>');
  const result = verifyImage(html, 's01-banu.webp');
  assert.equal(result.ok, false);
  assert.match(result.reason, /无法识别/);
});

test('合法后缀通过校验', () => {
  const png = bytes(0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0);
  assert.equal(verifyImage(png, 's01.webp').ok, false, 'PNG 冒充 webp 应被拦');
  assert.equal(verifyImage(png, 's01.png').ok, true);
});
