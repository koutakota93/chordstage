// 手書きで楽譜を書く画面(1行ぶん)。読み取り・清書は score.js。1つ直すたびに onChange で保存する
import { recognize, engrave, alignBar, parseRhythm, rhythmOf, spread, totalBeats, beatsOf, playList, padOf, minWidth, newId, RHYTHMS } from './score.js';
const $ = (s) => document.querySelector(s);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => '&#' + c.charCodeAt(0) + ';');
const clone = (v) => JSON.parse(JSON.stringify(v));
const TOP = -5.4, TALL = 15.4, WAIT = 750; // 五線の上下の余白 / ペンを離してから、音符にするまでの時間(ms)
const HINTS = {
  note: '五線の上に、いつもの書き方で書きます。ペンを離して少し待つと、音符になります。上のリズムは、選んでから五線をタップすると入ります。',
  pen: '線のまま残ります(指示や記号など)。',
  sel: '音符をドラッグすると、高さが変わります。まわりをぐるっと囲むと、まとめて選べます。',
  erase: '消したい音符や線を、なぞります。',
};
let o = null, sc = null, tool = 'note', sel = new Set(), undo = [], redo = [], systems = [], ink = [], inkSys = null, timer = 0, armed = null, pasting = false, clip = null, sp = 15, drag = null, playing = null;
let finger = (() => { try { return localStorage.getItem('cs.scoreFinger') !== '0'; } catch { return true; } })(); // 指でも書く。ペンを使うと、自動でオフ(手のひらの誤入力を防ぐ)
const setFinger = (v) => { finger = v; $('#scFinger').checked = v; try { localStorage.setItem('cs.scoreFinger', v ? '1' : '0'); } catch {} touchMode(); };
const touchMode = () => { $('#scWrap').style.touchAction = finger || tool === 'sel' ? 'none' : 'pan-y'; };

export function openScoreEditor(opts) { // { where, bars: [{ beats, chords: [{ x, t }], lyric }], score, recents, bpm, focus, onChange, toast }
  o = opts; sc = clone(opts.score); undo = []; redo = []; sel = new Set(); ink = []; armed = null; pasting = false;
  $('#scWhere').textContent = o.where;
  $('#scClef').value = sc.clef;
  $('#scKey').value = sc.sig ? String(sc.f) : 'x';
  $('#scFinger').checked = finger;
  $('#scoreDlg').showModal();
  setTool('note');
  $('#scWrap').scrollTop = 0;
  const box = systems.find((s) => s.list.some((b) => b.ci === o.focus));
  if (box) box.svg.scrollIntoView({ block: 'center' });
}
const items = (ci) => (sc.bars[ci] ||= []);
const find = (id) => { for (const [ci, list] of Object.entries(sc.bars)) { const it = list.find((q) => q.id === id); if (it) return { ci: +ci, it }; } return null; };
const selected = () => [...sel].map(find).filter(Boolean).sort((a, b) => a.ci - b.ci || a.it.x - b.it.x);
function save() { const bars = Object.fromEntries(Object.entries(sc.bars).filter(([, l]) => l.length)); o.onChange(Object.keys(bars).length ? { ...clone(sc), bars: clone(bars) } : null); }
function commit(fn) { const before = JSON.stringify(sc); fn(); done(before); }
function done(before) { if (JSON.stringify(sc) !== before) { undo.push(before); redo = []; save(); } render(); }
const back = (from, to) => { flush(); if (!from.length) return; to.push(JSON.stringify(sc)); sc = JSON.parse(from.pop()); sel = new Set(); save(); render(); };

