// アプリデザイン(配色)。色相だけを決めておき、画面と譜面の色はここで計算する。
// 文字の色は、必ず背景との差(コントラスト)を測って決めるので、どの配色でも読める。確認: node tests/designs.test.mjs
export const rgbOf = (c) => {
  if (String(c).startsWith('rgb')) return String(c).match(/[\d.]+/g).slice(0, 3).map(Number);
  const h = String(c).replace('#', '');
  const f = h.length === 3 ? h.split('').map((x) => x + x).join('') : h;
  return [0, 2, 4].map((i) => parseInt(f.slice(i, i + 2), 16));
};
const linear = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
const lum = ([r, g, b]) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
export const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const diff = (a, b) => contrast(rgbOf(a), rgbOf(b));

// ---- OKLCH(明るさ・鮮やかさ・色相)⇔ #rrggbb ----
const toLinear = (L, C, h) => {
  const a = C * Math.cos(h * Math.PI / 180), b = C * Math.sin(h * Math.PI / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
};
const shown = (rgb) => rgb.every((v) => v >= -0.001 && v <= 1.001);
export function lch(L, C, h) { // 画面に出せない鮮やかさのときは、出せる所まで下げる
  while (C > 0 && !shown(toLinear(L, C, h))) C -= 0.004;
  return '#' + toLinear(L, Math.max(C, 0), h).map((v) => { v = Math.min(1, Math.max(0, v)); return Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)).toString(16).padStart(2, '0'); }).join('');
}
export function toLch(hex) {
  const [r, g, b] = rgbOf(hex).map(linear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, Math.hypot(a, bb), (Math.atan2(bb, a) * 180 / Math.PI + 360) % 360];
}
// 色合いを残したまま、背景(1つ、または複数)との差が min 以上になる所まで、明るく(または暗く)する。足りていれば、そのまま
export function readable(color, bgs, min) {
  const list = [].concat(bgs), ok = (c) => list.every((b) => diff(c, b) >= min);
  if (ok(color)) return color;
  const [L, C, h] = toLch(color);
  for (let d = 0.02; d <= 1; d += 0.02) for (const l of [L - d, L + d]) if (l >= 0 && l <= 1) { const c = lch(l, C, h); if (ok(c)) return c; }
  const worst = (c) => Math.min(...list.map((b) => diff(c, b)));
  return worst('#000000') >= worst('#ffffff') ? '#000000' : '#ffffff';
}

