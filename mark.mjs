// 跑测标记：node mark.mjs [html 路径 | 网址 | targets.json 里的 id]
//          node mark.mjs status <跑测目录> <编号> done|ask|skip "说明"     （AI 改完回写）
//          node mark.mjs mcp [端口]                                     （AI 客户端自己启动，边说边改）
// 只监听本机。被测 html 原样不动，标记层在返回页面时临时加进去。
import { spawn } from 'node:child_process';
import { constants, homedir, setPriority } from 'node:os';
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { basename, dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAsr } from './lib/asr.mjs';
import { createChrome, openOwn } from './lib/chrome.mjs';
import { archived, createFeed, queued } from './lib/feed.mjs';
import { ACTIONS, keysOf, setKey } from './lib/keys.mjs';
import { runMcp } from './lib/mcp.mjs';
import { createFinder, writeReport } from './lib/report.mjs';
import { isSource, needsBuild, rootOf, srcBeside } from './lib/source.mjs';

const here = dirname(fileURLToPath(import.meta.url)), self = join(here, 'mark.mjs'), PORT = (process.argv[2] === 'mcp' && +process.argv[3]) || +process.argv.find((x) => /^--port=\d+$/.test(x))?.slice(7) || +process.env.MARK_PORT || 8850, SESS = resolve(process.env.MARK_SESSIONS || join(here, 'sessions'));
const CONF = process.env.MARK_TARGETS || join(here, 'targets.json'), conf = { words: '', targets: [], ...(existsSync(CONF) && JSON.parse(readFileSync(CONF, 'utf8'))) };
const HOME = (process.env.MARK_HOME || conf.home || join(here, 'data')).replaceAll('\\', '/');   // 缓存：浏览器配置、临时文件。默认跟着工具目录走
const ORIGIN = `http://localhost:${PORT}`, API = '/__mark/', RECENT = join(SESS, 'recent.json'), KEYF = join(SESS, '快捷键.json');
const NODE = /fnm_multishells/i.test(process.execPath) ? realpathSync.native(process.execPath) : process.execPath;   // fnm 给的是临时链接，关掉命令行就没了，要换成真实位置
const BACK = `"${NODE}" "${self}" status${PORT === 8850 ? '' : ` --port=${PORT}`}`;   // 清单里让 AI 回写用的命令
const json = (f, d) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return d; } };
/** 别的程序（AI、编辑器、杀毒）正在读这个文件时，Windows 不让替换，等一下再试 */
const save = (f, s) => { writeFileSync(f + '.tmp', s); for (let i = 0; ; i++) try { return renameSync(f + '.tmp', f); } catch (e) { if (i >= 25 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20); } };

const keys = () => keysOf(json(KEYF));

