import { openChordAI } from './chordai.js';
import { parseSong, transposeChord, lineLyric, lineTimeline, isRhythmOnly, isChord, isBar, cleanTitle } from './parser.js';
import * as db from './db.js';
import { rinneToText } from './sites.js';
import * as drive from './drive.js';
import { canon, mergeSettings } from './sync.js';
import { parseTable, sameSong } from './repertoire.js';
import { engrave, minWidth, transposeScore, fifthsOf, newId as newScoreId } from './score.js';
import { openScoreEditor } from './scoreedit.js';
import { DESIGNS, UI_VARS, METAL_VARS, buildDesign, metalArt, guardScore, contrast, rgbOf, toLch } from './designs.js';

const $ = (s) => document.querySelector(s);
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

// ---------- 設定 ----------
const DEFAULT_KEYS = { next: ['ArrowRight', 'ArrowDown', 'PageDown', 'Enter', ' '], prev: ['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'], play: [' '], nextSong: [], prevSong: [] };
const defaults = { autoFit: true, // (文字サイズの固定は、曲ごとに、別に覚える)
  beatSync: true, beatEm: 2, followTempo: true, rangeOn: true, rangeStyle: 'bracket', colorsByTheme: {}, fontSize: 30, keys: DEFAULT_KEYS, lyricScale: 1, chordScale: 1, colors: {}, custom: null, preset: '', theme: 'dark', beatsPerChord: 4, click: false, tapJump: true, design: '', myDesigns: [],
  verNames: ['アコースティックバージョン', 'ジャズアレンジバージョン'] };
let settings = { ...defaults };
try { Object.assign(settings, JSON.parse(localStorage.getItem('cs.settings') || '{}')); } catch {}
const MIN_FONT = 4; // 小さい画面(スマホの縦持ちなど)でも、自動幅で全ての行が1段に収まるよう、下限を小さくしてある
const DEFAULT_GROUP = 2; // ハイライトする行数の初期値
const COLOR_VARS = { chord: '--chord', lyric: '--lyric', bar: '--bar-color', bg: '--score-bg', hl: '--hl', hlChord: '--hl-chord', hlLyric: '--hl-lyric', hlBar: '--hl-bar', rngA: '--rng-a', rngB: '--rng-b', now: '--now-bg', nowFg: '--now-fg' };
// 色の組み合わせ(プリセット)。選んだあとで1色ずつ直し、「自分用に保存」できる
const PRESETS = [
  { id: 'stage', name: 'ステージ標準(ダーク)', theme: 'dark', colors: { bg: '#0b1020', chord: '#5cc8ff', lyric: '#f6f1e4', bar: '#9aa3b8', hl: '#facc15', hlChord: '#0b3b94', hlLyric: '#2b1d00', hlBar: '#3b2f08', rngA: '#34d399', rngB: '#60a5fa', now: '#c81e1e', nowFg: '#ffffff' } },
  { id: 'contrast', name: 'ハイコントラスト(黒×白)', theme: 'dark', colors: { bg: '#000000', chord: '#ffd400', lyric: '#ffffff', bar: '#ffffff', hl: '#ffffff', hlChord: '#0033cc', hlLyric: '#000000', hlBar: '#000000', rngA: '#00e676', rngB: '#40c4ff', now: '#d00000', nowFg: '#ffffff' } },
  { id: 'night', name: '暗所向け(赤系・目に優しい)', theme: 'dark', colors: { bg: '#120707', chord: '#ff9a7a', lyric: '#ecd9cf', bar: '#b07a6e', hl: '#5b2420', hlChord: '#ffd2c2', hlLyric: '#ffffff', hlBar: '#ffb4a2', rngA: '#ffa07a', rngB: '#ffd27f', now: '#ffd23f', nowFg: '#1a1100' } },
  { id: 'blue', name: 'ブルー(夜のステージ)', theme: 'dark', colors: { bg: '#0a1633', chord: '#7de3ff', lyric: '#e8efff', bar: '#8aa0d0', hl: '#2450c8', hlChord: '#fff3b0', hlLyric: '#ffffff', hlBar: '#c3d3ff', rngA: '#5eead4', rngB: '#93c5fd', now: '#ffd23f', nowFg: '#1a1100' } },
  { id: 'green', name: 'グリーン(黒板風)', theme: 'dark', colors: { bg: '#0f2217', chord: '#ffe08a', lyric: '#e9f5ec', bar: '#86ad92', hl: '#2c6b46', hlChord: '#ffeaa8', hlLyric: '#ffffff', hlBar: '#c4e8d1', rngA: '#fde68a', rngB: '#a7f3d0', now: '#ffd23f', nowFg: '#1a1100' } },
  { id: 'paper', name: 'ペーパー(明るい場所)', theme: 'light', colors: { bg: '#fafaf7', chord: '#0a58c2', lyric: '#1c1c1c', bar: '#555b66', hl: '#ffe08a', hlChord: '#0b3b94', hlLyric: '#2b1d00', hlBar: '#5b4300', rngA: '#059669', rngB: '#2563eb', now: '#b3200a', nowFg: '#ffffff' } },
];
const VIEW_DEFAULT = { sort: 'updated', group: 'none', style: 'browse', filter: 'all', tab: 'songs', fields: { artist: true, key: true, capo: true, bpm: false, tags: true, transpose: true, site: true }, density: 'compact', artistSort: 'name' };
settings.keys = { ...DEFAULT_KEYS, ...(settings.keys || {}) };
settings.view = { ...VIEW_DEFAULT, ...(settings.view || {}), fields: { ...VIEW_DEFAULT.fields, ...((settings.view || {}).fields || {}) } };
// 読み仮名は、設定とは別に、名前ごとに「読み+更新時刻」で保存する(端末をまたいで同期するとき、新しい方を名前ごとに採用するので、消えない)
let yomiMap = (() => { try { return JSON.parse(localStorage.getItem('cs.yomi') || '{}'); } catch { return {}; } })();
const saveYomiMap = () => { try { localStorage.setItem('cs.yomi', JSON.stringify(yomiMap)); } catch {} };
function migrateYomi() { // 設定に入っていた読み仮名(古い版の端末から届いたもの)を、新しい保存先へ移す(新しい読みは、上書きしない)
  if (!settings.artistYomi) return;
  for (const [n, y] of Object.entries(settings.artistYomi)) if (!yomiMap[n]) yomiMap[n] = { y, t: 1 };
  delete settings.artistYomi;
  saveYomiMap();
}
migrateYomi();
// 設定の同期: 端末ごとに違うもの(文字サイズ・開いているタブ)は除く。項目ごとに、変えた時刻(cs.settingsT)が新しい方を採用する
// cs.settingsAt は、最後に何かを変えた時刻(項目ごとの時刻を知らない、古い版のアプリ用)
// 読み仮名は、古い版の端末でも消えないよう、設定の中にも、読みだけの写し(artistYomi)を入れて同期する(正本は yomiMap)
const yomiMirror = () => Object.fromEntries(Object.entries(yomiMap).filter(([, e]) => e && e.y).map(([n, e]) => [n, e.y]));
const syncSettings = () => { const { fontSize, ...r } = settings; const { tab, ...v } = settings.view || {}; return { ...r, view: v, artistYomi: yomiMirror() }; };
if (!settings.view.browseSeen) { settings.view.style = 'browse'; settings.view.browseSeen = true; } // 曲リストを、アーティスト一覧+曲リストの表示にする(一度だけ。「表示」でいつでも戻せる)
const settingsMap = () => Object.fromEntries(Object.entries(syncSettings()).map(([k, v]) => [k, canon(v)]));
let lastSettings = settingsMap(); // 上の1行より後で取る(初めて開いた端末の初期設定が「変えた設定」になり、ほかの端末を上書きしないように)
const getSettingsAt = () => Number(localStorage.getItem('cs.settingsAt') || 0);
let settingsT = (() => { try { return JSON.parse(localStorage.getItem('cs.settingsT')); } catch { return null; } })()
  || Object.fromEntries(Object.keys(lastSettings).map((k) => [k, getSettingsAt()]));
const saveSettingsT = (at) => { try { localStorage.setItem('cs.settingsT', JSON.stringify(settingsT)); localStorage.setItem('cs.settingsAt', String(at)); } catch {} };
// ドライブと一度でも同期したか。まだの端末は、最初の同期で、共有の設定に合わせる
if (localStorage.getItem('cs.joined') === null) try { localStorage.setItem('cs.joined', drive.getConfig().authed ? '1' : '0'); } catch {}
const RANGE_STYLES = [['bracket', '括弧(上と左)'], ['box', '四角い枠'], ['fill', '色で塗る'], ['under', '下線'], ['left', '左の縦線だけ']];
function applyRangeClass() {
  const sc = document.querySelector('#score');
  if (!sc) return;
  [...sc.classList].filter((c) => c.startsWith('rs-')).forEach((c) => sc.classList.remove(c));
  sc.classList.add('rs-' + (settings.rangeOn ? settings.rangeStyle : 'off'));
  const b = document.querySelector('#btnRange');
  if (b) b.classList.toggle('on', settings.rangeOn);
}
const designOf = (id) => [...DESIGNS, ...(settings.myDesigns || [])].find((x) => x.id === id);
function applySettings() {
  document.documentElement.dataset.theme = settings.theme;
  applyRangeClass();
  const lib = document.querySelector('#library');
  if (lib) lib.classList.toggle('roomy', settings.view.density === 'roomy');
  document.documentElement.style.setProperty('--fs', settings.fontSize + 'px');
  document.documentElement.style.setProperty('--ly', settings.lyricScale);
  document.documentElement.style.setProperty('--cs', settings.chordScale);
  // 色: 自分で1色ずつ指定したもの > アプリデザイン(配色) > テーマの標準色
  const root = document.documentElement, d = designOf(settings.design), built = d && buildDesign(d, settings.theme);
  const put = (v, c) => { if (c) root.style.setProperty(v, c); else root.style.removeProperty(v); };
  root.toggleAttribute('data-design', !!built);
  const metal = built && built.metal && { ...built.metal, ...metalArt(d, settings.theme) };
  root.toggleAttribute('data-metal', !!metal);
  METAL_VARS.forEach((v) => put(v, metal && metal[v]));
  [...UI_VARS, '--hl-yomi', '--hl-time', '--hl-rng-a', '--hl-rng-b'].forEach((v) => put(v, built && built.ui[v]));
  Object.entries(COLOR_VARS).forEach(([k, v]) => put(v, (settings.colors && settings.colors[k]) || (built && built.score[k])));
  // 色を変えているときは、ハイライトや背景に文字が紛れないよう、足りない分だけ明るさを直す
  if (built || Object.keys(settings.colors || {}).length) { const cs = getComputedStyle(root); guardScore((v) => cs.getPropertyValue(v).trim()).forEach(([v, c]) => put(v, c)); }
  try { localStorage.setItem('cs.settings', JSON.stringify(settings)); } catch {}
  const now = settingsMap(), changed = Object.keys({ ...lastSettings, ...now }).filter((k) => now[k] !== lastSettings[k]);
  if (changed.length) {
    lastSettings = now;
    changed.forEach((k) => { settingsT[k] = Math.max(Date.now(), (settingsT[k] || 0) + 1); });
    saveSettingsT(Math.max(Date.now(), getSettingsAt() + 1));
    if (typeof scheduleSync === 'function') scheduleSync();
  }
}
// ほかの端末の設定を、この端末へ反映する
function adoptSettings(inc) {
  const keep = { fontSize: settings.fontSize, tab: settings.view.tab };
  Object.keys(settings).forEach((k) => delete settings[k]);
  Object.assign(settings, defaults, inc);
  settings.keys = { ...DEFAULT_KEYS, ...(settings.keys || {}) };
  settings.view = { ...VIEW_DEFAULT, ...(settings.view || {}), fields: { ...VIEW_DEFAULT.fields, ...((settings.view || {}).fields || {}) }, tab: keep.tab };
  settings.fontSize = keep.fontSize;
  migrateYomi(); // 届いた設定の中の読み仮名(写し)を、読み仮名の保存先へ、足りない分だけ取り込む
  lastSettings = settingsMap();
  applySettings();
  updateAutoFitBtn();
  if (!$('#player').classList.contains('hidden')) refit();
}

// ダイアログ(モーダル)の上にも出せるよう、ポップオーバー(最前面)で表示する
// 画面を開いたとき、入力欄に自動でカーソルが入らないようにする(キーボードが勝手に出ない)。タップしたときだけ入力できる
const nativeShowModal = HTMLDialogElement.prototype.showModal;
HTMLDialogElement.prototype.showModal = function () {
  nativeShowModal.call(this);
  const a = document.activeElement;
  if (a && this.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) {
    this.tabIndex = -1;
    this.focus({ preventScroll: true });
  }
};
// ダイアログ(モーダル)の上にも出せるよう、ポップオーバー(最前面)で表示する
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  try { if (!t.matches(':popover-open')) t.showPopover(); } catch {}
  clearTimeout(toast.t);
  toast.t = setTimeout(() => {
    t.classList.add('hidden');
    try { t.hidePopover(); } catch {}
  }, 3500);
}

// ---------- 外部サイトを開く ----------
// インストールしたアプリ(Android)から開いたサイトは、アプリ内の簡易ブラウザ(アドレスバーなし)で開く。
// フルのChromeで開くことは、アプリからは指定できないため、簡易ブラウザの右上「︙」→「Chromeで開く」を使う
function openExternal(url, name) {
  window.open(url, name || '_blank', name ? '' : 'noopener');
}

// ---------- 画面の切り替え ----------
// library(曲/セットリスト一覧) / setView(セットリストの中身) / player(譜面)
function showView(name) {
  ['library', 'setView', 'player'].forEach((id) => $('#' + id).classList.toggle('hidden', id !== name));
  if (name !== 'player') { stopAuto(); releaseAwake(); if (pendingSync) setTimeout(() => autoSync('later'), 1500); }
}

// ---------- 削除の記録(同期で、消した曲が復活しないように) ----------
const getTomb = () => { try { return JSON.parse(localStorage.getItem('cs.tomb') || '{}'); } catch { return {}; } };
const markDeleted = (id) => { const t = getTomb(); t[id] = Date.now(); try { localStorage.setItem('cs.tomb', JSON.stringify(t)); } catch {} };

// ---------- ライブラリ ----------
let songs = [];  // 通常の曲
let trash = [];  // 削除した曲(あとで戻せる)
let setlists = [];
let repList = []; // レパートリー(歌ったことがある曲)
async function loadLibrary() {
  const all = await db.allSongs();
  songs = all.filter((x) => !x.deletedAt);
  trash = all.filter((x) => x.deletedAt).sort((x, y) => y.deletedAt - x.deletedAt);
  setlists = (await db.allSetlists()).sort((x, y) => (y.updatedAt || 0) - (x.updatedAt || 0));
  repList = await db.allRep();
  renderLibrary();
  renderSets();
  renderRep();
  renderTrash();
}
const tagsOf = (s) => (s.tags || []).filter(Boolean);
// ---- 同じ曲の別バージョン: 1つずつが独立した曲(メモ・移調・キーなどは別々)で、verOf(元の曲のid)が同じものを、一覧では1枚にまとめる ----
const VER_ORIG = 'オリジナル';
const verKey = (s) => s.verOf || s.id;
const verLabel = (s) => s.version || VER_ORIG;
const versionsOf = (s) => songs.filter((x) => verKey(x) === verKey(s)).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
const verName = (s) => (s.version || songs.some((x) => x.id !== s.id && verKey(x) === verKey(s)) ? verLabel(s) : ''); // バージョンが1つだけで、名前もなければ空
const fullTitle = (s) => (s.title || '無題') + (verName(s) ? '[' + verName(s) + ']' : '');
const oneEach = (list) => { const seen = new Set(); return list.filter((s) => !seen.has(verKey(s)) && seen.add(verKey(s))); };
// 曲で使っているバージョン名と曲数(元の譜面の「オリジナル」は除く)。並びは、登録した一覧の順
function usedVers() {
  const m = new Map(settings.verNames.map((n) => [n, 0]));
  songs.forEach((s) => { if (s.version && s.version !== VER_ORIG) m.set(s.version, (m.get(s.version) || 0) + 1); });
  return [...m].filter(([, n]) => n);
}
const verSel = () => (settings.view.filter === 'ver' && songs.some((s) => s.version === settings.view.ver) ? settings.view.ver : ''); // 絞り込み中のバージョン名
const versHere = (s) => (verSel() ? [s] : versionsOf(s)); // バージョンで絞り込んでいるときは、そのバージョンだけの曲として扱う
const SHARED = ['title', 'artist', 'tags', 'fav', 'practice']; // 曲としての情報は、どのバージョンも同じにそろえる
async function shareInfo(s) {
  for (const x of versionsOf(s)) {
    if (x.id === s.id || SHARED.every((k) => JSON.stringify(x[k]) === JSON.stringify(s[k]))) continue;
    SHARED.forEach((k) => { x[k] = s[k]; });
    x.updatedAt = Date.now();
    await db.putSong(x);
  }
}
const initialOf = (s) => {
  const c = ((s.title || '').trim()[0] || '#');
  const kana = c.replace(/[ァ-ヶ]/g, (m) => String.fromCharCode(m.charCodeAt(0) - 0x60)); // カタカナ→ひらがな
  return /[A-Za-z]/.test(kana) ? kana.toUpperCase() : /[0-9０-９]/.test(kana) ? '0-9' : kana;
};
const ja = (a, b) => String(a).localeCompare(String(b), 'ja');
const SORTS = {
  fav: (a, b) => (b.fav ? 1 : 0) - (a.fav ? 1 : 0) || (b.updatedAt || 0) - (a.updatedAt || 0),
  updated: (a, b) => (b.updatedAt || 0) - (a.updatedAt || 0),
  created: (a, b) => (b.createdAt || 0) - (a.createdAt || 0),
  title: (a, b) => ja(a.title, b.title),
  artist: (a, b) => ja(a.artist || '￿', b.artist || '￿') || ja(a.title, b.title),
  key: (a, b) => ja(a.key || '￿', b.key || '￿') || ja(a.title, b.title),
};
const GROUPS = {
  status: (s) => [...(s.fav ? ['★ お気に入り'] : []), ...(s.practice ? ['練習中'] : []), ...(!s.fav && !s.practice ? ['(印なし)'] : [])],
  artist: (s) => [s.artist || '(アーティスト不明)'],
  initial: (s) => [initialOf(s)],
  key: (s) => [s.key || '(キー不明)'],
  site: (s) => [siteOf(s)],
  tags: (s) => (tagsOf(s).length ? tagsOf(s) : ['(タグなし)']),
};

