/*
 * fx.js — 画面演出
 *   initReveal()   枠が画面に入ったらネオン管のように点灯
 *   scramble()     文字が復号されるように確定していく
 *   initTilt()     カードがポインタに合わせて傾き、光が追従する
 *   initReticle()  リンクやボタンに吸着する照準カーソル
 *   glitch()       画面全体のグリッチ
 */
import { $$, clamp, lerp, reducedMotion, finePointer } from './util.js';

/* ------------------------------ reveal ------------------------------ */
export function initReveal(root = document) {
  const targets = $$('[data-reveal]:not(.is-lit)', root);
  if (!targets.length) return;
  if (!('IntersectionObserver' in window)) {
    targets.forEach((node) => node.classList.add('is-lit'));
    return;
  }
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add('is-lit');
      observer.unobserve(entry.target);
    }
  }, { threshold: 0.08 });
  targets.forEach((node) => observer.observe(node));
}

/* ------------------------------ scramble ------------------------------ */
const SCRAMBLE_GLYPHS = '01<>/\\[]{}#$%&*+=?ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿ';
const running = new WeakMap();

/**
 * 左から順に本来の文字へ確定していく。
 * 読み上げソフトには途中経過ではなく完成形だけが伝わるよう aria-label を付ける。
 */
export function scramble(node, { text, duration = 700 } = {}) {
  const finalText = text ?? node.textContent;
  if (running.has(node)) cancelAnimationFrame(running.get(node));

  if (reducedMotion() || !finalText) {
    node.textContent = finalText;
    return Promise.resolve();
  }

  const chars = Array.from(finalText);
  const hadLabel = node.hasAttribute('aria-label');
  if (!hadLabel) node.setAttribute('aria-label', finalText);
  node.classList.add('is-scrambling');

  return new Promise((resolve) => {
    const start = performance.now();
    const frame = (now) => {
      const progress = clamp((now - start) / duration, 0, 1);
      const settled = Math.floor(progress * chars.length);
      let output = '';
      for (let i = 0; i < chars.length; i++) {
        const ch = chars[i];
        if (i < settled || /\s/.test(ch)) output += ch;
        else output += SCRAMBLE_GLYPHS[Math.floor(Math.random() * SCRAMBLE_GLYPHS.length)];
      }
      node.textContent = output;
      if (progress < 1) {
        running.set(node, requestAnimationFrame(frame));
      } else {
        node.textContent = finalText;
        node.classList.remove('is-scrambling');
        if (!hadLabel) node.removeAttribute('aria-label');
        running.delete(node);
        resolve();
      }
    };
    running.set(node, requestAnimationFrame(frame));
  });
}

/** data-scramble の付いた見出しを、画面に入ったときに1回だけ動かす */
export function initScramble(root = document) {
  const targets = $$('[data-scramble]', root);
  if (!targets.length || reducedMotion() || !('IntersectionObserver' in window)) return;
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      observer.unobserve(entry.target);
      scramble(entry.target, { duration: 650 });
    }
  }, { threshold: 0.4 });
  targets.forEach((node) => observer.observe(node));
}

/* ------------------------------ tilt + spotlight ------------------------------ */
const TILT_SELECTOR = '.work-card, [data-tilt]';
const MAX_TILT = 5;

export function initTilt() {
  if (!finePointer() || reducedMotion()) return;
  let current = null;

  const reset = (card) => {
    card.style.removeProperty('--rx');
    card.style.removeProperty('--ry');
  };

  document.addEventListener('pointermove', (event) => {
    const card = event.target instanceof Element ? event.target.closest(TILT_SELECTOR) : null;
    if (current && current !== card) reset(current);
    current = card;
    if (!card) return;
    const rect = card.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const px = clamp(x / rect.width, 0, 1) - 0.5;
    const py = clamp(y / rect.height, 0, 1) - 0.5;
    // data-tilt="12" のように書くと、その要素だけ傾きの最大角度を変えられる
    const max = Number(card.dataset.tilt) || MAX_TILT;
    card.style.setProperty('--mx', `${x}px`);
    card.style.setProperty('--my', `${y}px`);
    card.style.setProperty('--ry', `${(px * max * 2).toFixed(2)}deg`);
    card.style.setProperty('--rx', `${(-py * max * 2).toFixed(2)}deg`);
  }, { passive: true });

  document.addEventListener('pointerleave', () => {
    if (current) reset(current);
    current = null;
  });
}

