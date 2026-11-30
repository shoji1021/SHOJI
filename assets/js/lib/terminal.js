/*
 * terminal.js — サイトをコマンドで操作するターミナル
 *
 * 中のファイルシステムは見学用の作り物ですが、中身はサイトの実データです。
 *   about.txt / works/*.txt   … トップページと /works/ の HTML から読み取ったもの
 *   curl -I <パス>            … このサイトへ実際にリクエストして応答ヘッダーを表示
 *   whoami -a                 … 訪問者自身の接続情報（Cloudflare の /cdn-cgi/trace）
 */
import { el, SHOJI, config, sha256Hex, unmask, timeAgo, fetchWithTimeout } from './util.js';
import { getWorks, getProfile } from './sitedata.js';
import { getEvents } from './github.js';
import * as game from './game.js';
import { sound } from './sound.js';
import { glitch } from './fx.js';
import { setRain, isRainOn } from './statusline.js';

const USER = 'guest';
const HOST = 'shoji';
const HOME = ['home', USER];
const HISTORY_KEY = 'shoji:term-history';
const startedAt = Date.now();

/* sudo のパスワード（CTF: Privilege）。答えそのものは置かず、ハッシュで照合する。 */
const SUDO_HASHES = new Set([
  'd8472e7f4f470b142075ada25acd85415ae9c7dfab273b21c696461e12b772d8',
  'd4c69a8b18bc53ffd71d560c3142587cb71e3ee9c9752a879b1e63a89bd0c11e',
  'f4ab3dae84c3ff953c3492d1b308a5a31eee9e31fcaad628b01695cb7f929da7',
  '37290d74ac4d186e3a8e5785d259d2ec04fac91ae28092e7620ec8bc99e830aa',
  'bb782cf87667ea09544c7c1326097a648d9ba469aeaeefdb2cfb71e2e0ea76c8'
]);
const SECRET_FILE = [9, 19, 19, 23, 23, 36, 23, 105, 111, 55, 2, 46, 107, 19, 41, 44, 108, 47, 58, 44, 63, 61, 104, 40, 2, 44, 111, 80, 46, 38];

const LOGO = [
  String.raw` ____   _   _   ___       _  ___ `,
  String.raw`/ ___| | | | | / _ \     | ||_ _|`,
  String.raw`\___ \ | |_| || | | | _  | | | | `,
  String.raw` ___) ||  _  || |_| || |_| | | | `,
  String.raw`|____/ |_| |_| \___/  \___/ |___|`
];

const motd = (mode) => [
  'SHOJI-OS 2.0  —  このサイトをコマンドで歩けます。',
  mode === 'overlay'
    ? 'help で一覧、Tab で補完、↑↓ で履歴。exit か Esc で閉じます。'
    : 'help で一覧、Tab で補完、↑↓ で履歴。exit でホームへ戻ります。'
].join('\n');

const README = [
  '# README',
  '',
  'ここは見学用のシェルです。壊れるものは何もないので自由に触ってください。',
  '',
  '  ls -a        隠しファイルも表示',
  '  cat <file>   ファイルを読む',
  '  open <name>  ページや作品を開く  例: open works',
  '  flags        CTF の進み具合'
].join('\n');

const BASH_HISTORY = [
  'ls -la',
  'cat about.txt',
  'sudo cat .flag',
  '# ↑ パスワードを「好物」にするのは今日でやめる',
  'history -c'
].join('\n');

/* ------------------------------ 仮想ファイルシステム ------------------------------ */
const dir = (children, extra = {}) => ({ type: 'dir', children, mode: 'drwxr-xr-x', owner: USER, ...extra });
const file = (content, extra = {}) => ({ type: 'file', content, mode: '-rw-r--r--', owner: USER, ...extra });

