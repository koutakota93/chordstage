// 手書きで楽譜を書く画面。曲の全部の行を、縦に並べる。読み取り・清書は score.js。1つ直すたびに、その行を onChange で保存する
import { recognize, engrave, alignBar, parseRhythm, rhythmOf, spread, totalBeats, beatsOf, playList, padOf, minWidth, newId, RHYTHMS } from './score.js';
const $ = (s) => document.querySelector(s);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => '&#' + c.charCodeAt(0) + ';');
const clone = (v) => JSON.parse(JSON.stringify(v));
const TOP = -5.4, TALL = 15.4, WAIT = 750; // 五線の上下の余白 / ペンを離してから、音符にするまでの時間(ms)
const HINTS = {
  note: '五線の上に、いつもの書き方で書きます。ペンを離して少し待つと、音符になります。上のリズムは、選んでから五線をタップすると入ります。2本指で、スクロールと拡大縮小。',
  pen: '線のまま残ります(指示や記号など)。',
  sel: '音符をドラッグすると、高さが変わります。まわりをぐるっと囲むと、まとめて選べます。',
  erase: '消したい音符や線を、なぞります。',
};
let o = null, SC = null, act = 0, Z = 1, W0 = 0, lineSys = [], lineEls = []; // SC: 行ごとの楽譜 / act: 最後に触った行 / Z: 拡大率 / W0: 等倍の幅
let tool = 'note', sel = new Set(), undo = [], redo = [], systems = [], ink = [], inkSys = null, timer = 0, armed = null, pasting = false, clip = null, sp = 15, playing = null;
let finger = (() => { try { return localStorage.getItem('cs.scoreFinger') !== '0'; } catch { return true; } })(); // 指でも書く。ペンを使うと、自動でオフ(手のひらの誤入力を防ぐ)
const setFinger = (v) => { finger = v; $('#scFinger').checked = v; try { localStorage.setItem('cs.scoreFinger', v ? '1' : '0'); } catch {} };

// opts: { lines: [{ sec: 見出し, name, bars: [{ beats, chords: [{ x, t }], lyric }], base: { id, si, li, anchor }, score }], def: { clef, f, sig, tr }, focus: { L, ci }, bpm, onChange(行, 楽譜), onClose, toast }
export function openScoreEditor(opts) {
  o = opts; undo = []; redo = []; sel = new Set(); ink = []; armed = null; pasting = false; Z = 1; act = o.focus.L;
  let set = o.def; // 何も書いていない行の音部記号・調号は、すぐ上の行に合わせる
  SC = o.lines.map((l) => { if (!l.score) return { ...l.base, ...set, bars: {} }; const { clef, f, sig, tr } = l.score; set = { clef, f, sig, tr }; return clone(l.score); });
  $('#scFinger').checked = finger;
  $('#scoreDlg').showModal();
  render();
  setTool('note');
  setAct(act);
  const box = (lineSys[act] || []).find((s) => s.list.some((b) => b.ci === o.focus.ci));
  $('#scWrap').scrollLeft = 0;
  if (box) box.svg.scrollIntoView({ block: 'center' });
}
function setAct(L) {
  act = L;
  lineEls.forEach((e, i) => e.classList.toggle('act', i === L));
  $('#scWhere').textContent = o.lines[L].name;
  $('#scClef').value = SC[L].clef;
  $('#scKey').value = SC[L].sig ? String(SC[L].f) : 'x';
}
const written = (L) => Object.values(SC[L].bars).some((l) => l.length);
const items = (L, ci) => (SC[L].bars[ci] ||= []);
const find = (id) => { for (let L = 0; L < SC.length; L++) for (const [ci, list] of Object.entries(SC[L].bars)) { const it = list.find((q) => q.id === id); if (it) return { L, ci: +ci, it }; } return null; };
const allBars = () => o.lines.flatMap((l, L) => l.bars.map((b, ci) => ({ L, ci, beats: b.beats })));
const barNo = (L, ci) => o.lines.slice(0, L).reduce((n, l) => n + l.bars.length, 0) + ci; // 曲の頭から数えた小節
const selected = () => [...sel].map(find).filter(Boolean).sort((a, b) => a.L - b.L || a.ci - b.ci || a.it.x - b.it.x);
const remove = (test) => SC.forEach((sc) => Object.keys(sc.bars).forEach((ci) => { sc.bars[ci] = sc.bars[ci].filter((it) => !test(it)); }));
const snap = () => SC.map((sc) => JSON.stringify(sc));
function save(L) { const bars = Object.fromEntries(Object.entries(SC[L].bars).filter(([, l]) => l.length)); o.onChange(L, Object.keys(bars).length ? clone({ ...SC[L], bars }) : null); }
function commit(fn) { const before = snap(); fn(); done(before); }
function done(before) { // 変わった行だけを、保存・描き直す
  const now = snap(), ch = now.flatMap((v, L) => (v === before[L] ? [] : [L]));
  if (ch.length) { undo.push(ch.map((L) => [L, before[L]])); redo = []; ch.forEach(save); }
  render(ch);
}
function back(from, to) {
  flush();
  if (!from.length) return;
  const step = from.pop(), ls = step.map(([L]) => L);
  to.push(ls.map((L) => [L, JSON.stringify(SC[L])]));
  step.forEach(([L, v]) => { SC[L] = JSON.parse(v); save(L); });
  sel = new Set(); render(ls); setAct(ls[0]);
  lineEls[ls[0]].scrollIntoView({ block: 'nearest' });
}

