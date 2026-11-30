/* /terminal/ — ページ全体がターミナル */
import { $ } from '../lib/util.js';
import { Terminal } from '../lib/terminal.js';
import { unlock } from '../lib/game.js';

export default function initTerminalPage() {
  const mount = $('#terminal-mount');
  if (!mount) return;
  const terminal = new Terminal({
    mode: 'page',
    onClose: () => { location.href = '/'; }
  });
  mount.replaceChildren(terminal.root);
  terminal.focus();
  unlock('operator');
}
