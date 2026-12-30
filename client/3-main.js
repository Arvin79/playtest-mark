// 主流程：F2 冻结并标记（悬停选控件 / 物体，拖矩形选区域），F3 边玩边说。
let top0 = false; try { top0 = window !== parent && !!parent.__markAdopt; } catch {}
if (top0) { parent.__markAdopt(window); return; }
const PAGE = (window.__markPage = Math.random().toString(36).slice(2)), wins = [], clock = installClock(window), raw = clock.raw;
const sleep = (ms) => new Promise((r) => raw.st(r, ms)), el = (d, tag, cls, text) => { const e = d.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const f0 = window.fetch.bind(window), call = async (path, o, method = 'POST') => { const r = await f0(`/__mark/api/${path}${path.includes('?') ? '&' : '?'}page=${PAGE}`, { method, body: o instanceof Blob ? o : JSON.stringify(o ?? {}), signal: AbortSignal.timeout(path === 'say' ? 30000 : path === 'shot' ? 6000 : 10000) }).catch((e) => { throw new Error(e.name === 'TimeoutError' ? '等太久没有回应，再试一次' : '跑测标记没有在运行，重新打开它再试'); }); if (!r.ok) throw new Error(await r.text()); return r.json(); };
const adapter = () => { for (const w of alive()) for (const a of ADAPTERS) try { if (a.test(w)) return [a, w]; } catch {} return []; }, ask = (k, d) => { try { const [a, w] = adapter(); return a?.[k]?.(w) ?? d; } catch (e) { console.warn('[跑测标记] 适配器出错', e); return d; } };
let mode = 'idle', count = 0, live = null, voice = '';   // voice：chrome 边说边出字 / rec 录下来由本机模型转 / 空 只能打字
let model = false, saving = 0; const setVoice = () => { voice = speech === 'ok' ? 'chrome' : model ? 'rec' : ''; };   // idle / busy（进出冻结的瞬间）/ mark

// ── 输入：最先拿到事件。冻结时页面收不到任何操作和失焦 / 锁定变化，所以不会误触发它的暂停菜单
const INPUT = ['keydown', 'keyup', 'keypress', 'mousedown', 'mouseup', 'mousemove', 'click', 'dblclick', 'auxclick', 'contextmenu', 'wheel', 'pointerdown', 'pointerup', 'pointermove', 'pointercancel', 'touchstart', 'touchmove', 'touchend', 'mouseover', 'mouseout', 'mouseenter', 'mouseleave', 'pointerover', 'pointerout', 'pointerenter', 'pointerleave'], STATE = ['blur', 'focus', 'focusin', 'focusout', 'visibilitychange', 'pointerlockchange', 'pointerlockerror'];
const phys = new Map(), log = [], inner = new Set(); let held = null;   // phys = 现在真按着的键
const note = (e) => {
  if (e.type === 'keydown') { if (!phys.has(e.code)) log.push({ t: raw.now(), k: e.code, d: 1 }); phys.set(e.code, { key: e.key, code: e.code, keyCode: e.keyCode }); }
  else if (e.type === 'keyup') { if (phys.delete(e.code)) log.push({ t: raw.now(), k: e.code, d: 0 }); }
  else if (e.type === 'mousedown') { phys.set('M' + e.button, { button: e.button }); log.push({ t: raw.now(), k: 'M' + e.button, d: 1 }); }
  else if (e.type === 'mouseup') { if (phys.delete('M' + e.button)) log.push({ t: raw.now(), k: 'M' + e.button, d: 0 }); }
};
/** 切到别的窗口后松开的键，这里收不到。真的离开了就当全松开。 */
const forget = () => raw.st(() => { if (!document.hasFocus()) phys.clear(); }, 0);
/** 哪个窗口锁着鼠标就返回哪个元素：玩法常在内嵌页里，只看最外层会漏。 */
const locked = () => { for (const w of alive()) if (w.document.pointerLockElement) return w.document.pointerLockElement; return null; };
const toTop = (w, e) => { let x = e.clientX, y = e.clientY; try { for (; w !== window; w = w.parent) { const f = w.frameElement, r = f.getBoundingClientRect(), k = f.offsetWidth ? r.width / f.offsetWidth : 1; x = r.left + (x + f.clientLeft) * k; y = r.top + (y + f.clientTop) * k; } } catch {} return { x, y }; };
// 快捷键在首页能改（KEYS 由服务带进来）。改成字母、数字这类键时，正在输入框里打字就不算
/** 一次只做一个切换。切换中又按同一个键就不理，按了别的就记住最后一个，做完接着做：不然两个切换叠在一起，会留下两层标记层，或者开着录音没人管。 */
let turn = null, next = null;
function act(name, fn) {
  if (turn) { if (turn !== name) next = [name, fn]; return; } turn = name;
  (async () => { try { await fn(); } catch (e) { console.error('[跑测标记]', e); if (mode === 'busy') await leave(); toast('出了点问题，已经恢复：' + e.message, 5000, true); } finally { turn = null; const n = next; next = null; if (n) act(...n); } })();
}
const HOT = { mark: () => act('mark', onF2), live: () => act('live', onF3), list: () => onF4() }, typing = (e) => { const t = e.composedPath()[0]; return !/^(F\d|Alt|Control|Shift)/.test(e.code) && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)); };
const actOf = (e) => (/^key/.test(e.type) && !e.ctrlKey && !e.altKey && !e.metaKey && !typing(e) && Object.keys(HOT).find((a) => KEYS[a].code === e.code)) || null;
const hot = (e) => { const a = actOf(e); if (!a) return false; e.preventDefault(); if (e.type === 'keydown' && !e.repeat) HOT[a](); return true; };
function adopt(w) {
  if (wins.includes(w) && w.__markDoc === w.document) return; w.__markDoc = w.document; try { w.__THREE_DEVTOOLS__ ||= three; } catch {} const c = installClock(w); if (!wins.includes(w)) wins.push(w); if (clock.frozen) c.freeze();
  const on = (e) => {
    if (e.isTrusted && INPUT.includes(e.type)) { if (hot(e)) return e.stopImmediatePropagation(); note(e); if (e.type === 'mousemove') mouse = toTop(w, e); }
    if (mode === 'idle' && peekOn(e)) return e.stopImmediatePropagation();
    if (e.type === 'blur' && e.target === w) forget();
    if (mode === 'mark' && e.type === 'keydown' && e.isTrusted && over) { over.focus(); if (e.key === 'Escape') over.esc(); }   // 焦点跑到页面上了：还给标记层
    if (relocking && /^pointerlock/.test(e.type)) return e.stopImmediatePropagation();
    if (mode !== 'idle' && !e.__mark) { e.stopImmediatePropagation(); if (e.cancelable && INPUT.includes(e.type)) e.preventDefault(); }
  };
  for (const t of [...INPUT, ...STATE]) w.addEventListener(t, on, { capture: true, passive: false });
  const frames = () => { for (const f of w.document.querySelectorAll('iframe:not([data-mark])')) { if (!f.__mark) { f.__mark = 1; inner.add(f); f.addEventListener('load', () => tryAdopt(f)); } tryAdopt(f); } };
  new MutationObserver((L) => { if (L.some((m) => [...m.addedNodes].some((n) => n.tagName === 'IFRAME' || n.querySelector?.('iframe')))) frames(); }).observe(w.document, { childList: true, subtree: true }); frames();
}
// 内嵌页换文档时要抢在它的脚本之前接管，否则拿不到它的 3D 场景，所以每帧看一眼（内嵌页通常只有一两个）
raw.raf(function watch() { for (const f of inner) if (!f.isConnected) { inner.delete(f); f.__mark = 0; } else tryAdopt(f); raw.raf(watch); });
const tryAdopt = (f) => { try { if (f.contentWindow?.document) adopt(f.contentWindow); } catch {} };   // 跨域的内嵌页进不去
let mouse = { x: innerWidth / 2, y: innerHeight / 2 }; window.__markAdopt = adopt; adopt(window);
const alive = () => wins.filter((w) => { try { return w === window || w.frameElement?.isConnected; } catch { return false; } });

