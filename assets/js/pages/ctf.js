/* CTF — フラグの提出・一覧・テーマ・実績・証明書 */
import { $, el, formatJstDay } from '../lib/util.js';
import * as game from '../lib/game.js';
import { sound } from '../lib/sound.js';

const stars = (count) => [
  el('span', { text: '★'.repeat(count) }),
  el('span', { class: 'flag-item__stars-off', text: '★'.repeat(3 - count) })
];

function renderScore() {
  const count = game.flagCount();
  const total = game.FLAGS.length;
  $('#ctf-count').textContent = String(count);
  $('#ctf-points').textContent = `SCORE ${game.score()} / ${game.maxScore()}`;
  $('#ctf-meter').setAttribute('aria-valuenow', String(count));
  $('#ctf-fill').style.setProperty('--w', `${(count / total) * 100}%`);
  $('#certificate').hidden = count < total;
}

function renderFlags() {
  const list = $('#flag-list');
  const state = game.getState();
  list.replaceChildren(...game.FLAGS.map((flag) => {
    const capturedAt = state.flags[flag.id];
    return el('li', { class: `flag-item${capturedAt ? ' is-captured' : ''}` },
      el('span', { class: 'flag-item__mark', 'aria-hidden': 'true', text: capturedAt ? '[x]' : '[ ]' }),
      el('div', { class: 'flag-item__body' },
        el('p', { class: 'flag-item__name' },
          flag.name,
          el('span', { class: 'flag-item__stars', role: 'img', 'aria-label': `難しさ ${flag.stars} / 3` }, stars(flag.stars)),
          el('span', { class: 'flag-item__pt', text: `${flag.stars * 100} pt` })),
        capturedAt
          ? el('p', { class: 'flag-item__status', text: `獲得済み（${formatJstDay(capturedAt)}）` })
          : el('details', { class: 'flag-item__hint' }, el('summary', { text: 'ヒントを見る' }), el('p', { text: flag.hint }))));
  }));
}

function renderThemes() {
  const list = $('#theme-list');
  const current = game.currentTheme();
  const count = game.flagCount();
  list.replaceChildren(...game.THEMES.map((theme) => {
    const open = game.isThemeUnlocked(theme.id);
    return el('button', {
      class: 'theme-swatch', type: 'button', dataset: { swatch: theme.id },
      'aria-pressed': String(theme.id === current), disabled: !open,
      // 選択中の表示は、切り替えが反映されたあとの通知 (shoji:game) で描き直される
      onclick: (event) => game.applyTheme(theme.id, { x: event.clientX, y: event.clientY })
    },
    el('span', { class: 'theme-swatch__chip', 'aria-hidden': 'true' }),
    el('span', { class: 'theme-swatch__name', text: theme.name }),
    el('span', { class: 'theme-swatch__desc', text: open ? theme.desc : `フラグ ${theme.need} 個で解放（あと ${theme.need - count} 個）` }));
  }));
}

function renderAchievements() {
  const state = game.getState();
  $('#achievement-list').replaceChildren(...game.ACHIEVEMENTS.map((item) => {
    const done = Boolean(state.achievements[item.id]);
    return el('li', { class: `achievement${done ? ' is-done' : ''}` },
      el('span', { class: 'achievement__name', text: item.name }),
      el('span', { class: 'achievement__desc', text: done ? item.desc : '???' }));
  }));
}

function renderAll() {
  renderScore();
  renderFlags();
  renderThemes();
  renderAchievements();
}

function initForm() {
  const form = $('#flag-form');
  const input = $('#flag-input');
  const result = $('#flag-result');

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const value = input.value.trim();
    if (!value) {
      result.textContent = 'フラグを入力してください。SHOJI{...} の形をしています。';
      result.dataset.kind = 'error';
      input.focus();
      return;
    }
    const outcome = await game.submitFlag(value);
    if (!outcome.ok) {
      result.textContent = outcome.reason === 'format'
        ? 'フラグの形ではありません。SHOJI{ で始まり } で終わる、半角の文字列です。'
        : 'そのフラグは正しくありません。前後の空白や、0 と O・1 と l の取り違えを確認してください。';
      result.dataset.kind = 'error';
      sound.play('error');
      return;
    }
    result.textContent = outcome.already
      ? `「${outcome.flag.name}」は獲得済みです。`
      : `正解。「${outcome.flag.name}」を獲得しました。`;
    result.dataset.kind = 'ok';
    input.value = '';
  });
}

/* 全フラグ獲得の証明書を、その場で画像にして保存する */
function initCertificate() {
  $('#certificate-save').addEventListener('click', () => {
    const name = $('#certificate-name').value.trim() || 'anonymous';
    const style = getComputedStyle(document.documentElement);
    const neon = style.getPropertyValue('--neon').trim() || '#39ff14';
    const text = style.getPropertyValue('--text').trim() || '#ccffcc';

    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 675;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#101010';
    ctx.fillRect(0, 0, 1200, 675);
    ctx.strokeStyle = neon;
    ctx.lineWidth = 6;
    ctx.strokeRect(30, 30, 1140, 615);
    ctx.lineWidth = 1;
    ctx.strokeRect(46, 46, 1108, 583);

    ctx.textAlign = 'center';
    ctx.fillStyle = neon;
    ctx.shadowColor = neon;
    ctx.shadowBlur = 18;
    ctx.font = 'bold 60px ui-monospace, Menlo, Consolas, monospace';
    ctx.fillText('ALL FLAGS CAPTURED', 600, 170);
    ctx.shadowBlur = 0;

    ctx.fillStyle = text;
    ctx.font = '28px sans-serif';
    ctx.fillText('このサイトに隠された 10 個のフラグをすべて見つけたことを証明します', 600, 250);
    ctx.fillStyle = neon;
    ctx.font = 'bold 72px sans-serif';
    ctx.fillText(name, 600, 380, 1040);
    ctx.fillStyle = text;
    ctx.font = '26px ui-monospace, Menlo, Consolas, monospace';
    ctx.fillText(`${formatJstDay(Date.now())}   SCORE ${game.score()} / ${game.maxScore()}`, 600, 470);
    ctx.fillStyle = neon;
    ctx.font = 'bold 30px ui-monospace, Menlo, Consolas, monospace';
    ctx.fillText('@SHØJI   shoji.pages.dev/ctf/', 600, 570);

    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const link = el('a', { href: url, download: 'shoji-ctf-certificate.png' });
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    }, 'image/png');
  });
}

export default function initCtf() {
  renderAll();
  initForm();
  initCertificate();
  document.addEventListener('shoji:game', renderAll);

  $('#ctf-reset').addEventListener('click', () => {
    if (!window.confirm('獲得したフラグ・実績・テーマの記録をすべて消します。よろしいですか？')) return;
    game.resetProgress();
    $('#flag-result').textContent = '進み具合をリセットしました。';
    $('#flag-result').dataset.kind = 'ok';
    renderAll();
  });
}
