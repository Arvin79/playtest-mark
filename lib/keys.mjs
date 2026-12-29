// 快捷键：四个动作各一个键，在首页「快捷键设置」里改，存在跑测记录目录的 快捷键.json。
export const ACTIONS = { mark: 'F2', live: 'F3', list: 'F4', mouse: 'Alt' };
const TITLE = { mark: '冻结标记', live: '边玩边说', list: '标记列表', mouse: '唤出鼠标' }, MOD = /^(Alt|Control|Shift)$/;
const NAME = { Control: 'Ctrl', Space: '空格', Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', CapsLock: 'Caps', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Insert: 'Ins', Delete: 'Del', PageUp: 'PgUp', PageDown: 'PgDn' };
const NO = { Escape: '取消标记', Enter: '完成标记', NumpadEnter: '完成标记', F5: '浏览器刷新', F11: '浏览器全屏', F12: '浏览器开发者工具' };
export const norm = (code) => String(code).replace(/^(Alt|Control|Shift)(Left|Right)$/, '$1');
const label = (c) => NAME[c] || c.replace(/^(Key|Digit)/, '').replace(/^Numpad/, '小键盘 ');
/** 存下来的 → 能直接用的：{ mark: { code, name }, … }，缺的、坏的用默认。 */
export const keysOf = (saved) => Object.fromEntries(Object.entries(ACTIONS).map(([a, d]) => { const code = typeof saved?.[a] === 'string' && /^\w{1,20}$/.test(saved[a]) ? saved[a] : d; return [a, { code, name: label(code) }]; }));
/** 换一个键。不能用的抛出原因。 */
export function setKey(saved, action, code) {
  if (!(action in ACTIONS)) throw new Error('没有这个动作'); code = norm(code); if (!/^\w{1,20}$/.test(code) || /^(Meta|OS)/.test(code)) throw new Error('这个键不能用，换一个');
  if (NO[code]) throw new Error(`${label(code)} 是${NO[code]}用的，换一个`); if (action !== 'mouse' && MOD.test(code)) throw new Error(`${label(code)} 只能用来唤出鼠标，换一个`);
  const now = keysOf(saved), used = Object.keys(now).find((a) => a !== action && now[a].code === code); if (used) throw new Error(`${label(code)} 已经是「${TITLE[used]}」，换一个`);
  return { ...Object.fromEntries(Object.entries(now).map(([a, k]) => [a, k.code])), [action]: code };
}
