// 全程说：按一次开始，之后一直玩、随时说。停顿不到 4 秒的话并成一条；画面一直滚动留着，句子说完再按它的时间回头挑。
const JOIN = 4000, LONG = 40000;   // 停顿多久才算说完一条（边玩边想，一句话中间停 2～4 秒很常见）；一条最长多久
const BACK = 5000, LAG = 450;   // 带上开口前多久的画面；第一个字出来比真正开口晚多少（实测约 0.45 秒）
/** 最早还用得着的时刻：还没存的那条的开口前几秒。再早的画面、按键、录音都可以扔。 */
const talkNeed = (T = live) => Math.min(raw.now(), ...[...(T?.open || [])].map((s) => s.a)) - BACK - 1500;

/** 边听边断句。on.start 一句开始，on.part 有新字，on.end 这句说完。 */
function sentences(track, on, ev) {
  let r, stopped = false, ended = null; const go = () => {
    const me = (r = new SR()), S = new Map(); Object.assign(me, { lang: 'zh-CN', processLocally: true, continuous: true, interimResults: true }); const end = (s) => { if (s.done) return; s.done = true; on.end(s); };
    me.onresult = (e) => { on.any(); const t = raw.now(); for (let i = e.resultIndex; i < e.results.length; i++) {
      const text = tidy(e.results[i][0].transcript); let s = S.get(i); if (!s) { if (!text) continue; S.set(i, (s = { a: t - LAG, b: t, text: '' })); on.start(s); }
      if (s.done) continue;   // 只认 Chrome 自己断的句。自己按停顿切会切在字中间，前后两半都听不准
      if (text && text !== s.text) { if (text.length > s.text.length) s.b = t; s.text = text; on.part(s); } if (e.results[i].isFinal) end(s); } };
    for (const k of ['start', 'speechstart']) me['on' + k] = () => ev.push(`${Math.round(raw.now())} ${k}`); me.onerror = (e) => { ev.push(`${Math.round(raw.now())} error ${e.error}`); if (e.error !== 'no-speech' && e.error !== 'aborted') { stopped = true; on.fail(e.error); } };
    me.onend = () => { ev.push(`${Math.round(raw.now())} end`); for (const s of S.values()) end(s); if (stopped) ended?.(); else if (me === r) raw.st(() => !stopped && me === r && again(), 50); }; me.start(track);
  }, again = () => { try { go(); } catch (e) { stopped = true; on.fail(e.message); } }; go();
  return { kick() { if (stopped) return; ev.push(`${Math.round(raw.now())} kick`); const o = r; again(); try { o.abort(); } catch {} }, stop: () => new Promise((ok) => { ended = ok; if (stopped) return ok(); stopped = true; try { r.stop(); } catch { ok(); } raw.st(ok, 2500); }) };
}
/** 录音一直滚动留着，每句单独剪一段 wav。 */
function tape(track, T) {
  const L = [], reader = new MediaStreamTrackProcessor({ track }).readable.getReader(), o = { rate: 16000, peak: 0, loud: 0 };
  (async () => { for (;;) { const { value: v, done } = await reader.read(); if (done) break; const x = new Float32Array(v.numberOfFrames); v.copyTo(x, { planeIndex: 0, format: 'f32-planar' }); const k = Math.max(1, Math.round(v.sampleRate / 16000)), y = new Int16Array(Math.floor(x.length / k)); o.rate = Math.round(v.sampleRate / k); v.close();
    for (let i = 0; i < y.length; i++) { let a = 0; for (let j = 0; j < k; j++) a += x[i * k + j]; a /= k; o.peak = Math.max(o.peak, Math.abs(a)); y[i] = Math.max(-1, Math.min(1, a)) * 32767; } if (y.some((v) => Math.abs(v) > 1600)) o.loud += (y.length / o.rate) * 1000; L.push({ t: raw.now(), y }); const n = talkNeed(T); while (L[0]?.t < n) L.shift(); } })().catch(() => {}); const born = raw.now();
  o.cut = (a, b) => { const P = L.filter((c) => c.t >= a && c.t <= b).map((c) => c.y); if (born > a && P.length) P.unshift(new Int16Array(Math.round(((born - a) / 1000) * o.rate)));   // 刚开始听就开口：前面补空白，和画面对齐
    const n = P.reduce((s, c) => s + c.length, 0) * 2; if (!n) return null; const h = new DataView(new ArrayBuffer(44)), w = (p, s) => [...s].forEach((c, i) => h.setUint8(p + i, c.charCodeAt(0)));
    w(0, 'RIFF'); h.setUint32(4, 36 + n, true); w(8, 'WAVEfmt '); h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, 1, true); h.setUint32(24, o.rate, true); h.setUint32(28, o.rate * 2, true); h.setUint16(32, 2, true); h.setUint16(34, 16, true); w(36, 'data'); h.setUint32(40, n, true); return new Blob([h, ...P], { type: 'audio/wav' }); };
  return o;
}

