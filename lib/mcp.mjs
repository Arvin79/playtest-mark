// 本机 MCP（stdio）：node mark.mjs mcp [端口]。由 AI 客户端自己启动，只连本机的跑测标记服务，不联网、不装依赖。
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { HEARD, itemLines } from './report.mjs';

const RULES = `用户玩 html demo，把意见记成标记，每条存好就自动交给你。你在后台直接改，不用他点什么，也不用先问他能不能改。
1. 先告诉用户「可以去跑测了，记下的我会直接在后台改，期间测试包可能不稳定」，然后调 wait。返回「还没有新记录」就直接再调 wait，不要输出文字。
2. 收到以后先看图再读字。用户指定的控件和打的字以用户为准。${HEARD} 相邻几条可能在说同一件事，先通读再动手。
3. 改源码，不改打包产物；需要打包就打包，让用户刷新页面就能看到。他可能正在玩：一处一次改完整，不要留下打不开的半成品，全部改完再确认一遍页面能正常打开。
4. 改完调 done 写 done；闲聊、试麦克风写 skip；没说完、和已有规定冲突、需要用户拿主意的写 ask，不要猜着改。
5. 一批处理完，在对话里简短说清楚每条改了什么；有疑问的逐条讲背景、你看到的画面、你的看法和可选做法。说完接着调 wait 等新记录，不要停下来等他回话。
6. 用户在对话里说话时，先回他、把他要的改掉，再用 done 更新那几条，然后接着调 wait。用户归档的就是无需再次修改，不要再动。他说停就调 stop。`;
const S = (properties = {}, required = []) => ({ type: 'object', properties, required });
const TOOLS = [
  { name: 'start', description: '启动「边跑边改」。用户说「启动边跑边改」「边跑边改」或意思相近的话时先调它，返回正在测的 html、要改的源码和工作方法。', inputSchema: S() },
  { name: 'wait', description: '等用户的新记录，返回这一批的文字和画面。还没有新记录时直接再调一次。', inputSchema: S({ all: { type: 'boolean', description: '用户说更早几轮没处理的也要改时，传 true' } }) },
  { name: 'done', description: '回写一条的处理结果，会显示在首页和用户的游戏画面上。', inputSchema: S({ n: { type: 'integer', description: '第几条' }, status: { type: 'string', enum: ['done', 'ask', 'skip'], description: 'done 改好了；ask 有疑问，在对话里谈；skip 不用改' }, reply: { type: 'string', description: '一句话：改了什么，或疑问是什么' }, round: { type: 'string', description: '哪一轮，wait 里写着。不填就是最近一轮' } }, ['n', 'status', 'reply']) },
  { name: 'stop', description: '用户说停的时候调，结束边跑边改。', inputSchema: S() },
];

// 只动本机的跑测记录：客户端可以少问几次「允许吗」
for (const t of TOOLS) t.annotations = { readOnlyHint: t.name === 'wait' || t.name === 'start', destructiveHint: false, openWorldHint: false };

