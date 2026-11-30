/*
 * matrix.js — 背景のマトリックス・レイン
 *
 * ページ遷移の瞬間にも雨が途切れて見えないよう、最初の描画より前に動かしたいので
 * <head> で通常スクリプトとして読み込みます（モジュールにすると初回描画に間に合いません）。
 *
 * window.SHOJI_RAIN から操作できます:
 *   mount()            キャンバスを作って描画を始める
 *   setEnabled(bool)   アニメーションの ON / OFF
 *   say(text)          雨の中に文字列を縦に流す
 *   burst(x, y)        指定した位置の近くの列を降らせ直す
 */
(function () {
  'use strict';

  var FONT_SIZE = 16;
  var STEP_MS = 33;
  var FAST_FORWARD_STEPS = 70;
  var STATE_KEY = 'shoji:rain-state';
  var GLYPHS = '01ABCDEFGHIJKLMNOPQRSTUVWXYZ' +
    'ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜﾝ';

  var canvas = null;
  var ctx = null;
  var width = 0;
  var height = 0;
  var columns = 0;
  var drops = [];
  var messages = [];
  var pointer = { x: -9999, y: -9999, active: false };
  var enabled = true;
  var running = false;
  var rafId = 0;
  var lastStep = 0;
  var colors = { neon: '#39ff14', head: '#eaffea', fade: 'rgba(16, 16, 16, 0.05)' };

  function reducedMotion() {
    return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function readColors() {
    var style = getComputedStyle(document.documentElement);
    var neon = style.getPropertyValue('--neon').trim();
    var head = style.getPropertyValue('--rain-head').trim();
    if (neon) colors.neon = neon;
    if (head) colors.head = head;
  }

  function randomGlyph() {
    return GLYPHS.charAt(Math.floor(Math.random() * GLYPHS.length));
  }

  function resize() {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.font = FONT_SIZE + 'px monospace';
    ctx.textBaseline = 'top';

    var next = Math.ceil(width / FONT_SIZE);
    if (next !== columns) {
      var old = drops;
      drops = [];
      for (var i = 0; i < next; i++) {
        drops[i] = i < old.length ? old[i] : Math.floor(Math.random() * -40);
      }
      columns = next;
    }
  }

  function step() {
    ctx.fillStyle = colors.fade;
    ctx.fillRect(0, 0, width, height);

    for (var i = 0; i < columns; i++) {
      var x = i * FONT_SIZE;
      var y = drops[i] * FONT_SIZE;
      var near = pointer.active && Math.abs(x - pointer.x) < 96;

      if (y >= 0) {
        ctx.fillStyle = near ? colors.head : colors.neon;
        ctx.fillText(randomGlyph(), x, y);
      }

      if (y > height && Math.random() > 0.975) {
        drops[i] = 0;
      }
      // ポインタの近くの列は少し速く落ちる
      drops[i] += near && Math.random() > 0.5 ? 2 : 1;
    }

    drawMessages();
  }

  /* 雨の中を縦に流れるメッセージ。フェードに負けないよう毎フレーム描き直す。 */
  function drawMessages() {
    if (!messages.length) return;
    for (var m = messages.length - 1; m >= 0; m--) {
      var msg = messages[m];
      msg.age++;
      var shown = Math.min(msg.text.length, Math.floor(msg.age / 3));
      var x = msg.col * FONT_SIZE;
      for (var c = 0; c < shown; c++) {
        var y = (msg.row + c) * FONT_SIZE;
        ctx.fillStyle = 'rgb(16, 16, 16)';
        ctx.fillRect(x, y, FONT_SIZE, FONT_SIZE);
        ctx.fillStyle = colors.head;
        ctx.fillText(msg.text.charAt(c), x, y);
      }
      if (msg.age > msg.text.length * 3 + msg.hold) {
        messages.splice(m, 1);
      }
    }
  }

  function loop(now) {
    if (!running) return;
    rafId = requestAnimationFrame(loop);
    if (now - lastStep < STEP_MS) return;
    lastStep = now;
    step();
  }

  /* force: 雨をオフにしている人が「雨を眺める」を選んだときなど、設定に関係なく動かす */
  function start(force) {
    if (running || !canvas || document.hidden) return;
    if (!enabled && !force) return;
    running = true;
    lastStep = 0;
    rafId = requestAnimationFrame(loop);
  }

  function stop() {
    running = false;
    cancelAnimationFrame(rafId);
  }

  function saveState() {
    try {
      sessionStorage.setItem(STATE_KEY, JSON.stringify({ t: Date.now(), n: columns, d: drops }));
    } catch (e) { /* 保存できなくても動作に影響なし */ }
  }

  function restoreState() {
    try {
      var saved = JSON.parse(sessionStorage.getItem(STATE_KEY) || 'null');
      if (saved && Date.now() - saved.t < 4000 && saved.n === columns && Array.isArray(saved.d)) {
        drops = saved.d;
      }
    } catch (e) { /* 壊れた保存データは無視 */ }
  }

  function mount() {
    if (canvas || !document.body) return;
    canvas = document.createElement('canvas');
    canvas.id = 'matrix';
    canvas.setAttribute('aria-hidden', 'true');
    ctx = canvas.getContext('2d');
    if (!ctx) { canvas = null; return; }
    document.body.prepend(canvas);

    enabled = !document.documentElement.classList.contains('rain-off');
    readColors();
    resize();
    restoreState();
    // 尾を引いた状態から始める（真っ黒な画面から降り始めると遷移のたびに途切れて見える）
    for (var i = 0; i < FAST_FORWARD_STEPS; i++) step();

    if (enabled && !reducedMotion()) start();

    var resizeTimer = 0;
    window.addEventListener('resize', function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () {
        resize();
        if (!running) { for (var i = 0; i < FAST_FORWARD_STEPS; i++) step(); }
      }, 120);
    });
    window.addEventListener('pointermove', function (e) {
      if (e.pointerType === 'touch') return;
      pointer.x = e.clientX; pointer.y = e.clientY; pointer.active = true;
    }, { passive: true });
    document.addEventListener('pointerleave', function () { pointer.active = false; });
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) stop(); else if (enabled && !reducedMotion()) start();
    });
    window.addEventListener('pagehide', saveState);
  }

  function setEnabled(value) {
    enabled = !!value;
    document.documentElement.classList.toggle('rain-off', !enabled);
    if (enabled) start(); else stop();
  }

  function say(text, options) {
    if (!canvas) return;
    options = options || {};
    var chars = String(text);
    var rows = Math.floor(height / FONT_SIZE);
    var col = typeof options.col === 'number'
      ? options.col
      : Math.floor(columns * (0.2 + Math.random() * 0.6));
    var row = Math.max(1, Math.floor((rows - chars.length) / 2));
    messages.push({ text: chars, col: col, row: row, age: 0, hold: options.hold || 150 });
  }

  function burst(x, y) {
    if (!canvas) return;
    var center = Math.floor(x / FONT_SIZE);
    var row = Math.floor(y / FONT_SIZE);
    for (var i = Math.max(0, center - 6); i <= Math.min(columns - 1, center + 6); i++) {
      drops[i] = row - Math.abs(i - center);
    }
  }

  window.SHOJI_RAIN = {
    mount: mount,
    setEnabled: setEnabled,
    isEnabled: function () { return enabled; },
    isRunning: function () { return running; },
    start: start,
    stop: stop,
    say: say,
    burst: burst,
    refreshColors: readColors
  };
})();