function buildFs({ works, facts }) {
  const links = config.links || {};
  const about = facts.length
    ? facts.map((fact) => `${fact.key}: ${fact.value}`).join('\n')
    : 'プロフィールを読み込めませんでした。open about でページを開いてください。';

  const workFiles = {};
  for (const work of works) {
    workFiles[`${work.id}.txt`] = file([
      work.title,
      '',
      work.desc,
      '',
      `tags: ${work.tags.join(', ')}`,
      ...work.links.map((link) => `${link.label}: ${link.href}`)
    ].join('\n'));
  }

  return dir({
    home: dir({
      [USER]: dir({
        'README.md': file(README),
        'about.txt': file(about),
        'contact.txt': file('お仕事のご依頼はフォームから受け付けています。\n\n  open contact\n\n本名とメールアドレスの記入が必要です。'),
        'links.txt': file(Object.entries(links).map(([name, href]) => `${name.padEnd(10)} ${href}`).join('\n')),
        works: dir(workFiles),
        '.bash_history': file(BASH_HISTORY),
        '.flag': file(() => unmask(SECRET_FILE), { mode: '-r--------', owner: 'root', locked: true })
      })
    }, { owner: 'root' }),
    etc: dir({
      motd: file(motd('overlay')),
      hostname: file(HOST),
      passwd: file('root:x:0:0:root:/root:/bin/sh\nshoji:x:1000:1000:SHOJI:/home/shoji:/bin/sh\nguest:x:1001:1001:guest:/home/guest:/bin/sh'),
      shadow: file('', { mode: '-r--------', owner: 'root', locked: true })
    }, { owner: 'root' }),
    root: dir({}, { mode: 'drwx------', owner: 'root', locked: true })
  }, { owner: 'root' });
}

/* ------------------------------ 入力の分解 ------------------------------ */
export function tokenize(line) {
  const tokens = [];
  const pattern = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let match;
  while ((match = pattern.exec(line))) tokens.push(match[1] ?? match[2] ?? match[3]);
  return tokens;
}

function loadHistory() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(HISTORY_KEY) || '[]');
    return Array.isArray(saved) ? saved.slice(-100) : [];
  } catch (e) { return []; }
}

let instanceCount = 0;

export class Terminal {
  /**
   * @param {{mode?: 'overlay'|'page', onClose?: () => void}} options
   */
  constructor({ mode = 'overlay', onClose } = {}) {
    this.mode = mode;
    this.onClose = onClose || (() => {});
    this.cwd = [...HOME];
    this.history = loadHistory();
    this.historyIndex = this.history.length;
    this.draft = '';
    this.asking = null;
    this.busy = false;
    this.fs = buildFs({ works: [], facts: [] });
    this.works = [];

    const id = `term-input-${++instanceCount}`;
    this.output = el('div', { class: 'term__out', role: 'log', 'aria-live': 'polite', 'aria-label': 'ターミナルの出力' });
    this.ps1 = el('label', { class: 'term__ps1', for: id });
    this.input = el('input', {
      class: 'term__input', id, type: 'text', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off',
      spellcheck: 'false', enterkeyhint: 'send', 'aria-label': 'コマンド入力'
    });
    this.form = el('form', { class: 'term__entry', novalidate: true }, this.ps1, this.input);
    this.screen = el('div', { class: 'term__screen' }, this.output, this.form);
    this.title = el('span', { class: 'term__bar-title' });
    this.root = el('section', { class: `term term--${mode}`, 'aria-label': 'ターミナル' },
      el('div', { class: 'term__bar' },
        this.title,
        mode === 'overlay'
          ? el('button', { class: 'btn btn--small', type: 'button', onclick: () => this.onClose() }, '閉じる')
          : null),
      this.screen);

    this.form.addEventListener('submit', (event) => { event.preventDefault(); this.submit(); });
    this.input.addEventListener('keydown', (event) => this.onKey(event));
    this.screen.addEventListener('click', () => {
      // 出力を範囲選択している最中はフォーカスを奪わない
      if (window.getSelection().isCollapsed) this.input.focus({ preventScroll: true });
    });

    this.renderPrompt();
    this.print(motd(mode), 'dim');
    this.print('');
    this.ready = this.loadSiteData();
  }

  async loadSiteData() {
    const [works, facts] = await Promise.allSettled([getWorks(), getProfile()]);
    this.works = works.status === 'fulfilled' ? works.value : [];
    this.fs = buildFs({ works: this.works, facts: facts.status === 'fulfilled' ? facts.value : [] });
  }

  focus() { this.input.focus({ preventScroll: true }); }

  /* ---------- 表示 ---------- */
  pathLabel(parts = this.cwd) {
    const inHome = HOME.every((segment, index) => parts[index] === segment);
    return inHome ? ['~', ...parts.slice(HOME.length)].join('/') : `/${parts.join('/')}`;
  }

  renderPrompt() {
    const path = this.pathLabel();
    if (this.asking) {
      this.ps1.textContent = this.asking.prompt;
    } else {
      this.ps1.replaceChildren(`${USER}@${HOST}:`, el('b', { text: path }), '$');
    }
    this.title.textContent = `${USER}@${HOST}: ${path}`;
  }

