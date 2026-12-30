// 边跑边改：用户在首页归档了的，才交给对话里的 AI，它收到就直接改。没归档的只存着，AI 不动。
// 标记上的两个时间：archived = 用户归档了（这条看过了，无需再次修改）；taken = AI 收到了。都存进 marks.json，工具重开也不会丢。
/** 归档了：内容不能再改，AI 可以动手。以前版本「提交」过的（sent）、AI 处理过的，也算 */
export const archived = (m) => !!(m.archived || m.sent || m.taken || m.reply || m.status !== 'todo');
/** 归档了、AI 还没收到。这时还能取消归档 */
export const queued = (m) => archived(m) && !m.taken && !m.reply && m.status === 'todo' && !m.deleted;
const QUIET = +process.env.MARK_QUIET || 3000;   // 归档后等一会儿再交：一条条点的能凑成一批，点错了也来得及取消

/** sessions：给出全部跑测轮次，旧的在前 */
export function createFeed(sessions) {
  const links = new Map(); let on = false, last = 0, put = 0, waiting = 0, dirty = true, seen = 0, work = [];
  const queue = () => sessions().flatMap((s) => s.marks.filter(queued).map((m) => ({ s, m })));
  const ready = ({ m }) => m.asr !== 'busy' && !(m.talk && !m.clip && Date.now() - m.at < 30000);   // 等文字转完、画面做好
  return {
    /** 又存了一条，用户还在玩 */
    touch() { last = Date.now(); },
    /** 归档了 */
    put() { last = put = Date.now(); dirty = true; },
    get idle() { return Date.now() - last; },
    start() { on = true; last = seen = Date.now(); dirty = true; },
    stop() { on = false; },
    took(R) { for (const { m } of R) m.taken = Date.now(); work = R.map((x) => x.m); },
    /** 每个连着的 AI 客户端每 4 秒报一次到；12 秒没消息就当断开了 */
    hi(id, o) { links.set(id, { ...o, at: Date.now() }); },
    get links() { for (const [k, v] of links) if (Date.now() - v.at > 12000) links.delete(k); return [...links.values()].sort((a, b) => (b.talk || 0) - (a.talk || 0) || b.since - a.since).map(({ at, ...o }) => o); },
    /** wait：AI 等着收；work：收到了还没处理完；talk：处理完了，停在对话里 */
    get state() { return waiting ? 'wait' : !on || Date.now() - seen > 2 * 3600000 ? '' : work.some((m) => m.status === 'todo') ? 'work' : 'talk'; },
    /** 等归档。没有就到点返回空的，停了返回 null */
    async wait(ms, gone) {
      if (!on) this.start(); waiting++; dirty = true;
      try {
        for (const end = Date.now() + ms; !gone() && on; await new Promise((r) => setTimeout(r, 200))) {
          if (dirty && Date.now() - put > QUIET) { const Q = queue(), R = Q.filter(ready); if (R.length) return R; dirty = Q.length > 0; }
          if (Date.now() >= end) return [];
        }
        return on ? [] : null;
      } finally { waiting--; seen = Date.now(); }
    },
  };
}
