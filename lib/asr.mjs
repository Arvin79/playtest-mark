// 语音转写：本机 faster-whisper，逐条排队，低优先级运行，尽量不抢游戏的 CPU。
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** 语音包放在工具目录的 voice/ 里（python/ 和 model/），解压进来就能用；没有就找缓存目录里自己装的环境。 */
export function createAsr(home, pack) {
  const own = join(pack, 'python/python.exe'), at = () => (existsSync(own) ? own : `${home}/venv/Scripts/python.exe`); let proc = null, seq = 0; const jobs = new Map();
  const start = () => {
    const py = at(); proc = spawn(py, ['-u', fileURLToPath(new URL('./asr.py', import.meta.url))], { windowsHide: true, env: { ...process.env, ...(py === own && { MARK_MODEL: join(pack, 'model') }), HF_HOME: `${home}/hf`, HF_HUB_OFFLINE: '1', TMP: `${home}/tmp`, TEMP: `${home}/tmp`, PYTHONUTF8: '1' } });
    try { os.setPriority(proc.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch {}
    let buf = '', err = ''; proc.stdout.setEncoding('utf8'); proc.stderr.setEncoding('utf8');
    proc.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); let r; try { r = JSON.parse(line); } catch { continue; } const j = jobs.get(r.id); jobs.delete(r.id); if (r.error) j?.no(new Error(r.error)); else j?.ok(r.text); } });
    proc.stderr.on('data', (d) => { err = (err + d).slice(-800); });
    proc.on('error', (e) => { err = e.message; }); proc.on('close', () => { proc = null; for (const j of jobs.values()) j.no(new Error('转写进程退出：' + err.trim())); jobs.clear(); });
  };
  const send = (o) => new Promise((ok, no) => { if (!existsSync(at())) return no(new Error('没装语音包')); if (!proc) start(); const id = ++seq; jobs.set(id, { ok, no }); proc.stdin.write(JSON.stringify({ id, ...o }) + '\n'); });
  return { get ready() { return existsSync(at()); }, transcribe: (path, prompt) => send({ path, prompt }), warm: () => send({ warm: 1 }).catch(() => {}), stop: () => proc?.kill() };
}