// 取り込み元のサイト名(曲のURLから判定)。URLがなければ「貼り付け」
const SITES = [[/chordwiki\.org/, 'ChordWiki'], [/ufret\.jp/, 'U-FRET'], [/chord-rinne\.jp/, 'リンネ'], [/j-total\.net/, 'J-Total'], [/ultimate-guitar\.com/, 'Ultimate Guitar'], [/gakufu\.gakki\.me|gakki\.me/, 'ギタ譜'], [/piascore|print-gakufu/, 'ぷりんと楽譜']];
function siteOf(s) {
  const u = (s.url || '').trim();
  if (!u) return '貼り付け・手入力';
  const hit = SITES.find(([re]) => re.test(u));
  if (hit) return hit[1];
  try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return 'その他'; }
}
function songMeta(s) {
  const f = settings.view.fields;
  const parts = [];
  if (f.artist && s.artist) parts.push(s.artist);
  const vers = versHere(s);
  if (vers.length > 1) return [...parts, vers.map(verLabel).join('・')].join(' / '); // キーなどはバージョンごとに違うので、選ぶ画面に出す
  if (f.key && s.key) parts.push('Key ' + s.key);
  if (f.capo && s.capo) parts.push('Capo ' + s.capo);
  if (f.bpm && s.bpm) parts.push('BPM ' + s.bpm);
  if (f.transpose && s.transpose) parts.push('移調 ' + (s.transpose > 0 ? '+' : '') + s.transpose);
  return parts.join(' / ');
}
// 曲のカード。カード全体をタップすると曲が開く。右端の「⋯」でメニュー、左の★でお気に入りの切り替え
function songItem(s) {
  const li = el('li', 'song');
  const star = el('button', 'starbtn' + (s.fav ? ' on' : ''), s.fav ? '★' : '☆');
  star.type = 'button'; star.title = 'お気に入り';
  star.onclick = (e) => { e.stopPropagation(); toggleFlag(s, 'fav'); };
  const box = el('div', 'grow');
  const head = el('div', 'songhead');
  head.append(el('b', '', s.title || '無題'));
  if (s.practice) head.append(el('span', 'badge practice', '練習中'));
  const nv = versHere(s).length;
  if (nv > 1 || s.version) head.append(el('span', 'badge', nv > 1 ? nv + 'バージョン' : s.version));
  if (nv < 2 && settings.view.fields.site) head.append(el('span', 'badge site', siteOf(s)));
  box.append(head);
  const m = songMeta(s);
  if (m) box.append(el('small', '', m));
  if (settings.view.fields.tags && tagsOf(s).length) box.append(el('small', 'tags', tagsOf(s).map((t) => '#' + t).join(' ')));
  const menu = el('button', 'menubtn', '⋯');
  menu.type = 'button'; menu.title = 'メニュー';
  menu.onclick = (e) => { e.stopPropagation(); openSongMenu(s); };
  li.append(star, box, menu);
  li.onclick = () => (verSel() ? openSong(s.id) : openPicked(s));
  return li;
}
async function toggleFlag(s, key) {
  s[key] = !s[key];
  s.updatedAt = Date.now();
  await db.putSong(s);
  await shareInfo(s);
  await loadLibrary();
}
// ---- アーティスト一覧 → 曲リスト(Musicアプリ風) ----
// 幅の狭い画面で、アーティストを開いたときは、履歴に1つ積む。端末の「戻る」で、アプリが閉じずに、アーティスト一覧へ戻る
const narrow = () => matchMedia('(max-width: 760px)').matches;
const pushArtist = () => { if (narrow() && !(history.state && history.state.art)) history.pushState({ v: 'library', art: 1 }, ''); };
const popArtist = () => { if (history.state && history.state.art) history.back(); };
let browseSel = '__all'; // 選んでいるアーティスト(__all: すべての曲)
let browseOpen = false;  // 幅が狭いとき、曲リストを開いているか
const ARTIST_NONE = '(アーティスト不明)';
// ---- アーティストの並び: 名前(読み)順 / 曲数順。漢字の名前は、読み仮名を基に並べる ----
const hasKanji = (t) => /[㐀-䶿一-鿿々〆]/.test(t);
const toHira = (t) => String(t || '').normalize('NFKC').replace(/[ァ-ヶ]/g, (m) => String.fromCharCode(m.charCodeAt(0) - 0x60)).toLowerCase().trim();
// 読み仮名: 設定した読み > 漢字を含まない名前はそのまま > なし(漢字で、読みが未設定)
const yomiOf = (name) => { const e = yomiMap[name]; const y = e && e.y; return y ? toHira(y) : hasKanji(name) ? '' : toHira(name); };
const needsYomi = (name) => !!name && name !== ARTIST_NONE && hasKanji(name) && !/^[A-Za-zＡ-Ｚａ-ｚ]/.test(name) && !(yomiMap[name] && yomiMap[name].y);
const GYOU = ['あいうえおぁぃぅぇぉゔ', 'かきくけこ', 'さしすせそ', 'たちつてとっ', 'なにぬねの', 'はひふへほ', 'まみむめも', 'やゆよゃゅょ', 'らりるれろ', 'わをんゐゑゎ'];
function artistKey(name) { // [区分, 見出し, 並びの文字]
  if (name === ARTIST_NONE) return [4, '#', ''];
  const f = name.normalize('NFKC').trim()[0] || '';
  if (/[A-Za-z]/.test(f)) return [1, f.toUpperCase(), name.normalize('NFKC').toLowerCase()]; // アルファベットで始まる名前は、読み仮名に関係なく、そのままアルファベット順
  const y = yomiOf(name);
  if (!y) return [3, '漢字(読み未設定)', name];
  const c = y.normalize('NFD')[0];
  if (/[a-z]/.test(c)) return [1, c.toUpperCase(), y];
  if (/[0-9]/.test(c)) return [0, '0-9', y];
  const g = GYOU.find((x) => x.includes(c));
  if (g) return [2, g[0] + '行', y];
  return [0, '#', y];
}
function orderArtists(map) { // map: アーティスト名 → 曲の配列。戻り値: [{ name, head }]
  const byCount = settings.view.artistSort === 'count';
  const arr = [...map.keys()].map((name) => ({ name, k: artistKey(name), n: map.get(name).length }));
  arr.sort((a, b) => (byCount ? (a.name === ARTIST_NONE) - (b.name === ARTIST_NONE) || b.n - a.n : 0) || a.k[0] - b.k[0] || ja(a.k[2], b.k[2]) || ja(a.name, b.name));
  return arr.map((x) => ({ name: x.name, head: byCount ? '' : x.k[1] }));
}
function updateYomiBtns() {
  const n = yomiNames().filter(needsYomi).length;
  $('#btnYomi').textContent = n ? `アーティストの読み仮名を設定(未設定 ${n}件)` : 'アーティストの読み仮名を設定(すべて設定済み)';
  $('#btnYomi2').textContent = n ? `読み仮名(未設定 ${n})` : '読み仮名';
  $('#btnYomi').classList.toggle('warnbtn', n > 0); $('#btnYomi2').classList.toggle('warnbtn', n > 0);
}
function fillArtists(nav, map, row) { updateYomiBtns(); let last = null; orderArtists(map).forEach(({ name, head }) => { if (head && head !== last) { nav.append(el('div', 'ainit', head)); last = head; } nav.append(row(name, name, map.get(name).length)); }); }
const artistOf = (s) => (s.artist || '').trim() || ARTIST_NONE;
const hueOf = (t) => { let h = 0; for (const c of t) h = (h * 31 + c.codePointAt(0)) % 360; return h; };
// アーティストを選んだときだけ動かす(検索で描き直すたびに動かないように、終わったら印を外す)。動きの中身は expressive.css
const pop = (n) => { n.classList.add('pop'); n.addEventListener('animationend', () => n.classList.remove('pop'), { once: true }); };
function renderBrowse(list, ul) {
  const byArtist = new Map();
  list.forEach((s) => { const a = artistOf(s); if (!byArtist.has(a)) byArtist.set(a, []); byArtist.get(a).push(s); });
  if (browseSel !== '__all' && !byArtist.has(browseSel)) browseSel = '__all';
  const nav = $('#artistList');
  nav.textContent = '';
  const row = (key, label, n) => {
    const b = el('button', 'artist' + (key === browseSel ? ' on' : ''));
    b.type = 'button';
    const t = el('span', 'at');
    t.append(el('b', '', label), el('small', '', n + '曲'));
    if (key !== '__all' && needsYomi(key)) t.append(el('em', 'unset', '読み未設定'));
    b.append(t, el('i', 'chev', '›'));
    b.onclick = () => { browseSel = key; browseOpen = true; pushArtist(); renderBrowse(list, ul); $('#browseSongs').scrollTop = 0; pop($('#browse')); };
    return b;
  };
  nav.append(row('__all', 'すべての曲', list.length));
  fillArtists(nav, byArtist, row);
  const songsOf = browseSel === '__all' ? list : byArtist.get(browseSel) || [];
  const head = $('#bsHead');
  head.textContent = '';
  const back = el('button', 'bsback', '‹ アーティスト');
  back.type = 'button';
  back.onclick = () => { browseOpen = false; popArtist(); renderBrowse(list, ul); };
  const meta = el('div', 'bsmeta');
  meta.append(el('small', '', browseSel === '__all' ? 'ライブラリ' : 'アーティスト'), el('h2', '', browseSel === '__all' ? verSel() || 'すべての曲' : browseSel), el('span', '', songsOf.length + '曲'));
  head.append(back, meta);
  $('#browse').style.setProperty('--h', browseSel === '__all' ? 40 : hueOf(browseSel));
  $('#browse').classList.toggle('open', browseOpen);
  ul.textContent = '';
  songsOf.forEach((s) => ul.append(songItem(s)));
  if (!songsOf.length) ul.append(el('li', 'grp', '該当する曲がありません'));
}
function renderLibrary() {
  const v = settings.view;
  const q = $('#search').value.trim().toLowerCase();
  const ul = $('#songList');
  ul.textContent = '';
  ul.className = v.style === 'standard' ? '' : v.style;
  $('#vArtistSort').value = v.artistSort || 'name'; $('#vSort').value = v.sort; $('#vGroup').value = v.group; $('#vStyle').value = v.style; $('#vFilter').value = v.filter; syncChips(); drawVerRow();
  document.querySelectorAll('[data-vf]').forEach((c) => { c.checked = !!v.fields[c.dataset.vf]; });
  const list = songs
    .filter((s) => v.filter === 'all' || (v.filter === 'fav' ? s.fav : v.filter === 'practice' ? s.practice : verSel() ? s.version === verSel() : s.version && s.version !== VER_ORIG))
    .filter((s) => !q || (s.title + ' ' + (s.artist || '') + ' ' + tagsOf(s).join(' ') + ' ' + (s.version || '')).toLowerCase().includes(q))
    .sort(SORTS[v.sort] || SORTS.updated);
  const inBrowse = v.style === 'browse';
  $('#songsPane').classList.toggle('browsing', inBrowse);
  $('#browse').classList.toggle('hidden', !inBrowse);
  if (inBrowse) {
    ul.className = '';
    $('#browseSongs').append(ul);
    renderBrowse(oneEach(list), ul);
    $('#emptyMsg').textContent = songs.length ? '' : 'まだ曲がありません。「＋ 曲を追加」からChordWikiのコード譜を貼り付けてください。';
    return;
  }
  if (ul.parentElement !== $('#songsPane')) $('#songsPane').insertBefore(ul, $('#emptyMsg'));
  if (v.group === 'none') oneEach(list).forEach((s) => ul.append(songItem(s)));
  else {
    const groups = new Map();
    list.forEach((s) => GROUPS[v.group](s).forEach((g) => { if (!groups.has(g)) groups.set(g, []); groups.get(g).push(s); }));
    [...groups.keys()].sort(ja).forEach((g) => {
      const items = oneEach(groups.get(g));
      ul.append(el('li', 'grp', g + '(' + items.length + ')'));
      items.forEach((s) => ul.append(songItem(s)));
    });
  }
  $('#emptyMsg').textContent = songs.length ? (list.length ? '' : '該当する曲がありません') : 'まだ曲がありません。「＋ 曲を追加」からChordWikiのコード譜を貼り付けてください。';
}
// ---------- 新しい画面(Material 3)だけの部品 ----------
// 絞り込みは、元の選択欄(select)を正本にして、チップはそれを動かすだけにする
function syncChips() {
  document.querySelectorAll('.fchips[data-for]').forEach((box) => {
    const sel = $('#' + box.dataset.for);
    if (!box.children.length) [...sel.options].forEach((o) => {
      const b = el('button', '', o.textContent);
      b.type = 'button'; b.dataset.v = o.value;
      b.onclick = () => { sel.value = o.value; sel.dispatchEvent(new Event('change')); syncChips(); };
      box.append(b);
    });
    [...box.children].forEach((b) => { const on = b.dataset.v === sel.value; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  });
}
// 絞り込みの「バージョン」: 選ぶと、下にバージョン名が並ぶ。名前を選ぶと、そのバージョンの曲だけになり、そのまま開ける
function drawVerRow() {
  const used = usedVers(), on = settings.view.filter === 'ver', sel = verSel();
  $('.fchips[data-for=vFilter] [data-v=ver]').classList.toggle('hidden', !used.length && !on);
  $('#verRow').classList.toggle('hidden', !on);
  const mk = (label, fn, active) => { const b = el('button', active ? 'on' : '', label); b.type = 'button'; if (active != null) b.setAttribute('aria-pressed', active); b.onclick = fn; return b; };
  $('#verRow').replaceChildren(...used.map(([n, c]) => mk(n + ' ' + c, () => {
    settings.view.ver = n === sel ? '' : n;
    browseSel = '__all';
    if (settings.view.ver && !browseOpen) { browseOpen = true; pushArtist(); } // 幅が狭いときも、すぐ曲の一覧を出す
    applySettings();
    renderLibrary();
  }, n === sel)), mk('名前を編集', openVerNames));
}
document.querySelectorAll('.tunebtn').forEach((b) => { b.onclick = () => b.setAttribute('aria-expanded', $('#' + b.dataset.pane).classList.toggle('tools-open')); });
$('#btnLibMenu').onclick = () => $('#libMenu').showModal();
Object.entries({ lmBackup: openBackup, lmRefresh: refreshApp, lmTheme: () => $('.themebtn').click(), lmUi: () => openDesigns() })
  .forEach(([id, fn]) => { $('#' + id).onclick = () => { $('#libMenu').close(); fn(); }; });
$('#search').oninput = renderLibrary;
['vArtistSort', 'repArtistSort'].forEach((id) => $('#' + id).addEventListener('change', () => { settings.view.artistSort = $('#' + id).value; applySettings(); renderLibrary(); renderRep(); }));
['vSort', 'vGroup', 'vStyle', 'vFilter'].forEach((id) => $('#' + id).addEventListener('change', () => {
  if (id === 'vFilter') settings.view.ver = '';
  settings.view[{ vSort: 'sort', vGroup: 'group', vStyle: 'style', vFilter: 'filter' }[id]] = $('#' + id).value;
  applySettings();
  renderLibrary();
}));
document.querySelectorAll('[data-vf]').forEach((c) => c.addEventListener('change', () => {
  settings.view.fields[c.dataset.vf] = c.checked;
  applySettings();
  renderLibrary();
}));
function setTab(t) {
  settings.view.tab = t;
  applySettings();
  $('#tabSongs').classList.toggle('on', t === 'songs');
  $('#tabSets').classList.toggle('on', t === 'sets');
  $('#tabRep').classList.toggle('on', t === 'rep');
  $('#repPane').classList.toggle('hidden', t !== 'rep');
  $('#tabTrash').classList.toggle('on', t === 'trash');
  $('#songsPane').classList.toggle('hidden', t !== 'songs');
  $('#setsPane').classList.toggle('hidden', t !== 'sets');
  $('#trashPane').classList.toggle('hidden', t !== 'trash');
}
$('#tabSongs').onclick = () => setTab('songs');
$('#tabSets').onclick = () => setTab('sets');
$('#tabRep').onclick = () => setTab('rep');
$('#tabTrash').onclick = () => setTab('trash');

// ---------- 曲の操作(カードの「⋯」で出るメニュー) ----------
let menuSong = null;
function openSongMenu(s) {
  menuSong = s;
  $('#smTitle').textContent = s.title || '無題';
  const nv = versHere(s).length;
  $('#smMeta').textContent = [s.artist, ...(nv > 1 ? [nv + 'バージョン'] : [s.version, s.key && 'Key ' + s.key, '出典: ' + siteOf(s)])].filter(Boolean).join(' / ');
  $('#smVer').classList.toggle('hidden', nv < 2 && !s.version);
  $('#smFav').textContent = s.fav ? '★ お気に入りを解除' : '☆ お気に入りに追加';
  $('#smPractice').textContent = s.practice ? '練習中を解除' : '練習中にする';
  $('#songMenu').showModal();
}
const smDo = (fn) => () => { $('#songMenu').close(); fn(menuSong); };
// 1つのバージョンだけを扱う操作は、先にどれかを選んでもらう
const smDoVer = (hint, fn) => smDo(async (s) => { const v = verSel() ? s : await pickVersion(s, hint); if (v) fn(v); });
$('#smOpen').onclick = smDo((s) => (verSel() ? openSong(s.id) : openPicked(s)));
$('#smVer').onclick = smDoVer('名前を変えるバージョンを選びます', async (s) => {
  const name = await askVersion('バージョン名を変更', versionsOf(s).filter((x) => x.id !== s.id), verLabel(s));
  if (!name) return;
  s.version = name; s.updatedAt = Date.now();
  await db.putSong(s);
  await loadLibrary();
  toast('バージョン名を「' + name + '」にしました');
});
$('#smFav').onclick = smDo((s) => toggleFlag(s, 'fav'));
$('#smPractice').onclick = smDo((s) => toggleFlag(s, 'practice'));
$('#smRename').onclick = smDo((s) => openRename(s));
$('#smSet').onclick = smDoVer('セットリストに追加するバージョンを選びます', (s) => openAddSet(s));
$('#smDup').onclick = smDoVer('複製するバージョンを選びます', (s) => dupSong(s));
$('#smDelete').onclick = smDoVer('削除するバージョンを選びます', (s) => trashSong(s));
function openRename(s) {
  menuSong = s;
  $('#rnTitle').value = s.title || '';
  $('#rnArtist').value = s.artist || '';
  $('#rnTags').value = tagsOf(s).join(',');
  $('#renameDlg').showModal();
}
const parseTags = (txt) => [...new Set(txt.split(/[,、，\s]+/).map((t) => t.trim().replace(/^#/, '')).filter(Boolean))];
$('#rnSave').onclick = async () => {
  const s = menuSong;
  s.title = $('#rnTitle').value.trim() || '無題';
  s.artist = $('#rnArtist').value.trim();
  s.tags = parseTags($('#rnTags').value);
  s.updatedAt = Date.now();
  await db.putSong(s);
  await shareInfo(s);
  $('#renameDlg').close();
  await loadLibrary();
  toast('変更しました');
};
async function dupSong(s) {
  const c = JSON.parse(JSON.stringify(s));
  delete c.verOf; delete c.version; // 複製は、別の曲として扱う
  c.id = uid(); c.title = (c.title || '無題') + '(コピー)'; c.createdAt = c.updatedAt = Date.now();
  await db.putSong(c);
  await loadLibrary();
  toast('複製しました');
}
// 削除は、まず「削除した曲」に移す(あとで戻せる)。完全に削除するのは、そこから
async function trashSong(s) {
  s.deletedAt = Date.now();
  s.updatedAt = Date.now();
  await db.putSong(s);
  await loadLibrary();
  toast('「' + fullTitle(s) + '」を削除した曲に移しました');
}
async function restoreSong(s) {
  delete s.deletedAt;
  s.updatedAt = Date.now();
  await db.putSong(s);
  await loadLibrary();
  toast('「' + fullTitle(s) + '」を元に戻しました');
}
// 完全に削除(元に戻せない)。ほかの端末にも「削除」が伝わる
async function deleteSongById(id) {
  await db.deleteSong(id);
  markDeleted(id);
  for (const set of setlists.filter((x) => x.songIds.includes(id) || (x.stock || []).some((e) => e.id === id))) {
    set.songIds = set.songIds.filter((x) => x !== id);
    set.stock = (set.stock || []).filter((e) => e.id !== id);
    if (set.overrides) delete set.overrides[id];
    set.updatedAt = Date.now();
    await db.putSetlist(set);
  }
}
function renderTrash() {
  const ul = $('#trashList');
  ul.textContent = '';
  trash.forEach((s) => {
    const li = el('li');
    const box = el('div', 'grow');
    box.append(el('b', '', fullTitle(s)));
    box.append(el('small', '', [s.artist, '削除: ' + new Date(s.deletedAt).toLocaleDateString('ja-JP')].filter(Boolean).join(' / ')));
    li.append(box);
    const back = el('button', '', '戻す');
    back.type = 'button';
    back.onclick = () => restoreSong(s);
    const gone = el('button', 'danger', '完全に削除');
    gone.type = 'button';
    gone.onclick = async () => {
      if (!confirm('「' + fullTitle(s) + '」を完全に削除します。元に戻せません。よろしいですか?')) return;
      await deleteSongById(s.id);
      await loadLibrary();
      toast('完全に削除しました');
    };
    li.append(back, gone);
    ul.append(li);
  });
  $('#trashEmpty').textContent = trash.length ? '' : '削除した曲はありません。曲を左へスワイプして「削除」を押すと、ここに入ります。';
  $('#trashAll').classList.toggle('hidden', !trash.length);
  $('#tabTrash span').textContent = '削除した曲' + (trash.length ? '(' + trash.length + ')' : '');
}
$('#trashAll').onclick = async () => {
  if (!confirm('削除した曲 ' + trash.length + '件を、すべて完全に削除します。元に戻せません。よろしいですか?')) return;
  for (const s of [...trash]) await deleteSongById(s.id);
  await loadLibrary();
  toast('削除した曲を空にしました');
};

// ---------- セットリスト ----------
let curSetId = null;
let nameDlgDone = null;
// 当日の担当(パート)。入力した名前のものだけ表示する
const PARTS = ['Vo.', 'Gt.', 'Ba.', 'Dr.', 'Key.', 'Other'];
const partOrder = (m) => PARTS.indexOf(m.part);
function addMemberRow(box, m = {}) {
  const row = el('div', 'mrow');
  const sel = el('select', 'mpart');
  PARTS.forEach((p) => { const o = el('option', '', p); o.value = p; sel.append(o); });
  const used = [...box.querySelectorAll('.mpart')].map((x) => x.value);
  sel.value = m.part || PARTS.find((p) => !used.includes(p)) || 'Other';
  const name = el('input', 'mname');
  name.placeholder = '名前'; name.value = m.name || '';
  const label = el('input', 'mlabel');
  label.placeholder = '役割(例: Cho.)'; label.value = m.label || '';
  const sync = () => label.classList.toggle('hidden', sel.value !== 'Other');
  sel.onchange = sync;
  sync();
  const del = el('button', 'danger', '✕');
  del.type = 'button'; del.title = 'この担当を外す';
  del.onclick = () => row.remove();
  row.append(sel, name, label, del);
  box.append(row);
}
$('#ndAddMember').onclick = () => addMemberRow($('#ndMembers'));
const readMembers = (box) => [...box.querySelectorAll('.mrow')]
  .map((r) => ({ part: r.querySelector('.mpart').value, name: r.querySelector('.mname').value.trim(), label: r.querySelector('.mlabel').value.trim() }))
  .filter((m) => m.name)
  .sort((a, b) => partOrder(a) - partOrder(b));
const collectMembers = () => readMembers($('#ndMembers'));
const memberText = (m) => (m.part === 'Other' && m.label ? m.label : m.part) + ' ' + m.name;
// セットリストのメンバー表(set.members: パートごとに複数人)から、曲ごとに担当を選ぶ(set.songMembers[曲ID])
const ownMembers = (set, id) => (set.songMembers && set.songMembers[id]) || null;
const membersFor = (set, id) => ownMembers(set, id) || [];
const memKey = (m) => [m.part, m.name, m.label || ''].join('|');
function memberChips(members, cls = '') {
  const row = el('div', 'chiprow members ' + cls);
  (members || []).forEach((m) => row.append(el('span', 'chip member', memberText(m))));
  return row;
}

function askName(title, initial, done, date = '', members = []) {
  $('#ndTitle').textContent = title;
  $('#ndName').value = initial || '';
  $('#ndDate').value = date || '';
  $('#ndMembers').textContent = '';
  members.forEach((m) => addMemberRow($('#ndMembers'), m));
  nameDlgDone = done;
  $('#nameDlg').showModal();
}
$('#ndSave').onclick = async () => {
  const name = $('#ndName').value.trim();
  if (!name) return toast('名前を入力してください');
  $('#nameDlg').close();
  await nameDlgDone(name, $('#ndDate').value, collectMembers());
};
async function createSet(name, songIds = [], date = '', members = []) {
  const set = { id: uid(), name, date, members, songIds, createdAt: Date.now(), updatedAt: Date.now() };
  await db.putSetlist(set);
  await loadLibrary();
  return set;
}
// 本番日(YYYY-MM-DD)の表示。カレンダーで選んだ日付を、曜日つきで見せる
const WEEK = ['日', '月', '火', '水', '木', '金', '土'];
const toDate = (d) => { const [y, m, dd] = d.split('-').map(Number); return new Date(y, m - 1, dd); };
const fmtDate = (d) => { if (!d) return ''; const t = toDate(d); return `${t.getFullYear()}/${String(t.getMonth() + 1).padStart(2, '0')}/${String(t.getDate()).padStart(2, '0')}(${WEEK[t.getDay()]})`; };
const daysUntil = (d) => { const n = new Date(); n.setHours(0, 0, 0, 0); return Math.round((toDate(d) - n) / 86400000); };
const dateBadge = (d) => { if (!d) return ''; const n = daysUntil(d); return n > 0 ? 'あと' + n + '日' : n === 0 ? '本番当日' : '終了'; };
// 並び順: これから(近い順) → 日付なし(更新順) → 終了(新しい順)
const setRank = (x) => (!x.date ? 1 : daysUntil(x.date) >= 0 ? 0 : 2);
const setSort = (a, b) => setRank(a) - setRank(b) || (setRank(a) === 0 ? a.date.localeCompare(b.date) : setRank(a) === 2 ? b.date.localeCompare(a.date) : (b.updatedAt || 0) - (a.updatedAt || 0));

function renderSets() {
  const ul = $('#setList');
  ul.textContent = '';
  [...setlists].sort(setSort).forEach((set) => {
    const li = el('li');
    const box = el('div', 'grow');
    box.append(el('b', '', set.name));
    const n = set.songIds.filter((id) => songs.some((x) => x.id === id)).length;
    box.append(el('small', '', [set.date && '本番 ' + fmtDate(set.date), n + '曲'].filter(Boolean).join(' ・ ')));
    li.append(box);
    if ((set.members || []).length) box.append(memberChips(set.members));
    if (set.date) li.append(el('span', 'datebadge ' + (daysUntil(set.date) < 0 ? 'past' : daysUntil(set.date) === 0 ? 'today' : ''), dateBadge(set.date)));
    li.onclick = () => openSetView(set.id);
    ul.append(li);
  });
  $('#setEmpty').textContent = setlists.length ? '' : 'セットリストがありません。「＋ 新しいセットリスト」で、ライブや練習などの用途ごとに曲を並べられます。';
}
$('#setNew').onclick = () => askName('新しいセットリスト', '', async (name, date, members) => { const set = await createSet(name, [], date, members); openSetView(set.id); });

function openSetView(id) {
  curSetId = id;
  if (!(history.state && history.state.v === 'set')) history.pushState({ v: 'set' }, '');
  showView('setView');
  renderSetView();
}
let svSelectMode = false;
const svSel = new Set();
function renderSetView() {
  const set = setlists.find((x) => x.id === curSetId);
  if (!set) { showView('library'); return; }
  $('#svSelect').classList.toggle('on', svSelectMode);
  $('#svBar').classList.toggle('hidden', !svSelectMode);
  $('#svTitle').textContent = set.name;
  const items = set.songIds.map((id) => songs.find((s) => s.id === id)).filter(Boolean);
  const mbox = $('#svMembers');
  mbox.textContent = '';
  if ((set.members || []).length) { mbox.append(el('small', 'mlabelsmall', 'メンバー表(曲ごとに、この中から担当を選びます)')); mbox.append(memberChips(set.members)); }
  $('#svMeta').textContent = [set.date && '本番 ' + fmtDate(set.date) + '(' + dateBadge(set.date) + ')', items.length + '曲', stockEntries(set).length ? '保管庫 ' + stockEntries(set).length + '曲' : ''].filter(Boolean).join(' ・ ');
  const ol = $('#svList');
  ol.textContent = '';
  items.forEach((song, i) => {
    const li = el('li');
    li.dataset.id = song.id;
    if (svSelectMode) {
      const cb = el('input', 'svcb');
      cb.type = 'checkbox'; cb.checked = svSel.has(song.id);
      cb.onclick = (e) => e.stopPropagation();
      cb.onchange = () => { if (cb.checked) svSel.add(song.id); else svSel.delete(song.id); updateSvBar(); };
      li.append(cb);
      li.append(el('span', 'ord', '')); // タップした順番(updateSvBar で更新)
    } else {
      const grip = el('span', 'drag', '⠿'); // つかんで上下にドラッグすると、順番を入れ替えられる
      grip.title = 'ドラッグして並べ替え';
      li.append(grip);
    }
    li.append(el('span', 'no', String(i + 1)));
    const box = el('div', 'grow');
    box.append(el('b', '', song.title));
    const m = [verName(song), song.artist, song.key && 'Key ' + song.key].filter(Boolean).join(' / ');
    if (m) box.append(el('small', '', m));
    li.append(box);
    const mk = (label, title, fn, cls) => {
      const b = el('button', cls || '', label);
      b.type = 'button'; b.title = title;
      b.onclick = (e) => { e.stopPropagation(); fn(); };
      return b;
    };
    const ov = set.overrides && set.overrides[song.id];
    const kc = [ov && ov.transpose != null ? '移調 ' + (ov.transpose > 0 ? '+' : '') + ov.transpose + (song.key ? '(' + transposeChord(song.key, ov.transpose, song.accidental || 'auto') + ')' : '') : '', ov && ov.capo != null ? 'Capo ' + ov.capo : ''].filter(Boolean).join(' / ');
    if (kc) box.append(el('small', 'keyinfo', 'このセット: ' + kc));
    const own = ownMembers(set, song.id);
    if (own && own.length) box.append(memberChips(own));
    li.append(
      mk('担当', 'この曲の担当', () => openSongMembers([song.id])),
      mk('キー', 'キー・カポ(このセットリストだけ)', () => openKeyDlg(song)),
      mk('▲', '上へ', () => moveInSet(song.id, -1)),
      mk('▼', '下へ', () => moveInSet(song.id, 1)),
      mk('保管', '保管庫へ(手書き・省略などの編集を、残したまま、置いておく)', () => stockSongs([song.id]), 'stockbtn'),
      mk('✕', 'セットリストから外す(このセットリスト専用の編集も、消える)', () => removeFromSet(song.id), 'danger'),
    );
    li.onclick = () => {
      if (svSelectMode) { const cb = li.querySelector('.svcb'); cb.checked = !cb.checked; cb.onchange(); return; }
      openSong(song.id, { setId: set.id });
    };
    ol.append(li);
  });
  if (!svSelectMode) enableDrag(ol);
  renderStock(set);
  updateSvBar();
  $('#svEmpty').textContent = items.length ? '' : 'まだ曲がありません。「＋ 曲を追加」で、ライブラリから選んで追加します。';
}
// 複数の曲を選んで、担当をまとめて設定する
function updateSvBar() {
  const order = [...svSel]; // Set は、入れた順(=タップした順)を覚えている
  $('#svCount').textContent = svSel.size + '曲を選択中(タップした順に番号が付きます)';
  ['svBulk', 'svBulkReset', 'svOrder', 'svRemove'].forEach((id) => { $('#' + id).disabled = !svSel.size; });
  document.querySelectorAll('#svList li').forEach((li) => {
    const o = li.querySelector('.ord');
    if (!o) return;
    const n = order.indexOf(li.dataset.id) + 1;
    o.textContent = n || '';
    o.classList.toggle('on', !!n);
  });
}
// 並べ替え(ドラッグ): 左端の「⠿」をつかんで、上下に動かす。指を離した位置で順番が決まる
// セットリストの曲を、つかんで(左端の「⠿」)ドラッグして並べ替える。
// つかんだ曲は、指にぴったり付いてきて、ほかの曲は、場所をあけるように、すっと動く(ドラッグ中は、並べ替えずに、見た目だけ動かし、離したときに、まとめて確定する)
function enableDrag(ol) {
  ol.querySelectorAll('.drag').forEach((grip) => {
    grip.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      const items = [...ol.children];
      const li = grip.closest('li');
      const from = items.indexOf(li);
      if (from < 0 || items.length < 2) return;
      const scroller = ol.closest('.libbody');
      const base = ol.getBoundingClientRect().top;
      const rects = items.map((it) => { const r = it.getBoundingClientRect(); return { top: r.top - base, h: r.height }; });
      const gap = rects.length > 1 ? Math.max(0, rects[1].top - rects[0].top - rects[0].h) : 0;
      const startY = e.clientY, startScroll = scroller.scrollTop;
      let lastY = startY;
      let to = from;
      let tops = rects.map((r) => r.top); // 並べ替えたあとの、各曲の位置
      try { grip.setPointerCapture(e.pointerId); } catch {}
      try { navigator.vibrate && navigator.vibrate(12); } catch {}
      ol.classList.add('sorting');
      li.classList.add('dragging');
      const dyNow = () => (lastY - startY) + (scroller.scrollTop - startScroll);
      const layout = () => {
        const dy = dyNow();
        li.style.transform = `translateY(${dy}px) scale(1.02)`;
        const c = rects[from].top + rects[from].h / 2 + dy; // つかんだ曲の中心
        const others = items.map((_, i) => i).filter((i) => i !== from);
        let acc = rects[0].top;
        let k = 0; // 並べ替え後の順番で、位置を積み上げる
        to = 0;
        for (const i of others) { // つかんだ曲より、上に置かれる曲の数を数える
          const mid = rects[i].top + rects[i].h / 2;
          if (mid < c) to++;
        }
        const order = [...others.slice(0, to), from, ...others.slice(to)];
        tops = [];
        order.forEach((i) => { tops[i] = acc; acc += rects[i].h + gap; k++; });
        items.forEach((it, i) => { if (i !== from) it.style.transform = `translateY(${tops[i] - rects[i].top}px)`; });
      };
      let timer = 0;
      const autoScroll = () => {
        const r = scroller.getBoundingClientRect();
        const dir = lastY < r.top + 70 ? -1 : lastY > r.bottom - 70 ? 1 : 0;
        if (dir) { scroller.scrollTop += dir * 14; layout(); }
      };
      const move = (ev) => { lastY = ev.clientY; layout(); };
      const up = () => {
        grip.removeEventListener('pointermove', move);
        grip.removeEventListener('pointerup', up);
        grip.removeEventListener('pointercancel', up);
        clearInterval(timer);
        li.classList.remove('dragging');
        li.classList.add('settling');
        li.style.transform = `translateY(${tops[from] - rects[from].top}px)`; // 空いた場所へ、すっと収まる
        setTimeout(async () => {
          const order = items.map((_, i) => i).filter((i) => i !== from);
          order.splice(to, 0, from);
          const ids = order.map((i) => items[i].dataset.id);
          const set = setlists.find((x) => x.id === curSetId);
          const rest = set.songIds.filter((id) => !ids.includes(id)); // 表示されていない曲は、末尾に残す
          if (ids.some((id, i) => id !== set.songIds[i])) { set.songIds = [...ids, ...rest]; await saveSet(set); }
          ol.classList.remove('sorting');
          renderSetView();
        }, 190);
      };
      grip.addEventListener('pointermove', move);
      grip.addEventListener('pointerup', up);
      grip.addEventListener('pointercancel', up);
      timer = setInterval(autoScroll, 30);
      layout();
    });
  });
}
$('#svSelect').onclick = () => { svSelectMode = !svSelectMode; svSel.clear(); renderSetView(); };
$('#svDone').onclick = () => { svSelectMode = false; svSel.clear(); renderSetView(); };
$('#svSelAll').onclick = () => {
  const set = setlists.find((x) => x.id === curSetId);
  const all = set.songIds.filter((id) => songs.some((x) => x.id === id));
  if (svSel.size === all.length) svSel.clear(); else all.forEach((id) => svSel.add(id));
  renderSetView();
};
$('#svBulk').onclick = () => openSongMembers([...svSel]);
// タップした順に並べ替える: 選んだ曲を、タップした順で先頭に置き、残りの曲はいまの順で続ける
$('#svOrder').onclick = async () => {
  const set = setlists.find((x) => x.id === curSetId);
  const picked = [...svSel].filter((id) => set.songIds.includes(id));
  set.songIds = [...picked, ...set.songIds.filter((id) => !svSel.has(id))];
  await saveSet(set);
  svSel.clear();
  renderSetView();
  toast('タップした順に、' + picked.length + '曲を先頭へ並べ替えました');
};
$('#svRemove').onclick = async () => {
  const set = setlists.find((x) => x.id === curSetId);
  if (!confirm('選んだ' + svSel.size + '曲を、セットリストから外します(曲そのものは消えません)。\nこのセットリスト専用の編集(手書き・省略・キー・担当)も、消えます。残したいときは、「選んだ曲を保管庫へ」を使ってください。よろしいですか?')) return;
  set.songIds = set.songIds.filter((id) => !svSel.has(id));
  [...svSel].forEach((id) => { if (set.overrides) delete set.overrides[id]; if (set.songMembers) delete set.songMembers[id]; });
  await saveSet(set);
  svSel.clear();
  renderSetView();
  toast('セットリストから外しました');
};
$('#svBulkReset').onclick = async () => {
  const set = setlists.find((x) => x.id === curSetId);
  if (set.songMembers) [...svSel].forEach((id) => delete set.songMembers[id]);
  await saveSet(set);
  renderSetView();
  toast('選んだ曲の担当を、メンバー表に戻しました');
};
// 曲ごとの担当の選択(1曲でも、選んだ複数曲でも使う)。候補は、セットリストのメンバー表
let memTargets = [];
let memPicked = new Set();
function openSongMembers(ids) {
  memTargets = ids;
  const set = setlists.find((x) => x.id === curSetId);
  const names = ids.map((id) => songs.find((x) => x.id === id)).filter(Boolean).map(fullTitle);
  $('#mdTitle').textContent = ids.length > 1 ? '選んだ' + ids.length + '曲の担当' : '「' + names[0] + '」の担当';
  $('#mdHint').textContent = ids.length > 1 ? 'メンバー表から選んだ人を、選んだすべての曲に設定します(曲ごとの既存の指定は置き換わります)。' : 'メンバー表から、この曲の担当をタップして選びます(同じパートで複数人も選べます)。';
  memPicked = new Set(ids.length === 1 ? membersFor(set, ids[0]).map(memKey) : []);
  $('#mdPart').textContent = '';
  PARTS.forEach((p) => { const o = el('option', '', p); o.value = p; $('#mdPart').append(o); });
  renderMemChips();
  $('#memDlg').showModal();
}
function renderMemChips() {
  const set = setlists.find((x) => x.id === curSetId);
  const box = $('#mdChips');
  box.textContent = '';
  const master = [...(set.members || [])].sort((a, b) => partOrder(a) - partOrder(b));
  if (!master.length) box.append(el('p', 'hint', 'メンバー表が空です。下の欄から、パートと名前を追加してください。'));
  PARTS.forEach((part) => {
    const group = master.filter((m) => m.part === part);
    if (!group.length) return;
    const row = el('div', 'mgrow');
    row.append(el('span', 'mgname', part));
    group.forEach((m) => {
      const b = el('button', 'mchip' + (memPicked.has(memKey(m)) ? ' on' : ''), (m.part === 'Other' && m.label ? m.label + ' ' : '') + m.name);
      b.type = 'button';
      b.onclick = () => { const k = memKey(m); if (memPicked.has(k)) memPicked.delete(k); else memPicked.add(k); renderMemChips(); };
      row.append(b);
    });
    box.append(row);
  });
}
$('#mdAddNew').onclick = async () => {
  const name = $('#mdName').value.trim();
  if (!name) return toast('名前を入力してください');
  const set = setlists.find((x) => x.id === curSetId);
  const m = { part: $('#mdPart').value, name, label: '' };
  if (!(set.members || []).some((x) => memKey(x) === memKey(m))) set.members = [...(set.members || []), m];
  await saveSet(set);
  memPicked.add(memKey(m));
  $('#mdName').value = '';
  renderMemChips();
};
$('#mdSave').onclick = async () => {
  const set = setlists.find((x) => x.id === curSetId);
  const members = (set.members || []).filter((m) => memPicked.has(memKey(m))).sort((a, b) => partOrder(a) - partOrder(b));
  set.songMembers = set.songMembers || {};
  memTargets.forEach((id) => { set.songMembers[id] = members; });
  await saveSet(set);
  $('#memDlg').close();
  renderSetView();
  toast(memTargets.length > 1 ? memTargets.length + '曲の担当を設定しました' : '担当を設定しました');
};
$('#mdReset').onclick = async () => {
  const set = setlists.find((x) => x.id === curSetId);
  if (set.songMembers) memTargets.forEach((id) => delete set.songMembers[id]);
  await saveSet(set);
  $('#memDlg').close();
  renderSetView();
  toast('担当の指定を消しました');
};
async function saveSet(set) {
  set.updatedAt = Date.now();
  await db.putSetlist(set);
  setlists = (await db.allSetlists()).sort((x, y) => (y.updatedAt || 0) - (x.updatedAt || 0));
  renderSets();
}
// セットリストごとのキー・カポ
let keySong = null;
let keyTr = 0;
function openKeyDlg(song) {
  keySong = song;
  const set = setlists.find((x) => x.id === curSetId);
  const ov = (set.overrides && set.overrides[song.id]) || {};
  keyTr = ov.transpose != null ? ov.transpose : song.transpose || 0;
  $('#kdSong').textContent = fullTitle(song) + (song.key ? '(原調 ' + song.key + ')' : '');
  $('#kdCapo').value = ov.capo != null ? ov.capo : song.capo || 0;
  updateKeyDlg();
  $('#keyDlg').showModal();
}
function updateKeyDlg() {
  $('#kdTr').textContent = keyTr ? (keyTr > 0 ? '+' : '') + keyTr : '原調';
  $('#kdResult').textContent = keySong.key ? 'このセットのキー: ' + transposeChord(keySong.key, keyTr, keySong.accidental || 'auto') : '';
}
$('#kdUp').onclick = () => { keyTr = wrap12(keyTr + 1); updateKeyDlg(); };
$('#kdDown').onclick = () => { keyTr = wrap12(keyTr - 1); updateKeyDlg(); };
$('#kdSave').onclick = async () => {
  const set = setlists.find((x) => x.id === curSetId);
  set.overrides = set.overrides || {};
  set.overrides[keySong.id] = { transpose: keyTr, capo: Math.max(0, Math.min(12, Number($('#kdCapo').value) || 0)) };
  await saveSet(set);
  $('#keyDlg').close();
  renderSetView();
};
$('#kdReset').onclick = async () => {
  const set = setlists.find((x) => x.id === curSetId);
  if (set.overrides) delete set.overrides[keySong.id];
  await saveSet(set);
  $('#keyDlg').close();
  renderSetView();
  toast('曲本来のキー・カポに戻しました');
};
async function moveInSet(songId, d) {
  const set = setlists.find((x) => x.id === curSetId);
  const ids = set.songIds.filter((id) => songs.some((s) => s.id === id));
  const i = ids.indexOf(songId);
  const j = i + d;
  if (j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  set.songIds = ids;
  await saveSet(set);
  renderSetView();
}
// 保管庫: いまは演奏しない曲を、このセットリスト専用の編集(手書き・省略・キー・担当)を残したまま、置いておく
const stockEntries = (set) => (set.stock || []).filter((e) => songs.some((s) => s.id === e.id));
function editSummary(set, songId) { // 残っている編集の、まとめ
  const ov = (set.overrides && set.overrides[songId]) || {};
  const song = songs.find((x) => x.id === songId) || {};
  const chips = [];
  if ((ov.ink || []).length) chips.push('手書き ' + new Set(ov.ink.map((st) => st.g || st.id)).size);
  const sk = (ov.skipLines || []).length + (ov.skipBars || []).length;
  if (sk) chips.push('省略 ' + sk);
  if (ov.transpose != null || ov.capo != null) chips.push('キー ' + [ov.transpose != null ? (ov.transpose > 0 ? '+' : '') + ov.transpose : '', ov.capo != null ? 'Capo ' + ov.capo : ''].filter(Boolean).join(' '));
  if (set.songMembers && set.songMembers[songId]) chips.push('担当');
  if ((song.memos || []).length) chips.push('メモ ' + song.memos.length);
  if ((song.scores || []).length) chips.push('楽譜 ' + song.scores.length);
  return chips;
}
async function stockSongs(ids) {
  const set = setlists.find((x) => x.id === curSetId);
  if (!set) return;
  const order = [...set.songIds];
  set.stock = set.stock || [];
  ids.forEach((id) => {
    const from = order.indexOf(id);
    if (from < 0) return;
    set.stock = set.stock.filter((e) => e.id !== id);
    set.stock.push({ id, at: Date.now(), from });
  });
  set.songIds = set.songIds.filter((id) => !ids.includes(id));
  await saveSet(set);
  svSel.clear();
  renderSetView();
  toast(ids.length + '曲を、保管庫へ入れました(手書き・省略などの編集は、残っています)');
}
async function unstockSong(id) {
  const set = setlists.find((x) => x.id === curSetId);
  const e = (set.stock || []).find((x) => x.id === id);
  if (!e) return;
  set.stock = set.stock.filter((x) => x.id !== id);
  if (!set.songIds.includes(id)) set.songIds.splice(Math.min(Math.max(0, e.from || 0), set.songIds.length), 0, id); // 元の位置へ
  await saveSet(set);
  renderSetView();
  toast('保管庫から、セットリストに戻しました');
}
async function dropStock(id) {
  const set = setlists.find((x) => x.id === curSetId);
  const song = songs.find((x) => x.id === id);
  if (!confirm('「' + (song ? fullTitle(song) : '') + '」を、保管庫から完全に外します。\nこのセットリスト専用の編集(手書き・省略・キー・担当)も、消えます(曲そのものや、曲のメモは、消えません)。よろしいですか?')) return;
  set.stock = (set.stock || []).filter((x) => x.id !== id);
  if (set.overrides) delete set.overrides[id];
  if (set.songMembers) delete set.songMembers[id];
  await saveSet(set);
  renderSetView();
}
function renderStock(set) {
  const list = stockEntries(set);
  $('#svStock').classList.toggle('hidden', !list.length);
  $('#svStockN').textContent = list.length ? '(' + list.length + '曲)' : '';
  const ul = $('#svStockList');
  ul.textContent = '';
  list.forEach((e) => {
    const song = songs.find((x) => x.id === e.id);
    const li = el('li');
    const box = el('div', 'grow');
    box.append(el('b', '', song.title));
    box.append(el('small', '', [verName(song), song.artist, song.key && 'Key ' + song.key].filter(Boolean).join(' / ')));
    const chips = editSummary(set, e.id);
    if (chips.length) { const r = el('div', 'chiprow'); chips.forEach((c) => r.append(el('span', 'chip', c))); box.append(r); }
    const back = el('button', 'primary', '戻す');
    back.type = 'button'; back.title = '元の位置に戻す';
    back.onclick = () => unstockSong(e.id);
    const drop = el('button', 'danger', '完全に外す');
    drop.type = 'button';
    drop.onclick = () => dropStock(e.id);
    li.append(box, back, drop);
    li.onclick = () => openSong(e.id, { setId: set.id }); // 保管庫の曲も、編集(手書きなど)を確認できる
    ul.append(li);
  });
}
$('#svStockBtn').onclick = () => { if (svSel.size) stockSongs([...svSel]); };
async function removeFromSet(songId) {
  const set = setlists.find((x) => x.id === curSetId);
  const song = songs.find((x) => x.id === songId);
  const has = editSummary(set, songId).filter((c) => !/^(メモ|楽譜)/.test(c));
  if (!confirm('「' + (song ? fullTitle(song) : '') + '」を、セットリストから外します。' + (has.length ? '\nこのセットリスト専用の編集(' + has.join('・') + ')も、消えます。残したいときは、「保管」を使ってください。' : '') + '\nよろしいですか?')) return;
  set.songIds = set.songIds.filter((id) => id !== songId);
  if (set.overrides) delete set.overrides[songId];
  if (set.songMembers) delete set.songMembers[songId];
  await saveSet(set);
  renderSetView();
}
$('#svBack').onclick = () => { if (history.state && history.state.v === 'set') history.back(); else { showView('library'); } };
$('#svRename').onclick = () => {
  const set = setlists.find((x) => x.id === curSetId);
  askName('セットリストの名前・本番日・担当を変更', set.name, async (name, date, members) => { set.name = name; set.date = date; set.members = members;
    const keys = new Set(members.map(memKey)); // メンバー表から外した人は、曲ごとの担当からも外す
    Object.keys(set.songMembers || {}).forEach((id) => { set.songMembers[id] = set.songMembers[id].filter((m) => keys.has(memKey(m))); });
    await saveSet(set); renderSetView(); }, set.date, set.members || []);
};
$('#svDelete').onclick = async () => {
  const set = setlists.find((x) => x.id === curSetId);
  if (!confirm('セットリスト「' + set.name + '」を削除します(曲は消えません)。よろしいですか?')) return;
  await db.deleteSetlist(set.id);
  markDeleted(set.id);
  await loadLibrary();
  $('#svBack').click();
  toast('削除しました');
};
// 曲を選んで追加
$('#svAdd').onclick = () => { $('#pkSearch').value = ''; renderPick(); $('#pickDlg').showModal(); };
function renderPick() {
  const set = setlists.find((x) => x.id === curSetId);
  const q = $('#pkSearch').value.trim().toLowerCase();
  const ul = $('#pkList');
  const checked = new Set([...ul.querySelectorAll('input:checked')].map((i) => i.value));
  ul.textContent = '';
  songs.filter((s) => !set.songIds.includes(s.id) && (!q || (s.title + ' ' + (s.artist || '') + ' ' + verName(s)).toLowerCase().includes(q))).sort(SORTS.title).forEach((s) => {
    const li = el('li');
    const lb = el('label');
    const cb = el('input');
    cb.type = 'checkbox'; cb.value = s.id; cb.checked = checked.has(s.id);
    lb.append(cb, el('span', '', fullTitle(s) + (s.artist ? '  — ' + s.artist : '')));
    li.append(lb);
    ul.append(li);
  });
  if (!ul.children.length) ul.append(el('li', 'hint', '追加できる曲がありません'));
}
$('#pkSearch').oninput = renderPick;
$('#pkAdd').onclick = async () => {
  const ids = [...$('#pkList').querySelectorAll('input:checked')].map((i) => i.value);
  if (!ids.length) return toast('曲を選んでください');
  const set = setlists.find((x) => x.id === curSetId);
  set.stock = (set.stock || []).filter((e) => !ids.includes(e.id)); // 保管庫にある曲を選んだときは、保管庫から出す(編集は、残ったまま)
  set.songIds = [...set.songIds, ...ids.filter((id) => !set.songIds.includes(id))];
  await saveSet(set);
  $('#pickDlg').close();
  renderSetView();
};
// 曲のメニューから、セットリストへ追加
function openAddSet(s) {
  menuSong = s;
  $('#asSong').textContent = '「' + fullTitle(menuSong) + '」を追加するセットリストを選びます';
  const ul = $('#asList');
  ul.textContent = '';
  setlists.forEach((set) => {
    const li = el('li');
    const has = set.songIds.includes(menuSong.id);
    const b = el('button', '', set.name + (has ? '(追加済み)' : ''));
    b.type = 'button'; b.disabled = has;
    b.onclick = async () => { set.stock = (set.stock || []).filter((e) => e.id !== menuSong.id); set.songIds = [...set.songIds, menuSong.id]; await saveSet(set); $('#addSetDlg').close(); toast('「' + set.name + '」に追加しました'); };
    li.append(b);
    ul.append(li);
  });
  $('#addSetDlg').showModal();
};
$('#asNew').onclick = () => {
  $('#addSetDlg').close();
  askName('新しいセットリスト', '', async (name, date, members) => { await createSet(name, [menuSong.id], date, members); toast('「' + name + '」を作って追加しました'); setTab('sets'); });
};

// ---------- 曲の追加 / 譜面編集 ----------
let editingId = null;
// 外をタップして閉じてしまっても、書きかけの内容は残す(保存した/キャンセルを押したときだけ消える)
let importDraft = null;
let importKeep = true;
function openImport(song) {
  editingId = song ? song.id : null;
  $('#importHead').textContent = song ? '譜面テキストを編集' : '曲を追加';
  $('#iTitle').value = song ? song.title : '';
  $('#iArtist').value = song ? song.artist : '';
  // 既存曲の編集では入力済みの曲名・アーティストを守る。新規追加では譜面から自動反映する
  ['#iTitle', '#iArtist'].forEach((id) => { if (song) $(id).dataset.touched = '1'; else delete $(id).dataset.touched; });
  $('#iUrl').value = song ? song.url || '' : '';
  $('#iText').value = song ? song.raw : '';
  $('#iQuery').value = '';
  $('#iInfo').textContent = '';
  importKeep = true;
  if (!song && importDraft) {
    $('#iTitle').value = importDraft.title; $('#iArtist').value = importDraft.artist; $('#iUrl').value = importDraft.url;
    $('#iText').value = importDraft.text; $('#iQuery').value = importDraft.query;
    ['#iTitle', '#iArtist'].forEach((id, i) => { if (importDraft.touched[i]) $(id).dataset.touched = '1'; });
    updateImportInfo();
  }
  $('#importDlg').showModal();
}
$('#importDlg').addEventListener('close', () => {
  if (editingId === null && importKeep && ($('#iText').value.trim() || $('#iTitle').value.trim())) {
    importDraft = { title: $('#iTitle').value, artist: $('#iArtist').value, url: $('#iUrl').value, text: $('#iText').value, query: $('#iQuery').value,
      touched: [!!$('#iTitle').dataset.touched, !!$('#iArtist').dataset.touched] };
  }
});
document.querySelector('#importForm button[value="cancel"]').addEventListener('click', () => { importKeep = false; importDraft = null; });
$('#btnImport').onclick = () => openImport(null);
$('#iSearch').onclick = () => {
  const q = $('#iQuery').value.trim() || $('#iTitle').value.trim();
  if (!q) return toast('曲名を入力してください');
  // ChordWiki内をWeb検索する(ChordWiki自体は自動取得できないため、結果は自分のブラウザで開く)
  openExternal('https://www.google.com/search?q=' + encodeURIComponent('site:' + $('#iSite').value + ' ' + q));
};
// 貼り付けたテキストを解析して、曲名・コード数を表示する
function updateImportInfo() {
  const raw = $('#iText').value;
  if (!raw.trim()) { $('#iInfo').textContent = ''; return; }
  const p = parseSong(raw);
  const chords = p.sections.reduce((n, sc) => n + sc.lines.reduce((m, l) => m + (l.segs ? l.segs.filter((g) => g.chord).length : 0), 0), 0);
  // 手で入力した欄は上書きしない。それ以外は、譜面の内容に合わせて自動で反映する
  if (!$('#iTitle').dataset.touched && p.title) $('#iTitle').value = p.title;
  if (!$('#iArtist').dataset.touched && p.artist) $('#iArtist').value = p.artist;
  $('#iInfo').textContent = chords
    ? `認識: ${p.title || '(曲名なし)'} / ${p.sections.length} セクション / ${chords} コード` + (p.key ? ' / Key ' + p.key : '') + (p.bpm ? ' / BPM ' + p.bpm : '')
    : 'コードを認識できません。ChordWikiの「編集」画面のソースをコピーしてください';
}
$('#iText').addEventListener('input', updateImportInfo);
['#iTitle', '#iArtist'].forEach((id) => $(id).addEventListener('input', () => { $(id).dataset.touched = '1'; }));
// ChordWikiでコピーしてアプリに戻ったとき、クリップボードに譜面があれば自動で貼り付ける
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible' || !$('#importDlg').open || $('#iText').value.trim()) return;
  try {
    const t = await navigator.clipboard.readText();
    if (/\{\s*(title|t|c|comment)\s*:/i.test(t) || /\[[A-G][^\]]*\]/.test(t)) {
      $('#iText').value = t;
      updateImportInfo();
      toast('クリップボードの譜面を貼り付けました');
    }
  } catch {}
});
$('#iPaste').onclick = async () => {
  try { $('#iText').value = await navigator.clipboard.readText(); updateImportInfo(); } catch { toast('貼り付けできませんでした。入力欄を長押しして貼り付けてください'); }
};
// ---- PDFからの取り込み(pdf.jsをネット経由で必要なときだけ読み込む) ----
const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
let pdfLib = null;
async function loadPdfJs() {
  if (pdfLib) return pdfLib;
  if (!navigator.onLine) throw new Error('PDFの読み取りには、ネット接続が必要です');
  await new Promise((resolve, reject) => {
    const sc = document.createElement('script');
    sc.src = PDFJS + 'pdf.min.js';
    sc.onload = resolve;
    sc.onerror = () => reject(new Error('PDFの読み取り部品を読み込めませんでした'));
    document.head.append(sc);
  });
  const worker = await (await fetch(PDFJS + 'pdf.worker.min.js')).text();
  window.pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([worker], { type: 'text/javascript' }));
  pdfLib = window.pdfjsLib;
  return pdfLib;
}
const wide = (str) => [...str].reduce((n, c) => n + (/[ᄀ-ᅟ⺀-꓏가-힣豈-﫿＀-｠￠-￦]/.test(c) ? 2 : 1), 0);
const median = (arr) => { const x = [...arr].sort((p, q) => p - q); return x[Math.floor(x.length / 2)] || 0; };
// 文字の位置(座標)から、コード行と歌詞行の桁が揃ったテキストに組み直す
async function pdfToText(file) {
  const lib = await loadPdfJs();
  const doc = await lib.getDocument({ data: await file.arrayBuffer() }).promise;
  const pages = [];
  for (let pn = 1; pn <= doc.numPages; pn++) {
    const tc = await (await doc.getPage(pn)).getTextContent();
    const items = tc.items.filter((i) => i.str && i.str.trim() !== '');
    if (!items.length) continue;
    const fs = median(items.map((i) => Math.hypot(i.transform[0], i.transform[1]) || i.height || 10)) || 10;
    // 半角1文字ぶんの幅: 文字の実際の幅(全角は2文字ぶんと数える)の中央値から求める。取れなければ文字サイズの半分
    const colW = median(items.map((i) => (i.width || 0) / wide(i.str)).filter((w) => w > 0)) || fs * 0.5;
    const left = Math.min(...items.map((i) => i.transform[4]));
    const rows = [];
    [...items].sort((p, q) => q.transform[5] - p.transform[5]).forEach((it) => {
      const y = it.transform[5];
      const row = rows.find((r) => Math.abs(r.y - y) <= fs * 0.45);
      if (row) row.items.push(it); else rows.push({ y, items: [it] });
    });
    const lines = [];
    let prevY = null;
    const gaps = rows.slice(1).map((r, i) => rows[i].y - r.y).filter((g) => g > 0);
    const lh = median(gaps) || fs * 1.2;
    rows.forEach((r) => {
      if (prevY !== null && prevY - r.y > lh * 1.7) lines.push(''); // 行間が大きければ空行
      prevY = r.y;
      let text = '';
      let endX = null;
      r.items.sort((p, q) => p.transform[4] - q.transform[4]).forEach((it) => {
        const x = it.transform[4];
        const gapCols = endX === null ? (x - left) / colW : (x - endX) / colW;
        if (endX === null) text += ' '.repeat(Math.max(0, Math.round(gapCols)));
        else if (gapCols > 0.6) text += ' '.repeat(Math.max(1, Math.round(gapCols)));
        text += it.str;
        endX = x + it.width;
      });
      lines.push(text.replace(/\s+$/, ''));
    });
    pages.push(lines.join('\n'));
  }
  return pages.join('\n\n');
}
$('#iFile').onchange = async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    const isPdf = f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
    if (isPdf) toast('PDFを読み取っています…');
    $('#iText').value = isPdf ? await pdfToText(f) : await f.text();
    updateImportInfo();
    if (!$('#iTitle').value) $('#iTitle').value = f.name.replace(/\.[^.]+$/, '');
    if (isPdf) toast('PDFから文字を取り出しました。内容を確認してから保存してください');
  } catch (err) { toast(err.message || 'ファイルを読み込めませんでした'); }
};
// 譜面テキストから曲を保存する(新規 / 既存曲の更新)。成功したら曲を返す
async function commitSong(raw, meta, old, extra) { // extra: 別バージョンとして足すときの、バージョン名など
  const parsed = parseSong(raw, { title: meta.title, artist: meta.artist });
  const chordCount = parsed.sections.reduce((n, s) => n + s.lines.reduce((m, l) => m + (l.segs ? l.segs.filter((g) => g.chord).length : 0), 0), 0);
  if (!chordCount) { toast('コードを認識できませんでした。形式を確認してください'); return null; }
  const song = {
    ...old, prevRaw: undefined, // お気に入り・タグ・切り抜き・バージョン名なども、上書きで消さない
    ...extra,
    id: old ? old.id : uid(),
    title: meta.title || parsed.title || '無題',
    artist: meta.artist || parsed.artist,
    key: old ? old.key : parsed.key,
    capo: old ? old.capo : parsed.capo,
    bpm: old ? old.bpm : parsed.bpm || 100,
    url: meta.url || '',
    raw,
    songMemo: old ? old.songMemo : parsed.note || '',
    memos: old ? old.memos : [],
    transpose: old ? old.transpose : 0,
    groupLines: old ? old.groupLines : DEFAULT_GROUP,
    createdAt: old ? old.createdAt : Date.now(),
    updatedAt: Date.now(),
  };
  await db.putSong(song);
  await shareInfo(song);
  if (repLink) { const e = repList.find((x) => x.id === repLink); if (e) { e.songId = song.id; e.updatedAt = Date.now(); await db.putRep(e); } repLink = null; }
  await loadLibrary();
  toast((old ? '更新しました(' : '保存しました(') + chordCount + ' コード)');
  return song;
}
// ---- バージョンの選択と、バージョン名 ----
const dlgResult = (dlg) => new Promise((resolve) => { // dlg.close(値) で返す。取り消し・外側のタップは空
  dlg.returnValue = '';
  dlg.showModal();
  dlg.addEventListener('close', () => resolve(dlg.returnValue === 'cancel' ? '' : dlg.returnValue), { once: true });
});
// バージョンが2つ以上ある曲は、どれにするかを選んでもらう(1つなら、そのまま返す)
async function pickVersion(s, hint) {
  const vers = versionsOf(s);
  if (vers.length < 2) return s;
  $('#vpTitle').textContent = s.title || '無題';
  $('#vpHint').textContent = hint;
  $('#vpList').replaceChildren(...vers.map((v) => {
    const b = el('button');
    b.type = 'button';
    b.append(el('b', '', verLabel(v)), el('small', '', [v.key && 'Key ' + v.key, v.capo && 'Capo ' + v.capo, v.bpm && 'BPM ' + v.bpm, siteOf(v)].filter(Boolean).join(' / ')));
    b.onclick = () => $('#verPickDlg').close(v.id);
    return b;
  }));
  const id = await dlgResult($('#verPickDlg'));
  return vers.find((v) => v.id === id) || null;
}
async function openPicked(s) {
  const v = await pickVersion(s, 'どのバージョンで開きますか?');
  if (v) openSong(v.id);
}
let verTaken = []; // 同じ曲で、すでに使っているバージョン名
function askVersion(head, others, initial = '') {
  verTaken = others.map(verLabel);
  $('#verHead').textContent = head;
  $('#verName').value = initial;
  drawVerChips();
  return dlgResult($('#verDlg'));
}
function drawVerChips() {
  $('#verChips').replaceChildren(...settings.verNames.map((n) => {
    const b = el('button', n === $('#verName').value.trim() ? 'on' : '', n);
    b.type = 'button'; b.setAttribute('aria-pressed', b.classList.contains('on'));
    b.onclick = () => { $('#verName').value = n; drawVerChips(); };
    return b;
  }));
}
$('#verName').oninput = drawVerChips;
$('#verSave').onclick = () => {
  const name = $('#verName').value.trim();
  if (!name) return toast('バージョン名を入力するか、一覧から選んでください');
  if (verTaken.includes(name)) return toast('この曲には「' + name + '」がすでにあります。別の名前にしてください');
  $('#verDlg').close(name);
};
// バージョン名の一覧(プリセット)。設定と一緒に、同期・バックアップされる
function setVerNames(list) { settings.verNames = list; applySettings(); drawVerNames(); drawVerChips(); }
function drawVerNames() {
  const count = new Map(usedVers()), names = [...new Set([...settings.verNames, ...count.keys()])]; // 自由入力で付けた名前も、ここで直せる
  $('#vnList').replaceChildren(...names.map((n) => {
    const li = el('li'), mk = (label, fn, cls = '') => { const b = el('button', cls, label); b.type = 'button'; b.setAttribute('aria-label', n + ' を' + label); b.onclick = fn; li.append(b); };
    if (n === vnEditing) {
      const inp = el('input', 'grow');
      inp.value = n; inp.maxLength = 40; inp.setAttribute('aria-label', '新しいバージョン名');
      inp.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) renameVer(n, inp.value.trim()); };
      li.append(inp);
      mk('決定', () => renameVer(n, inp.value.trim())); mk('やめる', () => { vnEditing = ''; drawVerNames(); });
      return li;
    }
    const box = el('span', 'grow', n);
    box.append(el('small', '', count.get(n) ? count.get(n) + '曲' : 'まだ使っていません'));
    li.append(box);
    mk('変更', () => { vnEditing = n; drawVerNames(); const i = $('#vnList input'); i.focus(); i.select(); });
    if (settings.verNames.includes(n)) mk('削除', () => setVerNames(settings.verNames.filter((x) => x !== n)), 'danger');
    return li;
  }));
}
// バージョン名を一括で変更する: 一覧の名前と、その名前を付けた曲(削除した曲も)を、まとめて新しい名前にする
let vnEditing = '';
async function renameVer(from, to) {
  if (!to) return toast('名前を入力してください');
  if (to === from) { vnEditing = ''; return drawVerNames(); }
  const all = [...songs, ...trash], hit = all.filter((s) => s.version === from);
  const clash = hit.find((s) => all.some((x) => x.id !== s.id && verKey(x) === verKey(s) && verLabel(x) === to));
  if (clash) return toast('「' + (clash.title || '無題') + '」には「' + to + '」がすでにあるため、変更できません');
  if ((settings.verNames.includes(to) || all.some((s) => s.version === to)) && !confirm('「' + to + '」はすでにあります。「' + from + '」をまとめますか?(あとから分けられません)')) return;
  for (const s of hit) { s.version = to; s.updatedAt = Date.now(); await db.putSong(s); }
  if (cur && cur.version === from) cur.version = to;
  if (settings.view.ver === from) settings.view.ver = to;
  if ($('#verName').value.trim() === from) $('#verName').value = to;
  verTaken = verTaken.map((n) => (n === from ? to : n));
  vnEditing = '';
  await loadLibrary();
  setVerNames([...new Set(settings.verNames.map((n) => (n === from ? to : n)))]);
  toast('「' + to + '」に変更しました' + (hit.length ? '(' + hit.length + '曲)' : ''));
}
$('#verEdit').onclick = $('#btnVerNames').onclick = openVerNames;
function openVerNames() { vnEditing = ''; $('#vnNew').value = ''; drawVerNames(); $('#verNamesDlg').showModal(); }
$('#vnAdd').onclick = () => {
  const n = $('#vnNew').value.trim();
  if (!n) return toast('名前を入力してください');
  if (settings.verNames.includes(n)) return toast('「' + n + '」はすでに一覧にあります');
  setVerNames([...settings.verNames, n]);
  $('#vnNew').value = '';
};
// 同じ曲(同じURL、または、曲名とアーティストが同じ)がすでにあれば、上書きするか、別バージョンとして残すかを確認する。
// 上書きすると、メモ・移調・ハイライトの行数などは、そのまま残る
let dupResolve = null;
function askDup(old, incoming) {
  $('#dupMsg').textContent = `「${old.title}」${old.artist ? '(' + old.artist + ')' : ''}は、すでに保存されています(最終更新: ${new Date(old.updatedAt || old.createdAt || Date.now()).toLocaleDateString('ja-JP')})。`;
  $('#dupNew').textContent = incoming.title ? `新しい譜面: ${incoming.title}` : '';
  const vers = versionsOf(old);
  $('#dupPickRow').classList.toggle('hidden', vers.length < 2);
  $('#dupPick').replaceChildren(...vers.map((v) => new Option(verLabel(v), v.id, false, v.id === old.id)));
  $('#dupDlg').showModal();
  return new Promise((resolve) => { dupResolve = resolve; });
}
const settleDup = (v) => { const r = dupResolve; dupResolve = null; if ($('#dupDlg').open) $('#dupDlg').close(); if (r) r(v); };
$('#dupOver').onclick = () => settleDup('overwrite');
$('#dupVer').onclick = () => settleDup('version');
$('#dupNewBtn').onclick = () => settleDup('new');
$('#dupCancel').onclick = () => settleDup('cancel');
$('#dupDlg').addEventListener('cancel', () => settleDup('cancel'));
$('#dupDlg').addEventListener('close', () => settleDup('cancel'));
async function saveOrAsk(raw, meta, { onAsk } = {}) {
  const parsed = parseSong(raw, { title: meta.title, artist: meta.artist });
  const probe = { title: meta.title || parsed.title, artist: meta.artist || parsed.artist };
  const dup = (meta.url && songs.find((x) => x.url === meta.url)) || songs.find((x) => sameSong(probe, x)); // 同じURLのバージョンを優先
  if (!dup) return commitSong(raw, meta, null);
  if (onAsk) onAsk(dup);
  for (;;) { // バージョン名の入力をやめたときは、選ぶ画面に戻る
    const r = await askDup(dup, probe);
    if (r === 'cancel') return null;
    if (r === 'new') return commitSong(raw, meta, null);
    const share = { ...meta, title: dup.title, artist: dup.artist };
    if (r === 'overwrite') { const to = versionsOf(dup).find((v) => v.id === $('#dupPick').value) || dup; return commitSong(raw, { ...share, url: meta.url || to.url }, to); }
    const version = await askVersion('別バージョンとして保存', versionsOf(dup));
    if (version) return commitSong(raw, share, null, { version, verOf: verKey(dup), tags: dup.tags, fav: dup.fav, practice: dup.practice });
  }
}
$('#iSave').onclick = async () => {
  const raw = $('#iText').value;
  if (!raw.trim()) return toast('コード譜が空です');
  const old = editingId && songs.find((s) => s.id === editingId);
  const meta = { title: $('#iTitle').value.trim(), artist: $('#iArtist').value.trim(), url: $('#iUrl').value.trim() };
  const song = old ? await commitSong(raw, meta, old) : await saveOrAsk(raw, meta);
  if (!song) return;
  importKeep = false;
  importDraft = null;
  $('#importDlg').close();
  openSong(song.id);
};


