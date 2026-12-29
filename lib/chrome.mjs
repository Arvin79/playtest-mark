// 用独立的 Chrome 配置打开跑测页，并通过调试协议取整屏截图和滚动画面（含 3D 与 HUD，不弹共享窗口）。
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';

export const EXE = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', `${process.env.LOCALAPPDATA}/Google/Chrome/Application/chrome.exe`, 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const KEEP = 7000;   // 滚动保留最近几毫秒画面

/** 在用户自己平时用的 Chrome 里开一页（没有就用 Edge，再没有就用默认浏览器）。 */
export function openOwn(url) { const exe = EXE.find(existsSync); (exe ? spawn(exe, [url], { detached: true, stdio: 'ignore' }) : spawn('rundll32', ['url.dll,FileProtocolHandler', url], { detached: true, stdio: 'ignore' })).unref(); }
export function createChrome({ profile, origin, args = [] }) {
  let ws = null, seq = 0; const wait = new Map(), pages = new Map(), bySession = new Map();   // pages: pageId → { session, frames }
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => { if (!ws) return no(new Error('跑测浏览器没有连接')); const id = ++seq; wait.set(id, { ok, no }); ws.send(JSON.stringify({ id, method, params, sessionId })); });
  const port = () => { try { const [p, path] = readFileSync(`${profile}/DevToolsActivePort`, 'utf8').trim().split(/\r?\n/); return `ws://127.0.0.1:${p}${path}`; } catch { return null; } };
  const connect = (url) => new Promise((ok, no) => {
    const s = new WebSocket(url); s.onerror = () => no(new Error('连接失败'));
    s.onopen = () => { ws = s; ok(); };
    s.onclose = () => { if (ws === s) { ws = null; pages.clear(); bySession.clear(); for (const w of wait.values()) w.no(new Error('跑测浏览器已关闭')); wait.clear(); } };
    s.onmessage = ({ data }) => { const m = JSON.parse(data); if (m.id) { const w = wait.get(m.id); wait.delete(m.id); if (m.error) w?.no(new Error(m.error.message)); else w?.ok(m.result); } else if (m.method === 'Page.screencastFrame') onFrame(m); else if (m.method === 'Target.detachedFromTarget') { const id = bySession.get(m.params.sessionId); bySession.delete(m.params.sessionId); pages.delete(id); } };
  });
  const onFrame = ({ params, sessionId }) => {
    const p = pages.get(bySession.get(sessionId)), now = Date.now();
    if (p) { p.frames.push({ t: now, data: params.data }); if (!p.clip) while (p.frames.length && p.frames[0].t < now - KEEP) p.frames.shift(); }
    setTimeout(() => send('Page.screencastFrameAck', { sessionId: params.sessionId }, sessionId).catch(() => {}), 130);   // 晚一点确认 = 限到约 7 帧/秒，减少对游戏的影响
  };
  async function show(url) {
    if (!ws) { const u = port(); if (u) await connect(u).catch(() => rmSync(`${profile}/DevToolsActivePort`, { force: true })); }
    if (ws) { await send('Target.createTarget', { url }); return; }
    const exe = EXE.find(existsSync); if (!exe) throw new Error('没有找到 Chrome 或 Edge');
    spawn(exe, [`--user-data-dir=${profile}`, '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check', '--autoplay-policy=no-user-gesture-required', '--start-maximized', ...args, url], { detached: true, stdio: 'ignore' }).unref();
    for (let i = 0; i < 60 && !ws; i++) { await sleep(250); const u = port(); if (u) await connect(u).catch(() => {}); }
    if (!ws) throw new Error('跑测浏览器没有启动成功');
  }
  let last = Promise.resolve();
  return {
    get connected() { return !!ws; },
    /** 一个一个开：浏览器还在启动时又来一个，会启动两次、丢掉一页。 */
    open(url) { return (last = last.catch(() => {}).then(() => show(url))); },
    /** 页面载入时报到：找到它对应的标签页，允许麦克风，开始滚动保留画面。 */
    async hello(pageId) {
      if (!ws || pages.has(pageId)) return !!ws;
      await send('Browser.grantPermissions', { origin, permissions: ['audioCapture'] }).catch(() => {});
      const { targetInfos } = await send('Target.getTargets');
      for (const t of targetInfos.filter((x) => x.type === 'page' && x.url.startsWith(origin))) {
        const { sessionId } = await send('Target.attachToTarget', { targetId: t.targetId, flatten: true });
        const r = await send('Runtime.evaluate', { expression: 'window.__markPage', returnByValue: true }, sessionId).catch(() => null);
        if (r?.result?.value !== pageId) { await send('Target.detachFromTarget', { sessionId }).catch(() => {}); continue; }
        pages.set(pageId, { session: sessionId, frames: [], clip: 0 }); bySession.set(sessionId, pageId);
        await send('Page.enable', {}, sessionId);
        await send('Page.startScreencast', { format: 'jpeg', quality: 60, maxWidth: 960, maxHeight: 600, everyNthFrame: 1 }, sessionId);
        return true;
      }
      return false;
    },
    async shot(pageId) { const p = pages.get(pageId); if (!p) return null; const r = await send('Page.captureScreenshot', { format: 'jpeg', quality: 94, optimizeForSpeed: true }, p.session); return Buffer.from(r.data, 'base64'); },
    clipStart(pageId) { const p = pages.get(pageId); if (p) p.clip = Date.now(); return !!p; },
    clipStop(pageId) { const p = pages.get(pageId); if (!p?.clip) return null; const from = p.clip - 5000, r = { start: p.clip, end: Date.now(), frames: p.frames.filter((f) => f.t >= from) }; p.clip = 0; return r; },
    close: () => ws && send('Browser.close').catch(() => {}),
  };
}
