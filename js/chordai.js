// ChordAIモード: 編集特化版 ChordAI(chordai-edit.html)を、全画面の窓で開いて、その場で編集・更新する。
// 編集版は ../sheetsage-app/tools/build_edit.py が生成する(直接編集しない)。曲はChordPro(ChordAI形式)で保存する。
import { parseSong } from './parser.js';

// 小節線のない曲(ChordWiki形式など)を、ChordAI形式に変換する: 歌詞の1行=1小節(4/4)、コードを均等割り
export function toChordAI(raw, meta = {}) {
  if (/\[\|\|?\]/.test(raw)) return raw; // すでにChordAI形式
  const s = parseSong(raw, meta);
  const out = [`{title:${s.title || meta.title || ''}}`];
  if (s.artist) out.push(`{subtitle:歌：${s.artist}}`);
  out.push(`{c:BPM=${s.bpm || 100}、-：8分音符、=：16分音符、>：アクセント、≧：16分アクセント、○：白玉}`);
  out.push(`{Key:${s.key || 'C'}}`);
  const bars = [];
  const flush = () => { if (bars.length) { out.push('[|]' + bars.join('[|]') + '[|]'); bars.length = 0; } };
  s.sections.forEach((sec) => {
    flush();
    if (sec.name) out.push(`{c:<<${sec.name}>>}`);
    sec.lines.forEach((l) => {
      if (!l.segs) return;
      const segs = l.segs.filter((g) => !g.bar);
      const n = segs.filter((g) => g.chord).length;
      let ci = 0, body = '';
      segs.forEach((g) => {
        const clean = (g.text || '').replace(/[\[\]{}|]/g, '').replace(/\s+/g, '');
        if (g.chord) { // 8分音符8個を、コードの数で均等割り(余りは最後のコード)
          const len = ci === n - 1 ? 8 - Math.floor(8 / n) * ci : Math.floor(8 / n);
          ci++;
          body += `[${g.chord}]` + (n >= 3 || len !== 4 || n === 1 ? `[${'-'.repeat(len).replace(/(--)(?=-)/g, '$1 ')}]` : '');
        }
        body += clean;
      });
      if (n) bars.push(body);
      if (bars.length === 4) flush();
    });
  });
  flush();
  if (out.length) out[out.length - 1] = out[out.length - 1].replace(/\[\|\]$/, '[||]');
  return out.join('\n') + '\n';
}

// song を ChordAIモードで開く。更新のたびに onSave(text) を呼ぶ(保存は呼び出し側)。閉じたら onClose()
export function openChordAI(song, { onSave, onClose }) {
  const text = toChordAI(song.raw, { title: song.title, artist: song.artist });
  const dlg = document.createElement('dialog');
  dlg.className = 'chordai-dlg';
  dlg.innerHTML = '<button type="button" class="chordai-close">✕ 閉じる</button><iframe title="ChordAI"></iframe>';
  document.body.appendChild(dlg);
  const frame = dlg.querySelector('iframe');
  let last = text, closed = false;
  const onMsg = (e) => {
    if (e.origin !== location.origin || e.source !== frame.contentWindow) return;
    if (e.data?.type === 'chordai-ready') frame.contentWindow.postMessage({ type: 'chordai-load', text, title: song.title }, location.origin);
    if (e.data?.type === 'chordai-save' && typeof e.data.text === 'string' && e.data.text !== last) {
      last = e.data.text;
      onSave(last, text !== song.raw);
    }
  };
  const close = () => {
    if (closed) return;
    closed = true;
    window.removeEventListener('message', onMsg);
    dlg.close(); dlg.remove();
    onClose?.();
  };
  window.addEventListener('message', onMsg);
  dlg.querySelector('.chordai-close').onclick = () => setTimeout(close, 1500); // ChordAIの自動保存(約1秒後)を待ってから閉じる
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); setTimeout(close, 1500); });
  frame.src = 'chordai-edit.html';
  dlg.showModal();
}
