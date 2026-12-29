// 用自己的 Chrome：截图靠「查看此标签页」，语音靠 Chrome 本机识别（不联网）。
// ── 截图。第一次按 F2 / F3 时浏览器会问一次能不能看这个标签页；刷新页面后要再点一次
const cam = { own: false, stream: null, last: null, frames: [], keep: false };
const camOn = () => !cam.own || !!cam.stream?.active;
async function camAsk() {
  if (camOn()) return true;
  try { cam.stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { max: 12 }, width: { max: 3840 }, height: { max: 2160 }, cursor: 'never' }, audio: false, preferCurrentTab: true, selfBrowserSurface: 'include', surfaceSwitching: 'exclude', monitorTypeSurfaces: 'exclude' }); } catch { return false; }
  const track = cam.stream.getVideoTracks()[0], reader = new MediaStreamTrackProcessor({ track }).readable.getReader(); let small = new OffscreenCanvas(960, 540), at = 0, busy = false;
  (async () => { for (;;) { const { value, done } = await reader.read(); if (done) break; cam.last?.close(); cam.last = value; const now = raw.date(); if (busy || now - at < 140) continue; at = now; busy = true; try {   // 某一帧出错就跳过，不能让后面的画面都停在旧的
    small.height = Math.round((960 * value.displayHeight) / value.displayWidth); let g = small.getContext('2d'); if (g.isContextLost?.()) g = (small = new OffscreenCanvas(960, small.height)).getContext('2d'); g.drawImage(value, 0, 0, 960, small.height); if (live?.open) arrow(g, 960 / innerWidth); small.convertToBlob({ type: 'image/jpeg', quality: 0.6 }).then((blob) => { cam.frames.push({ t: now, blob }); if (!cam.keep) { const need = live?.open ? talkNeed() + now - raw.now() : now - 7000; while (cam.frames[0]?.t < need) cam.frames.shift(); } }).catch(() => {}).finally(() => { busy = false; }); } catch { busy = false; } } cam.last?.close(); cam.last = null; })().catch(() => {});
  return true;
}
/** 冻结后等画面传过来，再取最新一帧。画面直接留在页面里用，不等上传：浏览器网络出问题时也不会卡在冻结途中。 */
async function camShot() {
  if (!camOn()) return { file: null, error: '没有允许查看这个标签页，这条没有截图' }; await sleep(200); for (let i = 0; i < 20 && !cam.last; i++) await sleep(100); if (!cam.last) return { file: null, error: '没有拿到画面' };
  const img = el(document, 'canvas'); for (let i = 0; i < 4 && cam.last; i++) { const f = cam.last; img.width = img.naturalWidth = f.displayWidth; img.height = img.naturalHeight = f.displayHeight; img.getContext('2d').drawImage(f, 0, 0); if (!(img.blank = blank(img))) break; await sleep(100); }
  return { img, file: new Promise((ok) => img.toBlob(ok, 'image/jpeg', 0.94)).then((b) => call('shot?own=1', b)).then((r) => r.file).catch((e) => (console.warn('[跑测标记] 截图没传上', e.message), null)) };
}
/** 整张全黑：可能是浏览器给了张空图，也可能游戏这会儿就是黑的。两种都不拿它盖住页面，直接让人看页面本身。 */
function blank(c) { const x = new OffscreenCanvas(16, 9), g = x.getContext('2d', { willReadFrequently: true }); g.drawImage(c, 0, 0, 16, 9); return g.getImageData(0, 0, 16, 9).data.every((v, i) => i % 4 === 3 || v < 6); }
/** 画面里本来没有鼠标，全程说的时候补画上，看得出指着哪里。 */
function arrow(g, k) { if (locked()) return; const z = Math.max(1, k * 1.2); g.save(); g.translate(mouse.x * k, mouse.y * k); g.scale(z, z); g.beginPath(); for (const [x, y] of [[0, 0], [0, 17], [4, 13.5], [6.6, 19.5], [9.2, 18.4], [6.6, 12.6], [12, 12.6]]) g.lineTo(x, y); g.closePath(); g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 1.4; g.fill(); g.stroke(); g.restore(); }
/** 开口那一刻的原尺寸整屏图。 */
async function camFull() { const f = cam.last; if (!f) return null; try { const c = new OffscreenCanvas(f.displayWidth, f.displayHeight), g = c.getContext('2d'); g.drawImage(f, 0, 0); arrow(g, f.displayWidth / innerWidth); return await c.convertToBlob({ type: 'image/jpeg', quality: 0.86 }); } catch { return null; } }
/** 边玩边说：从开口前 5 秒到说完的画面。 */
async function camClip(from) { cam.keep = false; const end = raw.date(), L = cam.frames.filter((f) => f.t >= from - 5000), read = (b) => new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.readAsDataURL(b); }); return L.length ? { start: from, end, frames: await Promise.all(L.map(async (f) => ({ t: f.t, data: await read(f.blob) }))) } : undefined; }

// ── 语音
const SR = window.SpeechRecognition || window.webkitSpeechRecognition, ZH = { langs: ['zh-CN'], processLocally: true }, tidy = (s) => s.replace(/(?<=[\u4e00-\u9fff\d])\s+(?=[\u4e00-\u9fff\d])/g, '').trim();
let speech = 'no';   // no 不支持 / wait 正在装语音包 / ok
/** 语音包只在第一次用时下载，之后离线也能用。Chrome 只在人刚点过、按过键之后才肯开始下载，装完也要过一会儿才报可用，所以隔几秒再试。 */
async function speechReady() { if (speech === 'ok' || !SR?.available) return speech === 'ok'; try { let s = await SR.available(ZH); while (s === 'downloadable' || s === 'downloading') { speech = 'wait'; await SR.install(ZH).catch(() => {}); s = await SR.available(ZH); if (s !== 'available') await sleep(2000); } speech = s === 'available' ? 'ok' : 'no'; } catch { speech = 'no'; } return speech === 'ok'; }
/** 开始听。onText 每次给出从开始（或上次 reset）到现在的整段话。 */
function hear(stream, onText) {
  let r, old = '', now = '', stopped = false, ended = null; const all = () => [old, now].filter(Boolean).join('，');
  const go = () => {
    const me = (r = new SR()); Object.assign(me, { lang: 'zh-CN', processLocally: true, continuous: true, interimResults: true });
    me.onresult = (e) => { if (me !== r) return; now = [...e.results].map((x) => tidy(x[0].transcript)).filter(Boolean).join('，'); onText(all()); };
    me.onerror = (e) => { if (e.error !== 'no-speech' && e.error !== 'aborted') { stopped = true; console.warn('[跑测标记] 语音识别', e.error, e.message); } };
    me.onend = () => { if (me !== r) return; old = all(); now = ''; if (stopped) ended?.(); else raw.st(() => { if (!stopped) try { go(); } catch (e) { stopped = true; console.warn('[跑测标记] 语音识别', e.message); } }, 50); }; me.start(stream.getAudioTracks()[0]);
  }; go();
  return { reset() { old = now = ''; const o = r; try { go(); } catch { stopped = true; } try { o.abort(); } catch {} }, stop: () => new Promise((ok) => { ended = () => ok(old || all()); if (stopped) return ended(); stopped = true; try { r.stop(); } catch { ended(); } raw.st(ended, 2500); }) };
}
