// 边跑边改：用户在首页核对完点「提交」，这一批才交给对话里的 AI。提交以后锁住，细节在 AI 对话里聊。
// 标记上的两个时间：sent = 用户点了提交；taken = AI 收到了。都存进 marks.json，工具重开也不会丢。
/** 提交过，或者 AI 已经回过话的：内容不能再改 */
export const locked = (m) => !!(m.sent || m.reply || m.status !== 'todo');

/** sessions：给出全部跑测轮次 */
export function createFeed(sessions) {
  const links = new Map(); let on = false, last = 0, waiting = 0, dirty = true, seen = 0, work = [];
  const queue = () => sessions().flatMap((s) => s.marks.filter((m) => m.sent && !m.taken && !m.deleted && m.status === 'todo').map((m) => ({ s, m })));
  return {
    /** 用户还在记，AI 就不会因为太久没动静停下 */
    touch() { last = Date.now(); },
    get idle() { return Date.now() - last; },
    submit() { dirty = true; last = Date.now(); },
    start() { on = true; last = seen = Date.now(); },
    stop() { on = false; },
    took(R) { for (const { m } of R) m.taken = Date.now(); work = R.map((x) => x.m); },
    /** 每个连着的 AI 客户端每 4 秒报一次到；12 秒没消息就当断开了 */
    hi(id, o) { links.set(id, { ...o, at: Date.now() }); },
    get links() { for (const [k, v] of links) if (Date.now() - v.at > 12000) links.delete(k); return [...links.values()].sort((a, b) => (b.talk || 0) - (a.talk || 0) || b.since - a.since).map(({ at, ...o }) => o); },
    /** wait：AI 等着收；work：收到了还没处理完；talk：处理完了，在对话里等用户 */
    get state() { return waiting ? 'wait' : !on || Date.now() - seen > 2 * 3600000 ? '' : work.some((m) => m.status === 'todo') ? 'work' : 'talk'; },
    /** 等一次提交。没有就到点返回空的，停了返回 null */
    async wait(ms, gone) {
      if (!on) this.start(); waiting++; dirty = true;
      try {
        for (const end = Date.now() + ms; !gone() && on; await new Promise((r) => setTimeout(r, 200))) { if (dirty) { dirty = false; const R = queue(); if (R.length) return R; } if (Date.now() >= end) return []; }
        return on ? [] : null;
      } finally { waiting--; seen = Date.now(); }
    },
  };
}
