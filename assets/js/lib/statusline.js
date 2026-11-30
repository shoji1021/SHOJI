/* statusline.js — 画面下の状態表示（tmux のステータスライン風）。幅の広い画面でだけ出す。 */
import { el, SHOJI, store } from './util.js';
import { FLAGS, flagCount } from './game.js';
import { sound } from './sound.js';

const CLOCK = new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', hour: '2-digit', minute: '2-digit', hour12: false });

export function setRain(on) {
  store.set('rain', on ? 'on' : 'off');
  if (window.SHOJI_RAIN) window.SHOJI_RAIN.setEnabled(on);
  document.dispatchEvent(new CustomEvent('shoji:rain', { detail: on }));
}

export const isRainOn = () => !document.documentElement.classList.contains('rain-off');

export function initStatusLine() {
  const path = SHOJI.pageId === 'home' ? '~' : `~/${SHOJI.pageId}`;

  const flags = el('b');
  const rain = el('b');
  const sfx = el('b');
  const clock = el('b');

  const bar = el('div', { class: 'statusline', role: 'region', 'aria-label': 'ステータスと設定' },
    el('span', { class: 'statusline__seg statusline__seg--session', text: '[shoji]' }),
    el('span', { class: 'statusline__seg', text: path }),
    el('span', { class: 'statusline__spacer' }),
    el('a', { class: 'statusline__seg statusline__seg--right', href: '/ctf/', title: '獲得したフラグの数' }, 'flag ', flags),
    el('button', {
      class: 'statusline__seg statusline__seg--right', type: 'button', title: '背景の雨のアニメーションを切り替える',
      onclick: () => setRain(!isRainOn())
    }, 'rain ', rain),
    el('button', {
      class: 'statusline__seg statusline__seg--right', type: 'button', title: '効果音を切り替える',
      onclick: () => sound.toggle()
    }, 'sound ', sfx),
    el('span', { class: 'statusline__seg statusline__seg--right', title: '日本時間' }, 'JST ', clock)
  );

  const render = () => {
    flags.textContent = `${flagCount()}/${FLAGS.length}`;
    rain.textContent = isRainOn() ? 'on' : 'off';
    sfx.textContent = sound.enabled ? 'on' : 'off';
    clock.textContent = CLOCK.format(new Date());
  };
  render();

  document.addEventListener('shoji:game', render);
  document.addEventListener('shoji:rain', render);
  document.addEventListener('shoji:sound', render);
  setInterval(render, 20000);

  document.body.append(bar);
  document.body.classList.add('has-statusline');
}