// ---------- 表示 ----------
function render() {
  if (!sc) return;
  const wrap = $('#scWrap'), W = wrap.clientWidth - 2;
  sp = W < 600 ? 13 : 15;
  const keep = wrap.scrollTop, rows = [];
  o.bars.forEach((b, ci) => { // 1段に入るだけ並べる(小節が長い行は、1段に1つ)
    const need = Math.max(b.beats > 6 ? 48 : 23, minWidth(sc.bars[ci] || [], true, sc) + 2) * sp, row = rows[rows.length - 1];
    if (row && row.need + need <= W) { row.need += need; row.list.push({ ...b, ci }); } else rows.push({ need, list: [{ ...b, ci }] });
  });
  const flat = rows.flatMap((r, sys) => r.list.map((b, i) => ({ ...b, sys, head: !i, items: sc.bars[b.ci] || [], w: W / sp / r.list.length })));
  const drawn = engrave(flat, sc);
  let k = 0;
  wrap.textContent = '';
  systems = rows.map((r) => {
    let x = 0, body = '';
    const geo = [], ties = [], list = r.list.map((b) => {
      const f = flat[k], d = drawn[k++], pad = padOf(f.head, sc), R = f.w - pad - 0.9, at = (v) => pad + v * R;
      const n = totalBeats(f.items), diff = +(n - b.beats).toFixed(2), txt = !n || !diff ? '' : diff > 0 ? fmt(diff) + '拍 多い' : 'あと ' + fmt(-diff) + '拍';
      body += `<g transform="translate(${x} 0)">${d.svg}${b.chords.map((c) => `<text class="scc" x="${at(c.x).toFixed(2)}" y="-3.7">${esc(c.t)}</text>`).join('')}<text class="scl" x="${pad.toFixed(2)}" y="9.6">${esc(b.lyric)}</text>${txt ? `<text class="scb${diff > 0 ? ' over' : ''}" x="${(f.w - 0.5).toFixed(2)}" y="9.6">${txt}</text>` : ''}</g>`;
      d.geo.forEach((g) => geo.push({ ...g, ci: b.ci, x: g.x + x, sx: g.sx != null ? g.sx + x : undefined, pts: g.pts && g.pts.map(([a, c]) => [a + x, c]) }));
      d.ties.forEach((t) => ties.push({ id: t.id, pts: t.pts.map(([a, c]) => [a + x, c]) }));
      const out = { ...b, x0: x, x1: x + f.w, frac: (v) => Math.max(0, Math.min(0.99, (v - out.x0 - pad) / R)), R };
      x += f.w;
      return out;
    });
    const box = el('div');
    box.innerHTML = `<svg viewBox="0 ${TOP} ${(W / sp).toFixed(3)} ${TALL}" width="${W}" height="${TALL * sp}">${body}<g class="scink"></g></svg>`;
    const svg = box.firstChild;
    wrap.append(svg);
    return { svg, live: svg.querySelector('.scink'), geo, ties, list };
  });
  wrap.scrollTop = keep;
  systems.forEach((s) => s.svg.querySelectorAll('[data-id]').forEach((g) => g.classList.toggle('sel', sel.has(g.dataset.id))));
  if (ink.length && inkSys != null && systems[inkSys]) ink.forEach((p) => line(systems[inkSys].live, p));
  bars();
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
  const mine = [...new Set([...Object.values(sc.bars), ...o.recents].map((l) => (l.filter((it) => it.t === 'n').length > 1 ? rhythmOf(l) : '')).filter((r) => r && !RHYTHMS.includes(r)))].slice(0, 6);
  const key = mine.join('|') + '#' + armed;
  if ($('#scDrawer').dataset.key === key) return;
  $('#scDrawer').dataset.key = key;
  const keep = $('#scDrawer').scrollLeft;
  $('#scDrawer').replaceChildren(...[...mine, ...RHYTHMS].map((r, i) => {
    const b = el('button', (armed === r ? 'on' : '') + (i < mine.length ? ' mine' : '')), list = spread(parseRhythm(r, 1), 0, 4), w = minWidth(list, false, sc) + (list.length > 1 ? 1 : 0), d = engrave([{ items: list, w, head: false, sys: 0 }], { clef: 'G', bars: {} })[0];
    b.type = 'button'; b.dataset.r = r;
    b.setAttribute('aria-label', (i < mine.length ? 'この曲で書いたリズム ' : 'リズム ') + r); b.title = i < mine.length ? 'この曲で書いたリズム' : '';
    b.innerHTML = `<svg viewBox="0.3 -1.6 ${w.toFixed(2)} 5.4" height="34" width="${(w * 6.3).toFixed(0)}" aria-hidden="true">${d.svg}</svg>`;
    b.onclick = () => { flush(); armed = armed === r ? null : r; bars(); };
    return b;
  }));
  $('#scDrawer').scrollLeft = keep;
}
function setTool(t) { flush(); tool = t; armed = null; pasting = false; if (t !== 'sel') sel = new Set(); touchMode(); render(); }

