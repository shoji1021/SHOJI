/*
 * game.js — ミニ CTF（隠しフラグ）・実績・隠しテーマ
 *
 * フラグの正解そのものはここには書かず、SHA-256 のハッシュだけを持ちます。
 * 進行状況は訪問者のブラウザ（localStorage）にだけ保存され、どこにも送信されません。
 */
import { el, store, sha256Hex, reducedMotion, copyText } from './util.js';
import { toast } from './toast.js';
import { sound } from './sound.js';

export const FLAG_PATTERN = /^SHOJI\{[\x21-\x7a|~]{1,80}\}$/;

export const FLAGS = [
  { id: 'source', name: 'View Source', stars: 1, hint: 'すべてはソースを読むところから。トップページで Ctrl+U。', hash: '54706b3557cc075b1069a6e110d255218ecc95831fc247d741463380e7a709f8' },
  { id: 'robots', name: 'Robots', stars: 1, hint: '検索エンジンのクローラーに「ここは見ないで」と頼んでいるファイルがある。', hash: '0a2a9ddacb861a99760f9078e1588d3af283189a72354a4ca836f83c4a0e733d' },
  { id: 'notfound', name: 'Lost & Found', stars: 1, hint: '存在しないページにも、何かは置いてある。', hash: 'f28152cdc4cec92965b7013d5a25983743de2d5b01251bdc45dd76d48203b1e5' },
  { id: 'console', name: 'Console', stars: 2, hint: 'F12 で開発者ツールのコンソールを見る。読めない文字列は LAB で元に戻せる。', hash: '9e12b27d925ae7d821e92b675de1e779f7a2609d8e1215e953e2713e79cce7e7' },
  { id: 'headers', name: 'Headers', stars: 2, hint: 'サーバーの返事は本文だけではない。このページの応答をターミナルの curl -I で見てみる。', hash: '509d607f68798cf9d30e24874065e050be148c692bc81901e3113232f777f3ab' },
  { id: 'securitytxt', name: 'security.txt', stars: 2, hint: '脆弱性を見つけた人が最初に探す、置き場所の決まったテキストファイル。', hash: '91f78c241db0ef29a1e8404bd12e7840f0c5459d8f7d03ba589fae44a73bca7e' },
  { id: 'konami', name: 'Konami', stars: 2, hint: '30年以上受け継がれている隠しコマンドを、キーボードで。', hash: '395b723be5bf077b853754ae1a470d865861641f0e6bfc48fef4677a60476199' },
  { id: 'sudo', name: 'Privilege', stars: 3, hint: 'ターミナルで隠しファイルを探す。読むには権限が要る。パスワードの手がかりは履歴の中。', hash: '3f9327c8fe49379772113c285129b8c21b266c9e728ad2d8f24639252acc4383' },
  { id: 'cipher', name: 'Cipher', stars: 3, hint: 'CTF ページの暗号文は2重に変換されている。LAB の道具を2回使う。', hash: '14afdc2241db7008a7d19c9633e726ef0ef831fae3401809fa99596eaf06a3e9' },
  { id: 'rain', name: 'Rain', stars: 3, hint: '何も触らずに、しばらく雨を眺める。', hash: '1cba62ccaf9341e75e87ab521a00799818c018ddc22e9e184c5f3e1613210650' }
];

