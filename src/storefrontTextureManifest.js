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
    file: 'field-1129/bg-crop/f1f2-tory-burch-16.webp',
    source: '2026-11-29 现场实拍（bg-crop 裁切版）',
    placement: 'plan-label + model-fit',
  },
  {
    floor: 'f2',
    blockId: 'b008',
    name: 'ECCO',
    file: 'field-1129/bg-crop/f1f2-ecco-02.webp',
    source: '2026-11-29 现场实拍（bg-crop 裁切版）',
    placement: 'floor-guide-L208 + plan-label',
  },
  {
    floor: 'f7',
    blockId: 'b002',
    name: '麻布食堂',
    file: 'field-1129/s07-azabu-field.webp',
    source: '2026-11-29 现场实拍（麻食堂，提亮去眩光裁切 4:3）',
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
  // —— 以下 23 条为 #148 补充（1–5F 背景铺位 bg-crop 裁切版，2026-12-06 入库）——
  // 品牌真实（照片门头上自带招牌字），块归属按「离中庭近 + 面宽 3–6m + 实体块」启发式分配，
  // 未经米制实测（posVerified=false）；与 main 原有条目键冲突处一律以 main 判定为准（详见 PR 说明）。
  // 放弃清单（不入表，避免编造品牌/覆盖他人判定）：
  //   f1-b039（Tory Burch 照片已被 main 用于 b006，不重复贴）
  //   f5-b005（main names: Under Armour，ASICS 照片不覆盖其归属）
  //   f4-b045（裁图实为 Levi's，非初判波司登，源名 atrium-05 存疑）
  //   f3-b040 / f4-b028 unknown-00（照片品牌可辨后 b028 已入，b040 维持 unknown 不入）
  {
    floor: 'f1',
    blockId: 'b049',
    name: 'DIOR',
    file: 'field-1129/bg-crop/f1f2-dior-18.webp',
    source: '2026-11-29 现场实拍（bg-crop 裁切版）',
    placement: 'photo-sign + heuristic block (posVerified=false)',
  },
  {
    floor: 'f1',
    blockId: 'b058',
    name: 'Guerlain',
    file: 'field-1129/bg-crop/f1f2-guerlain-20.webp',
    source: '2026-11-29 现场实拍（bg-crop 裁切版）',
    placement: 'photo-sign + heuristic block (posVerified=false)',
  },
  {
    floor: 'f1',
    blockId: 'b022',
    name: 'SK-II',
    file: 'field-1129/bg-crop/f1f2-skii-17.webp',
    source: '2026-11-29 现场实拍（bg-crop 裁切版）',
    placement: 'photo-sign + heuristic block (posVerified=false)',
  },
  {
    floor: 'f2',
    blockId: 'b013',
    name: 'HOKA',
    file: 'field-1129/bg-crop/f1f2-hoka-03.webp',
    source: '2026-11-29 现场实拍（bg-crop 裁切版）',
    placement: 'photo-sign + heuristic block (posVerified=false)',
  },
  {
    floor: 'f2',
    blockId: 'b014',
    name: 'KOLON SPORT',
    file: 'field-1129/bg-crop/f1f2-kolon-sport-06.webp',
    source: '2026-11-29 现场实拍（bg-crop 裁切版）',
    placement: 'photo-sign + heuristic block (posVerified=false)',
  },
  {
    floor: 'f2',
    blockId: 'b006',
    name: 'Polo Ralph Lauren',
    file: 'field-1129/bg-crop/f1f2-polo-ralph-lauren-05.webp',
    source: '2026-11-29 现场实拍（bg-crop 裁切版）',
    placement: 'photo-sign + heuristic block (posVerified=false)',
  },
  {
    floor: 'f2',
    blockId: 'b007',
    name: 'Sandro',
    file: 'field-1129/bg-crop/f1f2-sandro-09.webp',
    source: '2026-11-29 现场实拍（bg-crop 裁切版）',
    placement: 'photo-sign + heuristic block (posVerified=false)',
  },
  {
    floor: 'f2',
    blockId: 'b010',
    name: 'The North Face',
    file: 'field-1129/bg-crop/f1f2-the-north-face-07.webp',
    source: '2026-11-29 现场实拍（bg-crop 裁切版）',
    placement: 'photo-sign + heuristic block (posVerified=false)',
  },
  {
    floor: 'f3',
    blockId: 'b036',
    name: 'BLUE ERDOS',
    file: 'field-1129/bg-crop/f3-blue-erdos-03.webp',
    source: '2026-11-29 现场实拍（bg-crop 裁切版）',
    placement: 'photo-sign + heuristic block (posVerified=false)',
  },
  {
    floor: 'f3',
    blockId: 'b041',
    name: 'DIAMOND DAZZLE',
    file: 'field-1129/bg-crop/f3-diamond-dazzle-04.webp',
    source: '2026-11-29 现场实拍（bg-crop 裁切版）',
    placement: 'photo-sign + heuristic block (posVerified=false)',
  },
  {
    floor: 'f3',
    blockId: 'b020',
    name: 'GOELIA',
    file: 'field-1129/bg-crop/f3-goelia-08.webp',
    source: '2026-11-29 现场实拍（bg-crop 裁切版）',
    placement: 'photo-sign + heuristic block (posVerified=false)',
  },
  {
    floor: 'f3',
    blockId: 'b014',
    name: 'LIFENG',
    file: 'field-1129/bg-crop/f3-lifeng-02.webp',
    source: '2026-11-29 现场实拍（bg-crop 裁切版）',
    placement: 'photo-sign + heuristic block (posVerified=false)',
  },
  {
    floor: 'f3',
    blockId: 'b007',
    name: 'OCHIRLY',
    file: 'field-1129/bg-crop/f3-ochirly-06.webp',
    source: '2026-11-29 现场实拍（bg-crop 裁切版）',
    placement: 'photo-sign + heuristic block (posVerified=false)',
  },
  {
    floor: 'f3',
    blockId: 'b034',
    name: 'SHOES GALLERY',
    file: 'field-1129/bg-crop/f3-shoes-gallery-07.webp',
    source: '2026-11-29 现场实拍（bg-crop 裁切版）',
    placement: 'photo-sign + heuristic block (posVerified=false)',
  },
  {
    floor: 'f4',
    blockId: 'b021',
    name: 'indicia',
    file: 'field-1129/bg-crop/f4-indicia-03.webp',
    source: '2026-11-29 现场实拍（bg-crop 裁切版）',
    placement: 'photo-sign + heuristic block (posVerified=false)',
  },
  {
    floor: 'f4',
    blockId: 'b004',
    name: 'MO&CO.',
    file: 'field-1129/bg-crop/f4-moco-01.webp',
    source: '2026-11-29 现场实拍（bg-crop 裁切版）',
    placement: 'photo-sign + heuristic block (posVerified=false)',
  },
  {
    floor: 'f4',
    blockId: 'b013',
    name: 'iF REAL',
    file: 'field-1129/bg-crop/f4-ifreal-07.webp',
    source: '2026-11-29 现场实拍（bg-crop 裁切版）',
    placement: 'photo-sign + heuristic block (posVerified=false)',
  },
  {
    floor: 'f4',
    blockId: 'b028',
    name: '全棉时代 Purcotton',
    file: 'field-1129/bg-crop/f4-unknown-00.webp',
    source: '2026-11-29 现场实拍（bg-crop 裁切版，门头招牌可辨）',
    placement: 'photo-sign + heuristic block (posVerified=false)',
  },
  {
    floor: 'f5',
    blockId: 'b018',
    name: 'little MO&CO.',
    file: 'field-1129/bg-crop/f5-little-moco-07.webp',
    source: '2026-11-29 现场实拍（bg-crop 裁切版）',
    placement: 'photo-sign + heuristic block (posVerified=false)',
  },
  {
    floor: 'f5',
    blockId: 'b016',
    name: 'oh my head',
    file: 'field-1129/bg-crop/f5-oh-my-head-31.webp',
    source: '2026-11-29 现场实拍（bg-crop 裁切版）',
    placement: 'photo-sign + heuristic block (posVerified=false)',
  },
  {
    floor: 'f5',
    blockId: 'b023',
    name: 'PEACEBIRD',
    file: 'field-1129/bg-crop/f5-peacebird-18.webp',
    source: '2026-11-29 现场实拍（bg-crop 裁切版）',
    placement: 'photo-sign + heuristic block (posVerified=false)',
  },
  {
    floor: 'f5',
    blockId: 'b010',
    name: 'RAPIDO',
    file: 'field-1129/bg-crop/f5-rapido-25.webp',
    source: '2026-11-29 现场实拍（bg-crop 裁切版）',
    placement: 'photo-sign + heuristic block (posVerified=false)',
  },
  {
    floor: 'f5',
    blockId: 'b021',
    name: 'SKECHERS',
    file: 'field-1129/bg-crop/f5-skechers-21.webp',
    source: '2026-11-29 现场实拍（bg-crop 裁切版）',
    placement: 'photo-sign + heuristic block (posVerified=false)',
  },
]);

export function storefrontTextureKey(floor, blockId) {
  return `${String(floor || '').trim()}:${String(blockId || '').trim()}`;
}