// ---------- 表示 ----------
function render(ls) { // ls: 描き直す行(省略すると全部)
  if (!SC) return;
  const wrap = $('#scWrap');
  if (!ls) {
    const keep = [wrap.scrollLeft, wrap.scrollTop];
    W0 = wrap.clientWidth - 2; sp = W0 < 600 ? 13 : 15;
    const page = el('div'); page.id = 'scPage'; page.style.width = W0 * Z + 'px';
    lineEls = o.lines.map((l, L) => { const d = el('div', 'scline' + (L === act ? ' act' : '')); page.append(d); return d; });
    lineSys = [];
    o.lines.forEach((l, L) => renderLine(L));
    wrap.replaceChildren(page);
    [wrap.scrollLeft, wrap.scrollTop] = keep;
  } else ls.forEach(renderLine);
  systems = lineSys.flat();
  document.querySelectorAll('#scWrap g.sel').forEach((g) => g.classList.remove('sel'));
  sel.forEach((id) => document.querySelectorAll(`#scWrap [data-id="${CSS.escape(id)}"]`).forEach((g) => g.classList.add('sel')));
  if (ink.length && systems[inkSys] && !systems[inkSys].live.childNodes.length) ink.forEach((p) => line(systems[inkSys].live, p));
  bars();
}
function renderLine(L) {
  const l = o.lines[L], sc = SC[L], W = W0, rows = [];
  l.bars.forEach((b, ci) => { // 1段に入るだけ並べる(小節が長い行は、1段に1つ)
    const need = Math.max(b.beats > 6 ? 48 : 23, minWidth(sc.bars[ci] || [], true, sc) + 2) * sp, row = rows[rows.length - 1];
    if (row && row.need + need <= W) { row.need += need; row.list.push({ ...b, ci }); } else rows.push({ need, list: [{ ...b, ci }] });
  });
  const flat = rows.flatMap((r, sys) => r.list.map((b, i) => ({ ...b, sys, head: !i, items: sc.bars[b.ci] || [], w: W / sp / r.list.length })));
  const drawn = engrave(flat, sc), out = [];
  let k = 0;
  lineEls[L].textContent = '';
  if (l.sec) lineEls[L].append(el('div', 'scsec', l.sec));
  rows.forEach((r) => {
    let x = 0, body = '';
    const geo = [], ties = [], list = r.list.map((b) => {
      const f = flat[k], d = drawn[k++], pad = padOf(f.head, sc), R = f.w - pad - 0.9, at = (v) => pad + v * R;
      const n = totalBeats(f.items), diff = +(n - b.beats).toFixed(2), txt = !n || !diff ? '' : diff > 0 ? fmt(diff) + '拍 多い' : 'あと ' + fmt(-diff) + '拍';
      body += `<g transform="translate(${x} 0)">${d.svg}${b.chords.map((c) => `<text class="scc" x="${at(c.x).toFixed(2)}" y="-3.7">${esc(c.t)}</text>`).join('')}<text class="scl" x="${pad.toFixed(2)}" y="9.6">${esc(b.lyric)}</text>${txt ? `<text class="scb${diff > 0 ? ' over' : ''}" x="${(f.w - 0.5).toFixed(2)}" y="9.6">${txt}</text>` : ''}</g>`;
      d.geo.forEach((g) => geo.push({ ...g, ci: b.ci, x: g.x + x, sx: g.sx != null ? g.sx + x : undefined, pts: g.pts && g.pts.map(([a, c]) => [a + x, c]) }));
      d.ties.forEach((t) => ties.push({ id: t.id, pts: t.pts.map(([a, c]) => [a + x, c]) }));
      const q = { ...b, x0: x, x1: x + f.w, frac: (v) => Math.max(0, Math.min(0.99, (v - q.x0 - pad) / R)), R };
      x += f.w;
      return q;
    });
    const box = el('div');
    box.innerHTML = `<svg viewBox="0 ${TOP} ${(W / sp).toFixed(3)} ${TALL}">${body}<g class="scink"></g></svg>`; // 大きさは、幅 100%(拡大すると、一緒に大きくなる)
    const svg = box.firstChild;
    lineEls[L].append(svg);
    out.push({ L, svg, live: svg.querySelector('.scink'), geo, ties, list });
  });
  lineSys[L] = out;
}
const fmt = (n) => String(+n.toFixed(2));
const barAt = (s, x) => s.list.find((b) => x < b.x1) || s.list[s.list.length - 1];
function line(g, pts, cls = '') { const p = document.createElementNS('http://www.w3.org/2000/svg', 'polyline'); if (cls) p.setAttribute('class', cls); p.setAttribute('points', pts.map((q) => q[0].toFixed(2) + ',' + q[1].toFixed(2)).join(' ') + (pts.length < 2 ? ` ${pts[0][0] + 0.02},${pts[0][1]}` : '')); g.append(p); return p; }
function bars() { // 道具・引き出し・選んだ音符のボタンの状態
  document.querySelectorAll('#scTools [data-sc]').forEach((b) => { b.classList.toggle('on', b.dataset.sc === tool); b.setAttribute('aria-pressed', b.dataset.sc === tool); });
  $('#scUndo').disabled = !undo.length; $('#scRedo').disabled = !redo.length;
  $('#scDrawer').classList.toggle('hidden', tool !== 'note');
  $('#scSel').classList.toggle('hidden', tool !== 'sel');
  document.querySelectorAll('#scSel button').forEach((b) => { b.disabled = b.id === 'scPaste' ? !clip : !sel.size; });
  $('#scPaste').classList.toggle('on', pasting);
  $('#scHint').textContent = pasting ? '貼り付けたい場所を、タップしてください。' : armed ? '選んだリズムを入れる場所を、タップしてください。続けて何度でも入ります(手で書き始めると、解除されます)。' : HINTS[tool];
  if (tool !== 'note') return;
  const mine = [...new Set([SC[act], ...SC].flatMap((sc) => Object.values(sc.bars)).map((l) => (l.filter((it) => it.t === 'n').length > 1 ? rhythmOf(l) : '')).filter((r) => r && !RHYTHMS.includes(r)))].slice(0, 6);
  const key = mine.join('|') + '#' + armed;
  if ($('#scDrawer').dataset.key === key) return;
  $('#scDrawer').dataset.key = key;
  const keep = $('#scDrawer').scrollLeft;
  $('#scDrawer').replaceChildren(...[...mine, ...RHYTHMS].map((r, i) => {
    const b = el('button', (armed === r ? 'on' : '') + (i < mine.length ? ' mine' : '')), list = spread(parseRhythm(r, 1), 0, 4), w = minWidth(list, false, SC[act]) + (list.length > 1 ? 1 : 0), d = engrave([{ items: list, w, head: false, sys: 0 }], { clef: 'G', bars: {} })[0];
    b.type = 'button'; b.dataset.r = r;
    b.setAttribute('aria-label', (i < mine.length ? 'この曲で書いたリズム ' : 'リズム ') + r); b.title = i < mine.length ? 'この曲で書いたリズム' : '';
    b.innerHTML = `<svg viewBox="0.3 -1.6 ${w.toFixed(2)} 5.4" height="34" width="${(w * 6.3).toFixed(0)}" aria-hidden="true">${d.svg}</svg>`;
    b.onclick = () => { flush(); armed = armed === r ? null : r; bars(); };
    return b;
  }));
  $('#scDrawer').scrollLeft = keep;
}
function setTool(t) { flush(); tool = t; armed = null; pasting = false; if (t !== 'sel') sel = new Set(); render([]); }

