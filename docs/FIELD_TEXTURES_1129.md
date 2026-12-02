# field-1129 现场门头贴图到货清单

> 采集：2026-11-29 正弘城现场（队长手机直拍，2844×1599 原始 JPEG）
> 落盘：`public/assets/zhenghongcheng/field-1129/`，统一 1200×900 WebP q82
> 对应：`src/textureManifest.js` 的 `file` 字段（单一真源）

## 一、为什么必须有这份清单

`vite.config.js` 在构建期扫描 `public/assets/zhenghongcheng/field-1129/`，把文件名注入 `__FIELD_TEXTURE_FILES__`；`texturePipeline.storefrontUrl()` 只对这份清单内的文件发请求，**清单外的路径不请求、不报 404，直接静默降级成 Canvas 文字招牌**。

后果很隐蔽：目录为空时，场景看起来「正常运行」，实际上 **8 个门头一张都没生效**。11-29 之前 `field-1129/` 在仓库里是 0 个文件，即为此状态。本单把目录填上，贴图才真正上线。

## 二、到货明细（8 张）

| 槽位 | 店铺 | 源文件 | 落盘文件 | 体积 | 说明 |
| --- | --- | --- | --- | --- | --- |
| s01 | 巴奴毛肚火锅 | `1000040226.jpg` | `s01-banu.webp` | 51 KB | 含「服务不是巴奴的特色，毛肚和菌汤才是」灯箱 |
| s02 | 新太二酸菜鱼 | `1000040230.jpg` | `s02-taier.webp` | 46 KB | 新装版本，「新太二 SICHUAN CUISINE 鲜料川菜」完整 |
| s03 | 曼玉餐厅 | `1000040235.jpg` | `s03-manyu.webp` | 56 KB | 暖光字招牌 + 玻璃门 |
| s05 | 胖哥俩肉蟹煲 | `1000040242.jpg` | `s05-panggeliang.webp` | 144 KB | 同框右侧为「一绪寿喜烧」，本槽只取胖哥俩 |
| s06 | 濱寿司 HAMA-SUSHI | `1000040221.jpg` | `s06-binsushi.webp` | 75 KB | 灯箱完整（は 濱寿司 HAMA-SUSHI） |
| s08 | 豆捞坊 | `1000040261.jpg` | `s08-doulaofang.webp` | 42 KB | 「鲜牛肉火锅 Dollar Shop Beef」完整 |
| s09 | 犇小喜·活鲜火锅自助 | `1000040254.jpg` | `s09-benxiaoxi.webp` | 52 KB | 弧形灯箱，存续确认 |
| s10 | CGV 影城 | `1000040281.jpg` | `s10-cgv.webp` | 74 KB | **本次新增**：灯箱 + NOW SHOWING + IMAX，s10 从文字招牌切真门头 |

合计 540 KB，单张均 ≤ 150 KB（现有 `storefronts/dining` 单张 75–200 KB，量级一致）。

## 三、裁切规则（可复现）

门脸立面目标比例 **4:3**（`texturePipeline.js` 的 `TEX_ASPECT`）。`cropToAspect()` 采用「保高裁两侧」，因此源图若仍为 16:9，会再被切掉左右各 25%，招牌两端容易断字。

所以落盘前就裁成 4:3，避免二次裁切：

1. 按招牌带定纵向窗口高度 `h = H × hp`
2. 宽度取 `w = h × 4/3`，水平居中于招牌中心 `cx`
3. 边界夹取后 `LANCZOS` 缩放到 1200×900，WebP q82

| 槽位 | cx | cy | hp |
| --- | --- | --- | --- |
| s01 | 0.62 | 0.52 | 0.87 |
| s02 | 0.50 | 0.48 | 0.80 |
| s03 | 0.50 | 0.60 | 0.68 |
| s05 | 0.50 | 0.50 | 0.85 |
| s06 | 0.285 | 0.69 | 0.62 |
| s08 | 0.52 | 0.58 | 0.82 |
| s09 | 0.45 | 0.585 | 0.82 |
| s10 | 0.55 | 0.50 | 0.85 |

