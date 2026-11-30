/* LAB — ブラウザの中だけで動く小道具 */
import { $, $$, el, debounce, copyText, fetchWithTimeout } from '../lib/util.js';
import { convert } from '../lib/codec.js';
import { analyzePassword } from '../lib/password.js';
import { decodeJwt } from '../lib/jwt.js';
import { unlock } from '../lib/game.js';
import { toast } from '../lib/toast.js';

const used = () => unlock('tinkerer');

function showError(node, message) {
  node.textContent = message || '';
  node.hidden = !message;
}

/* ------------------------------ タブ ------------------------------ */
function initTabs() {
  const tabs = $$('[role="tab"]');
  if (!tabs.length) return;

  const select = (tab, { focus = false, updateHash = true } = {}) => {
    for (const other of tabs) {
      const active = other === tab;
      other.setAttribute('aria-selected', String(active));
      other.tabIndex = active ? 0 : -1;
      document.getElementById(other.getAttribute('aria-controls')).hidden = !active;
    }
    if (focus) tab.focus();
    if (updateHash) history.replaceState(null, '', `#${tab.id.replace('tab-', '')}`);
  };

  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => select(tab));
    tab.addEventListener('keydown', (event) => {
      const move = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      let next = null;
      if (move) next = tabs[(index + move + tabs.length) % tabs.length];
      else if (event.key === 'Home') next = tabs[0];
      else if (event.key === 'End') next = tabs[tabs.length - 1];
      if (!next) return;
      event.preventDefault();
      select(next, { focus: true });
    });
  });

  // /lab/#jwt のようなリンクで、その道具を開いた状態にする
  const fromHash = () => {
    const tab = document.getElementById(`tab-${location.hash.slice(1)}`);
    if (tab) select(tab, { updateHash: false });
  };
  window.addEventListener('hashchange', fromHash);
  fromHash();
}

/* ------------------------------ 変換 ------------------------------ */
function initCodec() {
  const input = $('#codec-input');
  const output = $('#codec-output');
  const type = $('#codec-type');
  const error = $('#codec-error');

  const run = (direction) => {
    try {
      output.value = convert(type.value, direction, input.value);
      showError(error, '');
      used();
    } catch (problem) {
      output.value = '';
      showError(error, problem.message);
    }
  };
  $('#codec-encode').addEventListener('click', () => run('encode'));
  $('#codec-decode').addEventListener('click', () => run('decode'));
  $('#codec-swap').addEventListener('click', () => {
    if (!output.value) return;
    input.value = output.value;
    output.value = '';
    showError(error, '');
    input.focus();
  });
}

/* ------------------------------ ハッシュ ------------------------------ */
function initHash() {
  const input = $('#hash-input');
  const cells = $$('[data-hash]');
  let ticket = 0;

  const update = async () => {
    const current = ++ticket;
    const text = input.value;
    if (!text) { cells.forEach((cell) => { cell.textContent = '-'; }); return; }
    const bytes = new TextEncoder().encode(text);
    const results = await Promise.all(cells.map((cell) => crypto.subtle.digest(cell.dataset.hash, bytes)));
    if (current !== ticket) return; // 計算中に入力が変わっていたら捨てる
    results.forEach((digest, index) => {
      cells[index].textContent = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
    });
    used();
  };
  input.addEventListener('input', debounce(update, 120));
}

/* ------------------------------ パスワード診断 ------------------------------ */
function initPassword() {
  const input = $('#password-input');
  const toggle = $('#password-toggle');
  const result = $('#password-result');

  const update = () => {
    const analysis = analyzePassword(input.value);
    const empty = !input.value;
    result.dataset.score = empty ? '' : String(analysis.score);
    $('#password-label').textContent = empty ? '入力すると診断します' : analysis.label;
    $('#password-length').textContent = empty ? '-' : `${analysis.length} 文字`;
    $('#password-entropy').textContent = empty ? '-' : `約 ${analysis.entropy} ビット`;
    $('#password-online').textContent = analysis.online;
    $('#password-offline').textContent = analysis.offline;
    $('#password-findings').replaceChildren(...analysis.findings.map((text) => el('li', { text })));
    if (!empty) used();
  };

  input.addEventListener('input', update);
  toggle.addEventListener('click', () => {
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    toggle.textContent = show ? '隠す' : '表示する';
    toggle.setAttribute('aria-pressed', String(show));
  });
}

/* ------------------------------ JWT ------------------------------ */
function sampleJwt() {
  const encode = (value) => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(value))))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const now = Math.floor(Date.now() / 1000);
  return [
    encode({ alg: 'HS256', typ: 'JWT' }),
    encode({ sub: 'guest', name: 'guest@shoji', role: 'visitor', iat: now - 600, exp: now + 3000 }),
    'c2FtcGxlLXNpZ25hdHVyZS1ub3QtcmVhbA'
  ].join('.');
}

