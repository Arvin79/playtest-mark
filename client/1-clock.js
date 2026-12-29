// 冻结：接管一个窗口的 requestAnimationFrame、定时器、时钟、CSS 动画、音视频。冻结期间页面时间停住，恢复后接着走，不会跳一段。
function installClock(w) {
  if (w.__markClock) return w.__markClock;
  const P = w.performance, D = w.Date, raw = { raf: w.requestAnimationFrame.bind(w), caf: w.cancelAnimationFrame.bind(w), st: w.setTimeout.bind(w), ct: w.clearTimeout.bind(w), si: w.setInterval.bind(w), ci: w.clearInterval.bind(w), now: P.now.bind(P), date: D.now.bind(D), AC: w.AudioContext };
  let frozen = false, at = 0, dateAt = 0, lost = 0, seq = 1e6, paused = null;
  const rafs = new Map(), timers = new Map(), audio = new Set(), waking = new Set(), now = () => (frozen ? at : raw.now()) - lost, date = () => (frozen ? dateAt : raw.date()) - Math.round(lost);
  const armRaf = (id, r) => { r.h = raw.raf((t) => { rafs.delete(id); r.fn.call(w, t - lost); }); };
  w.requestAnimationFrame = (fn) => { const id = ++seq, r = { fn }; rafs.set(id, r); if (!frozen) armRaf(id, r); return id; };
  w.cancelAnimationFrame = (id) => { const r = rafs.get(id); if (r) { rafs.delete(id); raw.caf(r.h); } else raw.caf(id); };
  const arm = (id, t, ms) => {
    t.due = raw.now() + ms;
    t.h = raw.st(() => { if (t.every != null) arm(id, t, Math.max(t.every, 4)); else timers.delete(id); t.fn.apply(w, t.args); }, ms);
  };
  const add = (native, repeat) => (fn, ms, ...args) => { if (typeof fn !== 'function') return native(fn, ms, ...args); const id = ++seq, d = Math.max(0, +ms || 0), t = { fn, args, every: repeat ? d : null, left: d }; timers.set(id, t); if (!frozen) arm(id, t, d); return id; };
  const drop = (native) => (id) => { const t = timers.get(id); if (t) { timers.delete(id); raw.ct(t.h); } else native(id); };
  w.setTimeout = add(raw.st, false); w.setInterval = add(raw.si, true); w.clearTimeout = drop(raw.ct); w.clearInterval = drop(raw.ci);
  P.now = now; D.now = date; w.Date = new Proxy(D, { construct: (T, a, N) => Reflect.construct(T, a.length ? a : [date()], N === w.Date ? T : N), apply: () => new D(date()).toString() });
  const ts = Object.getOwnPropertyDescriptor(w.Event.prototype, 'timeStamp'); if (ts?.get) Object.defineProperty(w.Event.prototype, 'timeStamp', { ...ts, get() { return ts.get.call(this) - lost; } });
  for (const k of ['AudioContext', 'webkitAudioContext']) if (w[k]) w[k] = new Proxy(w[k], { construct(T, a, N) { const c = Reflect.construct(T, a, N); audio.add(c); return c; } });
  const play = w.HTMLMediaElement.prototype.play, media = new Set(); w.HTMLMediaElement.prototype.play = function (...a) { media.add(this); return play.apply(this, a); };
  const each = (L, fn) => { for (const x of L) try { fn(x); } catch {} };   // 一个停不下来，不耽误别的
  return (w.__markClock = {
    raw, get frozen() { return frozen; },
    freeze() {
      if (frozen) return; at = raw.now(); dateAt = raw.date(); frozen = true;
      for (const r of rafs.values()) raw.caf(r.h); for (const t of timers.values()) { raw.ct(t.h); t.left = Math.max(0, t.due - at); }
      const doc = w.document, els = new Set([...media, ...doc.querySelectorAll('audio,video')]);
      paused = { anims: doc.getAnimations().filter((a) => a.playState === 'running'), media: [...els].filter((m) => !m.paused), audio: [...audio].filter((c) => c.state === 'running' || waking.has(c)), svg: [...doc.querySelectorAll('svg')].filter((s) => s.animationsPaused && !s.animationsPaused()) };
      each(paused.anims, (a) => a.pause()); each(paused.media, (m) => m.pause()); each(paused.audio, (c) => c.suspend().catch(() => {})); each(paused.svg, (s) => s.pauseAnimations());
    },
    resume() {
      if (!frozen) return; lost += raw.now() - at; frozen = false;
      each(paused.anims, (a) => a.play()); each(paused.media, (m) => play.call(m).catch(() => {})); each(paused.svg, (s) => s.unpauseAnimations());
      each(paused.audio, (c) => { waking.add(c); c.resume().catch(() => {}).finally(() => waking.delete(c)); });   // 刚恢复、还没真响起来又冻结：也要算在响
      for (const [id, r] of rafs) armRaf(id, r); for (const [id, t] of timers) arm(id, t, t.left);
    },
  });
}
