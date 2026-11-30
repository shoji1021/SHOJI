/*
 * main.js — 全ページ共通の入口
 * 演出の初期化、キーボードショートカット、隠し要素、ページごとのスクリプトの読み込みを担当します。
 */
import { SHOJI, el, isTyping, unmask, store } from './lib/util.js';
import { initReveal, initScramble, initTilt, initReticle, glitch } from './lib/fx.js';
import { initStatusLine } from './lib/statusline.js';
import { initScreensaver, startScreensaver } from './lib/screensaver.js';
import * as game from './lib/game.js';
import { sound } from './lib/sound.js';

/* ページ固有のスクリプト。<body data-page="..."> の値で選ぶ。 */
const PAGE_MODULES = {
  home: () => import('./pages/home.js'),
  about: () => import('./pages/about.js'),
  works: () => import('./pages/works.js'),
  item: () => import('./pages/item.js'),
  stats: () => import('./pages/stats.js'),
  lab: () => import('./pages/lab.js'),
  ctf: () => import('./pages/ctf.js'),
  contact: () => import('./pages/contact.js'),
  terminal: () => import('./pages/terminal.js'),
  notfound: () => import('./pages/notfound.js')
};

/* しばらく操作がないと自動で「雨を眺めるモード」になるページ（文章を読む・入力するページは除外） */
const AUTO_SCREENSAVER_PAGES = new Set(['home', 'about', 'works', 'item', 'stats', 'ctf']);

const GO_KEYS = { h: '/', a: '/about/', w: '/works/', i: '/item/', s: '/stats/', l: '/lab/', f: '/ctf/', c: '/contact/' };
const SHORTCUTS = [
  [['Ctrl', 'K'], 'コマンドパレットを開く（Mac は ⌘K）'],
  [['/'], 'コマンドパレットを開く'],
  [['t'], 'ターミナルを開く・閉じる（` キーでも可）'],
  [['g', 'h'], 'HOME へ移動'],
  [['g', 'a'], 'about へ移動'],
  [['g', 'w'], 'works へ移動'],
  [['g', 'i'], 'item へ移動'],
  [['g', 's'], 'stats へ移動'],
  [['g', 'l'], 'lab へ移動'],
  [['g', 'f'], 'ctf へ移動'],
  [['g', 'c'], 'contact へ移動'],
  [['?'], 'この一覧を表示'],
  [['Esc'], '開いているものを閉じる']
];

/* ------------------------------ 操作の実行 ------------------------------ */
async function runAction(action) {
  try {
    if (action === 'palette') {
      (await import('./lib/palette.js')).openPalette();
    } else if (action === 'terminal') {
      if (SHOJI.pageId === 'terminal') {
        document.querySelector('.term__input')?.focus();
      } else {
        (await import('./lib/terminal.js')).toggleTerminal();
      }
    } else if (action === 'screensaver') {
      startScreensaver();
    } else if (action === 'shortcuts') {
      showShortcuts();
    }
  } catch (error) {
    console.error('[shoji] 操作を実行できませんでした:', action, error);
  }
}

/*
 * t や g のような「1 文字だけのショートカット」は、音声入力や支援技術の操作とぶつかることがあるので、無効にできるようにしておく。
 * （Ctrl/⌘+K は修飾キーつきなので常に有効）
 */
const singleKeysEnabled = () => store.get('keys', 'on') !== 'off';

function showShortcuts() {
  if (document.querySelector('.shortcuts-dialog')) return;
  const toggle = el('button', { class: 'btn btn--quiet btn--small', type: 'button' });
  const renderToggle = () => {
    toggle.textContent = singleKeysEnabled() ? '1 文字のショートカットを無効にする' : '1 文字のショートカットを有効にする';
  };
  toggle.addEventListener('click', () => { store.set('keys', singleKeysEnabled() ? 'off' : 'on'); renderToggle(); });
  renderToggle();

  const dialog = el('dialog', { class: 'modal shortcuts-dialog', 'aria-labelledby': 'shortcuts-title' },
    el('div', { class: 'modal__body' },
      el('h2', { id: 'shortcuts-title', text: 'キーボードショートカット' }),
      el('table', { class: 'table' },
        el('tbody', {}, SHORTCUTS.map(([keys, label]) => el('tr', {},
          el('th', { scope: 'row' }, keys.flatMap((key, index) => (index ? [' ', el('kbd', { text: key })] : [el('kbd', { text: key })]))),
          el('td', { text: label }))))),
      el('p', { class: 'muted', text: 'Ctrl+K（⌘K）以外の 1 文字のキーは、ここで無効にできます。設定はこのブラウザに保存されます。' }),
      el('div', { class: 'btn-row' },
        el('button', { class: 'btn', type: 'button', autofocus: true, onclick: () => dialog.close() }, '閉じる'),
        toggle)));
  dialog.addEventListener('close', () => dialog.remove());
  dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
  document.body.append(dialog);
  dialog.showModal();
}

