import { defineConfig } from 'vite';
import { existsSync, cpSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { STOREFRONT_TEXTURES, storefrontTextureKey } from './src/storefrontTextureManifest.js';

const STORES_JSON = resolve(process.cwd(), 'data/stores.json');
const TEXTURE_ROOT = resolve(process.cwd(), 'public/assets/zhenghongcheng');
// 现场原图（证据，不直接进场景）与归一幅（交付贴图，512×384）两个目录都要扫。
const TEXTURE_DIRS = ['field-1129', 'storefront-normalized'];

// Embed only named, sourced demonstration photos so standalone file:// works offline.
function inlinePlanPhotos() {
  const photos = {};
  for (const entry of STOREFRONT_TEXTURES) {
    const path = resolve(TEXTURE_ROOT, entry.file);
    if (!existsSync(path)) continue;
    const ext = entry.file.split('.').pop().toLowerCase();
    const mime = ext === 'png' ? 'image/png' : ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : 'image/webp';
    const dataUrl = `data:${mime};base64,${readFileSync(path).toString('base64')}`;
    photos[storefrontTextureKey(entry.floor, entry.blockId)] = dataUrl;
    // 兼容 F8 样板模块仍用 blockId 读取的旧键；新模块统一使用 floor:blockId。
    if (entry.floor === 'f8' && !photos[entry.blockId]) photos[entry.blockId] = dataUrl;
  }
  return photos;
}

// 11-29 现场门头图的实际到货清单。
// 交付贴图由 textureManifest.js 的 normFile 指向 storefront-normalized/*.webp（归一幅），
// 原始证据在 field-1129/（manifest.file）；两者都可能缺（拍摄不全、归一脚本没跑）。
// 不存在的文件不去请求——浏览器会把 404 记成 console.error，JS 拦不住，
// 而 FREEZE_CHECKLIST 把「演示时弹错」列为阻塞级。缺图静默走文字招牌即可。
function listFieldTextures() {
  const out = [];
  for (const dir of TEXTURE_DIRS) {
    const abs = resolve(TEXTURE_ROOT, dir);
    if (!existsSync(abs)) continue;
    try {
      for (const f of readdirSync(abs)) {
        if (/\.(webp|png|jpe?g)$/i.test(f)) out.push(`${dir}/${f}`);
      }
    } catch { /* 目录不可读就当没有 */ }
  }
  return out.sort();
}

// Demo-only single-file build for restricted embedded browsers. Some in-app
// browsers block local fetch() even for file:// siblings; bundle the small
// JSON contracts into the page so the model is still visible there.
function inlinePlanData() {
  return {
    name: 'inline-plan-data',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        const data = {};
        const rootDir = resolve(process.cwd(), 'data/plans');
        const calibration = resolve(rootDir, 'CALIBRATION.json');
        if (existsSync(calibration)) {
          data.CALIBRATION = JSON.parse(readFileSync(calibration, 'utf8'));
        }
        for (let floor = 1; floor <= 8; floor++) {
          const id = `f${floor}`;
          const base = resolve(rootDir, id);
          const planFile = resolve(base, 'plan.json');
          const namesFile = resolve(base, 'names.json');
          if (!existsSync(planFile)) continue;
          data[id] = { plan: JSON.parse(readFileSync(planFile, 'utf8')) };
          if (existsSync(namesFile)) data[id].names = JSON.parse(readFileSync(namesFile, 'utf8'));
        }
        const payload = JSON.stringify(data).replace(/</g, '\\u003c');
        return html.replace(
          '</body>',
          `<script id="inline-plan-data" type="application/json">${payload}</script></body>`,
        );
      },
    },
  };
}

function inlineStoresData() {
  return {
    name: 'inline-stores-data',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        const file = resolve(process.cwd(), 'data/stores.json');
        if (!existsSync(file)) return html;
        const payload = JSON.stringify(JSON.parse(readFileSync(file, 'utf8'))).replace(/</g, '\\u003c');
        return html.replace(
          '</body>',
          `<script id="inline-stores-data" type="application/json">${payload}</script></body>`,
        );
      },
    },
  };
}

// B-01 的 data/stores.json 在项目根目录、不在 public/ 下，
// vite build 不会自动把它拷进 dist —— 上线后 fetch 会 404。
// 这里在构建结束时把 data/ 一起拷进 dist/data/，契约里的路径因此保持不变。
function copyDataDir() {
  return {
    name: 'copy-data-dir',
    apply: 'build',
    closeBundle() {
      const src = resolve(process.cwd(), 'data');
      if (existsSync(src)) {
        cpSync(src, resolve(process.cwd(), 'dist/data'), { recursive: true });
      }
    },
  };
}

// E-02: 把体积固定的 three 依赖从业务代码里拆出来。
// Vite 8 走 rolldown，分包字段是 build.rolldownOptions.output.codeSplitting，
// 不是老版本的 build.rollupOptions.output.manualChunks。
export default defineConfig({
  base: './',
  // 构建期告知前端「数据文件 / 现场贴图在不在」：不存在就不请求，
  // 否则线上会留 404（浏览器记的 console 错误无法被 catch 吞掉）。
  define: {
    __HAS_STORES_DATA__: JSON.stringify(existsSync(STORES_JSON)),
    __FIELD_TEXTURE_FILES__: JSON.stringify(listFieldTextures()),
    __PLAN_STOREFRONT_PHOTOS__: JSON.stringify(inlinePlanPhotos()),
  },
  plugins: [copyDataDir(), inlinePlanData(), inlineStoresData()],
  build: {
    target: 'es2019',
    outDir: 'dist',
    // 多页面：index.html 是主演示；plan.html 是 D015 平面建模预览（吃 data/plans/*/plan.json）
    rolldownOptions: {
      input: {
        main: resolve(process.cwd(), 'index.html'),
        plan: resolve(process.cwd(), 'plan.html'),
        legacy: resolve(process.cwd(), 'legacy.html'),
      },
      output: {
        codeSplitting: {
          groups: [
            // three 数学/几何内核（1.47MB 源码）：单独成块，业务改动不影响其哈希。
            {
              name: 'three-core',
              test: /node_modules[\\/]three[\\/]build[\\/]three[.]core[.]js/,
            },
            // three WebGL 渲染层（658KB 源码）：与内核分开，避免单块超 500kB 告警线。
            {
              name: 'three-webgl',
              test: /node_modules[\\/]three[\\/]build[\\/]/,
            },
            // three 附加模块（OrbitControls 等）：版本升级频率与核心不同，独立成块。
            {
              name: 'three-addons',
              test: /node_modules[\\/]three[\\/]examples[\\/]/,
            },
          ],
        },
      },
    },
  },
});