// ---- 一覧 ----
// s: 背景 [色相, 色の濃さ] / a: 大事なボタン / b: 選択中 / hl: 譜面のハイライト / c: コード(数字は色相。自分で作ったものは #rrggbb)
// metal: メタリックの質感(css/metal.css)を付ける / rainbow: 模様と光の帯を虹色にする
// mode: 最初の明るさ / v: 鮮やかさの倍率 / soft: 淡い色 / deep: 背景をより暗く
const D = (cat, mode, rows, more = {}) => rows.map(([id, name, s, a, b, hl, c, x]) => ({ id, name, cat, mode, s, a, b, hl, c, ...more, ...x }));
export const DESIGNS = [
  ...D('ポップ', 'light', [
    ['candy', 'キャンディ', [350, 1.1], 0, 300, 95, 265], ['soda', 'ソーダ', [220, 1.2], 235, 350, 105, 330],
    ['lemonade', 'レモネード', [100, 1.4], 95, 155, 98, 255], ['jelly', 'ゼリービーンズ', [300, 1], 305, 155, 130, 330],
    ['festival', 'フェス', [300, 1.4], 95, 350, 95, 200, { mode: 'dark' }], ['arcade', 'アーケード', [275, 1.5], 330, 215, 335, 200, { mode: 'dark' }],
    ['balloon', '風船', [240, 0.9], 25, 255, 70, 258], ['tropical', 'トロピカル', [170, 1.1], 45, 180, 55, 215],
    ['popart', 'ポップアート', [95, 0.6], 27, 258, 102, 262], ['gumball', 'ガムボール', [335, 1.4], 185, 355, 185, 350, { mode: 'dark' }],
    ['parade', 'パレード', [60, 1.1], 50, 300, 135, 300], ['toybox', 'おもちゃ箱', [255, 1.3], 28, 145, 90, 150, { mode: 'dark' }],
  ]),
  ...D('ネオン', 'dark', [
    ['neon-pink', 'ネオンピンク', [340, 0.8], 350, 330, 350, 200], ['neon-green', 'ネオングリーン', [150, 0.7], 142, 165, 138, 330],
    ['neon-blue', 'ネオンブルー', [260, 1], 215, 255, 205, 330], ['synthwave', 'シンセウェーブ', [295, 1.4], 340, 290, 60, 195],
    ['laser', 'レーザー', [20, 0.7], 27, 10, 110, 40], ['miami', 'マイアミナイト', [245, 1.2], 0, 195, 5, 190], ['cyber', 'サイバー', [100, 0.4], 108, 200, 108, 200],
  ], { deep: true, v: 1.2 }),
  ...D('メタリック', 'dark', [
    ['m-copper', 'リキッドカッパー', [40, 0.25], 60, 45, 75, 65], ['m-steel', 'ブルースチール', [270, 0.35], 262, 265, 225, 245],
    ['m-emerald', 'エメラルドクローム', [190, 0.3], 172, 178, 160, 185], ['m-titanium', 'チタン', [265, 0.2], 250, 260, 240, 230, { v: 0.25 }],
    ['m-rose', 'ローズゴールド', [15, 0.3], 25, 12, 45, 20, { v: 0.6 }], ['m-prism', 'プリズム', [285, 0.25], 200, 300, 185, 330, { rainbow: true }],
  ], { metal: true, deep: true }),
  ...D('パステル', 'light', [
    ['sakura', '桜', [0, 0.8], 0, 350, 0, 340], ['mint', 'ミント', [165, 0.9], 165, 180, 165, 240],
    ['lavender', 'ラベンダー', [300, 0.9], 300, 280, 300, 275], ['babyblue', 'ベビーブルー', [235, 0.9], 235, 255, 230, 265],
    ['peach', 'ピーチ', [45, 0.9], 40, 15, 60, 10], ['macaron', 'マカロン', [330, 0.7], 160, 310, 95, 320], ['cream', 'クリーム', [90, 1], 85, 50, 92, 45],
  ], { soft: true }),
  ...D('スイーツ', 'light', [
    ['ichigo', 'いちごミルク', [10, 1], 18, 5, 10, 20], ['choco', 'チョコレート', [50, 1.1], 60, 25, 75, 45, { mode: 'dark', v: 0.7 }],
    ['matcha', '抹茶', [130, 1.1], 130, 145, 122, 145, { v: 0.75 }], ['blueberry', 'ブルーベリー', [285, 1.4], 285, 310, 300, 220, { mode: 'dark' }],
    ['melonsoda', 'メロンソーダ', [155, 1.3], 25, 150, 135, 160], ['caramel', 'キャラメル', [70, 1.2], 65, 45, 75, 35, { v: 0.8 }],
  ]),
  ...D('レトロ', 'light', [
    ['seventies', '70年代', [75, 1.2], 45, 150, 70, 30, { v: 0.8 }], ['kissa', '純喫茶', [40, 1.1], 25, 60, 80, 65, { mode: 'dark', v: 0.7 }],
    ['vinyl', 'レコード', [20, 0.3], 30, 90, 85, 35, { mode: 'dark' }], ['cassette', 'カセットテープ', [200, 0.7], 50, 200, 90, 200, { v: 0.85 }],
    ['diner', 'アメリカンダイナー', [195, 0.9], 25, 195, 25, 215], ['showa', '昭和ポップ', [80, 0.9], 30, 170, 45, 175, { v: 0.9 }],
  ]),
  ...D('自然', 'dark', [
    ['ocean', '海', [230, 1.3], 200, 240, 190, 205], ['forest', '森', [150, 1.1], 140, 165, 120, 130, { v: 0.8 }],
    ['sunset', '夕焼け', [20, 1.3], 50, 350, 55, 70], ['sunflower', 'ひまわり', [235, 0.7], 92, 230, 92, 245, { mode: 'light' }],
    ['aurora', 'オーロラ', [200, 1.1], 165, 300, 165, 310], ['starry', '星空', [270, 1.5], 100, 270, 100, 235],
  ]),
  ...D('大人・落ち着き', 'dark', [
    ['mono', 'モノクロ', [0, 0], 0, 0, 0, 0, { v: 0 }], ['navygold', 'ネイビー×ゴールド', [260, 1.4], 85, 255, 85, 90, { v: 0.65 }],
    ['wine', 'ワイン', [5, 1.2], 10, 0, 20, 60, { v: 0.65 }], ['graphite', 'グラファイト', [250, 0.3], 230, 250, 225, 215, { v: 0.5 }],
    ['sage', 'セージ', [140, 0.6], 145, 160, 130, 170, { mode: 'light', v: 0.45 }], ['coffee', 'コーヒー', [60, 0.8], 60, 50, 70, 40, { mode: 'light', v: 0.5 }],
  ]),
];