// ── 鼠标指过、点过什么。锁着鼠标的 3D 玩法看准星，在每句开口时认一次
function pointAt(click) {
  if (!live?.pts || locked()) return; const t = raw.now(), c = live.pts.at(-1), key = `${Math.round(mouse.x)},${Math.round(mouse.y)}`; if (!click && c?.key === key && t - live.seen < 1000) { c.b = t; return; } live.seen = t;
  let e = null; try { e = pickDom(document, mouse.x, mouse.y)?.el || null; } catch {} const label = e ? labelDom(e) : ''; let p = c;
  if (!c || c.click || click || (c.el !== e && c.label !== label)) live.pts.push((p = { a: t, b: t, el: e, label, click: !!click }));
  p.b = t; p.key = key; if (e && !p.info && (click || p.b - p.a >= 200)) try { Object.assign(p, describe({ kind: 'dom', el: e })); } catch {}
  const n = talkNeed(); while (live.pts.length > 1 && live.pts[0].b < n) live.pts.shift();
}
raw.si(() => { if (mode === 'idle') pointAt(); }, 250); window.addEventListener('mousedown', (e) => { if (e.isTrusted && mode === 'idle') { mouse = { x: e.clientX, y: e.clientY }; pointAt(true); } }, true);
function aim3() { try { const k = locked(), b = k && boxOf(k), p = b ? { x: b.x + b.w / 2, y: b.y + b.h / 2 } : mouse; if (!k && pickDom(document, p.x, p.y)?.el) return null; prepare3(ask('names', [])); const h = view3 && pick3(p.x, p.y); return h ? describe3(h) : null; } catch (e) { console.warn('[跑测标记]', e); return null; } finally { view3 = null; posed = new Map(); } }

// ── 挑图：开口、开口前刚按键或点击的那两下、开口前 1.5 秒、说完，这几张先要，再补画面变化最大的，最多 6 张，中间停顿过的多给几张；画面没变就不重复放
async function pickFrames(F, a, b, acts, more) {
  const c = new OffscreenCanvas(32, 18), g = c.getContext('2d', { willReadFrequently: true }), S = []; for (const f of F) { const m = await createImageBitmap(f.blob, { resizeWidth: 32, resizeHeight: 18 }); g.drawImage(m, 0, 0); m.close(); S.push(g.getImageData(0, 0, 32, 18).data); }
  const far = (i, j) => { let m = 0; for (let k = 0; k < S[i].length; k++) m = Math.max(m, Math.abs(S[i][k] - S[j][k])); return m; }, move = (i) => { let s = 0; for (let k = 0; k < S[i].length; k++) s += Math.abs(S[i][k] - S[i - 1][k]); return s; };
  const near = (t) => F.reduce((n, f, i) => (Math.abs(f.t - t) < Math.abs(F[n].t - t) ? i : n), 0), max = Math.min(10, 6 + more.length), K = [near(a)], add = (i) => { if (K.length < max && K.every((k) => far(k, i) > 10)) K.push(i); }; for (const t of more) add(near(t)); for (const t of acts) add(near(t + 300)); add(near(a - 1500)); add(near(b));
  for (const i of F.map((_, i) => i).slice(1).sort((x, y) => move(y) - move(x))) if (K.every((k) => Math.abs(F[k].t - F[i].t) > 700)) add(i); return new Set(K);
}

