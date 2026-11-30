/*
 * password.js — パスワードの強さの目安を出す（LAB の「パスワード診断」で使用）
 * DOM に触らない純粋な関数。入力はどこにも送らず、その場で計算するだけです。
 *
 * 考え方: 使われている文字の種類 × 長さから総当たりに必要な回数を見積もり、
 * 「よくあるパスワード」「連続・繰り返し・キーボードの並び」などの推測されやすい特徴があれば割り引きます。
 */

/* 流出データで常に上位に出てくるパスワード（代表的なものだけ） */
const COMMON = new Set([
  '123456', '123456789', '12345678', '12345', '1234567', '1234567890', '111111', '123123', '000000', '654321',
  'password', 'password1', 'passw0rd', 'p@ssw0rd', 'qwerty', 'qwerty123', 'qwertyuiop', 'abc123', '1q2w3e4r', '1qaz2wsx',
  'iloveyou', 'admin', 'administrator', 'root', 'toor', 'letmein', 'welcome', 'monkey', 'dragon', 'login',
  'master', 'princess', 'sunshine', 'football', 'baseball', 'superman', 'pokemon', 'starwars', 'trustno1', 'zaq12wsx',
  'asdfghjkl', 'zxcvbnm', 'guest', 'test', 'test123', 'changeme', 'default', 'secret', 'hello', 'kali'
]);

const KEYBOARD_ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm', '1234567890'];

export const LEVELS = ['とても弱い', '弱い', 'まあまあ', '強い', 'とても強い'];

function poolSize(password) {
  let size = 0;
  if (/[a-z]/.test(password)) size += 26;
  if (/[A-Z]/.test(password)) size += 26;
  if (/[0-9]/.test(password)) size += 10;
  if (/[^a-zA-Z0-9\u0080-￿]/.test(password)) size += 33;
  if (/[\u0080-￿]/.test(password)) size += 100;
  return size;
}

/** 連続（abc, 321）・同じ文字の繰り返し（aaa）・キーボードの並び（qwer）で「読める」文字数を数える */
function predictableChars(password) {
  const chars = Array.from(password.toLowerCase());
  let wasted = 0;

  // 3 文字以上続く、同じ文字 / 昇順 / 降順
  let run = 1;
  let lastStep = null;
  for (let i = 1; i <= chars.length; i++) {
    const step = i < chars.length ? chars[i].codePointAt(0) - chars[i - 1].codePointAt(0) : null;
    if (step !== null && [0, 1, -1].includes(step) && (lastStep === null || step === lastStep)) {
      run++;
      lastStep = step;
    } else {
      if (run >= 3) wasted += run - 1;
      run = step !== null && [0, 1, -1].includes(step) ? 2 : 1;
      lastStep = run === 2 ? step : null;
    }
  }

  // キーボードの横の並びが 4 文字以上
  const lower = chars.join('');
  for (const row of KEYBOARD_ROWS) {
    for (const line of [row, Array.from(row).reverse().join('')]) {
      for (let length = line.length; length >= 4; length--) {
        let found = false;
        for (let start = 0; start + length <= line.length; start++) {
          if (lower.includes(line.slice(start, start + length))) { wasted += length - 1; found = true; break; }
        }
        if (found) break;
      }
    }
  }
  return Math.min(wasted, Math.max(0, chars.length - 1));
}

/** 秒数を「3時間」「200年」のような表記にする */
export function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds > 3.15e7 * 1e12) return '1兆年以上';
  if (seconds < 1) return '一瞬';
  const units = [
    [3.15e7 * 1e8, '億年'], [3.15e7 * 1e4, '万年'], [3.15e7, '年'], [86400 * 30, 'か月'],
    [86400, '日'], [3600, '時間'], [60, '分'], [1, '秒']
  ];
  for (const [size, label] of units) {
    if (seconds >= size) return `約${Math.round(seconds / size).toLocaleString('ja-JP')}${label}`;
  }
  return '一瞬';
}

/**
 * @returns {{score: number, label: string, entropy: number, length: number, online: string, offline: string, findings: string[]}}
 */
export function analyzePassword(password) {
  const value = String(password);
  const length = Array.from(value).length;
  const findings = [];

  if (!length) {
    return { score: 0, label: LEVELS[0], entropy: 0, length: 0, online: '-', offline: '-', findings };
  }

  const pool = poolSize(value);
  const wasted = predictableChars(value);
  let entropy = Math.max(1, length - wasted) * Math.log2(Math.max(pool, 2));

  const lower = value.toLowerCase();
  if (COMMON.has(lower)) {
    entropy = Math.min(entropy, 6);
    findings.push('よく使われるパスワードの一覧に載っています。最初に試される部類です。');
  }
  if (length < 8) findings.push('8 文字未満です。長さがいちばん効きます。');
  else if (length < 12) findings.push('12 文字以上にすると、総当たりが現実的でなくなります。');
  if (wasted > 0) findings.push('連続した文字・同じ文字の繰り返し・キーボードの並びが含まれています。推測の手がかりになります。');
  if (/^\d+$/.test(value)) findings.push('数字だけです。誕生日や電話番号は真っ先に試されます。');
  else if (/^[a-zA-Z]+$/.test(value)) findings.push('英字だけです。数字や記号を混ぜると候補が増えます。');
  if (/(19|20)\d{2}/.test(value)) findings.push('西暦のような 4 桁が含まれています。生年などは推測されやすい情報です。');
  if (!findings.length) findings.push('目立った弱点は見つかりませんでした。あとは、ほかのサービスと使い回さないことです。');

  const guesses = Math.pow(2, entropy) / 2;
  const score = entropy < 28 ? 0 : entropy < 40 ? 1 : entropy < 60 ? 2 : entropy < 80 ? 3 : 4;

  return {
    score,
    label: LEVELS[score],
    entropy: Math.round(entropy),
    length,
    // 1 秒に 10 回まで試せるログイン画面への攻撃と、流出したハッシュを 1 秒に 100 億回試す攻撃
    online: formatDuration(guesses / 10),
    offline: formatDuration(guesses / 1e10),
    findings
  };
}
