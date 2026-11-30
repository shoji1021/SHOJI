/*
 * palette.js — コマンドパレット（Ctrl/⌘+K または / キー）
 * ページ・作品・操作をまとめて検索して実行する。
 */
import { el, SHOJI, config, copyText } from './util.js';
import { fuzzyScore } from './fuzzy.js';
import { getWorks } from './sitedata.js';
import { THEMES, isThemeUnlocked, applyTheme, unlock } from './game.js';
import { sound } from './sound.js';
import { toast } from './toast.js';
import { setRain, isRainOn } from './statusline.js';

let dialog = null;
let input = null;
let list = null;
let items = [];
let visible = [];
let selected = 0;

function buildItems(works) {
  const pages = SHOJI.pages.map((page) => ({
    kind: 'page',
    label: page.label,
    note: page.desc,
    keywords: `${page.label} ${page.desc} ${page.href}`,
    run: () => { location.href = page.href; }
  }));

  const workItems = works.map((work) => ({
    kind: 'work',
    label: work.title,
    note: work.tags.join(' / '),
    keywords: `${work.title} ${work.desc} ${work.tags.join(' ')}`,
    run: () => { location.href = `/works/#${work.id}`; }
  }));

  const links = config.links || {};
  const actions = [
    { label: 'ターミナルを開く', note: 't キー', keywords: 'terminal shell console', run: () => SHOJI.emit('action', 'terminal') },
    { label: isRainOn() ? '背景の雨を止める' : '背景の雨を動かす', note: 'アニメーションの切り替え', keywords: 'rain matrix animation 背景 アニメ', run: () => setRain(!isRainOn()) },
    { label: sound.enabled ? '効果音をオフにする' : '効果音をオンにする', note: '', keywords: 'sound audio 音', run: () => sound.toggle() },
    { label: '雨を眺める', note: 'スクリーンセーバー', keywords: 'screensaver rain 雨', run: () => SHOJI.emit('action', 'screensaver') },
    { label: 'キーボードショートカットを見る', note: '? キー', keywords: 'shortcuts keyboard help ヘルプ', run: () => SHOJI.emit('action', 'shortcuts') },
    {
      label: 'このページの URL をコピー', note: '', keywords: 'copy url link 共有', run: async () => {
        const ok = await copyText(location.href);
        toast({ title: ok ? 'URL をコピーしました' : 'コピーできませんでした', body: ok ? location.href : 'アドレスバーからコピーしてください。', kind: ok ? 'info' : 'warn' });
      }
    },
    { label: 'GitHub を開く', note: 'github.com', keywords: 'github', run: () => window.open(links.github, '_blank', 'noopener') },
    { label: 'X を開く', note: 'x.com', keywords: 'x twitter', run: () => window.open(links.x, '_blank', 'noopener') }
  ].map((action) => ({ kind: 'action', ...action }));

  const themes = THEMES.filter((theme) => isThemeUnlocked(theme.id)).map((theme) => ({
    kind: 'theme',
    label: `テーマ: ${theme.name}`,
    note: theme.desc,
    keywords: `theme ${theme.id} ${theme.name} テーマ 色`,
    run: () => applyTheme(theme.id)
  }));

  return [...pages, ...workItems, ...actions, ...themes];
}

function render() {
  const query = input.value.trim();
  visible = items
    .map((item) => ({ item, score: Math.max(fuzzyScore(query, item.label) * 2, fuzzyScore(query, item.keywords)) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.item);
  selected = Math.min(selected, Math.max(0, visible.length - 1));

  list.replaceChildren();
  if (!visible.length) {
    list.append(el('li', { class: 'palette__empty', text: `「${query}」に一致するものはありません。` }));
    input.removeAttribute('aria-activedescendant');
    return;
  }
  visible.forEach((item, index) => {
    list.append(el('li', {
      class: 'palette__item', role: 'option', id: `palette-option-${index}`,
      'aria-selected': String(index === selected), dataset: { index: String(index) }
    },
    el('span', { class: 'palette__kind', text: item.kind }),
    el('span', { class: 'palette__label' }, item.label, item.note ? el('small', { text: item.note }) : null)));
  });
  input.setAttribute('aria-activedescendant', `palette-option-${selected}`);
  const current = list.children[selected];
  if (current) current.scrollIntoView({ block: 'nearest' });
}

function move(delta) {
  if (!visible.length) return;
  selected = (selected + delta + visible.length) % visible.length;
  render();
}

function runSelected() {
  const item = visible[selected];
  if (!item) return;
  dialog.close();
  sound.play('enter');
  item.run();
}

function build() {
  input = el('input', {
    class: 'palette__input', type: 'text', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'palette-list',
    'aria-autocomplete': 'list', 'aria-label': 'ページ・作品・操作を検索', placeholder: 'ページ名・作品名・操作を入力',
    autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false'
  });
  list = el('ul', { class: 'palette__list', id: 'palette-list', role: 'listbox', 'aria-label': '候補' });
  dialog = el('dialog', { class: 'palette', 'aria-label': 'コマンドパレット' },
    el('div', { class: 'palette__field' }, input),
    list,
    el('p', { class: 'palette__hint' },
      el('span', {}, el('kbd', { text: '↑' }), el('kbd', { text: '↓' }), ' 選ぶ'),
      el('span', {}, el('kbd', { text: 'Enter' }), ' 実行'),
      el('span', {}, el('kbd', { text: 'Esc' }), ' 閉じる'))
  );

  input.addEventListener('input', () => { selected = 0; render(); });
  input.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    if (event.key === 'ArrowDown') { event.preventDefault(); move(1); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); move(-1); }
    else if (event.key === 'Enter') { event.preventDefault(); runSelected(); }
  });
  list.addEventListener('click', (event) => {
    const option = event.target.closest('.palette__item');
    if (!option) return;
    selected = Number(option.dataset.index);
    runSelected();
  });
  list.addEventListener('pointermove', (event) => {
    const option = event.target.closest('.palette__item');
    if (!option || Number(option.dataset.index) === selected) return;
    selected = Number(option.dataset.index);
    Array.from(list.children).forEach((node, index) => node.setAttribute('aria-selected', String(index === selected)));
  });
  // 背景（ダイアログの外側）をクリックしたら閉じる
  dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
  dialog.addEventListener('close', () => sound.play('close'));
  document.body.append(dialog);
}

export async function openPalette() {
  if (!dialog) build();
  if (dialog.open) { dialog.close(); return; }

  items = buildItems([]);
  input.value = '';
  selected = 0;
  render();
  dialog.showModal();
  input.focus();
  sound.play('open');
  unlock('commander');

  // 作品の一覧は読み込めたら候補に足す（読み込めなくてもパレット自体は使える）
  try {
    const works = await getWorks();
    if (dialog.open) { items = buildItems(works); render(); }
  } catch (error) { /* 作品の候補なしで続行 */ }
}