// ---------- ワンタップ取り込み(ブックマークレット) ----------
// ChordWikiの曲ページでこのブックマークを押すと、ブラウザ自身が「編集」画面のソースを読み取り、このアプリへ渡す。
// (読み取りはユーザーのブラウザの中で行われるので、コピー&貼り付けの操作が要らない)
function bookmarkletCode() {
  const app = location.origin + location.pathname.replace(/index\.html$/, '');
  // ページごとに、ブラウザの中で譜面を取り出す(ChordWikiは「編集」のソース / U-フレットは表示中のコード譜 / その他は選択した文字か<pre>)
  // 1) アプリのウィンドウから開いたページなら、そのウィンドウへ直接送る  2) 送れなければ、アプリのページへ移動して取り込む
  const code = `(async()=>{try{const H=location.hostname,O='${location.origin}',u=location.href.split('\\x23')[0];const big=(d,s)=>[...d.querySelectorAll(s)].sort((x,y)=>(y.value||y.textContent).length-(x.value||x.textContent).length)[0];let t='',ti='',ar='',kd='';
if(/chordwiki\\.org$/.test(H)){let v=(big(document,'textarea')||{}).value;if(!v||v.length<20){v='';const a=[...document.querySelectorAll('a')].find(x=>/編集/.test(x.textContent)||/edit/i.test(x.getAttribute('href')||''));if(!a){alert('「編集」リンクが見つかりません。ChordWikiの曲ページで押してください');return}const h=await(await fetch(a.href,{credentials:'include'})).text();const c=big(new DOMParser().parseFromString(h,'text/html'),'textarea');v=c&&c.value}t=v||''}
else if(/ufret\\.jp$/.test(H)){t=[...document.querySelectorAll('#my-chord-data > .row')].map(r=>[...r.querySelectorAll('.chord')].map(c=>{const rt=c.querySelector('rt'),k=c.cloneNode(true);k.querySelectorAll('rt,rp').forEach(n=>n.remove());const ch=rt?rt.textContent.trim():'';return(ch?'['+ch+']':'')+k.textContent}).join('')).filter(l=>l.trim()).join('\\n');const m=document.title.match(/^(.*?)\\s*\\/\\s*(.*?)\\s+ギター/);if(m){ti=m[1].trim();ar=m[2].trim()}}
else if(/chord-rinne\\.jp$/.test(H)){const tb=document.querySelector('table.lyric,#scrollfield');t=tb?tb.outerHTML:'';kd='rinne';const m=document.title.match(/^(.*?)\\s+-\\s+(.*?)\\s*\\|/);if(m){ti=m[1].trim();ar=m[2].trim()}}
else{const sl=String(getSelection()||'').trim(),p=big(document,'pre');t=sl.length>20?sl:(p?p.textContent:'');ti=document.title.split(/[|｜]/)[0].trim()}
if(!t||t.trim().length<5){alert('譜面を取り出せませんでした。譜面の文字を選択してから、もう一度押してください');return}
const note=m=>{const d=document.createElement('div');d.textContent=m;d.style.cssText='position:fixed;top:12px;left:12px;right:12px;margin:auto;width:fit-content;background:#111;color:#fff;padding:12px 18px;border-radius:10px;z-index:2147483647;font:16px sans-serif';document.body.append(d);setTimeout(()=>d.remove(),3000)};
const k=await new Promise(r=>{if(!window.opener||window.opener.closed)return r(null);const h=e=>{if(e.origin===O&&e.data&&e.data.cs==='ack'){removeEventListener('message',h);r(e.data)}};addEventListener('message',h);try{window.opener.postMessage({cs:1,raw:t,url:u,title:ti,artist:ar,kind:kd},O)}catch(x){return r(null)}setTimeout(()=>{removeEventListener('message',h);r(null)},1500)});
if(k){note('ChordStageに取り込みました: '+(k.title||''));return}
const nu='${app}\\x23import='+encodeURIComponent(t)+'&url='+encodeURIComponent(u)+'&title='+encodeURIComponent(ti)+'&artist='+encodeURIComponent(ar)+'&kind='+kd;const w=window.open(nu,'_blank');if(!w)location.href=nu}catch(e){alert('取り込みに失敗しました: '+e.message)}})()`;
  return 'javascript:' + code.replace(/\n/g, '');
}
$('#bmCopy').onclick = async () => {
  try { await navigator.clipboard.writeText(bookmarkletCode()); toast('ブックマーク用のコードをコピーしました'); }
  catch { $('#bmText').value = bookmarkletCode(); $('#bmText').select(); toast('下の欄のコードをコピーしてください'); }
};
$('#bmLink').addEventListener('click', (e) => e.preventDefault());
$('#bmLink').href = bookmarkletCode();

// ブックマークレットから渡された譜面を、そのまま追加(同じURLの曲があれば更新)して開く
async function importFromHash() {
  if (!location.hash.startsWith('#import=')) return;
  const params = new URLSearchParams(location.hash.slice(1));
  history.replaceState(null, '', location.pathname + location.search);
  const raw = params.get('kind') === 'rinne' ? rinneToText(params.get('import') || '') : params.get('import') || '';
  const url = params.get('url') || '';
  if (!raw.trim()) return;
  const song = await saveOrAsk(raw, { title: cleanTitle(params.get('title') || ''), artist: params.get('artist') || '', url });
  if (song) {
    openSong(song.id);
    if (/Android/i.test(navigator.userAgent) && !isStandalone()) toast('追加しました。ホーム画面のChordStageアプリにも、この曲が入っています');
  }
}
window.addEventListener('hashchange', importFromHash);

// 2画面で使う: アプリから開いたChordWikiのウィンドウでブックマークを押すと、ここへ譜面が届く
window.addEventListener('message', async (e) => {
  const d = e.data;
  if (!d || d.cs !== 1 || typeof d.raw !== 'string') return;
  if (d.raw.length > 2000000) return;
  if (!(e.origin === location.origin || /^https:\/\/([\w-]+\.)?chordwiki\.org$/.test(e.origin))) return;
  let asked = false;
  const text = d.kind === 'rinne' ? rinneToText(d.raw) : d.raw.slice(0, 300000);
  // 確認が要るときは、先に「確認中」の返事を返す(拡張機能が、アプリのタブを前に出せるように)
  const song = await saveOrAsk(text, { title: cleanTitle(String(d.title || '')), artist: String(d.artist || ''), url: d.url || '' }, { onAsk: (dup) => { asked = true; if (e.source) e.source.postMessage({ cs: 'ack', title: dup.title, asking: true }, e.origin); } });
  if (!song) return;
  if ($('#importDlg').open) $('#importDlg').close();
  if (e.source && !asked) e.source.postMessage({ cs: 'ack', title: song.title }, e.origin);
  openSong(song.id); // 取り込んだ曲のコード譜を、そのまま開く
});
// アプリから開いたウィンドウ(window.opener が残る)でChordWikiを開く。ブラウザの分割画面/マルチウィンドウと併用する
$('#iOpenCW').onclick = () => openExternal('https://ja.chordwiki.org/', 'chordwiki');

// すべての画面(ダイアログ)は、画面の外(暗い部分)を押しても閉じる。
// スライダーや文字の選択を操作中に、指が外へ出ただけでは閉じないよう、押し始めも外側だった場合に限る
document.querySelectorAll('dialog').forEach((dlg) => {
  const outside = (e) => {
    const r = dlg.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  let downOutside = false;
  dlg.addEventListener('pointerdown', (e) => { downOutside = outside(e); });
  dlg.addEventListener('click', (e) => { if (downOutside && outside(e)) dlg.close(); downOutside = false; });
});

// ダイアログ内の入力欄でEnterを押しても、フォームが送信されてダイアログが閉じ(入力が消え)ないようにする。
// 検索欄のEnterは検索を実行する。日本語入力の変換確定のEnterは何もしない
document.querySelectorAll('dialog form').forEach((f) => f.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.target.tagName !== 'INPUT' || e.target.type === 'checkbox') return;
  if (e.isComposing || e.keyCode === 229) return;
  e.preventDefault();
  if (e.target.id === 'iQuery') $('#iSearch').click();
}));

// ---------- バックアップ ----------
// 取り込みと同期は、曲・セットリストごとに「更新が新しい方」を採用する(端末にしかない曲は残る)。
// 追加と更新はそのまま反映する。ほかの端末で削除された曲は、すぐには消さず「削除の確認」として結果に出し、
// 残すものを選んでもらってから削除する(syncCtx に保留しておく)
let syncCtx = null;
const emptyReport = () => ({ addedRep: [], updatedRep: [], addedSongs: [], updatedSongs: [], addedSets: [], updatedSets: [], pendingSongs: [], pendingSets: [], tombNew: {} });
// セットリストの、曲ごとのライブ編集(overrides)を、曲ごとに、新しい方(at)を採用して、まとめる
function mergeOverrides(a, b) {
  const out = {};
  const ids = new Set([...Object.keys(a.overrides || {}), ...Object.keys(b.overrides || {})]);
  ids.forEach((id) => {
    const oa = (a.overrides || {})[id], ob = (b.overrides || {})[id];
    if (!oa) { out[id] = ob; return; }
    if (!ob) { out[id] = oa; return; }
    out[id] = (oa.at || a.updatedAt || 0) >= (ob.at || b.updatedAt || 0) ? oa : ob;
  });
  return out;
}
async function mergeIncoming(data, joining = false) {
  const tombLocal = getTomb();
  const tombNew = {}; // 取り込む側で新しく分かった削除の記録
  for (const [id, ts] of Object.entries(data.deleted || {})) if (ts > (tombLocal[id] || 0)) tombNew[id] = ts;
  const dead = (item) => { const t = Math.max(tombLocal[item.id] || 0, tombNew[item.id] || 0); return t && t >= (item.updatedAt || 0); };
  const localSongs = await db.allSongs();
  const localSets = await db.allSetlists();
  const rep = emptyReport();
  rep.tombNew = tombNew;
  for (const x of data.songs || []) {
    if (!x || !x.id || typeof x.raw !== 'string' || dead(x)) continue;
    const mine = localSongs.find((y) => y.id === x.id);
    if (!mine) { await db.putSong(x); rep.addedSongs.push(x); }
    else if ((mine.updatedAt || 0) < (x.updatedAt || 0)) { await db.putSong(x); rep.updatedSongs.push(x); }
  }
  for (const x of data.setlists || []) {
    if (!x || !x.id || !Array.isArray(x.songIds) || dead(x)) continue;
    const mine = localSets.find((y) => y.id === x.id);
    if (!mine) { await db.putSetlist(x); rep.addedSets.push(x); continue; }
    // 曲順・名前などは、セットリスト全体の更新が新しい方を採用する。ライブ編集(手書き・省略・キーなど)は、曲ごとに、新しい方を採用する
    // (一方で曲順を変え、もう一方で手書きを足しても、どちらも消えない)
    const remoteNewer = (mine.updatedAt || 0) < (x.updatedAt || 0);
    const base = remoteNewer ? x : mine;
    const ov = mergeOverrides(x, mine);
    const changed = remoteNewer || JSON.stringify(ov) !== JSON.stringify(mine.overrides || {});
    if (!changed) continue;
    const merged = { ...base, overrides: ov };
    if (!remoteNewer) merged.updatedAt = Math.max(mine.updatedAt || 0, x.updatedAt || 0);
    await db.putSetlist(merged);
    rep.updatedSets.push(merged);
  }
  // 読み仮名: 名前ごとに、更新が新しい方を採用する(端末ごとに設定した分が、混ざって残る)
  let yc = 0;
  for (const [n, v] of Object.entries(data.yomi || {})) {
    if (!v || typeof v.y !== 'string') continue;
    const mine = yomiMap[n];
    if (!mine || (mine.t || 0) < (v.t || 0)) { yomiMap[n] = { y: v.y, t: v.t || 0 }; yc++; }
  }
  if (yc) { saveYomiMap(); rep.yomi = yc; renderLibrary(); renderRep(); }
  // レパートリー: 曲ごとに更新が新しい方を採用する。他の端末で削除したものは、確認なしでそのまま削除する
  const localRep = await db.allRep();
  for (const x of data.repertoire || []) {
    if (!x || !x.id || !x.title || dead(x)) continue;
    const mine = localRep.find((y) => y.id === x.id);
    if (!mine) { await db.putRep(x); rep.addedRep.push(x); }
    else if ((mine.updatedAt || 0) < (x.updatedAt || 0)) { await db.putRep(x); rep.updatedRep.push(x); }
  }
  for (const x of localRep) if (dead(x)) await db.deleteRep(x.id);
  // 他の端末で削除された曲は、削除の確認に回す(この端末で消した記録による削除は、そのまま確定)
  for (const x of localSongs) {
    if (tombNew[x.id] && tombNew[x.id] >= (x.updatedAt || 0)) rep.pendingSongs.push(x);
    else if (dead(x)) await db.deleteSong(x.id);
  }
  for (const x of localSets) {
    if (tombNew[x.id] && tombNew[x.id] >= (x.updatedAt || 0)) rep.pendingSets.push(x);
    else if (dead(x)) await db.deleteSetlist(x.id);
  }
  if (data.settings && typeof data.settings === 'object') {
    const m = mergeSettings(syncSettings(), settingsT, data, joining);
    settingsT = m.times;
    if (m.changed.length) { adoptSettings({ ...m.values, artistYomi: data.settings.artistYomi }); rep.settings = true; }
    saveSettingsT(Math.max(joining ? 0 : getSettingsAt(), data.settingsAt || 0, ...Object.values(settingsT)));
  }
  await loadLibrary();
  syncCtx = { ...rep, viaDrive: false };
  return rep;
}
const mergeTomb = (a, b) => { const o = { ...a }; for (const [k, v] of Object.entries(b || {})) if (!o[k] || o[k] < v) o[k] = v; return o; };
const payload = () => {
  const pend = new Set([...(syncCtx ? [...syncCtx.pendingSongs, ...syncCtx.pendingSets] : [])].map((x) => x.id));
  return {
    app: 'chordstage', version: 2, exportedAt: new Date().toISOString(),
    songs: [...songs, ...trash].filter((x) => !pend.has(x.id)),
    setlists: setlists.filter((x) => !pend.has(x.id)),
    repertoire: repList,
    yomi: yomiMap,
    deleted: mergeTomb(getTomb(), syncCtx ? syncCtx.tombNew : {}),
    settings: JSON.parse(canon(syncSettings())), settingsAt: getSettingsAt(), settingsT: JSON.parse(canon({ ...settingsT, artistYomi: undefined })), // 並び順をそろえ、統合しない項目は除く(端末ごとに違うと、変更がなくても書き込み合う)
  };
};
const backupJson = () => JSON.stringify(payload(), null, 1);
const backupFileName = () => 'chordstage-backup-' + new Date().toISOString().slice(0, 10) + '.json';
const needSongs = () => (songs.length ? true : (toast('曲がありません'), false));

function updateDriveUi() {
  const ok = drive.isConfigured();
  $('#gdState').textContent = ok ? 'Googleドライブの「' + (drive.getConfig().folderName || 'ChordStage') + '」フォルダを使います' : 'Googleドライブを使うには、下の「初回設定」でクライアントIDを登録してください';
  $('#gdBackup').disabled = !ok;
  $('#gdRestore').disabled = !ok;
  $('#gdSync').disabled = !ok;
  $('#gdAuto').checked = drive.getConfig().auto !== false;
  $('#gdClientId').value = drive.getConfig().clientId || '';
  $('#gdFolder').value = drive.getConfig().folderName || 'ChordStage';
  $('#gdRedirect').textContent = drive.redirectUri();
}
function openBackup() {
  $('#gdList').textContent = '';
  updateDriveUi();
  $('#backupDlg').showModal();
  $('#gdSilent').textContent = '';
  if (!drive.isConfigured()) return;
  drive.loadGis().catch(() => {}); // ポップアップがブロックされないよう、先に読み込んでおく
  if (drive.getConfig().authed) drive.silentToken().then((ok) => {
    $('#gdSilent').textContent = ok ? '✓ ログインは、画面を出さずに自動で更新されます'
      : 'ログインの自動更新は、まだ使えません(1時間ごとに、最初のタップで一瞬ログイン画面が出ます)。「初回設定」の手順4を行うと、出なくなる見込みです';
  });
}
$('#gdAuto').onchange = () => { drive.saveConfig({ auto: $('#gdAuto').checked }); updateSyncChip(); if ($('#gdAuto').checked) autoSync('tap'); };
$('#gdSaveCfg').onclick = () => {
  const id = $('#gdClientId').value.trim();
  if (!/\.apps\.googleusercontent\.com$/.test(id)) return toast('クライアントIDは「…apps.googleusercontent.com」の形式です');
  drive.saveConfig({ clientId: id, folderName: $('#gdFolder').value.trim() || 'ChordStage' });
  updateDriveUi();
  toast('保存しました');
  drive.loadGis().catch(() => {});
  updateSyncChip();
};
// 1クリック同期: ドライブの最新を反映 → 統合した内容をドライブへ保存 → 結果を画面で見せる
async function runDriveSync() {
  syncCtx = null;
  let rep = emptyReport();
  syncing = true;
  try {
    const res = await drive.sync(async (incoming) => { if (incoming && incoming.app === 'chordstage') rep = await mergeIncoming(incoming, localStorage.getItem('cs.joined') === '0'); }, payload);
    try { localStorage.setItem('cs.joined', '1'); } catch {}
    if (syncCtx) syncCtx.viaDrive = true;
    lastSyncAt = Date.now();
    needTap = false;
    return { rep, res };
  } finally { syncing = false; updateSyncChip(); }
}

