// 标记列表：每条说了什么、转成了什么字。冻结时在标记层里（能点）；平时叠在页面上，按住 Alt 才接鼠标，不抢游戏操作。
const CSS_LIST = `.ml{position:fixed;left:12px;top:12px;width:300px;max-height:calc(100% - 84px);display:flex;flex-direction:column;border-radius:6px;background:rgba(18,20,24,.92);color:#F2F3F5;font:13px/1.5 "Microsoft YaHei",sans-serif;cursor:default;overflow:hidden;text-align:left}
.ml *{box-sizing:border-box}.ml header{flex:none;display:flex;align-items:center;gap:8px;height:36px;padding:0 12px;border-bottom:1px solid #343A44}.ml header b{flex:1;font-weight:600}.ml kbd{font:600 11px/18px Arial;padding:0 6px;border-radius:3px;background:#343A44;color:#F2F3F5}.ml header span{color:#AEB4BE;font-size:12px}
.ml ol{flex:1;min-height:0;margin:0;padding:0;list-style:none;overflow-y:auto;scrollbar-width:thin;scrollbar-color:#434B57 transparent}.ml li{display:grid;grid-template-columns:20px 1fr;gap:2px 8px;padding:8px 12px;border-bottom:1px solid rgba(255,255,255,.07)}.ml li:last-child{border:0}
.ml li>i{font:700 12px/20px Arial;color:#AEB4BE;font-style:normal}.ml li p{margin:0;overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}.ml li p.dim{color:#AEB4BE}
.ml li small{grid-column:2;font-size:12px;color:#AEB4BE;overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}.ml li small b{font-weight:600}.ml .run b{color:#7CC4FF}.ml .ok b{color:#6EDC9A}.ml .you b{color:#FFB020}.ml .bad b{color:#FF8A80}
.ml .go{flex:none;margin:8px 12px;padding:8px;border:0;border-radius:4px;background:#FFB020;color:#17130A;font:600 13px/18px "Microsoft YaHei",sans-serif;cursor:pointer}.ml.tap li{cursor:pointer}.ml.tap li:hover{background:#262B33}.ml.tap li:focus-visible{outline:2px solid #FFD27A;outline-offset:-2px}.ml.away{opacity:.12;pointer-events:none}
.mp{position:fixed;left:12px;top:calc(50% + 6px);display:flex;align-items:center;gap:8px;padding:6px 10px;border-radius:4px;background:rgba(18,20,24,.8); color:#F2F3F5;font:12px/18px "Microsoft YaHei",sans-serif;white-space:nowrap}.mp kbd{font:600 11px/18px Arial;padding:0 6px;border-radius:3px;background:#434B57}.mp em{font-style:normal;color:#FFB020}:host(.peek) .ml,:host(.peek) .mp{pointer-events:auto;cursor:pointer}`;

/** 一条现在的状态：[颜色类, 状态, 补充说明] */
function markState(m) {
  const said = m.text || m.note; if (m.asr === 'busy') return ['run', '语音转文字中', '']; if (m.asr === 'error' && !said) return ['bad', '转文字失败', '点开可以重试，或直接打字'];
  if (!said && !m.archived) return ['bad', '没有内容', '点开可以补一句']; return { done: ['ok', 'AI 已改', m.reply], ask: ['you', 'AI 有疑问', m.reply], skip: ['', 'AI 说不改', m.reply] }[m.status] || (m.taken ? ['run', 'AI 正在改', ''] : m.archived ? ['run', '已归档，等 AI 来改', ''] : ['', '已存好，没归档', '']);
}
/** 展开的列表。onPick 有值才能点。 */
function listPanel(d, data, onPick) {
  const E = (tag, cls, text) => { const e = d.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }, box = E('div', 'ml' + (onPick ? ' tap' : '')), top = E('header'), ol = E('ol');
  top.append(E('b', '', `本轮标记 ${data.marks.length} 条`), E('span', '', '收起'), E('kbd', '', KEYS.list.name)); box.append(top, ol);
  for (const m of [...data.marks].reverse()) {
    const li = E('li'), [cls, st, more] = markState(m), said = m.text || m.note, s = E('small', cls); s.append(E('b', '', (m.scope === 'doc' ? '只改文档　' : '') + st), more ? `　${more}` : '');
    li.append(E('i', '', m.n), E('p', said ? '' : 'dim', said || (m.asr === 'busy' ? '……' : m.label)), s); if (m.text && m.note) { const p = E('small', '', `打字：${m.note}`); li.insertBefore(p, s); }
    li.dataset.n = m.n; if (onPick) { li.tabIndex = 0; li.title = '打开这一条'; li.onclick = () => onPick(m.n); li.onkeydown = (e) => { if (e.key === 'Enter') { e.stopPropagation(); onPick(m.n); } }; } ol.append(li);
  }
  if (!data.marks.length) { const li = E('li'); li.append(E('i'), E('p', 'dim', '还没有标记。冻结后点控件或拖框，直接说话就行')); ol.append(li); }
  const open = data.marks.filter((m) => !m.archived).length; if (onPick && open) { const go = E('button', 'go', `去首页归档（${open} 条）`); go.type = 'button'; go.onclick = () => onPick(''); box.append(go); }
  return box;
}
/** 收起时的小条。 */
function listPill(d, data) {
  const E = (tag, text) => { const e = d.createElement(tag); e.textContent = text; return e; }, box = d.createElement('div'), n = (f) => data.marks.filter(f).length, busy = n((m) => m.asr === 'busy'), ask = n((m) => m.status === 'ask'); box.className = 'mp';
  box.append(E('span', [`标记 ${data.marks.length}`, busy && `转文字 ${busy}`].filter(Boolean).join('，'))); if (data.ai === 'work') box.append(E('em', 'AI 正在后台改，测试包可能不稳定')); if (ask) box.append(E('em', `AI 有疑问 ${ask}`)); box.append(E('kbd', KEYS.list.name)); return box;
}