// その色相で、いちばん鮮やかに見える明るさ(黄色は明るく、青は暗い)
const cusp = (h) => { let best = 0, at = 0.7; for (let L = 0.4; L <= 0.97; L += 0.03) { let C = 0.05; while (shown(toLinear(L, C, h))) C += 0.01; if (C > best) { best = C; at = L; } } return at; };
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// 1つの配色から、画面の色(ui: CSS変数)と譜面の色(score: app.js の COLOR_VARS と同じ名前)を作る
export function buildDesign(d, theme) {
  const dark = theme !== 'light', [sh, sk] = d.s, v = d.v ?? 1;
  const hue = (x) => (typeof x === 'string' ? toLch(x)[2] : x), sat = (x, C) => (typeof x === 'string' ? Math.min(C, toLch(x)[1]) : C * v);
  const fill = (x, lo = 0.6, hi = 0.88) => (typeof x === 'string' ? x : d.soft ? lch(clamp(0.84, lo, 0.95), 0.1, x) : lch(clamp(cusp(x), lo, hi), 0.21 * v, x)); // 塗り
  const on = (bg, min = 4.5) => { const [, C, h] = toLch([].concat(bg)[0]); return readable(lch(0.22, Math.min(C, 0.06), h), bg, min); }; // 塗りの上の文字
  const tone = (x, L, C) => lch(L, sat(x, C), hue(x));
  const S = dark ? { bg: d.deep ? 0.125 : 0.175, panel: d.deep ? 0.165 : 0.21, low: d.deep ? 0.2 : 0.245, high: 0.29, highest: 0.35 } : { bg: 0.95, panel: 0.925, low: 0.99, high: 0.9, highest: 0.865 };
  const K = dark ? { bg: 0.035, panel: 0.04, low: 0.045, high: 0.05, highest: 0.055 } : { bg: 0.03, panel: 0.042, low: 0.008, high: 0.05, highest: 0.06 };
  const face = (k) => lch(S[k], K[k] * sk, sh);
  const bg = face('bg'), panel = face('panel'), low = face('low'), high = face('high'), highest = face('highest'), all = [bg, panel, low, high, highest];
  if (d.metal && dark) all.push(shine(highest, SHEEN)); // 面の上端の光が重なった所でも読めるように
  const text = (color, min) => readable(color, all, min);
  const L0 = dark ? 0.82 : 0.5, plate = (c) => (d.metal ? brushed(c) : c);
  const pri = d.metal && typeof d.a !== 'string' ? lch(dark ? 0.93 : 0.3, 0.012, sh) : fill(d.a), sel = d.metal ? tone(d.b, 0.46, 0.15) : fill(d.b, 0.52), secC = tone(d.b, dark ? 0.47 : 0.8, 0.11), terC = tone(d.c, dark ? 0.4 : 0.86, 0.1), ter = d.metal ? sel : fill(d.b, 0.52), errC = lch(dark ? 0.4 : 0.9, 0.12, 25);
  const fg = text(lch(dark ? 0.96 : 0.22, 0.02 * Math.min(sk, 1), sh), 9), accent = text(tone(d.a, L0, 0.16), 4.5);
  const ui = {
    '--bg': bg, '--s-low': low, '--panel': panel, '--s-high': high, '--s-highest': highest, '--seg': dark ? lch(0.42, 0.06 * sk, sh) : '#ffffff', '--glass': high + 'e6',
    '--fg': fg, '--dim': text(lch(dark ? 0.8 : 0.45, 0.03 * sk, sh), 5), '--outline': readable(lch(0.6, 0.03 * sk, sh), all, 3), '--line': lch(dark ? 0.42 : 0.8, 0.05 * sk, sh),
    '--accent': accent, '--accent-fg': on(accent), '--pri-c': pri, '--on-pri-c': on(plate(pri)), '--sel': sel, '--on-sel': on(plate(sel)), '--sec-c': secC, '--on-sec-c': on(plate(secC), 6),
    '--ter': ter, '--on-ter': on(plate(ter)), '--ter-c': terC, '--on-ter-c': on(terC, 6), '--star': text(lch(dark ? 0.85 : 0.55, 0.16, 85), 3),
    '--danger': text(lch(dark ? 0.75 : 0.5, 0.17, 25), 4.5), '--err-c': errC, '--on-err-c': on(errC, 6),
  };
  const paper = dark ? lch(d.deep ? 0.1 : 0.15, 0.035 * sk, sh) : lch(0.985, 0.012 * sk, sh);
  const hl = typeof d.hl === 'string' ? d.hl : lch(clamp(cusp(d.hl), d.soft ? 0.86 : 0.8, 0.91), d.soft ? 0.1 : 0.17 * v, d.hl); // 明るい塗り + 濃い文字
  const score = {
    bg: paper, chord: readable(tone(d.c, dark ? 0.82 : 0.48, 0.17), paper, 5.5), lyric: readable(lch(dark ? 0.96 : 0.2, 0.015, sh), paper, 12), bar: readable(lch(0.65, 0.03 * sk, sh), paper, 4), hl,
    hlChord: tone(d.c, 0.36, 0.17), hlLyric: lch(0.2, 0.04 * v, hue(d.hl)), hlBar: lch(0.32, 0.05 * v, hue(d.hl)),
    rngA: readable(lch(dark ? 0.76 : 0.55, 0.15 * v, hue(d.b)), paper, 3), rngB: readable(lch(dark ? 0.76 : 0.55, 0.15 * v, hue(d.b) + 140), paper, 3),
    now: lch(0.42, 0.17 * v, hue(d.hl) + 180), nowFg: '#ffffff',
  };
  const memo = lch(dark ? 0.32 : 0.94, 0.06 * v, hue(d.hl));
  Object.assign(ui, { '--memo': memo, '--memo-fg': on(memo, 6), '--yomi': readable(ui['--dim'], paper, 5), '--time': readable(lch(dark ? 0.78 : 0.55, 0.15 * v, 55), paper, 4.5) });
  const metal = d.metal && {
    '--metal-pri': band(brushed(pri)), '--metal-sel': band(brushed(sel)), '--metal-sec': band(brushed(secC)),
    '--metal-edge': `conic-gradient(from 210deg, ${(d.rainbow ? [330, 250, 190, 150, 90, 30, 330].map((h) => lch(0.8, 0.14, h)) : [0.95, 0.68, 0.36, 0.88, 0.6, 0.34, 0.95].map((L) => tone(d.b, L, L > 0.9 ? 0.03 : 0.12))).join(', ')})`,
    '--metal-face': `linear-gradient(180deg, rgba(255,255,255,${dark ? SHEEN : 0.75}), rgba(255,255,255,0) ${dark ? 70 : 55}%)`,
    '--metal-rim': dark ? 'inset 0 0 0 1px rgba(255,255,255,.09), inset 0 1px 0 rgba(255,255,255,.2)' : 'inset 0 0 0 1px rgba(20,20,30,.14), inset 0 1px 0 #fff',
  };
  return { ui, score, metal };
}
// ---- メタリック ----
const SHEEN = 0.08; // 面の上端に重ねる白の濃さ
const shine = (c, a) => '#' + rgbOf(c).map((v) => Math.round(v + (255 - v) * a).toString(16).padStart(2, '0')).join('');
export function brushed(c) { // 磨いた板の明暗。文字は、このすべての上で読める色にする(中間の明るさでは、読める所まで明暗を弱める)
  const [L, C, h] = toLch(c);
  for (let k = 1; k > 0; k -= 0.1) {
    const list = [0.05, -0.05, 0.02, -0.07].map((x) => lch(clamp(L + x * k, 0, 0.985), C, h));
    if (['#000000', '#ffffff'].some((t) => list.every((b) => diff(t, b) >= 4.5))) return list;
  }
  return [c, c, c, c];
}
const band = (list) => `linear-gradient(105deg, ${list[0]}, ${list[1]} 38%, ${list[2]} 62%, ${list[3]})`;
export const METAL_VARS = ['--metal-pri', '--metal-sel', '--metal-sec', '--metal-edge', '--metal-face', '--metal-rim', '--metal-art', '--metal-ribbon'];

