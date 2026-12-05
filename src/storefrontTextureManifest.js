// 分层商铺门面贴图的单一真源。
//
// 每条记录同时绑定楼层和平面块，避免同名品牌跨层串图。图片可以是现场原图、
// 归一交付图或已获准使用的商家效果图；空间位置仍以 names.json 的块为准。
// 现场照片只能证明品牌门头存在，不能自动证明它属于某个平面块，因此 placement
// 明确记录本项目的落位依据，不把 model-fit 冒充米制实测。

export const STOREFRONT_TEXTURES = Object.freeze([
  {
    floor: 'f1',
    blockId: 'b006',
    name: 'Tory Burch',
    file: 'field-1129/bg/f1f2-tory-burch-16.webp',
    source: '2026-11-29 现场实拍',
    placement: 'plan-label + model-fit',
  },
  {
    floor: 'f2',
    blockId: 'b008',
    name: 'ECCO',
    file: 'field-1129/bg/f1f2-ecco-02.webp',
    source: '2026-11-29 现场实拍',
    placement: 'floor-guide-L208 + plan-label',
  },
  {
    floor: 'f7',
    blockId: 'b002',
    name: '麻布食堂',
    file: 'promo/azabu-izakaya-storefront-43.webp',
    source: '商家效果图 4:3 预裁',
    placement: 'floor-guide-L708 + plan-label',
  },
  {
    floor: 'f8',
    blockId: 'b011',
    name: '太二酸菜鱼',
    file: 'storefront-normalized/s02.webp',
    source: '2026-11-29 现场实拍',
    placement: 'plan-frontage + model-fit',
  },
  {
    floor: 'f8',
    blockId: 'b004',
    name: '曼玉',
    file: 'storefront-normalized/s03.webp',
    source: '2026-11-29 现场实拍',
    placement: 'plan-frontage + model-fit',
  },
  {
    floor: 'f8',
    blockId: 'b010',
    name: '胖哥俩',
    file: 'storefront-normalized/s05.webp',
    source: '2026-11-29 现场实拍',
    placement: 'plan-frontage + model-fit',
  },
]);

export function storefrontTextureKey(floor, blockId) {
  return `${String(floor || '').trim()}:${String(blockId || '').trim()}`;
}