// ---- 自動同期: 起動時・変更したあと・アプリに戻ったとき・5分おきに、裏で同期する ----
// Googleのログイン(期限は1時間)は、画面を出さずに更新する。できない端末では、期限が切れたあとの最初の画面タップで、一瞬だけ画面が出て更新される
let syncing = false, renewing = false, needTap = false, lastSyncAt = 0, syncTimer = null, pendingSync = false, lastRep = null, lastErr = '';
const syncOn = () => drive.isConfigured() && drive.getConfig().auto !== false;
function updateSyncChip() {
  const b = $('#syncChip');
  b.classList.toggle('hidden', !syncOn());
  const pend = lastRep ? lastRep.pendingSongs.length + lastRep.pendingSets.length : 0;
  let t = '☁ ';
  if (syncing) t += '同期中…';
  else if (pend) t += `削除の確認 ${pend}件`;
  else if (needTap) t += '画面をタップで再接続';
  else if (lastErr) t += '同期できません';
  else if (lastSyncAt) t += '同期済み ' + new Date(lastSyncAt).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' });
  else t += '同期待ち';
  b.textContent = t;
  b.classList.toggle('warn', !syncing && (needTap || !!lastErr || !!pend));
}
function scheduleSync() {
  if (!syncOn()) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => autoSync('change'), 4000);
}
async function autoSync(reason) {
  if (!syncOn() || syncing || !navigator.onLine) return;
  if (!$('#player').classList.contains('hidden') && reason !== 'tap') { pendingSync = true; return; } // 演奏中は裏の通信を控え、一覧へ戻ってから
  if (!drive.hasToken() && reason !== 'tap') { // 期限切れ: まず画面を出さずに更新する。できなければ、次の画面タップでログインを更新する
    if (renewing) return;
    renewing = true;
    const ok = await drive.silentToken();
    renewing = false;
    if (ok) { needTap = false; return autoSync(reason); }
    if (drive.hasToken()) return; // 待つ間に、手動の同期でログインした
    needTap = true; updateSyncChip();
    document.addEventListener('pointerdown', () => autoSync('tap'), { capture: true, once: true });
    return;
  }
  pendingSync = false;
  try {
    lastErr = '';
    await drive.getToken();
    updateSyncChip();
    const { rep } = await runDriveSync();
    lastRep = rep;
    const pend = rep.pendingSongs.length + rep.pendingSets.length;
    const n = rep.addedSongs.length + rep.updatedSongs.length + rep.addedSets.length + rep.updatedSets.length + rep.addedRep.length + rep.updatedRep.length;
    if (pend) toast(`ほかの端末で削除された曲が ${pend}件あります。上の「☁」から確認できます`);
    else if (n || rep.settings || rep.yomi) toast(`同期しました(曲の追加・更新 ${n}件${rep.settings ? '、設定も反映' : ''}${rep.yomi ? '、読み仮名 ' + rep.yomi + '件' : ''})`);
  } catch (e) {
    if (e.code === 'popup' && reason !== 'tap') { needTap = true; document.addEventListener('pointerdown', () => autoSync('tap'), { capture: true, once: true }); }
    else lastErr = e.message;
  }
  updateSyncChip();
}
$('#syncChip').onclick = () => {
  if (lastRep && lastRep.pendingSongs.length + lastRep.pendingSets.length) { showSyncResult(lastRep, { viaDrive: true, existed: true, folder: drive.getConfig().folderName }); return; }
  lastErr = '';
  autoSync('tap');
};
db.setOnChange(() => { if (!syncing) scheduleSync(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') autoSync('visible'); });
window.addEventListener('online', () => autoSync('online'));
setInterval(() => { if (document.visibilityState === 'visible') autoSync('timer'); }, 5 * 60 * 1000);
$('#gdSync').onclick = async () => {
  $('#gdSync').disabled = true;
  try {
    if (syncing) return toast('同期中です。少しお待ちください');
    toast('ドライブと同期しています…');
    const { rep, res } = await runDriveSync();
    $('#backupDlg').close();
    showSyncResult(rep, { viaDrive: true, existed: res.existed, folder: res.folder });
  } catch (e) { toast(e.message); }
  $('#gdSync').disabled = !drive.isConfigured();
};

// ---- 結果の画面 ----
function chips(box, label, items, cls) {
  if (!items.length) return;
  const wrap = el('div', 'sdgroup ' + cls);
  wrap.append(el('h4', '', label + '(' + items.length + ')'));
  const row = el('div', 'chiprow');
  items.slice(0, 14).forEach((t) => row.append(el('span', 'chip', t)));
  if (items.length > 14) row.append(el('span', 'chip more', '他 ' + (items.length - 14) + '件'));
  wrap.append(row);
  box.append(wrap);
}
function showSyncResult(rep, opt = {}) {
  const time = new Date().toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' });
  $('#sdHead').textContent = opt.viaDrive ? '同期が完了しました' : '取り込みが完了しました';
  $('#sdSub').textContent = (opt.viaDrive
    ? (opt.existed ? 'ドライブの最新を反映し、端末の内容もドライブへ保存しました' : 'ドライブに初めて保存しました') + '(' + (opt.folder || 'ChordStage') + ')'
    : '選んだファイルの内容を反映しました') + ' ・' + time;
  $('#sdAdd').textContent = rep.addedSongs.length;
  $('#sdUpd').textContent = rep.updatedSongs.length;
  $('#sdSave').textContent = opt.viaDrive ? songs.length : '–';
  $('#sdSaveLabel').textContent = opt.viaDrive ? 'ドライブ内の曲数' : '';
  $('#sdSaveTile').classList.toggle('hidden', !opt.viaDrive);
  const pend = rep.pendingSongs.length + rep.pendingSets.length;
  $('#sdDel').textContent = pend;
  $('#sdDelTile').classList.toggle('dim', !pend);
  const lists = $('#sdLists');
  lists.textContent = '';
  chips(lists, '追加された曲', rep.addedSongs.map(fullTitle), 'add');
  chips(lists, '更新された曲', rep.updatedSongs.map(fullTitle), 'upd');
  chips(lists, '追加されたレパートリー', rep.addedRep.map((x) => x.title), 'add');
  chips(lists, '更新されたレパートリー', rep.updatedRep.map((x) => x.title), 'upd');
  chips(lists, '追加されたセットリスト', rep.addedSets.map((x) => x.name), 'add');
  chips(lists, '更新されたセットリスト', rep.updatedSets.map((x) => x.name), 'upd');
  if (!rep.addedSongs.length && !rep.updatedSongs.length && !rep.addedSets.length && !rep.updatedSets.length && !rep.addedRep.length && !rep.updatedRep.length && !pend) {
    lists.append(el('p', 'sdnone', rep.settings || rep.yomi ? '曲の変更はありません。設定・読み仮名をドライブの内容に合わせました。' : '変更はありませんでした。端末とドライブは同じ内容です。'));
  }
  // 他の端末で削除された曲: 残したいものにチェック → 1クリックで、チェックしていないものを一括削除
  const box = $('#sdPending');
  box.classList.toggle('hidden', !pend);
  $('#sdPendDone').classList.add('hidden');
  const ul = $('#sdPendList');
  ul.textContent = '';
  [...rep.pendingSongs.map((x) => ({ id: x.id, name: fullTitle(x), sub: x.artist || '', kind: '曲' })), ...rep.pendingSets.map((x) => ({ id: x.id, name: x.name, sub: x.songIds.length + '曲のセットリスト', kind: 'セット' }))]
    .forEach((it) => {
      const li = el('li');
      const lb = el('label');
      const cb = el('input');
      cb.type = 'checkbox'; cb.value = it.id;
      const txt = el('span', 'grow');
      txt.append(el('b', '', it.name));
      if (it.sub) txt.append(el('small', '', it.sub));
      lb.append(cb, txt, el('em', 'kind', it.kind));
      li.append(lb);
      ul.append(li);
    });
  updatePendButton();
  syncCtx = syncCtx || { ...rep, viaDrive: !!opt.viaDrive };
  syncCtx.viaDrive = !!opt.viaDrive;
  $('#syncDlg').showModal();
}
function updatePendButton() {
  const all = [...$('#sdPendList').querySelectorAll('input')];
  const keep = all.filter((i) => i.checked).length;
  const del = all.length - keep;
  const b = $('#sdDecide');
  b.disabled = !all.length;
  b.classList.toggle('danger', del > 0);
  b.textContent = del > 0 ? `チェックしていない ${del}件を削除する(残す ${keep}件)` : `${keep}件すべて残す`;
  $('#sdDel').textContent = all.length;
}
$('#sdPendList').addEventListener('change', updatePendButton);
$('#sdAll').onclick = () => { $('#sdPendList').querySelectorAll('input').forEach((i) => { i.checked = true; }); updatePendButton(); };
$('#sdNone').onclick = () => { $('#sdPendList').querySelectorAll('input').forEach((i) => { i.checked = false; }); updatePendButton(); };
$('#sdDecide').onclick = async () => {
  const ctx = syncCtx;
  const inputs = [...$('#sdPendList').querySelectorAll('input')];
  const keep = new Set(inputs.filter((i) => i.checked).map((i) => i.value));
  $('#sdDecide').disabled = true;
  const tomb = getTomb();
  for (const [id, ts] of Object.entries(ctx.tombNew)) if (!keep.has(id) && (!tomb[id] || tomb[id] < ts)) tomb[id] = ts;
  let deleted = 0;
  const gone = [];
  for (const x of ctx.pendingSongs) {
    if (keep.has(x.id)) { x.updatedAt = Math.max(Date.now(), (ctx.tombNew[x.id] || 0) + 1); await db.putSong(x); } // 残す: 更新時刻を新しくして、ほかの端末にも「残す」を伝える
    else { await db.deleteSong(x.id); gone.push(x.id); deleted++; }
  }
  for (const x of ctx.pendingSets) {
    if (keep.has(x.id)) { x.updatedAt = Math.max(Date.now(), (ctx.tombNew[x.id] || 0) + 1); await db.putSetlist(x); }
    else { await db.deleteSetlist(x.id); deleted++; }
  }
  try { localStorage.setItem('cs.tomb', JSON.stringify(tomb)); } catch {}
  // 削除した曲を、ほかのセットリストからも外す
  for (const set of await db.allSetlists()) {
    if (set.songIds.some((id) => gone.includes(id))) { set.songIds = set.songIds.filter((id) => !gone.includes(id)); set.updatedAt = Date.now(); await db.putSetlist(set); }
  }
  await loadLibrary();
  const kept = inputs.length - deleted;
  $('#sdPending').classList.add('hidden');
  $('#sdPendDone').classList.remove('hidden');
  $('#sdPendDone').textContent = `削除 ${deleted}件 / 残した ${kept}件。` + (kept && ctx.viaDrive ? 'ドライブにも反映しています…' : '');
  $('#sdDel').textContent = deleted;
  if (kept && ctx.viaDrive) {
    try { await runDriveSync(); $('#sdPendDone').textContent = `削除 ${deleted}件 / 残した ${kept}件。ドライブにも反映しました。`; }
    catch (e) { $('#sdPendDone').textContent = `削除 ${deleted}件 / 残した ${kept}件。ドライブへの反映に失敗しました: ${e.message}`; }
  }
};
$('#gdBackup').onclick = async () => {
  if (!needSongs()) return;
  $('#gdBackup').disabled = true;
  try {
    toast('Googleドライブへ保存中…');
    const r = await drive.backup(songs, setlists, getTomb(), repList, yomiMap);
    toast(`保存しました: ${r.folder} / ${r.name}(${r.count}曲)`);
  } catch (e) { toast(e.message); }
  $('#gdBackup').disabled = !drive.isConfigured();
};
$('#gdRestore').onclick = async () => {
  const ul = $('#gdList');
  ul.textContent = '';
  try {
    toast('バックアップを探しています…');
    const files = await drive.listBackups();
    if (!files.length) return toast('フォルダにバックアップがありません');
    files.forEach((f) => {
      const li = el('li');
      const b = el('button', '', new Date(f.modifiedTime).toLocaleString('ja-JP') + '  ' + f.name);
      b.type = 'button';
      b.onclick = async () => {
        if (!confirm('このバックアップを取り込みます。曲ごとに、更新が新しい方を採用します。\n' + f.name)) return;
        try {
          const data = await drive.download(f.id);
          if (data.app !== 'chordstage' || !Array.isArray(data.songs)) throw new Error('バックアップの形式が違います');
          const rep = await mergeIncoming(data);
          $('#backupDlg').close();
          showSyncResult(rep, { viaDrive: false });
        } catch (e) { toast(e.message); }
      };
      li.append(b);
      ul.append(li);
    });
  } catch (e) { toast(e.message); }
};
// ファイルでの書き出し / 共有 / 復元(Googleドライブを設定しなくても使える)
$('#fileExport').onclick = () => {
  if (!needSongs()) return;
  const a = el('a');
  a.href = URL.createObjectURL(new Blob([backupJson()], { type: 'application/json' }));
  a.download = backupFileName();
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};
$('#fileShare').onclick = async () => {
  if (!needSongs()) return;
  // Chromeの共有はJSONファイルを受け付けないので、テキストファイル(.txt)として共有する。取り込み側は中身で判定する
  const name = backupFileName().replace(/\.json$/, '.txt');
  const json = backupJson();
  const file = new File([json], name, { type: 'text/plain' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file], title: 'ChordStageバックアップ' });
    else if (navigator.share) await navigator.share({ title: 'ChordStageバックアップ', text: json });
    else throw new Error('unsupported');
  } catch (e) {
    if (e && e.name === 'AbortError') return; // 共有画面を閉じただけ
    try { await navigator.clipboard.writeText(json); toast('共有できなかったため、バックアップの内容をコピーしました'); }
    catch { toast('共有できませんでした。「ファイルに書き出す」を使ってください'); }
  }
};
$('#fileImport').onclick = () => $('#restoreFile').click();
$('#restoreFile').onchange = async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    if (data.app !== 'chordstage' || !Array.isArray(data.songs)) throw new Error();
    const rep = await mergeIncoming(data);
    $('#backupDlg').close();
    showSyncResult(rep, { viaDrive: false });
  } catch { toast('バックアップファイルを読み込めませんでした'); }
};

// ---------- レパートリー(歌ったことがある曲) ----------
// 曲名とアーティストのリスト。コード譜(ライブラリの曲)と照合して連動する: 譜面があれば、タップで開く。なければ「＋ 譜面」から追加できる。
// 連動は、曲名とアーティストの一致で自動に判定し、「＋ 譜面」から追加したものは、その曲を直接結び付ける(entry.songId)
let repSel = '__all'; // レパートリーで選んでいるアーティスト
let repOpen = false;  // 幅が狭いとき、曲リストを開いているか
let repLink = null;   // いま「＋ 譜面」で追加しようとしているレパートリーのid
let repEditId = null;
const songOfRep = (e) => (e.songId && songs.find((s) => s.id === e.songId)) || songs.find((s) => sameSong(e, s)) || null;
const ARTIST_BLANK = '(アーティスト不明)';
function renderRep() {
  const q = $('#repSearch').value.trim().toLowerCase();
  const f = $('#repFilter').value;
  $('#repArtistSort').value = settings.view.artistSort || 'name';
  const sort = $('#repSort').value;
  const all = repList.map((e) => ({ e, song: songOfRep(e) }));
  const have = all.filter((x) => x.song).length;
  $('#repStat').textContent = all.length ? `全 ${all.length}曲 ・ コード譜あり ${have}曲 ・ なし ${all.length - have}曲` : '';
  const list = all
    .filter((x) => f === 'all' || (f === 'have' ? x.song : !x.song))
    .filter((x) => !q || (x.e.title + ' ' + (x.e.artist || '') + ' ' + (x.e.note || '')).toLowerCase().includes(q));
  const cmp = { title: (a, b) => ja(a.e.title, b.e.title), added: (a, b) => (b.e.createdAt || 0) - (a.e.createdAt || 0) }[sort] || ((a, b) => ja(a.e.title, b.e.title));
  list.sort(cmp);
  // アーティスト一覧 → 曲リスト(コード譜の一覧と同じ見た目)
  const byArtist = new Map();
  list.forEach((x) => { const a = (x.e.artist || '').trim() || ARTIST_NONE; if (!byArtist.has(a)) byArtist.set(a, []); byArtist.get(a).push(x); });
  if (repSel !== '__all' && !byArtist.has(repSel)) repSel = '__all';
  const nav = $('#repArtists');
  nav.textContent = '';
  const row = (key, label, n) => {
    const b = el('button', 'artist' + (key === repSel ? ' on' : ''));
    b.type = 'button';
    const t = el('span', 'at');
    t.append(el('b', '', label), el('small', '', n + '曲'));
    if (key !== '__all' && needsYomi(key)) t.append(el('em', 'unset', '読み未設定'));
    b.append(t, el('i', 'chev', '›'));
    b.onclick = () => { repSel = key; repOpen = true; pushArtist(); renderRep(); $('#repSongs').scrollTop = 0; pop($('#repBrowse')); };
    return b;
  };
  nav.append(row('__all', 'すべての曲', list.length));
  fillArtists(nav, byArtist, row);
  const shown = repSel === '__all' ? list : byArtist.get(repSel) || [];
  const head = $('#repHead');
  head.textContent = '';
  const back = el('button', 'bsback', '‹ アーティスト');
  back.type = 'button';
  back.onclick = () => { repOpen = false; popArtist(); renderRep(); };
  const meta = el('div', 'bsmeta');
  meta.append(el('small', '', repSel === '__all' ? 'レパートリー' : 'アーティスト'), el('h2', '', repSel === '__all' ? 'すべての曲' : repSel), el('span', '', shown.length + '曲'));
  head.append(back, meta);
  $('#repBrowse').style.setProperty('--h', repSel === '__all' ? 40 : hueOf(repSel));
  $('#repBrowse').classList.toggle('open', repOpen);
  const ul = $('#repList');
  ul.textContent = '';
  shown.forEach(({ e, song }) => {
    const li = el('li', 'rep' + (song ? ' has' : ''));
    const mark = el('span', 'repmark', song ? '♪' : '');
    const box = el('div', 'grow');
    box.append(el('b', '', e.title));
    const sub = [repSel === '__all' && e.artist, e.note].filter(Boolean).join(' ・ ');
    if (sub) box.append(el('small', '', sub));
    // 歌詞ボタン: タップすると、Googleで歌詞を検索する(別のタブで開く)
    const ly = el('button', 'repbtn lyr', '歌詞');
    ly.type = 'button'; ly.title = 'Googleで歌詞を検索';
    ly.onclick = (ev) => { ev.stopPropagation(); openExternal('https://www.google.com/search?q=' + encodeURIComponent((e.title + ' ' + (e.artist || '') + ' 歌詞').trim())); };
    li.append(mark, box, ly);
    if (song) {
      li.append(el('span', 'badge site', 'コード譜あり'));
    } else {
      const b = el('button', 'repbtn', '＋ 譜面');
      b.type = 'button';
      b.onclick = (ev) => { ev.stopPropagation(); addChartFor(e); };
      li.append(b);
    }
    li.onclick = () => (song ? openPicked(song) : openRepEdit(e));
    const menu = el('button', 'menubtn', '⋯');
    menu.type = 'button'; menu.title = '変更・削除';
    menu.onclick = (ev) => { ev.stopPropagation(); openRepEdit(e); };
    li.append(menu);
    ul.append(li);
  });
  $('#repEmpty').textContent = !all.length ? 'まだ曲がありません。「表から取り込む」で、スプレッドシートの曲名・アーティスト名をまとめて読み込めます。「＋ 曲を追加」で1曲ずつ追加もできます。'
    : list.length ? '' : '該当する曲がありません';
}
['repSearch', 'repFilter', 'repSort'].forEach((id) => $('#' + id).addEventListener(id === 'repSearch' ? 'input' : 'change', renderRep));
// コード譜がない曲: 追加画面を、曲名・アーティスト入りで開く(保存すると、この曲と連動する)
function addChartFor(e) {
  repLink = e.id;
  importDraft = null;
  openImport(null);
  $('#iTitle').value = e.title; $('#iArtist').value = e.artist || '';
  $('#iTitle').dataset.touched = '1'; if (e.artist) $('#iArtist').dataset.touched = '1';
  $('#iQuery').value = (e.title + ' ' + (e.artist || '')).trim();
  toast('サイトで譜面を探して、取り込んでください(保存すると、このレパートリーと連動します)');
}
$('#importDlg').addEventListener('close', () => { setTimeout(() => { if (!$('#importDlg').open) repLink = null; }, 0); });
function openRepEdit(e) {
  repEditId = e ? e.id : null;
  $('#reHead').textContent = e ? 'レパートリーの変更' : 'レパートリーに追加';
  $('#reTitle').value = e ? e.title : ''; $('#reArtist').value = e ? e.artist || '' : ''; $('#reNote').value = e ? e.note || '' : '';
  const s = e && songOfRep(e);
  $('#reLink').textContent = e ? (s ? 'コード譜と連動中: ' + s.title : 'コード譜はまだありません') : '';
  $('#reDelete').classList.toggle('hidden', !e);
  $('#repEditDlg').showModal();
}
$('#repAdd').onclick = () => openRepEdit(null);
$('#reSave').onclick = async () => {
  const title = $('#reTitle').value.trim();
  if (!title) return toast('曲名を入力してください');
  const old = repEditId && repList.find((x) => x.id === repEditId);
  const e = old || { id: uid(), createdAt: Date.now() };
  Object.assign(e, { title, artist: $('#reArtist').value.trim(), note: $('#reNote').value.trim(), updatedAt: Date.now() });
  if (!old) {
    const dup = repList.find((x) => sameSong(x, e));
    if (dup) return toast('「' + dup.title + '」はすでにあります');
  }
  await db.putRep(e);
  $('#repEditDlg').close();
  await loadLibrary();
  toast(old ? '変更しました' : 'レパートリーに追加しました');
};
$('#reDelete').onclick = async () => {
  const e = repList.find((x) => x.id === repEditId);
  if (!e || !confirm('「' + e.title + '」をレパートリーから削除します(コード譜は消えません)')) return;
  markDeleted(e.id);
  await db.deleteRep(e.id);
  $('#repEditDlg').close();
  await loadLibrary();
  toast('削除しました');
};
// ライブラリの曲のうち、レパートリーにないものを、まとめて追加する
$('#repFromLib').onclick = async () => {
  const add = oneEach(songs).filter((s) => !repList.some((e) => sameSong(e, s) || versionsOf(s).some((v) => v.id === e.songId)));
  if (!add.length) return toast('ライブラリの曲は、すべてレパートリーにあります');
  if (!confirm('ライブラリの曲のうち、レパートリーにない ' + add.length + '曲を追加します')) return;
  for (const s of add) await db.putRep({ id: uid(), title: s.title, artist: s.artist || '', note: '', songId: s.id, createdAt: Date.now(), updatedAt: Date.now() });
  await loadLibrary();
  toast(add.length + '曲を追加しました');
};
// ---- 今日の選曲: レパートリーから、ランダムに数曲選ぶ ----
let recPicks = [];
const REC_PREFS = (() => { try { return { n: 5, chart: true, ...JSON.parse(localStorage.getItem('cs.recPrefs') || '{}') }; } catch { return { n: 5, chart: true }; } })();
const saveRecPrefs = () => { try { localStorage.setItem('cs.recPrefs', JSON.stringify(REC_PREFS)); } catch {} };
const recCandidates = () => repList.map((e) => ({ e, song: songOfRep(e) })).filter((x) => !REC_PREFS.chart || x.song);
function recPick(n, exclude = new Set(), keep = []) {
  const pool = recCandidates().filter((x) => !exclude.has(x.e.id));
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  const out = [...keep];
  while (out.length < n && pool.length) {
    const last = out.length ? out[out.length - 1].e.artist || '' : '';
    let i = pool.findIndex((x) => !x.e.artist || x.e.artist !== last); // 同じアーティストが続かないように
    if (i < 0) i = 0;
    out.push(pool.splice(i, 1)[0]);
  }
  return out;
}
function renderRec() {
  const ol = $('#recList');
  ol.textContent = '';
  recPicks.forEach((x) => {
    const li = el('li');
    const box = el('div', 'grow');
    box.append(el('b', '', x.e.title), el('small', '', [x.e.artist, !x.song && 'コード譜なし'].filter(Boolean).join(' ・ ')));
    const acts = el('div', 'recacts');
    const mk = (t, fn) => { const b = el('button', '', t); b.type = 'button'; b.onclick = fn; acts.append(b); };
    if (x.song) mk('開く', () => { $('#recDlg').close(); openPicked(x.song); });
    mk('差し替え', () => { const keep = recPicks.filter((y) => y !== x); const at = recPicks.indexOf(x); const [pick] = recPick(1, new Set(recPicks.map((y) => y.e.id))); if (pick) keep.splice(at, 0, pick); recPicks = keep; renderRec(); });
    li.append(box, acts);
    ol.append(li);
  });
  $('#recActions').classList.toggle('hidden', !recPicks.some((x) => x.song));
  $('#recGo').textContent = recPicks.length ? '↻ もう一度選ぶ' : '選曲する';
  $('#recInfo').textContent = `対象 ${recCandidates().length}曲`;
}
$('#repRec').onclick = () => { recPicks = []; $('#recN').value = String(REC_PREFS.n); $('#recChart').checked = !!REC_PREFS.chart; renderRec(); $('#recDlg').showModal(); };
$('#recN').addEventListener('change', () => { REC_PREFS.n = Number($('#recN').value); saveRecPrefs(); });
$('#recChart').addEventListener('change', () => { REC_PREFS.chart = $('#recChart').checked; saveRecPrefs(); recPicks = []; renderRec(); });
$('#recGo').onclick = () => {
  recPicks = recPick(REC_PREFS.n);
  if (!recPicks.length) toast('選べる曲がありません。「コード譜がある曲だけ」を外してみてください');
  renderRec();
};
$('#recMakeSet').onclick = async () => {
  const ids = recPicks.filter((x) => x.song).map((x) => x.song.id);
  const d = new Date();
  const set = await createSet('今日の選曲 ' + (d.getMonth() + 1) + '/' + d.getDate(), ids, '', []);
  $('#recDlg').close();
  openSetView(set.id);
  toast('セットリストを作りました(' + ids.length + '曲)');
};

// ---- 漢字のアーティスト名の、読み仮名を設定する ----
function yomiNames() {
  return [...new Set([...songs.map((x) => (x.artist || '').trim()), ...repList.map((x) => (x.artist || '').trim())])].filter((n) => n && hasKanji(n) && !/^[A-Za-zＡ-Ｚａ-ｚ]/.test(n)); // アルファベットで始まる名前は、読み仮名が要らない
}
const yomiRow = (n, unset) => {
  const li = el('li', unset ? 'unset' : '');
  const inp = el('input');
  inp.value = (yomiMap[n] && yomiMap[n].y) || ''; inp.placeholder = 'ひらがなで(例: よねづけんし)'; inp.dataset.name = n;
  li.append(el('b', '', n), inp);
  return li;
};
const yomiMissed = new Set(); // 自動で調べて、見つからなかった名前(この画面を開いている間は、もう一度調べない)
function openYomi() {
  const names = yomiNames().sort((a, b) => ja(a, b));
  const un = names.filter((n) => !(yomiMap[n] && yomiMap[n].y)), done = names.filter((n) => yomiMap[n] && yomiMap[n].y);
  const ul = $('#yomiList'), dl = $('#yomiDone');
  ul.textContent = ''; dl.textContent = '';
  un.forEach((n) => ul.append(yomiRow(n, true)));
  done.forEach((n) => dl.append(yomiRow(n, false)));
  $('#yomiUnsetN').textContent = un.length ? `未設定 ${un.length}件` : '未設定はありません ✓';
  $('#yomiUnsetN').classList.toggle('ok', !un.length);
  $('#yomiDoneN').textContent = done.length;
  $('#yomiDoneBox').classList.toggle('hidden', !done.length);
  $('#yomiProg').textContent = '';
  $('#yomiEmpty').textContent = names.length ? '' : '漢字を含むアーティスト名がありません。';
  $('#yomiDlg').showModal();
  if (un.length && navigator.onLine) runYomiAuto(); // 未設定のものだけ、自動で調べる
}
$('#btnYomi').onclick = openYomi;
$('#btnYomi2').onclick = openYomi;
// 読み仮名を、日本語版Wikipediaの記事の冒頭(「米津 玄師(よねづ けんし、…)」の形)から調べる。結果は入力欄に入れるだけで、保存は「保存」を押したとき
const KANA_ONLY = /^[ぁ-ゟ゠-ヿー・\s　＝=]+$/;
async function lookupYomi(name) {
  const url = 'https://ja.wikipedia.org/w/api.php?action=query&format=json&origin=*&redirects=1&prop=extracts&exintro=1&explaintext=1&exchars=400&generator=search&gsrlimit=4&gsrsearch=' + encodeURIComponent(name);
  const j = await (await fetch(url)).json();
  const pages = Object.values((j.query && j.query.pages) || {}).sort((a, b) => a.index - b.index);
  const key = toHira(name).replace(/[\s　・]/g, '');
  for (const pg of pages) {
    const t = toHira(pg.title || '').replace(/[\s　・]/g, '');
    if (!(t.includes(key) || key.includes(t))) continue;
    const ex = pg.extract || '';
    if (!/歌手|ミュージシャン|バンド|シンガー|ユニット|音楽|アーティスト|グループ|作曲家|ギタリスト|ラッパー|アイドル/.test(ex)) continue;
    const m = ex.match(/[（(]([^）)]{1,60})[）)]/);
    if (!m) continue;
    const seg = m[1].split(/[、,，;；]/).map((x) => x.trim()).find((x) => x && KANA_ONLY.test(x));
    if (seg) return toHira(seg).replace(/[\s　]+/g, '');
  }
  return '';
}
async function runYomiAuto() {
  const inputs = [...$('#yomiList').querySelectorAll('input')].filter((i) => !i.value.trim());
  if (!inputs.length) return toast('読み仮名が未設定のアーティストはいません');
  $('#yomiAuto').disabled = true;
  let ok = 0;
  for (const [n, i] of inputs.entries()) {
    $('#yomiProg').textContent = `未設定の読みを調べています… ${n + 1} / ${inputs.length}(${i.dataset.name})`;
    try {
      const y = await lookupYomi(i.dataset.name);
      if (y) { i.value = y; i.classList.add('auto'); ok++; } else { i.classList.add('miss'); i.placeholder = '見つかりませんでした。手で入力してください'; }
    } catch { $('#yomiProg').textContent = '調べられませんでした(ネット接続を確認してください)'; $('#yomiAuto').disabled = false; return; }
    await new Promise((r) => setTimeout(r, 250));
  }
  $('#yomiAuto').disabled = false;
  $('#yomiProg').textContent = `${ok} / ${inputs.length}件の読みが見つかりました(青い枠は自動で入れたもの。違っていたら直して、「保存」を押してください)` + (ok < inputs.length ? ' 見つからなかったものは、手で入れてください。' : '');
}
$('#yomiAuto').onclick = runYomiAuto;
// 「名前[Tab]よみ」の形で貼り付けて、まとめて入れる
$('#yomiPaste').onclick = () => {
  const t = prompt('「名前[Tab]よみ」を1行に1組で貼り付けてください');
  if (!t) return;
  const map = {};
  t.split('\n').forEach((l) => { const [n, y] = l.split(/\t|,/); if (n && y) map[n.trim()] = y.trim(); });
  let c = 0;
  [...$('#yomiList').querySelectorAll('input'), ...$('#yomiDone').querySelectorAll('input')].forEach((i) => { if (map[i.dataset.name]) { i.value = map[i.dataset.name]; i.classList.add('auto'); c++; } });
  toast(c + '件に入れました。「保存」を押してください');
};
$('#yomiCopy').onclick = async () => {
  const names = [...$('#yomiList').querySelectorAll('input')].filter((i) => !i.value.trim()).map((i) => i.dataset.name).join('\n');
  try { await navigator.clipboard.writeText(names); toast('読みが未設定の名前をコピーしました'); } catch { toast('コピーできませんでした'); }
};
$('#yomiSave').onclick = () => {
  let changed = 0;
  [...$('#yomiList').querySelectorAll('input'), ...$('#yomiDone').querySelectorAll('input')].forEach((i) => {
    const n = i.dataset.name, v = toHira(i.value), cur = (yomiMap[n] && yomiMap[n].y) || '';
    if (v !== cur) { yomiMap[n] = { y: v, t: Date.now() }; changed++; } // 空にしたときも、「消した」という記録を残す(ほかの端末にも伝わる)
  });
  if (changed) { saveYomiMap(); applySettings(); } // 設定の写しも変わるので、設定の同期にも載る
  $('#yomiDlg').close();
  renderLibrary(); renderRep();
  toast(changed ? '読み仮名を保存しました(' + changed + '件)' : '変更はありません');
};

// ---- 表(スプレッドシート)からの取り込み ----
let riItems = [];
function updateRiInfo() {
  const r = parseTable($('#riText').value);
  const seen = [];
  riItems = r.items.filter((it) => {
    if (repList.some((e) => sameSong(e, it)) || seen.some((x) => sameSong(x, it))) return false;
    seen.push(it);
    return true;
  });
  const dup = r.items.length - riItems.length;
  const chart = riItems.filter((it) => songs.some((s) => sameSong(it, s))).length;
  $('#riInfo').textContent = r.items.length
    ? `${r.items.length}行を読みました(${r.header ? '見出しの行あり' : '見出しなし: 1列目=曲名、2列目=アーティスト'})。新しく追加: ${riItems.length}曲(うちコード譜あり ${chart}曲)/ すでにある・重複: ${dup}曲`
    : '';
  $('#riGo').disabled = !riItems.length;
}
$('#repImport').onclick = () => { $('#riText').value = ''; updateRiInfo(); $('#repImportDlg').showModal(); };
$('#riText').addEventListener('input', updateRiInfo);
$('#riFile').onchange = async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  $('#riText').value = await f.text();
  updateRiInfo();
};
$('#riGo').onclick = async () => {
  $('#riGo').disabled = true;
  const t = Date.now();
  for (const [i, it] of riItems.entries()) await db.putRep({ id: uid() + i, title: it.title, artist: it.artist, note: it.note || '', createdAt: t + i, updatedAt: t + i });
  const n = riItems.length;
  $('#repImportDlg').close();
  await loadLibrary();
  setTab('rep');
  toast(n + '曲をレパートリーに追加しました');
};

// ---------- プレーヤー ----------
let cur = null;      // 保存データ
let parsed = null;   // パース結果
let blocks = [];     // 1行ごとの要素 {s: セクション番号, chords: [...], el}
let lineEls = [];
let pos = 0;
let lyricOn = false, lyricAll = false, lyCols = 0, lySecPage = localStorage.getItem('lySecPage') === '1', lyAllK = Number(localStorage.getItem('lyAllK')) || 1, lyChords = localStorage.getItem('lyChords') === '1', lyCs = Number(localStorage.getItem('lyCs')) || 0.45, lyFs = Number(localStorage.getItem('lyFs')) || 44;
let memoMode = false;

// セットリストから開いたときは、そのセットリスト専用のキー・カポ(set.overrides)を優先する
const playSet = () => (playCtx ? setlists.find((x) => x.id === playCtx.setId) : null);
const playOv = () => { const set = playSet(); return set && set.overrides && set.overrides[cur.id]; };
const effTranspose = () => { const o = playOv(); return o && o.transpose != null ? o.transpose : cur.transpose || 0; };
const effCapo = () => { const o = playOv(); return o && o.capo != null ? o.capo : cur.capo || 0; };
const disp = (c) => transposeChord(c, effTranspose(), cur.accidental || 'auto');
const persist = () => { cur.updatedAt = Date.now(); return db.putSong(cur); };

let playCtx = null; // セットリストから開いたとき {setId}。前の曲/次の曲ボタンが使える
async function openSong(id, ctx = null) {
  cur = songs.find((s) => s.id === id);
  if (!cur) return;
  playCtx = ctx;
  parsed = parseSong(cur.raw, { title: cur.title, artist: cur.artist });
  bpmBase = parsed.bpm || cur.bpm || 100;
  stopAuto();
  setFocus(false);
  memoMode = false;
  if (liveTool === 'memo') setLiveTool('memo'); // メモの編集を、閉じておく
  showView('player');
  renderPlayer();
  played = false;
  setMode(false); // 曲を開いたときは、手動モード(標準)
  setFab(false);
  setPos(firstActive(), { scroll: false });
  $('#score').scrollTop = 0;
  keepAwake();
  // ブラウザ/端末の「戻る」で一覧に戻れるよう、履歴に積む
  // 曲から曲へ移るとき(プレーヤー上)は履歴を増やさず、一覧/セットリストから開くときだけ積む
  const hv = history.state && history.state.v;
  if (hv === 'player' || hv === 'focus') history.replaceState({ v: 'player' }, ''); else history.pushState({ v: 'player' }, '');
}

function renderPlayer() {
  $('#pTitle').textContent = cur.title;
  $('#pMeta').textContent = [verName(cur), cur.artist, cur.key && 'Key ' + (effTranspose() || (cur.accidental || 'auto') !== 'auto' ? transposeChord(cur.key, effTranspose(), cur.accidental || 'auto') + (effTranspose() ? '(原調 ' + cur.key + ')' : '') : cur.key), effCapo() && 'Capo ' + effCapo(), siteOf(cur)].filter(Boolean).join(' / ');
  const tr = effTranspose();
  buildKeySel(tr);
  document.querySelectorAll('#accGroup button').forEach((b) => b.classList.toggle('on', b.dataset.acc === (cur.accidental || 'auto')));
  $('#grLabel').textContent = (cur.groupLines || DEFAULT_GROUP) + '行';
  const set = playCtx && setlists.find((x) => x.id === playCtx.setId);
  const order = set ? set.songIds.filter((id) => songs.some((x) => x.id === id)) : [];
  const idx = order.indexOf(cur.id);
  $('#prevSong').classList.toggle('hidden', !(set && idx > 0));
  $('#nextSong').classList.toggle('hidden', !(set && idx >= 0 && idx < order.length - 1));
  if (set && idx >= 0) $('#pMeta').textContent = '【' + set.name + ' ' + (idx + 1) + '/' + order.length + '】 ' + $('#pMeta').textContent;
  updateAutoFitBtn(); // 自動幅/固定の表示は、曲ごと
  $('#liveBar').classList.toggle('noSet', !set); // セットリスト以外では、メモだけ(手書き・省略は、セットリスト専用)
  if (!set && liveTool !== null && liveTool !== 'memo') setLiveTool(liveTool);
  renderScore();
}

// 演奏メモを行に対応付ける。まず、メモを書いた位置(セクション・行)に、同じ歌詞の行があれば、そこ。
// 行の位置が変わっていたら(再取り込み・編集のあと)、同じ歌詞の行のうち、元の位置にいちばん近い行を探す。
// (同じ歌詞の行が、サビなどで何度も出てくるので、「最初に見つかった行」にしてはいけない)
function resolveMemos(list = cur.memos) {
  const map = new Map();
  const lyrics = [];
  const at = new Map();
  parsed.sections.forEach((sec, si) => sec.lines.forEach((ln, li) => {
    if (ln.blank || ln.note) return;
    const x = { si, li, text: lineLyric(ln).trim() };
    lyrics.push(x);
    at.set(si + ':' + li, x);
  }));
  const keyOf = (si, li) => si * 10000 + li;
  (list || []).forEach((m) => {
    let hit = at.get(m.si + ':' + m.li);
    if (!(hit && (!m.anchor || hit.text === m.anchor))) {
      hit = null;
      if (m.anchor) {
        let best = Infinity;
        lyrics.forEach((x) => {
          if (x.text !== m.anchor) return;
          const d = Math.abs(keyOf(x.si, x.li) - keyOf(m.si, m.li));
          if (d < best) { best = d; hit = x; }
        });
      }
      if (!hit) hit = at.get(m.si + ':' + m.li); // 歌詞が書き換わっていたら、元の位置のまま
    }
    if (!hit) return;
    const k = hit.si + ':' + hit.li;
    m.si = hit.si; m.li = hit.li;
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(m);
  });
  return map;
}

