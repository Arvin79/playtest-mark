// 认东西：屏幕上一个点 → 界面控件（DOM）或场景物体（three.js）。只在冻结后用。
const cssEscape = CSS.escape.bind(CSS);   // 趁页面脚本还没跑先存下来：页面可能自己定义了叫 CSS 的变量
const V = () => ({ w: innerWidth, h: innerHeight }), r1 = (n) => Math.round(n * 10) / 10;

// ── three.js：库自己会把渲染器和场景公布给 __THREE_DEVTOOLS__，借这个口子拿到，不要求页面改代码
const renders = new Map(), three = window.__THREE_DEVTOOLS__ || (window.__THREE_DEVTOOLS__ = new EventTarget());
three.addEventListener('observe', ({ detail: o }) => {
  if (typeof o?.setRenderTarget !== 'function' && !o?.domElement) return;
  queueMicrotask(() => { const f = o.render; if (typeof f !== 'function') return; o.render = function (scene, camera, ...a) { if (scene?.isScene && camera?.isCamera) renders.set(scene, { scene, camera, canvas: o.domElement }); return f.call(this, scene, camera, ...a); }; });
});
let view3 = null, posed = new Map();
const xform = (m, x, y, z) => { const e = m.elements, w = e[3] * x + e[7] * y + e[11] * z + e[15] || 1; return [(e[0] * x + e[4] * y + e[8] * z + e[12]) / w, (e[1] * x + e[5] * y + e[9] * z + e[13]) / w, (e[2] * x + e[6] * y + e[10] * z + e[14]) / w]; };
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** 冻结时算一次：这一帧画了哪个场景、每个可见物体是什么。 */
function prepare3(names) {
  view3 = null; posed = new Map(); let best = 0;
  for (const r of renders.values()) { if (!r.canvas?.isConnected) continue; let n = 0; r.scene.traverseVisible(() => { n++; }); if (n > best) { best = n; view3 = r; } }
  if (!view3) return; view3.names = new Map(names); const mask = view3.camera.layers.mask; view3.items = [];
  view3.scene.traverseVisible((o) => {
    if (!(o.isMesh || o.isSprite) || !(o.layers.mask & mask)) return; const mats = [o.material].flat().filter(Boolean);
    if (!mats.some((m) => m.visible !== false && !(m.transparent && m.opacity < 0.05) && m.side !== 1 && m.colorWrite !== false)) return;   // 只画背面的是描边壳和天空，不算
    view3.items.push(o);
  });
}
/** 顶点的局部坐标数组；骨骼动画取当前姿势。冻结期间不变，所以缓存。 */
function verts(o) {
  if (posed.has(o)) return posed.get(o); const p = o.geometry?.attributes?.position; if (!p) { posed.set(o, null); return null; }
  let a; if (o.isSkinnedMesh || p.isInterleavedBufferAttribute || p.itemSize !== 3 || p.normalized) { a = new Float32Array(p.count * 3); const v = o.position.clone(); for (let i = 0; i < p.count; i++) { if (o.isSkinnedMesh && o.getVertexPosition) o.getVertexPosition(i, v); else v.set(p.getX(i), p.getY(i), p.getZ(i)); a[i * 3] = v.x; a[i * 3 + 1] = v.y; a[i * 3 + 2] = v.z; } } else a = p.array;
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = 0; i < p.count * 3; i++) { const k = i % 3, x = a[i]; if (x < lo[k]) lo[k] = x; if (x > hi[k]) hi[k] = x; }
  const r = { a, lo, hi, n: p.count, ix: o.geometry.index }; posed.set(o, r); return r;
}
const hitBox = (o, d, lo, hi) => { let a = 0, b = 1; for (let k = 0; k < 3; k++) { if (Math.abs(d[k]) < 1e-12) { if (o[k] < lo[k] || o[k] > hi[k]) return false; continue; } let s = (lo[k] - o[k]) / d[k], t = (hi[k] - o[k]) / d[k]; if (s > t) [s, t] = [t, s]; a = Math.max(a, s); b = Math.min(b, t); if (a > b) return false; } return true; };
function hitTris(g, range, o, d, near) {
  const { a, ix } = g, n = ix ? ix.count : g.n, s = range?.start || 0, e = Math.min(n, s + (range?.count ?? Infinity)); let best = near;
  for (let i = s; i + 2 < e; i += 3) {
    const A = 3 * (ix ? ix.getX(i) : i), B = 3 * (ix ? ix.getX(i + 1) : i + 1), C = 3 * (ix ? ix.getX(i + 2) : i + 2);
    const x1 = a[B] - a[A], y1 = a[B + 1] - a[A + 1], z1 = a[B + 2] - a[A + 2], x2 = a[C] - a[A], y2 = a[C + 1] - a[A + 1], z2 = a[C + 2] - a[A + 2];
    const px = d[1] * z2 - d[2] * y2, py = d[2] * x2 - d[0] * z2, pz = d[0] * y2 - d[1] * x2, det = x1 * px + y1 * py + z1 * pz; if (Math.abs(det) < 1e-14) continue;
    const tx = o[0] - a[A], ty = o[1] - a[A + 1], tz = o[2] - a[A + 2], u = (tx * px + ty * py + tz * pz) / det; if (u < 0 || u > 1) continue;
    const qx = ty * z1 - tz * y1, qy = tz * x1 - tx * z1, qz = tx * y1 - ty * x1, v = (d[0] * qx + d[1] * qy + d[2] * qz) / det; if (v < 0 || u + v > 1) continue;
    const t = (x2 * qx + y2 * qy + z2 * qz) / det; if (t > 0 && t < best) best = t;
  }
  return best;
}
const mats = (o) => { if (!o.isInstancedMesh) return [o.matrixWorld]; const L = []; for (let i = 0; i < o.count; i++) { const m = o.matrixWorld.clone(); o.getMatrixAt(i, m); L.push(m.premultiply(o.matrixWorld)); } return L; };
/** 光柱、光圈、毒圈这类半透明的东西看得穿：从前往后收集，直到碰到实心的，选里面最具体（画面上最小）的那个。几乎看不见的和铺满画面的不参选。 */
function pick3(x, y) {
  const past = new Set(), L = []; for (let i = 0; i < 12; i++) {
    const h = hit3(x, y, past); if (!h) break; const o = h.chain[0], M = [o.material].flat(), clear = M.every((m) => m?.transparent), n = h.chain.find(name3); past.add(o);
    let s = area(h.inst != null ? box3(o, h.inst) : box3(o)); if (n && n !== o && area(box3(n)) < 0.4) s = area(box3(n)); L.push({ h, s, weak: clear && (s > 0.7 || M.every((m) => m.opacity < 0.15)) }); if (!clear) break;
  }
  const c = L.filter((l) => !l.weak), best = (c.length ? c : L).reduce((a, l) => (!a || l.s < a.s ? l : a), null); return best && { ...best.h, front: L.filter((l) => l !== best).map((l) => l.h) };
}
function hit3(x, y, past) {
  if (!view3) return null; const { camera: c, canvas } = view3, r = boxOf(canvas), nx = ((x - r.x) / r.w) * 2 - 1, ny = 1 - ((y - r.y) / r.h) * 2; if (Math.abs(nx) > 1 || Math.abs(ny) > 1) return null;
  const at = (z) => xform(c.matrixWorld, ...xform(c.projectionMatrixInverse, nx, ny, z)), o = at(-1), d = sub(at(1), o); let best = 1, hit = null;
  for (const it of view3.items) {
    if (past.has(it)) continue;
    if (it.isSprite) {
      const m = it.matrixWorld.elements, e = c.matrixWorld.elements, p = [m[12], m[13], m[14]], X = [e[0], e[1], e[2]], Y = [e[4], e[5], e[6]], N = [e[8], e[9], e[10]], t = dot(sub(p, o), N) / dot(d, N); if (!(t > 0)) continue;
      const q = sub([o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t], p), sx = Math.hypot(m[0], m[1], m[2]) / 2, sy = Math.hypot(m[4], m[5], m[6]) / 2;
      if (Math.abs(dot(q, X)) < sx && Math.abs(dot(q, Y)) < sy) { const k = it.material.depthTest === false ? t * 1e-4 : t; if (k < best) { best = k; hit = { o: it, t }; } } continue;
    }
    const g = verts(it); if (!g) continue;
    for (const [k, m] of mats(it).entries()) { const inv = m.clone().invert(), lo = xform(inv, ...o), ld = sub(xform(inv, o[0] + d[0], o[1] + d[1], o[2] + d[2]), lo); if (!hitBox(lo, ld, g.lo, g.hi)) continue; const t = hitTris(g, it.geometry.drawRange, lo, ld, best); if (t < best) { best = t; hit = { o: it, t, k: it.isInstancedMesh && it.count > 1 ? k : null }; } }
  }
  if (!hit) return null; const point = [0, 1, 2].map((k) => o[k] + d[k] * hit.t), eye = c.matrixWorld.elements;
  const chain = []; for (let p = hit.o; p && !p.isScene; p = p.parent) chain.push(p);
  return { chain, inst: hit.k ?? null, point, distance: Math.hypot(point[0] - eye[12], point[1] - eye[13], point[2] - eye[14]) };
}
/** 物体（连同子物体）在屏幕上的外框。inst：同一批摆放的里面只算第几个。 */
function box3(root, inst = null) {
  const { camera: c, canvas } = view3, R = boxOf(canvas); let l = 1e9, t = 1e9, r = -1e9, b = -1e9; const all = new Set(view3.items);
  const put = (m, x, y, z) => { const w = xform(m, x, y, z), e = xform(c.matrixWorldInverse, ...w); if (c.isPerspectiveCamera && e[2] > -c.near) return; const s = xform(c.projectionMatrix, ...e), X = R.x + ((s[0] + 1) / 2) * R.w, Y = R.y + ((1 - s[1]) / 2) * R.h; l = Math.min(l, X); r = Math.max(r, X); t = Math.min(t, Y); b = Math.max(b, Y); };
  root.traverseVisible((o) => {
    if (!all.has(o)) return;
    if (o.isSprite) { const m = o.matrixWorld.elements, e = c.matrixWorld.elements, sx = Math.hypot(m[0], m[1], m[2]) / 2, sy = Math.hypot(m[4], m[5], m[6]) / 2, I = c.matrixWorld.clone().identity(); for (const [i, j] of [[-1, -1], [1, 1], [-1, 1], [1, -1]]) put(I, m[12] + e[0] * sx * i + e[4] * sy * j, m[13] + e[1] * sx * i + e[5] * sy * j, m[14] + e[2] * sx * i + e[6] * sy * j); return; }
    const g = verts(o); if (!g) return; const M = inst != null ? [mats(o)[inst]] : mats(o), few = g.n <= 3000 ? Math.max(1, Math.floor(g.n / 300)) : 0;
    for (const m of M) if (few && (inst != null || !o.isInstancedMesh)) for (let i = 0; i < g.n; i += few) put(m, g.a[i * 3], g.a[i * 3 + 1], g.a[i * 3 + 2]); else for (let i = 0; i < 8; i++) put(m, i & 1 ? g.hi[0] : g.lo[0], i & 2 ? g.hi[1] : g.lo[1], i & 4 ? g.hi[2] : g.lo[2]);
  });
  return r < l ? null : clip({ x: l, y: t, w: r - l, h: b - t });
}
const clip = ({ x, y, w, h }) => { const v = V(), l = Math.max(0, x), t = Math.max(0, y), r = Math.min(v.w, x + w), b = Math.min(v.h, y + h); return r > l && b > t ? { x: l, y: t, w: r - l, h: b - t } : null; };
const area = (b) => (b ? (b.w * b.h) / (innerWidth * innerHeight) : 0);
const name3 = (o) => view3.names.get(o) || o.name || '';

