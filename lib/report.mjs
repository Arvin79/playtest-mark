// 把一轮跑测写成给 AI 看的 清单.md。marks.json 是原始数据，清单.md 每次都由它重新生成。
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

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

export function writeReport(dir, s, tool) {
  const live = s.marks.filter((m) => !m.deleted), todo = live.filter((m) => m.status === 'todo').length, L = [];
  L.push(`# 跑测清单 · ${s.target.name}`, '', `${stamp(s.start)} 开始，共 ${live.length} 条，待处理 ${todo} 条。`, '');
  L.push('## 给 AI 的处理要求', '');
  L.push(`- 跑测页：${tick(s.target.file || s.target.url)}`, `- 要改的源码：${s.target.source.map(tick).join('、') || '没有登记，先问用户'}`);
  if (s.target.notes) L.push(`- 项目说明：${s.target.notes}`);
  if (s.target.build) L.push(`- 改完打包：${s.target.build}`);
  L.push('- 逐条处理。先看这一条的截图，再读留言；留言是语音转写，可能有同音错字，和截图对不上时以截图和上下文为准。', '- 「源码里可能的位置」只是按名字搜出来的线索，动手前要自己确认。', '- 意思不清楚、或几条互相冲突的，不要猜着改：标为 ask 并写明要用户定什么。');
  L.push(`- 每处理完一条就回写状态：${tick(`"${process.execPath}" "${tool}" status "${dir}" <编号> done|ask|skip "一句话说明改了什么"`)}`, `- 不能执行命令的话，把结果写进 ${tick(join(dir, '回写.json'))}，格式：${tick('{ "1": { "status": "done", "reply": "一句话说明" } }')}，键是编号，status 是 done / ask / skip。`, '- 图片路径相对本文件所在目录；同目录的 `marks.json` 有同样内容的原始数据。', '');
  for (const m of live) {
    const say = m.text || (m.asr !== 'busy' && m.asr !== 'error' && m.note) || '', name = m.target?.label || KIND[m.kind];
    L.push(`## ${m.n}. [${KIND[m.kind]}] ${cut(name, 40)}`, '');
    L.push(say ? `> ${say.replace(/\n/g, '\n> ')}` : m.asr === 'busy' ? '> （语音还在转写）' : m.asr === 'error' ? `> （转写失败：${cut(m.asrError, 160)}。录音在 ${m.audio}）` : '> （没有听到内容，看截图或问用户）', '');
    if (m.note && say !== m.note) L.push(`补充文字：${m.note}`, '');
    L.push(`- 状态：${{ todo: '待处理', done: '已改', ask: '有疑问', skip: '不改' }[m.status]}${m.reply ? `。${m.reply}` : ''}`);
    L.push(`- 时间：${stamp(m.at)}（跑测第 ${span(m.at - s.start)}）`);
    if (m.state?.summary) L.push(`- 当时状态：${m.state.summary}`);
    if (m.state?.url) L.push(`- 回到这个状态：${m.state.url}`);
    L.push(...what(m));
    if (m.kind === 'live') {
      if (m.clip) L.push(`- 画面：${m.clip.sheet ? `下图从左到右、从上到下共 ${m.clip.cells} 格，每格相隔 ${m.clip.step} 秒，第 ${m.clip.mark} 格左右开始说话（之前是按键前的画面）` : m.clip.stills ? `下面 ${m.clip.stills.length} 张，时间以开始说话为 0：${m.clip.stills.map((x) => `${x.t} 秒`).join('、')}` : '没有拼图'}${m.clip.video ? `；带声音的视频 ${tick(m.clip.video)}` : ''}`);
      if (m.keys) L.push(`- 操作（0 秒 = 开始说话）：${m.keys}`);
      if (m.trace) L.push(`- 逐帧数据（位置、操作）：${tick(m.trace)}`);
    }
    for (const [k, alt] of [['full', '整屏，标出位置'], ['crop', '标记处放大']]) if (m[k]) L.push('', `![${alt}](${m[k]})`);
    if (m.clip?.sheet) L.push('', `![画面序列](${m.clip.sheet})`); for (const x of m.clip?.stills || []) L.push('', `![${x.t} 秒](${x.f})`);
    L.push('');
  }
  writeFileSync(join(dir, '清单.md'), L.join('\n'));
}

/** 导出用的两份总表：哪个 html、哪一轮、什么时间、说了什么。projects = [{ name, where, rounds: [一轮的原始数据] }] */
export function overview(projects) {
  const ST = { todo: '待处理', done: '已改', ask: '有疑问', skip: '不改' }, now = Date.now(), all = projects.flatMap((p) => p.rounds), n = all.reduce((a, s) => a + s.marks.filter((m) => !m.deleted).length, 0), cell = (s, k) => cut(s, k).replace(/\|/g, '／'), L = ['# 跑测记录总表', '', `导出时间 ${stamp(now)}。${projects.length} 个 html，${all.length} 轮，${n} 条标记。`, '', '每一轮的截图、录音和处理要求在它自己的文件夹里，从那里的 `清单.md` 看起。同样内容的数据在 `全部记录.json`。', ''];
  for (const p of projects) {
    L.push(`## ${p.name}`, '', `- html：${tick(p.where)}`, '');
    for (const s of p.rounds) { const live = s.marks.filter((m) => !m.deleted), end = Math.max(s.start, ...live.map((m) => m.at)); L.push(`### ${stamp(s.start)} 开始，最后一条 ${stamp(end)}，${live.length} 条`, '', `文件夹：[${s.id}](<${s.id}/清单.md>)`, '', '| 编号 | 时间 | 标记的东西 | 留言 | 状态 |', '|---|---|---|---|---|', ...live.map((m) => `| ${m.n} | ${stamp(m.at)} | ${cell(m.target?.label || KIND[m.kind], 40)} | ${cell([m.text, m.note].filter(Boolean).join('；') || '（没有内容）', 200)} | ${ST[m.status]}${m.reply ? `：${cell(m.reply, 80)}` : ''} |`), ''); }
  }
  const data = { exported: now, exportedAt: stamp(now), projects: projects.map((p) => ({ name: p.name, html: p.where, rounds: p.rounds.map((s) => ({ folder: s.id, start: s.start, startAt: stamp(s.start), html: s.target.file || s.target.url, source: s.target.source, marks: s.marks.map((m) => ({ ...m, time: stamp(m.at) })) })) })) };
  return { md: L.join('\n'), json: JSON.stringify(data, null, 1) };
}