// 歌詞中の (ふりがな) を、コードをまたいでも続けて装飾する
function lyricNodes(text, state) {
  const frag = document.createDocumentFragment();
  let buf = '';
  const flush = () => {
    if (!buf) return;
    frag.append(state.in ? el('span', 'yomi', buf) : document.createTextNode(buf));
    buf = '';
  };
  for (const chr of text) {
    if (chr === '(' || chr === '（') { flush(); state.in = true; buf = chr; }
    else if (chr === ')' || chr === '）') { buf += chr; flush(); state.in = false; }
    else buf += chr;
  }
  flush();
  return frag;
}

function renderScore() {
  const score = $('#score');
  const mini = $('#minimap');
  score.textContent = '';
  mini.textContent = '';
  score.classList.toggle('memo-mode', memoMode);
  blocks = [];
  lineEls = [];
  const pset = playSet();
  const pm = pset ? membersFor(pset, cur.id) : [];
  if (pm.length) { score.append(memberChips(pm, 'playmembers')); }
  if (parsed.note) score.append(el('div', 'songnote', parsed.note));
  const memoMap = resolveMemos(), scoreMap = resolveMemos(cur.scores);
  let meter = 4; // 1小節の拍数(拍子の初期値は4/4)
  parsed.sections.forEach((sec, si) => {
    const wrap = el('section', 'sec');
    wrap.dataset.s = si;
    const h = el('h2', 'sech' + (sec.chorus ? ' chorus' : ''), sec.name || '—');
    h.dataset.block = blocks.length;
    wrap.append(h);
    let pending = [];   // 次の行の頭に付ける注記({ci:...})
    let pendingTempo = 0;
    let gapNext = false;
    sec.lines.forEach((ln, li) => {
      if (ln.blank) { gapNext = true; return; }
      if (ln.note != null) { pending.push({ t: ln.note, tempo: ln.tempo || 0 }); if (ln.tempo) pendingTempo = ln.tempo; return; }
      const idx = blocks.length;
      const blkEl = el('div', 'blk' + (gapNext ? ' gapbefore' : ''));
      gapNext = false;
      blkEl.dataset.block = idx;
      pending.forEach((n) => blkEl.append(el('div', 'note' + (n.tempo ? ' tempo' : ''), (n.tempo ? '♩ ' : '') + n.t)));
      pending = [];
      const blk = { s: si, chords: [], chordEls: [], el: blkEl, ln, meter0: meter, tempo: pendingTempo };
      pendingTempo = 0;
      meter = lineTimeline(ln, meter, 1).meter; // 拍子の変更((2/4)など)を次の行へ引き継ぐ
      blocks.push(blk);
      const add = el('button', 'memoadd', '＋ メモ');
      add.onclick = (e) => { e.stopPropagation(); openMemo(si, li, null); };
      const row = el('div', 'line');
      const segs = el('div', 'segs');
      const yomi = { in: false };
      let rc = 0;
      // 小節ごとの塊(.cell)。改行は小節の区切りでだけ起きる
      let cell = null;
      const newCell = () => {
        cell = el('span', 'cell');
        cell._ly = el('span', 'ly');
        cell._cl = el('span', 'cl');
        cell._it = [];
        cell.append(cell._ly, cell._cl);
        segs.append(cell);
      };
      const endMark = () => { if (!cell._end) { cell._end = el('span', 'mk'); cell._ly.append(cell._end); } };
      ln.segs.forEach((sg, k) => {
        if (sg.bar) {
          const trailing = k === ln.segs.length - 1 && cell;
          if (!trailing) { if (cell) endMark(); newCell(); } else endMark();  // 行末の閉じ小節線は直前の小節に付ける
          const rep = /:/.test(sg.bar) ? (sg.bar.startsWith(':') ? ' rep-b' : ' rep-a') : '';
          const barEl = el('span', 'bl' + (sg.bar === '||' ? ' dbl' : '') + rep);
          cell._ly.append(barEl);
          if (trailing) cell._tb = barEl; // 行末の閉じ小節線(コードが重ならないよう、layoutCellsで位置を調整する)
          return;
        }
        if (!cell) newCell();
        const mk = el('span', sg.chord ? 'mk cm' : 'mk'); // コードの変わり目には、区切り線のぶんの小さな隙間をあける
        cell._ly.append(mk);
        if (sg.time) {
          const [n, d] = sg.time.split('/');
          const ts = el('span', 'ts');
          ts.append(el('span', 'tsn', n), el('span', 'tsd', d));
          cell._cl.append(ts);
          const tsp = el('span', 'sp'); // 拍子の表示ぶんの場所をあける
          cell._ly.append(tsp);
          cell._it.push({ mk, label: ts, sp: tsp });
          return;
        }
        let spItem = null;
        // リズム表記(-- や > など)は、歌詞の段ではなく、コードの横に小さく添える。コードのない場所にだけ、歌詞の段に置く
        const textRhy = isRhythmOnly(sg.text);
        const rhy = [sg.rhythm, textRhy ? sg.text.trim() : ''].filter(Boolean).join(' ');
        if (sg.chord) {
          const ch = el('span', 'ch', disp(sg.chord));
          if (rhy) ch.append(el('span', 'rhy', ' ' + rhy));
          const item = { mk, label: ch, sp: el('span', 'sp') }; // sp: 歌詞が短いときや拍の長さに合わせて、この範囲を右に広げる余白
          spItem = item;
          blk.chords.push(sg.chord);
          blk.chordEls.push(ch);
          item.rng = el('span', 'rng ' + (rc++ % 2 ? 'rb' : 'ra')); // 隣り合う担当範囲は、色を交互にする
          cell._cl.append(item.rng);
          cell._cl.append(ch);
          cell._it.push(item);
        } else if (rhy) cell._ly.append(el('span', 'rhy', rhy));
        if (sg.text && !textRhy) cell._ly.append(lyricNodes(sg.text, yomi));
        if (spItem) cell._ly.append(spItem.sp);
      });
      segs.querySelectorAll('.cell').forEach((c) => { cell = c; endMark(); });
      row.append(segs);
      const sco = (scoreMap.get(si + ':' + li) || [])[0]; // 手書きで書いた楽譜: 小節ごとに、その小節の下に出す(中身は layoutScores)
      if (sco) { blk.sco = sco; segs.querySelectorAll('.cell').forEach((c, ci) => { if ((sco.bars[ci] || []).length) { c._sco = ci; c._stf = el('span', 'stf'); c.append(c._stf); } }); }
      blkEl.append(add, row);
      // 譜面の切り抜き(画像): この行の、指定した小節の範囲に合わせて、行の上か下に表示する(位置と幅は、layoutSnips で合わせる)
      (cur.snips || []).filter((x) => x.b === idx).forEach((x) => {
        const box = el('div', 'snips ' + (x.pos === 'above' ? 'above' : 'below'));
        const d = el('div', 'snip');
        d.dataset.id = x.id;
        const im = el('img');
        im.src = x.img; im.alt = '譜面'; im.draggable = false;
        d.append(im);
        box.append(d);
        if (x.pos === 'above') blkEl.insertBefore(box, row); else row.after(box);
      });
      (memoMap.get(si + ':' + li) || []).forEach((m) => {
        const box = el('div', 'memo');
        box.dataset.g = idx;
        if (m.tag) box.append(el('span', 'tag', m.tag));
        box.append(el('span', '', m.text));
        box.onclick = (e) => { if (memoMode) { e.stopPropagation(); openMemo(si, li, m); } };
        blkEl.append(box);
      });
      wrap.append(blkEl);
    });
    pending.forEach((n) => wrap.append(el('div', 'note', n.t)));
    score.append(wrap);
    const b = el('button', '', sec.name || '—');
    b.dataset.s = si;
    b.onclick = () => jumpTo(Number(h.dataset.block));
    mini.append(b);
  });
  applySkipClasses();
  buildLyric();
  refit();
  setupInk();
}

// 曲中のテンポ変化: 譜面に書かれたテンポ(blk.tempo)から先は、そのテンポで自動モードを進める。
// BPMの+/−やTAPで変えた割合(cur.bpm / 曲のもとのBPM)は、曲中のテンポにも掛ける
let bpmBase = 100;
const tempoAt = (i) => { for (let j = Math.min(i, blocks.length - 1); j >= 0; j--) if (blocks[j].tempo) return blocks[j].tempo; return 0; };
const effBpm = (i) => {
  const t = settings.followTempo ? tempoAt(i) : 0;
  return t ? Math.max(30, Math.min(300, Math.round((t * cur.bpm) / bpmBase))) : cur.bpm;
};
const showBpm = () => { $('#bpmVal').textContent = effBpm(pos); };

// 自動モードの時間割り。1コードの長さはリズム表記(- = > ≧ ○)から求め、細かさは16分音符(=1/4拍)単位
function lineTL(i) {
  const b = blocks[i];
  if (!b._tl || b._tlFor !== settings.beatsPerChord) { b._tl = lineTimeline(b.ln, b.meter0, settings.beatsPerChord).beats; b._tlFor = settings.beatsPerChord; }
  return b._tl;
}
const unitsOf = (beats) => (beats === 0 ? 0 : Math.max(1, Math.round(beats * 4))); // 省略した小節のコードは、0(演奏の時間に入れない)
// 演奏(自動モード)用の時間割り: 省略した小節のコードは、0拍にして、飛ばす(表示の幅は、lineTL のまま)
function playTL(i) {
  const base = lineTL(i);
  const sk = skipSets();
  if (!sk.bars.size) return base;
  const out = [...base];
  let k = 0;
  blocks[i].el.querySelectorAll('.cell').forEach((c, ci) => c._it.forEach((it) => { if (it.rng) { if (sk.bars.has(i + ':' + ci)) out[k] = 0; k++; } }));
  return out;
}
function lineUnits(i) {
  const tl = playTL(i);
  const u = tl.reduce((sum, x) => sum + unitsOf(x), 0);
  return u || (tl.length ? 0 : Math.round(blocks[i].meter0 * 4));
}
function chordAt(i, unit) {
  let acc = 0;
  const tl = playTL(i);
  for (let k = 0; k < tl.length; k++) {
    const len = unitsOf(tl[k]);
    if (unit < acc + len) return { k, start: acc, len };
    acc += len;
  }
  return null;
}
// ライブ編集(セットリスト専用): 省略した行・小節。セットリストの、その曲の設定(overrides)に入れる
const skipSets = () => {
  const o = playOv();
  return { lines: new Set((o && o.skipLines) || []), bars: new Set((o && o.skipBars) || []) };
};
const lineSkipped = (i) => skipSets().lines.has(i);
const activeAfter = (i) => { const sk = skipSets(); for (let j = i + 1; j < blocks.length; j++) if (!sk.lines.has(j)) return j; return -1; };
const activeBefore = (i) => { const sk = skipSets(); for (let j = i - 1; j >= 0; j--) if (!sk.lines.has(j)) return j; return -1; };
const firstActive = () => { const sk = skipSets(); for (let j = 0; j < blocks.length; j++) if (!sk.lines.has(j)) return j; return 0; };
// ハイライトする範囲: 現在行から「まとめ行数」分(セクションをまたぐ。省略した行は、数えない)。次へ進むと1行ずつずれる
// 歌詞モードのハイライトの区切り: 標準は「セクションごと」(今の行からセクションの終わりまで)。曲ごとに cur.lyUnit で、N行ごとにもできる
const lyUnitN = () => (lyricOn && !lyCols ? cur.lyUnit || 0 : -1); // 0=セクション / N=N行 / -1=歌詞モードでない
function windowLines(i) {
  if (lyUnitN() === 0) {
    const sk = skipSets(), set = new Set([i]);
    let last = i;
    for (let j = i + 1; j < blocks.length && blocks[j].s === blocks[i].s; j++) if (!sk.lines.has(j)) { set.add(j); last = j; }
    return { set, last };
  }
  if (lyUnitN() > 0) {
    const sk = skipSets(), set = new Set([i]);
    let last = i, c = 1;
    for (let j = i + 1; j < blocks.length && c < lyUnitN(); j++) if (!sk.lines.has(j) && blocks[j].lyric) { set.add(j); last = j; c++; }
    return { set, last };
  }
  const n = Math.max(1, cur.groupLines || DEFAULT_GROUP);
  const sk = skipSets();
  const set = new Set([i]);
  let last = i;
  for (let j = i + 1; j < blocks.length && set.size < n; j++) if (!sk.lines.has(j)) { set.add(j); last = j; }
  return { set, last };
}
const windowEnd = (i) => windowLines(i).last;

function setPos(i, { scroll = true } = {}) {
  if (!blocks.length) { pos = 0; return; }
  pos = Math.max(0, Math.min(blocks.length - 1, i));
  clearNow();
  showBpm();
  const { set: curLines, last: end } = windowLines(pos);
  const nxt = activeAfter(end);
  blocks.forEach((b, bi) => {
    b.el.classList.toggle('cur', curLines.has(bi));
    b.el.classList.toggle('nxt', bi === nxt);
    b.el.classList.toggle('past', bi < pos);
  });
  document.querySelectorAll('#minimap button').forEach((b) => b.classList.toggle('on', Number(b.dataset.s) === blocks[pos].s));
  if (lyricOn) lyricSync(curLines, scroll);
  queueInk(); // ハイライトが動いたら、手書きの色も、合わせ直す
  document.querySelectorAll('.memo').forEach((m) => {
    const g = Number(m.dataset.g);
    m.classList.toggle('soon', g >= pos && g <= end + 2 && !skipSets().lines.has(g));
  });
  if (scroll) {
    const score = $('#score');
    score.scrollTo({ top: Math.max(0, blocks[pos].el.offsetTop - score.clientHeight * 0.1), behavior: 'smooth' });
  }
}

function jumpTo(i) {
  setPos(i);
  if (autoOn) { unitIdx = 0; unitsLeft = lineUnits(pos); } // 自動中は、飛んだ先から数え直す
}
// セットリストの前後の曲へ
function setNeighbor(d) {
  const set = playCtx && setlists.find((x) => x.id === playCtx.setId);
  if (!set) return null;
  const order = set.songIds.filter((id) => songs.some((x) => x.id === id));
  const i = order.indexOf(cur.id);
  return i >= 0 && order[i + d] ? songs.find((x) => x.id === order[i + d]) : null;
}
function gotoSong(d) {
  const t = setNeighbor(d);
  if (!t) return;
  stopAuto();
  openSong(t.id, playCtx);
}
$('#prevSong').onclick = () => gotoSong(-1);
$('#nextSong').onclick = () => gotoSong(1);
let armNext = false;
const lySecFirst = (j) => { let f = j; for (let k = j - 1; k >= 0 && blocks[k].s === blocks[j].s; k--) if (lyOk(k) && !skipSets().lines.has(k)) f = k; return f; };
const lyOk = (j) => !lyricOn || blocks[j].lyric; // 歌詞モードでは、歌詞のない行(間奏など)を飛ばす
const stepOf = () => (lyricOn ? Math.max(1, cur.lyUnit || 1) : 1); // 「次へ」「前へ」は、1行ずつ(歌詞モードは、ハイライトの行数ぶん一斉に)。省略した行は、数えずに飛ばす
const next = () => {
  let tgt = pos;
  if (lyCols) { const t = lyPageTarget(1); if (t >= 0) tgt = t; } // 2段・3段: 次のページの先頭へ
  else if (lyUnitN() === 0) { // セクションごと: 次のセクションの、最初の歌詞の行へ
    for (let j = pos + 1; j < blocks.length; j++) if (blocks[j].s !== blocks[pos].s && lyOk(j) && !skipSets().lines.has(j)) { tgt = j; break; }
  }
  else for (let k = 0; k < stepOf(); k++) { let j = activeAfter(tgt); while (j >= 0 && !lyOk(j)) j = activeAfter(j); if (j < 0) break; tgt = j; } // 省略した行は、数えずに進む
  if (tgt !== pos) return jumpTo(tgt);
  const t = setNeighbor(1);
  if (!t) return toast('最後です');
  if (armNext) { armNext = false; return gotoSong(1); }
  armNext = true; // 最後の行で、もう一度「次」を押すと次の曲へ(押し間違い防止)
  toast('最後です。もう一度「次」で次の曲へ: ' + fullTitle(t));
  setTimeout(() => { armNext = false; }, 4000);
};
const prev = () => {
  let t = pos;
  if (lyCols) { const q = lyPageTarget(-1); if (q >= 0) t = q; }
  else if (lyUnitN() === 0) { // セクションごと: 今のセクションの頭(すでに頭なら、前のセクションの頭)へ
    const first = lySecFirst(pos);
    if (pos > first) t = first;
    else for (let k = pos - 1; k >= 0; k--) if (lyOk(k) && !skipSets().lines.has(k)) { t = lySecFirst(k); break; }
  }
  else for (let k = 0; k < stepOf(); k++) { let j = activeBefore(t); while (j >= 0 && !lyOk(j)) j = activeBefore(j); if (j < 0) break; t = j; }
  jumpTo(t);
};
$('#btnNext').onclick = next;
$('#btnPrev').onclick = prev;

// 譜面タップでジャンプ(コード→そのコードから、歌詞→その位置のコードから、行の余白→その行、見出し→セクション先頭)
// 自動モードでは、タップしたコードの頭から再生する(止まっているときも、そこから始める)
function chordAtPoint(e, blk) {
  const cellEl = e.target.closest('.cell');
  const own = e.target.closest('.ch');
  let label = own && blk.chordEls.includes(own) ? own : null;
  if (!label && cellEl && cellEl._it) {
    let best = null;
    for (const it of cellEl._it) {
      if (!blk.chordEls.includes(it.label)) continue;
      if (!best || it.mk.getBoundingClientRect().left <= e.clientX) best = it;
    }
    label = best && best.label;
  }
  return label ? blk.chordEls.indexOf(label) : -1;
}
// コードの層は pointer-events:none なので、タップした座標が、光っているコード(と拍の表示、コードが囲っている歌詞の範囲)の枠の中かで判定する
function hitsNowChord(e) {
  const c = document.querySelector('.ch.now');
  if (!c) return false;
  const rs = [c.getBoundingClientRect(), ...[...c.querySelectorAll('.bt')].map((b) => b.getBoundingClientRect())];
  const rng = c.previousElementSibling; // コードが囲っている歌詞の範囲(.rng)も、タップの対象にする
  if (rng && rng.classList.contains('rng')) rs.push(rng.getBoundingClientRect());
  const m = 10;
  return rs.some((r) => e.clientX >= r.left - m && e.clientX <= r.right + m && e.clientY >= r.top - m && e.clientY <= r.bottom + m);
}
$('#score').addEventListener('click', (e) => {
  if (liveTool === 'note') return scoreTap(e); // 楽譜を書く小節を選ぶ
  if (liveTool === 'snipPlace') return snipPlaceTap(e); // 譜面の切り抜きを置く、小節の範囲を選ぶ
  if (liveTool === 'snip') { const sn = e.target.closest('.snip'); if (sn) return openSnipMenu(sn.dataset.id); return; }
  if (liveTool === 'skipLine' || liveTool === 'skipBar') return liveSkipTap(e); // ライブ編集: 省略する行・小節を、タップで選ぶ
  if (inkToolOn()) return; // 手書き中は、タップで行を移動しない
  if (memoMode || !settings.tapJump) return;
  const sech = e.target.closest('.sech');
  if (sech) return jumpTo(Number(sech.dataset.block));
  if (autoOn && hitsNowChord(e)) return stopAuto(); // 再生中の、光っているコードをタップすると停止
  const target = e.target.closest('.blk');
  if (!target) return;
  const i = Number(target.dataset.block);
  if (lineSkipped(i)) return; // 省略した行には、移動しない
  const k = chordAtPoint(e, blocks[i]);
  if (!autoMode || k < 0) return jumpTo(i);
  const tl = playTL(i);
  let start = 0;
  for (let j = 0; j < k; j++) start += unitsOf(tl[j]);
  if (autoOn) { setPos(i); unitIdx = start; unitsLeft = lineUnits(i) - start; nextAt = performance.now(); clearTimeout(tickTimer); tick(); }
  else { setPos(i); startAuto(start); }
});

// コードの位置合わせ。コードは、必ずその歌詞の先頭の真上に置く(ずらさない)。
// 歌詞が短くてコードの幅に足りないときや、拍の長さ(リズム)に満たないときは、その範囲の右に余白(.sp)を入れて広げる。
// 1拍の幅(文字サイズ × 拍の幅)を基準に、コードの長さ(拍)に比例した幅にして、小節線が行ごとに揃うようにする。
// 歌詞が長くて収まらない範囲だけは、例外として必要なだけ伸ばす。文字サイズや画面幅が変わるたびに呼ぶ
function layoutCells() {
  const score = $('#score');
  const cells = [...score.querySelectorAll('.cell')];
  const fs = parseFloat(getComputedStyle(score).fontSize) || settings.fontSize;
  const gap = fs * settings.chordScale * 0.35;
  const beatPx = settings.beatSync ? fs * settings.beatEm : 0;
  // 各コードの長さ(拍)を、行ごとの時間割りから割り当てる
  blocks.forEach((b, i) => {
    const tl = lineTL(i);
    let k = 0;
    b.el.querySelectorAll('.cell').forEach((c) => c._it.forEach((it) => { if (it.rng) it.beats = tl[k++]; }));
  });
  cells.forEach((c) => {
    c._it.forEach((it) => { if (it.sp) it.sp.style.width = ''; });
    c.style.minWidth = '';
    if (c._tb) c._tb.style.marginLeft = '';
  });
  const measure = () => cells.map((c) => {
    const base = c.getBoundingClientRect().left;
    return {
      c,
      end: c._end.getBoundingClientRect().left - base,
      items: c._it.map((it) => { const r = it.mk.getBoundingClientRect(); return { it, x: r.left - base, head: r.right - base, w: it.label.offsetWidth }; }),
    };
  });
  const first = measure();
  first.forEach((o) => o.items.forEach((d, i) => {
    const next = i + 1 < o.items.length ? o.items[i + 1].x : o.end;
    const natural = next - d.x; // いまの歌詞が使っている幅
    const target = d.it.rng && beatPx && d.it.beats ? d.it.beats * beatPx : 0;
    const need = Math.max(target, d.w + gap);
    d.spacer = Math.max(0, need - natural);
  }));
  first.forEach((o) => { // 楽譜の音符が重ならないように、足りないぶんだけ小節を広げる
    if (o.c._sco == null) return;
    const sc = shownScore(blocks[Number(o.c.closest('.blk').dataset.block)].sco), last = o.items[o.items.length - 1];
    const lack = minWidth(sc.bars[o.c._sco], stfHead(o.c), sc) * fs * STF - o.end - o.items.reduce((n, d) => n + d.spacer, 0);
    if (last && lack > 0) last.spacer += lack;
  });
  first.forEach((o) => o.items.forEach((d) => { if (d.it.sp) d.it.sp.style.width = Math.ceil(d.spacer) + 'px'; }));
  measure().forEach((o) => o.items.forEach((d, i) => {
    d.it.label.style.left = d.head + 'px'; // 歌詞の先頭(区切りの隙間のぶんだけ右)に揃える
    if (d.it.rng) {
      const next = i + 1 < o.items.length ? o.items[i + 1].x : o.end;
      d.it.rng.style.left = d.x + 'px';
      d.it.rng.style.width = Math.max(2, next - d.x - 3) + 'px';
    }
  }));
  layoutScores(fs);
  layoutSnips();
  queueInk();
}

// 文字サイズ(=1行に入る量)をその場で調整する。
// 1行は基本的に折り返さない。大きくして画面からはみ出した行だけ、小節の区切りで次の段に折り返す
function reflowLines() {
  layoutCells();
  $('#score').querySelectorAll('.segs').forEach((sg) => {
    sg.classList.remove('wrap');
    if (sg.scrollWidth > sg.clientWidth + 1) sg.classList.add('wrap');
  });
}
function setFont(px, { keepPos = true } = {}) {
  settings.fontSize = Math.max(MIN_FONT, Math.min(60, Math.round(px * 10) / 10));
  applySettings();
  reflowLines();
  const blk = blocks[pos] && blocks[pos].el;
  if (keepPos && blk) $('#score').scrollTop = Math.max(0, blk.offsetTop - $('#score').clientHeight * 0.1);
}
// 全ての行が折り返さずに収まる、最大の文字サイズを二分探索で求める
function fitWidth({ silent = false } = {}) {
  const score = $('#score');
  if (!score.querySelector('.blk') || !score.clientWidth) return;
  const fits = (size) => {
    document.documentElement.style.setProperty('--fs', size + 'px');
    layoutCells();
    return [...score.querySelectorAll('.segs')].every((sg) => {
      sg.classList.remove('wrap');
      return sg.scrollWidth <= sg.clientWidth;
    });
  };
  let lo = MIN_FONT;
  let hi = 60;
  for (let i = 0; i < 10; i++) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) lo = mid; else hi = mid;
  }
  setFont(Math.floor(lo * 10) / 10);
  if (!silent) toast('文字サイズ ' + settings.fontSize + 'px(全ての行が1段に収まる最大)');
}
// 画面幅に合わせる設定(初期値はオン)のときは、曲を開いたとき・画面の大きさや向きが変わったとき・表示が変わったときに、自動で合わせる。
// 自分で文字サイズを変えたときは自動調整をオフにして(固定)、ヘッダーのボタンでオンに戻せる
// 文字サイズ(幅)の固定は、曲ごと(セットリストから開いたときは、セットリストごと・曲ごと)に、この端末だけで覚える。
// ほかの曲には、うつらない(固定していない曲は、いつも、画面の幅に自動で合わせる)。画面の大きさは、端末ごとに違うので、同期はしない
const fitKey = () => (playCtx ? playCtx.setId : '') + ':' + cur.id;
const fitMap = () => { try { return JSON.parse(localStorage.getItem('cs.fit') || '{}'); } catch { return {}; } };
const lockedFont = () => (cur ? fitMap()[fitKey()] || null : null);
const autoFitOn = () => lockedFont() == null;
function setLockedFont(px) {
  const m = fitMap();
  if (px == null) delete m[fitKey()]; else m[fitKey()] = px;
  try { localStorage.setItem('cs.fit', JSON.stringify(m)); } catch {}
}
const refit = () => {
  const lf = lockedFont();
  if (lf == null) fitWidth({ silent: true });
  else { settings.fontSize = lf; applySettings(); reflowLines(); } // この曲は固定: 固定したときの文字サイズにする
};
function updateAutoFitBtn() {
  const on = !cur || autoFitOn();
  const b = $('#btnAutoFit');
  b.classList.toggle('on', on);
  b.textContent = on ? '自動幅' : '🔒固定'; // 文字数が同じなので、切り替わってもボタンの幅は変わらない
  b.title = on ? 'この曲は、画面の幅に自動で合わせています(押すと、いまの文字サイズで固定)' : 'この曲の文字サイズを固定しています(押すと、画面の幅に自動で合わせる)。ほかの曲には、関係しません';
}
function setAutoFit(on, { quiet = false } = {}) {
  if (!cur) return;
  setLockedFont(on ? null : settings.fontSize);
  updateAutoFitBtn();
  if (on) fitWidth({ silent: true });
  if (!quiet) toast(on ? 'この曲を、画面の幅に自動で合わせます' : 'この曲の文字サイズを固定しました(ほかの曲には、関係しません)');
}
$('#btnAutoFit').onclick = () => setAutoFit(!autoFitOn());
const manualFont = (px) => {
  const v = Math.max(MIN_FONT, Math.min(60, Math.round(px * 10) / 10));
  const was = autoFitOn();
  setLockedFont(v);
  if (was) toast('この曲の文字サイズを固定しました(ほかの曲には、関係しません)');
  updateAutoFitBtn();
  setFont(v);
};
// 画面の大きさ・向きの変化を検知して、自動で合わせ直す(幅が2px以上変わったときだけ)。
// ResizeObserver に加えて、resize / orientationchange も見る(片方が届かない環境の保険)
(() => {
  let lastW = 0;
  let timer = 0;
  const onChange = () => {
    const sc = $('#score');
    if (!sc.clientWidth || $('#player').classList.contains('hidden')) return;
    if (Math.abs(sc.clientWidth - lastW) < 2) return;
    lastW = sc.clientWidth;
    clearTimeout(timer);
    timer = setTimeout(refit, 120);
  };
  if (window.ResizeObserver) new ResizeObserver(onChange).observe($('#score'));
  window.addEventListener('resize', onChange);
  window.addEventListener('orientationchange', onChange);
})();
$('#fsDown').onclick = () => manualFont(settings.fontSize - 2);
$('#fsUp').onclick = () => manualFont(settings.fontSize + 2);

// 全画面表示: 上下のバーを全て隠して譜面を最大化する(☰で戻す)。次/前はペダル・キー・譜面タップで操作する。
// 端末の「戻る」でも、全画面表示 → 通常表示 → 一覧、の順に戻る
function setFocus(on, { fromPop = false } = {}) {
  $('#player').classList.toggle('focus', on);
  $('#btnUnfocus').classList.toggle('hidden', !on);
  window.scrollTo(0, 0); // ページ側がずれていても、バーが必ず見える位置に戻す
  reflowLines();
  if (on && !fromPop) history.pushState({ v: 'focus' }, '');
}
$('#btnFocus').onclick = () => setFocus(true);
$('#btnUnfocus').onclick = () => {
  if (history.state && history.state.v === 'focus') history.back(); else setFocus(false);
};
window.addEventListener('popstate', (e) => {
  if (!(e.state && e.state.art) && (browseOpen || repOpen)) { browseOpen = false; repOpen = false; renderLibrary(); renderRep(); } // 曲リストから、アーティスト一覧へ戻る
  const v = (e.state && e.state.v) || 'library';
  const view = ['library', 'setView', 'player'].find((id) => !$('#' + id).classList.contains('hidden'));
  if (v === 'library' && view !== 'library') { showView('library'); loadLibrary(); }
  else if (v === 'set' && view !== 'setView') { showView('setView'); loadLibrary().then(renderSetView); }
  else if (v === 'player' && $('#player').classList.contains('focus')) setFocus(false, { fromPop: true });
});

// 移調
const wrap12 = (n) => ((n + 5) % 12 + 12) % 12 - 5;
async function setTransposeTo(n) {
  const set = playSet();
  if (set) {
    // セットリスト経由のときは、この曲のキーをセットリスト側に保存する(曲本体は変えない)
    set.overrides = set.overrides || {};
    const o = set.overrides[cur.id] || {};
    set.overrides[cur.id] = { ...o, transpose: wrap12(n) };
    await saveSet(set);
  } else {
    cur.transpose = wrap12(n);
    persist();
  }
  const keep = pos;
  renderPlayer();
  setPos(keep, { scroll: false });
}
// キーは、プルダウンで選ぶ(原調からの半音の数 -5〜+6。曲のキーが分かれば、移調後のキー名も出す)
function buildKeySel(tr) {
  const sel = $('#keySel');
  const acc = cur.accidental || 'auto';
  sel.textContent = '';
  for (let n = 6; n >= -5; n--) { // +が上、-が下
    const name = cur.key ? transposeChord(cur.key, n, acc) : '';
    const label = n === 0 ? '原調' + (cur.key ? ' ' + transposeChord(cur.key, 0, acc) : '') : (name ? name + '  ' : '') + '(' + (n > 0 ? '+' : '') + n + ')';
    const o = el('option', '', label);
    o.value = String(n);
    sel.append(o);
  }
  sel.value = String(wrap12(tr));
}
$('#keySel').onchange = () => setTransposeTo(Number($('#keySel').value));
// 移調後の黒鍵の書き方(♯系 / ♭系 / 自動)を切り替える。原調(移調0)のときは、元の表記のまま
// 移調後のコードの表記: 自動 / ♯優先 / ♭優先 を、1回のタップで選ぶ
document.querySelectorAll('#accGroup button').forEach((btn) => {
  btn.onclick = () => {
    if (!cur || (cur.accidental || 'auto') === btn.dataset.acc) return;
    cur.accidental = btn.dataset.acc;
    persist();
    const keep = pos;
    renderPlayer();
    setPos(keep, { scroll: false });
  };
});

// ハイライトする行数(曲ごと)。次へ進むたびに1行ずつずれる
function setGroup(n) {
  n = Math.max(1, Math.min(8, n));
  if (n === (cur.groupLines || DEFAULT_GROUP)) return;
  cur.groupLines = n;
  persist();
  $('#grLabel').textContent = n + '行';
  setPos(pos);
}
$('#grUp').onclick = () => setGroup((cur.groupLines || DEFAULT_GROUP) + 1);
$('#grDown').onclick = () => setGroup((cur.groupLines || DEFAULT_GROUP) - 1);

// ---------- 自動モード(テンポに合わせて進行) ----------
let autoMode = false;
let autoOn = false;
let played = false; // この曲で、一度でも自動で再生したか(ペダル1つのモードで、最初の開始は今の行から)
let unitIdx = 0;    // いまの行の中の位置(16分音符単位)
let unitsLeft = 0;  // いまの行の残り
let nextAt = 0;
let tickTimer = 0;
let actx = null;

function click(accent) {
  if (!settings.click) return;
  try {
    actx ||= new (window.AudioContext || window.webkitAudioContext)();
    const o = actx.createOscillator();
    const g = actx.createGain();
    o.frequency.value = accent ? 1500 : 1000;
    g.gain.setValueAtTime(0.3, actx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, actx.currentTime + 0.06);
    o.connect(g).connect(actx.destination);
    o.start();
    o.stop(actx.currentTime + 0.07);
  } catch {}
}

// 自動モードの表示: いま追っているコードを色付けし、拍のカウントをそのコードのすぐ上に出す
function clearNow() {
  document.querySelectorAll('.ch.now').forEach((e) => { e.classList.remove('now'); const b = e.querySelector('.bt'); if (b) b.remove(); });
}
function showBeat(k, n, total, isCount = false) {
  const e = blocks[pos] && blocks[pos].chordEls[k];
  document.querySelectorAll('.ch.now').forEach((x) => { if (x !== e) { x.classList.remove('now'); const b = x.querySelector('.bt'); if (b) b.remove(); } });
  if (!e) return;
  e.classList.add('now');
  let bt = e.querySelector('.bt');
  if (!bt) { bt = el('span', 'bt'); e.append(bt); }
  bt.className = 'bt' + (isCount ? ' count' : '');
  bt.textContent = '';
  bt.append(el('b', '', n));
  if (!isCount) for (let i = 1; i <= Math.min(total, 8); i++) bt.append(el('i', i <= n ? 'on' : ''));
}

function tick() {
  if (!autoOn) return;
  $('#btnPlay').textContent = '■ 停止';
  setFab(true);
  if (unitsLeft <= 0) {
    const nj = activeAfter(pos);
    if (nj < 0) { stopAuto(); toast('最後まで進みました'); return; }
    const before = effBpm(pos);
    setPos(nj);
    unitIdx = 0;
    unitsLeft = lineUnits(pos);
    if (effBpm(pos) !== before) toast('テンポ変更: ♩=' + before + ' → ' + effBpm(pos));
  }
  const ca = chordAt(pos, unitIdx);
  const rel = ca ? unitIdx - ca.start : unitIdx;
  if (unitIdx % 4 === 0) click(rel === 0);
  if (ca && rel % 4 === 0) showBeat(ca.k, rel / 4 + 1, Math.ceil(ca.len / 4));
  unitIdx++;
  unitsLeft--;
  nextAt += 60000 / effBpm(pos) / 4;
  tickTimer = setTimeout(tick, Math.max(0, nextAt - performance.now()));
}
function startAuto(startUnit = 0) {
  if (autoOn || !blocks.length) return;
  if (lineSkipped(pos)) { const j = activeAfter(pos); if (j >= 0) { setPos(j); startUnit = 0; } }
  autoOn = true;
  played = true;
  unitIdx = startUnit;
  unitsLeft = lineUnits(pos) - startUnit;
  nextAt = performance.now();
  if (actx && actx.state === 'suspended') actx.resume();
  setPos(pos);
  tick();
}
function stopAuto() {
  autoOn = false;
  clearTimeout(tickTimer);
  $('#btnPlay').textContent = '▶ 開始';
  setFab(false);
  clearNow();
  if (blocks.length) setPos(pos, { scroll: false }); // その場で止める(スクロールもレイアウトも動かさない)
}
function setFab(on) {
  const f = $('#fab');
  f.classList.toggle('run', on);
  f.querySelector('.fi').textContent = on ? '■' : '▶';
  f.querySelector('.fl').textContent = on ? '停止' : played ? '次の行から' : '開始';
}
function setMode(auto) {
  autoMode = auto;
  if (!auto) stopAuto();
  $('#fab').classList.toggle('hidden', !auto);
  $('#score').classList.toggle('auto', auto); // 自動モードの間は、コードの上に拍のカウントを置く段を常に空けておく(開始・停止で画面が動かない)
  $('#modeManual').classList.toggle('on', !auto);
  $('#modeAuto').classList.toggle('on', auto);
  $('#btnPlay').classList.toggle('hidden', !auto);
  $('#bpmBox').classList.toggle('hidden', !auto);
}
$('#modeManual').onclick = () => setMode(false);
$('#modeAuto').onclick = () => setMode(true);
$('#btnPlay').onclick = () => (autoOn ? stopAuto() : startAuto());
// タップテンポ: 曲に合わせて続けてタップすると、間隔の平均からBPMを決める(2秒以上空くとやり直し)
function makeTapper(apply) {
  let taps = [];
  return () => {
    const now = performance.now();
    if (taps.length && now - taps[taps.length - 1] > 2000) taps = [];
    taps.push(now);
    taps = taps.slice(-7);
    if (taps.length < 2) return null;
    const avg = (taps[taps.length - 1] - taps[0]) / (taps.length - 1);
    const bpm = Math.max(30, Math.min(300, Math.round(60000 / avg)));
    apply(bpm);
    return bpm;
  };
}
$('#tapTempo').onclick = makeTapper((bpm) => { cur.bpm = bpm; showBpm(); persist(); });
$('#bpmBox').addEventListener('click', (e) => {
  const d = Number(e.target.dataset.d);
  if (!d) return;
  cur.bpm = Math.max(30, Math.min(300, cur.bpm + d));
  showBpm();
  persist();
});