**已逐张目视校核**：8 张招牌均无断字。s02 首轮右侧偏移切掉「新」、s06 首轮左偏切掉「濱」，均已回调整。

## 四、仍然缺的两处

### s04 —— 品牌替换但无门头（P0）

炉小哥已关店。接替品牌现场口述「朴饱饱」、8F 导览牌登记「朴馆馆」，**但始终没有拍到门头，也没有铺位号证据**。

处理：`s04.file` 保持指向 `field-1129/s04-luxiaoge.webp`（文件不存在 → 静默降级文字招牌），并在 manifest 加注释说明。**不拿 8F 其他店顶替**——249 无刺泡泡在 7F，品牌也对不上。

### s07 —— 现场照 vs 商家效果图（待队长确认）

`s07.file` 现为 `promo/azabu-izakaya-storefront.png`（D008 §2 允许的商家效果图）。11-29 现场拍到 `1000040248.jpg` 麻布实景，清晰度与真实性都更好。**换用需队长确认**，本单不动。

## 五、验收方式

1. `npm run build` 后打开场景，8 个点位应是**真实门头**而非文字招牌
2. DevTools Network 里 `field-1129/*.webp` 全部 200，无 404
3. `node --test src/textureManifest.test.mjs` 8/8 通过（s10 断言已随之更新）
4. 若 s04 位置仍是文字招牌，属预期（缺图合法留空，D013）

## 六、上游素材

原始 JPEG 与逐张判读见 `现场采集台账_1129.md`（8F 10 张 / 7F 14 张 / 6F 19 张 / 5F 13 张，共 56 张）。本单只取 manifest 声明的 8 个槽位，其余 48 张留作背景铺位素材，走 B1 的 `field-1129/bg/` 分支（#107）。

## 七、交付贴图归一（2026-12-02，#118 第 6 项）

现场落盘的 8 张是 **1200×900 原尺寸直转**，体积 43.9–147.9 KB（3.4 倍差）、影调各异；D008 §2 要求统一 **512×384 + 亮度/对比度归一 + 轻微降饱和**，否则门头一排看过去是「拼贴」不是一条商业街。

**不原地重编码**：`field-collection-log.json` 与 `docs/evidence` 里记的是原始 webp 的 `photoSha256`，重编码就把 B 的证据链打断了。因此改成两级：

| 层 | 路径 | 用途 |
| --- | --- | --- |
| 原始证据 | `public/assets/zhenghongcheng/field-1129/*.webp`（及 s07 的 `promo/*-43.webp`） | 只读，不参与渲染；哈希与台账对得上 |
| 交付贴图 | `public/assets/zhenghongcheng/storefront-normalized/<id>.webp` | 512×384、q82，场景实际加载 |

生成命令（可复现，依赖 ImageMagick 7）：

```bash
node scripts/normalize-textures.mjs          # 全量生成
node scripts/normalize-textures.mjs --check  # 只校验产物尺寸/体积
```

处理链：等比放大铺满 4:3 → 居中取景 → `-normalize`（亮度/对比度归一）→ `-modulate 100,96`（降饱和 4%）→ WebP q82。

结果：9 张产物（s04 缺源图，仍静默降级文字招牌），合计 **180 KB**（原图合计 560 KB），全部 512×384。

`src/textureManifest.js` 每条因此多了 `normFile` 字段：`file` 仍是原始证据（**必须与 `data/field-collection-log.json` 的 `manifestFile` 逐字一致**，CI 的 data job 会逐条比对），`normFile` 是场景实际加载的归一幅；两者都在时优先 `normFile`，缺失退回 `file`，再缺就静默走文字招牌。`vite.config.js` 的到货扫描与 `texturePipeline.storefrontUrl()` 的存在性门控同步覆盖 `field-1129/` 与 `storefront-normalized/` 两个目录——归一脚本没跑时不会 404。

> 边界：归一只是**影调与尺寸统一**，不改变门头内容的真实性；s07 仍是商家效果图（D008 §2 允许），s04 仍是缺图。