// ── DOM
const SHOWS = /^(IMG|SVG|VIDEO|CANVAS|INPUT|BUTTON|SELECT|TEXTAREA|A|PROGRESS|METER)$/i, solid = (c) => c && c !== 'transparent' && !/,\s*0\)$/.test(c);
function shows(el) {
  const s = getComputedStyle(el); if (s.visibility === 'hidden' || +s.opacity < 0.03) return false;
  if (SHOWS.test(el.tagName) || [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim())) return true;
  if (s.backgroundImage !== 'none' || solid(s.backgroundColor) || s.boxShadow !== 'none' || (s.maskImage && s.maskImage !== 'none')) return true;
  if (['Top', 'Right', 'Bottom', 'Left'].some((k) => parseFloat(s[`border${k}Width`]) > 0 && s[`border${k}Style`] !== 'none' && solid(s[`border${k}Color`]))) return true;
  return ['::before', '::after'].some((p) => { const c = getComputedStyle(el, p); return c.content !== 'none' && c.content !== 'normal' && (c.backgroundImage !== 'none' || solid(c.backgroundColor) || /[^"\s]/.test(c.content)); });
}
/** 元素在最外层窗口里的外框（内嵌页要叠加偏移）。 */
function boxOf(el) { const b = el.getBoundingClientRect(); let { left: x, top: y } = b, { width: w, height: h } = b; for (let W = el.ownerDocument.defaultView; W !== window && W?.frameElement; W = W.parent) { const f = W.frameElement, r = f.getBoundingClientRect(), k = f.offsetWidth ? r.width / f.offsetWidth : 1; x = r.left + (x + f.clientLeft) * k; y = r.top + (y + f.clientTop) * k; w *= k; h *= k; } return { x, y, w, h }; }
/** 冻结期间让 pointer-events:none 的界面也能被认到（HUD 几乎都是这种）。 */
const openPointer = (docs) => { const tags = docs.map((d) => { const s = d.createElement('style'); s.textContent = '*{pointer-events:auto!important}'; (d.head || d.documentElement).appendChild(s); return s; }); return () => tags.forEach((s) => s.remove()); };
function stack(root, x, y, skip) { return root.elementsFromPoint(x, y).filter((e) => e !== skip && e.getRootNode() === root).flatMap((e) => (e.shadowRoot && root !== e.shadowRoot ? [...stack(e.shadowRoot, x, y), e] : [e])); }
function pickDom(doc, x, y, skip) {
  let canvas = null;
  for (let el of stack(doc, x, y, skip)) {
    if (el.tagName === 'IFRAME') { let d = null; try { d = el.contentDocument; } catch {} if (d?.documentElement) { const r = el.getBoundingClientRect(), k = el.offsetWidth ? r.width / el.offsetWidth : 1; return pickDom(d, (x - r.left) / k - el.clientLeft, (y - r.top) / k - el.clientTop, null); } }
    if (el.ownerSVGElement) { while (el.ownerSVGElement) el = el.ownerSVGElement; }
    else if (el.tagName === 'svg' && hollow(el)) continue;
    if (el.tagName === 'CANVAS' && share(el) > 0.5) { canvas ||= el; continue; }
    if (el === doc.body || el === doc.documentElement || !shows(el) || el.checkVisibility?.({ opacityProperty: true }) === false) continue;   // 外层淡出了也算看不见
    const b = boxOf(el); if (b.w < 3 || b.h < 3 || area(clip(b)) > 0.85 || (doc !== document && share(el) > 0.85)) continue;
    if (canvas) break;   // 已经被整屏画布盖住，看不见
    const p = el.closest('button,a,[role=button],label'); return { el: p && area(boxOf(p)) < 0.4 ? p : el };
  }
  return canvas ? { canvas } : null;
}
/** 点在一张大 svg 的空白处：受击方向、准星外圈这类图常常占一大块，画的只有几笔，空的地方要看得到后面。小图标不管，整块都算。 */
const hollow = (el) => { const b = boxOf(el), s = getComputedStyle(el); return Math.min(b.w, b.h) > 80 && s.backgroundImage === 'none' && !solid(s.backgroundColor); };
/** 占它自己那个窗口多大（内嵌页按内嵌页算）。 */
const share = (el) => { const r = el.getBoundingClientRect(), W = el.ownerDocument.defaultView; return (r.width * r.height) / (W.innerWidth * W.innerHeight); };
const parentOf = (el) => el.parentElement || el.getRootNode().host || null;

/** 一个点上能选的东西，从最贴切的一级到更外层；滚轮在 levels 里走。 */
function look(x, y, skip) {
  const d = pickDom(document, x, y, skip);
  if (d?.el) { const levels = []; for (let e = d.el; e && e !== e.ownerDocument.body; e = parentOf(e)) { const b = clip(boxOf(e)), last = levels.at(-1)?.box; if (!b || area(b) > 0.85) break; if (last && Math.abs(last.w - b.w) + Math.abs(last.h - b.h) + Math.abs(last.x - b.x) + Math.abs(last.y - b.y) < 3) continue; levels.push({ kind: 'dom', el: e, box: b, label: labelDom(e) }); } if (levels.length) return { levels, i: 0 }; }
  const h = (!d || d.canvas) && (!d || d.canvas === view3?.canvas) ? pick3(x, y) : null; if (!h) return null;
  const levels = [], one = h.inst != null && box3(h.chain[0], h.inst); if (one && area(one) <= 0.7) levels.push({ kind: 'object', obj: h.chain[0], hit: h, box: one, one: true, label: `${h.chain.map(name3).find(Boolean) || `未命名（${h.chain[0].geometry?.type}）`} 第 ${h.inst + 1} 个` });
  for (const o of h.chain) { const b = box3(o); if (!b || area(b) > 0.7) continue; levels.push({ kind: 'object', obj: o, hit: h, box: b, label: name3(o) || `未命名（${o.geometry?.type || o.type}）` }); }
  const named = levels.findIndex((l) => name3(l.obj)); for (const f of h.front) { const o = f.chain[0], b = box3(o); if (b && area(b) <= 0.7 && !levels.some((l) => l.obj === o)) levels.push({ kind: 'object', obj: o, hit: f, box: b, label: name3(o) || `未命名（${o.geometry?.type || o.type}）` }); }   // 滚轮往外能换到挡在前面的光效
  return { levels, i: levels[0]?.one ? 0 : named > 0 && area(levels[named].box) < 0.4 ? named : 0, hit: h };
}
const labelDom = (el) => { const t = (el.innerText || el.value || el.alt || el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim(), c = typeof el.className === 'string' && el.className.trim().split(/\s+/)[0]; return `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : c ? '.' + c : ''}${t ? ` 「${t.slice(0, 16)}${t.length > 16 ? '…' : ''}」` : ''}`; };
function selector(el) {
  const root = el.getRootNode(), esc = cssEscape, parts = [];
  for (let e = el; e && e.nodeType === 1 && e.tagName !== 'BODY' && e.tagName !== 'HTML'; e = e.parentElement) {
    let s = e.id ? '#' + esc(e.id) : e.tagName.toLowerCase() + [...e.classList].slice(0, 3).map((c) => '.' + esc(c)).join('');
    if (!e.id && e.parentElement) { const same = [...e.parentElement.children].filter((c) => c.matches(s)); if (same.length > 1) s += `:nth-child(${[...e.parentElement.children].indexOf(e) + 1})`; }
    parts.unshift(s); const q = parts.join(' > '); if (root.querySelectorAll(q).length === 1) return q;
  }
  return parts.join(' > ');
}
const STYLE = ['font-size', 'font-weight', 'color', 'background-color', 'padding', 'margin', 'gap', 'border-radius', 'opacity', 'position', 'display'];
function describe(l) {
  if (l.kind === 'dom') {
    const { el } = l, b = boxOf(el), s = getComputedStyle(el), w = el.offsetWidth || b.w, W = el.ownerDocument.defaultView, scale = Math.round((b.w / w) * 1000) / 1000 || 1, classes = [...el.classList];
    const style = Object.fromEntries(STYLE.map((k) => [k, s.getPropertyValue(k)]).filter(([k, v]) => v && !/^(0px|normal|none|static|1|rgba\(0, 0, 0, 0\))$/.test(v)));
    const text = (el.innerText || el.value || '').trim(), html = el.outerHTML.replace(/data:[\w/+.-]+;base64,[A-Za-z0-9+/=]+/g, 'data:…').slice(0, 600);
    return { info: { dom: { selector: selector(el), frame: W !== window ? selector(W.frameElement) : '', tag: el.tagName.toLowerCase(), classes, text: text.slice(0, 300), html, box: { w: r1(b.w), h: r1(b.h) }, layout: { w: r1(w), h: r1(el.offsetHeight || b.h) }, scale, style } }, hint: [el.id, ...classes, ...(classes.length ? [] : [parentOf(el), parentOf(parentOf(el) || el)].flatMap((p) => (p ? [p.id, ...p.classList] : []))), ...text.split('\n').slice(0, 2).map((t) => t.trim().slice(0, 20))] };
  }
  return describe3(l.hit, l.obj);
}
function describe3(h, obj = h.chain[0]) {
  const names = h.chain.map((o) => name3(o)).filter(Boolean), anchor = h.chain.map((o) => view3.names.get(o)).find(Boolean), c = [obj.material].flat()[0]?.color, n = name3(obj) || names[0] || '';
  return { info: { object: { name: n, anchor, ...(h.inst != null && { instance: h.inst + 1, instances: h.chain[0].count }), point: h.point.map((v) => Math.round(v * 100) / 100), distance: r1(h.distance), path: h.chain.map((o) => name3(o) || o.geometry?.type || o.type), color: c?.getHexString ? '#' + c.getHexString() : '' } }, hint: [n, n.replace(/[-.]\d+$/, ''), anchor, anchor?.replace(/\.\d+$/, '')] };
}
/** 框里有哪些控件和物体：撒点去认，按出现次数排。 */
function within(R, skip) {
  const n = new Map(); for (let i = 0; i < 9; i++) for (let j = 0; j < 9; j++) { const l = look(R.x + (R.w * (i + 0.5)) / 9, R.y + (R.h * (j + 0.5)) / 9, skip), a = l?.levels[l.i]; if (!a) continue; const id = a.el || a.obj, o = n.get(id) || { a, c: 0 }; o.c++; n.set(id, o); }
  return [...n.values()].filter(({ a }) => { const w = Math.min(a.box.x + a.box.w, R.x + R.w) - Math.max(a.box.x, R.x), h = Math.min(a.box.y + a.box.h, R.y + R.h) - Math.max(a.box.y, R.y); return (w * h) / (a.box.w * a.box.h) > 0.4; }).sort((a, b) => b.c - a.c).slice(0, 12).map((o) => o.a);
}