// ---------- キー / ペダル ----------
// ペダル(キーボードとして接続されるもの)の割り当ては、設定画面で自由に変えられる
let capturing = null; // 割り当て待ちの動作名
// ペダルと同じ動作(自動モード): 動いていれば停止、止まっていれば次の行の頭から開始(曲を開いて最初の開始だけは今の行から)
function pedalToggle() {
  if (autoOn) stopAuto();
  else if (!played) startAuto();
  else if (pos < blocks.length - 1) { jumpTo(pos + 1); startAuto(); }
  else next();
}
$('#fab').onclick = pedalToggle;
document.addEventListener('keydown', (e) => {
  if (capturing) return;
  if ($('#player').classList.contains('hidden') || document.querySelector('dialog[open]')) return;
  if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
  const k = e.key;
  const has = (a) => (settings.keys[a] || []).includes(k);
  if (autoMode && (has('next') || has('play'))) { // 自動モードのペダル: 1回で停止、もう1回で次の行から開始
    if (e.repeat) return e.preventDefault();
    pedalToggle();
  } else if (has('play') && autoMode) { if (!e.repeat) autoOn ? stopAuto() : startAuto(); }
  else if (has('next')) { if (!e.repeat) next(); }
  else if (has('prev')) { if (!e.repeat) prev(); }
  else if (has('nextSong')) { if (!e.repeat) gotoSong(1); }
  else if (has('prevSong')) { if (!e.repeat) gotoSong(-1); }
  else return;
  e.preventDefault();
  // ボタンにフォーカスが残っていると、スペースやEnterのキーを離したときにそのボタンが押されたことになり、
  // 停止した直後に開始し直してしまう(ペダルが「開始」ボタンを押し直す)。フォーカスを外し、キーを離したときの動作も止める
  if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
});
document.addEventListener('keyup', (e) => {
  if ($('#player').classList.contains('hidden') || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
  const all = Object.values(settings.keys).flat();
  if (all.includes(e.key) && !document.querySelector('dialog[open]')) e.preventDefault();
});
const KEY_ACTIONS = [['next', '次へ(次の行)'], ['prev', '前へ(前の行)'], ['play', '開始/停止(自動モード)'], ['nextSong', '次の曲(セットリスト)'], ['prevSong', '前の曲(セットリスト)']];
const KEY_NAMES = { ' ': 'Space', ArrowRight: '→', ArrowLeft: '←', ArrowUp: '↑', ArrowDown: '↓', PageDown: 'PageDown', PageUp: 'PageUp', Enter: 'Enter', Backspace: 'Backspace' };
const keyName = (k) => KEY_NAMES[k] || (k.length === 1 ? k.toUpperCase() : k);
function renderKeyMap() {
  const box = $('#keyMap');
  box.textContent = '';
  KEY_ACTIONS.forEach(([act, label]) => {
    const row = el('div', 'keyrow');
    row.append(el('span', 'kl', label));
    const chipsEl = el('span', 'kchips');
    (settings.keys[act] || []).forEach((k) => {
      const c = el('button', 'kchip', keyName(k) + ' ✕');
      c.type = 'button'; c.title = 'この割り当てを外す';
      c.onclick = () => { settings.keys[act] = settings.keys[act].filter((x) => x !== k); applySettings(); renderKeyMap(); };
      chipsEl.append(c);
    });
    if (!(settings.keys[act] || []).length) chipsEl.append(el('span', 'kempty', '(未割り当て)'));
    row.append(chipsEl);
    const add = el('button', '', capturing === act ? 'キー/ペダルを押してください…' : '＋ 割り当て');
    add.type = 'button';
    add.onclick = () => captureKey(act);
    row.append(add);
    box.append(row);
  });
}
// 次に押されたキー(ペダルを踏んだときの信号)を、その動作に割り当てる
function captureKey(act) {
  capturing = act;
  renderKeyMap();
  const onKey = (e) => {
    e.preventDefault();
    e.stopPropagation();
    window.removeEventListener('keydown', onKey, true);
    capturing = null;
    if (e.key !== 'Escape') {
      // 同じキーが、重なると困る動作(次へ/前へ/曲送り)に割り当て済みなら、そちらから外す
      const conflicts = { next: ['prev', 'nextSong', 'prevSong'], prev: ['next', 'nextSong', 'prevSong'], nextSong: ['next', 'prev', 'prevSong'], prevSong: ['next', 'prev', 'nextSong'], play: [] }[act];
      conflicts.forEach((o) => { settings.keys[o] = (settings.keys[o] || []).filter((x) => x !== e.key); });
      if (!settings.keys[act].includes(e.key)) settings.keys[act] = [...settings.keys[act], e.key];
      applySettings();
      toast('「' + keyName(e.key) + '」を割り当てました');
    }
    renderKeyMap();
  };
  window.addEventListener('keydown', onKey, true);
}
$('#keyReset').onclick = () => { settings.keys = JSON.parse(JSON.stringify(DEFAULT_KEYS)); applySettings(); renderKeyMap(); };

// ---------- 演奏メモ ----------
const TAGS = ['ブレイク', 'キメ', '弱く', '強く', 'ストローク', 'カポ', 'メモ'];
let memoCtx = null;
function openMemo(si, li, memo) {
  const ln = parsed.sections[si].lines[li];
  memoCtx = { si, li, memo, tag: memo ? memo.tag : '', anchor: lineLyric(ln).trim() };
  $('#memoLine').textContent = (parsed.sections[si].name || '') + ' / ' + (memoCtx.anchor || ln.segs.map((s) => s.chord).join(' '));
  $('#mText').value = memo ? memo.text : '';
  $('#mDelete').classList.toggle('hidden', !memo);
  const chips = $('#memoTags');
  chips.textContent = '';
  TAGS.forEach((t) => {
    const b = el('button', memoCtx.tag === t ? 'on' : '', t);
    b.type = 'button';
    b.onclick = () => { memoCtx.tag = memoCtx.tag === t ? '' : t; [...chips.children].forEach((c) => c.classList.toggle('on', c.textContent === memoCtx.tag)); };
    chips.append(b);
  });
  $('#memoDlg').showModal();
}
async function saveMemos() {
  await persist();
  const keep = pos;
  renderScore();
  setPos(keep, { scroll: false });
}
$('#mSave').onclick = async () => {
  const text = $('#mText').value.trim();
  if (!text && !memoCtx.tag) return toast('メモの内容を入力してください');
  const { si, li, anchor, tag, memo } = memoCtx;
  if (memo) Object.assign(memo, { text, tag, anchor, si, li });
  else (cur.memos ||= []).push({ id: uid(), si, li, anchor, tag, text });
  $('#memoDlg').close();
  await saveMemos();
};
$('#mDelete').onclick = async () => {
  cur.memos = cur.memos.filter((m) => m !== memoCtx.memo);
  $('#memoDlg').close();
  await saveMemos();
};
// (メモの編集は、「ライブメモ」の「メモ」から)

// ---------- 曲情報 ----------
$('#btnInfo').onclick = () => {
  $('#fTitle').value = cur.title; $('#fArtist').value = cur.artist || '';
  $('#fKey').value = cur.key || ''; $('#fCapo').value = cur.capo || 0; $('#fBpm').value = cur.bpm;
  $('#fGroup').value = cur.groupLines || DEFAULT_GROUP;
  $('#fMemo').value = cur.songMemo || ''; $('#fUrl').value = cur.url || '';
  $('#fTags').value = (cur.tags || []).join(',');
  $('#infoDlg').showModal();
};
$('#fTap').onclick = makeTapper((bpm) => { $('#fBpm').value = bpm; });
$('#fOpenWeb').onclick = () => openExternal($('#fUrl').value.trim() || 'https://ja.chordwiki.org/');
$('#fSave').onclick = async () => {
  Object.assign(cur, {
    title: $('#fTitle').value.trim() || '無題', artist: $('#fArtist').value.trim(), key: $('#fKey').value.trim(),
    capo: Number($('#fCapo').value) || 0, bpm: Math.max(30, Math.min(300, Number($('#fBpm').value) || 100)),
    groupLines: Math.max(1, Math.min(8, Number($('#fGroup').value) || DEFAULT_GROUP)),
    songMemo: $('#fMemo').value,
    tags: parseTags($('#fTags').value), url: $('#fUrl').value.trim(),
  });
  await persist();
  await shareInfo(cur);
  $('#infoDlg').close();
  const keep = pos;
  renderPlayer();
  setPos(keep, { scroll: false });
  if (cur.songMemo) toast('曲メモ: ' + cur.songMemo.split('\n')[0]);
};
$('#fEditText').onclick = () => { $('#infoDlg').close(); openImport(cur); };
const startChordAI = () => {
  if ($('#infoDlg').open) $('#infoDlg').close();
  const song = cur;
  openChordAI(song, {
    onSave: async (text) => { // ChordPro(ChordAI形式)で上書き。元のテキストは、最初の1回だけ prevRaw に残す
      if (!song.prevRaw && !/\[\|\|?\]/.test(song.raw)) song.prevRaw = song.raw;
      song.raw = text; song.updatedAt = Date.now();
      await db.putSong(song);
    },
    onClose: async () => { await loadLibrary(); openSong(song.id); },
  });
};
$('#fChordAI').onclick = $('#btnChordAI').onclick = startChordAI;
$('#fDelete').onclick = async () => {
  if (!confirm('「' + fullTitle(cur) + '」を削除した曲に移します(あとで戻せます)。よろしいですか?')) return;
  $('#infoDlg').close();
  const gone = cur;
  goLibrary();
  await trashSong(gone);
};

// プレーヤーから、開いてきた画面(一覧 or セットリスト)へ戻る。先に画面を切り替え、そのあとで履歴を整える
async function backFromPlayer() {
  const toSet = !!playCtx;
  showView(toSet ? 'setView' : 'library');
  await loadLibrary();
  if (toSet) renderSetView();
}
// 画面上の「← 一覧」は、端末の「戻る」と同じ動き(履歴を1つ戻る)
const goLibrary = () => {
  const v = history.state && history.state.v;
  backFromPlayer();
  if (v === 'focus') history.go(-2); else if (v === 'player') history.back();
};
$('#btnBack').onclick = goLibrary;

// ---------- 設定ダイアログ ----------
function openSettings() {
  $('#sFont').value = settings.fontSize; $('#oFont').textContent = settings.fontSize + 'px';
  $('#sLyric').value = settings.lyricScale; $('#oLyric').textContent = Math.round(settings.lyricScale * 100) + '%';
  $('#sChord').value = settings.chordScale; $('#oChord').textContent = Math.round(settings.chordScale * 100) + '%';
  $('#sTheme').value = settings.theme; $('#sBeats').value = settings.beatsPerChord;
  $('#sBeatSync').checked = settings.beatSync; $('#sBeatEm').value = settings.beatEm; $('#oBeat').textContent = settings.beatEm.toFixed(1) + 'em';
  $('#sFollow').checked = settings.followTempo; $('#sClick').checked = settings.click; $('#sTap').checked = settings.tapJump; $('#sDensity').value = settings.view.density === 'roomy' ? 'roomy' : 'compact';
  fillColorInputs();
  fillPresetSelect();
  $('#btnDesigns').textContent = 'アプリデザイン(配色)の一覧: ' + ((designOf(settings.design) || {}).name || '標準');
  renderKeyMap();
  $('#sRangeStyle').value = settings.rangeStyle;
  $('#settingsDlg').showModal();
}
$('#btnSettings').onclick = openSettings;
$('#btnSettings2').onclick = openSettings;
$('#settingsDlg').addEventListener('input', (e) => {
  if (e.target.id === 'sFont') { // 文字サイズのスライダーを動かしたときだけ(自動で合わせた小数の値を、ほかの操作で上書きしない)
    settings.fontSize = Number($('#sFont').value);
    if (cur && !$('#player').classList.contains('hidden')) { if (autoFitOn()) toast('この曲の文字サイズを固定しました(ほかの曲には、関係しません)'); setLockedFont(settings.fontSize); updateAutoFitBtn(); } // 自分で変えたら、この曲だけ、固定する
    $('#oFont').textContent = settings.fontSize + 'px';
  }
  settings.lyricScale = Number($('#sLyric').value);
  $('#oLyric').textContent = Math.round(settings.lyricScale * 100) + '%';
  settings.chordScale = Number($('#sChord').value);
  $('#oChord').textContent = Math.round(settings.chordScale * 100) + '%';
  if ($('#sTheme').value !== settings.theme) switchTheme($('#sTheme').value);
  settings.beatsPerChord = Math.max(1, Math.min(16, Number($('#sBeats').value) || 4));
  settings.beatSync = $('#sBeatSync').checked; settings.beatEm = Number($('#sBeatEm').value); $('#oBeat').textContent = settings.beatEm.toFixed(1) + 'em';
  settings.followTempo = $('#sFollow').checked; settings.click = $('#sClick').checked; settings.tapJump = $('#sTap').checked; settings.view.density = $('#sDensity').value;
  applySettings();
  if (!$('#player').classList.contains('hidden')) refit(); // 幅の設定などは、配置のやり直し(自動幅のときは合わせ直し)が要る
});

// ---------- アプリの更新 / 色の設定 ----------
// 保存した曲は消さずに、アプリ本体のキャッシュだけを捨てて読み込み直す(公開し直した新しい版を取り込むとき)
async function refreshApp() {
  toast('更新しています…');
  try {
    for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
    for (const k of await caches.keys()) await caches.delete(k);
  } catch {}
  location.reload();
}
$('#btnRefresh2').onclick = refreshApp;

const cssHex = (name) => {
  const d = document.createElement('div');
  d.style.color = `var(${name})`;
  document.body.append(d);
  const rgb = getComputedStyle(d).color.match(/\d+/g).slice(0, 3).map(Number);
  d.remove();
  return '#' + rgb.map((n) => n.toString(16).padStart(2, '0')).join('');
};
function presetList() {
  return settings.custom ? [...PRESETS, { id: 'custom', name: '自分用(保存した色)', ...settings.custom }] : PRESETS;
}
function fillPresetSelect() {
  const sel = $('#sPreset');
  sel.textContent = '';
  const ph = el('option', '', 'プリセットを選ぶ…');
  ph.value = '';
  sel.append(ph);
  presetList().forEach((p) => { const o = el('option', '', p.name); o.value = p.id; sel.append(o); });
  sel.value = settings.preset || '';
}
$('#sPreset').onchange = () => {
  const p = presetList().find((x) => x.id === $('#sPreset').value);
  if (!p) return;
  settings.colorsByTheme = settings.colorsByTheme || {};
  settings.colorsByTheme[settings.theme] = { ...(settings.colors || {}) };
  settings.preset = p.id;
  settings.theme = p.theme;
  settings.colors = { ...p.colors };
  updateThemeButtons();
  $('#sTheme').value = settings.theme;
  applySettings();
  fillColorInputs();
};
$('#presetSave').onclick = () => {
  const colors = {};
  Object.keys(COLOR_VARS).forEach((k) => { colors[k] = cssHex(COLOR_VARS[k]); });
  settings.custom = { theme: settings.theme, colors };
  settings.preset = 'custom';
  applySettings();
  fillPresetSelect();
  toast('今の色を「自分用」に保存しました');
};
function fillColorInputs() {
  document.querySelectorAll('[data-ck]').forEach((i) => { i.value = cssHex(COLOR_VARS[i.dataset.ck]); });
}
document.querySelectorAll('[data-ck]').forEach((i) => i.addEventListener('input', () => {
  settings.colors = { ...(settings.colors || {}), [i.dataset.ck]: i.value };
  settings.preset = ''; // 手で直したので「プリセット」ではなくなる
  $('#sPreset').value = '';
  applySettings();
}));
$('#colorReset').onclick = () => { settings.colors = {}; settings.preset = ''; applySettings(); fillColorInputs(); fillPresetSelect(); };

// ---------- アプリデザイン(配色)の一覧 ----------
let designCat = '';
function setDesign(id) {
  if (!settings.design && id) settings.plainColors = { theme: settings.theme, colors: settings.colors, colorsByTheme: settings.colorsByTheme, preset: settings.preset }; // 「標準」に戻したとき、自分で直した色も戻す
  if (id) { if (id !== settings.design) settings.theme = designOf(id).mode; Object.assign(settings, { colors: {}, colorsByTheme: {}, preset: '' }); }
  else if (settings.plainColors) { Object.assign(settings, settings.plainColors); delete settings.plainColors; }
  settings.design = id;
  applySettings();
  updateThemeButtons();
  if (!$('#player').classList.contains('hidden')) refit();
}
function designCard(d) {
  const b = el('button', 'dgcard'), p = el('span', 'dgp'), { ui, score } = buildDesign(d, d.mode);
  b.type = 'button'; b.dataset.id = d.id;
  Object.entries(ui).forEach(([k, c]) => p.style.setProperty(k, c));
  Object.entries(score).forEach(([k, c]) => p.style.setProperty(COLOR_VARS[k], c));
  const line = (cls, ch, ly) => { const l = el('span', 'dgl ' + cls); l.append(el('b', '', ch), el('span', '', ly)); return l; };
  const top = el('span', 'dgt'); top.append(el('i', 'm'), el('i', 's'), el('i', 'r'));
  const sc = el('span', 'dgs'); sc.append(line('cur', 'C G', 'あさのひかり'), line('', 'Am F', 'ゆめのつづき'));
  if (d.metal) { p.classList.add('metal'); p.style.setProperty('--metal-art', metalArt(d, d.mode)['--metal-art']); }
  p.append(top, sc); p.setAttribute('aria-hidden', 'true');
  b.append(p, el('span', 'dgn', d.name));
  b.onclick = () => { setDesign(d.id); renderDesigns(); };
  return b;
}
function renderDesigns() {
  const mine = settings.myDesigns || [], cats = [...new Set(DESIGNS.map((d) => d.cat)), ...(mine.length ? ['自分で作った'] : [])], cur = designOf(settings.design);
  if (!cats.includes(designCat)) designCat = (cur && cur.cat) || cats[0];
  const nav = $('#dgCats'), top = nav.scrollLeft;
  nav.textContent = '';
  cats.forEach((c) => { const b = el('button', c === designCat ? 'on' : '', c); b.type = 'button'; b.setAttribute('aria-pressed', c === designCat); b.onclick = () => { designCat = c; renderDesigns(); }; nav.append(b); });
  nav.scrollLeft = top;
  $('#dgGrid').replaceChildren(...[...DESIGNS, ...mine].filter((d) => d.cat === designCat).map(designCard));
  $('#dgGrid').querySelectorAll('.dgcard').forEach((b) => { const on = b.dataset.id === settings.design; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  $('#dgNow').textContent = 'いまの配色: ' + (cur ? cur.name : '標準');
  $('#dgStd').disabled = !cur;
  $('#dgDark').classList.toggle('on', settings.theme === 'dark'); $('#dgLight').classList.toggle('on', settings.theme === 'light');
  $('#dgDel').classList.toggle('hidden', !mine.includes(cur));
}
function openDesigns() {
  designCat = '';
  renderDesigns();
  $('#designDlg').showModal();
}
$('#btnDesigns').onclick = () => { $('#settingsDlg').close(); openDesigns(); };
$('#dgStd').onclick = () => { setDesign(''); renderDesigns(); };
['dark', 'light'].forEach((t) => { $(t === 'dark' ? '#dgDark' : '#dgLight').onclick = () => { switchTheme(t); if (!$('#player').classList.contains('hidden')) refit(); renderDesigns(); }; });
// 自分で作る: 5つの色を選ぶと、残りの色と、文字の色は自動で決まる
const myDraft = () => {
  const v = (k) => $(`[data-dk=${k}]`).value, [L, C, h] = toLch(v('s'));
  return { id: 'my-' + uid(), name: $('#dgName').value.trim() || '自分のデザイン', cat: '自分で作った', mode: L > 0.55 ? 'light' : 'dark', s: [Math.round(h), Math.min(2.4, C / 0.035)], a: v('a'), b: v('b'), hl: v('hl'), c: v('c'), metal: $('#dgMetal').checked };
};
const drawDraft = () => { const c = designCard(myDraft()); c.onclick = null; c.tabIndex = -1; $('#dgPreview').replaceChildren(c); };
$('#dgMake').addEventListener('toggle', () => { // いまの配色を、出発点にする
  if (!$('#dgMake').open) return;
  Object.entries({ s: '--bg', a: '--pri-c, var(--accent)', b: '--sel, var(--chord)', hl: '--hl', c: '--chord' }).forEach(([k, v]) => { $(`[data-dk=${k}]`).value = cssHex(v); });
  $('#dgMetal').checked = !!(designOf(settings.design) || {}).metal;
  drawDraft();
});
$('#dgMake').addEventListener('input', drawDraft);
$('#dgName').onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); $('#dgSave').click(); } }; // Enterで、保存せずに閉じてしまわないように
$('#dgSave').onclick = () => {
  const d = myDraft();
  settings.myDesigns = [...(settings.myDesigns || []), d];
  setDesign(d.id); designCat = d.cat; $('#dgName').value = ''; $('#dgMake').open = false;
  renderDesigns();
  toast('「' + d.name + '」を保存しました');
};
$('#dgDel').onclick = () => {
  const id = settings.design;
  if (!confirm('「' + designOf(id).name + '」を削除しますか？')) return;
  setDesign('');
  settings.myDesigns = settings.myDesigns.filter((d) => d.id !== id);
  applySettings(); renderDesigns();
};

// ---------- 区切り(歌詞を色で囲む)のオンオフと形 ----------
function setRange(on, style) {
  if (on !== undefined) settings.rangeOn = on;
  if (style) settings.rangeStyle = style;
  applySettings();
  if (!$('#player').classList.contains('hidden')) refit(); // オフのときは、コードの変わり目の隙間をなくすので、配置をやり直す
}
$('#btnRange').onclick = () => { setRange(!settings.rangeOn); toast(settings.rangeOn ? '歌詞の区切りを表示' : '歌詞の区切りを非表示'); };
(() => {
  const sel = $('#sRangeStyle');
  RANGE_STYLES.forEach(([v, t]) => { const o = el('option', '', t); o.value = v; sel.append(o); });
  sel.onchange = () => setRange(true, sel.value);
})();

// ---------- ライト / ダークの1タップ切り替え ----------
// 色の指定(settings.colors)は、ライトとダークで別々に覚えておく(切り替えても、それぞれの配色が戻る)
function switchTheme(next) {
  if (next === settings.theme) return;
  settings.colorsByTheme = settings.colorsByTheme || {};
  settings.colorsByTheme[settings.theme] = { ...(settings.colors || {}) };
  settings.colors = { ...(settings.colorsByTheme[next] || {}) };
  settings.theme = next;
  settings.preset = '';
  applySettings();
  updateThemeButtons();
  const sel = $('#sTheme');
  if (sel) sel.value = next;
}
function updateThemeButtons() {
  document.querySelectorAll('.themebtn').forEach((b) => { b.textContent = settings.theme === 'dark' ? '☀' : '🌙'; b.title = settings.theme === 'dark' ? 'ライトモードに切り替え' : 'ダークモードに切り替え'; });
}
document.querySelectorAll('.themebtn').forEach((b) => { b.onclick = () => { switchTheme(settings.theme === 'dark' ? 'light' : 'dark'); setTimeout(() => { if (!$('#player').classList.contains('hidden')) refit(); }, 0); }; });
updateThemeButtons();

// ---------- 画面を消さない ----------
let wake = null;
async function keepAwake() {
  try { wake = await navigator.wakeLock?.request('screen'); } catch {}
}
function releaseAwake() { try { wake?.release(); } catch {} wake = null; }
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !$('#player').classList.contains('hidden')) keepAwake();
});

// ---------- ホーム画面へのインストール ----------
// ページ内の <link rel=manifest> が見当たらない端末があったため、無ければ付け直す(Chromeは、あとから足した分も読み直す)
if (!document.querySelector('link[rel=manifest]')) {
  const l = document.createElement('link');
  l.rel = 'manifest';
  l.href = 'manifest.webmanifest';
  document.head.append(l);
}
// Chromeのメニューから「インストールできない」と言われる端末でも、アプリ内のボタンから直接インストールを呼び出せることがある。
// それでも出ないときは、診断で原因の手がかりを集める
let installEvt = null;
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches || navigator.standalone;
function updateInstallUi() {
  const b = $('#btnInstall');
  b.disabled = !installEvt;
  $('#installMsg').textContent = isStandalone() ? 'すでにインストールされたアプリとして起動しています。'
    : installEvt ? 'この端末にインストールできます。「インストール」を押してください。'
      : 'Chromeがインストールを許可していない状態です(もう少し待つと出ることがあります)。出ないときは「診断」を押してください。';
}
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; updateInstallUi(); });
window.addEventListener('appinstalled', () => { installEvt = null; toast('インストールしました'); updateInstallUi(); });
$('#btnInstall').onclick = async () => {
  if (!installEvt) return;
  installEvt.prompt();
  const r = await installEvt.userChoice.catch(() => ({}));
  if (r.outcome === 'accepted') toast('インストールしています…');
  installEvt = null;
  updateInstallUi();
const APP_VERSION = '2026-12-31 端末を増やしたときの設定(v5)'; // 各端末が最新の版か、確認するための印
$('#appVer').textContent = 'アプリの版: ' + APP_VERSION + '(端末ごとに違う場合は、「↻ 更新」を押してください)';
};
$('#btnDiag').onclick = async () => {
  const out = $('#diagOut');
  out.classList.remove('hidden');
  const L = [];
  const ok = (c, t) => L.push((c ? '○ ' : '× ') + t);
  ok(location.protocol === 'https:' || location.hostname === 'localhost', 'HTTPSで開いている(' + location.protocol + ')');
  ok(isStandalone(), 'すでにアプリとして起動中: ' + (isStandalone() ? 'はい' : 'いいえ'));
  ok(!!navigator.serviceWorker && !!navigator.serviceWorker.controller, 'Service Workerが動いている');
  try {
    const link = document.querySelector('link[rel=manifest]') || { href: new URL('manifest.webmanifest', location.href).href };
    ok(!!document.querySelector('link[rel=manifest]'), '<link rel=manifest> がページ内にある(なければ、自動で付け直す)');
    const res = await fetch(link.href, { cache: 'no-cache' });
    const m = await res.json();
    ok(res.ok, 'manifestを読める(' + res.status + ')');
    ok(m.name && m.start_url && ['standalone', 'fullscreen', 'minimal-ui'].includes(m.display), 'name / start_url / display: ' + [m.name, m.start_url, m.display].join(' / '));
    for (const ic of m.icons || []) {
      const u = new URL(ic.src, link.href).href;
      const r = await fetch(u, { cache: 'no-cache' }).catch(() => null);
      ok(r && r.ok && /image\/png/.test(r.headers.get('content-type') || ''), 'アイコン ' + ic.sizes + ' (' + (ic.purpose || 'any') + ')');
    }
  } catch (e) { ok(false, 'manifestの確認に失敗: ' + e.message); }
  if (navigator.getInstalledRelatedApps) {
    try { const a = await navigator.getInstalledRelatedApps(); L.push('・インストール済みの関連アプリ: ' + a.length + '件'); } catch {}
  }
  L.push('・タブ: ' + (window.top === window ? '単独' : '埋め込み(iframe)') + ' / ページ内のlink: ' + [...document.querySelectorAll('link')].map((l) => l.rel).join(',') + ' / 参照元: ' + (document.referrer || 'なし'));
  ok(!!installEvt, 'Chromeからインストール可能の合図(beforeinstallprompt)が来ている');
  const m = navigator.userAgent.match(/Chrome\/([\d.]+)/);
  L.push('・Chrome ' + (m ? m[1] : '不明') + ' / ' + (/Mobile/.test(navigator.userAgent) ? 'モバイル表示' : 'PC版サイト表示') + ' / 画面 ' + innerWidth + '×' + innerHeight);
  L.push('');
  L.push(!installEvt && !isStandalone()
    ? '合図が来ていない場合の確認: ①Chromeの「PC版サイト」を切る ②すでに同じアプリが入っていないか(アプリ一覧・別のユーザー/セキュアフォルダ) ③Chromeと「Google Play開発者サービス」を最新にする ④Chromeの︙→「ホーム画面に追加」から、ショートカットとして追加する(アプリ扱いにならないが、起動はできる) ⑤一度このタブを閉じて開き直す。'
    : '問題は見つかりませんでした。');
  out.textContent = L.join('\n');
};
updateInstallUi();

// ---------- ライブ編集(セットリスト専用) ----------
// セットリストから開いた曲に、そのライブだけの編集を入れる: Sペンの手書き / 行・小節の省略(復元もできる)。
// 内容は、セットリストの、その曲の設定(overrides)に入る(曲本体は変わらない。同期の対象)
let liveTool = null;           // 'pen' | 'erase' | 'lasso' | 'skipLine' | 'skipBar' | null
const inkToolOn = () => liveTool === 'pen' || liveTool === 'erase' || liveTool === 'lasso';
// ペンの設定(色・太さ・直線補正)は、端末に覚える
const inkPref = (() => { try { return (() => { const j = JSON.parse(localStorage.getItem('cs.ink') || '{}'); return { color: 'fg', width: 3.5, shape: !!j.straight, ...j, adapt: true }; })(); } catch { return { color: 'fg', width: 3.5, shape: false, adapt: true }; } })();
const saveInkPref = () => { try { localStorage.setItem('cs.ink', JSON.stringify(inkPref)); } catch {} };
const INK_COLORS = { fg: null, red: '#ef4444', blue: '#3b82f6', green: '#22c55e' };
// すべての操作(手書き・省略など)を、1個ずつ戻せるように、変える前の状態(その曲の設定)を、覚えておく
let liveUndo = { id: null, stack: [] };
async function saveLive(o, { noUndo = false } = {}) {
  const set = playSet();
  if (!set) return;
  if (!noUndo) {
    if (liveUndo.id !== cur.id) liveUndo = { id: cur.id, stack: [] };
    liveUndo.stack.push(JSON.stringify(playOv() || {}));
    if (liveUndo.stack.length > 60) liveUndo.stack.shift();
  }
  set.overrides = set.overrides || {};
  o.at = Date.now(); // この曲のライブ編集を、いつ変えたか(同期で、曲ごとに、新しい方を採用する)
  set.overrides[cur.id] = o;
  await saveSet(set);
  applySkipClasses();
  queueInk();
  updateUndoBtn();
}
function updateUndoBtn() { const n = liveUndo.id === (cur && cur.id) ? liveUndo.stack.length : 0; $('#lvUndo').disabled = !n; }
const liveOvForWrite = () => { const set = playSet(); return set ? { ...(playOv() || {}) } : null; };

function applySkipClasses() {
  const sk = skipSets();
  blocks.forEach((b, i) => {
    b.el.classList.toggle('skipped', sk.lines.has(i));
    b.el.querySelectorAll('.cell').forEach((c, ci) => c.classList.toggle('skipbar', sk.bars.has(i + ':' + ci)));
  });
  const n = sk.lines.size + sk.bars.size;
  $('#lvRestore').dataset.n = n || '';
  $('#lvRestore').disabled = !n;
}
async function liveSkipTap(e) {
  const blk = e.target.closest('.blk');
  if (!blk) return;
  const i = Number(blk.dataset.block);
  const o = liveOvForWrite();
  if (!o) return;
  if (liveTool === 'skipLine') {
    const set = new Set(o.skipLines || []);
    if (set.has(i)) set.delete(i); else set.add(i);
    o.skipLines = [...set].sort((a, b) => a - b);
  } else {
    const cell = e.target.closest('.cell');
    if (!cell) return;
    const ci = [...blk.querySelectorAll('.cell')].indexOf(cell);
    const key = i + ':' + ci;
    const set = new Set(o.skipBars || []);
    if (set.has(key)) set.delete(key); else set.add(key);
    o.skipBars = [...set];
  }
  const keep = pos;
  await saveLive(o);
  if (lineSkipped(keep)) { const j = activeAfter(keep); setPos(j >= 0 ? j : activeBefore(keep) >= 0 ? activeBefore(keep) : keep, { scroll: false }); } else setPos(keep, { scroll: false });
}
$('#lvRestore').onclick = async () => {
  const o = liveOvForWrite();
  if (!o) return;
  const n = skipSets();
  if (!confirm(`省略した ${n.lines.size}行・${n.bars.size}小節を、すべて復元します。よろしいですか?\n(あとで、「1個戻す」で、省略に戻せます)`)) return;
  o.skipLines = []; o.skipBars = [];
  await saveLive(o);
  setPos(pos, { scroll: false });
  toast('省略を、すべて復元しました');
};

