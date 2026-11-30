/* v1（旧バージョン）のスクリプト。元の index.html に直接書かれていたものを、内容はそのままファイルに分けています。 */
// --- 既存のGAS API連携 ---
const GAS_API_URL = "https://script.google.com/macros/s/AKfycbwLgkz0OQvW5yMJ2loqVfHsxwBLAAD6_pH_HGROmXOLY_WcCo2Tt7rCmDu-0tNj7P0YOA/exec";

async function fetchTodaysWord() {
  const displayElement = document.getElementById('todays-word-text');
  try {
    const response = await fetch(GAS_API_URL);
    const data = await response.json();
    if (data.text) {
      displayElement.textContent = data.text;
    } else {
      displayElement.textContent = "No Message";
    }
  } catch (error) {
    console.error("Error fetching data:", error);
    displayElement.textContent = "Data Error";
  }
}

// --- 追加: マトリックス背景アニメーション ---
function initMatrix() {
  const canvas = document.getElementById('matrix');
  const ctx = canvas.getContext('2d');

  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;

  // 降らせる文字（01のバイナリやカタカナなどを混ぜるとよりそれっぽくなります）
  const letters = '01ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const fontSize = 16;
  const columns = canvas.width / fontSize;
  const drops = [];

  for (let x = 0; x < columns; x++) {
    drops[x] = 1;
  }

  function draw() {
    // 少しずつ暗く塗りつぶすことで軌跡を残す
    ctx.fillStyle = 'rgba(16, 16, 16, 0.05)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = '#39ff14'; // ネオングリーン
    ctx.font = fontSize + 'px monospace';

    for (let i = 0; i < drops.length; i++) {
      const text = letters.charAt(Math.floor(Math.random() * letters.length));
      ctx.fillText(text, i * fontSize, drops[i] * fontSize);

      if (drops[i] * fontSize > canvas.height && Math.random() > 0.975) {
        drops[i] = 0;
      }
      drops[i]++;
    }
  }
  setInterval(draw, 33);

  // ウィンドウサイズ変更時にキャンバスサイズを再設定
  window.addEventListener('resize', () => {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
  });
}

// --- 追加: スクロールフェードイン (Intersection Observer) ---
function initScrollAnimation() {
  const observer = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        entry.target.classList.add('is-visible');
        // 一度表示されたら監視を解除したい場合は以下のコメントアウトを外す
        // observer.unobserve(entry.target);
      }
    });
  }, {
    threshold: 0.1 // 要素が10%見えたら発火
  });

  document.querySelectorAll('.fade-in').forEach(el => {
    observer.observe(el);
  });
}

// ページ読み込み時に全て実行
window.addEventListener('DOMContentLoaded', () => {
  fetchTodaysWord();
  initMatrix();
  initScrollAnimation();
});