  print(text = '', kind = '') {
    for (const line of String(text).split('\n')) {
      this.output.append(el('div', { class: kind ? `term__line term__line--${kind}` : 'term__line', text: line }));
    }
    this.scroll();
  }

  printNode(...nodes) {
    this.output.append(el('div', { class: 'term__line' }, ...nodes));
    this.scroll();
  }

  link(text, href) {
    const external = /^https?:/.test(href);
    return el('a', external ? { href, target: '_blank', rel: 'noopener' } : { href }, text);
  }

  scroll() { this.screen.scrollTop = this.screen.scrollHeight; }

  clear() { this.output.replaceChildren(); }

  /** 1行入力を求める（sudo のパスワードなど） */
  ask(prompt, { secret = false } = {}) {
    return new Promise((resolve) => {
      this.asking = { prompt, resolve, secret };
      this.input.type = secret ? 'password' : 'text';
      this.renderPrompt();
      this.focus();
    });
  }

  /* ---------- 入力 ---------- */
  onKey(event) {
    if (event.isComposing) return;
    const { key } = event;

    if (key === 'Escape') {
      // 画面上から降りてくる版だけ Esc で閉じる（ページ版で閉じるとホームへ飛んでしまうため）
      if (this.mode === 'overlay') { event.preventDefault(); this.onClose(); }
      return;
    }
    // 何も入力していない状態の ` は「閉じる」
    if (key === '`' && this.mode === 'overlay' && !this.input.value && !this.asking) {
      event.preventDefault(); this.onClose(); return;
    }
    if (event.ctrlKey && key.toLowerCase() === 'l') { event.preventDefault(); this.clear(); return; }
    if (event.ctrlKey && key.toLowerCase() === 'c') {
      event.preventDefault();
      if (this.asking) { const pending = this.asking; this.endAsk(); pending.resolve(null); this.print('^C'); return; }
      this.echo(`${this.input.value}^C`);
      this.input.value = '';
      return;
    }
    if (this.asking) return;

    if (key === 'ArrowUp') {
      event.preventDefault();
      if (this.historyIndex === this.history.length) this.draft = this.input.value;
      if (this.historyIndex > 0) this.input.value = this.history[--this.historyIndex];
    } else if (key === 'ArrowDown') {
      event.preventDefault();
      if (this.historyIndex < this.history.length) {
        this.historyIndex++;
        this.input.value = this.historyIndex === this.history.length ? this.draft : this.history[this.historyIndex];
      }
    } else if (key === 'Tab') {
      event.preventDefault();
      this.complete();
    } else if (key.length === 1) {
      sound.play('key');
    }
  }

  endAsk() {
    this.asking = null;
    this.input.type = 'text';
    this.input.value = '';
    this.renderPrompt();
  }

  echo(line) {
    this.printNode(el('span', { class: 'term__ps1' }, `${USER}@${HOST}:`, el('b', { text: this.pathLabel() }), '$'), ` ${line}`);
  }

  async submit() {
    const value = this.input.value;

    if (this.asking) {
      const pending = this.asking;
      this.print(pending.prompt);
      this.endAsk();
      pending.resolve(value);
      return;
    }
    if (this.busy) return;

    this.input.value = '';
    this.echo(value);
    const line = value.trim();
    if (!line) return;

    if (this.history[this.history.length - 1] !== line) this.history.push(line);
    this.history = this.history.slice(-100);
    this.historyIndex = this.history.length;
    try { sessionStorage.setItem(HISTORY_KEY, JSON.stringify(this.history)); } catch (e) { /* 履歴を保存できなくても続行 */ }

    this.busy = true;
    try {
      await this.ready;
      await this.run(line);
    } catch (error) {
      this.print(`内部エラー: ${error.message}`, 'err');
    } finally {
      this.busy = false;
      this.renderPrompt();
      this.scroll();
    }
  }

  async run(line, { asRoot = false } = {}) {
    if (/[|<>]|&&|;/.test(line)) {
      this.print('shoji-sh: パイプ・リダイレクト・連結には対応していません。コマンドは1つずつどうぞ。', 'err');
      sound.play('error');
      return;
    }
    const [name, ...args] = tokenize(line);
    const command = COMMANDS[name] || COMMANDS[ALIASES[name]];
    if (!command) {
      this.print(`shoji-sh: ${name}: command not found`, 'err');
      if (TOOL_NAMES.has(name)) this.print('（ここは見学用のシェルなので入っていません）', 'dim');
      else this.print('help で使えるコマンドの一覧を表示します。', 'dim');
      sound.play('error');
      return;
    }
    sound.play('enter');
    await command.run.call(this, args, { asRoot });
  }