// ---- 手書き ----
// 描く場所(キャンバス)は、譜面の表示範囲と同じ大きさの1枚(スクロールしても、同じ場所に置き、スクロールのたびに描き直す)。
// 大きな譜面全体に描くより、ずっと軽いので、ペンの動きに、すぐ付いてくる
let inkQueued = 0;
function queueInk() { if (inkQueued) return; inkQueued = requestAnimationFrame(() => { inkQueued = 0; redrawInk(); }); }
const inkCv = () => document.getElementById('inkCv');
function setupInk() {
  const stage = document.querySelector('.stage');
  let cv = inkCv();
  if (!cv) {
    cv = el('canvas'); cv.id = 'inkCv';
    stage.append(cv);
    $('#score').addEventListener('scroll', queueInk, { passive: true });
    window.addEventListener('resize', queueInk);
  }
  cv.classList.toggle('on', inkToolOn());
  queueInk();
}
function sizeInk() {
  const cv = inkCv(), score = $('#score');
  const dpr = Math.min((window.devicePixelRatio || 1) * inkZ, 3); // 拡大しているときは、細かく描く
  const w = score.clientWidth, h = score.clientHeight;
  if (!w || !h) return cv._ctx || cv.getContext('2d'); // 全画面への切り替え中など、大きさが0のときは、作り直さない
  if (cv._w !== w || cv._h !== h || cv._d !== dpr) {
    cv.style.width = w + 'px'; cv.style.height = h + 'px';
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    cv._w = w; cv._h = h; cv._d = dpr;
    cv._ctx = cv.getContext('2d');
  }
  cv._ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return cv._ctx;
}
const inkColorOf = (c) => (c && c[0] === '#' ? c : INK_COLORS[c] || getComputedStyle(document.documentElement).getPropertyValue('--fg').trim() || '#fff');
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
// ---- ハイライトに重なった線は、見やすい色にする ----
let hlRgb = null;
const hlColor = () => { // ハイライトの背景色(色の設定に合わせて、そのつど読む)
  const p = document.createElement('div');
  p.style.cssText = 'position:fixed;left:-9px;top:-9px;width:1px;height:1px;background:var(--hl)';
  document.body.append(p);
  hlRgb = rgbOf(getComputedStyle(p).backgroundColor);
  p.remove();
  return hlRgb;
};
// ユーザーが選んだ色が、ハイライトの背景と見分けにくければ、色合いを残したまま暗く(または明るく)する。それでも足りなければ、黒か白
function adaptInk(c, bg) {
  const base = rgbOf(inkColorOf(c));
  if (contrast(base, bg) >= 3.2) return `rgb(${base.join(',')})`;
  let best = null;
  for (const target of [[0, 0, 0], [255, 255, 255]]) {
    for (let t = 0.15; t <= 0.9; t += 0.15) {
      const mixed = base.map((v, i) => Math.round(v + (target[i] - v) * t));
      if (contrast(mixed, bg) >= 4.5) { if (!best || t < best.t) best = { t, c: mixed }; break; }
    }
  }
  if (best) return `rgb(${best.c.join(',')})`;
  return contrast([0, 0, 0], bg) >= contrast([255, 255, 255], bg) ? '#111' : '#fff';
}
function inkStyle(ctx, color, w) { ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; }
function inkFull(ctx, pts, color, w) { // 1本の線を、まとめて描く
  inkStyle(ctx, color, w);
  if (pts.length === 1) { ctx.beginPath(); ctx.arc(pts[0][0], pts[0][1], w / 2, 0, Math.PI * 2); ctx.fill(); return; }
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  if (pts.length === 2) ctx.lineTo(pts[1][0], pts[1][1]);
  else {
    for (let k = 1; k < pts.length - 1; k++) { const m = mid(pts[k], pts[k + 1]); ctx.quadraticCurveTo(pts[k][0], pts[k][1], m[0], m[1]); }
    ctx.lineTo(pts[pts.length - 1][0], pts[pts.length - 1][1]);
  }
  ctx.stroke();
}
function inkLive(ctx, pts) { // 書いている最中は、最後の1区間だけを足して描く(描き直さないので、速い)
  const n = pts.length;
  if (n < 2) return;
  ctx.beginPath();
  if (n === 2) { const m = mid(pts[0], pts[1]); ctx.moveTo(pts[0][0], pts[0][1]); ctx.lineTo(m[0], m[1]); }
  else { const a = mid(pts[n - 3], pts[n - 2]), b = mid(pts[n - 2], pts[n - 1]); ctx.moveTo(a[0], a[1]); ctx.quadraticCurveTo(pts[n - 2][0], pts[n - 2][1], b[0], b[1]); }
  ctx.stroke();
}
// 保存した線(行ごとの、相対位置)を、いまの画面の位置・大きさに合わせて、キャンバス上の座標にする
// 線は、「その行の左上からの、画面上の距離(px)」と、書いたときの文字サイズ(st.fs)で覚える。
// 文字サイズが、書いたときと同じなら、ぴったり同じ場所に出る(ずれない)。文字サイズを変えたときは、その比率で、拡大・縮小して、行に付いてくる。
// (古い形式の線は、行の幅・高さに対する割合で、これまでどおり表示する)
const curFs = () => parseFloat(getComputedStyle($('#score')).fontSize) || 30;
// 線は、まとまり(グループ: 1つの文字・書き込みを作る、続けて書いた複数の線)ごとに、1つの行に付ける。
// 位置は、「その行(.line)の左上からの距離(px)」と、書いたときの文字サイズ(fs)で覚える。同じグループの線は、同じ行を基準にするので、
// 端末が違って、行の位置や高さが、少し違っても、グループが、ばらばらにならずに、1つの形のまま付いてくる(文字サイズが違うときは、その比率で拡大・縮小)
const lineOf = (b) => { const k = blocks[b]; return k ? (k.el.querySelector('.line') || k.el) : null; };
function anchorRect(b, rects, kind = 'L') {
  const key = kind + b;
  let r = rects && rects.get(key);
  if (!r) {
    const e = kind === 'L' ? lineOf(b) : (blocks[b] && blocks[b].el);
    if (!e) return null;
    r = e.getBoundingClientRect();
    if (rects) rects.set(key, r);
  }
  return r;
}
function inkToCanvas(st, cr, rects, fsNow = curFs()) {
  if (st.v === 3) {
    const r = anchorRect(st.b, rects, 'L');
    if (!r) return null;
    const k = Math.abs(fsNow - st.fs) < 0.01 ? 1 : fsNow / st.fs;
    return st.p.map(([x, y]) => [(r.left - cr.left) / inkZ + x * k, (r.top - cr.top) / inkZ + y * k]);
  }
  const r = anchorRect(st.b, rects, 'B'); // 古い形式(行全体の左上が基準)
  if (!r) return null;
  if (st.v === 2) {
    const k = Math.abs(fsNow - st.fs) < 0.01 ? 1 : fsNow / st.fs;
    return st.p.map(([x, y]) => [(r.left - cr.left) / inkZ + x * k, (r.top - cr.top) / inkZ + y * k]);
  }
  return st.p.map(([x, y]) => [(r.left - cr.left) / inkZ + x * r.width / inkZ, (r.top - cr.top) / inkZ + y * r.height / inkZ]);
}
const inkId = () => 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
// 手書き中の拡大(見た目だけ): 行の幅や文字サイズは、そのままで、譜面と手書きを、まとめて拡大して見せる(書き込みやすくするため)
let inkZ = 1, inkTx = 0;
function applyInkZoom() {
  const st = document.querySelector('.stage');
  inkZ = Math.max(1, Math.min(3, inkZ));
  const sw = $('#score').clientWidth;
  inkTx = Math.max(-(sw * inkZ - sw), Math.min(0, inkTx));
  st.style.setProperty('--z', inkZ);
  st.style.setProperty('--tx', inkTx + 'px');
  st.classList.toggle('zoomed', inkZ > 1.001);
  queueInk();
}
function resetInkZoom() { if (inkZ !== 1 || inkTx !== 0) { inkZ = 1; inkTx = 0; applyInkZoom(); } }
let lassoSel = new Set();      // 投げ縄で選んだ線(id)
let lassoDrag = null;          // 選んだ線を動かしている最中の、ずれ(px)
let lassoPath = null;          // 投げ縄で、なぞっている最中の線(キャンバス上の座標)
let inkClip = null;            // コピーした線
// 古い形式の線(行の幅・高さに対する割合)を、いまの見た目のまま、「行の左上からの距離(px)」の形式に、一度だけ変える(以後は、ずれない)
const idTime = (id) => parseInt(String(id || '').slice(1, 9), 36) || 0;
const bboxNear = (bb, pt, d) => bb && pt[0] >= bb.x0 - d && pt[0] <= bb.x1 + d && pt[1] >= bb.y0 - d && pt[1] <= bb.y1 + d;
function migrateInk(o, cr, fs) {
  let changed = false;
  const list = o.ink || [];
  list.forEach((st) => { if (!st.id) { st.id = inkId(); changed = true; } });
  const old = list.filter((st) => st.v !== 3);
  if (!old.length) return changed;
  const rects = new Map();
  const items = old.map((st) => ({ st, pts: inkToCanvas(st, cr, rects, fs) })).filter((x) => x.pts && x.pts.length);
  // 続けて書いた(時間が近く、場所も近い)線を、1つのグループにまとめて、最初の線の行に付ける
  let grp = null;
  items.forEach(({ st, pts }) => {
    const t = idTime(st.id);
    const near = grp && bboxNear(grp.bb, pts[0], 110) && (Math.abs(t - grp.t) < 3000 || grp.fixedTime);
    if (!near) {
      grp = { g: 'g' + st.id.slice(1), b: blockAtY(pts[0][1], cr), bb: null, t, fixedTime: false };
    }
    const r = anchorRect(grp.b, rects, 'L');
    if (!r) return;
    st.p = pts.map(([x, y]) => [+(x - (r.left - cr.left) / inkZ).toFixed(2), +(y - (r.top - cr.top) / inkZ).toFixed(2)]);
    st.v = 3; st.fs = +fs.toFixed(3); st.b = grp.b; st.g = grp.g; st.t = st.t || t;
    const bb = strokeBBox([pts]);
    grp.bb = grp.bb ? { x0: Math.min(grp.bb.x0, bb.x0), y0: Math.min(grp.bb.y0, bb.y0), x1: Math.max(grp.bb.x1, bb.x1), y1: Math.max(grp.bb.y1, bb.y1) } : bb;
    grp.t = t;
    changed = true;
  });
  return changed;
}
const strokeBBox = (list) => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  list.forEach((pts) => pts.forEach(([x, y]) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }));
  return list.length ? { x0, y0, x1, y1 } : null;
};
function redrawInk() {
  const cv = inkCv();
  if (!cv || !cur) return;
  const ctx = sizeInk();
  ctx.clearRect(0, 0, cv._w, cv._h);
  const o = playOv();
  const cr = cv.getBoundingClientRect(), rects = new Map();
  const fs = curFs();
  if (o && o.ink && o.ink.length && migrateInk(o, cr, fs)) saveLive({ ...o }, { noUndo: true });
  const bg = inkPref.adapt ? hlColor() : null;
  const sel = [];
  ((o && o.ink) || []).forEach((st) => {
    let pts = inkToCanvas(st, cr, rects, fs);
    if (!pts || !pts.length) return;
    const isSel = lassoSel.has(st.id);
    if (isSel && lassoDrag) pts = pts.map(([x, y]) => [x + lassoDrag.dx, y + lassoDrag.dy]);
    if (isSel) sel.push(pts);
    const ys = pts.map((q) => q[1]);
    if (Math.max(...ys) < -20 || Math.min(...ys) > cv._h + 20) return; // 画面の外の線は、描かない
    const w = Math.max(1.2, st.w * fs);
    if (isSel) inkFull(ctx, pts, 'rgba(245,158,11,.35)', w + 8); // 選んだ線は、まわりを光らせる
    const onHl = bg && blocks[st.b] && blocks[st.b].el.classList.contains('cur'); // いま、ハイライトされている行の線だけ
    inkFull(ctx, pts, onHl ? adaptInk(st.c, bg) : inkColorOf(st.c), w);
  });
  const bb = strokeBBox(sel);
  if (bb) { ctx.save(); ctx.setLineDash([6, 5]); ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 1.5; ctx.strokeRect(bb.x0 - 8, bb.y0 - 8, bb.x1 - bb.x0 + 16, bb.y1 - bb.y0 + 16); ctx.restore(); }
  if (lassoPath && lassoPath.length > 1) { ctx.save(); ctx.setLineDash([7, 6]); ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 2; ctx.beginPath(); lassoPath.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke(); ctx.restore(); }
  const n = lassoSel.size;
  document.querySelectorAll('#lvLasso button').forEach((b) => { b.disabled = b.id === 'lvPaste' ? !inkClip : !n; });
}
function blockAtY(y, cr) { // キャンバス上のy座標に、いちばん近い行
  let best = 0, bd = Infinity;
  blocks.forEach((b, i) => {
    const r = b.el.getBoundingClientRect();
    const top = (r.top - cr.top) / inkZ, bottom = (r.bottom - cr.top) / inkZ;
    const d = y >= top && y <= bottom ? 0 : Math.min(Math.abs(y - top), Math.abs(y - bottom));
    if (d < bd) { bd = d; best = i; }
  });
  return best;
}
// 図形補正: 書いた線を、きれいな図形にする(直線・四角形・三角形・円)。ほぼ直線なら直線(水平・垂直に近ければ、ぴったり水平・垂直)、
// 閉じた線なら、角の数で、三角形・四角形、丸ければ円(楕円)にする。当てはまらない線は、そのまま
function dpSimplify(pts, eps) { // Douglas-Peucker
  if (pts.length < 3) return pts;
  const a = pts[0], z = pts[pts.length - 1];
  const L = Math.hypot(z[0] - a[0], z[1] - a[1]) || 1;
  let dmax = 0, idx = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = Math.abs((z[0] - a[0]) * (a[1] - pts[i][1]) - (a[0] - pts[i][0]) * (z[1] - a[1])) / L;
    if (d > dmax) { dmax = d; idx = i; }
  }
  if (dmax <= eps) return [a, z];
  return [...dpSimplify(pts.slice(0, idx + 1), eps).slice(0, -1), ...dpSimplify(pts.slice(idx), eps)];
}
function straightLine(pts, force) {
  const a = pts[0], z = pts[pts.length - 1];
  const L = Math.hypot(z[0] - a[0], z[1] - a[1]);
  if (L < 12) return pts;
  if (!force) {
    let dmax = 0;
    for (const p of pts) dmax = Math.max(dmax, Math.abs((z[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (z[1] - a[1])) / L);
    if (dmax > Math.max(5, L * 0.09)) return pts; // 曲がっている線は、そのまま
  }
  let e = z;
  const ang = Math.atan2(z[1] - a[1], z[0] - a[0]) * 180 / Math.PI;
  const near = (t) => Math.abs(((ang - t + 540) % 360) - 180) < 7;
  if (near(0) || near(180)) e = [z[0], a[1]]; else if (near(90) || near(-90)) e = [a[0], z[1]];
  return [a, e];
}
function recognizeShape(pts, force) {
  if (pts.length < 2) return pts;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, path = 0;
  pts.forEach(([x, y], i) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); if (i) path += Math.hypot(x - pts[i - 1][0], y - pts[i - 1][1]); });
  const w = x1 - x0, h = y1 - y0, diag = Math.hypot(w, h), big = Math.max(w, h);
  const a = pts[0], z = pts[pts.length - 1];
  const closed = pts.length > 8 && Math.hypot(z[0] - a[0], z[1] - a[1]) <= 0.3 * big + 6 && path > 1.7 * big;
  if (!closed) return straightLine(pts, force);
  const loop = [...pts, a];
  // 閉じた線は、始点からいちばん遠い点で、2つに分けて、それぞれ単純化する(始点と終点が同じだと、そのまま計算できない)
  let m = 0, md = 0;
  loop.forEach(([x, y], i) => { const d = Math.hypot(x - a[0], y - a[1]); if (d > md) { md = d; m = i; } });
  const eps = Math.max(6, 0.07 * diag);
  const left = dpSimplify(loop.slice(0, m + 1), eps), right = dpSimplify(loop.slice(m), eps);
  const dp = [...left.slice(0, -1), ...right]; // 最後は、始点に戻る
  const k = dp.length - 1; // 角の数
  let area = 0;
  for (let i = 0; i < loop.length - 1; i++) area += loop[i][0] * loop[i + 1][1] - loop[i + 1][0] * loop[i][1];
  area = Math.abs(area) / 2;
  const per = path + Math.hypot(z[0] - a[0], z[1] - a[1]);
  const circ = 4 * Math.PI * area / (per * per);
  const fill = area / Math.max(1, w * h); // 外側の長方形に対する、囲んだ面積の割合(長方形 ≒ 1、円 ≒ 0.79、三角形 ≒ 0.5)
  const axisRect = [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
  if (k === 3) return [...dp.slice(0, 3), dp[0]]; // 三角形
  if (fill >= 0.86) return axisRect; // 長方形
  if (k === 4) return dp; // 斜めの四角形
  if (fill < 0.64) { // 三角形: 囲んだ点の中で、いちばん面積が大きい3点
    let best = null, ba = 0;
    const step = Math.max(1, Math.floor(pts.length / 36));
    const c = pts.filter((_, i) => i % step === 0);
    for (let i = 0; i < c.length; i++) for (let j = i + 1; j < c.length; j++) for (let l = j + 1; l < c.length; l++) {
      const ar = Math.abs((c[j][0] - c[i][0]) * (c[l][1] - c[i][1]) - (c[l][0] - c[i][0]) * (c[j][1] - c[i][1])) / 2;
      if (ar > ba) { ba = ar; best = [c[i], c[j], c[l]]; }
    }
    if (best && ba > 0.7 * area) return [...best, best[0]];
  }
  if (circ > 0.68 && fill > 0.66) { // 円(楕円)
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    let rx = w / 2, ry = h / 2;
    if (Math.abs(rx - ry) / Math.max(rx, ry) < 0.16) rx = ry = (rx + ry) / 2;
    return Array.from({ length: 49 }, (_, i) => [cx + rx * Math.cos(i / 48 * 2 * Math.PI), cy + ry * Math.sin(i / 48 * 2 * Math.PI)]);
  }
  return pts;
}
(() => {
  let drawing = null, touchId = null, holdTimer = 0, flingRaf = 0;
  // 指でさわっているときは、自由にスクロールする(縦・横。指を離したあとは、勢いで、なめらかに止まる)
  const scrollNow = (dx, dy) => { if (inkZ > 1.001) { inkTx -= dx; applyInkZoom(); } $('#score').scrollBy({ left: inkZ > 1.001 ? 0 : dx, top: dy / inkZ, behavior: 'instant' }); };
  // 手書き中は、2本の指で、ピンチして、見た目だけ拡大・縮小する(行の幅・文字サイズは、そのまま。書き込みやすくするためだけ)
  const touches = new Map();
  let pinch = null, pinchRaf = 0;
  const pinchDist = () => { const [a, b] = [...touches.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  const pinchCenter = () => { const [a, b] = [...touches.values()]; const r = $('.stage').getBoundingClientRect(); return { x: (a.x + b.x) / 2 - r.left, y: (a.y + b.y) / 2 - r.top }; };
  const pinchApply = () => {
    pinchRaf = 0;
    if (!pinch) return;
    const z1 = Math.max(1, Math.min(3, pinch.z0 * pinch.ratio));
    const c = pinch.c; // ピンチの中心の下にある場所が、動かないように、ずらす
    const cx = (c.x - pinch.tx0) / pinch.z0;
    inkZ = z1;
    inkTx = c.x - cx * z1;
    $('#score').scrollBy({ top: (c.y / pinch.z0 + pinch.sT0 - c.y / z1) - $('#score').scrollTop, behavior: 'instant' });
    applyInkZoom();
  };
  let tch = null;
  const touchStart = (e) => { cancelAnimationFrame(flingRaf); tch = { x: e.clientX, y: e.clientY, t: performance.now(), vx: 0, vy: 0 }; };
  const touchMove = (e) => {
    if (!tch) return;
    const now = performance.now(), dt = Math.max(1, now - tch.t);
    const dx = e.clientX - tch.x, dy = e.clientY - tch.y;
    scrollNow(-dx, -dy);
    tch.vx = 0.8 * tch.vx + 0.2 * (-dx / dt); tch.vy = 0.8 * tch.vy + 0.2 * (-dy / dt);
    tch.x = e.clientX; tch.y = e.clientY; tch.t = now;
  };
  const touchEnd = () => {
    if (!tch) return;
    let { vx, vy } = tch;
    const lastMove = tch.t;
    let last = performance.now();
    tch = null;
    if (last - lastMove > 120) return; // 止めてから離したときは、勢いをつけない
    const step = (t) => {
      const dt = Math.min(40, t - last); last = t;
      scrollNow(vx * dt, vy * dt);
      const k = Math.pow(0.94, dt / 16);
      vx *= k; vy *= k;
      if (Math.hypot(vx, vy) > 0.03) flingRaf = requestAnimationFrame(step);
    };
    flingRaf = requestAnimationFrame(step);
  };
  const color = () => (drawing && drawing.color) || inkColorOf(inkPref.color);
  const inPoly = (poly, x, y) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
  // 線を、キャンバス上の座標から、行の左上からの距離(px)の形にして、保存用の線にする(いちばん上の点がある行に付ける)
  // 選んだ線・コピーした線を、まとめて、1つのグループ(1つの行)に付け直す
  const anchorMany = (list, cr) => { // list: [{ pts(キャンバス上の座標), c, w, id? }]
    const b = blockAtY(list[0].pts[0][1], cr);
    const r = lineOf(b).getBoundingClientRect();
    const fs = curFs(), g = 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), t = Date.now();
    return list.map((it) => ({ id: it.id || inkId(), v: 3, g, t, b, c: it.c, fs: +fs.toFixed(3), w: it.w, p: it.pts.map(([x, y]) => [+(x - (r.left - cr.left) / inkZ).toFixed(2), +(y - (r.top - cr.top) / inkZ).toFixed(2)]) }));
  };
  const eraseAt = async (x, y, cr) => {
    const o = liveOvForWrite();
    if (!o || !o.ink || !o.ink.length) return;
    const rects = new Map();
    const fsNow = curFs();
    const keep = o.ink.filter((st) => { const pts = inkToCanvas(st, cr, rects, fsNow); return !(pts && pts.some(([px, py]) => Math.hypot(px - x, py - y) < 16)); });
    if (keep.length !== o.ink.length) { o.ink = keep; lassoSel = new Set([...lassoSel].filter((id) => keep.some((k) => k.id === id))); await saveLive(o); }
  };
  const preview = () => { // 直線補正: 止めたままにすると、直線に切り替わる(動かすと、直線の向きが変わる)
    const ctx = sizeInk();
    redrawInk();
    inkFull(ctx, recognizeShape(drawing.pts, true), color(), inkPref.width);
  };
  const selectedCanvas = () => { // 選んだ線の、いまのキャンバス上の座標
    const cv = inkCv(), o = playOv();
    if (!cv || !o) return [];
    const cr = cv.getBoundingClientRect(), rects = new Map(), fsNow = curFs();
    return (o.ink || []).filter((st) => lassoSel.has(st.id)).map((st) => ({ st, pts: inkToCanvas(st, cr, rects, fsNow) })).filter((x) => x.pts);
  };
  // ペンのボタンを押している間だけ、消しゴム(ボタンを離すと、ペンに戻る)
  const startPen = (x, y, cr) => {
    drawing = { pts: [[x, y]], cr, snapped: false };
    const blkIdx = blockAtY(y, cr);
    drawing.b = blkIdx;
    drawing.rects = new Map(); // 書き始めた時点の、すべての行の位置(あとで、この位置を基準に保存する。スクロール中に書いても、ずれない)
    blocks.forEach((_, i) => anchorRect(i, drawing.rects, 'L'));
    if (inkPref.adapt && blocks[blkIdx].el.classList.contains('cur')) drawing.color = adaptInk(inkPref.color, hlColor()); // ハイライトの行に書くときは、最初から、見やすい色で
    const ctx = sizeInk();
    inkStyle(ctx, color(), inkPref.width);
    ctx.beginPath(); ctx.arc(x, y, inkPref.width / 2, 0, Math.PI * 2); ctx.fill();
  };
  document.addEventListener('pointerdown', (e) => {
    const cv = inkCv();
    if (!cv || e.target !== cv || !inkToolOn()) return;
    e.preventDefault();
    try { cv.setPointerCapture(e.pointerId); } catch {}
    if (e.pointerType === 'touch') {
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.size >= 2) { tch = null; pinch = { d0: pinchDist() || 1, z0: inkZ, tx0: inkTx, sT0: $('#score').scrollTop, c: pinchCenter(), ratio: 1 }; touchId = null; return; } // 2本目の指: ピンチ
      touchId = e.pointerId; touchStart(e); return; // 指は、画面のスクロール(ペンだけが、書く)
    }
    const cr = cv.getBoundingClientRect();
    const x = (e.clientX - cr.left) / inkZ, y = (e.clientY - cr.top) / inkZ;
    if (liveTool === 'erase') { drawing = { erase: true, cr }; eraseAt(x, y, cr); return; }
    if (liveTool === 'lasso') {
      const bb = strokeBBox(selectedCanvas().map((q) => q.pts));
      if (bb && x >= bb.x0 - 12 && x <= bb.x1 + 12 && y >= bb.y0 - 12 && y <= bb.y1 + 12) { drawing = { move: true, cr, x0: x, y0: y }; lassoDrag = { dx: 0, dy: 0 }; return; } // 選んだ範囲の中から動かすと、移動
      lassoSel = new Set(); lassoPath = [[x, y]]; drawing = { lasso: true, cr, pts: lassoPath };
      queueInk();
      return;
    }
    startPen(x, y, cr);
  }, { passive: false });
  document.addEventListener('pointermove', (e) => {
    const cv = inkCv();
    if (!cv) return;
    if (e.pointerType === 'touch' && touches.has(e.pointerId)) {
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && touches.size >= 2) { pinch.ratio = pinchDist() / pinch.d0; if (!pinchRaf) pinchRaf = setTimeout(pinchApply, 24); return; }
    }
    if (touchId === e.pointerId && e.pointerType === 'touch') { const list = e.getCoalescedEvents ? e.getCoalescedEvents() : []; touchMove(list.length ? list[list.length - 1] : e); return; }
    if (!drawing) return;
    const { cr } = drawing;
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
    const list = evs.length ? evs : [e];
    const ctx = cv._ctx;
    for (const ev of list) {
      const x = (ev.clientX - cr.left) / inkZ, y = (ev.clientY - cr.top) / inkZ;
      if (drawing.erase) { eraseAt(x, y, cr); continue; }
      if (drawing.move) { lassoDrag = { dx: x - drawing.x0, dy: y - drawing.y0 }; queueInk(); continue; }
      if (drawing.lasso) { lassoPath.push([x, y]); queueInk(); continue; }
      const last = drawing.pts[drawing.pts.length - 1];
      if (Math.hypot(x - last[0], y - last[1]) < 0.8) continue;
      drawing.pts.push([x, y]);
      if (drawing.snapped) continue;
      inkLive(ctx, drawing.pts);
    }
    if (drawing.erase || drawing.move || drawing.lasso || !inkPref.shape) return;
    clearTimeout(holdTimer);
    if (drawing.snapped) { preview(); }
    holdTimer = setTimeout(() => { if (drawing && drawing.pts) { drawing.snapped = true; preview(); } }, 500);
  });
  const end = async (e) => {
    if (e.pointerType === 'touch') {
      touches.delete(e.pointerId);
      if (pinch) { if (touches.size < 2) pinch = null; touchId = null; return; }
    }
    if (touchId === e.pointerId) { touchId = null; touchEnd(); return; }
    if (!drawing) return;
    clearTimeout(holdTimer);
    const d = drawing;
    drawing = null;
    if (d.erase) return;
    if (d.lasso) { // 囲んだ範囲に、半分以上の点が入っている線を、選ぶ
      const poly = lassoPath || [];
      lassoPath = null;
      lassoSel = new Set();
      if (poly.length > 3) {
        const cv = inkCv(), o = playOv(), cr = cv.getBoundingClientRect(), rects = new Map(), fsNow = curFs();
        ((o && o.ink) || []).forEach((st) => {
          const pts = inkToCanvas(st, cr, rects, fsNow);
          if (pts && pts.filter(([x, y]) => inPoly(poly, x, y)).length >= Math.max(1, pts.length / 2)) lassoSel.add(st.id);
        });
        if (!lassoSel.size) toast('囲んだ範囲に、手書きがありません');
      }
      queueInk();
      return;
    }
    if (d.move) { // 選んだ線を、離した場所に置く(置いた場所の行に付け直す)
      const mv = lassoDrag;
      lassoDrag = null;
      if (!mv || (Math.abs(mv.dx) < 1 && Math.abs(mv.dy) < 1)) { queueInk(); return; }
      const o = liveOvForWrite();
      const cr = d.cr, items = selectedCanvas();
      const moved = anchorMany(items.map(({ st, pts }) => ({ pts: pts.map(([x, y]) => [x + mv.dx, y + mv.dy]), c: st.c, w: st.w, id: st.id })), cr);
      const map = new Map(moved.map((m) => [m.id, m]));
      o.ink = o.ink.map((st) => map.get(st.id) || st);
      await saveLive(o);
      return;
    }
    if (!d.pts) return;
    let pts = d.pts;
    if (inkPref.shape) pts = recognizeShape(pts, d.snapped);
    const fs = curFs();
    const o = liveOvForWrite();
    if (!o) return;
    const cr = d.cr;
    // 直前に書いた線と、時間(2.5秒以内)も場所(近く)も近ければ、同じグループ(同じ行)に入れる。そうでなければ、新しいグループ
    const now = Date.now();
    let b = blockAtY(pts[0][1], cr), g = 'g' + now.toString(36) + Math.random().toString(36).slice(2, 5);
    const prev = (o.ink || [])[(o.ink || []).length - 1];
    if (prev && prev.v === 3 && prev.g && now - (prev.t || 0) < 2500) {
      const rects0 = new Map();
      const grpPts = (o.ink || []).filter((st) => st.g === prev.g).map((st) => inkToCanvas(st, cr, rects0, fs)).filter(Boolean);
      if (bboxNear(strokeBBox(grpPts), pts[0], 110)) { b = prev.b; g = prev.g; }
    }
    const r = d.rects.get('L' + b) || anchorRect(b, null, 'L');
    o.ink = [...(o.ink || []), {
      id: inkId(), v: 3, g, t: now, b, c: inkPref.color, fs: +fs.toFixed(3), w: +(inkPref.width / fs).toFixed(4),
      p: pts.map(([x, y]) => [+(x - (r.left - cr.left) / inkZ).toFixed(2), +(y - (r.top - cr.top) / inkZ).toFixed(2)]), // 行(.line)の左上からの距離(px)
    }];
    queueInk(); // 先に、画面を更新してから、保存する(保存を待たずに、線が整う)
    await saveLive(o);
  };
  document.addEventListener('pointerup', end);
  document.addEventListener('pointercancel', end);
  // 選んだ線の、コピー・貼り付け・削除
  $('#lvCopy').onclick = () => {
    const items = selectedCanvas();
    if (!items.length) return;
    const bb = strokeBBox(items.map((q) => q.pts));
    inkClip = { fs: curFs(), items: items.map(({ st, pts }) => ({ c: st.c, w: st.w, pts: pts.map(([x, y]) => [x - bb.x0, y - bb.y0]) })), w: bb.x1 - bb.x0, h: bb.y1 - bb.y0 };
    queueInk();
    toast('コピーしました(「貼り付け」で、画面の中央に出ます。ほかの曲にも貼れます)');
  };
  $('#lvPaste').onclick = async () => {
    if (!inkClip) return toast('コピーした線がありません');
    const cv = inkCv(), o = liveOvForWrite();
    if (!cv || !o) return;
    const cr = cv.getBoundingClientRect(), k = curFs() / inkClip.fs;
    const ox = cv._w / 2 - (inkClip.w * k) / 2, oy = cv._h / 2 - (inkClip.h * k) / 2;
    const made = anchorMany(inkClip.items.map((it) => ({ pts: it.pts.map(([x, y]) => [ox + x * k, oy + y * k]), c: it.c, w: it.w })), cr);
    o.ink = [...(o.ink || []), ...made];
    lassoSel = new Set(made.map((m) => m.id));
    await saveLive(o);
  };
  $('#lvDel').onclick = async () => {
    const o = liveOvForWrite();
    if (!o || !lassoSel.size) return;
    o.ink = (o.ink || []).filter((st) => !lassoSel.has(st.id));
    lassoSel = new Set();
    await saveLive(o);
  };
  $('#lvSelClear').onclick = () => { lassoSel = new Set(); queueInk(); };
})();
$('#lvUndo').onclick = async () => {
  if (liveUndo.id !== cur.id || !liveUndo.stack.length) return;
  const snap = JSON.parse(liveUndo.stack.pop());
  lassoSel = new Set();
  const keep = pos;
  await saveLive(snap, { noUndo: true });
  setPos(lineSkipped(keep) ? Math.max(0, activeAfter(keep)) : keep, { scroll: false });
};
$('#lvClear').onclick = async () => {
  const o = liveOvForWrite();
  if (!o || !(o.ink || []).length) return toast('手書きは、まだありません');
  if (!confirm('この曲の手書きを、すべて消します(ほかの曲・曲本体は、そのまま)')) return;
  o.ink = [];
  await saveLive(o);
};

