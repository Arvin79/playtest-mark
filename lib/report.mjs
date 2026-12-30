// 把一轮跑测写成给 AI 看的 清单.md。marks.json 是原始数据，清单.md 每次都由它重新生成。
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { archived } from './feed.mjs';

/** 语音常听错，纠错交给 AI：它有截图、源码和上下文，比再识别一遍划算 */
export const HEARD = '留言是语音转的字，常有同音、近音听错，也会漏字、断在半句。你自己判断他想说什么：看截图和画面、指着的控件、当时的操作、源码里的名字、相邻几条，按判断出的意思改，不要为错别字去问用户。纠正过的，在回写的话里写明「听成「原字」，按「你的理解」处理」。只有几种理解都说得通、改法又不一样时才标 ask。';
/** 交互文档类的 html：每条都写明改哪一边 */
export const SCOPES = '每条开头写着改动范围。「只改文档」：只动右侧说明、画面上的编号、顶部栏的文字和版式，原型的画面、玩法、数值一律不碰。「改原型」：改能玩的那部分，右侧说明里因此不对的句子一起改，别的说明不动。范围是按用户点的位置自动判断的：写着「只改文档」，但听起来是想改玩法、规则或数值的，不要动手，标 ask 问清楚。写着「用户指定」的照做，不用再问范围。';
/** 旁边有 src 的，提醒改源文件 */
export const packed = (t) => (t.src ? `旁边有 \`${t.src}\`，这个 html 可能是从那里打包出来的。先确认它对应的是不是这一版：是就改源文件再重新打包，直接改 html 会被下次打包盖掉；不是就直接改 html。` : '');
const scopeLine = (m) => m.scope && `**改动范围：${{ doc: '只改文档', proto: '改原型' }[m.scope]}**${m.scopeBy === 'user' ? '（用户指定）' : ''}。${{ doc: '原型的画面、玩法、数值都不动', proto: '说明里因此不对的句子一起改' }[m.scope]}。${m.place ? `点的是：${cut(m.place, 160)}` : m.scope === 'doc' ? '点的是试玩画面，按下面的状态和截图，找到讲这一处的那段说明来改' : ''}`;
const KIND = { dom: '界面控件', object: '场景物体', region: '框选区域', point: '点位', live: '边玩边说' };
const cut = (s, n) => { s = String(s ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n) + '…' : s; };
const tick = (s) => '`' + String(s).replace(/`/g, "'") + '`';
const p2 = (n) => String(n).padStart(2, '0');
/** 2026-12-29 18:57:23 */
export const stamp = (t) => { const d = new Date(t); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`; };
const span = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
const pct = (r) => `左 ${r.x}%、上 ${r.y}%、宽 ${r.w}%、高 ${r.h}%`;

/** 在源码目录里按类名 / 文字 / 物体名找可能的出处，给 AI 当起点。越少见的词越靠前。 */
export function createFinder(paths) {
  let files = null, at = 0; const EXT = /\.(m?js|jsx|ts|tsx|css|html?|vue|svelte)$/i, SKIP = /^(node_modules|dist|vendor|\.git|_work|sessions)$/;
  const walk = (p) => { try { const s = statSync(p); if (s.isFile()) return EXT.test(p) && s.size < 80e6 ? [p] : []; return readdirSync(p, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (SKIP.test(e.name) ? [] : walk(join(p, e.name))) : walk(join(p, e.name)))); } catch { return []; } };
  const load = () => { if (!files || Date.now() - at > 30000) { files = paths.flatMap(walk).map((p) => ({ p, s: readFileSync(p, 'utf8') })); at = Date.now(); } return files; };
  return (tokens) => {
    const rows = [];
    for (const k of [...new Set(tokens)].filter((x) => x && x.length > 1)) {
      const found = [];
      for (const { p, s } of load()) for (let i = s.indexOf(k); i >= 0 && found.length < 40; i = s.indexOf(k, i + k.length)) {
        if (/^[\w-]+$/.test(k) && (/[\w-]/.test(s[i - 1] || '') || /[\w-]/.test(s[i + k.length] || ''))) continue;
        found.push({ p, s, i, k, text: s.slice(Math.max(s.lastIndexOf('\n', i) + 1, i - 50), i + 90).split('\n')[0].trim() });
      }
      if (found.length && found.length < 40) rows.push(found);
    }
    const seen = new Set(), out = [], lineOf = ({ s, i }) => { let n = 1; for (let j = s.indexOf('\n'); j >= 0 && j < i; j = s.indexOf('\n', j + 1)) n++; return n; };
    for (const f of rows.sort((a, b) => a.length - b.length)) for (const x of f.slice(0, 2)) { if (out.length >= 6) return out; const line = lineOf(x), id = `${x.p}:${line}`; if (!seen.has(id)) { seen.add(id); out.push({ p: x.p, line, k: x.k, text: x.text }); } }
    return out;
  };
}

export function what(m) {
  const L = [], t = m.target || {}, d = t.dom, o = t.object;
  if (t.by === 'user') L.push(t.label ? `- 用户核对时指定，说的是：「${cut(t.label, 80)}」${t.selector ? `，选择器 ${tick(t.selector)}` : ''}。以这个为准，不看自动认出的「${cut(m.auto?.target?.label, 60)}」` : '- 用户核对过：没有指定控件，看画面和留言判断');
  if (d) {
    L.push(`- 控件：${tick(d.selector)}${d.frame ? `（在内嵌页 ${tick(d.frame)} 里）` : ''}`);
    if (d.text) L.push(`- 控件文字：「${cut(d.text, 80)}」`);
    L.push(`- 控件尺寸：屏幕上 ${d.box.w}×${d.box.h} px${d.scale !== 1 ? `，布局尺寸 ${d.layout.w}×${d.layout.h} px（页面缩放 ${d.scale}，改样式按布局尺寸算）` : ''}`);
    L.push(`- 现有样式：${tick(Object.entries(d.style).map(([k, v]) => `${k}: ${v}`).join('; '))}`);
    L.push(`- 结构：${tick(cut(d.html, 320))}`);
  }
  if (o) L.push(`- 场景物体：${tick(o.name || '（没有命名）')}${o.instance ? `（同一批 ${o.instances} 个里的第 ${o.instance} 个）` : ''}${o.anchor ? `，锚点 ${tick(o.anchor)}` : ''}，世界坐标 (${o.point.join(', ')})，距相机 ${o.distance}`, `- 物体层级：${tick(o.path.join(' < '))}${o.color ? `，材质色 ${o.color}` : ''}`);
  if (m.region) L.push(`- 位置（占画面百分比）：${pct(m.region)}；画面 ${m.view.w}×${m.view.h}`);
  if (t.inside?.length) L.push(`- 框内识别到：${t.inside.map((x) => tick(x)).join('、')}`);
  if (m.guess?.length) L.push('- 源码里可能的位置：', ...m.guess.map((g) => `  - ${tick(`${g.p}:${g.line}`)} 含 ${tick(g.k)}：${tick(cut(g.text, 110))}`));
  return L;
}

/** 一条标记写成几行：清单里用，边说边改时也直接交给 AI */
export function itemLines(m, start) {
  const L = [];
  const say = m.text || (m.asr !== 'busy' && m.asr !== 'error' && m.note) || '', name = m.target?.label || KIND[m.kind];
  L.push(`## ${m.n}. [${m.talk ? '随时说' : KIND[m.kind]}] ${cut(name, 40)}`, '');
  const inDoc = m.scope === 'doc' && m.place; if (m.scope) L.push(scopeLine(m), '');   // 点在画面上、用户换成只改文档的，说不出是哪一节，留着当时状态好找
  L.push(say ? `> ${say.replace(/\n/g, '\n> ')}` : m.asr === 'busy' ? '> （语音还在转写）' : m.asr === 'error' ? `> （转写失败：${cut(m.asrError, 160)}。录音在 ${m.audio}）` : '> （没有听到内容，看截图或问用户）', '');
  if (m.note && say !== m.note) L.push(`补充文字：${m.note}`, '');
  L.push(`- 状态：${{ todo: '待处理', done: '已改', ask: '有疑问', skip: '不改' }[m.status]}${m.reply ? `。${m.reply}` : ''}`);
  L.push(`- 时间：${stamp(m.at)}（跑测第 ${span(m.at - start)}）`);
  if (m.state?.summary && !inDoc) L.push(`- 当时状态：${m.state.summary}`);
  if (m.state?.url && !inDoc) L.push(`- 回到这个状态：${m.state.url}`);
  L.push(...what(m));
  if (m.kind === 'live') {
    if (m.clip) L.push(`- 画面：${m.clip.sheet ? `下图从左到右、从上到下共 ${m.clip.cells} 格，每格相隔 ${m.clip.step} 秒，第 ${m.clip.mark} 格左右开始说话（之前是按键前的画面）` : m.clip.stills ? `下面 ${m.clip.stills.length} 张，时间以开始说话为 0：${m.clip.stills.map((x) => `${x.t} 秒`).join('、')}` : '没有拼图'}${m.clip.video ? `；带声音的视频 ${tick(m.clip.video)}` : ''}`);
    if (m.points?.length) L.push(`- 鼠标（0 秒 = 开始说话）：${m.points.slice(0, 20).map((p) => (p.click ? `${p.from}s 点了 ${tick(p.label)}${p.selector ? `（${tick(p.selector)}，不一定是在说它）` : ''}` : `${p.from}~${p.to}s 指着 ${tick(p.label)}`)).join('，')}`);
    if (m.keys) L.push(`- 操作（0 秒 = 开始说话）：${m.keys}`);
    if (m.trace) L.push(`- 逐帧数据（位置、操作）：${tick(m.trace)}`);
  }
  for (const [k, alt] of [['full', m.talk ? '开口时的整屏' : '整屏，标出位置'], ['crop', '标记处放大']]) if (m[k]) L.push('', `![${alt}](${m[k]})`);
  if (m.clip?.sheet) L.push('', `![画面序列](${m.clip.sheet})`); for (const x of m.clip?.stills || []) L.push('', `![${x.t} 秒](${x.f})`);
  L.push('');
  return L;
}

/** back：回写状态的命令，前半句 */
export function writeReport(dir, s, back) {
  const all = s.marks.filter((m) => !m.deleted), live = all.filter(archived), rest = all.filter((m) => !archived(m)), todo = live.filter((m) => m.status === 'todo').length, L = [];
  L.push(`# 跑测清单 · ${s.target.name}`, '', `${stamp(s.start)} 开始，已归档 ${live.length} 条，待处理 ${todo} 条${rest.length ? `。还有 ${rest.length} 条没归档（第 ${rest.map((m) => m.n).join('、')} 条），用户还没确认，不要改，这里不列` : ''}。`, '');
  L.push('## 给 AI 的处理要求', '');
  L.push(`- 跑测页：${tick(s.target.file || s.target.url)}`, `- 要改的源码：${s.target.source.map(tick).join('、') || '没有登记，先问用户'}`);
  if (s.target.notes) L.push(`- 项目说明：${s.target.notes}`);
  if (s.target.build) L.push(`- 改完打包：${s.target.build}`);
  if (packed(s.target)) L.push(`- ${packed(s.target)}`); if (live.some((m) => m.scope)) L.push(`- ${SCOPES}`);
  L.push('- 逐条处理。先看这一条的截图，再读留言。', `- ${HEARD}`, '- 「源码里可能的位置」只是按名字搜出来的线索，动手前要自己确认。', '- 意思不清楚、或几条互相冲突的，不要猜着改：标为 ask，写明要用户定什么，并在对话里直接和用户谈清楚。');
  L.push(`- 每处理完一条就回写状态：${tick(`${back} "${dir}" <编号> done|ask|skip "一句话说明改了什么"`)}`, `- 不能执行命令的话，把结果写进 ${tick(join(dir, '回写.json'))}，格式：${tick('{ "1": { "status": "done", "reply": "一句话说明" } }')}，键是编号，status 是 done / ask / skip。`, '- 图片路径相对本文件所在目录；同目录的 `marks.json` 有同样内容的原始数据。', '');
  if (live.some((m) => m.talk)) L.splice(L.length - 1, 0, '- 标着「随时说」的，是边玩边说的，停顿不到 4 秒的话并成一条，所以一条里可能有几件事，也可能一件事分在相邻两条里；「刚才」「这个」指什么，看开口前一两秒的画面、鼠标指过的东西和操作。只是闲聊、没有意见的，标 skip。');
  for (const m of live) L.push(...itemLines(m, s.start));
  writeFileSync(join(dir, '清单.md'), L.join('\n'));
}
