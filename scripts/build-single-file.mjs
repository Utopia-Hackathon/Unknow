import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { rolldown } from 'rolldown';

const root = process.cwd();
const dist = resolve(root, 'dist');

function extractEntries(html) {
  const scripts = [...html.matchAll(/<script[^>]+src="\.\/assets\/([^"]+)"[^>]*><\/script>/g)];
  const styles = [...html.matchAll(/<link[^>]+rel="stylesheet"[^>]+href="\.\/assets\/([^"]+)"[^>]*>/g)];
  return {
    scripts: scripts.map((match) => ({ line: match[0], file: match[1] })),
    styles: styles.map((match) => ({ line: match[0], file: match[1] })),
  };
}

async function main() {
  const source = readFileSync(resolve(dist, 'index.html'), 'utf8');
  const { scripts, styles } = extractEntries(source);
  if (scripts.length !== 1) throw new Error(`expected one entry script, got ${scripts.length}`);

  const bundle = await rolldown({ input: resolve(dist, 'assets', scripts[0].file) });
  const { output } = await bundle.generate({ format: 'iife', minify: true });
  const chunk = output.find((item) => item.type === 'chunk');
  if (!chunk) throw new Error('rolldown produced no chunk');

  let html = source.replace(scripts[0].line, '');
  // 根入口用这段脚本把 file:// 重定向到 dist/；单文件交付会离开 dist，
  // 必须清掉，否则双击改名后的独立文件会再次寻找不存在的 ./dist/index.html。
  html = html.replace(/<script id="root-file-redirect">[\s\S]*?<\/script>\s*/, '');
  if (html.includes('id="root-file-redirect"')) {
    throw new Error('standalone HTML still contains the root file:// redirect');
  }
  html = html.replace(/<link[^>]+rel="modulepreload"[^>]*>/g, '');
  for (const style of styles) {
    const css = readFileSync(resolve(dist, 'assets', style.file), 'utf8').replace(/<\/style/gi, '<\\/style');
    html = html.replace(style.line, `<style>${css}</style>`);
  }

  const encoded = Buffer.from(chunk.code, 'utf8').toString('base64url');
  const launcher = `<script id="single-file-app" type="text/plain">${encoded}</script>`
    + '<script>eval(new TextDecoder().decode(Uint8Array.from(atob(document.getElementById("single-file-app").textContent.trim().replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0))));</script>';
  html = html.replace('</body>', `${launcher}</body>`);
  html = html.replace('<title>正弘城 3D 数智商圈 · 新建模</title>', '<title>正弘城 3D 数智商圈 · 新建模（单文件）</title>');
  writeFileSync(resolve(dist, '新建模-单文件.html'), html);
  writeFileSync(resolve(dist, 'index.html'), html);
  console.log(`wrote dist/新建模-单文件.html and replaced dist/index.html (${Buffer.byteLength(html)} bytes)`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
