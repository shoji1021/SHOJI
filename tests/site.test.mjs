/*
 * サイト全体の整合性テスト（HTML を手で編集したときの見落としを防ぐ）
 *   - すべてのページに必要な meta があるか
 *   - CSP に反する書き方（HTML 内のスクリプト・スタイル）がないか
 *   - サイト内リンクの切れがないか
 *   - 隠しフラグが決めた場所にあり、game.js のハッシュと一致するか
 *
 * 実行: node --test（リポジトリの直下で）
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (file) => readFileSync(path.join(ROOT, file), 'utf8');
const sha256 = (text) => createHash('sha256').update(text, 'utf8').digest('hex');

function walk(dir, filter, found = []) {
  for (const entry of readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    if (entry.name.startsWith('.') && entry.name !== '.well-known') continue;
    if (entry.name === 'node_modules') continue;
    const relative = path.posix.join(dir, entry.name);
    if (entry.isDirectory()) walk(relative, filter, found);
    else if (filter(relative)) found.push(relative);
  }
  return found;
}

const htmlFiles = walk('', (file) => file.endsWith('.html')).filter((file) => !file.startsWith('google'));

// サイト共通の決まりの対象外にする、独立したページ。対象外にするのは次の 3 つだけ
//   - 共通の枠（共通のヘッダー・フッター・CSS・スクリプトと、その前提になる data-page・#main）を使うこと
//   - サイト内のリンクを / から始めること（相対パスで書いてよい）
//   - 検索結果に出さないページ（noindex）に、説明文と 1 つだけの h1 があること
// 言語・viewport・title、CSP に反する書き方、リンク切れ、sitemap.xml は、ほかのページと同じように調べる
const STANDALONE = [
  // 旧バージョンの保存版
  'v1/',
  // サイト本体とは別のデザイン（Tiny Tool Shop）で作ったページ。専用の styles.css と、_headers の専用の CSP（script-src 'none'）を持ち、
  // 共通のヘッダーやスクリプトは意図して使っていない
  'manual-handover/'
];
const isStandalone = (file) => STANDALONE.some((dir) => file.startsWith(dir));
const pages = htmlFiles.filter((file) => !isStandalone(file)); // サイト共通の決まりに従うページ
// 検索結果に出さないページか。本文に noindex という単語があるだけでは当てはまらないように、robots の meta で見分ける
const isNoindex = (file) => /<meta name="robots" content="[^"]*noindex/.test(read(file));
const jsFiles = walk('assets/js', (file) => file.endsWith('.js'));

describe('ページの基本', () => {
  test('調べる対象のページが見つかる', () => {
    for (const expected of ['index.html', '404.html', 'about/index.html', 'works/index.html', 'item/index.html', 'stats/index.html',
      'lab/index.html', 'ctf/index.html', 'contact/index.html', 'terminal/index.html', 'privacy/index.html', 'colophon/index.html', 'vault/index.html']) {
      assert.ok(pages.includes(expected), `${expected} がありません`);
    }
  });

  for (const file of htmlFiles) {
    test(`${file}: 言語・viewport・タイトル`, () => {
      const html = read(file);
      assert.match(html, /<html lang="ja">/, 'lang="ja"');
      assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1(\.0)?">/, 'viewport の meta（スマホで縮小表示にならないために必須）');
      assert.match(html, /<title>[^<]{3,}<\/title>/, 'title');
    });
  }

  for (const file of pages) {
    test(`${file}: 説明文・見出し・共通の枠`, () => {
      const html = read(file);
      assert.match(html, /<meta name="description" content="[^"]{10,}">/, 'description');
      assert.equal((html.match(/<h1[\s>]/g) || []).length, 1, 'h1 はページに 1 つ');
      assert.match(html, /<body data-page="[a-z0-9]+"/, 'body の data-page');
      assert.match(html, /<site-header>/, '<site-header>');
      assert.match(html, /<site-footer><\/site-footer>/, '<site-footer>');
      assert.match(html, /<main id="main"/, '本文へスキップの飛び先 (#main)');
      for (const asset of ['/assets/css/base.css', '/assets/js/config.js', '/assets/js/matrix.js', '/assets/js/chrome.js', '/assets/js/main.js']) {
        assert.ok(html.includes(asset), `${asset} を読み込んでいる`);
      }
    });
  }

  // 独立したページは共通の枠を使わない。それでも、検索結果に出すページ（noindex でないもの）には、説明文と見出しが同じように要る
  for (const file of htmlFiles.filter((file) => isStandalone(file) && !isNoindex(file))) {
    test(`${file}: 説明文・見出し`, () => {
      const html = read(file);
      assert.match(html, /<meta name="description" content="[^"]{10,}">/, 'description');
      assert.equal((html.match(/<h1[\s>]/g) || []).length, 1, 'h1 はページに 1 つ');
    });
  }
});

describe('CSP（Content-Security-Policy）に反する書き方がない', () => {
  for (const file of htmlFiles) {
    test(file, () => {
      const html = read(file).replace(/<!--[\s\S]*?-->/g, '');
      assert.equal(/<script(?![^>]*\ssrc=)[^>]*>/i.test(html), false, 'HTML に直接書いた <script> は実行されません。ファイルに分けてください');
      assert.equal(/<style[\s>]/i.test(html), false, '<style> は使えません。assets/css のファイルに書いてください');
      assert.equal(/\sstyle\s*=\s*["']/i.test(html), false, 'style="..." は使えません。クラスを付けて CSS に書いてください');
      assert.equal(/\son[a-z]+\s*=\s*["']/i.test(html), false, 'onclick="..." などは使えません');
      assert.equal(/href\s*=\s*["']javascript:/i.test(html), false, 'javascript: のリンクは使えません');
    });
  }

  test('_headers の CSP に unsafe-inline / unsafe-eval がない', () => {
    const csp = read('_headers').split('\n').find((line) => line.includes('Content-Security-Policy:'));
    assert.ok(csp, 'CSP の行がある');
    assert.equal(/unsafe-inline|unsafe-eval/.test(csp), false);
    for (const directive of ["default-src 'none'", "script-src 'self'", "style-src 'self'", "frame-ancestors 'none'", "base-uri 'none'"]) {
      assert.ok(csp.includes(directive), directive);
    }
    assert.ok(csp.length < 2000, '_headers は 1 行 2000 文字まで');
  });
});

describe('リンク切れがない', () => {
  const resolves = (url) => {
    const clean = decodeURI(url.split('#')[0].split('?')[0]);
    if (clean === '/') return existsSync(path.join(ROOT, 'index.html'));
    const target = path.join(ROOT, clean);
    if (clean.endsWith('/')) return existsSync(path.join(target, 'index.html'));
    return existsSync(target) && statSync(target).isFile();
  };
  // 相対パスの参照先があるか。ブラウザと同じように、そのファイルのあるディレクトリを基準に解決する
  const resolvesFrom = (file, url) => {
    const page = new URL(file, 'https://shoji.pages.dev/');
    const target = new URL(url, page);
    return target.origin === page.origin && resolves(target.pathname);
  };

  for (const file of htmlFiles) {
    test(file, () => {
      const html = read(file).replace(/<!--[\s\S]*?-->/g, '');
      const urls = [...html.matchAll(/\s(?:href|src)="(\/[^"]*)"/g)].map((match) => match[1]);
      const relative = [...html.matchAll(/\s(?:href|src)="(?!\/|https?:|#|mailto:)([^"]+)"/g)].map((match) => match[1]);
      assert.ok(urls.length + relative.length > 0);
      for (const url of urls) assert.ok(resolves(url), `${url} が見つかりません`);
      if (isStandalone(file)) {
        // 独立したページは相対パスで書いてよい。禁止しない代わりに、参照先があることを確かめる
        for (const url of relative) assert.ok(resolvesFrom(file, url), `${url} が見つかりません`);
      } else {
        // サイト内は / から始まる絶対パスで書く（ページの階層が違っても壊れないように）
        assert.deepEqual(relative, [], '相対パスのリンク');
      }
    });
  }

  test('共通スクリプトが参照しているページとファイルがある', () => {
    const chrome = read('assets/js/chrome.js');
    const hrefs = [...chrome.matchAll(/href: '(\/[^']*)'/g)].map((match) => match[1]);
    assert.ok(hrefs.length >= 10);
    for (const href of hrefs) assert.ok(resolves(href), `${href} が見つかりません`);
    const main = read('assets/js/main.js');
    for (const [, module] of main.matchAll(/import\('(\.\/[^']+)'\)/g)) {
      assert.ok(existsSync(path.join(ROOT, 'assets/js', module)), `${module} が見つかりません`);
    }
  });

  test('sitemap.xml は実在するページだけを載せ、主要なページを漏らさない', () => {
    const locs = [...read('sitemap.xml').matchAll(/<loc>https:\/\/shoji\.pages\.dev(\/[^<]*)<\/loc>/g)].map((match) => match[1]);
    assert.ok(locs.length >= 10);
    for (const loc of locs) assert.ok(resolves(loc), `${loc} が見つかりません`);
    // 独立したページも、検索結果に出すなら載せる
    for (const file of htmlFiles) {
      if (isNoindex(file)) continue;
      const url = file === 'index.html' ? '/' : `/${file.replace(/index\.html$/, '')}`;
      assert.ok(locs.includes(url), `${url} が sitemap.xml にありません`);
    }
  });
});

describe('スクリプト', () => {
  test('すべての JavaScript が構文エラーなく読める', () => {
    assert.ok(jsFiles.length >= 20);
    for (const file of [...jsFiles, 'v1/v1.js']) {
      const result = spawnSync(process.execPath, ['--check', path.join(ROOT, file)], { encoding: 'utf8' });
      assert.equal(result.status, 0, `${file}: ${result.stderr}`);
    }
  });

  test('config.js の送信先は、空か Apps Script の URL', () => {
    const match = read('assets/js/config.js').match(/contactEndpoint:\s*'([^']*)'/);
    assert.ok(match, 'contactEndpoint の行がある');
    if (match[1]) assert.match(match[1], /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/, 'ウェブアプリの URL（…/exec）を貼ってください');
  });
});

describe('隠しフラグ（CTF）', async () => {
  // game.js はブラウザ用なので、読み込む前に最低限の window を用意する
  globalThis.window = globalThis.window || { SHOJI: { config: {}, store: { get: (key, fallback) => fallback, set() {}, remove() {} } } };
  const { FLAGS, FLAG_PATTERN } = await import('../assets/js/lib/game.js');
  const { unmask } = await import('../assets/js/lib/util.js');
  const hashOf = (id) => FLAGS.find((flag) => flag.id === id).hash;
  const maskedIn = (file) => {
    const match = read(file).match(/= \[((?:\d+,\s*){10,}\d+)\];/);
    assert.ok(match, `${file} に難読化した配列がある`);
    return unmask(match[1].split(',').map(Number));
  };

  const found = {
    source: () => read('index.html').match(/<!--[\s\S]*?(SHOJI\{[^}]+\})[\s\S]*?-->/)[1],
    robots: () => {
      assert.match(read('robots.txt'), /^Disallow: \/vault\/$/m, 'robots.txt が /vault/ を指している');
      return read('vault/index.html').match(/SHOJI\{[^}]+\}/)[0];
    },
    notfound: () => {
      // xxd の出力（「番地: 16進数  文字」の形）から、16進数の部分だけを取り出す
      const lines = [...read('404.html').matchAll(/\b[0-9a-f]{8}: ((?:[0-9a-f]{2,4} ?)+)/g)].map((match) => match[1].replace(/\s+/g, ''));
      return Buffer.from(lines.join(''), 'hex').toString('utf8');
    },
    console: () => Buffer.from(read('assets/js/main.js').match(/%c([A-Za-z0-9+/=]{20,})'/)[1], 'base64').toString('utf8'),
    headers: () => read('_headers').match(/^\/ctf\/\n\s+X-Flag: (SHOJI\{[^}]+\})$/m)[1],
    securitytxt: () => Buffer.from(read('.well-known/security.txt').match(/^# ([0-9a-f]{40,})$/m)[1], 'hex').toString('utf8'),
    konami: () => maskedIn('assets/js/main.js'),
    sudo: () => maskedIn('assets/js/lib/terminal.js'),
    rain: () => maskedIn('assets/js/lib/screensaver.js'),
    cipher: () => {
      const rot13 = Buffer.from(read('ctf/index.html').match(/id="cipher-text">([^<]+)</)[1], 'base64').toString('utf8');
      return rot13.replace(/[a-zA-Z]/g, (ch) => String.fromCharCode(((ch.charCodeAt(0) - (ch <= 'Z' ? 65 : 97) + 13) % 26) + (ch <= 'Z' ? 65 : 97)));
    }
  };

  test('フラグは 10 個で、すべて置き場所が決まっている', () => {
    assert.equal(FLAGS.length, 10);
    assert.deepEqual(FLAGS.map((flag) => flag.id).sort(), Object.keys(found).sort());
    assert.equal(new Set(FLAGS.map((flag) => flag.hash)).size, 10, 'ハッシュの重複がない');
  });

  for (const id of Object.keys(found)) {
    test(`${id}: 置き場所から取り出したフラグが、登録されたハッシュと一致する`, () => {
      const flag = found[id]();
      assert.match(flag, FLAG_PATTERN);
      assert.equal(sha256(flag), hashOf(id));
    });
  }

  test('難読化して置いたフラグが、スクリプトにそのまま書かれていない', () => {
    for (const file of jsFiles) {
      assert.equal(/SHOJI\{[a-z0-9_]{4,}\}/i.test(read(file)), false, `${file} にフラグがそのまま書かれています`);
    }
  });
});

describe('そのほかの設定ファイル', () => {
  test('security.txt の有効期限が切れていない', () => {
    const expires = read('.well-known/security.txt').match(/^Expires: (.+)$/m);
    assert.ok(expires, 'Expires の行がある');
    assert.ok(new Date(expires[1]).getTime() > Date.now(),
      'security.txt の Expires が過去の日付です。1 年以内の未来の日付に書き換えてください');
  });

  test('Apps Script は、貼り付け先のスプレッドシートだけを扱う指定になっている', () => {
    // この指定がないと、誰でも呼び出せる受け口が「すべてのスプレッドシート」を読み書きできる権限を持ってしまう
    assert.match(read('gas/Code.gs'), /^\/\*\* @OnlyCurrentDoc \*\/$/m, 'gas/Code.gs の先頭に /** @OnlyCurrentDoc */ が必要です');
    assert.equal(/openById|openByUrl|DriveApp|UrlFetchApp/.test(read('gas/Code.gs')), false, 'ほかのファイルや外部へアクセスする機能は使わない');
  });

  test('旧バージョン (v1) は検索結果に出さない', () => {
    assert.match(read('v1/index.html'), /<meta name="robots" content="noindex">/);
  });
});