// ---------- 書く ----------
function flush() { // 書きためた線を、音符にする
  clearTimeout(timer);
  if (!ink.length || !sc) return;
  const s = systems[inkSys], strokes = ink;
  ink = []; inkSys = null;
  commit(() => {
    const r = recognize(strokes, s.geo);
    const put = (it) => { const b = barAt(s, it.x); it.x = b.frac(it.x); items(b.ci).push(it); };
    r.add.forEach(put);
    r.mod.forEach((m, id) => { const h = find(id); if (h) Object.assign(h.it, m); });
    r.del.forEach((id) => { const h = find(id); sc.bars[h.ci] = items(h.ci).filter((it) => it !== h.it); });
    r.left.forEach((p) => put(inkItem(p)));
    if (r.left.length) o.toast('音符として読めない線は、手書きのまま残しました(「戻す」か「消しゴム」で消せます)');
  });
}
const inkItem = (p) => ({ t: 'i', id: newId(), x: p[0][0], q: p.map(([x, y]) => [+(x - p[0][0]).toFixed(2), +y.toFixed(2)]) });
function place(s, x, y) { // リズムの引き出しから、タップした所へ
  commit(() => { const b = barAt(s, x), str = Math.max(-7, Math.min(15, Math.round((4 - y) * 2))); items(b.ci).push(...spread(parseRhythm(armed, str), Math.max(0, b.frac(x)), b.beats)); });
}
function paste(s, x) {
  pasting = false;
  const b = barAt(s, x), dx = b.frac(x) - clip[0].it.x, ids = new Map();
  let lost = 0;
  const bmIds = new Map(), fresh = (m, k) => { if (!m.has(k)) m.set(k, newId()); return m.get(k); };
  const list = clip.map(({ off, it }) => ({ ci: b.ci + off, it: { ...clone(it), id: fresh(ids, it.id), x: off ? it.x : Math.min(0.99, it.x + dx) } }));
  commit(() => list.forEach(({ ci, it }) => {
    if (!o.bars[ci]) { lost++; return; }
    if (it.bm) it.bm = fresh(bmIds, it.bm);
    if (it.tie && it.tie !== '>') { if (ids.has(it.tie)) it.tie = ids.get(it.tie); else delete it.tie; }
    items(ci).push(it);
  }));
  sel = new Set(list.map((l) => l.it.id)); render();
  if (lost) o.toast('この行に入り切らない音符は、貼り付けていません');
}
const inside = (poly, [x, y]) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
const near = (g, [x, y], r) => (g.pts ? g.pts.some((q) => Math.hypot(q[0] - x, q[1] - y) < r) : g.it.t === 'r' ? Math.abs(g.x - x) < r && Math.abs(2 - y) < 1.6 : g.ys.some((v) => Math.hypot(g.x - x, v - y) < r) || (g.it.d > 1 && g.sx != null && Math.abs(g.sx - x) < r * 0.5 && y > Math.min(g.hi, g.tail) && y < Math.max(g.lo, g.tail)));
const mean = (g) => (g.pts ? g.pts[g.pts.length >> 1] : [g.x, g.ys.reduce((a, b) => a + b, 0) / g.ys.length]);
function erase(s, pt) {
  const hit = s.geo.filter((g) => near(g, pt, 0.8)).map((g) => g.id), tie = s.ties.filter((t) => t.pts.some((q) => Math.hypot(q[0] - pt[0], q[1] - pt[1]) < 0.7)).map((t) => t.id);
  if (!hit.length && !tie.length) return;
  Object.keys(sc.bars).forEach((ci) => { sc.bars[ci] = sc.bars[ci].filter((it) => !hit.includes(it.id)); if (!hit.length) sc.bars[ci].forEach((it) => { if (tie.includes(it.id)) delete it.tie; }); });
  render();
}
(() => {
  const wrap = $('#scWrap');
  const pos = (e, s) => { const r = systems[s].svg.getBoundingClientRect(); return [(e.clientX - r.left) / sp, (e.clientY - r.top) / sp + TOP]; };
  const start = (e) => {
    const svg = e.target.closest('svg'), s = systems.findIndex((q) => q.svg === svg);
    if (s < 0 || drag || (e.pointerType === 'mouse' && e.button)) return;
    if (e.pointerType === 'pen' && finger) setFinger(false);
    const read = e.pointerType === 'touch' && !finger && tool !== 'sel'; // 指はスクロールとタップだけ
    const pt = pos(e, s);
    drag = { id: e.pointerId, s, pts: [pt], tap: true, before: JSON.stringify(sc), read };
    if (read) return;
    e.preventDefault();
    try { wrap.setPointerCapture(e.pointerId); } catch {}
    clearTimeout(timer);
    if (tool === 'note' || tool === 'pen') { if (inkSys != null && inkSys !== s) { const t = drag; flush(); drag = { ...t, before: JSON.stringify(sc) }; } }
    if (tool === 'erase') { drag.mode = 'erase'; erase(systems[s], pt); } else if (tool === 'sel' && !pasting) {
      const g = systems[s].geo.filter((q) => near(q, pt, 1.2)).sort((a, b) => Math.abs(a.x - pt[0]) - Math.abs(b.x - pt[0]))[0];
      if (g) { if (!sel.has(g.id)) { sel = new Set([g.id]); render(); } drag.mode = 'move'; drag.base = selected().map(({ ci, it }) => ({ ci, it, x: it.x, s: it.s, p: it.p && clone(it.p), q: it.q && clone(it.q) })); } else drag.mode = 'lasso';
    }
  };
  const move = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag, list = e.getCoalescedEvents ? e.getCoalescedEvents() : [], pts = (list.length ? list : [e]).map((q) => pos(q, d.s));
    d.pts.push(...pts);
    const [x0, y0] = d.pts[0], [x, y] = d.pts[d.pts.length - 1];
    if (d.tap && Math.hypot(x - x0, y - y0) > 0.7) { d.tap = false; if (armed && !d.read) { armed = null; bars(); } }
    if (d.read) return;
    if (d.mode === 'erase') return pts.forEach((q) => erase(systems[d.s], q));
    if (d.mode === 'move') {
      if (d.tap) return;
      const step = Math.round((y0 - y) * 2), dx = Math.abs(x - x0) > 1.2 ? (x - x0) / barAt(systems[d.s], x0).R : 0; // 横は、はっきり動かしたときだけ
      if (step === d.step && dx === d.dx) return;
      d.step = step; d.dx = dx;
      d.base.forEach((b) => {
        const it = find(b.it.id).it;
        it.x = Math.max(0, Math.min(0.99, b.x + dx));
        if (b.p) it.p = b.p.map((p) => ({ ...p, s: Math.max(-7, Math.min(15, p.s + step)) }));
        if (b.s != null) it.s = b.s + step;
        if (b.q) it.q = b.q.map(([a, c]) => [a, c - step / 2]);
      });
      return render();
    }
    if (d.line) d.line.remove();
    if (!(armed && d.tap) && !pasting) d.line = line(systems[d.s].live, d.pts, d.mode === 'lasso' ? 'lasso' : '');
  };
  const end = (e, cancel) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag, s = systems[d.s], pt = d.pts[0];
    drag = null;
    if (cancel) { if (d.line) d.line.remove(); if (ink.length) timer = setTimeout(flush, WAIT); if (d.mode) done(d.before); return; }
    if (d.mode === 'erase' || d.mode === 'move') return done(d.before);
    if (d.tap && armed) return place(s, ...pt);
    if (pasting) { if (d.tap) paste(s, pt[0]); return; }
    if (d.read) return;
    if (d.mode === 'lasso') { sel = new Set(d.tap ? [] : s.geo.filter((g) => inside(d.pts, mean(g))).map((g) => g.id)); return render(); }
    if (tool === 'pen') return commit(() => { const it = inkItem(d.pts), b = barAt(s, it.x); it.x = b.frac(it.x); items(b.ci).push(it); });
    ink.push(d.pts); inkSys = d.s;
    if (!d.line) line(s.live, d.pts);
    timer = setTimeout(flush, WAIT);
  };
  wrap.addEventListener('pointerdown', start);
  wrap.addEventListener('pointermove', move);
  wrap.addEventListener('pointerup', (e) => end(e));
  wrap.addEventListener('pointercancel', (e) => end(e, true));
})();