/* ------------------------------ キーボード ------------------------------ */
function initShortcuts() {
  let goArmed = false;
  let goTimer = 0;

  document.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.isComposing) return;
    const key = event.key;

    if ((event.ctrlKey || event.metaKey) && key.toLowerCase() === 'k') {
      event.preventDefault();
      runAction('palette');
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (isTyping(event.target) || document.querySelector('dialog[open]')) return;
    if (!singleKeysEnabled()) return;

    if (goArmed) {
      goArmed = false;
      clearTimeout(goTimer);
      const destination = GO_KEYS[key.toLowerCase()];
      if (destination) { event.preventDefault(); location.href = destination; return; }
    }

    if (key === '/') { event.preventDefault(); runAction('palette'); }
    else if (key === '`' || key === 't') { event.preventDefault(); runAction('terminal'); }
    else if (key === '?') { event.preventDefault(); runAction('shortcuts'); }
    else if (key === 'g') { goArmed = true; goTimer = setTimeout(() => { goArmed = false; }, 1500); }
  });
}

/* ------------------------------ 隠し要素 ------------------------------ */
const KONAMI = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a'];
const KONAMI_FLAG = [9, 19, 19, 23, 23, 36, 21, 42, 4, 41, 45, 1, 59, 80, 45, 53, 3, 57, 110, 40, 14, 5, 57, 3, 60, 35];

function initKonami() {
  let position = 0;
  document.addEventListener('keydown', (event) => {
    if (isTyping(event.target)) { position = 0; return; }
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    position = key === KONAMI[position] ? position + 1 : (key === KONAMI[0] ? 1 : 0);
    if (position < KONAMI.length) return;
    position = 0;
    glitch();
    sound.play('glitch');
    setTimeout(() => game.showFlagDialog(unmask(KONAMI_FLAG), 'コナミコマンドの入力を確認しました。'), 500);
  });
}

function consoleGreeting() {
  /* eslint-disable no-console */
  console.log('%c@SHØJI', 'font-size:34px;font-weight:bold;color:#39ff14;text-shadow:0 0 12px #39ff14');
  console.log('%cコンソールまで見に来た人への置き手紙です。\n%cU0hPSkl7YzBuczBsM19sMGdfbDM0a3N9',
    'color:#ccffcc;font-size:13px', 'color:#39ff14;font-family:monospace;font-size:14px');
  console.log('%c読めないときは /lab/ へ。見つけたフラグは /ctf/ で提出できます。', 'color:#8fb98f');
  /* eslint-enable no-console */
}

/* ------------------------------ その他 ------------------------------ */
/* 対応ブラウザでは、リンクにポインタを乗せた時点で移動先を先読みしておく */
function initPrefetch() {
  if (!HTMLScriptElement.supports || !HTMLScriptElement.supports('speculationrules')) return;
  const rules = document.createElement('script');
  rules.type = 'speculationrules';
  rules.textContent = JSON.stringify({
    prefetch: [{
      where: { and: [{ href_matches: '/*' }, { not: { href_matches: '/v1/*' } }, { not: { selector_matches: '[download], [target=_blank]' } }] },
      eagerness: 'moderate'
    }]
  });
  document.head.append(rules);
}

function afterBoot(callback) {
  if (SHOJI.booted) callback(); else SHOJI.on('booted', callback);
}

async function loadPageModule() {
  const loader = PAGE_MODULES[SHOJI.pageId];
  if (!loader) return;
  try {
    const module = await loader();
    if (typeof module.default === 'function') await module.default();
  } catch (error) {
    console.error(`[shoji] ${SHOJI.pageId} ページのスクリプトを読み込めませんでした:`, error);
  }
}

function init() {
  initReveal();
  initTilt();
  initReticle();
  initStatusLine();
  initShortcuts();
  initKonami();
  initPrefetch();
  initScreensaver({ auto: AUTO_SCREENSAVER_PAGES.has(SHOJI.pageId) });
  consoleGreeting();

  // ヘッダーのボタンなど、main.js の準備前に押された操作をここで実行する
  SHOJI.on('action', runAction);
  SHOJI.ready = true;
  SHOJI.queued.splice(0).forEach(runAction);

  // クリックした位置から雨が降り直す
  document.addEventListener('pointerdown', (event) => {
    if (event.pointerType !== 'touch' && window.SHOJI_RAIN) window.SHOJI_RAIN.burst(event.clientX, event.clientY);
  }, { passive: true });

  document.addEventListener('click', (event) => {
    const link = event.target instanceof Element ? event.target.closest('a[href^="/v1"]') : null;
    if (link) game.unlock('timetraveler');
  });

  afterBoot(() => {
    initScramble();
    game.unlock('boot');
    if (SHOJI.pages.some((page) => page.id === SHOJI.pageId)) game.markVisited(SHOJI.pageId);
  });

  loadPageModule();
}

init();