// ── 按住 Alt 唤出鼠标，松开回到转视角。页面自己也用 Alt 的，让它自己来
let peek = null;   // { el：松开后要锁回去的元素，本来没锁就为空；ours：是工具放开的，不是玩法自己放开的 }
function peekOn(e) {
  const alt = /^key(down|up)$/.test(e.type) && e.code.replace(/^(Alt|Control|Shift)(Left|Right)$/, '$1') === KEYS.mouse.code && !(e.type === 'keydown' && typing(e));
  if (alt && e.type === 'keydown') { e.preventDefault(); if (!peek && !e.repeat) { const p = (peek = { el: locked(), ours: false }); drawList(); raw.st(() => { const k = peek === p && mode === 'idle' && locked(); if (k) { p.ours = true; unlock(k); } }, 40); } return false; }
  if (!peek) return false; if (alt && e.type === 'keyup') { e.preventDefault(); endPeek(true); return false; }
  if (e.type === 'blur' && e.target === e.currentTarget && !document.hasFocus()) { endPeek(false); return false; }
  if (host && e.target === host) { if (e.type === 'click') { const t = e.composedPath()[0], li = t.closest?.('li[data-n]'); if (li) openMarkPage(li.dataset.n); else if (t.closest?.('.go')) openMarkPage(''); else if (t.closest?.('.mp,header')) onF4(); } return true; }   // 标记列表
  return peek.ours && (e.type === 'pointerlockchange' || (/^(mouse|pointer|click|dblclick|auxclick|contextmenu|wheel)/.test(e.type) && (e.target === peek.el || e.target.tagName === 'CANVAS')));   // 别让玩法以为要暂停，也别转视角、开枪
}
async function endPeek(back) { const p = peek; if (!p) return; peek = null; drawList(); if (!p.el) return; if (!(back && (await relockTo(p.el))) && p.ours) tellLock(p.el); }   // 玩法自己用 Alt 放开的也要锁回去，只是不用替它报
const openMarkPage = (n) => window.open(`/__mark/?s=${encodeURIComponent(list.s)}#n${n}`, 'playtest-home')?.focus();   // 首页还开着就用那个页签

// ── 每 0.1 秒记一次状态，只留最近 5 秒（边玩边说时一直留）
const samples = []; raw.si(() => { if (mode !== 'idle') return; const t = raw.now(), s = ask('sample'); if (s) samples.push({ t, ...s }); const need = live?.open ? talkNeed() : live ? 0 : t - 5000; for (const L of [samples, log]) while (L.length && L[0].t < need) L.shift(); }, 100);

// ── 录音
const mic = { stream: null, opening: null, drop: false };
/** 同时要几次只开一路。还在问权限时就不要了的，等它开了马上关。 */
async function openMic() {
  mic.drop = false; if (mic.stream?.active) return mic.stream; if (!navigator.mediaDevices?.getUserMedia) throw new Error('浏览器不允许录音');
  return (mic.opening ||= navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }).then((s) => { if (mic.drop) { s.getTracks().forEach((t) => t.stop()); throw new Error('已经不用了'); } return (mic.stream = s); }).finally(() => { mic.opening = null; }));
}
const closeMic = () => { mic.drop = true; mic.stream?.getTracks().forEach((t) => t.stop()); mic.stream = null; };
/** 拿走归自己管，标记框开关麦克风碰不到它。一直没人点允许就不等了，免得 F2 也按不动。 */
async function takeMic() { const s = await Promise.race([openMic(), sleep(15000).then(() => { closeMic(); throw new Error('没有等到麦克风授权'); })]); mic.stream = null; return s; }
const micError = (e) => (e.name === 'NotAllowedError' ? '麦克风没有授权' : e.name === 'NotFoundError' ? '没有找到麦克风' : /语音识别|麦克风/.test(e.message) ? e.message : '录音不可用：' + e.message);
async function record(onLevel, own) {
  const s = own || (await openMic()), rec = new MediaRecorder(s, { mimeType: 'audio/webm;codecs=opus' }), parts = [], ac = new raw.AC(), an = ac.createAnalyser(), buf = new Float32Array(1024); ac.createMediaStreamSource(s).connect(an); let peak = 0;
  const iv = raw.si(() => { an.getFloatTimeDomainData(buf); let m = 0; for (const v of buf) m = Math.max(m, Math.abs(v)); peak = Math.max(peak, m); onLevel?.(m); }, 60);
  rec.ondataavailable = (e) => e.data.size && parts.push(e.data); rec.start(500);
  return { stop: () => new Promise((ok) => { raw.ci(iv); rec.onstop = () => { ac.close().catch(() => {}); ok({ blob: new Blob(parts, { type: 'audio/webm' }), peak }); }; if (rec.state === 'inactive') rec.onstop(); else { rec.stop(); raw.st(() => rec.onstop(), 2000); } }) };
}

