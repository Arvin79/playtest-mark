// 边跑边改：记录存好就自动交给对话里的 AI，不用用户点什么。用户归档 = 无需再次修改，AI 不再碰。
// 标记上的两个时间：taken = AI 收到了；archived = 用户归档了。都存进 marks.json，工具重开也不会丢。
/** 归档过的。以前版本「提交」后又处理完的，也算归档 */
export const archived = (m) => ('archived' in m ? !!m.archived : !!(m.sent && ['done', 'skip'].includes(m.status)));
/** AI 已经拿走，或者归档了：内容不能再改，要改就在 AI 对话里说 */
export const locked = (m) => !!(m.taken || m.reply || m.status !== 'todo' || archived(m));
const QUIET = +process.env.MARK_QUIET || 5000, MOST = 20000;   // 最后一条存好后停多久才交：连着说的几句放在一起，也留出改字的时间；一直在说也不能等太久

/** sessions：给出全部跑测轮次，旧的在前 */
export function createFeed(sessions) {
  const links = new Map(); let on = false, last = 0, saved = 0, typing = 0, waiting = 0, dirty = true, seen = 0, base = '', work = [];
  /** 还没交给 AI 的。只算最近一轮和之后的；更早的要用户说了才收 */
  const left = (from) => sessions().flatMap((s) => s.marks.filter((m) => !locked(m) && !m.deleted && s.id >= from).map((m) => ({ s, m })));
  const ready = ({ m }) => m.asr !== 'busy' && !(m.talk && !m.clip && Date.now() - m.at < 30000);   // 等文字转完、画面做好
  return {
    /** 又存了一条 */
    touch() { last = saved = Date.now(); dirty = true; },
    /** 用户正在首页改字，先别拿走 */
    hold() { last = typing = Date.now(); },
    get idle() { return Date.now() - last; },
    /** 开始：从最近一轮算起。返回更早还有几条没处理 */
    start() { on = true; last = seen = Date.now(); dirty = true; base = sessions().at(-1)?.id || ''; return left('').length - left(base).length; },
    /** 用户说更早的也要改 */
    older() { base = ''; dirty = true; },
    stop() { on = false; },
    took(R) { for (const { m } of R) m.taken = Date.now(); work = R.map((x) => x.m); },
    /** 每个连着的 AI 客户端每 4 秒报一次到；12 秒没消息就当断开了 */
    hi(id, o) { links.set(id, { ...o, at: Date.now() }); },
    get links() { for (const [k, v] of links) if (Date.now() - v.at > 12000) links.delete(k); return [...links.values()].sort((a, b) => (b.talk || 0) - (a.talk || 0) || b.since - a.since).map(({ at, ...o }) => o); },
    /** wait：AI 等着收；work：收到了还没处理完；talk：处理完了，停在对话里 */
    get state() { return waiting ? 'wait' : !on || Date.now() - seen > 2 * 3600000 ? '' : work.some((m) => m.status === 'todo' && !archived(m)) ? 'work' : 'talk'; },
    /** 等新记录。没有就到点返回空的，停了返回 null */
    async wait(ms, gone) {
      if (!on) this.start(); waiting++; dirty = true; let had = 0;   // had：这一批里最早那条什么时候开始等的
      try {
        for (const end = Date.now() + ms; !gone() && on; await new Promise((r) => setTimeout(r, 300))) {
          if (dirty || had) {
            dirty = false; const R = left(base), t = Date.now(); had = R.length ? had || t : 0;
            if (R.length && t - typing > QUIET && (t - saved > QUIET || t - had > MOST)) { const G = R.filter(ready); if (G.length) return G; }
          }
          if (Date.now() >= end) return [];
        }
        return on ? [] : null;
      } finally { waiting--; seen = Date.now(); }
    },
  };
}
