/* 404 — 開こうとしたパスを表示し、近い名前のページがあれば提案する */
import { $, el, SHOJI } from '../lib/util.js';
import { editDistance } from '../lib/fuzzy.js';

export default function initNotFound() {
  const path = decodeURI(location.pathname);
  const shown = path.length > 80 ? `${path.slice(0, 80)}…` : path;
  const target = $('#nf-path');
  if (target) target.textContent = shown;

  const first = (path.split('/').filter(Boolean)[0] || '').toLowerCase().replace(/\.html?$/, '');
  if (!first) return;

  let best = null;
  for (const page of SHOJI.pages) {
    if (page.id === 'home') continue;
    const distance = editDistance(first, page.label);
    if (distance <= 2 && (!best || distance < best.distance)) best = { page, distance };
  }
  const suggest = $('#nf-suggest');
  if (best && suggest) {
    suggest.replaceChildren('もしかして: ', el('a', { href: best.page.href }, best.page.href), `（${best.page.desc}）`);
    suggest.hidden = false;
  }
}