// ── 不冻结时的小提示（右侧不挡、不接收鼠标）
let tip = null, later = null;
function toast(text, ms = 2600, bad = false) {
  if (text && mode !== 'idle') { later = ms ? [text, ms, bad] : null; return el(document, 'div'); }   // 冻结时不往画面上盖，回去再说
  tip?.remove(); if (!text) { tip = null; return; }
  tip = el(document, 'div'); tip.dataset.mark = ''; tip.popover = 'manual'; tip.style.cssText = `all:initial;position:fixed;inset:auto auto 50% ${openIdle && list.marks.length ? 324 : 12}px;pointer-events:none;z-index:2147483647;background:none;border:0;overflow:visible`;
  const r = tip.attachShadow({ mode: 'open' }), b = el(document, 'div', '', text); b.style.cssText = `font:600 13px/1.4 "Microsoft YaHei",sans-serif;color:#fff;background:rgba(18,20,24,.88);border-left:3px solid ${bad ? '#FF5A4F' : '#FFB020'};border-radius:4px;padding:7px 12px;max-width:260px`; r.append(b);
  (document.body || document.documentElement).append(tip); try { tip.showPopover(); } catch {}
  const me = tip; if (ms) raw.st(() => { if (tip === me) { tip.remove(); tip = null; } }, ms); return b;
}

// ── 标记列表。平时叠在页面上，不接鼠标；冻结时画在标记层里，能点。截图和录画面时收掉，不混进证据
let list = { marks: [] }, listKey = '', openIdle = false, openMark = true, host = null;
async function pullList() { try { const d = await call('list'), k = JSON.stringify(d); if (k !== listKey) { const was = list; listKey = k; list = d; KEYS = d.keys; drawList(); if (was.s === d.s) news(was, d); if (live?.on) talkTip(); } } catch {} }
/** AI 改好或有疑问时，在画面上说一声。不自动刷新，免得打断正在玩的 */
function news(was, d) {
  const L = d.marks.filter((m) => ['done', 'ask'].includes(m.status) && was.marks.some((o) => o.n === m.n && o.status !== m.status)).map((m) => m.status === 'done' ? `第 ${m.n} 条改好了，刷新看${m.reply ? `：${m.reply.slice(0, 60)}` : ''}` : `第 ${m.n} 条 AI 有疑问，回 AI 对话里聊`); if (!L.length) return;
  if (!live?.tip) { toast(L.join('\n'), 8000).style.whiteSpace = 'pre-line'; return; } const T = live, x = (T.news = L.join('\n')); talkTip(); raw.st(() => { if (T.news === x) { T.news = ''; if (live === T) talkTip(); } }, 10000);
}
function drawList() {
  over?.list(); const on = mode === 'idle' && !live && (list.marks.length || openIdle); if (!on) { host?.remove(); host = null; return; }
  if (!host?.isConnected) { host = el(document, 'div'); host.dataset.mark = ''; host.popover = 'manual'; host.style.cssText = 'all:initial;position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:2147483646;background:none;border:0;overflow:visible'; host.attachShadow({ mode: 'open' }); (document.body || document.documentElement).append(host); try { host.showPopover(); } catch {} }
  host.classList.toggle('peek', !!peek); const at = host.shadowRoot.querySelector('ol')?.scrollTop || 0; host.shadowRoot.replaceChildren(el(document, 'style', '', CSS_LIST), openIdle ? listPanel(document, list, peek && openMarkPage) : listPill(document, list)); const ol = host.shadowRoot.querySelector('ol'); if (ol) ol.scrollTop = at;
}
function onF4() { if (mode === 'busy') return; if (mode === 'mark') openMark = !openMark; else openIdle = !openIdle; drawList(); }
raw.si(() => { if (document.visibilityState === 'visible') pullList(); }, 2000);

// ── 进出冻结
let over = null, lockEl = null, focusEl = null, unopen = null, again = false;   // again：全程说的时候按了冻结，继续玩时接着听
async function onF2() { if (mode === 'mark') return over.leave(); if (mode === 'idle') return enter(); }
const freezeAll = () => alive().forEach((w) => { try { w.__markClock.freeze(); } catch (e) { console.warn('[跑测标记]', e); } }), resumeAll = () => wins.forEach((w) => { try { w.__markClock.resume(); } catch {} });
/** 等画面真的更新过。标签页在后台时不会更新，所以最多等 0.2 秒。 */
const painted = () => Promise.race([new Promise((r) => raw.raf(() => raw.raf(r))), sleep(200)]);
/** 第一次：问能不能看标签页。允许后浏览器会多出一条提示栏、页面变矮，所以放开几帧让页面重排，再冻住。 */
async function firstAsk(freeze) { if (camOn() || !(await camAsk())) return; resumeAll(); await sleep(450); freeze?.(); }
async function enter() {
  mode = 'busy'; const tipped = !!tip || !!host; freezeAll(); held = new Map(phys); const t = raw.date(); lockEl = null; focusEl = document.activeElement;
  if (live?.open) { again = true; stopTalk(true).catch((e) => console.warn('[跑测标记]', e)); } else if (live) stopLive().catch((e) => toast('收尾出错：' + e.message, 5000, true)); toast(''); drawList(); await relocking;
  const lk = (lockEl = locked()), b = lk && boxOf(lk), from = b ? { x: b.x + b.w / 2, y: b.y + b.h / 2 } : mouse; if (lk) await unlock(lk);
  await firstAsk(freezeAll); if (tipped) await painted();   // 等提示条从画面上消失再截图
  await openOver(from, t);
}
async function openOver(from, t) {
  if (voice) openMic().catch(() => {}); const size = () => `${innerWidth},${innerHeight}`, was = size();
  try {
    const c0 = raw.now(), s = await (cam.own ? camShot() : call('shot')).catch((e) => ({ error: e.message })), c1 = raw.now(), img = s.img || (s.url ? await load(s.url).catch((e) => { s.error = e.message; return null; }) : null);
    const c2 = raw.now(); try { prepare3(ask('names', [])); } catch (e) { console.warn('[跑测标记]', e); } unopen = openPointer(alive().map((w) => w.document));
    over = createOverlay({ img, file: s.file, error: s.error, from, at: t, state: stateNow() }); mode = 'mark'; over.list(); pullList(); window.__mark.cost = { shot: Math.round(c1 - c0), load: Math.round(c2 - c1), open: Math.round(raw.now() - c2) }; if (size() !== was) window.dispatchEvent(new Event('resize'));
  } catch (e) { console.error('[跑测标记]', e); await leave(); toast('标记层打开失败：' + e.message, 6000, true); }
}
/** 收掉标记层。按标记找，建到一半出错的也收得干净；整屏图很占显存，用完马上放。 */
function dropOver() {
  const o = over; over = null; for (const f of document.querySelectorAll('iframe[data-mark]')) f.remove(); try { unopen?.(); } catch {} unopen = null; view3 = null; posed = new Map();
  if (o?.img?.tagName === 'CANVAS') Promise.resolve(o.file).finally(() => { o.img.width = o.img.height = 0; });
}
/** 冻结时窗口大小变了（退出全屏、开调试面板、浏览器多出提示栏）：旧图盖不满，露出来的 3D 画面是黑的。放开几帧让页面重排，再拍一张。 */
async function reshoot() { if (mode !== 'mark' || over?.typing) return; mode = 'busy'; dropOver(); resumeAll(); await sleep(300); freezeAll(); await openOver(mouse, raw.date()); }
let sized = 0; window.addEventListener('resize', () => { if (mode !== 'mark' || !over || over.size === `${innerWidth},${innerHeight}`) return; over.fit();   // 大小没变也会来 resize，不理
  raw.ct(sized); sized = raw.st(() => { if (mode === 'mark' && over) { if (over.typing) over.stale = true; else act('size', reshoot); } }, 250); }, true);
