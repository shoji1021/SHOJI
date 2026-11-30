/*
 * screensaver.js — 雨を眺めるモード
 * しばらく操作がないと、内容が薄くなって背景の雨が前に出てくる。何か操作するとすぐ戻る。
 */
import { el, reducedMotion, unmask, isTyping } from './util.js';
import { unlock } from './game.js';

const IDLE_MS = 90 * 1000;
const MESSAGE_EVERY_MS = 26 * 1000;
/* 雨の中に流れる文字列（CTF: Rain） */
const RAIN_MESSAGE = [9, 19, 19, 23, 23, 36, 6, 106, 55, 48, 109, 41, 0, 20, 50, 104, 3, 42, 54, 110, 20, 105, 4, 46, 105, 60, 61, 81, 46, 38];

const root = document.documentElement;
let active = false;
let idleTimer = 0;
let messageTimer = 0;
let awardTimer = 0;
let startedAt = 0;
let hint = null;
let restoreRain = false;

function say() {
  if (active && window.SHOJI_RAIN) window.SHOJI_RAIN.say(unmask(RAIN_MESSAGE), { hold: 520 });
}

export function startScreensaver() {
  if (active || !window.SHOJI_RAIN) return;
  active = true;
  startedAt = performance.now();
  if (!hint) {
    hint = el('p', { class: 'screensaver-hint', 'aria-hidden': 'true', text: 'マウスを動かすかキーを押すと戻ります' });
    document.body.append(hint);
  }
  // 雨を止めている人でも、このモードの間だけは動かす
  restoreRain = !window.SHOJI_RAIN.isRunning();
  if (restoreRain) window.SHOJI_RAIN.start(true);
  root.classList.add('screensaver');

  setTimeout(say, 3500);
  messageTimer = setInterval(say, MESSAGE_EVERY_MS);
  awardTimer = setTimeout(() => unlock('rainwatcher'), 6000);
}

export function stopScreensaver() {
  if (!active) return;
  active = false;
  clearInterval(messageTimer);
  clearTimeout(awardTimer);
  root.classList.remove('screensaver');
  if (restoreRain) window.SHOJI_RAIN.stop();
}

export const isScreensaverActive = () => active;

/**
 * @param {{auto: boolean}} options auto が true なら、一定時間操作がないときに自動で始める
 */
export function initScreensaver({ auto }) {
  const allowAuto = auto && !reducedMotion();

  // 自動で始めてよい状況か（背景の動きを止めている人、何かを開いている・入力している最中の人には始めない）
  const mayStart = () => !root.classList.contains('rain-off') &&
    !document.querySelector('dialog[open], .term-overlay.is-open') &&
    !isTyping();

  const arm = () => {
    clearTimeout(idleTimer);
    if (allowAuto && !document.hidden) {
      idleTimer = setTimeout(() => { if (mayStart()) startScreensaver(); else arm(); }, IDLE_MS);
    }
  };

  const onActivity = (event) => {
    if (active) {
      const elapsed = performance.now() - startedAt;
      // このモードを始めたキー入力やクリック自身が、ここへ届いて即解除になるのを防ぐ
      if (elapsed < 400) return;
      // 開始直後のわずかなマウスの揺れでは解除しない
      if (event.type === 'pointermove' && elapsed < 1200) return;
      stopScreensaver();
    }
    arm();
  };

  for (const type of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll']) {
    window.addEventListener(type, onActivity, { passive: true });
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { clearTimeout(idleTimer); stopScreensaver(); } else arm();
  });
  arm();
}
