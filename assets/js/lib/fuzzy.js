/*
 * fuzzy.js — 検索まわりの純粋な関数（DOM に触らないので Node でもテストできる）
 */

/** あいまい一致の点数。0 なら不一致。部分一致 > 文字の並び順一致。 */
export function fuzzyScore(query, text) {
  const q = String(query).trim().toLowerCase();
  const t = String(text).toLowerCase();
  if (!q) return 1;

  const index = t.indexOf(q);
  if (index !== -1) return 1000 - Math.min(index, 400) + (index === 0 ? 200 : 0);

  let cursor = 0;
  let streak = 0;
  let points = 0;
  for (const ch of q) {
    const found = t.indexOf(ch, cursor);
    if (found === -1) return 0;
    streak = found === cursor ? streak + 1 : 0;
    points += 1 + streak * 2;
    cursor = found + 1;
  }
  return points;
}

/**
 * 検索語を分解する。空白区切りは AND、先頭に - を付けた語は除外。
 *   "web -game" → { include: ['web'], exclude: ['game'] }
 */
export function parseQuery(query) {
  const include = [];
  const exclude = [];
  for (const term of String(query).toLowerCase().split(/\s+/)) {
    if (!term) continue;
    if (term.startsWith('-')) {
      if (term.length > 1) exclude.push(term.slice(1));
    } else {
      include.push(term);
    }
  }
  return { include, exclude };
}

export function matchesQuery(text, parsed) {
  const haystack = String(text).toLowerCase();
  return parsed.include.every((term) => haystack.includes(term)) &&
    !parsed.exclude.some((term) => haystack.includes(term));
}

/** 編集距離（404 ページの「もしかして」で使う） */
export function editDistance(a, b) {
  const s = String(a);
  const t = String(b);
  let previous = Array.from({ length: t.length + 1 }, (_, i) => i);
  for (let i = 1; i <= s.length; i++) {
    const current = [i];
    for (let j = 1; j <= t.length; j++) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
    }
    previous = current;
  }
  return previous[t.length];
}