  /* ---------- ファイルシステム ---------- */
  resolve(path = '') {
    let parts;
    let rest = path;
    if (path.startsWith('/')) parts = [];
    else if (path === '~' || path.startsWith('~/')) { parts = [...HOME]; rest = path.slice(1); }
    else parts = [...this.cwd];
    for (const segment of rest.split('/')) {
      if (!segment || segment === '.') continue;
      if (segment === '..') parts.pop(); else parts.push(segment);
    }
    return parts;
  }

  nodeAt(parts) {
    let node = this.fs;
    for (const segment of parts) {
      if (!node || node.type !== 'dir') return null;
      node = node.children[segment];
    }
    return node || null;
  }

  /* ---------- Tab 補完 ---------- */
  complete() {
    const value = this.input.value;
    const tokens = value.split(/\s+/);
    const last = tokens[tokens.length - 1];
    let candidates;

    if (tokens.length === 1) {
      candidates = Object.keys(COMMANDS).filter((name) => !COMMANDS[name].hidden);
    } else {
      const command = ALIASES[tokens[0]] || tokens[0];
      if (command === 'open') candidates = [...SHOJI.pages.map((page) => page.label), ...this.works.map((work) => work.id)];
      else if (command === 'theme') candidates = game.THEMES.map((theme) => theme.id);
      else if (command === 'man') candidates = Object.keys(COMMANDS).filter((name) => !COMMANDS[name].hidden);
      else if (command === 'rain' || command === 'sound') candidates = ['on', 'off'];
      else if (command === 'curl') candidates = ['-I', ...SHOJI.pages.map((page) => page.href)];
      else if (command === 'submit') candidates = ['SHOJI{'];
      else candidates = null;
    }

    if (candidates === null) {
      // パスの補完
      const slash = last.lastIndexOf('/');
      const base = slash === -1 ? '' : last.slice(0, slash + 1);
      const partial = slash === -1 ? last : last.slice(slash + 1);
      const node = this.nodeAt(this.resolve(base || '.'));
      if (!node || node.type !== 'dir' || (node.locked)) return;
      candidates = Object.entries(node.children)
        .filter(([name]) => name.startsWith(partial) && (partial.startsWith('.') || !name.startsWith('.')))
        .map(([name, child]) => base + name + (child.type === 'dir' ? '/' : ''));
      this.applyCompletion(tokens, last, candidates, true);
      return;
    }
    this.applyCompletion(tokens, last, candidates.filter((item) => item.startsWith(last)), false);
  }

  applyCompletion(tokens, last, matches, isPath) {
    if (!matches.length) return;
    if (matches.length === 1) {
      tokens[tokens.length - 1] = matches[0];
      this.input.value = tokens.join(' ') + (isPath && matches[0].endsWith('/') ? '' : ' ');
      return;
    }
    // 共通する先頭部分まで補完し、候補を並べる
    let prefix = matches[0];
    for (const match of matches) {
      while (!match.startsWith(prefix)) prefix = prefix.slice(0, -1);
    }
    if (prefix.length > last.length) {
      tokens[tokens.length - 1] = prefix;
      this.input.value = tokens.join(' ');
    }
    this.echo(this.input.value);
    this.print(matches.join('  '), 'dim');
  }
}

/* ------------------------------ コマンド ------------------------------ */
const TOOL_NAMES = new Set(['nmap', 'ssh', 'nc', 'ping', 'hydra', 'sqlmap', 'msfconsole', 'john', 'hashcat', 'gobuster', 'wireshark', 'python', 'python3', 'node', 'git', 'apt', 'vim', 'vi', 'nano', 'emacs', 'wget']);
const ALIASES = { ll: 'ls', dir: 'ls', cls: 'clear', quit: 'exit', '?': 'help', matrix: 'rain', trace: 'whoami', hire: 'contact', skills: 'about' };

const stars = (count) => '★'.repeat(count) + '☆'.repeat(3 - count);

