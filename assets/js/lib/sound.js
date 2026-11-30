/*
 * sound.js — 効果音（初期状態はオフ）
 * 音声ファイルは使わず、Web Audio でその場で合成します。
 */
import { store } from './util.js';

let context = null;
let enabled = store.get('sound', false) === true;

/* [周波数Hz, 開始秒, 長さ秒] の並び */
const PRESETS = {
  key: { wave: 'square', gain: 0.018, notes: [[1400, 0, 0.012]] },
  enter: { wave: 'square', gain: 0.03, notes: [[660, 0, 0.04], [880, 0.04, 0.05]] },
  open: { wave: 'triangle', gain: 0.05, notes: [[440, 0, 0.05], [660, 0.05, 0.07]] },
  close: { wave: 'triangle', gain: 0.05, notes: [[660, 0, 0.05], [440, 0.05, 0.07]] },
  error: { wave: 'sawtooth', gain: 0.035, notes: [[180, 0, 0.09], [140, 0.09, 0.14]] },
  unlock: { wave: 'square', gain: 0.04, notes: [[523, 0, 0.07], [659, 0.07, 0.07], [784, 0.14, 0.07], [1047, 0.21, 0.16]] },
  glitch: { wave: 'sawtooth', gain: 0.04, notes: [[90, 0, 0.06], [1300, 0.06, 0.03], [70, 0.09, 0.1], [900, 0.19, 0.04]] }
};

function getContext() {
  if (!context) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return null;
    context = new AudioContextClass();
  }
  if (context.state === 'suspended') context.resume().catch(() => {});
  return context;
}

export const sound = {
  get enabled() { return enabled; },

  set(value) {
    enabled = !!value;
    store.set('sound', enabled);
    if (enabled) this.play('open');
    document.dispatchEvent(new CustomEvent('shoji:sound', { detail: enabled }));
    return enabled;
  },

  toggle() { return this.set(!enabled); },

  play(name) {
    if (!enabled) return;
    const preset = PRESETS[name];
    const audio = preset && getContext();
    if (!audio) return;
    const start = audio.currentTime;
    for (const [frequency, offset, length] of preset.notes) {
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();
      oscillator.type = preset.wave;
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(preset.gain, start + offset);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + offset + length);
      oscillator.connect(gain).connect(audio.destination);
      oscillator.start(start + offset);
      oscillator.stop(start + offset + length + 0.02);
    }
  }
};