// 冻住时看着点：标记层被页面删了就放开，页面又把鼠标锁住了就松开
raw.si(() => { if (mode !== 'mark' || turn) return; if (!over?.frame.isConnected) return act('mark', leave); const k = locked(); if (k) { lockEl ||= k; unlock(k); } }, 300);
const load = (u) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('截图载入失败')); i.src = u; });
const stateNow = () => { const a = ask('state', {}); return { url: location.href, title: document.title, ...a }; };
async function leave() {
  mode = 'busy'; let ok = true; try { dropOver(); closeMic(); window.focus(); try { focusEl?.focus?.({ preventScroll: true }); } catch {} ok = await relockTo(lockEl); await sleep(30); }   // 等迟到的焦点 / 锁定事件过去再放行
  finally { mode = 'idle'; resumeAll(); }
  drawList(); letGo(); if (!ok) tellLock(lockEl); lockEl = focusEl = null; const l = later; later = null; if (l) toast(...l); if (again) { again = false; await startTalk(); }
}
/** 放开鼠标不是立刻生效的。没等它真放开就去锁，会以为还锁着，接着又被放开，玩法就弹暂停。 */
let freeing = null, relocking = null; const tellLock = (e) => e.ownerDocument.dispatchEvent(new Event('pointerlockchange'));
const unlock = (e) => (freeing = (async () => { const d = e.ownerDocument; d.exitPointerLock(); for (let i = 0; i < 40 && d.pointerLockElement; i++) await sleep(10); })());
const relockTo = (e) => (relocking = (async () => { try { await freeing; if (!e?.isConnected || e.ownerDocument.pointerLockElement === e) return true; await Promise.race([e.requestPointerLock(), sleep(1200).then(() => { throw 0; })]); return true; } catch { return e.ownerDocument.pointerLockElement === e; } })().finally(() => { relocking = null; }));
/** 冻结前按着、这期间松开的键，补一个松开给页面。 */
function letGo() { for (const [k, v] of held || []) if (!phys.has(k)) release(v); held = null; }
function release(v) {
  let D = document; for (let f; (f = D.activeElement)?.tagName === 'IFRAME' && !('mark' in f.dataset);) try { if (!f.contentDocument) break; D = f.contentDocument; } catch { break; }   // 玩法在内嵌页里，松开也要发给内嵌页
  const t = D.activeElement || D.body, W = D.defaultView; let e;
  if ('button' in v) { for (const [T, n] of [[W.PointerEvent, 'pointerup'], [W.MouseEvent, 'mouseup']]) (D.pointerLockElement || t).dispatchEvent(new T(n, { button: v.button, bubbles: true, cancelable: true, clientX: mouse.x, clientY: mouse.y })); return; }
  e = new W.KeyboardEvent('keyup', { key: v.key, code: v.code, bubbles: true, cancelable: true }); Object.defineProperty(e, 'keyCode', { value: v.keyCode }); Object.defineProperty(e, 'which', { value: v.keyCode }); t.dispatchEvent(e);
}

