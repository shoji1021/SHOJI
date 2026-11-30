/* ABOUT — IDカードの裏返し */
import { $ } from '../lib/util.js';
import { sound } from '../lib/sound.js';

export default function initAbout() {
  const card = $('#id-card');
  if (!card) return;
  card.addEventListener('click', () => {
    const flipped = card.getAttribute('aria-pressed') !== 'true';
    card.setAttribute('aria-pressed', String(flipped));
    card.setAttribute('aria-label', flipped ? 'IDカードを表に戻す' : 'IDカードを裏返す');
    sound.play(flipped ? 'open' : 'close');
  });
}
