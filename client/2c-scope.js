// 改哪里：「交互文档」这类 html，中间是能玩的原型，外面一圈是文档（右侧说明、画面上的编号、顶部栏）。点在哪一块，就先当要改哪一块，用户随时能换。
// 认的是交互文档的固定外框：#stage + #spec-drawer。没有这套外框的页面不分，scope 不出现。
const SCOPE = { proto: '改原型', doc: '只改文档' }, isDoc = () => !!(document.getElementById('stage') && document.getElementById('spec-drawer'));
/** 从里往外，先碰到哪一块就算哪一块。外层的 #viewport-wrap 展开说明时会带上 spec-open，所以不能只看名字里有没有 spec。 */
function scopeOf(e) {
  if (!isDoc()) return undefined; while (e && e.ownerDocument !== document) e = e.ownerDocument.defaultView?.frameElement;   // 原型在内嵌页里：看这个内嵌页放在哪一块
  for (; e && e !== document.body; e = e.parentElement || e.getRootNode().host) { if (e.id === 'stage' || e.id === 'viewport-wrap') return 'proto'; if (e.id === 'spec-drawer' || e.matches('.spec-pins-layer, .demo-topbar, [class^="spec-"], [id^="spec-"]')) return 'doc'; }
  return 'proto';
}
/** 冻结时编号那一层会盖满原型，空白处不算点到它 */
function scopeAt(x, y, skip) { if (!isDoc()) return undefined; const d = pickDom(document, x, y, skip); return scopeOf(d?.el || d?.canvas || stack(document, x, y, skip).find((e) => !e.matches('.spec-pins-layer'))); }
/** 框了一片：撒点数一数，哪边多算哪边 */
function scopeIn(R, skip) { if (!isDoc()) return undefined; let n = 0; for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) if (scopeAt(R.x + (R.w * (i + 0.5)) / 5, R.y + (R.h * (j + 0.5)) / 5, skip) === 'doc') n++; return n > 12 ? 'doc' : 'proto'; }
const one = (e) => (e?.innerText || '').replace(/\s+/g, ' ').trim();
/** 点的是文档的哪一处，写成「交互说明 > 01. 选队场景 > 1 队伍圈入队 > @程序」。 */
function docPlace(e) {
  if (!e || e.ownerDocument !== document) return ''; const pin = e.closest('.spec-pin'); if (pin) return `画面上的编号 ${one(pin)}${pin.title ? ` ${pin.title}` : ''}`; if (e.closest('.demo-topbar')) return '顶部栏';
  const D = e.closest('#spec-drawer'); if (!D) return ''; const card = e.closest('.spec-card'); let tag = card || e; while (tag && tag !== D && !tag.matches('.spec-chap-tag')) tag = tag.previousElementSibling || tag.parentElement;
  return ['右侧说明', D.querySelector('.spec-tab-btn.active')?.firstChild?.textContent.trim(), tag !== D && one(tag), card && one(card.querySelector('.spec-card-head')).replace(/\s*联动.*$/, ''), one(e.closest('.spec-role-block')?.querySelector('.spec-role-block-head'))].filter(Boolean).join(' > ');
}