export async function runMcp({ api, self, port, version }) {
  const WAIT = Math.max(5, +process.env.MARK_MCP_WAIT || 50) * 1000, IDLE = 30 * 60000, abort = new Map(), rounds = new Map(); let round = ''; const left = new Set();   // left：这一批里还没回写的
  const send = (o) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...o }) + '\n'), say = (t, more = []) => ({ content: [{ type: 'text', text: t }, ...more] });
  const call = async (path, o = {}, signal, method = 'POST') => { const r = await fetch(`${api}${path}`, { method, body: method === 'GET' ? undefined : JSON.stringify(o), signal }); if (!r.ok) throw new Error(await r.text()); return r.json(); };
  /** 服务没开就开一个，不弹浏览器；AI 客户端关掉以后它还在，用户可以接着玩 */
  async function up() {
    if (await call('home', {}, undefined, 'GET').then(() => true, () => false)) return false;
    spawn(process.execPath, [self], { detached: true, stdio: 'ignore', windowsHide: true, env: { ...process.env, MARK_PORT: String(port), MARK_NOOPEN: '1' } }).unref();
    for (let i = 0; i < 40; i++) { await new Promise((r) => setTimeout(r, 250)); if (await call('home', {}, undefined, 'GET').then(() => true, () => false)) return true; } throw new Error(`跑测标记没有启动起来，请手动打开它（端口 ${port}）`);
  }
  /** 首页要显示连的是哪个软件、哪个对话，以及是不是同一个文件夹里的工具。每 4 秒报到一次；服务没开就不管，不替用户启动 */
  const link = { since: Date.now(), dir: process.cwd(), self }, me = `${process.pid}-${Date.now()}`, hi = () => call('feed', { act: 'hi', id: me, link }).catch(() => {}); setInterval(hi, 4000).unref();
  const about = (t) => [`正在测：${t.name}（${t.file || t.url}）`, `要改的源码：${t.source?.length ? t.source.join('、') : '没有登记，先在对话里问用户'}`, t.notes && `项目说明：${t.notes}`, t.build && `改完打包：${t.build}`].filter(Boolean).join('\n');
  function pictures(m, dir, max) {
    const L = m.clip?.stills?.length ? m.clip.stills.map((x) => [x.f, `${x.t} 秒`]) : [[m.crop, '标记处放大'], [m.full, '整屏，标出位置'], [m.clip?.sheet, '画面序列']];
    const P = L.filter(([f]) => f && existsSync(join(dir, f)) && statSync(join(dir, f)).size < 1.5e6), step = Math.max(1, P.length / max);
    return Array.from({ length: Math.min(max, P.length) }, (_, i) => P[Math.floor(i * step)]).flatMap(([f, t]) => [{ type: 'text', text: `第 ${m.n} 条的画面，${t}：${join(dir, f)}` }, { type: 'image', data: readFileSync(join(dir, f)).toString('base64'), mimeType: /png$/.test(f) ? 'image/png' : 'image/jpeg' }]);
  }
  const RUN = {
    async start() {
      const fresh = await up(), d = await call('feed', { act: 'start' });
      return say([RULES, '', d.target ? about(d.target) : `还没有打开要测的 html。请用户打开 ${d.home}，选一个 html 开始跑测。`, `首页：${d.home}`, fresh ? '跑测标记刚刚替用户启动了，告诉用户首页地址。' : '', d.older ? `更早几轮还有 ${d.older} 条没处理也没归档，wait 不会给你。告诉用户这个数，说一声就能一起改（到时调 wait 传 all: true），不改就在首页归档。不用等他回答。` : ''].filter((x, i) => x || i === 1).join('\n'));
    },
    async wait({ all }, signal) {
      await up(); let d; for (const end = Date.now() + WAIT; ; ) { d = await call('feed', { act: 'wait', all, ms: Math.min(50000, Math.max(0, end - Date.now())) }, signal); if (d.stopped || d.items.length || Date.now() >= end) break; }   // 一次请求太久会被 Node 掐断，分段等
      if (d.stopped) return say('已经停了。告诉用户，不要再调 wait。');
      if (!d.items.length) return say(d.idle > IDLE ? '已经 30 分钟没有新记录。停下来告诉用户：记录都存在本地，不会丢，接着测时在这里说一声「继续」就行。' : '还没有新记录。直接再调一次 wait，不要输出文字。');
      const max = Math.max(2, Math.floor(16 / d.items.length)), out = []; round = d.items.at(-1).s; left.clear(); let on = '';
      for (const x of d.items) {
        rounds.set(x.m.n, x.s); left.add(`${x.s}/${x.m.n}`); const t = about(x.target); if (t !== on) out.push({ type: 'text', text: (on = t) });
        out.push({ type: 'text', text: `${itemLines(x.m, x.start).filter((l) => !/^(!\[|- 状态：)/.test(l)).join('\n').trim()}\n- 这一轮：${x.s}\n- 文件都在：${x.dir}` }, ...pictures(x.m, x.dir, max));
      }
      return say(`有 ${d.items.length} 条新记录。先通读，再逐条处理，每条都要调 done。`, out);
    },
    async done({ n, status, reply = '', round: r }) {
      if (!['done', 'ask', 'skip'].includes(status)) throw new Error('status 只能是 done / ask / skip'); const s = r || rounds.get(+n) || round;
      await call(`mark?s=${encodeURIComponent(s)}&n=${+n}`, { status, reply: String(reply) }, undefined, 'PATCH'); const first = left.delete(`${s}/${+n}`);
      if (!first) return say(`第 ${n} 条已更新。用户说停就调 stop，不然接着调 wait 等新记录。`);   // 谈定以后再改的
      return say(`第 ${n} 条已回写。${left.size ? `这一批还剩 ${left.size} 条。` : '这一批都处理完了：在对话里简短说每条改了什么、有疑问的是什么，然后接着调 wait 等新记录。'}`);
    },
    async stop() { await call('feed', { act: 'stop' }).catch(() => {}); return say('已停止。'); },
  };
  async function on(q) {
    const { id, method, params = {} } = q;
    if (method === 'notifications/cancelled') return abort.get(params.requestId)?.abort(); if (id === undefined) return;
    if (method === 'initialize') { const c = params.clientInfo || {}; link.app = c.title || c.name || '未知软件'; link.name = c.name; hi(); }
    if (method === 'initialize') return send({ id, result: { protocolVersion: params.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'playtest-mark', version }, instructions: '用户说「启动边跑边改」或意思相近的话时调 start，再按它说的做。' } });
    if (method === 'ping') return send({ id, result: {} }); if (method === 'tools/list') return send({ id, result: { tools: TOOLS } });
    if (method !== 'tools/call') return send({ id, error: { code: -32601, message: `没有这个方法：${method}` } });
    if (!Object.hasOwn(RUN, params.name)) return send({ id, error: { code: -32602, message: `没有这个工具：${params.name}` } });
    const c = new AbortController(), t = params._meta?.threadId; abort.set(id, c); if (t) link.thread = String(t); link.talk = params.name === 'stop' ? 0 : link.talk || Date.now(); hi();
    try { send({ id, result: await RUN[params.name](params.arguments || {}, c.signal) }); } catch (e) { if (!c.signal.aborted) send({ id, result: { ...say(`出错了：${e.message}`), isError: true } }); } finally { abort.delete(id); }
  }
  for (const e of ['end', 'close']) process.stdin.once(e, () => setTimeout(() => process.exit(0), 200));   // 客户端关了，一定要跟着退
  for await (const line of createInterface({ input: process.stdin })) { if (!line.trim()) continue; let q; try { q = JSON.parse(line); } catch { send({ id: null, error: { code: -32700, message: '不是 JSON' } }); continue; } on(q); }
  process.exit(0);   // 客户端关了
}