// ── 标记层：放在独立的 iframe 里，自己的按键鼠标不会漏给页面
const CSS_OVER = `*{box-sizing:border-box}html,body{margin:0;height:100%;overflow:hidden;background:none;font:13px/1.5 "Microsoft YaHei",sans-serif;color:#F2F3F5;user-select:none;cursor:crosshair}
#bg{position:fixed;inset:0;width:100%;height:100%}
.box{position:fixed;border:2px solid #FFB020;border-radius:3px;box-shadow:0 0 0 1px rgba(0,0,0,.65),inset 0 0 0 1px rgba(0,0,0,.35);pointer-events:none}
.box.rect{border-style:dashed}.box.on{box-shadow:0 0 0 1px rgba(0,0,0,.65),0 0 0 9999px rgba(8,10,14,.5)}.box.old{border-color:#fff;opacity:.75}
.tag{position:fixed;pointer-events:none;max-width:360px;padding:2px 8px;border-radius:3px;background:#FFB020;color:#17130A;font-weight:600;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.num{position:absolute;left:-2px;top:-2px;min-width:20px;padding:0 5px;border-radius:3px;background:#fff;color:#17130A;font:700 12px/20px Arial;text-align:center}
.pt{position:fixed;width:18px;height:18px;margin:-9px 0 0 -9px;border:2px solid #FFB020;border-radius:50%;box-shadow:0 0 0 1px rgba(0,0,0,.65);pointer-events:none}
#bar{position:fixed;left:50%;bottom:16px;transform:translateX(-50%);display:flex;align-items:center;gap:16px;padding:8px 8px 8px 16px;border-radius:6px;background:rgba(18,20,24,.92);cursor:default;white-space:nowrap}
#bar i{font-style:normal;color:#AEB4BE}#bar b{color:#FFB020}.err{color:#FF8A80}
button{font:600 13px/1 "Microsoft YaHei",sans-serif;height:32px;padding:0 14px;border:0;border-radius:4px;background:#343A44;color:#F2F3F5;cursor:pointer}button:hover{background:#434B57}button.main{background:#FFB020;color:#17130A}button.main:hover{background:#FFC04D}button:focus-visible,textarea:focus-visible{outline:2px solid #FFD27A;outline-offset:1px}
#card{position:fixed;width:320px;padding:12px;border-radius:6px;background:#1A1D22;box-shadow:0 8px 28px rgba(0,0,0,.5);cursor:default}
.doc.box:not(.old),.doc.pt{border-color:#5BC8FF}.doc.tag{background:#5BC8FF}.seg{display:flex;gap:4px;margin:0 0 12px;padding:4px;border-radius:6px;background:#111317}.seg button{flex:1;height:28px;background:none;color:#AEB4BE}.seg button:hover{background:#2A2F38}.seg .on.proto{background:#FFB020;color:#17130A}.seg .on.doc{background:#5BC8FF;color:#0B1A24}
#card h1{margin:0 0 8px;font-size:13px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#rec{display:flex;align-items:center;gap:8px;height:20px;margin-bottom:8px}#rec u{flex:0 0 8px;height:8px;border-radius:50%;background:#FF5A4F;text-decoration:none}#rec.no u{background:#6B7280}#lv{flex:1;height:4px;border-radius:2px;background:#343A44;overflow:hidden}#lv s{display:block;height:100%;width:0;background:#FFB020}
textarea{color-scheme:dark;scrollbar-width:thin;display:block;width:100%;height:72px;margin:0 0 12px;padding:6px 8px;resize:none;border:1px solid #434B57;border-radius:4px;background:#111317;color:#F2F3F5;font:13px/1.5 "Microsoft YaHei",sans-serif;user-select:text;cursor:text}
#act{display:flex;gap:8px}#act button:first-child{flex:1}#card,#bar{z-index:2}[hidden]{display:none!important}${CSS_LIST}`;
function createOverlay({ img, file, error, from, at, state }) {
  const frame = el(document, 'iframe'); frame.dataset.mark = ''; frame.popover = 'manual'; for (const [k, v] of Object.entries({ all: 'initial', position: 'fixed', inset: '0', width: '100%', height: '100%', 'max-width': 'none', 'max-height': 'none', margin: '0', padding: '0', border: '0', background: 'transparent', 'color-scheme': 'normal', 'z-index': '2147483647' })) frame.style.setProperty(k, v, 'important');
  frame.style.setProperty('display', 'block', 'important'); ([...document.querySelectorAll('dialog')].filter((d) => d.matches(':modal')).pop() || document.body).append(frame); try { frame.showPopover(); } catch {}
  const w = frame.contentWindow, d = w.document; d.open(); d.write(`<!doctype html><meta charset="utf-8"><style>${CSS_OVER}</style><body></body>`); d.close();
  const add = (p, tag, cls, text) => p.appendChild(el(d, tag, cls, text)), put = (e, b) => { e.style.left = b.x + 'px'; e.style.top = b.y + 'px'; if (b.w != null) { e.style.width = b.w + 'px'; e.style.height = b.h + 'px'; } }, B = d.body;
  const VW = innerWidth, VH = innerHeight; let g = null; if (img) { g = B.appendChild(img); g.id = 'bg'; g.draggable = false; g.style.cssText = `width:${VW}px;height:${VH}px${img.blank ? ';display:none' : ''}`; }
  const fit = () => { if (g) { g.style.width = innerWidth + 'px'; g.style.height = innerHeight + 'px'; } };
  const olds = add(B, 'div'), hov = add(B, 'div', 'box'), pt = add(B, 'div', 'pt'), tag = add(B, 'div', 'tag'), bar = add(B, 'div'); bar.id = 'bar'; hov.hidden = pt.hidden = tag.hidden = true;
  const say = (t, bad) => { bar.firstChild?.remove(); const s = el(d, 'span', bad ? 'err' : ''); if (bad) s.textContent = t; else s.innerHTML = '<b>已冻结</b>'; bar.prepend(s); };
  say(); const help = add(bar, 'i', '', '悬停点击选控件，拖动框区域，滚轮换内外层，' + KEYS.list.name + ' 标记列表'), num = add(bar, 'i', '', `本轮 ${count} 条`), go = add(bar, 'button', 'main', `继续玩 ${KEYS.mark.name}`); go.onclick = () => act('mark', onF2);
  if (!img) say(`没有截到图${error ? '：' + error : '，请用跑测标记打开的浏览器窗口'}`, true);

  let cur = null, step = 0, down = null, card = null, raf = 0, last = from;
  const show = () => {
    const l = cur?.levels[step]; hov.className = 'box'; hov.hidden = !l; pt.hidden = !!l || !cur; tag.hidden = !cur; if (!cur) return;
    const sc = l?.el ? scopeOf(l.el) : l ? (isDoc() ? 'proto' : undefined) : scopeAt(last.x, last.y, frame); for (const e of [hov, tag, pt]) e.classList.toggle('doc', sc === 'doc'); if (l) put(hov, l.box); else put(pt, last); tag.textContent = (sc ? `${SCOPE[sc]}　` : '') + (l ? `${l.kind === 'dom' ? '控件' : '物体'} ${l.label}` : `点位 ${cur.hit ? name3(cur.hit.chain[0]) || '场景' : ''}`); const b = l?.box || { x: last.x + 12, y: last.y - 10 }; put(tag, { x: Math.min(b.x, innerWidth - 200), y: b.y > 26 ? b.y - 24 : b.y + (b.h || 0) + 4 });
  };
  const hover = (p) => { last = p; if (raf) return; raf = raw.raf(() => { raf = 0; if (card || down?.drag) return; try { cur = look(last.x, last.y, frame) || { levels: [], i: 0 }; } catch (e) { console.error('[跑测标记]', e); cur = { levels: [], i: 0 }; } step = cur.i; show(); }); };
  const rectOf = (a, b) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) }), P = (e) => ({ x: e.clientX, y: e.clientY }), onUi = (e) => e.target.closest?.('#bar,#card,.ml');
  let side = null; const drawSide = () => { const at = side?.querySelector('ol').scrollTop || 0; side?.remove(); side = null; if (!openMark || !list.marks.length) return; side = listPanel(d, list, openMarkPage); B.append(side); side.querySelector('ol').scrollTop = at; };
  w.addEventListener('mousemove', (e) => { mouse = P(e); if (card) return; if (down) { const r = rectOf(down, P(e)); if (down.drag || Math.max(r.w, r.h) > 6) { down.drag = true; side?.classList.add('away'); hov.hidden = false; pt.hidden = tag.hidden = true; hov.className = 'box rect on'; put(hov, r); } return; } if (onUi(e)) { hov.hidden = pt.hidden = tag.hidden = true; return; } hover(P(e)); });
  w.addEventListener('mousedown', (e) => { if (e.button || card || onUi(e)) return; e.preventDefault(); down = P(e); });
  w.addEventListener('mouseup', (e) => {
    note(e); side?.classList.remove('away'); if (!down || e.button) return; const s = down; down = null; if (s.drag) { const r = clip(rectOf(s, P(e))); if (r && r.w > 6 && r.h > 6) return openCard({ kind: 'region', box: r }); return hover(P(e)); }
    last = P(e); cur = look(last.x, last.y, frame) || { levels: [], i: 0 }; step = Math.min(step, Math.max(0, cur.levels.length - 1)); show(); const l = cur.levels[step];
    openCard(l ? { kind: l.kind, box: l.box, level: l } : { kind: 'point', box: { x: last.x - 1, y: last.y - 1, w: 2, h: 2 }, hit: cur.hit });
  });
  w.addEventListener('wheel', (e) => { if (e.target.closest?.('.ml')) return; e.preventDefault(); if (card || !cur?.levels.length) return; step = Math.max(0, Math.min(cur.levels.length - 1, step + (e.deltaY < 0 ? 1 : -1))); show(); }, { passive: false });
  w.addEventListener('contextmenu', (e) => e.preventDefault());
  w.addEventListener('keyup', note); w.addEventListener('blur', forget);
  w.addEventListener('keydown', (e) => {
    const a = actOf(e); if (a) { e.preventDefault(); if (e.repeat) return; HOT[a](); return; }
    if (held?.has(e.code) && phys.has(e.code)) return e.preventDefault();   // 冻结前就按着没松的游戏键，别打进输入框
    if (e.isComposing || e.repeat) return; if (e.key === 'Escape') { e.preventDefault(); esc(); } else if (e.key === 'Enter' && !e.shiftKey && card && e.target.tagName !== 'BUTTON') { e.preventDefault(); card.done().catch(() => {}); }
  });

  const esc = () => { if (card) card.cancel(); else act('mark', onF2); };

  function openCard(sel) {
    const t0 = raw.date(), b = sel.box, c = add(B, 'div'); c.id = 'card'; hov.className = `box on${sel.kind === 'region' ? ' rect' : ''}`; hov.hidden = sel.kind === 'point'; if (sel.kind !== 'point') put(hov, b); tag.hidden = true; bar.hidden = true; bar.style.display = 'none';
    let target = {}, hint = [];
    if (sel.level) { const x = describe(sel.level); target = { label: sel.level.label, ...x.info }; hint = x.hint; }
    else if (sel.kind === 'point') { const x = sel.hit && describe3(sel.hit); target = { label: x?.info.object.name || '画面上的一个点', ...x?.info }; hint = x?.hint || []; }
    else { const L = within(b, frame); target = { label: L.length ? `含 ${L.slice(0, 3).map((l) => l.label).join('、')}` : `${Math.round(b.w)}×${Math.round(b.h)} 区域`, inside: L.map((l) => l.label) }; hint = L.slice(0, 4).flatMap((l) => describe(l).hint); }
    add(c, 'h1', '', `${{ dom: '控件', object: '物体', region: '区域', point: '点位' }[sel.kind]}　${target.label}`);
    const auto = sel.level?.el ? scopeOf(sel.level.el) : sel.kind === 'region' ? scopeIn(b, frame) : scopeAt(last.x, last.y, frame); let scope = auto, seg = null;   // 改原型还是只改文档
    const setScope = (v) => { scope = v; hov.classList.toggle('doc', v === 'doc'); for (const x of seg?.children || []) { x.className = x.dataset.v === v ? 'on ' + v : ''; x.setAttribute('aria-pressed', x.dataset.v === v); } };
    if (auto) { seg = add(c, 'div', 'seg'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', '改哪里'); for (const v of ['proto', 'doc']) { const x = add(seg, 'button', '', SCOPE[v]); x.type = 'button'; x.dataset.v = v; x.title = v === 'doc' ? '只动文字和版式，原型不碰' : '改玩法和界面，说明里因此不对的句子跟着改'; x.onclick = () => { if (!busy) setScope(v); ta.focus(); }; } setScope(auto); }
    if (auto === 'doc') hint = hint.filter((x) => x && !/^[\w-]+$/.test(x));   // 文档靠原文找得准，类名到处都是
    const rec = add(c, 'div'); rec.id = 'rec'; add(rec, 'u'); const st = add(rec, 'span', '', '打开麦克风…'), lv = add(rec, 'div'); lv.id = 'lv'; const bar1 = add(lv, 's'), ta = add(c, 'textarea'); ta.placeholder = voice ? '直接说，也可以打字' : speech === 'wait' ? '语音包正在下载，这条先打字' : '哪里不对，想要什么样'; if (!voice) rec.hidden = true; if (voice === 'chrome') lv.hidden = false; const act = add(c, 'div'); act.id = 'act';
    const ok = add(act, 'button', 'main', '完成 Enter'), re = add(act, 'button', '', '重录'), no = add(act, 'button', '', '取消 Esc'); re.hidden = !voice;
    const H = c.offsetHeight, x = b.x + b.w + 12 + 320 < innerWidth ? b.x + b.w + 12 : b.x - 332 > 0 ? b.x - 332 : Math.max(12, Math.min(innerWidth - 332, b.x)), side = x >= b.x + b.w || x + 320 <= b.x; put(c, { x, y: Math.max(12, Math.min(innerHeight - H - 12, side ? b.y : b.y + b.h + 12 + H < innerHeight ? b.y + b.h + 12 : b.y - H - 12)) }); ta.focus({ preventScroll: true });
    let r = null, gone = false, busy = false, iv = 0, starting = null, ear = null, head = '', typed = false, late = false, sound = null, made = null, job = null, heard = ''; const kind = voice;
    ta.addEventListener('input', () => { typed = true; head = ta.value; ear?.reset(); });   // 手改过的留着，后面说的接在后面
    const hush = async () => { const e = ear; ear = null; const s = await e?.stop(); if (s) ta.value = head + s; return s; };
    const start = () => (starting = (async () => { try { if (kind === 'chrome') { await openMic(); if (gone || late) return; ear = hear(mic.stream, (s) => { ta.value = head + s; ta.scrollTop = 1e6; }); } r = await record((v) => { bar1.style.width = Math.min(100, v * 160) + '%'; }); if (gone || late) { r.stop(); r = null; return; } const s = raw.date(); rec.className = ''; st.textContent = '正在录 0 秒'; raw.ci(iv); iv = raw.si(() => { st.textContent = `正在录 ${Math.floor((raw.date() - s) / 1000)} 秒`; }, 250); } catch (e) { r = null; rec.className = 'no'; st.textContent = e.name === 'NotAllowedError' ? '麦克风没有授权，可以打字' : e.name === 'NotFoundError' ? '没有找到麦克风，可以打字' : '录音不可用，可以打字'; } })());
    const close = () => { gone = true; const e = ear; ear = null; e?.stop(); raw.ci(iv); c.remove(); card = null; bar.hidden = false; bar.style.display = ''; hov.hidden = true; if (over?.stale) act('size', reshoot); };
    card = {
      async cancel() { if (busy) return; const x = r; close(); await x?.stop(); hover(mouse); },
      focus() { w.focus(); ta.focus({ preventScroll: true }); },
      /** 正在存的时候又按：等同一次存完，不重复存 */
      done(quit) { return (job ||= keep(quit).finally(() => { job = null; })); },
    };
    const keep = async (quit) => {
      busy = true; ok.textContent = '保存中…'; let on = false; await Promise.race([Promise.resolve(starting).then(() => { on = true; }), sleep(1500).then(() => { if (!on) late = true; })]); raw.ci(iv); heard = (await hush()) || heard; const a = (await r?.stop()) || null; r = null; if (a && (!sound || a.peak > sound.peak)) sound = a;   // 没存上再试时，录音还在
      const words = ta.value.trim(), text = heard ? words : '', note1 = text ? '' : words, blob = sound && (sound.peak > 0.01 || !note1) ? sound.blob : null;
      if (kind !== 'rec' && !words && !(model && blob)) { busy = false; if (quit) return card.cancel(); ok.textContent = '完成 Enter'; ta.focus(); ta.placeholder = kind ? '没听清，再说一次，或者打字' : '写一句哪里不对再保存，不要这条按 Esc'; if (kind && !late) start(); return; }
      try {
        const n = count + 1, pic = draw(img, b, sel.kind, n, VW), R = (v, t) => Math.round((v / t) * 1000) / 10;
        const m = (made ||= await call('mark', { kind: sel.kind, at: t0, view: { w: VW, h: VH, dpr: devicePixelRatio }, region: { x: R(b.x, VW), y: R(b.y, VH), w: R(b.w, VW), h: R(b.h, VH), px: { x: r1(b.x), y: r1(b.y), w: r1(b.w), h: r1(b.h) } }, target, state, scope, scopeBy: scope !== auto ? 'user' : undefined, place: (auto === 'doc' && (sel.level?.el ? docPlace(sel.level.el) : docPlace(pickDom(document, b.x + b.w / 2, b.y + b.h / 2, frame)?.el))) || undefined, text, typed: typed || undefined, note: note1, shot: await file, hint: hint.filter(Boolean), hasAudio: !!blob, silent: !!sound && sound.peak <= 0.01, ...pic }));
        if (blob) await call(`audio?s=${encodeURIComponent(m.s)}&n=${m.n}`, blob); count = m.count; num.textContent = `本轮 ${count} 条`; const o = add(olds, 'div', 'box old'); put(o, b); add(o, 'span', 'num', m.n);
        close(); pullList(); if (sound && sound.peak <= 0.01 && !words) say(`第 ${m.n} 条没录到声音，检查一下麦克风`, true); else say(); hover(mouse);
      } catch (e) { busy = false; ok.textContent = '重试 Enter'; rec.hidden = false; rec.className = 'no'; st.textContent = `没存上：${e.message}`; st.title = e.message; throw e; }
    };
    ok.onclick = () => card?.done().catch(() => {}); no.onclick = () => card?.cancel(); re.onclick = async () => { if (busy) return; await starting; const e = ear; ear = null; await e?.stop(); await r?.stop(); ta.value = head = heard = ''; typed = late = false; sound = null; start(); ta.focus(); }; if (voice) start();
  }
  const leaveAll = async () => { for (let i = 0; card && i < 2; i++) try { await card.done(true); } catch { return; } if (!card && mode === 'mark') await leave(); };
  w.focus(); hover(from); return { frame, img, file, leave: leaveAll, list: drawSide, fit, esc, focus: () => (card ? card.focus() : w.focus()), size: `${VW},${VH}`, get typing() { return !!card; }, stale: false };
}
/** 给 AI 看的两张图：整屏标出位置；标记处原分辨率放大。 */
function draw(img, b, kind, n, vw) {
  if (!img) return {}; const k = img.naturalWidth / vw, make = (sx, sy, sw, sh, out) => {
    const c = el(document, 'canvas'), z = out / sw; c.width = Math.round(out); c.height = Math.round(sh * z); const g = c.getContext('2d'); g.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
    const x = (b.x * k - sx) * z, y = (b.y * k - sy) * z, w = b.w * k * z, h = b.h * k * z, T = Math.max(2, out / 600);
    for (const [col, lw] of [['rgba(0,0,0,.75)', T * 2.4], ['#FFB020', T]]) { g.strokeStyle = col; g.lineWidth = lw; g.beginPath(); if (kind === 'point') { g.arc(x, y, T * 7, 0, 7); g.moveTo(x - T * 12, y); g.lineTo(x + T * 12, y); g.moveTo(x, y - T * 12); g.lineTo(x, y + T * 12); } else g.rect(x - T, y - T, w + T * 2, h + T * 2); g.stroke(); }
    if (out > 1000) { g.font = '700 22px Arial'; const t = String(n), tw = g.measureText(t).width + 14, ty = y > 32 ? y - 30 : y + h + 4; g.fillStyle = '#FFB020'; g.fillRect(x - T, ty, tw, 27); g.fillStyle = '#17130A'; g.fillText(t, x - T + 7, ty + 21); } return c.toDataURL('image/jpeg', 0.88);
  };
  const W = img.naturalWidth, H = img.naturalHeight, pad = Math.max(40 * k, (kind === 'point' ? 140 : Math.max(b.w, b.h) * 0.2) * k), sx = Math.max(0, b.x * k - pad), sy = Math.max(0, b.y * k - pad), sw = Math.min(W, (b.x + b.w) * k + pad) - sx, sh = Math.min(H, (b.y + b.h) * k + pad) - sy;
  return { full: make(0, 0, W, H, Math.min(W, 1600)), crop: make(sx, sy, sw, sh, Math.min(1000, Math.max(sw, Math.min(sw * 2, 640)))) };
}

// ── 边玩边说
async function onF3() {
  if (mode !== 'idle') return; if (live) { const p = live.open ? stopTalk() : stopLive(); if (!cam.own) await p; else p.catch((e) => toast('收尾出错：' + e.message, 5000, true)); return; }   // 先看是不是要结束：停止共享以后也能结束，不会又弹权限
  if (!voice) return void toast(speech === 'wait' ? '语音包正在下载，好了会提示' : `这里用不了语音，${KEYS.live.name} 不能用，用 ${KEYS.mark.name} 打字`, 4000, true);
  if (!camOn()) { mode = 'busy'; held = new Map(phys); toast(''); const k = locked(); let ok = true; try { await firstAsk(); ok = await relockTo(k); } finally { mode = 'idle'; } letGo(); if (!ok) tellLock(k); }
  await (voice === 'chrome' && cam.own ? startTalk() : startLive());
}
const NAME = { M0: '左键', M1: '中键', M2: '右键', Space: '空格', ShiftLeft: '左Shift' }, key = (k) => NAME[k] || k.replace(/^(Key|Digit)/, '');
async function startLive() {
  live = { on: false, t: raw.now(), at: raw.date(), state: stateNow() }; const k0 = locked(), b0 = k0 && boxOf(k0), c = b0 && { x: b0.x, y: b0.y, width: b0.w, height: b0.h };
  try { prepare3(ask('names', [])); const h = c && pick3(c.x + c.width / 2, c.y + c.height / 2); live.aim = h && describe3(h); live.scope = locked() ? (isDoc() ? 'proto' : undefined) : scopeAt(mouse.x, mouse.y); if (live.scope === 'doc') live.place = docPlace(pickDom(document, mouse.x, mouse.y)?.el) || undefined; } catch (e) { console.warn('[跑测标记]', e); }
  try { if (cam.own) cam.keep = true; else live.clip = (await call('clip')).on; live.stream = await takeMic(); live.rec = await record(null, live.stream); if (voice === 'chrome') live.ear = hear(live.stream, (s) => { live && (live.said = s); }); } catch (e) { live.stream?.getTracks().forEach((t) => t.stop()); live = null; cam.keep = false; drawList(); return void toast(micError(e), 5000, true); }
  live.on = true; drawList(); const b = toast(`正在录 0 秒　${KEYS.live.name} 结束`, 0); live.iv = raw.si(() => { const s = Math.floor((raw.now() - live.t) / 1000); b.textContent = `正在录 ${s} 秒　${KEYS.live.name} 结束${live.said ? '\n' + live.said.slice(-40) : ''}`; if (s >= 90) act('live', async () => { if (live) await stopLive(); }); }, 500);
}
async function stopLive() {
  const L = live; if (!L?.on) return; L.on = false; raw.ci(L.iv); live = null; const end = raw.now(), from = L.t - 5000, z = (t) => Math.round((t - L.t) / 10) / 100, keys = log.filter((e) => e.t >= from && e.t <= end), walk = samples.filter((s) => s.t >= from && s.t <= end); toast(''); drawList();
  const ups = [], open = new Map(); for (const e of keys) if (e.d) open.set(e.k, e.t); else if (open.has(e.k)) { ups.push([open.get(e.k), e.t, e.k]); open.delete(e.k); } for (const [k, t] of open) ups.push([t, end, k]); ups.sort((x, y) => x[0] - y[0]);
  const trace = { zero: '0 = 开始说话，单位秒', keys: ups.map(([s, e, k]) => ({ key: key(k), from: z(s), to: z(e) })), samples: walk.map(({ t, ...s }) => ({ t: z(t), ...s })) };
  let frames, text, a; try { frames = cam.own ? await camClip(L.at) : undefined; text = (await L.ear?.stop()) || ''; a = await L.rec.stop(); } finally { L.stream.getTracks().forEach((t) => t.stop()); }
  try {
    const m = await call('mark', { kind: 'live', at: L.at, view: { w: innerWidth, h: innerHeight }, target: { label: L.aim?.info.object.name ? `准星对着 ${L.aim.info.object.name}` : L.state.summary || document.title, ...L.aim?.info }, state: L.state, scope: L.scope, place: L.place, hint: L.aim?.hint.filter(Boolean) || [], keys: ups.slice(0, 40).map(([s, e, k]) => `${z(s)}s ${key(k)}（按住 ${Math.round((e - s) / 10) / 100}s）`).join('，'), trace, text, frames, hasAudio: true, silent: a.peak <= 0.01 });
    count = m.count; await call(`audio?s=${encodeURIComponent(m.s)}&n=${m.n}`, a.blob); pullList(); toast(a.peak > 0.01 ? `第 ${m.n} 条已记下${text ? '：' + text.slice(0, 60) : ''}` : `第 ${m.n} 条没录到声音，检查一下麦克风`, a.peak > 0.01 ? 1600 : 5000, a.peak <= 0.01);
  } catch (e) { toast('没有保存上：' + e.message, 6000, true); }
}

window.__mark = { get mode() { return mode; }, get live() { return !!live?.on; }, get count() { return count; }, get overlay() { return over?.frame; }, get saving() { return saving; }, dev: { scopeAt, scopeOf, hit3, box3, look, area, view: () => view3 }, look: (x, y) => { const l = look(x, y, over?.frame), a = l?.levels[l.i]; return { kind: a?.kind || 'point', label: a?.label || '', hit: l?.hit ? l.hit.chain.map((o) => `${name3(o) || '?'}:${o.isInstancedMesh ? 'inst' : o.type}:${Math.round(area(box3(o)) * 100)}%`).join(' < ') : '' }; } };
const hi = async () => { try { const r = await call('hello'); count = r.count; model = r.voice; cam.own = r.own; setVoice(); pullList(); if (r.own) r.shot = !!navigator.mediaDevices?.getDisplayMedia; const first = r.own ? '　第一次按会问两次权限，都点允许' : ''; if (r.own || !model) speechReady().then((ok) => { const was = voice; setVoice(); if (ok && !was) toast(`可以说话了：${KEYS.mark.name} 冻结标记　${KEYS.live.name} 边玩边说${first}`, 5000); }); toast(r.shot ? `${KEYS.mark.name} 冻结标记　${voice ? `${KEYS.live.name} 边玩边说　` : ''}${KEYS.list.name} 标记列表${first}` : '不是跑测标记打开的窗口，截不到图。请从跑测标记的窗口里测', r.shot ? (first ? 7000 : 4000) : 8000, !r.shot); } catch (e) { toast('连不上跑测标记服务：' + e.message, 8000, true); } };
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', hi, { once: true }); else hi();