// ---------- 書く ----------
function flush() { // 書きためた線を、音符にする
  clearTimeout(timer);
  if (!ink.length || !SC) return;
  const s = systems[inkSys], strokes = ink;
  ink = []; inkSys = null;
  commit(() => {
    const r = recognize(strokes, s.geo);
    const put = (it) => { const b = barAt(s, it.x); it.x = b.frac(it.x); items(s.L, b.ci).push(it); };
    r.add.forEach(put);
    r.mod.forEach((m, id) => { const h = find(id); if (h) Object.assign(h.it, m); });
    remove((it) => r.del.includes(it.id));
    r.left.forEach((p) => put(inkItem(p)));
    if (r.left.length) o.toast('音符として読めない線は、手書きのまま残しました(「戻す」か「消しゴム」で消せます)');
  });
}
const inkItem = (p) => ({ t: 'i', id: newId(), x: p[0][0], q: p.map(([x, y]) => [+(x - p[0][0]).toFixed(2), +y.toFixed(2)]) });
function place(s, x, y) { // リズムの引き出しから、タップした所へ
  commit(() => { const b = barAt(s, x), str = Math.max(-7, Math.min(15, Math.round((4 - y) * 2))); items(s.L, b.ci).push(...spread(parseRhythm(armed, str), Math.max(0, b.frac(x)), b.beats)); });
}
function paste(s, x) {
  pasting = false;
  const b = barAt(s, x), dx = b.frac(x) - clip[0].it.x, ids = new Map(), bmIds = new Map(), fresh = (m, k) => { if (!m.has(k)) m.set(k, newId()); return m.get(k); };
  const G = allBars(), at = barNo(s.L, b.ci), list = clip.map(({ off, it }) => ({ to: G[at + off], it: { ...clone(it), id: fresh(ids, it.id), x: off ? it.x : Math.min(0.99, it.x + dx) } }));
  sel = new Set(list.filter((l) => l.to).map((l) => l.it.id));
  commit(() => list.forEach(({ to, it }) => {
    if (!to) return;
    if (it.bm) it.bm = fresh(bmIds, it.bm);
    if (it.tie && it.tie !== '>') { if (ids.has(it.tie)) it.tie = ids.get(it.tie); else delete it.tie; }
    items(to.L, to.ci).push(it);
  }));
  if (sel.size < list.length) o.toast('曲の終わりを過ぎる音符は、貼り付けていません');
}
const inside = (poly, [x, y]) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
const near = (g, [x, y], r) => (g.pts ? g.pts.some((q) => Math.hypot(q[0] - x, q[1] - y) < r) : g.it.t === 'r' ? Math.abs(g.x - x) < r && Math.abs(2 - y) < 1.6 : g.ys.some((v) => Math.hypot(g.x - x, v - y) < r) || (g.it.d > 1 && g.sx != null && Math.abs(g.sx - x) < r * 0.5 && y > Math.min(g.hi, g.tail) && y < Math.max(g.lo, g.tail)));
const mean = (g) => (g.pts ? g.pts[g.pts.length >> 1] : [g.x, g.ys.reduce((a, b) => a + b, 0) / g.ys.length]);
function erase(s, pt) {
  const hit = s.geo.filter((g) => near(g, pt, 0.8)).map((g) => g.id), tie = s.ties.filter((t) => t.pts.some((q) => Math.hypot(q[0] - pt[0], q[1] - pt[1]) < 0.7)).map((t) => t.id);
  if (!hit.length && !tie.length) return;
  if (hit.length) remove((it) => hit.includes(it.id)); else tie.forEach((id) => { delete find(id).it.tie; });
  render([s.L]);
}
(() => {
  const wrap = $('#scWrap'), T = new Map(); // T: 触れている指
  let drag = null, g = null, raf = 0, fling = 0; // g: 2本指(ペンだけで書くときは1本指でも)で動かしている最中
  const pos = (e, s) => { const r = systems[s].svg.getBoundingClientRect(), k = W0 / sp / r.width; return [(e.clientX - r.left) * k, (e.clientY - r.top) * k + TOP]; };
  // ---- 拡大縮小・スクロール ----
  const zoom = (z) => { Z = Math.max(0.5, Math.min(4, z)); $('#scPage').style.width = W0 * Z + 'px'; };
  const center = () => { const p = [...T.values()]; return { x: p.reduce((n, q) => n + q.x, 0) / p.length, y: p.reduce((n, q) => n + q.y, 0) / p.length, d: p.length > 1 ? Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) : 0 }; };
  const hold = (x, y) => { // 指の下にある場所を覚え、拡大しても、そこが指の下から動かないようにする
    let i = 0, best = Infinity;
    systems.forEach((s, k) => { const r = s.svg.getBoundingClientRect(), d = Math.max(0, r.top - y, y - r.bottom); if (d < best) { best = d; i = k; } });
    const r = systems[i].svg.getBoundingClientRect(), fx = (x - r.left) / r.width, fy = (y - r.top) / r.height;
    return (nx, ny) => { const q = systems[i].svg.getBoundingClientRect(); wrap.scrollLeft += q.left + fx * q.width - nx; wrap.scrollTop += q.top + fy * q.height - ny; };
  };
  const begin = () => { const c = center(); cancelAnimationFrame(fling); g = { ...c, z: Z, keep: hold(c.x, c.y), vx: 0, vy: 0, px: c.x, py: c.y, t: performance.now() }; };
  const follow = () => {
    raf = 0;
    if (!g || !T.size) return;
    const c = center(), now = performance.now(), dt = Math.max(1, now - g.t);
    if (g.d && c.d) zoom(g.z * (c.d / g.d));
    g.keep(c.x, c.y);
    g.vx = 0.7 * g.vx + 0.3 * ((g.px - c.x) / dt); g.vy = 0.7 * g.vy + 0.3 * ((g.py - c.y) / dt); g.px = c.x; g.py = c.y; g.t = now;
  };
  const lift = (id) => { // 指が離れた。残った指があれば、そのままスクロールを続ける
    T.delete(id);
    if (T.size) return begin();
    let { vx, vy, t } = g;
    g = null;
    if (performance.now() - t > 90) return;
    const step = (now) => { const dt = Math.min(40, now - t); t = now; wrap.scrollBy(vx * dt, vy * dt); const k = 0.94 ** (dt / 16); vx *= k; vy *= k; if (Math.hypot(vx, vy) > 0.03) fling = requestAnimationFrame(step); };
    t = performance.now(); fling = requestAnimationFrame(step);
  };
  wrap.addEventListener('wheel', (e) => { if (!e.ctrlKey) return; e.preventDefault(); const keep = hold(e.clientX, e.clientY); zoom(Z * Math.exp(-e.deltaY * 0.01)); keep(e.clientX, e.clientY); }, { passive: false }); // トラックパッドのピンチ
  const giveUp = () => { // 書きかけ・動かしかけをやめて、元に戻す
    const d = drag;
    drag = null;
    if (!d) return;
    if (d.line) d.line.remove();
    if (d.mode === 'move' || d.mode === 'erase') { const now = snap(), ls = now.flatMap((v, L) => (v === d.before[L] ? [] : [L])); ls.forEach((L) => { SC[L] = JSON.parse(d.before[L]); }); render(ls); }
    if (ink.length) { clearTimeout(timer); timer = setTimeout(flush, WAIT); }
  };
  // ---- 書く・選ぶ・消す ----
  const start = (e) => {
    const touch = e.pointerType === 'touch';
    cancelAnimationFrame(fling);
    if (touch) {
      if (drag && !drag.touch) return; // ペンで書いている間は、手のひらを無視する
      if (drag && !drag.tap && !drag.read && performance.now() - drag.t0 > 300) return; // 指で書いている途中に触れた、ほかの指も無視する
      T.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try { wrap.setPointerCapture(e.pointerId); } catch {}
      if (T.size > 1) { giveUp(); return begin(); }
    } else if (T.size) { T.clear(); g = null; giveUp(); }
    const svg = e.target.closest('svg');
    let s = systems.findIndex((q) => q.svg === svg);
    if (e.pointerType === 'pen' && finger) setFinger(false);
    const read = touch && !finger && tool !== 'sel'; // ペンだけで書くとき、指はスクロールとタップだけ
    if (drag || (e.pointerType === 'mouse' && e.button)) return;
    if (s < 0) { if (touch) begin(); return; } // 見出しの上などは、スクロール
    const { L } = systems[s];
    if ((tool === 'note' || tool === 'pen') && !read && ink.length && inkSys !== s) { const j = lineSys[L].indexOf(systems[s]); flush(); s = systems.indexOf(lineSys[L][Math.min(j, lineSys[L].length - 1)]); }
    setAct(L);
    const pt = pos(e, s);
    drag = { id: e.pointerId, s, pts: [pt], tap: true, before: snap(), read, touch, t0: performance.now(), cx: e.clientX, cy: e.clientY };
    if (read) return;
    e.preventDefault();
    try { wrap.setPointerCapture(e.pointerId); } catch {}
    clearTimeout(timer);
    if (tool === 'erase') { drag.mode = 'erase'; erase(systems[s], pt); } else if (tool === 'sel' && !pasting) {
      const hit = systems[s].geo.filter((q) => near(q, pt, 1.2)).sort((a, b) => Math.abs(a.x - pt[0]) - Math.abs(b.x - pt[0]))[0];
      if (hit) { if (!sel.has(hit.id)) { sel = new Set([hit.id]); render([]); } drag.mode = 'move'; drag.base = selected().map(({ L: l, it }) => ({ L: l, id: it.id, x: it.x, s: it.s, p: it.p && clone(it.p), q: it.q && clone(it.q) })); } else drag.mode = 'lasso';
    }
  };
  const move = (e) => {
    if (T.has(e.pointerId)) {
      T.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (!g && drag && drag.read && Math.hypot(e.clientX - drag.cx, e.clientY - drag.cy) > 8) { drag = null; begin(); }
      if (g) { raf ||= requestAnimationFrame(follow); return; }
    }
    if (!drag || e.pointerId !== drag.id || drag.read) return;
    const d = drag, list = e.getCoalescedEvents ? e.getCoalescedEvents() : [], pts = (list.length ? list : [e]).map((q) => pos(q, d.s));
    d.pts.push(...pts);
    const [x0, y0] = d.pts[0], [x, y] = d.pts[d.pts.length - 1];
    if (d.tap && Math.hypot(x - x0, y - y0) > 0.7) { d.tap = false; if (armed) { armed = null; bars(); } }
    if (d.mode === 'erase') return pts.forEach((q) => erase(systems[d.s], q));
    if (d.mode === 'move') {
      if (d.tap) return;
      const step = Math.round((y0 - y) * 2), dx = Math.abs(x - x0) > 1.2 ? (x - x0) / barAt(systems[d.s], x0).R : 0; // 横は、はっきり動かしたときだけ
      if (step === d.step && dx === d.dx) return;
      d.step = step; d.dx = dx;
      d.base.forEach((b) => {
        const { it } = find(b.id);
        it.x = Math.max(0, Math.min(0.99, b.x + dx));
        if (b.p) it.p = b.p.map((p) => ({ ...p, s: Math.max(-7, Math.min(15, p.s + step)) }));
        if (b.s != null) it.s = b.s + step;
        if (b.q) it.q = b.q.map(([a, c]) => [a, c - step / 2]);
      });
      return render([...new Set(d.base.map((b) => b.L))]);
    }
    if (d.line) d.line.remove();
    if (!(armed && d.tap) && !pasting) d.line = line(systems[d.s].live, d.pts, d.mode === 'lasso' ? 'lasso' : '');
  };
  const end = (e, cancel) => {
    if (g) { if (T.has(e.pointerId)) lift(e.pointerId); return; }
    T.delete(e.pointerId);
    if (!drag || e.pointerId !== drag.id) return;
    if (cancel) return giveUp();
    const d = drag, s = systems[d.s], pt = d.pts[0];
    drag = null;
    if (d.mode === 'erase' || d.mode === 'move') return done(d.before);
    if (d.tap && armed) return place(s, ...pt);
    if (pasting) { if (d.tap) paste(s, pt[0]); return; }
    if (d.read) return;
    if (d.mode === 'lasso') { if (d.line) d.line.remove(); sel = new Set(d.tap ? [] : s.geo.filter((q) => inside(d.pts, mean(q))).map((q) => q.id)); return render([]); }
    if (tool === 'pen') return commit(() => { const it = inkItem(d.pts), b = barAt(s, it.x); it.x = b.frac(it.x); items(s.L, b.ci).push(it); });
    ink.push(d.pts); inkSys = d.s;
    if (!d.line) line(s.live, d.pts);
    timer = setTimeout(flush, WAIT);
  };
  wrap.addEventListener('pointerdown', start);
  wrap.addEventListener('pointermove', move);
  wrap.addEventListener('pointerup', (e) => end(e));
  wrap.addEventListener('pointercancel', (e) => end(e, true));
  $('#scoreDlg').addEventListener('close', () => { T.clear(); g = null; drag = null; cancelAnimationFrame(fling); });
})();

