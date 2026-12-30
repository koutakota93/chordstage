// 端末間の同期で、設定をまとめる(画面や通信に触れない)
// 項目の並び順によらず、同じ内容なら同じ文字列になるJSON
export const canon = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));

// 設定は、項目ごとに、変えた時刻が新しい方を採用する。theirs は同期ファイルの内容(settingsT がなければ、古い版のアプリが書いたものなので、全体の時刻を使う)
// joining: 初めて同期に加わる端末は、時刻によらず、共有の設定に合わせる(自分で作ったデザインだけは、両方残す)
export function mergeSettings(values, times, theirs, joining = false) {
  const out = { ...values }, t = joining ? {} : { ...times }, changed = [];
  for (const k of new Set([...Object.keys(theirs.settings), ...Object.keys(theirs.settingsT || {})])) {
    if (k === 'artistYomi') continue; // 読み仮名は、名前ごとに別に統合する
    const time = theirs.settingsT ? theirs.settingsT[k] || 0 : theirs.settingsAt || 0;
    if (time <= (t[k] ?? (joining ? -1 : 0))) continue;
    t[k] = time;
    let v = theirs.settings[k];
    if (joining && k === 'myDesigns') {
      const own = (values[k] || []).filter((d) => !(v || []).some((x) => x.id === d.id));
      if (own.length) { v = [...(v || []), ...own]; t[k] = Math.max(time, times[k] || 0) + 1; }
    }
    if (canon(out[k]) === canon(v)) continue;
    out[k] = v;
    changed.push(k);
  }
  return { values: out, times: t, changed };
}
