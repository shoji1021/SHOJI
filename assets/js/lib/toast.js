/* toast.js — 画面の隅に出る短い通知 */
import { el } from './util.js';

let host = null;

function ensureHost() {
  if (!host) {
    host = el('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' });
    document.body.append(host);
  }
  return host;
}

/**
 * @param {{title: string, body?: string, kind?: 'info'|'warn', duration?: number}} options
 */
export function toast({ title, body = '', kind = 'info', duration = 4800 }) {
  const node = el('div', { class: `toast toast--${kind}` },
    el('p', { class: 'toast__title', text: title }),
    body ? el('p', { class: 'toast__body', text: body }) : null
  );
  ensureHost().append(node);

  const close = () => {
    if (!node.isConnected) return;
    node.classList.add('toast--out');
    setTimeout(() => node.remove(), 260);
  };
  node.addEventListener('click', close);
  setTimeout(close, duration);
  return close;
}