function initJwt() {
  const input = $('#jwt-input');
  const error = $('#jwt-error');
  const result = $('#jwt-result');
  const times = $('#jwt-times');

  const update = () => {
    times.replaceChildren();
    if (!input.value.trim()) { result.hidden = true; showError(error, ''); return; }
    try {
      const jwt = decodeJwt(input.value);
      $('#jwt-header').textContent = JSON.stringify(jwt.header, null, 2);
      $('#jwt-payload').textContent = JSON.stringify(jwt.payload, null, 2);
      result.hidden = false;
      showError(error, '');
      for (const time of jwt.times) {
        times.append(el('li', { text: `${time.label}: ${time.date.toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' })}（日本時間）` }));
      }
      if (jwt.expired !== null) times.append(el('li', { text: jwt.expired ? 'このトークンは期限切れです。' : 'このトークンは有効期限内です。' }));
      if (String(jwt.header.alg).toLowerCase() === 'none') times.append(el('li', { text: 'alg が none です。署名がないので、中身を誰でも書き換えられます。' }));
      used();
    } catch (problem) {
      result.hidden = true;
      showError(error, problem.message);
    }
  };

  input.addEventListener('input', debounce(update, 120));
  $('#jwt-sample').addEventListener('click', () => { input.value = sampleJwt(); update(); });
}

/* ------------------------------ ブラウザ情報 ------------------------------ */
function webglRenderer() {
  try {
    const gl = document.createElement('canvas').getContext('webgl');
    if (!gl) return null;
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    return String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  } catch (error) {
    return null;
  }
}

async function initBrowserInfo() {
  const list = $('#browser-info');
  const row = (label, value) => {
    const cell = el('dd', { text: value === null || value === undefined || value === '' ? '取得できません' : String(value) });
    list.append(el('div', {}, el('dt', { text: label }), cell));
    return cell;
  };
  const connection = navigator.connection || {};

  row('ブラウザ (User-Agent)', navigator.userAgent);
  row('言語の設定', (navigator.languages || [navigator.language]).join(', '));
  row('タイムゾーン', Intl.DateTimeFormat().resolvedOptions().timeZone);
  row('画面', `${screen.width}×${screen.height}（ウィンドウ ${window.innerWidth}×${window.innerHeight}、ピクセル比 ${window.devicePixelRatio}）`);
  row('CPU のコア数', navigator.hardwareConcurrency);
  row('メモリの目安', navigator.deviceMemory ? `${navigator.deviceMemory} GB 以上` : null);
  row('タッチ操作', navigator.maxTouchPoints > 0 ? `対応（同時 ${navigator.maxTouchPoints} 点）` : '非対応');
  row('グラフィックス', webglRenderer());
  row('回線の目安', connection.effectiveType || null);
  row('直前に見ていたページ (Referer)', document.referrer || 'なし');
  row('Do Not Track', navigator.doNotTrack === '1' ? '有効' : '無効');

  const ip = row('IP アドレス', '確認中...');
  const place = row('接続元の国・経由した拠点', '確認中...');
  const protocol = row('通信方式', '確認中...');
  try {
    const response = await fetchWithTimeout('/cdn-cgi/trace', {}, 6000);
    const text = await response.text();
    if (!response.ok || !/^ip=/m.test(text)) throw new Error('trace unavailable');
    const info = Object.fromEntries(text.trim().split('\n').map((line) => line.split('=')));
    ip.textContent = info.ip;
    place.textContent = `${info.loc}（${info.colo}）`;
    protocol.textContent = `${info.http} / ${info.tls}`;
  } catch (error) {
    const message = 'この環境では取得できません（Cloudflare 上で公開されているときに表示されます）';
    ip.textContent = message;
    place.textContent = message;
    protocol.textContent = message;
  }
}

function initCopyButtons() {
  for (const button of $$('[data-copy]')) {
    button.addEventListener('click', async () => {
      const source = $(button.dataset.copy);
      const text = source ? (source.value ?? source.textContent) : '';
      if (!text) return;
      const ok = await copyText(text);
      toast({ title: ok ? 'コピーしました' : 'コピーできませんでした', body: ok ? '' : '結果の欄を選択して、手動でコピーしてください。', kind: ok ? 'info' : 'warn', duration: 2500 });
    });
  }
}

export default function initLab() {
  initTabs();
  initCodec();
  initHash();
  initPassword();
  initJwt();
  initBrowserInfo();
  initCopyButtons();
}
