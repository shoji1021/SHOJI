/* WORKS — 絞り込み・検索・詳細表示・GitHub リポジトリ一覧 */
import { $, $$, el, reducedMotion, formatJstDay, timeAgo } from '../lib/util.js';
import { parseQuery, matchesQuery } from '../lib/fuzzy.js';
import { parseWorks } from '../lib/sitedata.js';
import { getRepos } from '../lib/github.js';
import { markWorkSeen } from '../lib/game.js';

const ALL = 'すべて';

/* ------------------------------ 絞り込みと検索 ------------------------------ */
function initFilters(works) {
  const toolbar = $('#works-toolbar');
  const filters = $('#works-filters');
  const search = $('#works-search');
  const count = $('#works-count');
  const empty = $('#works-empty');
  if (!toolbar || !filters || !search) return;

  const tags = [ALL, ...new Set(works.flatMap((work) => work.tags))];
  let activeTag = ALL;

  const apply = () => {
    const query = parseQuery(search.value);
    let shown = 0;
    for (const work of works) {
      const card = document.getElementById(work.id);
      if (!card) continue;
      const text = `${work.title} ${work.desc} ${work.tags.join(' ')}`;
      const visible = (activeTag === ALL || work.tags.includes(activeTag)) && matchesQuery(text, query);
      card.hidden = !visible;
      if (visible) shown++;
    }
    count.textContent = `${shown} / ${works.length} 件を表示`;
    empty.hidden = shown !== 0;
  };

  for (const tag of tags) {
    filters.append(el('li', {}, el('button', {
      class: 'toggle', type: 'button', 'aria-pressed': String(tag === activeTag),
      onclick: (event) => {
        activeTag = tag;
        $$('.toggle', filters).forEach((button) => button.setAttribute('aria-pressed', String(button === event.currentTarget)));
        apply();
      }
    }, tag)));
  }
  search.addEventListener('input', apply);
  toolbar.hidden = false;
  count.hidden = false;
  apply();
}

/* ------------------------------ 詳細表示 ------------------------------ */
function buildDialog(work, card) {
  const thumb = card.querySelector('.work-thumb');
  const media = work.image
    ? el('img', { class: 'work-dialog__image', src: work.image, alt: `${work.title} の画面`, width: 960, height: 600 })
    : null;

  const dialog = el('dialog', { class: 'modal work-dialog', 'aria-labelledby': 'work-dialog-title' },
    el('button', { class: 'btn btn--small modal__close', type: 'button', onclick: () => dialog.close() }, '閉じる'),
    el('div', { class: 'modal__body' },
      el('h2', { id: 'work-dialog-title', text: work.title }),
      media,
      el('p', { text: work.desc }),
      el('div', { class: 'work-tags' }, work.tags.map((tag) => el('span', { class: 'work-lang-tag', text: tag }))),
      el('div', { class: 'btn-row work-dialog__links' }, work.links.map((link) => el('a', {
        class: 'btn', href: link.href, ...(/\.(exe|apk|zip)$/i.test(link.href) ? {} : { target: '_blank', rel: 'noopener' })
      }, link.label)))));

  dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
  dialog.addEventListener('close', () => dialog.remove());
  return { dialog, media, thumb };
}

function openDetail(work, card, total) {
  const { dialog, media, thumb } = buildDialog(work, card);
  const show = () => {
    document.body.append(dialog);
    dialog.showModal();
  };

  // 対応ブラウザでは、カードの画面写真が詳細表示へそのまま広がっていく
  if (media && thumb && document.startViewTransition && !reducedMotion()) {
    const root = document.documentElement;
    root.dataset.vt = 'work';
    thumb.style.viewTransitionName = 'work-morph';
    const transition = document.startViewTransition(() => {
      thumb.style.viewTransitionName = '';
      show();
      media.style.viewTransitionName = 'work-morph';
    });
    transition.finished.finally(() => {
      media.style.viewTransitionName = '';
      delete root.dataset.vt;
    });
  } else {
    show();
  }
  markWorkSeen(work.id, total);
}

function initDetails(works) {
  for (const work of works) {
    const card = document.getElementById(work.id);
    const thumb = card && card.querySelector('.work-thumb');
    if (!thumb) continue;
    thumb.removeAttribute('aria-hidden');
    thumb.append(el('button', {
      class: 'work-detail-btn', type: 'button', 'aria-label': `${work.title} の詳細を見る`,
      onclick: () => openDetail(work, card, works.length)
    }, '詳細'));
  }
}

/* ------------------------------ GitHub リポジトリ ------------------------------ */
const SORTERS = {
  name: (a, b) => a.name.localeCompare(b.name),
  lang: (a, b) => (a.lang || '~').localeCompare(b.lang || '~') || a.name.localeCompare(b.name),
  stars: (a, b) => b.stars - a.stars || a.name.localeCompare(b.name),
  createdAt: (a, b) => new Date(b.createdAt) - new Date(a.createdAt),
  pushedAt: (a, b) => new Date(b.pushedAt) - new Date(a.pushedAt)
};

async function initRepos() {
  const rows = $('#repo-rows');
  const note = $('#repo-note');
  if (!rows) return;

  let repos;
  try {
    const result = await getRepos();
    repos = result.data.filter((repo) => !repo.fork);
    note.textContent = `${repos.length} 件（フォークを除く）。${timeAgo(result.fetchedAt)}に取得${result.stale ? '（最新の取得に失敗したため前回の内容）' : ''}。`;
  } catch (error) {
    rows.replaceChildren(el('tr', {}, el('td', { colspan: 5, class: 'muted', text: `${error.message}。下のボタンから GitHub でご覧ください。` })));
    return;
  }

  let sortKey = 'pushedAt';
  const render = () => {
    rows.replaceChildren(...[...repos].sort(SORTERS[sortKey]).map((repo) => el('tr', {},
      el('td', {},
        el('span', { class: 'repo-name' }, String(repo.url).startsWith('https://github.com/')
          ? el('a', { href: repo.url, target: '_blank', rel: 'noopener' }, repo.name)
          : repo.name),
        repo.desc ? el('span', { class: 'repo-desc', text: repo.desc }) : null),
      el('td', {}, repo.lang ? [el('span', { class: 'lang-dot', 'aria-hidden': 'true' }), repo.lang] : '-'),
      el('td', { class: 'num', text: String(repo.stars) }),
      el('td', { class: 'num', text: formatJstDay(repo.createdAt) }),
      el('td', { class: 'num', text: formatJstDay(repo.pushedAt) }))));
    $$('.sort-btn').forEach((button) => {
      if (button.dataset.sort === sortKey) button.setAttribute('aria-sort', 'descending');
      else button.removeAttribute('aria-sort');
    });
  };

  $$('.sort-btn').forEach((button) => button.addEventListener('click', () => {
    sortKey = button.dataset.sort;
    render();
  }));
  render();
}

export default function initWorks() {
  const works = parseWorks(document);
  initFilters(works);
  initDetails(works);
  initRepos();
}
