// 手書きの楽譜: 線を音符として読み取る・清書する・移調する・拍を数える(画面には触らない。操作は scoreedit.js)
// 長さの単位は、五線の間隔 = 1。y は、いちばん上の線が 0、いちばん下の線が 4(下向きが +)。
// 1行ぶんの楽譜 { id, si, li, anchor, clef: 'G'|'F', f: 調号(♯の数。♭は負), sig: 調号を出すか, tr: 書いたときの移調, bars: { 小節の番号: [item] } }
// item(x は小節の中の位置 0〜1):
//   音符   { t:'n', id, x, p:[{ s: 下の線から数えた段, a?: 臨時記号 -2〜2 }], d: 1|2|4|8|16, dot?, bm?: 連桁の組, tu?: 3連符, up?: 棒の向き, tie?: 相手の id | '>'(次の音符) }
//   休符   { t:'r', id, x, d, dot? }   書きかけの臨時記号 { t:'a', id, x, s, a }   手書きの線 { t:'i', id, x, q:[[x からのずれ, y]] }
import { GLYPHS } from './glyphs.js';

export const newId = () => 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const yOf = (s) => 4 - s / 2, sOf = (y) => Math.max(-7, Math.min(15, Math.round((4 - y) * 2)));
const isNote = (it) => it.t === 'n', isTimed = (it) => it.t === 'n' || it.t === 'r';
const byX = (a, b) => a.x - b.x;
export const beatsOf = (it) => (isTimed(it) ? (4 / it.d) * (it.dot ? 1.5 : 1) * (it.tu ? 2 / 3 : 1) : 0);
export const totalBeats = (items) => items.reduce((n, it) => n + beatsOf(it), 0);

