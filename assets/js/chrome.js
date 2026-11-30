/*
 * chrome.js — 全ページ共通の枠（ヘッダー・フッター・起動シーケンス）
 *
 * 各ページの HTML には <site-header></site-header> と <site-footer></site-footer> を置くだけで、
 * ここで中身が描画されます。メニューの項目を変えたいときは下の PAGES を編集してください。
 *
 * 最初の描画に間に合わせるため <head> で通常スクリプトとして読み込みます。
 */
(function () {
  'use strict';

  var doc = document;
  var root = doc.documentElement;
  root.classList.add('js');

  /* ---- サイト内のページ一覧（ヘッダー・メニュー・ターミナル・コマンドパレットが参照） ---- */
  var PAGES = [
    { id: 'home',     href: '/',          label: 'home',     perm: 'drwxr-xr-x', desc: 'プロフィールと今日の一言', nav: false },
    { id: 'about',    href: '/about/',    label: 'about',    perm: 'drwxr-xr-x', desc: 'プロフィール・所属・IDカード' },
    { id: 'works',    href: '/works/',    label: 'works',    perm: 'drwxr-xr-x', desc: '作ったもの' },
    { id: 'item',     href: '/item/',     label: 'item',     perm: 'drwxr-xr-x', desc: '使っている言語とツール' },
    { id: 'stats',    href: '/stats/',    label: 'stats',    perm: 'drwxr-xr-x', desc: 'GitHub のライブ統計' },
    { id: 'lab',      href: '/lab/',      label: 'lab',      perm: 'drwxr-xr-x', desc: 'ブラウザで動く小道具' },
    { id: 'ctf',      href: '/ctf/',      label: 'ctf',      perm: 'drwx--x--x', desc: '隠しフラグ探し' },
    { id: 'contact',  href: '/contact/',  label: 'contact',  perm: '-rw-r--r--', desc: 'お仕事のご依頼' },
    { id: 'terminal', href: '/terminal/', label: 'terminal', perm: '-rwxr-xr-x', desc: 'このサイトをコマンドで操作', nav: false },
    { id: 'privacy',  href: '/privacy/',  label: 'privacy',  perm: '-rw-r--r--', desc: '個人情報の取り扱い', nav: false },
    { id: 'colophon', href: '/colophon/', label: 'colophon', perm: '-rw-r--r--', desc: 'このサイトの仕組み', nav: false }
  ];

  var BOOT_LINES = [
    'SHOJI-OS 2.0  (shoji.pages.dev)',
    '[  OK  ] matrix.rain を読み込みました',
    '[  OK  ] /home/shoji/profile をマウント',
    '[  OK  ] /home/shoji/works をマウント',
    '[  OK  ] 通信路を確立 (TLS)',
    '[  OK  ] ターミナルを起動  ( ` キーで開く )',
    'login: guest'
  ];

  /* ---- 保存領域（localStorage が使えない環境でも落ちないようにする） ---- */
  var store = {
    get: function (key, fallback) {
      try {
        var raw = localStorage.getItem('shoji:' + key);
        return raw === null ? fallback : JSON.parse(raw);
      } catch (e) { return fallback; }
    },
    set: function (key, value) {
      try { localStorage.setItem('shoji:' + key, JSON.stringify(value)); } catch (e) { /* 保存できなくても続行 */ }
    },
    remove: function (key) {
      try { localStorage.removeItem('shoji:' + key); } catch (e) { /* 同上 */ }
    }
  };

  /* ---- テーマと背景の設定は最初の描画より前に反映する ---- */
  var theme = store.get('theme', 'neon');
  if (theme && theme !== 'neon') root.dataset.theme = theme;
  if (store.get('rain', 'on') === 'off') root.classList.add('rain-off');

  function pageIdFromPath() {
    var first = location.pathname.split('/').filter(Boolean)[0];
    return first ? first.replace(/\.html$/, '') : 'home';
  }

  var SHOJI = window.SHOJI = {
    config: window.SHOJI_CONFIG || {},
    pages: PAGES,
    store: store,
    pageId: pageIdFromPath(),
    queued: [],
    emit: function (name, detail) {
      doc.dispatchEvent(new CustomEvent('shoji:' + name, { detail: detail }));
    },
    on: function (name, handler) {
      doc.addEventListener('shoji:' + name, function (e) { handler(e.detail); });
    },
    /* main.js の読み込み前に押されたボタンは覚えておき、準備ができたら実行する */
    request: function (action) {
      if (SHOJI.ready) SHOJI.emit('action', action); else SHOJI.queued.push(action);
    },
    ready: false
  };

  function promptPath(id) {
    if (id === 'home') return '~';
    var known = PAGES.some(function (p) { return p.id === id; });
    return known ? '~/' + id : '~/?';
  }
  SHOJI.promptPath = promptPath;

  function isMac() {
    return /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');
  }

  /* ---- 起動シーケンス（セッションで最初の1回だけ） ---- */
  function shouldBoot() {
    if (doc.body && doc.body.hasAttribute('data-no-boot')) return false;
    if (doc.prerendering) return false;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
    try {
      if (sessionStorage.getItem('shoji:booted')) return false;
      sessionStorage.setItem('shoji:booted', '1');
    } catch (e) { return false; }
    return true;
  }

  function runBoot() {
    var overlay = doc.createElement('div');
    overlay.className = 'boot';
    overlay.setAttribute('aria-hidden', 'true');
    var log = doc.createElement('pre');
    log.className = 'boot__log';
    var skip = doc.createElement('p');
    skip.className = 'boot__skip';
    skip.textContent = 'クリックまたはキー入力でスキップ';
    overlay.append(log, skip);
    doc.body.prepend(overlay);
    root.classList.add('booting');

    var index = 0;
    var timer = 0;
    var finished = false;

    function finish() {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      doc.removeEventListener('keydown', finish, true);
      overlay.removeEventListener('pointerdown', finish);
      overlay.classList.add('boot--out');
      root.classList.remove('booting');
      setTimeout(function () {
        overlay.remove();
        SHOJI.booted = true;
        SHOJI.emit('booted');
      }, 420);
    }

    function next() {
      if (index >= BOOT_LINES.length) { timer = setTimeout(finish, 260); return; }
      var line = doc.createElement('span');
      line.className = 'boot__line';
      line.textContent = BOOT_LINES[index] + '\n';
      log.appendChild(line);
      index++;
      timer = setTimeout(next, index === 1 ? 240 : 120 + Math.random() * 80);
    }

    doc.addEventListener('keydown', finish, true);
    overlay.addEventListener('pointerdown', finish);
    next();
  }

  /* ---- ヘッダー ---- */
  function headerHtml(pageId) {
    var links = PAGES.filter(function (p) { return p.nav !== false; }).map(function (p) {
      var current = p.id === pageId ? ' aria-current="page"' : '';
      return '<li><a href="' + p.href + '"' + current + '>' + p.label + '</a></li>';
    }).join('');

    var menu = PAGES.map(function (p) {
      var current = p.id === pageId ? ' aria-current="page"' : '';
      return '<li><a href="' + p.href + '"' + current + '>' +
        '<span class="site-menu__perm" aria-hidden="true">' + p.perm + '</span>' +
        '<span class="site-menu__name">' + p.label + '</span>' +
        '<span class="site-menu__desc">' + p.desc + '</span></a></li>';
    }).join('');

    var paletteKeys = isMac() ? '<kbd>⌘</kbd><kbd>K</kbd>' : '<kbd>Ctrl</kbd><kbd>K</kbd>';

    return '' +
      '<a class="skip-link" href="#main">本文へスキップ</a>' +
      '<i class="vt-scan" aria-hidden="true"></i>' +
      '<div class="site-header__inner">' +
        '<a class="prompt" href="/" aria-label="@SHØJI ホームへ戻る">' +
          '<span class="prompt__host">guest@shoji</span><span class="prompt__sep">:</span>' +
          '<span class="prompt__path">' + promptPath(pageId) + '</span><span class="prompt__sym">$</span>' +
          '<span class="prompt__caret" aria-hidden="true"></span>' +
        '</a>' +
        '<nav class="site-nav" aria-label="メインメニュー"><ul>' + links + '</ul></nav>' +
        '<div class="site-tools">' +
          '<button type="button" class="tool-btn" data-action="terminal" aria-label="ターミナルを開く" title="ターミナル（ ` キー）">&gt;_</button>' +
          '<button type="button" class="tool-btn tool-btn--keys" data-action="palette" aria-label="コマンドパレットを開く" title="コマンドパレット">' + paletteKeys + '</button>' +
          '<button type="button" class="tool-btn tool-btn--menu" data-action="menu" aria-expanded="false" aria-controls="site-menu">menu</button>' +
        '</div>' +
      '</div>' +
      '<nav class="site-menu" id="site-menu" aria-label="全ページ" hidden><ul>' + menu + '</ul></nav>';
  }

  class SiteHeader extends HTMLElement {
    connectedCallback() {
      if (this.dataset.ready) return;
      this.dataset.ready = '1';

      if (doc.body && doc.body.dataset.page) SHOJI.pageId = doc.body.dataset.page;
      if (window.SHOJI_RAIN) window.SHOJI_RAIN.mount();
      if (shouldBoot()) runBoot(); else SHOJI.booted = true;

      this.classList.add('site-header');
      this.setAttribute('role', 'banner');
      this.innerHTML = headerHtml(SHOJI.pageId);

      var self = this;
      var menu = this.querySelector('.site-menu');
      var menuBtn = this.querySelector('[data-action="menu"]');

      function setMenu(open) {
        menu.hidden = !open;
        menuBtn.setAttribute('aria-expanded', String(open));
        menuBtn.textContent = open ? 'close' : 'menu';
        self.classList.toggle('site-header--open', open);
      }

      this.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-action]');
        if (!btn) return;
        var action = btn.dataset.action;
        if (action === 'menu') { setMenu(menu.hidden); return; }
        setMenu(false);
        SHOJI.request(action);
      });
      doc.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && !menu.hidden) { setMenu(false); menuBtn.focus(); }
      });
      doc.addEventListener('click', function (e) {
        if (!menu.hidden && !self.contains(e.target)) setMenu(false);
      });
    }
  }

  /* ---- フッター ---- */
  class SiteFooter extends HTMLElement {
    connectedCallback() {
      if (this.dataset.ready) return;
      this.dataset.ready = '1';
      var links = SHOJI.config.links || {};
      var year = new Date().getFullYear();
      this.classList.add('site-footer');
      this.setAttribute('role', 'contentinfo');
      this.innerHTML = '' +
        '<ul class="site-footer__links">' +
          '<li><a href="' + (links.github || '#') + '" rel="noopener me">GitHub</a></li>' +
          '<li><a href="' + (links.x || '#') + '" rel="noopener me">X</a></li>' +
          '<li><a href="' + (links.instagram || '#') + '" rel="noopener me">Instagram</a></li>' +
          '<li><a href="' + (links.follow || '#') + '" rel="noopener">Follow Page</a></li>' +
        '</ul>' +
        '<ul class="site-footer__links site-footer__links--sub">' +
          '<li><a href="/privacy/">個人情報の取り扱い</a></li>' +
          '<li><a href="/colophon/">このサイトについて</a></li>' +
          '<li><a href="/v1/">旧バージョン (v1)</a></li>' +
        '</ul>' +
        '<p class="site-footer__copy">&copy; ' + year + ' SHØJI</p>';
    }
  }

  customElements.define('site-header', SiteHeader);
  customElements.define('site-footer', SiteFooter);
})();