// ---------- 選んだ音符を直す ----------
const each = (fn) => commit(() => selected().forEach(({ it, ci }) => fn(it, ci)));
const notesOnly = (fn) => each((it) => { if (it.t === 'n') fn(it); });
const EDIT = {
  copy: () => { const l = selected(); clip = l.map(({ ci, it }) => ({ off: ci - l[0].ci, it: clone(it) })); o.toast('コピーしました。「貼り付け」を押して、入れたい場所をタップしてください'); bars(); },
  del: () => { const ids = new Set(sel); sel = new Set(); commit(() => Object.keys(sc.bars).forEach((ci) => { sc.bars[ci] = sc.bars[ci].filter((it) => !ids.has(it.id)); })); },
  up: () => notesOnly((it) => it.p.forEach((p) => { p.s = Math.min(15, p.s + 1); })),
  down: () => notesOnly((it) => it.p.forEach((p) => { p.s = Math.max(-7, p.s - 1); })),
  dot: () => each((it) => { if (!beatsOf(it)) return; if (it.dot) delete it.dot; else it.dot = 1; }),
  tie: () => notesOnly((it) => { if (it.tie) delete it.tie; else it.tie = '>'; }),
  flip: () => { const h = selected().map((q) => q.it).filter((it) => it.t === 'n'); const now = new Map(systems.flatMap((s) => s.geo).map((g) => [g.id, g.up])); commit(() => h.forEach((it) => { const up = !now.get(it.id); Object.values(sc.bars).flat().forEach((q) => { if (q === it || (it.bm && q.bm === it.bm)) q.up = up; }); })); },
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
$('#scAlign').onclick = () => { flush(); commit(() => o.bars.forEach((b, ci) => { if (sc.bars[ci]) alignBar(sc.bars[ci], b.beats); })); };
$('#scClef').onchange = () => { flush(); commit(() => { sc.clef = $('#scClef').value; }); };
$('#scKey').onchange = () => { flush(); commit(() => { const v = $('#scKey').value; sc.sig = v !== 'x'; if (sc.sig) sc.f = +v; }); };
$('#scFinger').onchange = () => setFinger($('#scFinger').checked);
$('#scDone').onclick = () => $('#scoreDlg').close();
$('#scoreDlg').addEventListener('close', () => { flush(); stop(); const end = o && o.onClose; sc = null; if (end) end(); });
$('#scoreDlg').addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) back(redo, undo); else back(undo, redo); }
  if ((e.key === 'Delete' || e.key === 'Backspace') && sel.size) { e.preventDefault(); EDIT.del(); }
});
window.addEventListener('resize', () => { if (sc) render(); });