// ---------- 音の高さ・調 ----------
const mod = (n, m) => ((n % m) + m) % m;
const SEMI = [0, 2, 4, 5, 7, 9, 11]; // C D E F G A B
const BASE = { G: 30, F: 18 };       // 下の線の音(オクターブ×7 + 音名)。ト音記号は E4、ヘ音記号は G2
export const sigAlter = (f, letter) => (f > 0 ? (mod(letter * 2 + 1, 7) < f ? 1 : 0) : (mod(5 - letter * 2, 7) < -f ? -1 : 0));
// 調の名前(Bb・F#m など) → ♯の数(♭は負)。読めないときは null
export function fifthsOf(key) {
  const m = String(key || '').match(/^([A-G])([#♯b♭]?)(m(?!aj))?/);
  if (!m) return null;
  const f = { F: -1, C: 0, G: 1, D: 2, A: 3, E: 4, B: 5 }[m[1]] + (m[2] ? (/[#♯]/.test(m[2]) ? 7 : -7) : 0) - (m[3] ? 3 : 0);
  return f > 7 ? f - 12 : f < -7 ? f + 12 : f;
}
// 小節の中の、実際の高さ(臨時記号は、同じ小節の同じ段に、あとまで効く)。[[音符, 音, 変化]] を順に返す
function sounding(items, clef, f) {
  const seen = {}, out = [];
  [...items].sort(byX).filter(isNote).forEach((it) => it.p.forEach((p) => {
    if (p.a != null) seen[p.s] = p.a;
    out.push([it, p, seen[p.s] ?? sigAlter(f, mod(BASE[clef] + p.s, 7))]);
  }));
  return out;
}
const midiOf = (di, alt) => 12 * (Math.floor(di / 7) + 1) + SEMI[mod(di, 7)] + alt;
// n 半音、移調した楽譜を返す(元は変えない)。音は、調の中での役割を保って書き直す
export function transposeScore(sc, n, pref = 'auto') {
  if (!n) return sc;
  const k = mod(n, 12) > 6 ? mod(n, 12) - 12 : mod(n, 12); // 近い方へ動かす
  const f0 = sc.f || 0;
  let f1 = mod(f0 + 7 * k + 6, 12) - 6;
  if (pref === 'sharp' && f1 < -4) f1 += 12; else if (pref === 'flat' && f1 > 4) f1 -= 12; else if (f1 === -6 && pref !== 'flat' && k > 0) f1 = 6;
  const want = mod((f1 - f0) * 4, 7);
  let D = want;
  [want - 14, want - 7, want + 7].forEach((d) => { if (Math.abs(d - (k * 7) / 12) < Math.abs(D - (k * 7) / 12)) D = d; });
  const base = BASE[sc.clef] ?? 30, bars = {};
  Object.entries(sc.bars).forEach(([ci, items]) => {
    const copy = items.map((it) => ({ ...it, p: it.p && it.p.map((p) => ({ ...p })) }));
    const real = sounding(copy, sc.clef, sc.sig ? f0 : 0), seen = {};
    real.forEach(([, p, alt]) => {
      const di0 = base + p.s;
      let di = di0 + D;
      let a = alt - sigAlter(f0, mod(di0, 7)) + sigAlter(f1, mod(di, 7));
      if (Math.abs(a) > 2) { const midi = midiOf(di, a); di += Math.sign(a); a = midi - midiOf(di, 0); }
      p.s = di - base;
      if ((seen[p.s] ?? (sc.sig ? sigAlter(f1, mod(di, 7)) : 0)) === a) delete p.a; else { p.a = a; seen[p.s] = a; }
    });
    copy.forEach((it) => { if (it.t === 'a') it.s += D; if (it.t === 'i') it.q = it.q.map(([x, y]) => [x, +(y - D / 2).toFixed(2)]); }); // 音符として読めなかった手書きの線も、同じだけ動かす
    bars[ci] = copy;
  });
  return { ...sc, f: f1, bars };
}
// 再生用: [{ at: 始まりの拍, len: 拍, midi: [], id }] と、全体の拍数。同じ高さのタイは、1つの長い音にする
export function playList(sc, cells) { // cells: [{ ci, beats }] 弾く小節の順
  const out = [], order = [];
  let at = 0;
  cells.forEach(({ ci, beats }) => {
    const items = [...(sc.bars[ci] || [])].sort(byX), alt = new Map(sounding(items, sc.clef, sc.sig ? sc.f : 0).map(([, p, a]) => [p, a]));
    let t = 0;
    items.filter(isTimed).forEach((it) => {
      const len = beatsOf(it);
      if (isNote(it)) { const ev = { at: at + t, len, id: it.id, midi: it.p.map((p) => midiOf((BASE[sc.clef] ?? 30) + p.s, alt.get(p))), tie: it.tie }; out.push(ev); order.push(ev); }
      t += len;
    });
    at += Math.max(beats, t);
  });
  order.forEach((ev, i) => {
    const nx = order[i + 1];
    if (!nx || !ev.tie || (ev.tie !== '>' && ev.tie !== nx.id) || ev.midi.join() !== nx.midi.join()) return;
    const head = ev.into || ev;
    head.len = nx.at + nx.len - head.at; nx.into = head;
  });
  return { notes: out.filter((e) => !e.into), beats: at };
}

// ---------- 音符の間隔・リズム ----------
export function alignBar(items, beats) { // 拍の長さどおりの位置に並べ直す
  const list = [...items].sort(byX), span = Math.max(beats, totalBeats(items)) || 1;
  let t = 0;
  list.filter(isTimed).forEach((it) => { it.x = t / span; t += beatsOf(it); });
}
// リズムの書き方: 数字は音符の長さ、r は休符、. は付点、( )は連桁、(…)3 は3連符
export const RHYTHMS = ['1', '2', '2.', '4', '4.', '8', '16', 'r1', 'r2', 'r4', 'r8', 'r16', '(8 8)', '(8 8 8 8)', '(16 16 16 16)', '(8 16 16)', '(16 16 8)', '(8. 16)', '8 4 8', '4. 8', '(8 8 8)3', 'r8 8 (8 8)'];
export function parseRhythm(str, s = 4) {
  const out = [];
  for (const m of str.matchAll(/\(([^)]*)\)(3?)|\S+/g)) {
    const bm = m[1] ? newId() : null;
    (m[1] ? m[1].split(' ') : [m[0]]).forEach((tok) => {
      const it = { t: tok[0] === 'r' ? 'r' : 'n', id: newId(), x: 0, d: parseInt(tok.replace('r', ''), 10) };
      if (tok.endsWith('.')) it.dot = 1;
      if (it.t === 'n') it.p = [{ s }];
      if (bm) it.bm = bm;
      if (m[2]) it.tu = 3;
      out.push(it);
    });
  }
  return out;
}
export function rhythmOf(items) { // 小節 → 上の書き方(「さっき書いたリズム」を、引き出しに出すため)
  const list = [...items].sort(byX).filter(isTimed), out = [];
  for (let i = 0; i < list.length;) {
    let j = i + 1;
    while (list[i].bm && j < list.length && list[j].bm === list[i].bm) j++;
    const toks = list.slice(i, j).map((it) => (it.t === 'r' ? 'r' : '') + it.d + (it.dot ? '.' : ''));
    out.push(toks.length > 1 ? '(' + toks.join(' ') + ')' + (list[i].tu ? '3' : '') : toks[0]);
    i = j;
  }
  return out.join(' ');
}
export function spread(items, x0, beats) { // x0 から、拍の長さどおりに並べる(入り切らなければ、詰める)
  const k = Math.min(1 / beats, Math.max(0.05, 0.99 - x0) / (totalBeats(items) || 1));
  let t = 0;
  items.forEach((it) => { it.x = x0 + t * k; t += beatsOf(it); });
  return items;
}

// ---------- 清書(SVG) ----------
const n2 = (v) => +(+v || 0).toFixed(2);
const gl = (name, x, y, k = 1) => `<path d="${GLYPHS[name]}" transform="translate(${n2(x)} ${n2(y)}) scale(${n2(k) === 1 ? 0.129 : n2(0.129 * k)})"/>`;
const ln = (x1, y1, x2, y2, w) => `<path d="M${n2(x1)} ${n2(y1)}L${n2(x2)} ${n2(y2)}" stroke="currentColor" stroke-width="${w}" fill="none"/>`;
const safe = (id) => String(id).replace(/[^\w-]/g, '');
const PADR = 0.9, HEAD = 0.62;
export const padOf = (head, sc) => (head ? 3.7 + (sc.sig ? Math.abs(sc.f || 0) * 0.95 : 0) + 0.9 : 1.2);
const gapBefore = (it, prev) => (prev ? 1.55 + (prev.dot ? 0.5 : 0) + (prev.d === 8 && !prev.bm && prev.t === 'n' ? 0.3 : 0) : 0) + (it.p && it.p.some((p) => p.a != null) ? (prev ? 0.95 : 1.5) : 0);
export function minWidth(items, head, sc) { // 音符が重ならずに入る、小節の幅
  const list = [...items].sort(byX).filter(isTimed);
  return padOf(head, sc) + PADR + 0.6 + list.reduce((w, it, i) => w + gapBefore(it, list[i - 1]), 0);
}
// bars: [{ items, w: 幅, head: 音部記号を付けるか, sys: 何段目か }] → 小節ごとの { svg, geo, ties, top, bottom }(座標は、小節の左端から)
export function engrave(bars, sc) {
  const all = []; // 行全体の音符の順(タイの相手を探す)
  const res = bars.map((bar, bi) => {
    const padL = padOf(bar.head, sc), R = Math.max(1, bar.w - padL - PADR), items = [...bar.items].sort(byX), geo = [];
    const timed = items.filter(isTimed), xs = new Map(items.map((it) => [it, padL + it.x * R]));
    timed.forEach((it, i) => { const g = gapBefore(it, timed[i - 1]); xs.set(it, Math.max(xs.get(it), i ? xs.get(timed[i - 1]) + g : padL - 0.4 + g)); });
    for (let i = timed.length - 1, lim = bar.w - PADR; i >= 0; i--) { xs.set(timed[i], Math.min(xs.get(timed[i]), lim)); lim = xs.get(timed[i]) - gapBefore(timed[i], timed[i - 1]); }
    // 連桁の組(となり合う、8分より短い音符)
    const groups = [];
    timed.forEach((it, i) => { const last = groups[groups.length - 1]; if (isNote(it) && it.bm && it.d >= 8 && last && last.bm === it.bm && last.end === i - 1) { last.list.push(it); last.end = i; } else groups.push({ bm: isNote(it) && it.d >= 8 ? it.bm : null, list: [it], end: i }); });
    const parts = [];
    let top = -0.6, bottom = 4.6;
    const see = (a, b) => { top = Math.min(top, a); bottom = Math.max(bottom, b); };
    groups.forEach((gr) => {
      const notes = gr.list.filter(isNote), mean = notes.reduce((s, it) => s + it.p.reduce((q, p) => q + p.s, 0) / it.p.length, 0) / (notes.length || 1);
      const chosen = notes.find((it) => it.up != null), up = chosen ? !!chosen.up : mean < 4;
      const gs = gr.list.map((it) => {
        const x = xs.get(it), g = { id: it.id, it, bi, x, ys: isNote(it) ? it.p.map((p) => yOf(p.s)) : [2] };
        if (isNote(it)) {
          const hi = Math.min(...g.ys), lo = Math.max(...g.ys);
          Object.assign(g, { up, hi, lo, sx: x + (up ? HEAD - 0.06 : 0.06 - HEAD), from: up ? lo : hi, tail: up ? Math.min(hi - 3.3, 2) : Math.max(lo + 3.3, 2) });
          all.push(g);
        }
        geo.push(g);
        return g;
      });
      let beam = '';
      if (gs.length > 1) {
        const a = gs[0], z = gs[gs.length - 1], sgn = up ? -1 : 1, dy = Math.max(-1.2, Math.min(1.2, (z.tail - a.tail) * 0.6)), at = (x) => ((x - a.sx) / (z.sx - a.sx || 1)) * dy;
        const need = Math.max(...gs.map((g) => sgn * (g.tail - at(g.sx)) - (g === a || g === z ? 0 : 0.6))); // いちばん遠い棒に合わせる
        gs.forEach((g) => { g.tail = sgn * need + at(g.sx); });
        const bar1 = (g1, g2, lv, x1 = g1.sx, x2 = g2.sx) => { const o = -sgn * lv * 0.72, o2 = o - sgn * 0.48, y1 = sgn * need + at(x1), y2 = sgn * need + at(x2); return `<path d="M${n2(x1 - 0.06)} ${n2(y1 + o)}L${n2(x2 + 0.06)} ${n2(y2 + o)}L${n2(x2 + 0.06)} ${n2(y2 + o2)}L${n2(x1 - 0.06)} ${n2(y1 + o2)}Z"/>`; };
        beam += bar1(a, z, 0);
        gs.forEach((g, i) => {
          if (g.it.d < 16) return;
          const nx = gs[i + 1], pv = gs[i - 1];
          if (nx && nx.it.d >= 16) beam += bar1(g, nx, 1);
          else if (!(pv && pv.it.d >= 16)) beam += pv ? bar1(g, g, 1, g.sx - 0.9, g.sx) : bar1(g, g, 1, g.sx, g.sx + 0.9);
        });
      }
      if (gs[0].it.tu && gs.length > 1) { const x = (gs[0].x + gs[gs.length - 1].x) / 2, y = up ? Math.min(...gs.map((g) => g.tail)) - 0.5 : Math.max(...gs.map((g) => g.tail)) + 1.5; beam += `<text x="${n2(x)}" y="${n2(y)}" font-size="1.5" font-style="italic" font-weight="700" text-anchor="middle">3</text>`; see(y - 1.2, y + 0.2); }
      gs.forEach((g) => {
        const { it, x } = g;
        let s = '';
        if (it.t === 'r') {
          s = gl('r' + it.d, x - (it.d === 1 || it.d === 2 ? 0.72 : it.d === 16 ? 0.62 : 0.5), it.d === 1 ? 1 : 2, 1);
          if (it.dot) s += `<circle cx="${n2(x + 1.1)}" cy="1.5" r=".2"/>`;
        } else {
          for (let y = -1; y >= g.hi - 0.01; y--) s += ln(x - 1, y, x + 1, y, 0.12);
          for (let y = 5; y <= g.lo + 0.01; y++) s += ln(x - 1, y, x + 1, y, 0.12);
          let near = null;
          [...it.p].sort((a, b) => a.s - b.s).forEach((p) => {
            const y = yOf(p.s), off = near != null && p.s - near === 1 ? (g.up ? 1.15 : -1.15) : 0; // となりの段の和音は、横にずらす
            near = off ? null : p.s;
            const hx = x + off, rot = `transform="rotate(-20 ${n2(hx)} ${n2(y)})"`;
            s += it.d === 1 ? `<path fill-rule="evenodd" d="M${n2(hx - 0.82)} ${n2(y)}a.82 .5 0 1 0 1.64 0a.82 .5 0 1 0 -1.64 0ZM${n2(hx - 0.36)} ${n2(y - 0.05)}a.36 .4 0 1 0 .72 .1a.36 .4 0 1 0 -.72 -.1Z"/>`
              : it.d === 2 ? `<ellipse cx="${n2(hx)}" cy="${n2(y)}" rx=".56" ry=".36" fill="none" stroke="currentColor" stroke-width=".2" ${rot}/>`
                : `<ellipse cx="${n2(hx)}" cy="${n2(y)}" rx=".66" ry=".45" ${rot}/>`;
            if (p.a != null) s += gl('a' + p.a, x - (Math.abs(p.a) === 2 ? 2.1 : 1.75), y, 0.9);
            if (it.dot) s += `<circle cx="${n2(x + 1.15 + Math.max(0, off))}" cy="${n2(p.s % 2 ? y : y - 0.5)}" r=".2"/>`;
          });
          if (it.d > 1) s += ln(g.sx, g.from, g.sx, g.tail, 0.13);
          if (it.d >= 8 && gs.length === 1) s += gl('f' + (g.up ? 'u' : 'd') + it.d, g.sx, g.tail, 0.9);
          see(Math.min(g.hi - 0.6, it.d > 1 ? g.tail : 9), Math.max(g.lo + 0.6, it.d > 1 ? g.tail : 0));
        }
        parts.push(`<g data-id="${safe(it.id)}">${s}</g>`);
      });
      parts.push(beam);
    });
    items.forEach((it) => {
      if (it.t === 'a') { const x = xs.get(it); geo.push({ id: it.id, it, bi, x, ys: [yOf(it.s)] }); parts.push(`<g data-id="${safe(it.id)}">${gl('a' + it.a, x - 0.4, yOf(it.s), 0.9)}</g>`); }
      if (it.t === 'i') {
        const x = xs.get(it), pts = it.q.map(([a, b]) => [x + +a, +b]);
        geo.push({ id: it.id, it, bi, x, ys: [], pts });
        see(Math.min(...pts.map((q) => q[1])) - 0.1, Math.max(...pts.map((q) => q[1])) + 0.1);
        parts.push(`<g data-id="${safe(it.id)}"><path d="M${pts.map((q) => n2(q[0]) + ' ' + n2(q[1])).join('L')}${pts.length < 2 ? 'h.01' : ''}" fill="none" stroke="currentColor" stroke-width=".2" stroke-linecap="round" stroke-linejoin="round"/></g>`);
      }
    });
    let staff = '';
    for (let y = 0; y < 5; y++) staff += ln(0, y, bar.w, y, 0.08);
    staff = `<g class="stl">${staff}${ln(bar.w - 0.06, 0, bar.w - 0.06, 4, 0.13)}</g>`;
    if (bar.head) {
      const f = sc.sig ? sc.f || 0 : 0, order = f > 0 ? [8, 5, 9, 6, 3, 7, 4] : [4, 7, 3, 6, 2, 5, 1], low = sc.clef === 'F' ? 2 : 0;
      staff += sc.clef === 'F' ? gl('F', 0.5, 1) : gl('G', 0.5, 3);
      for (let i = 0; i < Math.abs(f); i++) staff += gl(f > 0 ? 'a1' : 'a-1', 3.5 + i * 0.95, yOf(order[i] - low), 0.9);
      see(-1.9, 5.7);
    }
    return { svg: staff + parts.join(''), geo, ties: [], top, bottom };
  });
  // タイ・スラー(小節や段をまたぐときは、段の端で切って、続きを描く)
  const off = []; bars.reduce((x, b, i) => { off[i] = i && b.sys === bars[i - 1].sys ? x : 0; return off[i] + b.w; }, 0);
  all.forEach((a, i) => {
    if (!a.it.tie) return;
    const j = a.it.tie === '>' ? i + 1 : all.findIndex((g) => g.id === a.it.tie), z = all[j];
    if (j >= 0 && z && j <= i) return;
    const sgn = a.up ? 1 : -1, mid = z ? all.slice(i, j + 1) : [a];
    const edge = (g) => (sgn > 0 ? Math.max(g.lo, g.up || g.it.d === 1 ? g.lo : j - i > 1 ? g.tail : g.lo) : Math.min(g.hi, g.up && j - i > 1 ? g.tail : g.hi)) + sgn * 0.7;
    const arc = (bi, x1, y1, x2, y2) => {
      const h = Math.min(2.4, 0.7 + Math.abs(x2 - x1) * 0.12), far = mid.reduce((m, g) => (sgn > 0 ? Math.max(m, edge(g)) : Math.min(m, edge(g))), (y1 + y2) / 2), cy = far + sgn * h, cx = (x1 + x2) / 2;
      res[bi].svg += `<path class="tie" d="M${n2(x1)} ${n2(y1)}Q${n2(cx)} ${n2(cy + sgn * 0.14)} ${n2(x2)} ${n2(y2)}Q${n2(cx)} ${n2(cy - sgn * 0.2)} ${n2(x1)} ${n2(y1)}Z"/>`;
      res[bi].ties.push({ id: a.id, pts: [0, 0.2, 0.4, 0.5, 0.6, 0.8, 1].map((t) => [(1 - t) ** 2 * x1 + 2 * t * (1 - t) * cx + t * t * x2, (1 - t) ** 2 * y1 + 2 * t * (1 - t) * cy + t * t * y2]) });
      const q = (y1 + y2) / 4 + cy / 2; res[bi].top = Math.min(res[bi].top, q - 0.2); res[bi].bottom = Math.max(res[bi].bottom, q + 0.2);
    };
    const xa = a.x + 0.35, ya = edge(a);
    if (z && bars[z.bi].sys === bars[a.bi].sys) return arc(a.bi, xa, ya, off[z.bi] - off[a.bi] + z.x - 0.35, edge(z));
    arc(a.bi, xa, ya, a.x + (z ? Math.max(1.5, rowEnd(a.bi) - a.x) : 2.2), ya);
    if (z) arc(z.bi, Math.max(0.2, z.x - 2.2), edge(z), z.x - 0.35, edge(z));
  });
  function rowEnd(bi) { let w = bars[bi].w; for (let k = bi + 1; k < bars.length && bars[k].sys === bars[bi].sys; k++) w += bars[k].w; return w; }
  return res;
}

// ---------- 手書きの読み取り ----------
// 線を「縦の棒」と「残り」に分け、残りを 符頭・連桁・旗・タイ・付点・休符・臨時記号 に割り当てる(学習データは使わない、形の規則だけ)
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const plen = (p) => p.reduce((n, q, i) => n + (i ? dist(q, p[i - 1]) : 0), 0);
const bbox = (p) => { const xs = p.map((q) => q[0]), ys = p.map((q) => q[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys); return { x0, x1, y0, y1, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 }; };
function resample(pts, step = 0.12) {
  const out = [pts[0]];
  for (let i = 1, last = pts[0]; i < pts.length; i++) {
    let d = dist(last, pts[i]);
    while (d >= step) { const t = step / d; last = [last[0] + (pts[i][0] - last[0]) * t, last[1] + (pts[i][1] - last[1]) * t]; out.push(last); d = dist(last, pts[i]); }
  }
  if (dist(out[out.length - 1], pts[pts.length - 1]) > 0.03) out.push(pts[pts.length - 1]);
  return out;
}
function corners(pts, eps) { // 折れ線の角の番号(Douglas–Peucker)
  const keep = new Set([0, pts.length - 1]), go = (a, b) => {
    const [ax, ay] = pts[a], [bx, by] = pts[b], L = Math.hypot(bx - ax, by - ay);
    let m = 0, k = -1;
    for (let i = a + 1; i < b; i++) { const d = L < 0.05 ? dist(pts[i], pts[a]) : Math.abs((bx - ax) * (pts[i][1] - ay) - (by - ay) * (pts[i][0] - ax)) / L; if (d > m) { m = d; k = i; } }
    if (m > eps) { keep.add(k); go(a, k); go(k, b); }
  };
  go(0, pts.length - 1);
  return [...keep].sort((a, b) => a - b);
}
const polyArea = (p) => Math.abs(p.reduce((s, q, i) => { const r = p[(i + 1) % p.length]; return s + q[0] * r[1] - r[0] * q[1]; }, 0)) / 2;
const isLoop = (p) => { const b = bbox(p), L = plen(p); return b.w > 0.45 && b.h > 0.35 && dist(p[0], p[p.length - 1]) < 0.45 * (b.w + b.h) && polyArea(p) > 0.42 * b.w * b.h && L < 2.3 * (b.w + b.h); }; // 塗りつぶしは、線がもっと長い
function readRest(pts) { // 1画で書いた、4分・8分休符
  const b = bbox(pts);
  if (b.h < 1.2 || b.h > 5 || b.w < 0.4 || b.w > 2.6) return 0;
  const v = corners(pts, 0.16).map((i) => pts[i]), net = v[v.length - 1][1] - v[0][1], total = v.reduce((n, q, i) => n + (i ? Math.abs(q[1] - v[i - 1][1]) : 0), 0);
  let turns = 0, dir = 0, ext = v[0][0];
  v.slice(1).forEach(([x]) => { if (!dir) { if (Math.abs(x - ext) > 0.3) { dir = Math.sign(x - ext); ext = x; } } else if ((x - ext) * dir > 0) ext = x; else if (Math.abs(x - ext) > 0.3) { turns++; dir = -dir; ext = x; } });
  if (turns >= 2 && b.h >= 1.8 && net > 0.66 * total && b.w <= 0.8 * b.h) return 4;
  const k = pts.reduce((m, q, i) => (q[0] >= pts[m][0] ? i : m), 0), c = pts[k], a = pts[0], z = pts[pts.length - 1]; // 「7」の形: 右へ行って、角から左下へ
  const first = bbox(pts.slice(0, k + 1));
  if (k > 2 && c[0] - a[0] > 0.4 && a[1] <= c[1] + 0.9 && a[1] >= c[1] - 0.45 && first.h < 1 && z[1] - c[1] > 1.1 && c[0] - z[0] > -0.1 && c[0] - z[0] < 1.3 * (z[1] - c[1]) && z[1] === b.y1 && !isLoop(pts.slice(0, k + 1))) return 8;
  return 0;
}
// strokes: [[[x, y], …], …]  geo: いまある音符など({ id, it, x, ys, sx, tail, up, hi, lo })。座標は、同じ段の中の位置。
// 戻り値 { add: [item(x は座標のまま)], mod: Map(id → 変える項目), del: [id], left: [読めなかった線] }
export function recognize(strokes, geo = []) {
  const add = [], mod = new Map(), del = [], left = [], stems = [], pieces = [], accs = [], dots = [];
  strokes = strokes.filter((p) => p.length).map((p) => resample(p));
  const old = geo.filter((g) => g.it.t === 'n').map((g) => ({ ref: g, x: g.x, ys: [...g.ys], d: g.it.d, sx: g.sx, tail: g.tail, up: g.up, hi: g.hi, lo: g.lo, n: 0, bm: g.it.bm }));
  // ♯: 2本の縦線と、それをまたぐ2本の横線
  const info = strokes.map((p) => ({ p, b: bbox(p) })), used = new Set();
  const vs = info.filter(({ b }) => b.h > 1.1 && b.h < 4 && b.w < 0.45 * b.h), hs = info.filter(({ b }) => b.w > 0.55 && b.w < 2.4 && b.h < 0.6 * b.w + 0.25);
  vs.forEach((v1, i) => vs.slice(i + 1).forEach((v2) => {
    if (used.has(v1) || used.has(v2)) return;
    const [l, r] = v1.b.cx < v2.b.cx ? [v1, v2] : [v2, v1], dx = r.b.cx - l.b.cx;
    if (dx < 0.2 || dx > 1.3 || Math.min(l.b.y1, r.b.y1) - Math.max(l.b.y0, r.b.y0) < 0.6 * Math.max(l.b.h, r.b.h)) return;
    const h = hs.filter((q) => !used.has(q) && q.b.x0 < l.b.cx - 0.05 && q.b.x1 > r.b.cx + 0.05 && q.b.cy > Math.min(l.b.y0, r.b.y0) + 0.15 && q.b.cy < Math.max(l.b.y1, r.b.y1) - 0.15);
    if (h.length < 2) return;
    [l, r, ...h].forEach((q) => used.add(q));
    accs.push({ a: 1, x: (l.b.cx + r.b.cx) / 2, y: h.reduce((s, q) => s + q.b.cy, 0) / h.length });
  }));
  info.forEach((q, si) => {
    if (used.has(q)) return;
    const { p, b } = q;
    if (Math.hypot(b.w, b.h) < 0.5) { dots.push({ x: b.cx, y: b.cy, p }); return; }
    const rest = readRest(p);
    if (rest) { add.push({ t: 'r', id: newId(), x: b.cx, d: rest }); return; }
    // 縦の棒を抜き出す
    const v = corners(p, 0.2), runs = [];
    for (let i = 1; i < v.length; i++) {
      const [x0, y0] = p[v[i - 1]], [x1, y1] = p[v[i]], dy = y1 - y0;
      if (Math.abs(dy) < 0.25 || Math.abs(x1 - x0) > 0.5 * Math.abs(dy)) continue;
      const last = runs[runs.length - 1];
      if (last && last.b === v[i - 1] && Math.sign(dy) === last.dir) last.b = v[i]; else runs.push({ a: v[i - 1], b: v[i], dir: Math.sign(dy) });
    }
    const mine = runs.filter((r) => { const [x0, y0] = p[r.a], [x1, y1] = p[r.b]; return Math.abs(y1 - y0) >= 1.6 && Math.abs(x1 - x0) <= 0.45 * Math.abs(y1 - y0); })
      .map((r) => ({ si, a: r.a, b: r.b, dir: r.dir, sx: (p[r.a][0] + p[r.b][0]) / 2, xt: r.dir > 0 ? p[r.a][0] : p[r.b][0], xb: r.dir > 0 ? p[r.b][0] : p[r.a][0], top: Math.min(p[r.a][1], p[r.b][1]), bot: Math.max(p[r.a][1], p[r.b][1]), att: [] }));
    let from = 0, prev = null;
    [...mine, null].forEach((s) => {
      const seg = p.slice(from, (s ? s.a : p.length - 1) + 1);
      if (seg.length > 1 && plen(seg) >= 0.4) pieces.push({ p: seg, b: bbox(seg), si, prev, next: s });
      if (!s) return;
      if (prev && Math.abs(prev.sx - s.sx) < 0.35) { prev.top = Math.min(prev.top, s.top); prev.bot = Math.max(prev.bot, s.bot); from = s.b; return; } // なぞり返した棒
      stems.push(s); prev = s; from = s.b;
    });
  });
  const near = (s, pc) => { const at = (y) => s.xt + ((s.xb - s.xt) * (Math.max(s.top, Math.min(s.bot, y)) - s.top)) / (s.bot - s.top || 1); return pc.p.reduce((m, [x, y]) => Math.min(m, Math.hypot(x - at(y), Math.max(0, s.top - y, y - s.bot))), 9); };
  const small = (pc) => pc.b.w <= 2.1 && pc.b.h <= 1.7;
  dots.forEach((d) => pieces.push({ p: d.p, b: bbox(d.p), dot: d }));
  // 符頭・旗を、いちばん近い棒に付ける
  pieces.filter((pc) => !(pc.prev && pc.next) && pc.b.w <= 2.4 && pc.b.h <= 3.2).forEach((pc) => {
    if (pc.b.w >= 1 && stems.filter((s) => s.sx > pc.b.x0 - 0.4 && s.sx < pc.b.x1 + 0.4).length > 1) return; // 2本にかかる線は、連桁
    if (pc.prev && pc.prev.si === pc.si && stems.some((s) => s.si === pc.si && s.b <= pc.prev.a && pc.prev.sx - s.sx < 1.4)) return; // 旗が、棒の方へ戻ってきた所
    let best = null, bd = pc.dot ? 0.45 : 0.95;
    stems.forEach((s) => { const d = near(s, pc) + (pc.prev === s || pc.next === s ? -0.5 : 0); if (d < bd) { bd = d; best = s; } });
    if (!best) return;
    const t = (pc.b.cy - best.top) / (best.bot - best.top);
    best.att.push({ pc, end: t < 0.42 ? 'top' : t > 0.58 ? 'bot' : 'mid' });
    pc.stem = best;
  });
  // ♭: 棒を下ろして、そのまま右下に小さな輪
  for (const s of [...stems]) {
    const a = s.att[0];
    if (s.att.length !== 1 || a.end !== 'bot' || a.pc.prev !== s || s.dir < 0 || a.pc.b.cx < s.xb || a.pc.b.w > 1.5 || a.pc.b.h > 2 || a.pc.b.y1 > s.bot + 0.6) continue;
    if (Math.abs(a.pc.p[a.pc.p.length - 1][0] - s.xb) > 0.6 || polyArea(a.pc.p) < 0.35 * a.pc.b.w * a.pc.b.h) continue;
    accs.push({ a: -1, x: s.sx + 0.4, y: a.pc.b.cy });
    a.pc.done = true; stems.splice(stems.indexOf(s), 1);
  }
  const headEnd = (s) => {
    const T = s.att.filter((a) => a.end === 'top' && small(a.pc)), B = s.att.filter((a) => a.end === 'bot' && small(a.pc));
    if (T.length && B.length) return B.some((a) => a.pc.b.cx < s.sx + 0.1) && !T.some((a) => a.pc.b.cx < s.sx - 0.1) ? 'bot' : 'top';
    return T.length ? 'top' : B.length ? 'bot' : null;
  };
  // 書いてあった符頭に、あとから棒を足したとき
  stems.forEach((s) => { s.head = headEnd(s);
    if (s.att.every((a) => a.pc.si !== s.si) && stems.some((q) => q.si === s.si && q.b <= s.a && s.sx - q.sx < 1.4 && q.att.length)) s.head = null; // 棒の先から、すぐ折り返した線は、旗
    if (!s.head) s.old = old.find((o) => Math.abs(o.x - s.sx) < 1.2 && o.lo > s.top - 0.9 && o.hi < s.bot + 0.9); });
  // 符頭のない棒のうち、ほかの棒の先から出ているものは、旗
  for (const s of [...stems]) {
    if (s.head || s.old) continue;
    const p = strokes[info.findIndex((q, i) => i === s.si)], hosts = [...stems.filter((q) => q !== s && (q.head || q.old) && (q.si !== s.si || q.b <= s.a)).map((q) => ({ q, x: q.head === 'bot' ? q.xt : q.xb, y: q.head === 'bot' ? q.top : q.bot })), ...old.filter((o) => o.d >= 4 && o.sx != null).map((o) => ({ q: o, x: o.sx, y: o.tail }))];
    const h = hosts.find((c) => s.sx - c.x < 2.4 && s.sx - c.x > -0.3 && p.some((pt) => dist(pt, [c.x, c.y]) < 0.85));
    if (!h) continue;
    h.q.flag = (h.q.flag || 0) + 1;
    stems.splice(stems.indexOf(s), 1);
    pieces.forEach((pc) => { if (pc.si === s.si && (pc.prev === s || pc.next === s)) pc.done = true; });
  }
  // 棒 → 音符
  const notes = [...old];
  stems.forEach((s) => {
    const o = s.old;
    if (o) { o.up = Math.abs(o.lo - s.bot) < Math.abs(o.hi - s.top); o.sx = s.sx; o.tail = o.up ? s.top : s.bot; o.touched = true; if (o.d === 1) o.d = 2; o.flag = (o.flag || 0) + (s.flag || 0) + s.att.length; s.att.forEach((a) => { a.pc.done = true; }); s.note = o; return; }
    const n = { new: true, sx: s.sx, ys: [], xs: [], n: 0, flag: s.flag || 0, s };
    const set = (end) => { n.up = end === 'bot'; n.tail = n.up ? s.top : s.bot; n.tx = n.up ? s.xt : s.xb; };
    if (s.head) {
      set(s.head);
      s.att.forEach((a) => {
        a.pc.done = true;
        if ((a.end === s.head || a.end === 'mid') && small(a.pc)) { const y = a.pc.b.cy; if (!n.ys.some((q) => Math.abs(q - y) < 0.4)) { n.ys.push(y); n.xs.push(a.pc.b.cx); } if (isLoop(a.pc.p)) n.hollow = true; } else n.flag++;
      });
    }
    n.set = set; s.note = n; notes.push(n);
  });
  const join = (list) => { // 同じ連桁の組にする
    const has = list.map((n) => n.bm).filter(Boolean), id = has[0] || newId();
    notes.forEach((n) => { if (has.includes(n.bm)) n.bm = id; });
    list.forEach((n) => { n.bm = id; n.n++; n.touched = true; });
  };
  const yAt = (p, x) => p.reduce((m, q) => (Math.abs(q[0] - x) < Math.abs(m[0] - x) ? q : m))[1];
  const headless = (n, y) => { if (!n.ys.length && n.s) { n.set(Math.abs(y - n.s.top) < Math.abs(y - n.s.bot) ? 'bot' : 'top'); n.ys.push(n.up ? n.s.bot : n.s.top); n.xs.push(n.sx + (n.up ? -0.5 : 0.5)); } };
  // 連桁: 棒の先をつなぐ線
  pieces.filter((pc) => !pc.done).forEach((pc) => {
    if (pc.prev && pc.next && pc.prev.note && pc.next.note) { const pair = [pc.prev.note, pc.next.note]; pair.forEach((n) => headless(n, pc.b.cy)); join(pair); pc.done = true; return; }
    if (pc.b.w < 1) return;
    const hit = notes.filter((n) => n.sx != null && n.d !== 1 && n.sx > pc.b.x0 - 0.7 && n.sx < pc.b.x1 + 0.7).filter((n) => { const y = yAt(pc.p, n.sx); return n.ys.length ? Math.abs(n.tail - y) < 1.4 : Math.min(Math.abs(n.s.top - y), Math.abs(n.s.bot - y)) < 1.2; });
    if (hit.length > 1) { hit.forEach((n) => headless(n, yAt(pc.p, n.sx))); join(hit.sort((a, b) => a.sx - b.sx)); pc.done = true; }
  });
  // 残り: 付点・旗・和音の追加・棒のない符頭・全休符と2分休符・タイ
  const heads = () => notes.filter((n) => n.ys.length).map((n) => ({ n, x: n.x ?? n.xs[0], hi: Math.min(...n.ys), lo: Math.max(...n.ys) }));
  const rest2 = [];
  pieces.filter((pc) => !pc.done && !pc.stem).sort((a, b) => (a.b.w > 2.1) - (b.b.w > 2.1)).forEach((pc) => {
    const { b } = pc, H = heads();
    if (pc.dot || (b.w < 0.6 && b.h < 0.6)) {
      const h = H.filter((q) => b.cx - q.x > 0.55 && b.cx - q.x < 2.4 && b.cy > q.hi - 1 && b.cy < q.lo + 1).sort((p, q) => q.x - p.x)[0];
      if (h) { h.n.dot = 1; h.n.touched = true; return; }
      const r = [...add, ...geo.map((g) => g.it.t === 'r' && { ...g.it, x: g.x, ref: 1 })].filter((q) => q && q.t === 'r' && b.cx - q.x > 0.4 && b.cx - q.x < 2 && b.cy > 0 && b.cy < 3)[0];
      if (r) { if (r.ref) mod.set(r.id, { dot: 1 }); else r.dot = 1; return; }
      rest2.push(pc); return;
    }
    const fl = notes.find((n) => n.tail != null && n.d !== 1 && !n.hollow && b.w < 2.4 && pc.p.some((q) => dist(q, [n.tx ?? n.sx, n.tail]) < 0.8) && b.cx > n.sx);
    if (fl) { fl.flag = (fl.flag || 0) + 1; fl.touched = true; return; }
    if (small(pc)) {
      const ch = notes.find((n) => n.sx != null && n.d !== 1 && n.ys.length && Math.abs((n.x ?? n.xs[0]) - b.cx) < 0.8 && b.cy > Math.min(n.tail, ...n.ys) - 0.5 && b.cy < Math.max(n.tail, ...n.ys) + 3);
      if (ch) { ch.ys.push(b.cy); ch.xs && ch.xs.push(b.cx); ch.touched = true; return; }
      if (b.w >= 1 && b.h < 0.45 && b.cy > 0.7 && b.cy < 2.2) { add.push({ t: 'r', id: newId(), x: b.cx, d: b.cy < 1.5 ? 1 : 2 }); return; }
      notes.push({ new: true, ys: [b.cy], xs: [b.cx], n: 0, flag: 0, d: isLoop(pc.p) ? 1 : 4 });
      return;
    }
    const p = pc.p[0][0] < pc.p[pc.p.length - 1][0] ? pc.p : [...pc.p].reverse(), a = p[0], z = p[p.length - 1];
    if (b.w < 1.5 || b.h > 0.6 * b.w + 0.8) { rest2.push(pc); return; }
    const pick = ([x, y], skip) => H.filter((h) => h.n !== skip && Math.abs(h.x - x) < 1.6 && y > h.hi - 2.6 && y < h.lo + 2.6).sort((q, r) => Math.abs(q.x - x) - Math.abs(r.x - x))[0];
    const A = pick(a), Z = pick(z, A && A.n);
    if (A) { A.n.tieTo = Z ? Z.n : '>'; A.n.touched = true; } else rest2.push(pc);
  });
  rest2.forEach((pc) => left.push(pc.p));
  notes.forEach((n) => { if (n.new && !n.ys.length && n.s) left.push(strokes[n.s.si]); }); // 符頭のない、ただの縦線
  // まとめる
  notes.forEach((n) => { n.id = n.ref ? n.ref.id : newId(); });
  const made = notes.filter((n) => n.new && n.ys.length);
  const lenOf = (n, d) => (n.n || n.flag ? Math.min(16, 4 * 2 ** ((d >= 8 ? Math.log2(d / 4) : 0) + n.n + (n.flag || 0))) : d);
  made.forEach((n) => {
    n.x = n.xs.reduce((a, b) => a + b, 0) / n.xs.length;
    const it = { t: 'n', id: n.id, x: n.x, p: [...new Set(n.ys.map(sOf))].sort((a, b) => a - b).map((s) => ({ s })), d: lenOf(n, n.d || (n.hollow && !n.n && !n.flag ? 2 : 4)) };
    if (n.up != null) it.up = n.up;
    n.it = it; add.push(it);
  });
  notes.forEach((n) => { if (n.bm && notes.filter((q) => q.bm === n.bm).length > 1 && n.it) n.it.bm = n.bm; if (n.dot && n.it) n.it.dot = 1; if (n.tieTo && n.it) n.it.tie = n.tieTo === '>' ? '>' : n.tieTo.id; });
  old.forEach((o) => {
    if (!o.touched && !o.flag) return;
    const it = o.ref.it, m = { d: lenOf(o, o.d) }, ys = o.ys.slice(o.ref.ys.length).map(sOf).filter((s) => !it.p.some((p) => p.s === s));
    if (o.n || o.flag) m.d = Math.max(8, m.d);
    if (it.bm && !o.flag && o.n) m.d = Math.min(16, it.d * 2);
    if (o.up !== o.ref.up || o.n) m.up = o.up;
    if (o.bm) m.bm = o.bm;
    if (o.dot) m.dot = 1;
    if (o.tieTo) m.tie = o.tieTo === '>' ? '>' : o.tieTo.id;
    if (ys.length) m.p = [...it.p, ...ys.map((s) => ({ s }))].sort((a, b) => a.s - b.s);
    mod.set(o.id, m);
  });
  // 臨時記号は、右どなりの音符へ。まだ無ければ、書きかけとして残し、次の音符に付ける
  geo.filter((g) => g.it.t === 'a').forEach((g) => { const hit = made.find((n) => n.x - g.x > 0.2 && n.x - g.x < 4 && n.it.p.some((p) => Math.abs(yOf(p.s) - g.ys[0]) < 0.8)); if (hit) { accOn(hit.it.p, g.ys[0], g.it.a); del.push(g.id); } });
  function accOn(ps, y, a) { ps.reduce((m, p) => (Math.abs(yOf(p.s) - y) < Math.abs(yOf(m.s) - y) ? p : m)).a = a; }
  accs.forEach((c) => {
    const hit = notes.filter((n) => n.ys.length && (n.it || n.ref) && n.x - c.x > 0.2 && n.x - c.x < 3.4 && n.ys.some((y) => Math.abs(y - c.y) < 1)).sort((a, b) => a.x - b.x)[0];
    if (!hit) add.push({ t: 'a', id: newId(), x: c.x, s: sOf(c.y), a: c.a });
    else if (hit.it) accOn(hit.it.p, c.y, c.a);
    else { const m = mod.get(hit.id) || {}, ps = (m.p || hit.ref.it.p).map((p) => ({ ...p })); accOn(ps, c.y, c.a); mod.set(hit.id, { ...m, p: ps }); }
  });
  return { add, mod, del, left };
}