// 液体金属の模様(art)と、上に流れる光の帯(ribbon)を、配色に合わせて描く(画像ファイルは持たない)
function paint(w, h, pixel) {
  const cv = document.createElement('canvas'), g = cv.getContext('2d'), img = g.createImageData(cv.width = w, cv.height = h);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) { const [r, gg, b, a = 1] = pixel(x / w, y / h); img.data[i] = r; img.data[i + 1] = gg; img.data[i + 2] = b; img.data[i + 3] = a * 255; }
  g.putImageData(img, 0, 0);
  return `url("${cv.toDataURL()}")`;
}
const ramp = (n, f) => Array.from({ length: n }, (_, i) => rgbOf(f(i / (n - 1))));
const drawn = new Map();
export function metalArt(d, theme) {
  const key = JSON.stringify([d.a, d.b, d.v, d.rainbow, theme]);
  if (drawn.has(key)) return drawn.get(key);
  if (drawn.size > 40) drawn.clear();
  const v = d.v ?? 1, h0 = typeof d.b === 'string' ? toLch(d.b)[2] : d.b, dark = theme !== 'light';
  // 暗い影 → 金属の色 → 白に近い反射。反射は少し黄色(または水色)に寄せる
  const metal = (h) => ramp(48, (t) => lch(0.13 + 0.83 * t ** 0.9, 0.2 * v * Math.sin(Math.PI * Math.min(1, t * 0.86 + 0.06)) ** 1.1, h + 45 * t * t));
  const tones = d.rainbow ? ramp(24, (t) => lch(0.5, 0.1, t * 360)).map((_, i) => metal(i * 15)) : [metal(h0)];
  const art = paint(224, 224, (x, y) => {
    let px = x * 2.6 - 1.25, py = y * 2.6 - 1.45;
    px += 0.2 * Math.sin(2.3 * py + 0.7) + 0.08 * Math.sin(5.1 * py + 2 * px); py += 0.22 * Math.sin(1.9 * px + 1.9) + 0.07 * Math.sin(4.7 * px - 2 * py);
    const r = Math.hypot(px, py), th = Math.atan2(py, px);
    const f = 2.5 * Math.sqrt(r + 0.02) + 0.55 * Math.sin(5 * th + 1.6 * r) * Math.exp(-1.1 * r) + 0.16 * Math.sin(3 * px + 2 * py);
    const p = f - Math.floor(f), t = (0.5 + 0.5 * Math.cos(2 * Math.PI * p)) ** 1.5, glint = 0.45 * Math.exp(-(((p - 0.56) / 0.022) ** 2));
    const tone = tones[d.rainbow ? Math.floor((f * 0.22 + x * 0.5 + 9) % 1 * 24) : 0];
    return tone[Math.round(Math.min(1, t + glint) * 47)];
  });
  const hues = ramp(256, (t) => lch(dark ? 0.74 : 0.68, 0.19 * Math.max(v, 0.3), d.rainbow ? 310 - 330 * t : h0 - 25 + 70 * t));
  const ribbon = paint(640, 140, (x, y) => {
    const mid = 0.74 - 0.52 * Math.exp(-(((x - 0.5) / 0.17) ** 2)) + 0.05 * Math.sin(9 * x), dy = y - mid; // 題名と右のボタンの後ろは避け、中央だけ上に出す
    const ends = Math.sin(Math.PI * x) ** 0.8 * Math.min(1, (1 - y) * 6) * Math.min(1, y * 8);
    return [...hues[Math.round(x * 255)], ends * Math.min(1, 0.85 * Math.exp(-Math.abs(dy) * 70) + (dark ? 0.42 : 0.3) * Math.exp(-(dy > 0 ? dy * 4.5 : -dy * 16)))];
  });
  const out = { '--metal-art': art, '--metal-ribbon': ribbon };
  drawn.set(key, out);
  return out;
}
export const UI_VARS = Object.keys(buildDesign(DESIGNS[0], 'dark').ui);

// 譜面の文字が、背景やハイライトに紛れないようにする。get(変数名) で今の色を読み、直す必要があるものだけ [変数名, 色] で返す
export function guardScore(get) {
  const hl = get('--hl'), bg = get('--score-bg'), out = [];
  const fix = (name, from, on, min) => { const was = get(from), now = readable(was, on, min); if (now !== was || name !== from) out.push([name, now]); return now; };
  fix('--lyric', '--lyric', bg, 7); fix('--chord', '--chord', bg, 4.5); fix('--yomi', '--yomi', bg, 4.5); fix('--time', '--time', bg, 4.5);
  fix('--hl-lyric', '--hl-lyric', hl, 7); fix('--hl-chord', '--hl-chord', hl, 5); fix('--hl-yomi', '--hl-yomi', hl, 4.5); fix('--hl-time', '--hl-time', hl, 4.5); fix('--hl-bar', '--hl-bar', hl, 4);
  fix('--hl-rng-a', '--rng-a', hl, 3); fix('--hl-rng-b', '--rng-b', hl, 3);
  const now = fix('--now-bg', '--now-bg', hl, 3);
  fix('--now-fg', '--now-fg', now, 4.5);
  return out;
}
