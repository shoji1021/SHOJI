/*
 * 部品（DOM を使わない計算ロジック）のテスト
 * 実行: node --test（リポジトリの直下で）
 */
import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import { convert, CODECS, CodecError } from '../assets/js/lib/codec.js';
import { analyzePassword, formatDuration, LEVELS } from '../assets/js/lib/password.js';
import { decodeJwt, JwtError } from '../assets/js/lib/jwt.js';
import { fuzzyScore, parseQuery, matchesQuery, editDistance } from '../assets/js/lib/fuzzy.js';
import { isSavedWord, isFreshWord, WORD_TTL_MS } from '../assets/js/lib/word.js';

describe('変換 (codec)', () => {
  const sample = 'Hello, 世界 🌏 <b>&"x"</b>\n2 行目';

  test('どの方式も、エンコードしてデコードすると元に戻る', () => {
    for (const type of Object.keys(CODECS)) {
      assert.equal(convert(type, 'decode', convert(type, 'encode', sample)), sample, type);
      assert.equal(convert(type, 'decode', convert(type, 'encode', '')), '', `${type} 空文字`);
    }
  });

  test('既知の値と一致する', () => {
    assert.equal(convert('base64', 'encode', 'Hi'), 'SGk=');
    assert.equal(convert('base64', 'encode', '日本語'), '5pel5pys6Kqe');
    assert.equal(convert('url', 'encode', 'a b&c=日本'), 'a%20b%26c%3D%E6%97%A5%E6%9C%AC');
    assert.equal(convert('hex', 'encode', 'Hi!'), '486921');
    assert.equal(convert('binary', 'encode', 'A'), '01000001');
    assert.equal(convert('rot13', 'encode', 'Hello, World!'), 'Uryyb, Jbeyq!');
    assert.equal(convert('html', 'encode', '<a href="x">&\'</a>'), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;');
  });

  test('ゆるい入力も受け付ける', () => {
    assert.equal(convert('base64', 'decode', 'SGk'), 'Hi', 'パディングなし');
    assert.equal(convert('base64', 'decode', ' SG\nk= '), 'Hi', '空白や改行まじり');
    assert.equal(convert('base64', 'decode', '5pel5pys6Kqe'), '日本語');
    assert.equal(convert('base64', 'decode', 'PDw_Pz4-'), '<<??>>', 'URL 用の文字 (- _)');
    assert.equal(convert('hex', 'decode', '0x48 0x69'), 'Hi');
    assert.equal(convert('hex', 'decode', '48:69,21'), 'Hi!');
    assert.equal(convert('binary', 'decode', '0100100001101001'), 'Hi');
    assert.equal(convert('url', 'decode', 'a+b%20c'), 'a b c');
    assert.equal(convert('html', 'decode', '&lt;&#x41;&#66;&amp;&unknown;&gt;'), '<AB&&unknown;>');
  });

  test('解釈できない入力は、理由のわかるエラーになる', () => {
    const bad = [
      ['base64', '!!!'], ['base64', 'A'], ['base64', '/w=='], ['hex', 'zz'], ['hex', 'abc'], ['hex', 'ff'],
      ['binary', '0101'], ['binary', '012'], ['url', '%zz'], ['url', '%E3%81']
    ];
    for (const [type, input] of bad) {
      assert.throws(() => convert(type, 'decode', input), CodecError, `${type}: ${input}`);
    }
    assert.throws(() => convert('nope', 'encode', 'x'), CodecError);
  });
});

describe('パスワード診断', () => {
  test('空のときは診断しない', () => {
    const result = analyzePassword('');
    assert.equal(result.length, 0);
    assert.deepEqual(result.findings, []);
  });

  test('よくあるパスワードや単純な並びは、いちばん弱い評価になる', () => {
    for (const password of ['password', 'PASSWORD', '123456', 'qwerty', 'abcdef', 'aaaaaaaa', '11111111', 'qwertyuiop', 'ramen']) {
      const result = analyzePassword(password);
      assert.equal(result.score, 0, password);
      assert.equal(result.label, LEVELS[0]);
      assert.ok(result.findings.length > 0);
    }
    assert.ok(analyzePassword('password').findings[0].includes('よく使われる'));
  });

  test('長くて種類の多いものほど強い', () => {
    const weak = analyzePassword('sunny');
    const medium = analyzePassword('Sunny-Day-42');
    const strong = analyzePassword('x9#Lq!2vP7@zR4wT');
    assert.ok(weak.entropy < medium.entropy && medium.entropy < strong.entropy);
    assert.ok(weak.score < strong.score);
    assert.equal(strong.score, 4);
    assert.equal(analyzePassword('correct horse battery staple').score, 4);
  });

  test('弱点を具体的に指摘する', () => {
    const text = (password) => analyzePassword(password).findings.join(' ');
    assert.ok(text('abc').includes('8 文字未満'));
    assert.ok(text('20080405').includes('数字だけ'));
    assert.ok(text('20080405').includes('西暦'));
    assert.ok(text('onlyletters').includes('英字だけ'));
    assert.ok(text('xxasdfghxx9!').includes('キーボードの並び'));
    assert.ok(text('x9#Lq!2vP7@zR4wT').includes('目立った弱点は見つかりません'));
  });

  test('かかる時間の表記', () => {
    assert.equal(formatDuration(0.2), '一瞬');
    assert.equal(formatDuration(59), '約59秒');
    assert.equal(formatDuration(3600 * 5), '約5時間');
    assert.equal(formatDuration(86400 * 400), '約1年');
    assert.equal(formatDuration(3.15e7 * 5e5), '約50万年');
    assert.equal(formatDuration(1e40), '1兆年以上');
    assert.equal(formatDuration(Infinity), '1兆年以上');
  });
});

describe('JWT デコード', () => {
  const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const token = `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: 'guest', name: 'ゲスト', iat: 1700000000, exp: 1700003600 })}.c2ln`;

  test('ヘッダーとペイロードを読める', () => {
    const jwt = decodeJwt(token, 1700000001000);
    assert.deepEqual(jwt.header, { alg: 'HS256', typ: 'JWT' });
    assert.equal(jwt.payload.name, 'ゲスト');
    assert.equal(jwt.signature, 'c2ln');
    assert.equal(jwt.expired, false);
    assert.deepEqual(jwt.times.map((time) => time.claim), ['exp', 'iat']);
    assert.equal(jwt.times[0].date.getTime(), 1700003600000);
  });

  test('期限切れの判定と、Bearer の前置き', () => {
    assert.equal(decodeJwt(`Bearer ${token}`, 1700009999000).expired, true);
    assert.equal(decodeJwt(`${part({ alg: 'none' })}.${part({ sub: 'x' })}.sig`).expired, null);
  });

  test('JWT でない文字列は、理由のわかるエラーになる', () => {
    for (const input of ['', 'abc', 'a.b', 'a.b.c.d', '!!.!!.!!', 'a.b.c', `${part([1, 2])}.${part({})}.x`, `${part('text')}.${part({})}.x`]) {
      assert.throws(() => decodeJwt(input), JwtError, input);
    }
  });
});

describe('検索', () => {
  test('部分一致が、文字の並び順だけの一致より上に来る', () => {
    assert.ok(fuzzyScore('work', 'works') > fuzzyScore('wrk', 'works'));
    assert.ok(fuzzyScore('wrk', 'works') > 0);
    assert.equal(fuzzyScore('xyz', 'works'), 0);
    assert.ok(fuzzyScore('ab', 'about') > fuzzyScore('ab', 'lab'), '先頭一致を優先');
    assert.ok(fuzzyScore('', 'anything') > 0, '空の検索語はすべてに一致');
    assert.ok(fuzzyScore('RUBY', 'RubyTech') > 0, '大文字小文字を区別しない');
  });

  test('検索語の分解と除外', () => {
    assert.deepEqual(parseQuery('web -game  Tool'), { include: ['web', 'tool'], exclude: ['game'] });
    assert.deepEqual(parseQuery('   '), { include: [], exclude: [] });
    assert.deepEqual(parseQuery('-'), { include: [], exclude: [] });
    const query = parseQuery('web -game');
    assert.equal(matchesQuery('RubyTech Web App', query), true);
    assert.equal(matchesQuery('Snake Game Web JavaScript', query), false);
    assert.equal(matchesQuery('SENDMAIL Tool EXE', query), false);
    assert.equal(matchesQuery('何でも', parseQuery('')), true);
  });

  test('編集距離', () => {
    assert.equal(editDistance('wroks', 'works'), 2);
    assert.equal(editDistance('abuot', 'about'), 2);
    assert.equal(editDistance('contct', 'contact'), 1);
    assert.equal(editDistance('same', 'same'), 0);
    assert.equal(editDistance('', 'abc'), 3);
  });
});

describe('今日の一言の覚え書き', () => {
  // 2026-12-02 12:00（日本時間）
  const noon = Date.UTC(2026, 11, 2, 3, 0, 0);
  const minutes = (n) => n * 60 * 1000;

  test('取得から 1 時間以内なら、問い合わせずに使う', () => {
    assert.equal(isFreshWord({ text: '一日頑張ろう', at: noon }, noon), true);
    assert.equal(isFreshWord({ text: '一日頑張ろう', at: noon }, noon + minutes(59)), true);
    assert.equal(isFreshWord({ text: '一日頑張ろう', at: noon }, noon + WORD_TTL_MS), false);
    assert.equal(isFreshWord({ text: '一日頑張ろう', at: noon }, noon + minutes(600)), false);
  });

  test('日付（日本時間）が変わったら、1 時間以内でも取り直す', () => {
    const lateNight = Date.UTC(2026, 11, 2, 14, 40, 0);    // 日本時間 23:40
    assert.equal(isFreshWord({ text: 'A', at: lateNight }, lateNight + minutes(10)), true);    // 23:50
    assert.equal(isFreshWord({ text: 'A', at: lateNight }, lateNight + minutes(30)), false);   // 翌日 0:10
  });

  test('時計が巻き戻っているとき（未来の時刻で保存されている）は使わない', () => {
    assert.equal(isFreshWord({ text: 'A', at: noon + minutes(5) }, noon), false);
  });

  test('壊れた値は使わない。古くても形が正しければ「前回の言葉」としては使える', () => {
    for (const broken of [null, undefined, 'text', 42, [], {}, { text: '', at: noon }, { text: 'A' }, { text: 'A', at: '2026' }, { text: 'A', at: NaN }, { text: 5, at: noon }, { text: 'あ'.repeat(501), at: noon }]) {
      assert.equal(isSavedWord(broken), false, JSON.stringify(broken));
      assert.equal(isFreshWord(broken, noon), false, JSON.stringify(broken));
    }
    const old = { text: '昨日の言葉', at: noon - minutes(60 * 30) };
    assert.equal(isSavedWord(old), true);
    assert.equal(isFreshWord(old, noon), false);
  });
});

describe('GitHub の集計', () => {
  let github;
  before(async () => {
    // ブラウザ用の部品なので、読み込む前に最低限の window を用意する
    const memory = new Map();
    globalThis.window = {
      SHOJI: {
        config: { githubUser: 'example' },
        store: { get: (key, fallback) => (memory.has(key) ? memory.get(key) : fallback), set: (key, value) => memory.set(key, value), remove: (key) => memory.delete(key) }
      }
    };
    github = await import('../assets/js/lib/github.js');
  });

  const repos = [
    { lang: 'Python', stars: 3, fork: false }, { lang: 'Python', stars: 1, fork: false }, { lang: 'HTML', stars: 2, fork: false },
    { lang: '', stars: 5, fork: false }, { lang: 'Go', stars: 99, fork: true }
  ];

  test('言語の内訳はフォークと言語なしを除き、多い順に並ぶ', () => {
    const breakdown = github.languageBreakdown(repos);
    assert.deepEqual(breakdown.map((item) => [item.lang, item.count]), [['Python', 2], ['HTML', 1]]);
    assert.ok(Math.abs(breakdown[0].share - 2 / 3) < 1e-9);
    assert.deepEqual(github.languageBreakdown([]), []);
  });

  test('Star の合計はフォークを含めない', () => {
    assert.equal(github.totalStars(repos), 11);
  });

  test('レベルの計算', () => {
    assert.deepEqual(github.levelFrom({ repos: 0, stars: 0, followers: 0 }), { exp: 0, level: 1, next: 40, progress: 0 });
    const level = github.levelFrom({ repos: 42, stars: 63, followers: 31 });
    assert.equal(level.exp, 42 * 10 + 63 * 5 + 31 * 5);
    assert.equal(level.level, 9);
    assert.equal(level.next, 1000);
    assert.ok(level.progress > 0 && level.progress < 1);
    // 経験値が増えればレベルは下がらない
    let previous = 0;
    for (let stars = 0; stars < 3000; stars += 37) {
      const current = github.levelFrom({ repos: 10, stars, followers: 5 }).level;
      assert.ok(current >= previous);
      previous = current;
    }
  });
});