export const ACHIEVEMENTS = [
  { id: 'boot', name: 'HELLO, WORLD', desc: 'サイトを起動した' },
  { id: 'operator', name: 'OPERATOR', desc: 'ターミナルを開いた' },
  { id: 'commander', name: 'COMMANDER', desc: 'コマンドパレットを使った' },
  { id: 'explorer', name: 'EXPLORER', desc: '主要なページをすべて訪れた' },
  { id: 'collector', name: 'COLLECTOR', desc: 'すべての作品の詳細を開いた' },
  { id: 'tinkerer', name: 'TINKERER', desc: 'LAB の道具を使った' },
  { id: 'sudoer', name: 'NICE TRY', desc: 'sudo を試した' },
  { id: 'rainwatcher', name: 'RAIN WATCHER', desc: '雨を眺めた' },
  { id: 'nightowl', name: 'NIGHT OWL', desc: '深夜 0〜5 時に訪れた' },
  { id: 'timetraveler', name: 'TIME TRAVELER', desc: '旧バージョン (v1) へ移動した' },
  { id: 'chameleon', name: 'CHAMELEON', desc: 'テーマを切り替えた' },
  { id: 'firstblood', name: 'FIRST BLOOD', desc: '最初のフラグを獲得した' },
  { id: 'root', name: 'ROOT', desc: 'すべてのフラグを獲得した' }
];

/* フラグの獲得数で解放されるテーマ */
export const THEMES = [
  { id: 'neon', name: 'NEON', need: 0, desc: '標準のネオングリーン' },
  { id: 'amber', name: 'AMBER', need: 3, desc: '琥珀色の旧式端末' },
  { id: 'ice', name: 'ICE', need: 6, desc: '氷のようなシアン' },
  { id: 'crimson', name: 'CRIMSON', need: 10, desc: '警戒色の赤' }
];

const EXPLORER_PAGES = ['about', 'works', 'item', 'stats', 'lab', 'ctf', 'contact', 'terminal'];
const STATE_KEY = 'game';

function load() {
  const saved = store.get(STATE_KEY, null) || {};
  return {
    flags: saved.flags || {},
    achievements: saved.achievements || {},
    visited: saved.visited || {},
    works: saved.works || {}
  };
}

function save(state) {
  store.set(STATE_KEY, state);
}

function announce(type, detail = {}) {
  document.dispatchEvent(new CustomEvent('shoji:game', { detail: { type, ...detail } }));
}

export const getState = load;
export const flagCount = () => Object.keys(load().flags).length;
export const hasFlag = (id) => Boolean(load().flags[id]);
export const hasAchievement = (id) => Boolean(load().achievements[id]);
export const score = () => FLAGS.reduce((sum, flag) => sum + (hasFlag(flag.id) ? flag.stars * 100 : 0), 0);
export const maxScore = () => FLAGS.reduce((sum, flag) => sum + flag.stars * 100, 0);

/* ------------------------------ 実績 ------------------------------ */
export function unlock(id) {
  const achievement = ACHIEVEMENTS.find((item) => item.id === id);
  if (!achievement) return false;
  const state = load();
  if (state.achievements[id]) return false;
  state.achievements[id] = Date.now();
  save(state);
  toast({ title: `実績解除  ${achievement.name}`, body: achievement.desc });
  sound.play('unlock');
  announce('achievement', { id });
  return true;
}

export function markVisited(pageId) {
  const state = load();
  if (!state.visited[pageId]) {
    state.visited[pageId] = Date.now();
    save(state);
  }
  if (EXPLORER_PAGES.every((id) => state.visited[id])) unlock('explorer');
  const hour = new Date().getHours();
  if (hour < 5) unlock('nightowl');
}

export function markWorkSeen(workId, total) {
  const state = load();
  if (!state.works[workId]) {
    state.works[workId] = Date.now();
    save(state);
  }
  if (total > 0 && Object.keys(state.works).length >= total) unlock('collector');
}

/* ------------------------------ フラグ ------------------------------ */
/**
 * @returns {Promise<{ok: boolean, reason?: 'format'|'wrong', flag?: object, already?: boolean}>}
 */
