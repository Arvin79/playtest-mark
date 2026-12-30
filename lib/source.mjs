// 认出一个没登记过的 html demo：从哪一层目录开始提供文件、哪些文件算它的源码。用的人只要给一个 html。
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, relative, resolve, sep } from 'node:path';

const CODE = /\.(m?js|css|html?|json|glsl|vert|frag)$/i, LIB = /(^|[\\/])(node_modules|vendor|vendors|libs?|third[-_]?party)([\\/])|\.min\.|(^|[\\/])(three|jquery|phaser|pixi|gsap|babylon)[\w.]*\.m?js$/i;
/** 页面实际用到的代码文件。第三方库不算，AI 不该去改。 */
export const isSource = (root, f) => CODE.test(f) && !LIB.test(relative(root, f)) && statSync(f).size < 20e6;

const refs = (f) => {
  if (!/\.(m?js|css|html?)$/i.test(f) || statSync(f).size > 5e6) return []; const s = readFileSync(f, 'utf8'), R = [], html = /\.html?$/i.test(f);
  for (const re of [html && /<(?:script|link|img|iframe|source|audio|video)\b[^>]*?\s(?:src|href)\s*=\s*["']([^"']+)["']/gi, /(?:\bfrom|\bimport)\s*\(?\s*["']((?:\.{1,2})?\/[^"']+)["']/g, /url\(\s*["']?([^"')]+)["']?\s*\)/g]) if (re) for (const m of s.matchAll(re)) if (!/^([a-z][a-z\d+.-]*:|\/\/|#)|[$`{<]/i.test(m[1])) R.push(m[1]);
  return R;
};
/** 从这一层目录提供文件的话，页面引用的文件有几个找不到。 */
function missing(root, file) {
  const seen = new Set([file]), todo = [file]; let miss = 0;
  while (todo.length && seen.size < 300) {
    const f = todo.pop(), at = 'http://x/' + relative(root, f).split(sep).map(encodeURIComponent).join('/');
    for (const r of refs(f)) { let p; try { p = decodeURIComponent(new URL(r, at).pathname); } catch { continue; } const g = resolve(root, '.' + p); if (seen.has(g)) continue; seen.add(g); if (existsSync(g)) { if (statSync(g).isFile()) todo.push(g); } else miss++; }
  }
  return miss;
}
/** html 可能引用上级目录的文件，或用 / 开头的路径。往上最多找 4 层，取缺文件最少、离 html 最近的那层。 */
export function rootOf(file) {
  let best = dirname(file), least = missing(best, file);
  for (let d = dirname(best), i = 0; least && i < 4 && d !== dirname(d); d = dirname(d), i++) { const n = missing(d, file); if (n < least) { best = d; least = n; } } return best;
}
/** 要先构建才能打开的工程：直接打开只会是白屏，先说清楚。 */
export const needsBuild = (file) => (statSync(file).size < 5e6 && /<script\b[^>]*\ssrc\s*=\s*["'][^"']+\.(tsx?|jsx|vue)["']/i.test(readFileSync(file, 'utf8')));
/** 旁边有 src 文件夹：这个 html 可能是打包出来的，直接改会被下次打包盖掉。 */
export const srcBeside = (file) => { const d = join(dirname(file), 'src'); return existsSync(d) && statSync(d).isDirectory() ? d : ''; };
