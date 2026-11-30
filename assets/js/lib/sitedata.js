/*
 * sitedata.js — サイト自身の HTML を読んでデータとして使う
 *
 * 作品やプロフィールは HTML（/works/ とトップページ）に直接書いてあり、それが唯一の原本です。
 * ターミナル・コマンドパレット・トップの作品欄は、ここを通してその HTML を読み取ります。
 * つまり HTML を1か所直せば、すべてに反映されます。
 */
import { $$ } from './util.js';

async function fetchDocument(path) {
  const response = await fetch(path, { headers: { Accept: 'text/html' } });
  if (!response.ok) throw new Error(`${path} を読み込めませんでした (${response.status})`);
  return new DOMParser().parseFromString(await response.text(), 'text/html');
}

function memo(loader) {
  let promise = null;
  return () => {
    if (!promise) promise = loader().catch((error) => { promise = null; throw error; });
    return promise;
  };
}

/** .work-card[data-work] を作品データに変換する */
export function parseWorks(doc) {
  return $$('.work-card[data-work]', doc).map((card) => {
    const image = card.querySelector('.work-thumb img');
    const description = card.querySelector('.work-desc') || card.querySelector('p');
    return {
      id: card.dataset.work,
      title: (card.querySelector('h3')?.textContent || '').trim(),
      desc: (description?.textContent || '').replace(/\s+/g, ' ').trim(),
      tags: $$('.work-lang-tag', card).map((tag) => tag.textContent.trim()),
      links: $$('a.work-link', card).map((link) => ({ label: link.textContent.trim(), href: link.getAttribute('href') })),
      image: image ? image.getAttribute('src') : null,
      featured: card.hasAttribute('data-featured')
    };
  });
}

/** .facts の「見出し: 値」の行をプロフィールデータに変換する */
export function parseFacts(doc) {
  return $$('.facts p', doc).map((line) => {
    const label = line.querySelector('strong');
    const link = line.querySelector('a');
    const key = (label?.textContent || '').replace(/[:：]\s*$/, '').trim();
    const full = line.textContent.replace(/\s+/g, ' ').trim();
    const value = full.slice((label?.textContent || '').length).trim();
    return { key, value, href: link ? link.getAttribute('href') : null };
  }).filter((fact) => fact.key);
}

/** /works/ の HTML（作品ページを開いているときは、そのページ自身） */
export const getWorksDocument = memo(async () => (
  document.body.dataset.page === 'works' ? document : fetchDocument('/works/')
));

export const getWorks = memo(async () => parseWorks(await getWorksDocument()));

export const getProfile = memo(async () => {
  const doc = document.body.dataset.page === 'home' ? document : await fetchDocument('/');
  return parseFacts(doc);
});