// ── 跑测记录
const loaded = new Map(), pad = (n) => String(n).padStart(2, '0'), safeName = (s) => s.replace(/[\\/:*?"<>|\s]+/g, '-').slice(0, 40);
const getSession = (id) => { if (!/^[^\\/]+$/.test(id) || id.startsWith('.')) return null; if (!loaded.has(id)) { const s = json(join(SESS, id, 'marks.json')); if (!s) return null; loaded.set(id, s); freshen(s); } return takeBack(loaded.get(id)); };
/** 从盘上读回来的：转写到一半工具被关掉的，不会再有人接着转；整个文件夹搬过的，清单里的命令要换成现在的位置 */
function freshen(s) {
  const stuck = s.marks.filter((m) => m.asr === 'busy'); for (const m of stuck) if (m.text) m.asr = 'ok'; else Object.assign(m, { asr: 'error', asrError: '工具中途关了' });
  let md = ''; try { md = readFileSync(join(SESS, s.id, '清单.md'), 'utf8'); } catch {} if (stuck.length || !md.includes(`${BACK} "${join(SESS, s.id)}"`)) store(s);
}
/** 任何 AI 都可以把处理结果写进这一轮的 回写.json；文件变了就收进来。 */
function takeBack(s) {
  let t; try { t = statSync(join(SESS, s.id, '回写.json')).mtimeMs; } catch { return s; } if (t === s.back) return s; const o = json(join(SESS, s.id, '回写.json')); if (!o) return s;   // 还没写完，下次再看
  s.back = t; for (const [n, r] of Object.entries(o)) { const m = s.marks.find((x) => x.n === +n); if (m && ['todo', 'done', 'ask', 'skip'].includes(r?.status)) Object.assign(m, { status: r.status, reply: String(r.reply ?? '') }); } store(s); return s;
}
const store = (s) => { const dir = join(SESS, s.id); save(join(dir, 'marks.json'), JSON.stringify(s, null, 1)); writeReport(dir, s, BACK); };

const args = process.argv.slice(2).filter((x) => !/^--port=/.test(x));
if (args[0] === 'status') {
  const [, dir, n, st, reply = ''] = args; if (!['todo', 'done', 'ask', 'skip'].includes(st)) { console.error('状态只能是 todo / done / ask / skip'); process.exit(1); }
  const id = basename(resolve(dir)), up = await fetch(`${ORIGIN}${API}api/mark?s=${encodeURIComponent(id)}&n=${n}`, { method: 'PATCH', body: JSON.stringify({ status: st, reply }) }).catch(() => null);   // 服务开着就让它写，免得两边互相覆盖
  if (up && !up.ok) { console.error(await up.text()); process.exit(1); }
  if (!up) { const s = getSession(id), m = s?.marks.find((x) => x.n === +n); if (!m) { console.error(`没有找到第 ${n} 条`); process.exit(1); } Object.assign(m, { status: st, reply }); store(s); }
  console.log(`第 ${n} 条 → ${st}`); process.exit(0);
}

if (args[0] === 'mcp') await runMcp({ api: `${ORIGIN}${API}api/`, self, port: PORT, version: '1.1.8' });

// ── 被测对象
let target = null, session = null, find = () => [];
function pick(q) {
  const known = conf.targets.find((t) => t.id === q || t.name === q); let t;
  if (known) t = { ...known, file: known.file && resolve(here, known.file), source: (known.source || []).map((p) => resolve(here, p)) };
  else if (/^https?:\/\//.test(q)) t = { name: new URL(q).host, url: q, source: [] };
  else { const f = resolve(q.replace(/^"|"$/g, '')), k = conf.targets.find((x) => x.file && resolve(here, x.file) === f); if (k) return pick(k.id); t = { name: basename(f).replace(/\.html?$/i, ''), file: f, source: [f], auto: true }; }
  if (t.file && !(existsSync(t.file) && statSync(t.file).isFile())) throw new Error('没有找到文件：' + t.file);
  if (t.auto && !/\.html?$/i.test(t.file)) throw new Error('请选 html 文件：' + t.file); if (t.auto && /^index\.html?$/i.test(basename(t.file))) t.name = basename(dirname(t.file)) || t.name;
  t.root = t.file && (t.root ? resolve(here, t.root) : t.auto ? rootOf(t.file) : dirname(t.file)); return t;
}
function open(q) {
  const next = pick(q); if (next.auto && needsBuild(next.file)) throw new Error('这个 html 是还没构建的工程，直接打开是白屏。请选构建出来的 html（一般在 dist 目录），或者先启动它，再粘贴网址。');
  target = next; session = null; find = createFinder(target.source);
  if (!conf.targets.some((x) => x.id === q)) save(RECENT, JSON.stringify([q, ...json(RECENT, []).filter((x) => x !== q)].slice(0, 12)));
  if (target.file) return `${ORIGIN}/${target.file.slice(target.root.length + 1).split(sep).map(encodeURIComponent).join('/')}`;
  const u = new URL(target.url); return ORIGIN + u.pathname + u.search + u.hash;
}
/** 这一轮的文件夹可能被人删了：当作没有，下一条重新开一轮 */
function ongoing() { if (session && !existsSync(join(SESS, session.id, 'marks.json'))) { loaded.delete(session.id); session = null; } return session; }
function current() {
  if (ongoing()) return session; const d = new Date(), { name, file, url, root, source, notes, build } = target;
  const id = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}_${safeName(name)}`;
  for (const p of ['shots', 'img', 'audio', 'clips']) mkdirSync(join(SESS, id, p), { recursive: true });
  session = { id, start: +d, target: { name, file, url, root, source, notes, build, src: target.auto && srcBeside(file) || undefined, words: target.words }, marks: [] }; loaded.set(id, session); store(session); return session;
}

/** 打开过的 html，每个带上自己的全部记录。最近测过的在前。 */
function projects() {
  const P = new Map(), put = (where, q, name) => { const k = where.toLowerCase(); if (!P.has(k)) P.set(k, { where, q, name, rounds: [] }); return P.get(k); }, title = (f) => (/^https?:/.test(f) ? new URL(f).host : /^index\.html?$/i.test(basename(f)) ? basename(dirname(f)) || basename(f) : basename(f));
  for (const t of conf.targets) { const w = t.file ? resolve(here, t.file) : t.url; put(w, t.id, t.name); } for (const q of json(RECENT, [])) { const w = /^https?:/.test(q) ? q : resolve(q.replace(/^"|"$/g, '')); put(w, q, title(w)); }
  for (const d of readdirSync(SESS).filter((d) => existsSync(join(SESS, d, 'marks.json'))).sort().reverse()) { const s = getSession(d), w = s?.target.file || s?.target.url; if (w && s.marks.some((m) => !m.deleted)) put(w, w, title(w)).rounds.push(s); }
  const last = (p) => (target && (target.file || target.url).toLowerCase() === p.where.toLowerCase() ? Infinity : p.rounds[0]?.start || 0); return [...P.values()].sort((a, b) => last(b) - last(a) || 0);
}

const rounds = () => readdirSync(SESS).filter((d) => existsSync(join(SESS, d, 'marks.json'))).map(getSession).filter(Boolean), feed = createFeed(rounds);

// ── 留言处理
const asr = createAsr(HOME, join(here, 'voice')), chrome = createChrome({ profile: process.env.MARK_PROFILE || `${HOME}/chrome`, origin: ORIGIN, args: (process.env.MARK_CHROME || '').split('|').filter(Boolean) });
/** own：开在用户自己的 Chrome 里（默认）。window：另开一个独立窗口，用调试协议截图，不用点允许，自测也用它。 */
const OWN = (process.env.MARK_BROWSER || conf.browser || 'own') === 'own', show = (url) => (OWN ? openOwn(url) : chrome.open(url));
async function transcribe(s, m) {
  m.asr = 'busy'; store(s);
  try { const t = await asr.transcribe(join(SESS, s.id, m.audio), `以下是普通话的跑测留言。${conf.words}、${s.target.words || ''}`); if (t || !m.text) m.text = t; m.asr = 'ok'; delete m.asrError; } catch (e) { m.asr = 'error'; m.asrError = e.message; console.error('[转写]', e.message); }
  store(s);
}
const ff = (a, low) => new Promise((ok, no) => { let err = ''; const p = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...a], { windowsHide: true }); if (low && p.pid) try { setPriority(p.pid, constants.priority.PRIORITY_LOW); } catch {} p.stderr.on('data', (d) => { err += d; }); p.on('error', no); p.on('close', (c) => (c ? no(new Error(err.slice(-400))) : ok())); });
async function makeClip(s, m, c) {
  if (!c?.frames.length) return; const dir = join(SESS, s.id, 'clips', String(m.n)), rel = `clips/${m.n}`; mkdirSync(dir, { recursive: true });
  c.frames.forEach((f, i) => writeFileSync(join(dir, `${String(i).padStart(4, '0')}.jpg`), Buffer.from(f.data, 'base64')));
  const t0 = c.frames[0].t, total = (c.end - t0) / 1000, cells = Math.min(20, Math.max(6, Math.round(total * 2))), step = total / cells;
  const list = c.frames.map((f, i) => `file '${String(i).padStart(4, '0')}.jpg'\nduration ${(((c.frames[i + 1]?.t ?? c.end) - f.t) / 1000).toFixed(3)}`).join('\n');
  writeFileSync(join(dir, 'list.txt'), `${list}\nfile '${String(c.frames.length - 1).padStart(4, '0')}.jpg'\n`);
  const at = Array.from({ length: cells }, (_, k) => { const t = t0 + k * step * 1000; let i = 0; while (c.frames[i + 1]?.t <= t) i++; return i; });
  writeFileSync(join(dir, 'pick.txt'), at.map((i) => `file '${String(i).padStart(4, '0')}.jpg'\nduration 1`).join('\n') + '\n');
  m.clip = { cells, step: +step.toFixed(2), mark: Math.min(cells, Math.floor((c.start - t0) / 1000 / step) + 1) };
  try {
    await ff(['-f', 'concat', '-i', join(dir, 'pick.txt'), '-vf', `scale=480:-2,drawtext=fontfile='C\\:/Windows/Fonts/arialbd.ttf':text='%{eif\\:t+1\\:d}':x=8:y=8:fontsize=26:fontcolor=white:box=1:boxcolor=black@0.7:boxborderw=6,tile=4x${Math.ceil(cells / 4)}:padding=4`, '-frames:v', '1', '-q:v', '3', join(dir, 'sheet.jpg')]); m.clip.sheet = `${rel}/sheet.jpg`;
    await ff(['-f', 'concat', '-i', join(dir, 'list.txt'), ...(m.audio ? ['-itsoffset', String((c.start - t0) / 1000), '-i', join(SESS, s.id, m.audio)] : []), '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2,fps=15', '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', join(dir, 'clip.mp4')]); m.clip.video = `${rel}/clip.mp4`;
    c.frames.forEach((_, i) => rmSync(join(dir, `${String(i).padStart(4, '0')}.jpg`), { force: true })); for (const f of ['list.txt', 'pick.txt']) rmSync(join(dir, f), { force: true });   // 拼图和视频都有了，散帧不留
  } catch (e) {   // 没装 ffmpeg：挑几张画面直接留下
    if (e.code !== 'ENOENT') console.error('[画面拼图]', e.message); const keep = Array.from({ length: 6 }, (_, k) => at[Math.round((k * (cells - 1)) / 5)]).filter((x, k, a) => a.indexOf(x) === k); c.frames.forEach((_, i) => { if (!keep.includes(i)) rmSync(join(dir, `${String(i).padStart(4, '0')}.jpg`), { force: true }); });
    m.clip.stills = keep.map((i) => ({ f: `${rel}/${String(i).padStart(4, '0')}.jpg`, t: +((c.frames[i].t - c.start) / 1000).toFixed(1) }));
  }
  store(s);
}

/** 全程说的一句：图已经由页面挑好。有 ffmpeg 就再拼一段带声音的视频，放到最低优先级，别抢游戏的性能。 */
async function sayClip(s, m, F, end) {
  const dir = join(SESS, s.id, 'clips', String(m.n)), rel = `clips/${m.n}`, all = []; let last = -9; for (const f of F) if (f.pick || f.t - last >= 0.5) { all.push(f); last = f.t; }
  m.clip = { all: all.map((f) => ({ f: `${rel}/${f.name}`, t: f.t })), stills: F.filter((f) => f.pick).map((f) => ({ f: `${rel}/${f.name}`, t: f.t })) }; store(s);
  try {
    writeFileSync(join(dir, 'list.txt'), F.map((f, i) => `file '${f.name}'\nduration ${Math.max(0.04, (F[i + 1]?.t ?? end) - f.t).toFixed(3)}`).join('\n') + `\nfile '${F.at(-1).name}'\n`);
    await ff(['-threads', '1', '-f', 'concat', '-i', join(dir, 'list.txt'), ...(m.audio ? ['-i', join(SESS, s.id, m.audio)] : []), '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2,fps=12', '-c:v', 'libx264', '-threads', '1', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', join(dir, 'clip.mp4')], true); m.clip.video = `${rel}/clip.mp4`; store(s);
  } catch (e) { if (e.code !== 'ENOENT') console.error('[视频]', e.message); }
  rmSync(join(dir, 'list.txt'), { force: true }); for (const f of F) if (!all.includes(f)) rmSync(join(dir, f.name), { force: true });
}

/** 用户核对时改了「选中的控件」：可以换成当时指过、点过的，也可以自己写。改回原来的就恢复自动认出的那份 */
function repick(s, m, label) {
  m.auto ||= { target: m.target, guess: m.guess }; if (label === m.auto.target?.label) { Object.assign(m, m.auto); delete m.auto; return; }
  const p = m.points?.find((x) => x.label === label), words = `${p?.selector || ''} ${label}`.split(/[^\w\u4e00-\u9fff-]+/).filter((x) => x.length > 1 && !/^\d+$/.test(x)); m.target = { label, selector: p?.selector, by: 'user' }; m.guess = words.length ? createFinder(s.target.source)(words) : undefined;
}

// ── 服务
const TYPES = { '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.md': 'text/markdown; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.glb': 'model/gltf-binary', '.wasm': 'application/wasm', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.webm': 'audio/webm', '.mp4': 'video/mp4', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf' };
const TAG = Buffer.from('<script src="/__mark/client.js"></script>');
/** 标记层要排在页面所有脚本之前：放进 <head> 开头；没有 head 就放在 doctype / html 之后。 */
function inject(buf) { const top = buf.subarray(0, 65536).toString('latin1'), m = /<head(\s[^>]*)?>/i.exec(top) || /<html(\s[^>]*)?>/i.exec(top) || /<!doctype[^>]*>/i.exec(top), at = m ? m.index + m[0].length : 0; return Buffer.concat([buf.subarray(0, at), TAG, buf.subarray(at)]); }
const body = (req) => new Promise((ok, no) => { const c = []; req.on('data', (d) => c.push(d)); req.on('end', () => ok(Buffer.concat(c))); req.on('error', no); });
const inside = (root, p) => { const f = resolve(root, '.' + sep + p); return f === root || f.startsWith(root + sep) ? f : null; };
function sendFile(req, res, f) {
  const size = statSync(f).size, type = TYPES[extname(f).toLowerCase()] || 'application/octet-stream', r = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  const a = r ? (r[1] ? +r[1] : Math.max(0, size - +r[2])) : 0, b = r?.[1] && r[2] ? Math.min(+r[2], size - 1) : size - 1;
  if (r && a >= size) return res.writeHead(416, { 'content-range': `bytes */${size}` }).end();
  res.writeHead(r ? 206 : 200, { 'content-type': type, 'cache-control': 'no-store', 'accept-ranges': 'bytes', 'content-length': b - a + 1, ...(r && { 'content-range': `bytes ${a}-${b}/${size}` }) });
  if (req.method === 'HEAD' || !size) return res.end(); createReadStream(f, { start: a, end: b }).on('error', () => res.destroy()).pipe(res);
}
const client = () => { const dir = (d) => readdirSync(join(here, d)).filter((f) => f.endsWith('.js')).sort().map((f) => readFileSync(join(here, d, f), 'utf8')); return `(() => {\nif (window.__markPage) return;\nlet KEYS = ${JSON.stringify(keys())};\nconst ADAPTERS = [];\n${[...dir('adapters'), ...dir('client')].join('\n')}\n})();`; };
const image = (dir, name, url) => { const m = /^data:image\/(\w+);base64,/.exec(url || ''); if (!m) return undefined; const f = `img/${name}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`; writeFileSync(join(dir, f), Buffer.from(url.slice(m[0].length), 'base64')); return f; };
const clips = new Map();

/** 弹系统的选文件窗口：网页自己拿不到本机路径。 */
let choosing = null; const choose = () => (choosing ||= new Promise((ok) => {
  const ps = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Add-Type -AssemblyName System.Windows.Forms; $o=New-Object Windows.Forms.Form -Property @{TopMost=$true;ShowInTaskbar=$false}; $d=New-Object Windows.Forms.OpenFileDialog -Property @{Filter='html|*.html;*.htm';Title='选择要测的 html'}; if($d.ShowDialog($o) -eq 'OK'){$d.FileName}";
  let out = ''; const p = spawn('powershell', ['-NoProfile', '-STA', '-Command', ps], { windowsHide: true }); p.stdout.setEncoding('utf8').on('data', (d) => { out += d; }); p.on('error', () => ok('')); p.on('close', () => ok(out.trim()));
}).finally(() => { choosing = null; }));

async function api(req, res, u, path) {
  const ok = (o) => { res.writeHead(200, { 'content-type': TYPES['.json'], 'cache-control': 'no-store' }); res.end(JSON.stringify(o)); }, bad = (c, t) => { res.writeHead(c, { 'content-type': 'text/plain; charset=utf-8' }); res.end(t); }, page = u.searchParams.get('page');
  if (path === 'home') return ok({ mcp: { node: NODE, self, port: PORT, conf: process.env.XDG_CONFIG_HOME || join(homedir(), '.config') }, ai: feed.state, links: feed.links, target, keys: keys(), session: session?.id, voice: asr.ready, chrome: chrome.connected, root: SESS, projects: projects().map(({ rounds, ...p }) => { const R = rounds.map((s) => { const a = s.marks.filter((m) => !m.deleted); return { id: s.id, start: s.start, count: a.length, todo: a.filter((m) => m.status === 'todo').length, open: a.filter((m) => !archived(m)).length, go: a.filter((m) => archived(m) && m.status === 'todo').length, queue: a.filter(queued).length }; }), sum = (k) => R.reduce((n, r) => n + r[k], 0); return { ...p, count: sum('count'), todo: sum('todo'), open: sum('open'), go: sum('go'), queue: sum('queue'), rounds: R }; }) });
  if (path === 'open') { const { q, launch } = JSON.parse(await body(req)); let url; try { url = q ? open(q) : ORIGIN + API; } catch (e) { return bad(400, e.message); } if (!OWN || launch) await show(url); return ok({ url, go: OWN && !launch }); }   // go：首页自己跳过去
  if (path === 'choose') { const q = await choose(); if (!q) return ok({}); let url; try { url = open(q); } catch (e) { return bad(400, e.message); } if (!OWN) await show(url); return ok({ url, go: OWN }); }
  if (path === 'folder') {   // 在资源管理器里打开记录所在的文件夹，选中最近一轮
    const { p } = JSON.parse(await body(req)), r = projects().find((x) => x.where === p)?.rounds[0]; if (p && !r) return bad(404, '还没有跑测记录'); const dir = p ? join(SESS, r.id) : SESS;   // 不说哪个 html 就打开总的
    if (!process.env.MARK_NOFOLDER) spawn('explorer.exe', [p ? `/select,"${dir}"` : `"${dir}"`], { windowsVerbatimArguments: true, detached: true, stdio: 'ignore' }).on('error', () => {}).unref(); return ok({ dir });
  }
  if (path === 'session') { const s = getSession(u.searchParams.get('s') || ''); return s ? ok({ ...s, marks: s.marks.map((m) => ({ ...m, archived: archived(m), queued: queued(m) })), dir: join(SESS, s.id) }) : bad(404, '没有这一轮跑测'); }
  if (path === 'keys' && req.method === 'POST') { const { action, code, reset } = JSON.parse(await body(req)); try { save(KEYF, JSON.stringify(reset ? ACTIONS : setKey(json(KEYF), action, code), null, 1)); } catch (e) { return bad(400, e.message); } return ok(keys()); }
  if (path === 'end') { const id = session?.id; session = null; return ok({ id }); }
  if (path === 'hello') { asr.warm(); return ok({ voice: asr.ready, own: OWN, shot: !OWN && await chrome.hello(page).catch((e) => (console.error('[浏览器]', e.message), false)), count: ongoing()?.marks.filter((m) => !m.deleted).length || 0 }); }
  if (path === 'shot') { const pic = u.searchParams.has('own') ? await body(req) : await chrome.shot(page).catch((e) => (console.error('[截图]', e.message), null)); if (!pic) return ok({ file: null }); const s = current(), file = `shots/${Date.now()}.jpg`; writeFileSync(join(SESS, s.id, file), pic); return ok({ file, url: `${API}files/${encodeURIComponent(s.id)}/${file}` }); }
  if (path === 'list') {   // 游戏画面里的标记列表：只给要显示的几项
    const s = ongoing() && takeBack(session);
    return ok({ s: s?.id, keys: keys(), ai: feed.state, marks: s ? s.marks.filter((m) => !m.deleted).map((m) => ({ n: m.n, label: m.target?.label || '', text: m.text, note: m.note, asr: m.asr, status: m.status, reply: m.reply, scope: m.scope, taken: !!m.taken, archived: archived(m) })) : [] });
  }
  if (path === 'say') {   // 全程说的一句：4 字节长度 + 说明 + 录音、整屏图、画面依次排好
    const b = await body(req), k = b.readUInt32LE(0), { parts, hint = [], trace, ...rest } = JSON.parse(b.subarray(4, 4 + k).toString()), s = current(), dir = join(SESS, s.id), n = Math.max(0, ...s.marks.map((x) => x.n)) + 1, m = { n, status: 'todo', ...rest }, F = []; let at = 4 + k;
    mkdirSync(join(dir, 'clips', String(n)), { recursive: true }); for (const p of parts) { const d = b.subarray(at, (at += p.size)); if (p.k === 'audio') writeFileSync(join(dir, (m.audio = `audio/${n}.wav`)), d); else if (p.k === 'full') writeFileSync(join(dir, (m.full = `img/${n}-full.jpg`)), d); else { const name = `${String(F.length).padStart(4, '0')}.jpg`; writeFileSync(join(dir, 'clips', String(n), name), d); F.push({ ...p, name }); } }
    if (hint.length) m.guess = find(hint); m.trace = `clips/${n}/trace.json`; writeFileSync(join(dir, m.trace), JSON.stringify(trace)); s.start = Math.min(s.start, m.at); s.marks.push(m); store(s); if (F.length) sayClip(s, m, F, m.long + 0.4); feed.touch(); return ok({ s: s.id, n, count: s.marks.filter((x) => !x.deleted).length });
  }
  if (path === 'feed' && req.method === 'POST') {   // archive 是首页的「全部归档」；start / wait / stop 是 AI 那头的 MCP
    const { act, ms = 50000, p, id, link } = JSON.parse(await body(req));
    if (act === 'archive') { let n = 0; for (const s of projects().find((x) => x.where === p)?.rounds || []) { const L = s.marks.filter((m) => !m.deleted && !archived(m) && m.asr !== 'busy'); if (!L.length) continue; for (const m of L) m.archived = Date.now(); n += L.length; store(s); } feed.put(); return ok({ n }); }   // 这个 html 的全部归档
    if (act === 'hi') { feed.hi(id, link); return ok({}); } if (act === 'stop') { feed.stop(); return ok({}); } if (act === 'start') { feed.start(); return ok({ home: ORIGIN + API, target }); }
    const R = await feed.wait(Math.min(ms, 3600000), () => res.destroyed); if (res.destroyed) return; if (R?.length) { feed.took(R); for (const s of new Set(R.map((x) => x.s))) store(s); }
    return ok(R ? { idle: feed.idle, items: R.map(({ s, m }) => ({ m, s: s.id, start: s.start, dir: join(SESS, s.id), target: s.target })) } : { stopped: true });
  }
  if (path === 'clip') return ok({ on: chrome.clipStart(page) });
  if (path === 'mark' && req.method === 'POST') {
    const s = current(), d = JSON.parse(await body(req)), dir = join(SESS, s.id), n = Math.max(0, ...s.marks.map((x) => x.n)) + 1, { crop, full, trace, frames, hint = [], ...rest } = d, m = { n, status: 'todo', text: '', ...rest };
    m.full = image(dir, `${n}-full`, full); m.crop = image(dir, `${n}-crop`, crop); if (hint.length) m.guess = find(hint);
    if (trace) { mkdirSync(join(dir, 'clips', String(n)), { recursive: true }); m.trace = `clips/${n}/trace.json`; writeFileSync(join(dir, m.trace), JSON.stringify(trace)); }
    if (m.kind === 'live') { const c = frames || chrome.clipStop(page); if (d.hasAudio) clips.set(`${s.id}/${n}`, c); else makeClip(s, m, c); }
    if (d.hasAudio && !m.text) { m.asr = 'busy'; setTimeout(() => { if (m.asr === 'busy' && !m.audio) { delete m.asr; store(s); } }, 30000); } delete m.hasAudio;   // 录音没传到（传之前页面刷新了）：不再一直显示转写中
    s.start = Math.min(s.start, m.at); s.marks.push(m); store(s); feed.touch(); return ok({ s: s.id, n, count: s.marks.filter((x) => !x.deleted).length });
  }
  if (path === 'mark' || path === 'audio' || path === 'retry') {
    const num = +u.searchParams.get('n'), got = (x) => x.marks.find((y) => y.n === num)?.taken || 0;   // 隔了一阵再回对话，AI 可能说不出是哪一轮：就当是最近交给它的那一轮
    const s = u.searchParams.get('s') ? getSession(u.searchParams.get('s')) : rounds().filter(got).sort((a, b) => got(b) - got(a))[0], m = s?.marks.find((x) => x.n === num); if (!m) return bad(404, '没有这一条');
    if (path === 'audio') { const b = await body(req), key = `${s.id}/${m.n}`, c = clips.get(key); clips.delete(key); if (b.length) { m.audio = `audio/${m.n}.webm`; writeFileSync(join(SESS, s.id, m.audio), b); if (m.text && (m.typed || !asr.ready)) store(s); else transcribe(s, m); } else { delete m.asr; store(s); } if (c) makeClip(s, m, c); return ok({}); }
    if (path === 'retry') { if (m.audio) transcribe(s, m); return ok({}); }
    const p = JSON.parse(await body(req)); if (archived(m) && ['text', 'note', 'deleted', 'stills', 'pick', 'scope', 'archived'].some((k) => k in p && !(k === 'archived' && queued(m)))) return bad(409, queued(m) ? '这一条已经归档，要改内容先取消归档' : 'AI 已经收到这一条了，要改就在 AI 对话里说'); if ('pick' in p) repick(s, m, String(p.pick).trim()); if (m.scope && ['proto', 'doc'].includes(p.scope)) { m.scope = p.scope; m.scopeBy = 'user'; }
    for (const k of ['text', 'note', 'status', 'reply', 'deleted']) if (k in p) m[k] = p[k]; if ('archived' in p) { m.archived = p.archived ? Date.now() : 0; if (!p.archived) delete m.sent; feed.put(); } if (p.stills && m.clip?.all) m.clip.stills = m.clip.all.filter((x) => p.stills.includes(x.f)); store(s); return ok(m);
  }
  return bad(404, 'not found');
}
async function proxy(req, res) {
  const base = new URL(target.url), h = { ...req.headers, host: base.host, 'accept-encoding': 'identity' }; for (const k of ['connection', 'if-none-match', 'if-modified-since', 'content-length', 'transfer-encoding', 'keep-alive', 'origin', 'referer']) delete h[k];
  const r = await fetch(new URL(req.url, base.origin), { method: req.method, headers: h, body: ['GET', 'HEAD'].includes(req.method) ? undefined : await body(req), redirect: 'manual' });
  const out = Object.fromEntries([...r.headers].filter(([k]) => !/^(content-(length|encoding|security-policy.*)|transfer-encoding|connection|keep-alive)$/i.test(k))); if (out.location?.startsWith(base.origin)) out.location = out.location.slice(base.origin.length) || '/';
  let b = Buffer.from(await r.arrayBuffer()); if (/text\/html/i.test(out['content-type'] || '')) b = inject(b); res.writeHead(r.status, out); res.end(b);
}
const server = createServer(async (req, res) => {
  try {
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '')) return res.writeHead(403).end();
    const u = new URL(req.url, ORIGIN), p = decodeURIComponent(u.pathname);
    if (p.startsWith(API)) {
      if (req.method !== 'GET' && req.headers.origin && req.headers.origin !== ORIGIN) return res.writeHead(403).end();
      const a = p.slice(API.length); if (a.startsWith('api/')) return await api(req, res, u, a.slice(4));
      if (a === 'client.js') { res.writeHead(200, { 'content-type': TYPES['.js'], 'cache-control': 'no-store' }); return res.end(client()); }
      if (a === '') { res.writeHead(200, { 'content-type': TYPES['.html'], 'cache-control': 'no-store' }); return res.end(readFileSync(join(here, 'ui.html'))); }
      const f = a.startsWith('files/') && inside(SESS, a.slice(6)); return f && existsSync(f) && statSync(f).isFile() ? sendFile(req, res, f) : res.writeHead(404).end();
    }
    if (!target) return res.writeHead(302, { location: API }).end();
    if (target.url) return await proxy(req, res);
    let f = inside(target.root, p); if (f && existsSync(f) && statSync(f).isDirectory()) f = join(f, 'index.html');
    if (!f || !existsSync(f)) { if (req.method === 'GET' && p !== '/favicon.ico') console.log('页面要的文件不存在：', p); return res.writeHead(404).end('not found'); }
    if (target.auto && !target.source.includes(f) && isSource(target.root, f)) target.source.push(f);   // 没登记的 demo：页面用到哪些代码文件，哪些就是源码
    if (/\.html?$/i.test(f) && req.method === 'GET') { res.writeHead(200, { 'content-type': TYPES['.html'], 'cache-control': 'no-store' }); return res.end(inject(readFileSync(f))); }
    sendFile(req, res, f);
  } catch (e) { console.error(e); if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' }); res.end(String(e.message)); }
});

mkdirSync(SESS, { recursive: true });
mkdirSync(`${HOME}/tmp`, { recursive: true });
const q = args[0] && (/^https?:/.test(args[0]) || conf.targets.some((t) => t.id === args[0]) ? args[0] : resolve(args[0]));
server.on('error', async (e) => {
  if (e.code !== 'EADDRINUSE') throw e;   // 已经开着：把要测的页面交给它
  const r = await fetch(`${ORIGIN}${API}api/open`, { method: 'POST', body: JSON.stringify({ q, launch: true }) }).catch(() => null);
  if (!r?.ok) { console.error(`端口 ${PORT} 被占用，且不是跑测标记。`, r ? await r.text() : ''); process.exit(1); }
  console.log('跑测标记已在运行，页面已在浏览器里打开。'); process.exit(0);
});
server.listen(PORT, 'localhost', async () => {
  let url = ORIGIN + API; try { if (q) url = open(q); } catch (e) { console.error(e.message); }
  console.log(`跑测标记：${ORIGIN}${API}\n记录目录：${SESS}\n${keys().mark.name} 冻结标记　${keys().live.name} 边玩边说　关掉这个窗口就停止服务`);
  if (process.env.MARK_NOOPEN !== '1') await Promise.resolve(show(url)).catch((e) => console.error(`${e.message}。可以手动打开 ${url}`));
});
process.on('unhandledRejection', (e) => console.error('[出错了，服务继续]', e));   // 后台转写、拼图出错不能把整个服务带倒
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { asr.stop(); process.exit(0); });