/* ------------------------------ reticle ------------------------------ */
const LOCK_SELECTOR = 'a[href], button, summary, select, input, textarea, [role="button"], [role="tab"], [role="option"], [data-lock]';
const IDLE_SIZE = 26;
const LOCK_PADDING = 6;

export function initReticle() {
  if (!finePointer() || reducedMotion()) return;

  const reticle = document.createElement('div');
  reticle.className = 'reticle';
  reticle.setAttribute('aria-hidden', 'true');
  reticle.append(...Array.from({ length: 4 }, () => document.createElement('i')));
  document.body.append(reticle);

  const pointer = { x: -200, y: -200 };
  const now = { x: -200, y: -200, w: IDLE_SIZE, h: IDLE_SIZE };
  const goal = { ...now };
  let target = null;
  let raf = 0;

  const measure = () => {
    if (target && target.isConnected) {
      const rect = target.getBoundingClientRect();
      const tooBig = rect.width > window.innerWidth * 0.8 || rect.height > window.innerHeight * 0.6;
      if (rect.width > 0 && !tooBig) {
        goal.x = rect.left - LOCK_PADDING;
        goal.y = rect.top - LOCK_PADDING;
        goal.w = rect.width + LOCK_PADDING * 2;
        goal.h = rect.height + LOCK_PADDING * 2;
        reticle.classList.add('is-locked');
        return;
      }
    }
    goal.x = pointer.x - IDLE_SIZE / 2;
    goal.y = pointer.y - IDLE_SIZE / 2;
    goal.w = IDLE_SIZE;
    goal.h = IDLE_SIZE;
    reticle.classList.remove('is-locked');
  };

  const tick = () => {
    const ease = 0.3;
    now.x = lerp(now.x, goal.x, ease);
    now.y = lerp(now.y, goal.y, ease);
    now.w = lerp(now.w, goal.w, ease);
    now.h = lerp(now.h, goal.h, ease);
    reticle.style.setProperty('--x', `${now.x.toFixed(1)}px`);
    reticle.style.setProperty('--y', `${now.y.toFixed(1)}px`);
    reticle.style.setProperty('--w', `${now.w.toFixed(1)}px`);
    reticle.style.setProperty('--h', `${now.h.toFixed(1)}px`);
    const settled = Math.abs(now.x - goal.x) + Math.abs(now.y - goal.y) + Math.abs(now.w - goal.w) + Math.abs(now.h - goal.h) < 0.6;
    raf = settled ? 0 : requestAnimationFrame(tick);
  };
  const wake = () => { if (!raf) raf = requestAnimationFrame(tick); };

  document.addEventListener('pointermove', (event) => {
    if (event.pointerType === 'touch') return;
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    target = event.target instanceof Element ? event.target.closest(LOCK_SELECTOR) : null;
    reticle.classList.add('is-on');
    measure();
    wake();
  }, { passive: true });

  // スクロールで要素が動いたら、ポインタの真下にあるものを取り直す
  window.addEventListener('scroll', () => {
    if (pointer.x < 0) return;
    const under = document.elementFromPoint(pointer.x, pointer.y);
    target = under ? under.closest(LOCK_SELECTOR) : null;
    measure();
    wake();
  }, { passive: true });

  document.addEventListener('pointerleave', () => reticle.classList.remove('is-on'));
  document.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'touch') reticle.classList.remove('is-on');
  }, { passive: true });
}

/* ------------------------------ glitch ------------------------------ */
export function glitch() {
  if (reducedMotion()) return;
  const root = document.documentElement;
  root.classList.remove('glitch');
  void root.offsetWidth; // アニメーションをやり直すための再計算
  root.classList.add('glitch');
  setTimeout(() => root.classList.remove('glitch'), 750);
}
