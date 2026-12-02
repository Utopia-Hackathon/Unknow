// 门头贴图映射的**单一真源**（Issue #43 / C-05）。
//
// 11-29 素材到货后，只改这个文件的 file 字段，场景自动从「文字招牌」切成真门头——
// 不改渲染代码、不重调坐标。key 用店铺 id，**不用店名**：店名改一次全表就废。
// id 与 data/stores.json、docs/STORES_CANDIDATES.md v2.1 一一对应。
//
// 两级路径（#118 第 6 项 / D008 §2）：
//   file    = 现场原始证据（1200×900 直转）。**必须与 data/field-collection-log.json 的
//             manifestFile 逐字一致**——那份日志按 sha256 记的就是这张原图，改路径/重编码都会断链。
//   normFile = 交付贴图（512×384 + 亮度/对比度归一 + 轻微降饱和，scripts/normalize-textures.mjs 生成）。
//             场景实际加载它；缺失时退回文字招牌，不会 404。
//
// 相对路径均相对于 public/assets/zhenghongcheng/
// source 按真实性声明写清楚；媒体图/百度图一律不进交付贴图（D013 §2）。
// dryRunFile 只用于 ?textures=dryrun 管线自测，**默认模式绝不加载**。

export const TEXTURES = {
  s01: {
    file: 'field-1129/s01-banu.webp',
    normFile: 'storefront-normalized/s01.webp',
    source: '现场 2026-11-29',
    fallback: 'sign',
    dryRunFile: 'storefronts/dining/banu-hotpot-1.jpg',
  },
  s02: {
    file: 'field-1129/s02-taier.webp',
    normFile: 'storefront-normalized/s02.webp',
    source: '现场 2026-11-29',
    fallback: 'sign',
    dryRunFile: null, // 媒体图里也没有太二
  },
  s03: {
    file: 'field-1129/s03-manyu.webp',
    normFile: 'storefront-normalized/s03.webp',
    source: '现场 2026-11-29',
    fallback: 'sign',
    dryRunFile: 'storefronts/dining/manyu-1.jpg',
  },
  s04: {
    // 炉小哥已关店（11-29 现场确认）。接替品牌现场口述「朴饱饱」、导览牌登记「朴馆馆」，
    // 但**始终未拍到门头**，也没有铺位号证据，因此文件缺失、静默降级文字招牌。
    // 不拿同层其他店（如 8F 无刺泡泡）顶替——品牌对不上。见 #107 P0。
    file: 'field-1129/s04-luxiaoge.webp',
    normFile: 'storefront-normalized/s04.webp',
    source: '现场 2026-11-29',
    fallback: 'sign',
    dryRunFile: 'storefronts/dining/luxiaoge-bbq-1.jpg',
  },
  s05: {
    file: 'field-1129/s05-panggeliang.webp',
    normFile: 'storefront-normalized/s05.webp',
    source: '现场 2026-11-29',
    fallback: 'sign',
    dryRunFile: null,
  },
  s06: {
    file: 'field-1129/s06-binsushi.webp',
    normFile: 'storefront-normalized/s06.webp',
    source: '现场 2026-11-29',
    fallback: 'sign',
    dryRunFile: null,
  },
  s07: {
    // 麻布用商家效果图（D008 §2 允许）。原图 568×640 竖幅，管线按 4:3 只取竖向中段 66.6%，
    // 会把「Azabu」整行与「麻」上半切掉（2026-11-30 实测）；故预裁 4:3 落盘，再走归一出交付图。
    // 现场 1000040248 构图不合格（招牌贴底、上方 60% 是墙），暂不替换，已列补拍。
    file: 'promo/azabu-izakaya-storefront-43.webp',
    normFile: 'storefront-normalized/s07.webp',
    source: 'promo 商家效果图 4:3 预裁（D008 §2 允许）',
    fallback: 'sign',
    dryRunFile: null,
  },
  s08: {
    file: 'field-1129/s08-doulaofang.webp',
    normFile: 'storefront-normalized/s08.webp',
    source: '现场 2026-11-29',
    fallback: 'sign',
    dryRunFile: null,
  },
  s09: {
    file: 'field-1129/s09-benxiaoxi.webp',
    normFile: 'storefront-normalized/s09.webp',
    source: '现场 2026-11-29',
    fallback: 'sign',
    dryRunFile: null,
  },
  s10: {
    // 11-29 现场拍到 CGV 门头（灯箱 + NOW SHOWING + IMAX），已落 field-1129/s10-cgv.webp。
    // 从「文字招牌降级」切换为真门头；fallback 仍保留 sign，文件缺失时自动退回。
    file: 'field-1129/s10-cgv.webp',
    normFile: 'storefront-normalized/s10.webp',
    source: '现场 2026-11-29',
    fallback: 'sign',
    dryRunFile: null,
  },
};

// v2.1 的 10 个 id，顺序固定。单测会断言这个表不多不少正好这些 key。
export const TEXTURE_IDS = ['s01', 's02', 's03', 's04', 's05', 's06', 's07', 's08', 's09', 's10'];

export const DRYRUN_QUERY = 'textures=dryrun';

export function isDryRun() {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('textures') === 'dryrun';
}