// ---------- 試聴 ----------
let actx = null;
function stop() { if (!playing) return; clearTimeout(playing.t); playing.marks.forEach(clearTimeout); playing.g.gain.setTargetAtTime(0, actx.currentTime, 0.02); playing = null; $('#scPlay').textContent = '▶ 聴く'; $('#scPlay').classList.remove('on'); document.querySelectorAll('#scWrap .now').forEach((g) => g.classList.remove('now')); }
function play() { // 選んだ音符があれば、その小節だけ
  const only = new Set(selected().map((q) => q.ci)), has = o.bars.map((b, ci) => ci).filter((ci) => (sc.bars[ci] || []).some(beatsOf));
  const run = only.size ? has.filter((ci) => only.has(ci)) : has;
  if (!run.length) return o.toast('まだ音符がありません');
  const cells = o.bars.map((b, ci) => ({ ci, beats: b.beats })).filter(({ ci }) => ci >= run[0] && ci <= run[run.length - 1]), { notes, beats } = playList(sc, cells);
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
    const mark = (on) => document.querySelectorAll(`#scWrap [data-id="${CSS.escape(n.id)}"]`).forEach((q) => q.classList.toggle('now', on));
    playing.marks.push(setTimeout(() => mark(true), (a - actx.currentTime) * 1000), setTimeout(() => mark(false), (z - actx.currentTime) * 1000));
  });
  playing.t = setTimeout(() => { const again = $('#scLoop').checked; stop(); if (again && sc) play(); }, (beats * sec + 0.02) * 1000);
}
$('#scPlay').onclick = () => { flush(); if (playing) stop(); else play(); };