// ---------- 選んだ音符を直す ----------
const each = (fn) => commit(() => selected().forEach(({ it }) => fn(it)));
const notesOnly = (fn) => each((it) => { if (it.t === 'n') fn(it); });
const EDIT = {
  copy: () => { const l = selected(), n0 = barNo(l[0].L, l[0].ci); clip = l.map(({ L, ci, it }) => ({ off: barNo(L, ci) - n0, it: clone(it) })); o.toast('コピーしました。「貼り付け」を押して、入れたい場所をタップしてください'); bars(); },
  del: () => { const ids = new Set(sel); sel = new Set(); commit(() => remove((it) => ids.has(it.id))); },
  up: () => notesOnly((it) => it.p.forEach((p) => { p.s = Math.min(15, p.s + 1); })),
  down: () => notesOnly((it) => it.p.forEach((p) => { p.s = Math.max(-7, p.s - 1); })),
  dot: () => each((it) => { if (!beatsOf(it)) return; if (it.dot) delete it.dot; else it.dot = 1; }),
  tie: () => notesOnly((it) => { if (it.tie) delete it.tie; else it.tie = '>'; }),
  flip: () => { const h = selected().map((q) => q.it).filter((it) => it.t === 'n'); const now = new Map(systems.flatMap((s) => s.geo).map((g) => [g.id, g.up])); commit(() => h.forEach((it) => { const up = !now.get(it.id); SC.flatMap((sc) => Object.values(sc.bars).flat()).forEach((q) => { if (q === it || (it.bm && q.bm === it.bm)) q.up = up; }); })); },
  beam: () => { const l = selected().map((q) => q.it).filter((it) => it.t === 'n' && it.d >= 8), id = newId(), on = l.length > 1 && !l.every((it) => it.bm && it.bm === l[0].bm); commit(() => l.forEach((it) => { if (on) it.bm = id; else delete it.bm; })); },
};
document.querySelectorAll('#scSel [data-ed]').forEach((b) => { b.onclick = () => EDIT[b.dataset.ed](); });
document.querySelectorAll('#scSel [data-acc]').forEach((b) => { b.onclick = () => { const a = +b.dataset.acc; notesOnly((it) => it.p.forEach((p) => { if (p.a === a) delete p.a; else p.a = a; })); }; });
document.querySelectorAll('#scSel [data-len]').forEach((b) => { b.onclick = () => each((it) => { if (beatsOf(it)) { it.d = +b.dataset.len; if (it.d < 8) delete it.bm; } }); });
$('#scPaste').onclick = () => { pasting = !pasting; bars(); };