export async function submitFlag(input) {
  const value = String(input || '').trim();
  if (!FLAG_PATTERN.test(value)) return { ok: false, reason: 'format' };

  const hash = await sha256Hex(value);
  const flag = FLAGS.find((item) => item.hash === hash);
  if (!flag) return { ok: false, reason: 'wrong' };

  const state = load();
  if (state.flags[flag.id]) return { ok: true, flag, already: true };

  const before = Object.keys(state.flags).length;
  state.flags[flag.id] = Date.now();
  save(state);
  const count = before + 1;

  toast({ title: `FLAG CAPTURED  ${count}/${FLAGS.length}`, body: `${flag.name}（+${flag.stars * 100} pt）` });
  sound.play('unlock');
  announce('flag', { id: flag.id, count });

  if (count === 1) unlock('firstblood');
  if (count === FLAGS.length) unlock('root');
  const theme = THEMES.find((item) => item.need === count && item.need > 0);
  if (theme) {
    toast({ title: `テーマ解放  ${theme.name}`, body: `CTF ページか、ターミナルの theme ${theme.id} で切り替えられます。`, duration: 7000 });
  }
  return { ok: true, flag, already: false };
}

/** 隠し操作でフラグを見つけたときに出す画面。その場で提出できる。 */
export function showFlagDialog(flagText, foundBy) {
  const status = el('p', { class: 'flag-dialog__status', role: 'status' });
  const field = el('input', { class: 'input input--mono', type: 'text', readonly: true, value: flagText, 'aria-label': '見つけたフラグ' });
  const dialog = el('dialog', { class: 'modal flag-dialog', 'aria-labelledby': 'flag-dialog-title' },
    el('div', { class: 'modal__body' },
      el('h2', { id: 'flag-dialog-title', text: 'フラグを発見' }),
      el('p', { text: foundBy }),
      field,
      status,
      el('div', { class: 'btn-row' },
        el('button', {
          class: 'btn btn--solid', type: 'button', onclick: async () => {
            const result = await submitFlag(flagText);
            status.textContent = result.already ? 'このフラグは獲得済みです。' : '提出しました。';
          }
        }, 'このフラグを提出する'),
        el('button', {
          class: 'btn', type: 'button', onclick: async () => {
            status.textContent = (await copyText(flagText)) ? 'コピーしました。' : 'コピーできませんでした。欄の文字を選択してコピーしてください。';
          }
        }, 'コピー'),
        el('button', { class: 'btn btn--quiet', type: 'button', onclick: () => dialog.close() }, '閉じる')
      )
    )
  );
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  field.select();
}

/* ------------------------------ テーマ ------------------------------ */
export const currentTheme = () => document.documentElement.dataset.theme || 'neon';
export const isThemeUnlocked = (id) => {
  const theme = THEMES.find((item) => item.id === id);
  return Boolean(theme) && flagCount() >= theme.need;
};

/**
 * テーマを切り替える。対応ブラウザではクリック位置から円形に広がる。
 * @param {string} id
 * @param {{x: number, y: number}} [origin]
 */
export function applyTheme(id, origin) {
  if (!isThemeUnlocked(id)) return false;
  const root = document.documentElement;
  const previous = currentTheme();

  const apply = () => {
    if (id === 'neon') delete root.dataset.theme; else root.dataset.theme = id;
    store.set('theme', id);
    if (window.SHOJI_RAIN) window.SHOJI_RAIN.refreshColors();
  };
  // 切り替えが実際に反映されたあとに呼ぶ（画面の描き直しが古いテーマを見ないように）
  const applied = () => {
    if (id === previous) return;
    if (id !== 'neon') unlock('chameleon');
    announce('theme', { id });
  };

  if (!document.startViewTransition || reducedMotion()) {
    apply();
    applied();
  } else {
    const x = origin ? origin.x : window.innerWidth / 2;
    const y = origin ? origin.y : window.innerHeight / 2;
    const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    root.dataset.vt = 'theme';
    const transition = document.startViewTransition(apply);
    transition.updateCallbackDone.then(applied).catch(() => {});
    transition.ready.then(() => {
      root.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
        { duration: 560, easing: 'ease-out', pseudoElement: '::view-transition-new(root)' }
      );
    }).catch(() => {});
    transition.finished.finally(() => { delete root.dataset.vt; });
  }
  return true;
}

export function resetProgress() {
  store.remove(STATE_KEY);
  applyTheme('neon');
  announce('reset');
}