// ── 开始、每句保存、结束
function talkTip() { if (live?.tip) live.tip.textContent = `在听　${live.n} 条　${KEYS.live.name} 结束${live.now ? '\n' + live.now.slice(-40) : ''}${live.news ? '\n' + live.news : ''}`; }
async function startTalk() {
  const T = (live = { on: false, open: new Set(), pts: [], n: 0, now: '', seen: 0, id: raw.date(), last: Promise.resolve(), ev: [] }); window.__mark.talk = T; drawList();
  const hint = raw.st(() => toast('等麦克风，浏览器在问的话点允许', 0), 900);
  T.off = () => { raw.ci(T.iv); raw.ct(T.wait); T.tracks?.forEach((t) => t.stop()); };
  try { const s = await takeMic(), track = s.getAudioTracks()[0]; T.tracks = [track, track.clone()]; T.tape = tape(T.tracks[1], T);   // 两路都要记着关，不然每说一次就多占一路，越来越卡
    // 有声音却一直不出字：识别可能没起来，重启它。连着重启就越隔越久，免得游戏声音让它一直重启
    let wait = 2000; T.iv = raw.si(() => { if (T.on && !T.open.size && T.tape.loud > wait) { T.tape.loud = 0; wait = Math.min(wait * 2, 60000); T.ear.kick(); } }, 500);
    const save = (g) => { raw.ct(T.wait); T.open.delete(g); if (T.group === g) T.group = null; if (!g.text) return; const job = gather(T, g); T.last = T.last.then(() => sendSay(T, job)).catch((e) => { T.lost = (T.lost || 0) + 1; T.tip = null; toast(`有一句没存上：${e.message}`, 5000, true); }); };
    T.flush = () => T.group && save(T.group);
    T.ear = sentences(track, {
      any() { T.tape.loud = 0; wait = 2000; },
      start(s) {
        const g = T.group; raw.ct(T.wait); if (g && s.a - g.b < JOIN && s.a - g.a < LONG) { g.segs.push(s); return; } if (g) save(g);
        const n = (T.group = { a: s.a, b: s.b, segs: [s], get text() { return this.segs.map((x) => x.text).filter((x) => /[^嗯呃额啊]/.test(x)).join('，'); } }); T.open.add(n);
        const c0 = raw.now(); n.state = stateNow(); n.aim = aim3(); (T.cost ||= []).push(Math.round(raw.now() - c0)); n.full = camFull();
      },
      part(s) { T.group.b = Math.max(T.group.b, s.b); T.now = T.group.text; talkTip(); },
      end() { const g = T.group; if (!g || g.segs.some((x) => !x.done)) return; raw.ct(T.wait); if (!T.on) return save(g); T.wait = raw.st(() => T.group === g && save(g), Math.max(0, g.b + JOIN + LAG - raw.now())); },
      fail(e) { T.dead ||= `语音识别停了（${e}），按 ${KEYS.live.name} 重新开始`; if (live !== T || !T.on) return; stopTalk(true); toast(T.dead, 6000, true); },
    }, T.ev); const lost = () => { T.dead ||= `麦克风断开了，接好再按 ${KEYS.live.name}`; if (live !== T || !T.on) return; stopTalk(true); toast(T.dead, 6000, true); }; for (const t of T.tracks) t.addEventListener('ended', lost); if (T.dead) throw new Error(T.dead);
  } catch (e) { live = null; T.off(); T.ear?.stop(); drawList(); return void toast(micError(e), 5000, true); } finally { raw.ct(hint); }
  T.on = true; T.tip = toast('在听', 0); T.tip.style.whiteSpace = 'pre-line'; talkTip();
}
/** 这一句要用的东西先拿到手，之后滚动扔掉也不怕。 */
function gather(T, s) {
  const D = raw.date() - raw.now(), from = s.a - BACK, to = s.b + 400, z = (t) => Math.round((t - s.a) / 100) / 10;
  const { frames, log: logs, samples: walk } = T.keep || { frames: cam.frames, log, samples };
  const F = frames.filter((f) => f.t - D >= from && f.t - D <= to).map((f) => ({ t: f.t - D, blob: f.blob })), keys = logs.filter((e) => e.t >= from && e.t <= to), ups = [], open = new Map(); for (const e of keys) if (e.d) open.set(e.k, e.t); else if (open.has(e.k)) { ups.push([open.get(e.k), e.t, e.k]); open.delete(e.k); } for (const [k, t] of open) ups.push([t, to, k]); ups.sort((x, y) => x[0] - y[0]);
  const P = T.pts.filter((p) => p.info && p.b >= from && p.a <= to), long = (p, q) => Math.min(p.b, q.b) - Math.max(p.a, q.a - 300), most = (p) => Math.max(...s.segs.map((q) => long(p, q) / Math.max(1000, q.b - q.a))),
    on = P.filter((p) => !p.click && most(p) >= 0.3).sort((x, y) => most(y) - most(x))[0],   // 点过的不算在说它：常常是点完按钮接着说别的
    best = on ? { info: on.info, hint: on.hint } : s.aim, name = s.aim?.info.object?.name;
  const points = P.map((p) => ({ label: p.label, from: z(Math.max(p.a, from)), to: z(Math.min(p.b, to)), ...(p.info.dom?.selector && { selector: p.info.dom.selector }), ...(p.click && { click: true }) }));
  const acts = ups.map((u) => u[0]).filter((t) => t >= s.a - 3000 && t <= s.a).slice(-2);
  return { s, F, acts, audio: T.tape.cut(from, to), meta: { kind: 'live', talk: T.id, at: Math.round(s.a + D), long: z(s.b), view: { w: innerWidth, h: innerHeight }, text: s.text, target: { label: on ? `指着 ${on.label}` : name ? `${locked() ? '准星对着' : '指着'} ${name}` : s.state.summary || document.title, ...best?.info }, state: s.state, scope: on?.el ? scopeOf(on.el) : isDoc() ? 'proto' : undefined, place: (on?.el && scopeOf(on.el) === 'doc' && docPlace(on.el)) || undefined, hint: best?.hint?.filter(Boolean) || [], points,
    keys: ups.slice(0, 40).map(([a, b, k]) => `${z(a)}s ${key(k)}（按住 ${Math.round((b - a) / 100) / 10}s）`).join('，'), trace: { zero: '0 = 开始说话，单位秒', keys: ups.map(([a, b, k]) => ({ key: key(k), from: z(a), to: z(b) })), points, samples: walk.filter((x) => x.t >= from && x.t <= to).map(({ t, ...x }) => ({ t: z(t), ...x })) } } };
}
async function sendSay(T, { s, F, acts, audio, meta }) {
  const K = F.length ? await pickFrames(F, s.a, s.b, acts, s.segs.slice(1).map((x) => x.a)) : new Set(), full = await s.full, parts = [], B = []; const put = (blob, o) => { if (blob) { parts.push({ ...o, size: blob.size }); B.push(blob); } };
  put(audio, { k: 'audio' }); put(full, { k: 'full' }); F.forEach((f, i) => put(f.blob, { k: 'frame', t: Math.round((f.t - s.a) / 100) / 10, pick: K.has(i) || undefined }));
  const J = new TextEncoder().encode(JSON.stringify({ ...meta, parts })), m = await call('say', new Blob([new Uint32Array([J.length]), J, ...B])); count = m.count; T.n++; if (T.now === s.text) { const x = (T.now = `已记下：${s.text}`); raw.st(() => { if (T.now === x) { T.now = ''; if (live === T) talkTip(); } }, 2500); } talkTip();
}
/** 马上算结束，收尾在后面慢慢做：不耽误接着按 F2、F3。quiet：因为冻结或出错才停的，不报结果。 */
async function stopTalk(quiet) {
  const T = live; if (!T?.on) return; T.on = false; raw.ci(T.iv); T.keep = { frames: [...cam.frames], log: [...log], samples: [...samples] }; live = null; T.tip = null; drawList();   // 说到一半停的：先留一份，免得被当成用不着的清掉
  toast(quiet ? '' : '正在收尾…', 0); saving++;
  try { await T.ear.stop(); T.flush(); T.off(); await T.last; } finally { saving--; T.off(); }
  if (quiet) return pullList(); if (T.n) openIdle = true; await pullList(); drawList(); if (live) return;   // 已经又开始听了，别盖掉它的提示
  toast(T.n ? `记了 ${T.n} 条，都存好了。回首页归档，AI 才会开始改` : T.lost ? '没存上，跑测标记可能关了' : T.tape.peak > 0.01 ? '没有听出说话' : '没有录到声音，检查一下麦克风', 8000, !T.n);
}
