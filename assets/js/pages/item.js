/* ITEM — 持ち物一覧（RPG のインベントリ風） */
import { $, $$, el } from '../lib/util.js';
import { getRepos } from '../lib/github.js';
import { sound } from '../lib/sound.js';

const CATEGORIES = {
  all: 'すべて',
  lang: '言語',
  framework: 'フレームワーク・実行環境',
  tool: 'ツール',
  platform: 'OS・機材'
};

export default function initItem() {
  const list = $('#item-slots');
  const detail = $('#item-detail');
  const filters = $('#item-filters');
  if (!list || !detail) return;

  const slots = $$('.slot', list);
  const counts = new Map(); // GitHub 上の言語名 → リポジトリ数
  let countState = 'loading'; // 'loading' | 'ready' | 'failed'
  let selected = null;

  const nameOf = (slot) => slot.querySelector('.slot__name').textContent.trim();
  const visibleSlots = () => slots.filter((slot) => !slot.parentElement.hidden);

  const renderDetail = (slot) => {
    const github = slot.dataset.github;
    const count = counts.get(github) || 0;
    const stat = {
      loading: 'GitHub のリポジトリ数を確認中...',
      failed: 'GitHub のリポジトリ数は取得できませんでした。',
      ready: ['GitHub の公開リポジトリ ', el('b', { text: String(count) }), ' 件で主な言語として使用']
    }[countState];
    detail.replaceChildren(
      el('img', { class: 'inventory__icon', src: slot.querySelector('img').getAttribute('src'), alt: '', width: 96, height: 96 }),
      el('h2', { class: 'inventory__name', text: nameOf(slot) }),
      el('p', { class: 'inventory__cat' }, el('span', { class: 'chip chip--outline', text: CATEGORIES[slot.dataset.cat] || slot.dataset.cat })),
      el('p', { text: slot.dataset.desc || '' }),
      github ? el('p', { class: 'inventory__stat' }, stat) : null
    );
  };

  const select = (slot, { focus = false } = {}) => {
    if (selected) selected.setAttribute('aria-pressed', 'false');
    selected = slot;
    slot.setAttribute('aria-pressed', 'true');
    renderDetail(slot);
    if (focus) slot.focus();
  };

  for (const slot of slots) {
    slot.setAttribute('aria-pressed', 'false');
    slot.addEventListener('click', () => { select(slot); sound.play('enter'); });
  }

  // 矢印キーで隣のマスへ（見えている並びから列数を割り出す）
  list.addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
    const visible = visibleSlots();
    const index = visible.indexOf(document.activeElement);
    if (index === -1) return;
    const top = visible[0].getBoundingClientRect().top;
    const columns = Math.max(1, visible.filter((slot) => Math.abs(slot.getBoundingClientRect().top - top) < 4).length);
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }[event.key];
    const next = visible[index + step];
    if (!next) return;
    event.preventDefault();
    select(next, { focus: true });
  });

  // 種類の絞り込み
  if (filters) {
    for (const [id, label] of Object.entries(CATEGORIES)) {
      filters.append(el('li', {}, el('button', {
        class: 'toggle', type: 'button', 'aria-pressed': String(id === 'all'),
        onclick: (event) => {
          $$('.toggle', filters).forEach((button) => button.setAttribute('aria-pressed', String(button === event.currentTarget)));
          for (const slot of slots) slot.parentElement.hidden = id !== 'all' && slot.dataset.cat !== id;
          const first = visibleSlots()[0];
          if (first && (!selected || selected.parentElement.hidden)) select(first);
        }
      }, label)));
    }
    filters.hidden = false;
  }

  select(slots[0]);

  // 言語ごとのリポジトリ数を、所持数のようにマスの右下へ表示する
  getRepos().then(({ data }) => {
    for (const repo of data) {
      if (repo.fork || !repo.lang) continue;
      counts.set(repo.lang, (counts.get(repo.lang) || 0) + 1);
    }
    countState = 'ready';
    for (const slot of slots) {
      const count = counts.get(slot.dataset.github) || 0;
      if (count > 0) slot.append(el('span', { class: 'slot__count', title: `GitHub の公開リポジトリ ${count} 件`, text: `×${count}` }));
    }
  }).catch(() => {
    countState = 'failed';
  }).finally(() => {
    if (selected) renderDetail(selected);
  });
}