// ---------- 上のボタン ----------
document.querySelectorAll('#scTools [data-sc]').forEach((b) => { b.onclick = () => setTool(b.dataset.sc); });
$('#scUndo').onclick = () => back(undo, redo);
$('#scRedo').onclick = () => back(redo, undo);
$('#scAlign').onclick = () => { flush(); commit(() => allBars().forEach(({ L, ci, beats }) => { if (SC[L].bars[ci]) alignBar(SC[L].bars[ci], beats); })); };
const lineSet = (fn) => { flush(); commit(() => { for (let L = act; L < SC.length && (L === act || !written(L)); L++) fn(SC[L]); }); }; // 触っている行と、その下の、まだ書いていない行に効く
$('#scClef').onchange = () => lineSet((sc) => { sc.clef = $('#scClef').value; });
$('#scKey').onchange = () => { const v = $('#scKey').value; lineSet((sc) => { sc.sig = v !== 'x'; if (sc.sig) sc.f = +v; }); if (written(act)) o.toast('この行の調号だけを変えました。音符ごと移調するときは、譜面の画面の上にあるキーで変えてください'); };
$('#scFinger').onchange = () => setFinger($('#scFinger').checked);
$('#scDone').onclick = () => $('#scoreDlg').close();
$('#scoreDlg').addEventListener('close', () => { flush(); stop(); const end = o && o.onClose; SC = null; $('#scWrap').textContent = ''; if (end) end(); });
$('#scoreDlg').addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) back(redo, undo); else back(undo, redo); }
  if ((e.key === 'Delete' || e.key === 'Backspace') && sel.size) { e.preventDefault(); EDIT.del(); }
});
window.addEventListener('resize', () => { if (SC) render(); });