const COMMANDS = {
  help: {
    desc: '使えるコマンドの一覧',
    run() {
      this.print('使えるコマンド（Tab で補完、↑↓ で履歴、Ctrl+L で消去）', 'head');
      this.print([
        '',
        '  移動・閲覧   ls  cd  pwd  cat  open',
        '  このサイト   about  works  contact  links  github  whoami  neofetch',
        '  CTF          flags  submit  achievements  curl',
        '  設定         theme  rain  sound  screensaver',
        '  その他       help  man  history  clear  date  echo  reboot  exit',
        '',
        '  man <コマンド> で使い方を表示します。'
      ].join('\n'));
    }
  },

  man: {
    desc: 'コマンドの使い方を表示',
    usage: 'man <コマンド>',
    run(args) {
      const name = ALIASES[args[0]] || args[0];
      const command = COMMANDS[name];
      if (!command) { this.print(args[0] ? `man: ${args[0]} の説明はありません` : '使い方: man <コマンド>', 'err'); return; }
      this.print(`${name} — ${command.desc}`, 'head');
      if (command.usage) this.print(`  ${command.usage}`);
    }
  },

  ls: {
    desc: 'ファイルの一覧',
    usage: 'ls [-a] [-l] [パス]',
    run(args, { asRoot }) {
      const flags = args.filter((arg) => arg.startsWith('-')).join('');
      const target = args.find((arg) => !arg.startsWith('-')) || '.';
      const node = this.nodeAt(this.resolve(target));
      if (!node) { this.print(`ls: ${target}: そのようなファイルやディレクトリはありません`, 'err'); return; }
      if (node.locked && !asRoot) { this.print(`ls: ${target}: 許可がありません`, 'err'); return; }
      const entries = node.type === 'dir'
        ? Object.entries(node.children).filter(([name]) => flags.includes('a') || !name.startsWith('.'))
        : [[target.split('/').pop(), node]];
      if (!entries.length) return;

      if (flags.includes('l')) {
        for (const [name, child] of entries) {
          const size = child.type === 'file' && typeof child.content === 'string' ? child.content.length : 4096;
          this.print(`${child.mode}  ${child.owner.padEnd(6)} ${String(size).padStart(5)}  ${name}${child.type === 'dir' ? '/' : ''}`);
        }
      } else {
        this.print(entries.map(([name, child]) => name + (child.type === 'dir' ? '/' : '')).join('   '));
      }
    }
  },

  cd: {
    desc: 'ディレクトリを移動',
    usage: 'cd [パス]   （引数なしでホームへ）',
    run(args, { asRoot }) {
      const target = args[0] || '~';
      const parts = this.resolve(target);
      const node = this.nodeAt(parts);
      if (!node) {
        this.print(`cd: ${target}: そのようなディレクトリはありません`, 'err');
        const page = SHOJI.pages.find((item) => item.label === target.replace(/\/$/, ''));
        if (page) this.print(`ページを開くなら: open ${page.label}`, 'dim');
        return;
      }
      if (node.type !== 'dir') { this.print(`cd: ${target}: ディレクトリではありません`, 'err'); return; }
      if (node.locked && !asRoot) { this.print(`cd: ${target}: 許可がありません`, 'err'); return; }
      this.cwd = parts;
    }
  },

  pwd: { desc: '今いる場所を表示', run() { this.print(`/${this.cwd.join('/')}`); } },

  cat: {
    desc: 'ファイルを読む',
    usage: 'cat <ファイル>...',
    run(args, { asRoot }) {
      if (!args.length) { this.print('使い方: cat <ファイル>', 'err'); return; }
      for (const target of args) {
        const node = this.nodeAt(this.resolve(target));
        if (!node) { this.print(`cat: ${target}: そのようなファイルはありません`, 'err'); continue; }
        if (node.type === 'dir') { this.print(`cat: ${target}: ディレクトリです`, 'err'); continue; }
        if (node.locked && !asRoot) { this.print(`cat: ${target}: 許可がありません`, 'err'); sound.play('error'); continue; }
        this.print(typeof node.content === 'function' ? node.content() : node.content);
      }
    }
  },

  open: {
    desc: 'ページや作品を開く',
    usage: 'open <ページ名 | 作品名>   例: open works / open rubytech',
    run(args) {
      const name = (args[0] || '').replace(/^\/|\/$/g, '').toLowerCase();
      if (!name) { this.print(`使い方: open <名前>\n  ページ: ${SHOJI.pages.map((page) => page.label).join('  ')}`, 'err'); return; }
      const page = SHOJI.pages.find((item) => item.label === name || item.id === name);
      if (page) { this.print(`${page.href} を開きます…`, 'ok'); location.href = page.href; return; }
      const work = this.works.find((item) => item.id === name || item.title.toLowerCase() === name);
      if (work && work.links[0]) {
        this.printNode('新しいタブで開きます: ', this.link(work.links[0].href, work.links[0].href));
        window.open(work.links[0].href, '_blank', 'noopener');
        return;
      }
      this.print(`open: ${args[0]}: 見つかりません`, 'err');
    }
  },

  about: { desc: 'プロフィールを表示', run(args, ctx) { return COMMANDS.cat.run.call(this, ['~/about.txt'], ctx); } },

  works: {
    desc: '作品の一覧',
    run() {
      if (!this.works.length) { this.print('作品の一覧を読み込めませんでした。open works でページを開いてください。', 'err'); return; }
      const width = Math.max(...this.works.map((work) => work.id.length));
      for (const work of this.works) this.print(`  ${work.id.padEnd(width)}  ${work.title} — ${work.tags.join(', ')}`);
      this.print('\n詳しくは cat ~/works/<名前>.txt、開くには open <名前>', 'dim');
    }
  },

  contact: {
    desc: 'お仕事のご依頼について',
    run(args, ctx) {
      COMMANDS.cat.run.call(this, ['~/contact.txt'], ctx);
      this.printNode(this.link('依頼フォームを開く', '/contact/'));
    }
  },

  links: {
    desc: 'SNS などのリンク',
    run() {
      for (const [name, href] of Object.entries(config.links || {})) this.printNode(`${name.padEnd(10)} `, this.link(href, href));
    }
  },

  github: {
    desc: 'GitHub の最近の活動',
    async run() {
      try {
        const { data, stale } = await getEvents();
        if (!data.length) { this.print('公開されている最近の活動はありません。'); return; }
        for (const event of data.slice(0, 8)) {
          this.print(`  ${timeAgo(event.at).padEnd(8)} ${event.verb.padEnd(13)} ${event.repo} ${event.detail}`.trimEnd());
        }
        if (stale) this.print('（最新の取得に失敗したため、保存済みの結果を表示しています）', 'dim');
      } catch (error) {
        this.print(`github: ${error.message}`, 'err');
      }
    }
  },

  whoami: {
    desc: '自分が誰かを表示（-a で接続情報も）',
    usage: 'whoami [-a]',
    async run(args, { asRoot }) {
      this.print(asRoot ? 'root' : USER);
      if (!args.includes('-a')) return;
      try {
        const response = await fetchWithTimeout('/cdn-cgi/trace', {}, 6000);
        const text = await response.text();
        if (!response.ok || !/^ip=/m.test(text)) throw new Error('trace unavailable');
        const info = Object.fromEntries(text.trim().split('\n').map((row) => row.split('=')));
        this.print([
          '',
          'あなたのブラウザからこのサイトへの接続（表示するだけで、保存や送信はしません）',
          `  ip        ${info.ip}`,
          `  location  ${info.loc}  (経由: ${info.colo})`,
          `  protocol  ${info.http}  ${info.tls}`,
          `  key exch  ${info.kex || '-'}`
        ].join('\n'));
      } catch (error) {
        this.print('接続情報はこの環境では取得できません（Cloudflare 上で公開されているときだけ使えます）。', 'dim');
      }
    }
  },

  id: { desc: 'ユーザー ID を表示', hidden: true, run(args, { asRoot }) { this.print(asRoot ? 'uid=0(root) gid=0(root) groups=0(root)' : 'uid=1001(guest) gid=1001(guest) groups=1001(guest)'); } },
  hostname: { desc: 'ホスト名を表示', hidden: true, run() { this.print(HOST); } },
  uname: { desc: 'システム情報', hidden: true, run(args) { this.print(args.includes('-a') ? `SHOJI-OS ${HOST} 2.0 static-html x86_64 Browser` : 'SHOJI-OS'); } },

  neofetch: {
    desc: 'システム情報をロゴ付きで表示',
    run() {
      const theme = game.THEMES.find((item) => item.id === game.currentTheme());
      const minutes = Math.max(1, Math.round((Date.now() - startedAt) / 60000));
      const info = [
        `${USER}@${HOST}`,
        '-----------',
        'OS: SHOJI-OS 2.0',
        `Host: ${location.host}`,
        'Shell: shoji-sh',
        `Theme: ${theme ? theme.name : 'NEON'}`,
        `Flags: ${game.flagCount()}/${game.FLAGS.length}`,
        `Resolution: ${window.innerWidth}x${window.innerHeight}`,
        `Uptime: ${minutes} min`
      ];
      const narrow = this.screen.clientWidth < 620;
      if (narrow) {
        this.print(LOGO.join('\n'), 'ok');
        this.print(info.join('\n'));
        return;
      }
      for (let i = 0; i < Math.max(LOGO.length, info.length); i++) {
        this.printNode(el('span', { class: 'term__line--ok', text: (LOGO[i] || '').padEnd(36) }), info[i] || '');
      }
    }
  },

  flags: {
    desc: 'CTF の進み具合（--hint でヒントも表示）',
    usage: 'flags [--hint]',
    run(args) {
      const count = game.flagCount();
      this.print(`FLAGS ${count}/${game.FLAGS.length}   SCORE ${game.score()}/${game.maxScore()}`, 'head');
      for (const flag of game.FLAGS) {
        const done = game.hasFlag(flag.id);
        this.print(`  [${done ? 'x' : ' '}] ${stars(flag.stars)}  ${flag.name}`, done ? 'ok' : '');
        if (!done && args.includes('--hint')) this.print(`        ${flag.hint}`, 'dim');
      }
      this.print('\n見つけたら submit SHOJI{...} で提出。', 'dim');
    }
  },

  submit: {
    desc: 'フラグを提出',
    usage: 'submit SHOJI{...}',
    async run(args) {
      if (!args[0]) { this.print('使い方: submit SHOJI{...}', 'err'); return; }
      const result = await game.submitFlag(args.join(' '));
      if (!result.ok) {
        this.print(result.reason === 'format' ? 'フラグは SHOJI{...} の形です。' : '違います。', 'err');
        sound.play('error');
        return;
      }
      this.print(result.already ? `${result.flag.name} は獲得済みです。` : `正解。${result.flag.name} を獲得しました。 (${game.flagCount()}/${game.FLAGS.length})`, 'ok');
    }
  },

  achievements: {
    desc: '実績の一覧',
    run() {
      for (const item of game.ACHIEVEMENTS) {
        const done = game.hasAchievement(item.id);
        this.print(`  [${done ? 'x' : ' '}] ${item.name.padEnd(14)} ${done ? item.desc : '???'}`, done ? 'ok' : 'dim');
      }
    }
  },

  curl: {
    desc: 'このサイトへリクエストを送る（-I で応答ヘッダーだけ表示）',
    usage: 'curl [-I] <パス>   例: curl -I /ctf/',
    async run(args) {
      const headOnly = args.some((arg) => /^-[Ii]$/.test(arg) || arg === '--head');
      const target = args.find((arg) => !arg.startsWith('-'));
      if (!target) { this.print('使い方: curl [-I] <パス>', 'err'); return; }
      let url;
      try { url = new URL(target, location.origin); } catch (error) { this.print(`curl: ${target}: URL を解釈できません`, 'err'); return; }
      if (url.origin !== location.origin) {
        this.print('curl: このシェルから外のサイトへは出られません。このサイトのパスを指定してください。', 'err');
        return;
      }
      try {
        const response = await fetchWithTimeout(url.pathname + url.search, { method: headOnly ? 'HEAD' : 'GET', cache: 'no-store' }, 8000);
        if (headOnly) {
          this.print(`HTTP ${response.status} ${response.statusText}`.trim(), response.ok ? 'ok' : 'err');
          const headers = Array.from(response.headers.entries()).sort(([a], [b]) => a.localeCompare(b));
          for (const [name, value] of headers) this.print(`${name}: ${value}`);
        } else {
          const body = await response.text();
          const lines = body.split('\n');
          this.print(lines.slice(0, 30).join('\n').slice(0, 2400));
          if (lines.length > 30) this.print(`… (残り ${lines.length - 30} 行)`, 'dim');
        }
      } catch (error) {
        this.print(`curl: ${url.pathname}: 取得できませんでした`, 'err');
      }
    }
  },

  theme: {
    desc: 'テーマを切り替える（フラグの獲得数で解放）',
    usage: 'theme [neon | amber | ice | crimson]',
    run(args) {
      const id = args[0];
      if (!id) {
        for (const theme of game.THEMES) {
          const open = game.isThemeUnlocked(theme.id);
          const mark = game.currentTheme() === theme.id ? '*' : ' ';
          this.print(` ${mark} ${theme.id.padEnd(8)} ${open ? theme.desc : `ロック中（フラグ ${theme.need} 個で解放）`}`, open ? '' : 'dim');
        }
        return;
      }
      const theme = game.THEMES.find((item) => item.id === id);
      if (!theme) { this.print(`theme: ${id}: そのテーマはありません`, 'err'); return; }
      if (!game.isThemeUnlocked(id)) { this.print(`theme: ${theme.name} はロック中です（フラグ ${theme.need} 個で解放、現在 ${game.flagCount()} 個）`, 'err'); return; }
      game.applyTheme(id);
      this.print(`テーマを ${theme.name} にしました。`, 'ok');
    }
  },

  rain: {
    desc: '背景の雨のアニメーションを切り替える',
    usage: 'rain [on | off]',
    run(args) {
      const next = args[0] ? args[0] === 'on' : !isRainOn();
      setRain(next);
      this.print(`rain: ${next ? 'on' : 'off'}`, 'ok');
    }
  },

  sound: {
    desc: '効果音を切り替える',
    usage: 'sound [on | off]',
    run(args) {
      const next = args[0] ? args[0] === 'on' : !sound.enabled;
      sound.set(next);
      this.print(`sound: ${next ? 'on' : 'off'}`, 'ok');
    }
  },

  screensaver: {
    desc: '雨を眺める',
    run() {
      this.onClose();
      SHOJI.emit('action', 'screensaver');
    }
  },

  sudo: {
    desc: '管理者としてコマンドを実行',
    usage: 'sudo <コマンド>',
    async run(args) {
      game.unlock('sudoer');
      if (!args.length) { this.print('使い方: sudo <コマンド>', 'err'); return; }
      for (let attempt = 0; attempt < 3; attempt++) {
        const password = await this.ask(`[sudo] ${USER} のパスワード:`, { secret: true });
        if (password === null) return;
        const hash = await sha256Hex(password.trim().toLowerCase());
        if (SUDO_HASHES.has(hash)) {
          await this.run(args.join(' '), { asRoot: true });
          return;
        }
        sound.play('error');
        this.print('残念、もう一度。', 'err');
      }
      this.print('sudo: パスワードを 3 回間違えました', 'err');
    }
  },

  su: { desc: 'ユーザーを切り替える', hidden: true, run() { this.print('su: 認証に失敗しました', 'err'); } },

  rm: {
    desc: 'ファイルを削除',
    hidden: true,
    run(args) {
      if (args.some((arg) => /^-.*r/.test(arg))) { glitch(); sound.play('glitch'); }
      this.print('rm: 読み取り専用のファイルシステムです（消せません。ご安心ください）', 'err');
    }
  },

  history: {
    desc: 'コマンドの履歴',
    run() { this.history.forEach((line, index) => this.print(`${String(index + 1).padStart(4)}  ${line}`)); }
  },

  clear: { desc: '画面を消去', run() { this.clear(); } },
  date: { desc: '日時を表示', run() { this.print(new Date().toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', dateStyle: 'full', timeStyle: 'long' })); } },
  echo: { desc: '文字列を表示', usage: 'echo <文字列>', run(args) { this.print(args.join(' ')); } },

  reboot: {
    desc: '起動シーケンスからやり直す',
    run() {
      try { sessionStorage.removeItem('shoji:booted'); } catch (e) { /* 再起動の演出が出ないだけ */ }
      location.reload();
    }
  },

  exit: { desc: 'ターミナルを閉じる', run() { this.onClose(); } }
};

/* ------------------------------ 画面上から降りてくるターミナル ------------------------------ */
let overlay = null;
let overlayTerminal = null;
let lastFocus = null;

export function isTerminalOpen() {
  return Boolean(overlay && overlay.classList.contains('is-open'));
}

export function closeTerminal() {
  if (!isTerminalOpen()) return;
  overlay.classList.remove('is-open');
  overlay.setAttribute('aria-hidden', 'true');
  overlay.inert = true;
  sound.play('close');
  if (lastFocus && lastFocus.isConnected) lastFocus.focus({ preventScroll: true });
}

export function toggleTerminal() {
  if (isTerminalOpen()) { closeTerminal(); return; }
  if (!overlay) {
    overlayTerminal = new Terminal({ mode: 'overlay', onClose: closeTerminal });
    overlay = el('div', { class: 'term-overlay', 'aria-hidden': 'true' }, overlayTerminal.root);
    overlay.inert = true;
    document.body.append(overlay);
    void overlay.offsetHeight; // 初回も降りてくる動きを見せる
  }
  lastFocus = document.activeElement;
  overlay.inert = false;
  overlay.classList.add('is-open');
  overlay.setAttribute('aria-hidden', 'false');
  overlayTerminal.focus();
  sound.play('open');
  game.unlock('operator');
}