// ---- ツールバー ----
function setLiveTool(t) {
  liveTool = liveTool === t ? null : t;
  document.querySelectorAll('#liveBar [data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === liveTool));
  const cv = inkCv();
  if (cv) cv.classList.toggle('on', inkToolOn());
  $('#score').classList.toggle('live-skip', liveTool === 'skipLine' || liveTool === 'skipBar');
  $('#score').classList.toggle('live-ink', inkToolOn());
  $('#lvLasso').classList.toggle('hidden', liveTool !== 'lasso');
  if (!inkToolOn()) resetInkZoom();
  $('#liveBar').classList.toggle('lassoMode', liveTool === 'lasso'); // 投げ縄のときは、ペンの設定を隠して、横1列に収める
  if (liveTool !== 'lasso') { lassoSel = new Set(); lassoPath = null; lassoDrag = null; queueInk(); }
  memoMode = liveTool === 'memo';
  $('#score').classList.toggle('memo-mode', memoMode);
  if (memoMode) toast('メモ: 行の「＋ メモ」を押してください(メモをタップで編集)');
  $('#score').classList.toggle('live-snip', liveTool === 'snip' || liveTool === 'snipPlace' || liveTool === 'note');
  if (liveTool === 'note') toast('楽譜を書きたい小節を、タップしてください');
  if (liveTool === 'snip') openSnipDlg();
  if (liveTool !== 'snipPlace') document.querySelectorAll('.cell.snipsel').forEach((c) => c.classList.remove('snipsel'));
  if (liveTool === 'erase') toast('消しゴムモード: ペンでなぞった線を消します');
  if (liveTool === 'skipLine') toast('省略したい行を、タップしてください(もう一度タップで、復元)');
  if (liveTool === 'skipBar') toast('省略したい小節を、タップしてください(もう一度タップで、復元)');
}
document.querySelectorAll('#liveBar [data-tool]').forEach((b) => { b.onclick = () => setLiveTool(b.dataset.tool); });
// ペンの色(よく使う色 + 自由に選ぶ色)・太さ(スライダー)・直線補正
const syncInkUi = () => {
  document.querySelectorAll('#liveBar [data-ink]').forEach((x) => x.classList.toggle('on', x.dataset.ink === inkPref.color));
  $('#lvColor').classList.toggle('on', inkPref.color[0] === '#' && !Object.values(INK_COLORS).includes(inkPref.color));
  if (inkPref.color[0] === '#') $('#lvColor').value = inkPref.color;
  $('#lvWidth').value = inkPref.width;
  $('#lvWidthV').textContent = inkPref.width;
  $('#lvDot').style.setProperty('--w', inkPref.width + 'px');
  $('#lvDot').style.background = inkColorOf(inkPref.color);
  $('#lvShape').classList.toggle('on', inkPref.shape);
};
document.querySelectorAll('#liveBar [data-ink]').forEach((b) => {
  b.onclick = () => { inkPref.color = b.dataset.ink; saveInkPref(); syncInkUi(); if (liveTool !== 'pen') setLiveTool('pen'); };
});
$('#lvColor').oninput = () => { inkPref.color = $('#lvColor').value; saveInkPref(); syncInkUi(); if (liveTool !== 'pen') setLiveTool('pen'); };
$('#lvWidth').oninput = () => { inkPref.width = Number($('#lvWidth').value); saveInkPref(); syncInkUi(); };
$('#lvShape').onclick = () => { inkPref.shape = !inkPref.shape; saveInkPref(); syncInkUi(); toast(inkPref.shape ? '図形補正: オン(直線・四角形・三角形・円を、きれいな図形に。書いたまま止めても、図形になります)' : '図形補正: オフ'); };
syncInkUi();
function closeLive() { if (liveTool) setLiveTool(liveTool); $('#liveBar').classList.add('hidden'); $('#btnLive').classList.remove('on'); }
$('#btnLive').onclick = () => {
  const open = $('#liveBar').classList.contains('hidden');
  if (!open) return closeLive();
  $('#liveBar').classList.remove('hidden');
  $('#btnLive').classList.add('on');
  const first = playSet() ? 'pen' : 'memo'; // ライブメモを開いたら、手書き(セットリスト以外では、メモ)を、オンにしておく
  if (liveTool !== first) setLiveTool(first);
};

// ---------- 譜面の切り抜き(リフなどを、五線譜のまま表示) ----------
// PDFや画像(スクリーンショット)から、楽譜の一部を切り抜き、コード譜の「この行の、この小節から、この小節まで」に合わせて表示する。
// 音符を読み取って作り直すのではなく、切り抜いた画像を、小節の幅に合わせて、拡大・縮小して置く(読み取りの誤りがなく、元の楽譜のまま)。
// 曲に保存する(どのセットリストでも出る。同期の対象)
let snSrc = null;        // 元の画像(PDFのページ)を、高い解像度で描いたキャンバス
let snCrop = null;       // 切り抜く範囲(元の画像の座標)
let snPdf = null, snPage = 1;
let snipPending = null;  // 置く前の切り抜き { img, w, h, replaceId }
let snipStart = null;    // 小節の範囲の、はじめ { b, ci }
// 同じPDF(画像)から、続けて何か所も切り抜けるように、読み込んだファイルと、ページ・表示位置は、覚えておく
let snWrapScroll = 0;
// 範囲選択モード: オフのときは、指でページをスクロールする(縦に長いPDFでも、見たいところへ動かせる)。オンのときだけ、なぞって選ぶ
let snSel = false;
function setSnSel(on) {
  snSel = on;
  $('#snSel').classList.toggle('on', on);
  $('#snSel').textContent = on ? '✂ 範囲選択: オン' : '✂ 範囲選択: オフ';
  $('#snWrap').classList.toggle('selecting', on);
  $('#snHint').textContent = !snSrc ? 'PDFや、楽譜のスクリーンショットを選んでください。'
    : on ? 'なぞって囲みます。四隅の四角をつまむと大きさを、内側をつかむと位置を、直せます。スクロールするときは、範囲選択をオフに。'
      : '指で、ページをスクロールして、使いたい部分を表示してから、「✂ 範囲選択」をオンにして、なぞって囲みます。';
}
$('#snSel').onclick = () => setSnSel(!snSel);
function openSnipDlg() {
  snCrop = null;
  $('#snPages').classList.toggle('hidden', !(snPdf && snPdf.numPages > 1));
  $('#snOk').disabled = true; $('#snUseAll').disabled = !snSrc;
  const c = $('#snCanvas');
  if (snSrc) {
    snDraw();
  } else { c.width = 10; c.height = 10; }
  setSnSel(false); // 開いたときは、スクロール(範囲選択は、オフ)
  $('#snipDlg').showModal();
  requestAnimationFrame(() => { $('#snWrap').scrollTop = snWrapScroll; }); // 前回、見ていた位置
}
$('#snipDlg').addEventListener('close', () => { if (liveTool === 'snip' && !snipPending) setLiveTool('snip'); });
async function snRenderPage() {
  const page = await snPdf.getPage(snPage);
  const vp0 = page.getViewport({ scale: 1 });
  const vp = page.getViewport({ scale: Math.min(4, 2200 / vp0.width) }); // 切り抜いても、くっきり見える解像度で描く
  const c = document.createElement('canvas');
  c.width = Math.round(vp.width); c.height = Math.round(vp.height);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  snSrc = c; snCrop = null;
  $('#snPageLabel').textContent = ` ${snPage} / ${snPdf.numPages} `;
  snDraw();
}
$('#snFile').onchange = async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    if (/pdf/i.test(f.type) || /\.pdf$/i.test(f.name)) {
      const lib = await loadPdfJs();
      snPdf = await lib.getDocument({ data: await f.arrayBuffer() }).promise;
      snPage = 1;
      $('#snPages').classList.toggle('hidden', snPdf.numPages < 2);
      await snRenderPage();
    } else {
      const url = URL.createObjectURL(f);
      const im = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
      const c = document.createElement('canvas');
      c.width = im.naturalWidth; c.height = im.naturalHeight;
      const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(im, 0, 0);
      URL.revokeObjectURL(url);
      snSrc = c; snCrop = null; snPdf = null;
      $('#snPages').classList.add('hidden');
      snDraw();
    }
    setSnSel(false);
    $('#snUseAll').disabled = false;
  } catch (err) { toast('読み込めませんでした: ' + (err.message || err)); }
};
$('#snPrev').onclick = () => { if (snPdf && snPage > 1) { snPage--; snRenderPage(); } };
$('#snNext').onclick = () => { if (snPdf && snPage < snPdf.numPages) { snPage++; snRenderPage(); } };
function snDraw() { // 選んだ画像と、切り抜く範囲(外側を暗く)を、表示する
  const c = $('#snCanvas');
  if (!snSrc) return;
  c.width = snSrc.width; c.height = snSrc.height;
  const ctx = c.getContext('2d');
  ctx.drawImage(snSrc, 0, 0);
  if (snCrop) {
    const { x, y, w, h } = snCrop;
    ctx.fillStyle = 'rgba(0,0,0,.45)';
    ctx.fillRect(0, 0, c.width, y); ctx.fillRect(0, y + h, c.width, c.height - y - h);
    ctx.fillRect(0, y, x, h); ctx.fillRect(x + w, y, c.width - x - w, h);
    ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = Math.max(3, c.width / 400); ctx.strokeRect(x, y, w, h);
    // 四隅の、つまむところ(大きめの四角)
    const hs = snHandle();
    ctx.fillStyle = '#f59e0b'; ctx.strokeStyle = '#fff'; ctx.lineWidth = Math.max(2, c.width / 600);
    [[x, y], [x + w, y], [x, y + h], [x + w, y + h]].forEach(([px, py]) => { ctx.fillRect(px - hs / 2, py - hs / 2, hs, hs); ctx.strokeRect(px - hs / 2, py - hs / 2, hs, hs); });
  }
  $('#snOk').disabled = !snCrop;
}
// 切り抜く範囲: なぞって囲んだあと、四隅をつまんで大きさを、内側をつかんで位置を、何度でも直せる
const snHandle = () => { const c = $('#snCanvas'); const r = c.getBoundingClientRect(); return (c.width / Math.max(1, r.width)) * 26; }; // 画面上で約26pxの四角
(() => {
  const c = $('#snCanvas');
  let drag = null; // { mode: 'new' | 'move' | 'corner', ... }
  const pt = (e) => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) * c.width / r.width, (e.clientY - r.top) * c.height / r.height]; };
  const norm = (x0, y0, x1, y1) => ({ x: Math.max(0, Math.min(x0, x1)), y: Math.max(0, Math.min(y0, y1)), w: Math.min(c.width, Math.max(x0, x1)) - Math.max(0, Math.min(x0, x1)), h: Math.min(c.height, Math.max(y0, y1)) - Math.max(0, Math.min(y0, y1)) });
  c.addEventListener('pointerdown', (e) => {
    if (!snSrc || !snSel) return; // 範囲選択がオフのときは、スクロールに任せる
    e.preventDefault();
    try { c.setPointerCapture(e.pointerId); } catch {}
    const [x, y] = pt(e);
    const hit = snHandle() * 0.9;
    if (snCrop) {
      const { x: cx, y: cy, w, h } = snCrop;
      const corners = [[cx, cy, cx + w, cy + h], [cx + w, cy, cx, cy + h], [cx, cy + h, cx + w, cy], [cx + w, cy + h, cx, cy]]; // つまんだ角, 反対の角
      const k = corners.findIndex(([px, py]) => Math.abs(px - x) < hit && Math.abs(py - y) < hit);
      if (k >= 0) { drag = { mode: 'corner', ox: corners[k][2], oy: corners[k][3] }; return; }
      if (x > cx && x < cx + w && y > cy && y < cy + h) { drag = { mode: 'move', dx: x - cx, dy: y - cy }; return; }
    }
    drag = { mode: 'new', sx: x, sy: y };
    snCrop = null;
  });
  c.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const [x, y] = pt(e);
    if (drag.mode === 'new' || drag.mode === 'corner') {
      const ax = drag.mode === 'new' ? drag.sx : drag.ox, ay = drag.mode === 'new' ? drag.sy : drag.oy;
      snCrop = norm(ax, ay, x, y);
    } else {
      const w = snCrop.w, h = snCrop.h;
      snCrop = { x: Math.max(0, Math.min(c.width - w, x - drag.dx)), y: Math.max(0, Math.min(c.height - h, y - drag.dy)), w, h };
    }
    snDraw();
  });
  const end = () => { if (drag && snCrop && (snCrop.w < 8 || snCrop.h < 8)) snCrop = null; drag = null; snDraw(); };
  c.addEventListener('pointerup', end);
  c.addEventListener('pointercancel', end);
})();
function snEncode(crop) { // 切り抜いた部分を、画像(WebP、なければJPEG)にする。大きすぎるときは、縮める
  const k = Math.min(1, 1600 / crop.w);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(crop.w * k)); c.height = Math.max(1, Math.round(crop.h * k));
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(snSrc, crop.x, crop.y, crop.w, crop.h, 0, 0, c.width, c.height);
  let url = c.toDataURL('image/webp', 0.86);
  if (!url.startsWith('data:image/webp')) url = c.toDataURL('image/jpeg', 0.88);
  return { img: url, w: c.width, h: c.height };
}
function startSnipPlace(pending) {
  snipPending = pending;
  snipStart = null;
  liveTool = null; setLiveTool('snipPlace');
  toast('譜面を置く小節を、「はじめ」→「おわり」の順に、タップしてください(1小節だけなら、同じ小節を2回)');
}
$('#snOk').onclick = () => { if (!snCrop) return; const p = snEncode(snCrop); snWrapScroll = $('#snWrap').scrollTop; $('#snipDlg').close(); startSnipPlace(p); };
$('#snUseAll').onclick = () => { if (!snSrc) return; const p = snEncode({ x: 0, y: 0, w: snSrc.width, h: snSrc.height }); $('#snipDlg').close(); startSnipPlace(p); };
async function snipPlaceTap(e) {
  const blk = e.target.closest('.blk'), cell = e.target.closest('.cell');
  if (!blk || !cell) return;
  const b = Number(blk.dataset.block);
  const cells = [...blk.querySelectorAll('.line .cell')];
  const ci = cells.indexOf(cell);
  if (ci < 0) return;
  if (!snipStart || snipStart.b !== b) { // はじめの小節
    document.querySelectorAll('.cell.snipsel').forEach((c) => c.classList.remove('snipsel'));
    snipStart = { b, ci };
    cell.classList.add('snipsel');
    toast('つぎに、おわりの小節をタップしてください(同じ行の中)');
    return;
  }
  const from = Math.min(snipStart.ci, ci), to = Math.max(snipStart.ci, ci);
  const p = snipPending;
  snipPending = null; snipStart = null;
  cur.snips = cur.snips || [];
  if (p.replaceId) { const x = cur.snips.find((q) => q.id === p.replaceId); if (x) Object.assign(x, { b, from, to }); }
  else cur.snips.push({ id: 'p' + Date.now().toString(36), b, from, to, img: p.img, w: p.w, h: p.h, pos: 'below' });
  await persist();
  const keep = pos;
  setLiveTool('snipPlace'); // 置き終わったら、選ぶモードを終える
  renderScore();
  setPos(keep, { scroll: false });
  toast(`${from + 1}〜${to + 1}小節目に、譜面を置きました(長押しで、位置の変更・削除)`);
  if (!p.replaceId) setTimeout(() => setLiveTool('snip'), 700); // 続けて、同じファイルから、次の部分を切り抜ける
}
// 置いた譜面を、小節の範囲の位置と幅に合わせる(文字サイズや画面の幅が変わるたびに)
function layoutSnips() {
  document.querySelectorAll('#score .snips').forEach((box) => {
    const blk = box.closest('.blk');
    const b = Number(blk.dataset.block);
    const cells = [...blk.querySelectorAll('.line .cell')];
    const rc = box.getBoundingClientRect();
    let maxH = 0;
    box.querySelectorAll('.snip').forEach((d) => {
      const x = (cur.snips || []).find((q) => q.id === d.dataset.id);
      if (!x || !cells.length) return;
      const a = cells[Math.min(x.from, cells.length - 1)], z = cells[Math.min(x.to, cells.length - 1)];
      const ra = a.getBoundingClientRect(), rz = z.getBoundingClientRect();
      const left = (ra.left - rc.left) / inkZ;
      const right = Math.abs(rz.top - ra.top) < 4 ? (rz.right - rc.left) / inkZ : Math.max(...cells.filter((c) => Math.abs(c.getBoundingClientRect().top - ra.top) < 4).map((c) => (c.getBoundingClientRect().right - rc.left) / inkZ));
      const w = Math.max(20, right - left), h = w * x.h / x.w;
      d.style.left = left + 'px'; d.style.width = w + 'px'; d.style.height = h + 'px';
      maxH = Math.max(maxH, h);
    });
    box.style.height = maxH + 'px';
  });
}
// ---------- 手書きの楽譜(小節ごと) ----------
// cur.scores: 1行に1つ。メモと同じく、行(セクション・行・歌詞)に付ける。中身の形は js/score.js の先頭
const STF = 0.27; // 五線の間隔(文字サイズに対する割合)
const shownScore = (sc) => transposeScore(sc, effTranspose() - (sc.tr || 0), cur.accidental || 'auto'); // 書いたあとに移調したら、音符も移調して見せる
const stfHead = (c) => { const p = c.previousElementSibling; return !(p && p._sco != null && p.offsetTop === c.offsetTop); }; // 音部記号は、続きの先頭だけ
function layoutScores(fs) {
  const sp = fs * STF;
  blocks.forEach((b) => {
    if (!b.sco) return;
    const sc = shownScore(b.sco), cells = [...b.el.querySelectorAll('.cell')].filter((c) => c._sco != null);
    let sys = -1;
    const mid = (e) => { const r = e.getBoundingClientRect(); return r.left + r.width / 2; };
    const edge = (c) => { const bl = c.querySelector('.bl'); return bl && bl !== c._tb ? mid(bl) : c.getBoundingClientRect().left; }; // 五線の縦線を、コード譜の小節線に揃える
    const at = cells.map((c) => {
      const x = edge(c), nx = c.nextElementSibling, x2 = c._tb ? mid(c._tb) : nx && nx.offsetTop === c.offsetTop ? edge(nx) : c.getBoundingClientRect().right;
      return { x: (x - c.getBoundingClientRect().left) / inkZ, w: (x2 - x) / inkZ };
    });
    const drawn = engrave(cells.map((c, i) => { const head = stfHead(c); if (head) sys++; return { items: sc.bars[c._sco], w: at[i].w / sp, head, sys }; }), sc);
    const top = Math.min(...drawn.map((d) => d.top)) - 0.3, h = Math.max(...drawn.map((d) => d.bottom)) + 0.3 - top;
    cells.forEach((c, i) => {
      const { x, w } = at[i];
      c.style.setProperty('--stf', h * sp + 'px');
      c._stf.innerHTML = `<svg role="img" aria-label="手書きの楽譜" viewBox="0 ${top} ${w / sp} ${h}" width="${w}" height="${h * sp}" style="margin-left:${x}px">${drawn[i].svg}</svg>`;
    });
  });
}
function scoreTap(e) { const cell = e.target.closest('.cell'), blk = e.target.closest('.blk'); if (cell && blk) openScoreAt(Number(blk.dataset.block), [...blk.querySelectorAll('.cell')].indexOf(cell)); }
function openScoreAt(i, focus) {
  if (autoOn) stopAuto();
  const song = cur, tr = effTranspose(), f = fifthsOf(cur.key && transposeChord(cur.key, tr, cur.accidental || 'auto')), ids = [];
  let saving = Promise.resolve(), sec = -1;
  openScoreEditor({ // 曲の全部の行を渡す(下へスクロールして、続きを書ける)
    focus: { L: i, ci: focus }, bpm: bpmBase, toast, def: { clef: 'G', f: f || 0, sig: f != null, tr },
    lines: blocks.map((b) => {
      const li = parsed.sections[b.s].lines.indexOf(b.ln), lyric = lineLyric(b.ln).trim(), name = parsed.sections[b.s].name || '', first = b.s !== sec, base = { id: newScoreId(), si: b.s, li, anchor: lyric };
      sec = b.s; ids.push(b.sco ? b.sco.id : base.id);
      return {
        sec: first ? name || '—' : '', name: name + ' / ' + (lyric || b.chords.map(disp).join(' ')), base, score: b.sco && { ...shownScore(b.sco), tr },
        bars: [...b.el.querySelectorAll('.cell')].map((c) => {
          const its = c._it.filter((it) => it.rng), beats = its.reduce((n, it) => n + (it.beats || 0), 0) || b.meter0;
          let t = 0;
          return { beats, lyric: [...c._ly.childNodes].filter((n) => n.nodeType === 3 || n.classList.contains('yomi')).map((n) => n.textContent).join('').trim(), chords: its.map((it) => { const x = t / beats; t += it.beats || 0; return { x, t: it.label.firstChild ? it.label.firstChild.textContent : '' }; }) };
        }),
      };
    }),
    onChange: (L, sc) => { song.scores = (song.scores || []).filter((s) => s.id !== ids[L]); if (sc) song.scores.push(sc); saving = persist(); }, // 書くたびに保存する
    onClose: async () => { await saving; if (cur !== song) return; const keep = pos; renderScore(); setPos(keep, { scroll: false }); },
  });
}
// 置いた譜面を長押し(または右クリック)すると、いつでも、メニュー(位置の変更・範囲の選び直し・削除)が出る。手書きの楽譜は、書く画面が開く
(() => {
  let t = 0, st = null;
  const score = $('#score');
  const openPlaced = (sn, e) => { if (!sn.classList.contains('stf')) openSnipMenu(sn.dataset.id); else if (!$('#scoreDlg').open) scoreTap(e); };
  score.addEventListener('pointerdown', (e) => {
    const sn = e.target.closest && e.target.closest('.snip, .stf');
    if (!sn) return;
    st = { x: e.clientX, y: e.clientY };
    clearTimeout(t);
    t = setTimeout(() => { st = null; try { navigator.vibrate && navigator.vibrate(15); } catch {} openPlaced(sn, e); }, 550);
  });
  const cancel = () => { clearTimeout(t); st = null; };
  score.addEventListener('pointermove', (e) => { if (st && Math.hypot(e.clientX - st.x, e.clientY - st.y) > 10) cancel(); });
  score.addEventListener('pointerup', cancel);
  score.addEventListener('pointercancel', cancel);
  score.addEventListener('contextmenu', (e) => { const sn = e.target.closest && e.target.closest('.snip, .stf'); if (sn) { e.preventDefault(); cancel(); openPlaced(sn, e); } });
})();
let snipMenuId = null;
function openSnipMenu(id) {
  const x = (cur.snips || []).find((q) => q.id === id);
  if (!x) return;
  snipMenuId = id;
  $('#smImg').src = x.img;
  $('#smInfo').textContent = `${x.b + 1}行目の、${x.from + 1}〜${x.to + 1}小節目`;
  $('#smPos').textContent = x.pos === 'above' ? '下に表示する' : '上に表示する';
  $('#snipMenuDlg').showModal();
}
const snipRe = async () => { await persist(); const keep = pos; renderScore(); setPos(keep, { scroll: false }); };
$('#smPos').onclick = async () => { const x = cur.snips.find((q) => q.id === snipMenuId); x.pos = x.pos === 'above' ? 'below' : 'above'; $('#snipMenuDlg').close(); await snipRe(); };
$('#smDel').onclick = async () => { if (!confirm('この譜面の切り抜きを、削除します')) return; cur.snips = cur.snips.filter((q) => q.id !== snipMenuId); $('#snipMenuDlg').close(); await snipRe(); };
$('#smRange').onclick = () => { const x = cur.snips.find((q) => q.id === snipMenuId); $('#snipMenuDlg').close(); startSnipPlace({ replaceId: x.id }); };

// ---------- コードのその場編集(コードをダブルタップ) ----------
// 光っているコードに限らず、コードの文字の上をダブルタップすると、そのコードを直せる。
// 元のテキストの、同じ行の、同じ順番の [コード] を書き換える(コードの上下に歌詞を置く形式や、引き継いで付けたコードは、「コード編集」で直す)
function chordLabelAt(e) {
  const blkEl = e.target.closest && e.target.closest('.blk');
  if (!blkEl) return null;
  const i = Number(blkEl.dataset.block);
  const b = blocks[i];
  let best = null, bd = Infinity;
  b.chordEls.forEach((c, k) => {
    const r = c.getBoundingClientRect();
    const m = 12;
    if (e.clientX < r.left - m || e.clientX > r.right + m || e.clientY < r.top - m || e.clientY > r.bottom + m) return;
    const d = Math.hypot(e.clientX - (r.left + r.right) / 2, e.clientY - (r.top + r.bottom) / 2);
    if (d < bd) { bd = d; best = { i, k }; }
  });
  return best;
}
let chordEditCtx = null;
function openChordEdit(i, k) {
  const b = blocks[i];
  const ln = b.ln;
  const chordSegs = ln.segs.filter((g) => g.chord);
  const seg = chordSegs[k];
  if (!seg) return;
  if (!ln.bracket || ln.src == null || seg.inherited) return toast('この形式のコードは、ここでは直せません。「コード編集」で直してください');
  const nth = chordSegs.slice(0, k).filter((g) => !g.inherited).length; // この行の、元のテキストの中で、何番目のコードか
  const shown = disp(seg.chord); // 画面に出ている(移調・表記の設定を反映した)コードのまま、編集する
  chordEditCtx = { src: ln.src, nth, orig: seg.chord, shown, tr: effTranspose() };
  $('#ceInput').value = shown;
  $('#ceWhere').textContent = effTranspose() || (cur.accidental || 'auto') !== 'auto'
    ? `いまの表示のキーで、直せます(原曲のキーのテキストには、自動で直して、反映します)。表示中: ${shown} / 原曲のキー: ${seg.chord}`
    : `元のコード: ${seg.chord}`;
  const q = $('#ceQuick');
  q.textContent = '';
  ['m', '7', 'm7', 'M7', 'sus4', 'add9', 'dim', 'aug', '/'].forEach((t) => {
    const x = el('button', '', t);
    x.type = 'button';
    x.onclick = () => { const inp = $('#ceInput'); inp.value += t; inp.focus(); };
    q.append(x);
  });
  $('#chordEditDlg').showModal();
  setTimeout(() => { $('#ceInput').focus(); $('#ceInput').select(); }, 50);
}
function chordTokenRange(lineText, nth) { // 行の中の、nth 番目の「コード」の [ ] の位置
  const re = /\[([^\]]+)\]/g;
  let m, n = 0;
  while ((m = re.exec(lineText))) {
    const tok = m[1].trim();
    if (isBar(tok) || !isChord(tok)) continue; // 小節線や、リズム表記は、数えない
    if (n === nth) return { from: m.index, to: m.index + m[0].length, tok };
    n++;
  }
  return null;
}
// 画面のキーで入力したコードを、原曲のキーに直す(元のコードの ♯/♭ の書き方に合わせる)
function toOriginalKey(chord, c) {
  if (!c.tr) return chord; // 移調していなければ、入力したまま(♯/♭ の表記設定だけのときも、入力したまま)
  const o = c.orig;
  const pref = /^[A-G][b♭]/.test(o) ? 'flat' : /^[A-G][#♯]/.test(o) ? 'sharp' : (/[b♭]/.test(cur.key || '') ? 'flat' : 'sharp');
  return transposeChord(chord, -c.tr, pref);
}
async function applyChordEdit(newChordShown) {
  const c = chordEditCtx;
  if (!c) return;
  const newChord = newChordShown ? toOriginalKey(newChordShown, c) : '';
  const lines = cur.raw.replace(/\r/g, '').split('\n');
  const r = chordTokenRange(lines[c.src] || '', c.nth);
  if (!r) return toast('元のテキストの、コードの位置が見つかりませんでした。「コード編集」で直してください');
  lines[c.src] = lines[c.src].slice(0, r.from) + (newChord ? '[' + newChord + ']' : '') + lines[c.src].slice(r.to);
  const keep = pos, wasAuto = autoMode;
  cur.raw = lines.join('\n');
  await persist();
  $('#chordEditDlg').close();
  await loadLibrary();
  await openSong(cur.id, playCtx);
  if (wasAuto) setMode(true);
  setPos(keep, { scroll: false });
  toast(newChord ? 'コードを直しました: ' + c.shown + ' → ' + newChordShown + (newChord !== newChordShown ? '(原曲のキーでは ' + newChord + ')' : '') : 'コードを消しました');
}
$('#ceSave').onclick = () => {
  const v = $('#ceInput').value.trim().replace(/^\[|\]$/g, '');
  if (!v) return toast('コードを入力してください(消すときは「コードを消す」)');
  if (!isChord(v)) return toast('コードとして読めません(例: Am7 / F#m / D/F#)');
  applyChordEdit(v);
};
$('#ceDelete').onclick = () => { if (confirm('このコードを消します')) applyChordEdit(''); };
$('#ceInput').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); $('#ceSave').click(); } });
$('#score').addEventListener('dblclick', (e) => {
  if (inkToolOn() || liveTool === 'skipLine' || liveTool === 'skipBar' || liveTool === 'note' || memoMode) return;
  const hit = chordLabelAt(e);
  if (!hit) return;
  if (autoOn) stopAuto(); // 1回目・2回目のタップで、再生が動いていたら、止める
  openChordEdit(hit.i, hit.k);
});

// ---------- コード譜の編集 ----------
function updateEdInfo() {
  const p = parseSong($('#edText').value, { title: $('#edTitle').value, artist: $('#edArtist').value });
  const chords = p.sections.reduce((n, sc) => n + sc.lines.reduce((m, l) => m + (l.segs ? l.segs.filter((g) => g.chord).length : 0), 0), 0);
  $('#edInfo').textContent = `(${p.sections.length}セクション / ${chords}コード)`;
}
$('#btnEdit').onclick = () => {
  if (!cur) return;
  $('#edTitle').value = cur.title || ''; $('#edArtist').value = cur.artist || ''; $('#edText').value = cur.raw || '';
  updateEdInfo();
  $('#editDlg').showModal();
};
$('#edText').addEventListener('input', updateEdInfo);
document.querySelectorAll('.edtools button').forEach((b) => {
  b.onclick = () => {
    const t = $('#edText');
    const ins = b.dataset.ins.replace(/\\n/g, '\n');
    const st = t.selectionStart, en = t.selectionEnd;
    t.setRangeText(ins, st, en, 'end');
    if (b.dataset.back) t.selectionStart = t.selectionEnd = st + ins.length - 1; // 括弧の中へカーソルを置く
    t.focus();
    updateEdInfo();
  };
});
$('#edSave').onclick = async () => {
  const raw = $('#edText').value;
  if (!raw.trim()) return toast('コード譜が空です');
  const keep = pos, wasAuto = autoMode;
  cur.raw = raw;
  cur.title = $('#edTitle').value.trim() || cur.title;
  cur.artist = $('#edArtist').value.trim();
  await persist();
  await shareInfo(cur);
  $('#editDlg').close();
  await loadLibrary();
  await openSong(cur.id, playCtx); // 同じ曲を、新しい内容で開き直す(画面の位置は、あとで戻す)
  if (wasAuto) setMode(true);
  setPos(keep);
  toast('保存しました');
};

// ---------- 起動 ----------
applySettings();
updateAutoFitBtn();
history.replaceState({ v: 'library' }, '');
setTab(settings.view.tab);
loadLibrary().then(() => { document.documentElement.dataset.csReady = '1'; }).then(importFromHash).then(() => { if (drive.isConfigured()) { drive.loadGis().catch(() => {}); updateSyncChip(); autoSync('start'); } });
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}


// ---------- 歌詞モード ----------
// コード譜のデータから歌詞の部分だけを取り出して表示する。行送りは、通常のペダル・ボタン(next/prev)と同じ pos を使う
function buildLyric() {
  const box = $('#lyBody');
  box.textContent = '';
  let sec = -1, wrap;
  blocks.forEach((b, i) => {
    b.lyric = (b.ln.segs || []).filter((g) => g.text && !isRhythmOnly(g.text)).map((g) => g.text).join('').replace(/\s+/g, ' ').trim();
    // コード表示のときは、歌詞のない行(間奏など)も、コードだけを小さく出す。ペダルでは、今までどおり飛ばす
    const inst = !b.lyric && lyChords ? (b.ln.segs || []).map((g) => (g.bar ? '|' : g.time ? g.time : g.chord ? disp(g.chord) : '')).filter(Boolean).join('  ') : '';
    if (!b.lyric && !(inst && /[^|\s]/.test(inst))) return;
    if (b.s !== sec) {
      sec = b.s;
      wrap = el('div', 'lysec');
      const nm = parsed.sections[sec].name;
      if (nm) wrap.append(el('div', 'lyh', nm));
      box.append(wrap);
    }
    const d = el('div', b.lyric ? 'lyl' : 'lyl lyi', b.lyric ? '' : inst);
    const us = !b.lyric ? [] : (b.ln.segs || []).filter((g) => (g.bar || g.time || (g.text && !isRhythmOnly(g.text)) || g.chord)); // リズム記号は出さない。小節線と拍子(4/4 など)は、コードの段に小さく出す
    us.forEach((g, k) => {
      let t = g.text && !isRhythmOnly(g.text) ? g.text.replace(/\s+/g, ' ') : '';
      if (k === 0) t = t.trimStart();
      if (k === us.length - 1) t = t.trimEnd();
      const u = el('span', 'lyu');
      u.append(el('span', g.bar ? 'lyc lyb' : g.time ? 'lyc lyts' : 'lyc', g.bar || g.time || (g.chord ? disp(g.chord) : '')), el('span', 'lyt', g.bar || g.time ? '' : t));
      d.append(u);
    });
    d.dataset.block = i;
    d.onclick = () => jumpTo(i);
    wrap.append(d);
  });
  if (!box.childElementCount) box.append(el('div', 'lyl', '(歌詞がありません)'));
  if (lyricOn) lyricShow();
}
function lyricSync(curLines, scroll) {
  document.querySelectorAll('#lyBody .lyl[data-block]').forEach((d) => {
    const i = Number(d.dataset.block);
    d.classList.toggle('cur', curLines.has(i));
    d.classList.toggle('past', i < pos);
  });
  const b = $('#lyBody');
  if (lyCols) {
    const el0 = document.querySelector(`#lyBody .lyl[data-block="${pos}"]`);
    if (el0) {
      const pg = lyPageOf(el0);
      b.scrollLeft = lySecPage ? pg * b.clientWidth : pg * lyStride();
      const total = lySecPage ? b.querySelectorAll('.lysec').length : lyPageOf([...b.querySelectorAll('.lyl[data-block]')].pop()) + 1;
      $('#lyPg').textContent = pg + 1 + '/' + total;
    }
    return;
  }
  if (lyricAll) return;
  // 送り: ハイライトした部分が画面に収まらないときは、収まるまで歌詞を小さくする(収まれば、設定の大きさ)
  const cs = [...b.querySelectorAll('.lyl.cur')];
  if (!cs.length) return;
  const first = cs[0], last = cs[cs.length - 1], v = $('#lyricView');
  const hh = () => last.offsetTop + last.offsetHeight - first.offsetTop;
  let f = lyFs;
  v.style.setProperty('--lyfs', f + 'px');
  for (let k = 0; k < 5 && hh() > b.clientHeight * 0.9 && f > 14; k++) {
    f = Math.max(14, Math.floor((f * b.clientHeight * 0.88) / hh()));
    v.style.setProperty('--lyfs', f + 'px');
  }
  if (scroll) b.scrollTo({ top: Math.max(0, first.offsetTop - Math.min(b.clientHeight * 0.35, (b.clientHeight - hh()) / 2)), behavior: 'smooth' });
}
// 2段・3段のページ: 列は右へ並ぶので、各行の横位置から、何ページ目かを求める
function lyStride() {
  const b = $('#lyBody'), cs = getComputedStyle(b);
  return b.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) + parseFloat(cs.columnGap);
}
const lyPageOf = (d) => lySecPage ? [...$('#lyBody').children].indexOf(d.closest('.lysec')) : Math.floor((d.offsetLeft - parseFloat(getComputedStyle($('#lyBody')).paddingLeft) + 1) / lyStride());
// dir=+1: 次のページの先頭の行 / -1: 前のページの先頭の行(なければ -1)
function lyPageTarget(dir) {
  const ls = [...document.querySelectorAll('#lyBody .lyl[data-block]:not(.lyi)')];
  const c = ls.find((d) => Number(d.dataset.block) === pos);
  if (!c) return -1;
  const cp = lyPageOf(c);
  if (dir > 0) { const t = ls.find((d) => lyPageOf(d) > cp); return t ? Number(t.dataset.block) : -1; }
  const lp = Math.max(-1, ...ls.map(lyPageOf).filter((x) => x < cp)); // 歌詞のないページは飛ばして、前の歌詞のあるページの先頭へ
  const t = lp >= 0 && ls.find((d) => lyPageOf(d) === lp);
  return t ? Number(t.dataset.block) : -1;
}
// セクションごとのページ: 全部のセクションが、それぞれ1ページに収まる、いちばん大きな文字サイズを探す
function lyPageFit() {
  const v = $('#lyricView'), secs = [...$('#lyBody').querySelectorAll('.lysec')];
  let lo = 10, hi = lyFs;
  v.style.setProperty('--lyfs', hi + 'px');
  const ok = () => secs.every((x) => x.scrollWidth <= x.clientWidth + 1);
  if (ok()) return;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    v.style.setProperty('--lyfs', m + 'px');
    if (ok()) lo = m; else hi = m;
  }
  v.style.setProperty('--lyfs', lo + 'px');
}
// 1ページに全部入る、いちばん大きな文字サイズを探す(列は、縦に入りきらなければ右へ増える)
function lyFit() {
  const v = $('#lyricView'), b = $('#lyBody');
  v.style.setProperty('--lycpx', Math.round(lyCs * 44) + 'px'); // コードの大きさは固定。歌詞だけを、収まる最大まで大きくする
  let best = 10, bestN = 1;
  for (let n = 1; n <= 4; n++) { // 1〜4列のうち、歌詞をいちばん大きくできる列数を選ぶ
    v.style.setProperty('--lyn', n);
    let lo = 10, hi = 200;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      v.style.setProperty('--lyfs', m + 'px');
      if (b.scrollWidth <= b.clientWidth + 1) lo = m; else hi = m;
    }
    if (lo > best) { best = lo; bestN = n; }
  }
  v.style.setProperty('--lyn', bestN);
  v.style.setProperty('--lyfs', Math.max(10, Math.floor(best * lyAllK)) + 'px');
}
function lyricShow() {
  const p = $('#player'), v = $('#lyricView');
  p.classList.toggle('lyric', lyricOn);
  p.classList.toggle('lyall', lyricAll);
  p.classList.toggle('lypage', !!lyCols);
  p.classList.toggle('lysecpg', !!lyCols && lySecPage);
  $('#lyPgMode').textContent = '改ページ: ' + (lySecPage ? 'セクション' : '画面いっぱい');
  v.style.setProperty('--lycols', lyCols);
  $('#ly2').classList.toggle('on', lyCols === 2);
  $('#ly3').classList.toggle('on', lyCols === 3);
  $('#lyPg').classList.toggle('hidden', !lyCols);
  v.classList.toggle('hidden', !lyricOn);
  v.classList.toggle('lynoc', !lyChords);
  $('#lyChord').classList.toggle('on', lyChords);
  $('#lySec').classList.toggle('on', !(cur && cur.lyUnit));
  $('#lyUnit').classList.toggle('on', !!(cur && cur.lyUnit));
  $('#lyUnit').textContent = cur && cur.lyUnit ? cur.lyUnit + '行ごと' : '行数ごと';
  $('#btnLyric').classList.toggle('on', lyricOn);
  $('#lyStep').classList.toggle('on', !lyricAll && !lyCols);
  $('#lyAll').classList.toggle('on', lyricAll);
  if (!lyricOn) return;
  v.style.setProperty('--lyfs', lyFs + 'px');
  v.style.setProperty('--lycs', lyCs);
  if (!lyricAll) v.style.removeProperty('--lycpx');
  if (blocks.length && !blocks[pos].lyric) { // 歌詞のない行にいたら、いちばん近い歌詞の行へ
    let j = pos;
    while (j < blocks.length && !blocks[j].lyric) j++;
    if (j >= blocks.length) { j = pos; while (j > 0 && !blocks[j].lyric) j--; }
    pos = j;
  }
  setPos(pos);
  if (lyricAll) lyFit();
  else if (lyCols && lySecPage) { lyPageFit(); setPos(pos); }
}
function setLyric(on, all = lyricAll, cols = lyCols) {
  lyricOn = on; lyricAll = all; lyCols = cols;
  lyricShow();
  if (!on) { reflowLines(); setPos(pos); } // 譜面に戻ったとき、大きさと位置を合わせ直す
}
$('#btnLyric').onclick = () => setLyric(!lyricOn);
$('#lyClose').onclick = () => setLyric(false);
$('#lyStep').onclick = () => setLyric(true, false, 0);
$('#lyAll').onclick = () => setLyric(true, true, 0);
$('#ly2').onclick = () => setLyric(true, false, 2);
$('#ly3').onclick = () => setLyric(true, false, 3);
const lyZoom = (d) => {
  if (lyricAll) { // 全体: 収まる最大の大きさに対する割合を変える(最大より大きくは、できない)
    lyAllK = Math.max(0.4, Math.min(1, Math.round((lyAllK + d / 40) * 100) / 100));
    localStorage.setItem('lyAllK', lyAllK);
    return lyFit();
  }
  lyFs = Math.max(16, Math.min(160, lyFs + d)); localStorage.setItem('lyFs', lyFs); $('#lyricView').style.setProperty('--lyfs', lyFs + 'px'); setPos(pos); };
const LY_UNITS = [1, 2, 3, 4, 6, 8]; // 行数で区切る(区切りが曖昧な譜面用)。セクションは、別のボタンでワンタップ
$('#lySec').onclick = () => { cur.lyUnit = 0; persist(); lyricShow(); };
$('#lyUnit').onclick = () => { cur.lyUnit = LY_UNITS[(LY_UNITS.indexOf(cur.lyUnit) + 1) % LY_UNITS.length]; persist(); lyricShow(); };
$('#lyPgMode').onclick = () => { lySecPage = !lySecPage; localStorage.setItem('lySecPage', lySecPage ? '1' : '0'); lyricShow(); };
$('#lyChord').onclick = () => { lyChords = !lyChords; localStorage.setItem('lyChords', lyChords ? '1' : '0'); buildLyric(); }; // 間奏の行の有無が変わるので、作り直す
const lcZoom = (d) => { lyCs = Math.max(0.25, Math.min(1, Math.round((lyCs + d) * 100) / 100)); localStorage.setItem('lyCs', lyCs); lyricShow(); };
$('#lcDown').onclick = () => lcZoom(-0.05);
$('#lcUp').onclick = () => lcZoom(0.05);
$('#lyDown').onclick = () => lyZoom(-4);
$('#lyUp').onclick = () => lyZoom(4);
if (window.ResizeObserver) new ResizeObserver(() => { if (lyricOn && lyricAll) lyFit(); else if (lyricOn && lyCols) lyricShow(); }).observe($('#lyricView'));