// ---------- 試聴 ----------
let actx = null;
function stop() { if (!playing) return; clearTimeout(playing.t); playing.marks.forEach(clearTimeout); playing.g.gain.setTargetAtTime(0, actx.currentTime, 0.02); playing = null; $('#scPlay').textContent = '▶ 聴く'; $('#scPlay').classList.remove('on'); document.querySelectorAll('#scWrap .now').forEach((g) => g.classList.remove('now')); }
function play() { // 選んだ音符があれば、その範囲だけ。なければ、触っている行から最後まで(書いていない行は飛ばす)
  const G = allBars(), has = G.flatMap(({ L, ci }, i) => ((SC[L].bars[ci] || []).some(beatsOf) ? [i] : [])), no = selected().map((q) => barNo(q.L, q.ci));
  let run = no.length ? has.filter((i) => i >= Math.min(...no) && i <= Math.max(...no)) : has.filter((i) => G[i].L >= act);
  if (!run.length) run = has;
  if (!run.length) return o.toast('まだ音符がありません');
  const notes = [];
  let beats = 0;
  [...new Set(run.map((i) => G[i].L))].forEach((L) => {
    const mine = run.filter((i) => G[i].L === L), p = playList(SC[L], G.slice(mine[0], mine[mine.length - 1] + 1));
    p.notes.forEach((n) => notes.push({ ...n, at: n.at + beats }));
    beats += p.beats;
  });
  actx ||= new (window.AudioContext || window.webkitAudioContext)();
  actx.resume();
  const sec = 60 / (o.bpm * Number($('#scSpeed').value)), g = actx.createGain(), t0 = actx.currentTime + 0.08;
  g.gain.value = 0.5; g.connect(actx.destination);
  playing = { g, marks: [], t: 0 };
  $('#scPlay').textContent = '■ 止める'; $('#scPlay').classList.add('on');
  notes.forEach((n) => {
    const a = t0 + n.at * sec, z = a + n.len * sec * 0.95;
    n.midi.forEach((m) => {
      const os = actx.createOscillator(), v = actx.createGain();
      os.type = 'triangle'; os.frequency.value = 440 * 2 ** ((m - 69) / 12);
      v.gain.setValueAtTime(0, a); v.gain.linearRampToValueAtTime(0.5 / n.midi.length ** 0.5, a + 0.012); v.gain.setTargetAtTime(0.25 / n.midi.length ** 0.5, a + 0.03, 0.25); v.gain.setTargetAtTime(0, z, 0.03);
      os.connect(v).connect(g); os.start(a); os.stop(z + 0.25);
    });
    const mark = (on) => document.querySelectorAll(`#scWrap [data-id="${CSS.escape(n.id)}"]`).forEach((q) => { q.classList.toggle('now', on); if (on) q.closest('svg').scrollIntoView({ block: 'nearest', inline: 'nearest' }); });
    playing.marks.push(setTimeout(() => mark(true), (a - actx.currentTime) * 1000), setTimeout(() => mark(false), (z - actx.currentTime) * 1000));
  });
  playing.t = setTimeout(() => { const again = $('#scLoop').checked; stop(); if (again && SC) play(); }, (beats * sec + 0.02) * 1000);
}
$('#scPlay').onclick = () => { flush(); if (playing) stop(); else play(); };
