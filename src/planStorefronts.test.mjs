import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  STOREFRONT_TARGET_PER_FLOOR,
  selectFloorStorefronts,
  validateStorefrontManifest,
} from './planStorefronts.js';
import { buildPlanFloors } from './planScene.js';
import { STOREFRONT_TEXTURES, storefrontTextureKey } from './storefrontTextureManifest.js';

const rectangle = (x0, z0, x1, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];

test('正式贴图清单按楼层+铺位唯一，并且路径与来源字段完整', () => {
  const checked = validateStorefrontManifest(STOREFRONT_TEXTURES);
  assert.equal(checked.ok, true, checked.errors.join('\n'));
  assert.equal(checked.byKey.size, STOREFRONT_TEXTURES.length);
  assert.equal(
    checked.byKey.get(storefrontTextureKey('f8', 'b011')).file,
    'storefront-normalized/s02.webp',
  );
});

test('重复铺位、越界路径和空来源均被拒绝', () => {
  const duplicate = validateStorefrontManifest([
    { floor: 'f1', blockId: 'b1', name: 'A', file: 'field-1129/a.webp', source: 's', placement: 'p' },
    { floor: 'f1', blockId: 'b1', name: 'B', file: 'promo/b.webp', source: 's', placement: 'p' },
  ]);
  assert.equal(duplicate.ok, false);
  assert.ok(duplicate.errors.some((message) => message.includes('重复')));

  const unsafe = validateStorefrontManifest([
    { floor: 'f2', blockId: 'b2', name: 'C', file: '../secret.webp', source: '', placement: '' },
  ]);
  assert.equal(unsafe.ok, false);
  assert.ok(unsafe.errors.some((message) => message.includes('安全相对路径')));
  assert.ok(unsafe.errors.some((message) => message.includes('source 为空')));
});

test('同一 blockId 在不同楼层不会串图', () => {
  const manifest = [
    { floor: 'f1', blockId: 'b001', name: '一号店', file: 'field-1129/f1.webp', source: 's', placement: 'p' },
    { floor: 'f2', blockId: 'b001', name: '二号店', file: 'field-1129/f2.webp', source: 's', placement: 'p' },
  ];
  const blocks = [{ id: 'b001', kind: 'unit' }];
  const names = { b001: { name: '同名店', kind: 'shop' } };
  assert.equal(selectFloorStorefronts({ floor: 'f1', names, blocks, manifest }).shops[0].texture.file,
    'field-1129/f1.webp');
  assert.equal(selectFloorStorefronts({ floor: 'f2', names, blocks, manifest }).shops[0].texture.file,
    'field-1129/f2.webp');
});

test('每层都能承载五家不同铺位，照片数等于本层有效映射数', () => {
  const floors = ['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8'];
  const manifest = [];
  const expected = {};
  for (const floor of floors) {
    expected[floor] = [];
    for (let index = 0; index < STOREFRONT_TARGET_PER_FLOOR; index += 1) {
      const blockId = `b${index + 1}`;
      const name = `${floor}-商铺-${index + 1}`;
      expected[floor].push({ blockId, name });
      manifest.push({
        floor,
        blockId,
        name,
        file: `field-1129/${floor}-${blockId}.webp`,
        source: 'fixture',
        placement: 'fixture',
      });
    }
  }
  const blocks = Array.from({ length: STOREFRONT_TARGET_PER_FLOOR }, (_, index) => ({
    id: `b${index + 1}`,
    kind: 'unit',
  }));
  for (const floor of floors) {
    const names = Object.fromEntries(expected[floor].map(({ blockId, name }) => [
      blockId,
      { name, kind: 'shop' },
    ]));
    const selection = selectFloorStorefronts({ floor, names, blocks, manifest });
    assert.equal(selection.shops.length, STOREFRONT_TARGET_PER_FLOOR);
    assert.equal(selection.photoCount, STOREFRONT_TARGET_PER_FLOOR);
  }
});

test('真实非 F8 层会生成门面组，清单缺图时仍保留文字招牌承载位', () => {
  const blocks = Array.from({ length: STOREFRONT_TARGET_PER_FLOOR }, (_, index) => ({
    id: `b${index + 1}`,
    kind: 'unit',
    outer: rectangle(5 + index * 9, 4, 11 + index * 9, 10),
  }));
  const names = Object.fromEntries(blocks.map((block, index) => [
    block.id,
    { name: `测试商铺${index + 1}`, kind: 'shop' },
  ]));
  const model = buildPlanFloors([{
    floor: 'f1',
    plan: { blocks: [{ id: 'hull', kind: 'void', outer: rectangle(0, 0, 60, 14), areaPx: 20 }, ...blocks] },
    names,
  }]);
  const floor = model.floors[0];
  const storefronts = floor.group.children.find((child) => child.userData.kind === 'plan-storefronts');
  assert.ok(storefronts);
  assert.equal(storefronts.userData.targetCount, STOREFRONT_TARGET_PER_FLOOR);
  assert.equal(floor.storefronts.visibleCount, STOREFRONT_TARGET_PER_FLOOR);
  assert.equal(floor.storefronts.photoCount, 0, 'Node 无 DOM 时不伪造照片装载');
});

test('F1 的 Tory Burch 与 F2 的 ECCO 都有可追溯清单记录', () => {
  const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
  const checked = validateStorefrontManifest(STOREFRONT_TEXTURES);
  const f1 = read('../data/plans/f1/names.json').blocks.b006.name;
  const f2 = read('../data/plans/f2/names.json').blocks.b008.name;
  assert.equal(checked.byKey.get('f1:b006').name, f1);
  assert.equal(checked.byKey.get('f2:b008').name, f2);
});
