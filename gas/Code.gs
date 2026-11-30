/** @OnlyCurrentDoc */
// ↑ この 1 行は消さないでください。このスクリプトが読み書きできる範囲を、貼り付け先のスプレッドシート 1 つだけに限定する指定です。
//   これがないと、承認のときに「すべてのスプレッドシートの参照・編集・作成・削除」という広い権限を求められます。

/**
 * SHØJI プロフィールサイト — お仕事依頼フォームの受け口（Google Apps Script）
 *
 * できること
 *   - サイトの依頼フォームから送られた内容を、このスプレッドシートの「依頼一覧」シートに 1 行ずつ追記する
 *   - 新しい依頼が届いたら、自分宛てにメールで知らせる（返信先は依頼者のアドレス）
 *   - 依頼者が受付番号で対応状況を確認できるようにする（「対応状況」列を見るだけで、内容は返さない）
 *
 * 使い方（詳しい手順は README.md）
 *   1. 新しいスプレッドシートを作り、「拡張機能 → Apps Script」を開く
 *   2. このファイルの中身を、エディタの Code.gs に丸ごと貼り付けて保存する
 *   3. 関数 setup を選んで「実行」する（初回は権限の承認が出る）
 *   4. 「デプロイ → 新しいデプロイ → ウェブアプリ」で、実行ユーザー「自分」・アクセス「全員」にして公開する
 *   5. 表示された URL を、サイトの assets/js/config.js の contactEndpoint に貼る
 *
 * 入力チェックの規則は、サイト側の assets/js/lib/validate.js と同じ内容です。
 * 片方を変えるときは、必ずもう片方も同じに直してください。
 */

/* ============================== 設定 ============================== */
var CONFIG = {
  SHEET_NAME: '依頼一覧',
  TIME_ZONE: 'Asia/Tokyo',
  // 「対応状況」列で選べる値。先頭が、届いた直後の値。
  STATUSES: ['未対応', '確認済み', '対応中', '完了', '見送り'],
  CATEGORIES: { web: 'Web制作・Web開発', tool: 'ツール開発・効率化', other: 'その他・まずは相談' },
  LIMITS: {
    nameMin: 2, nameMax: 60, emailMax: 254, organizationMax: 100, urlMax: 300, budgetMax: 200,
    messageMin: 10, messageMax: 4000, bodyMax: 20000
  },
  // 受け付ける件数の上限（サイト全体での合計）。いたずらで大量に送られても、ここで止まる。
  RATE: { perMinute: 5, perHour: 30, perSixHours: 60, statusPerMinute: 60 },
  // フォームを開いてから送信までがこれより短いものは、機械的な送信とみなす
  MIN_ELAPSED_MS: 3000,
  // 同じ内容がこの秒数のうちにもう一度送られたら、新しい行を作らず最初の受付番号を返す
  DUPLICATE_WINDOW_SEC: 600
};

var COLUMNS = ['受付番号', '受付日時', '対応状況', 'お名前（本名）', 'メールアドレス', '会社名・所属',
  'ご依頼の種類', 'ご依頼内容', '参考URL', 'ご予算・希望納期', 'メモ（自分用）', '状況の更新日時'];
var COL = { TICKET: 1, RECEIVED: 2, STATUS: 3, NAME: 4, EMAIL: 5, ORG: 6, CATEGORY: 7, MESSAGE: 8, URL: 9, BUDGET: 10, MEMO: 11, UPDATED: 12 };
var STATUS_CODES = { '未対応': 'new', '確認済み': 'read', '対応中': 'in_progress', '完了': 'done', '見送り': 'declined' };
var DATE_FORMAT = 'yyyy-mm-dd hh:mm:ss'; // スプレッドシートの表示形式（月と分はどちらも mm。位置で判別される）

var TICKET_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
var TICKET_PATTERN = /^REQ-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/;
var EMAIL_PATTERN = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
var URL_PATTERN = /^https?:\/\/[^\s<>"'`]{4,}$/i;
var NAME_FORBIDDEN = /[0-9０-９@＠_#$%^*+=<>{}[\]|\\/:;"~`]|[\uD83C-\uD83F][\uDC00-\uDFFF]|[☀-➿]/;
var NAME_SEPARATORS = /[\s.,'’・･\-‐－()（）]/g;

/* ============================== 入口 ============================== */

/** 依頼フォームからの送信を受け取る */
function doPost(e) {
  try {
    return json_(handlePost_(e));
  } catch (error) {
    console.error('doPost に失敗: ' + (error && error.stack ? error.stack : error));
    return json_({ ok: false, error: 'server_error' });
  }
}

/** 受付番号から対応状況を返す（?action=status&ticket=REQ-....） */
function doGet(e) {
  try {
    var params = (e && e.parameter) || {};
    if (params.action === 'status') return json_(lookupStatus_(params.ticket));
    return json_({ ok: true, service: 'shoji-contact', version: 1 });
  } catch (error) {
    console.error('doGet に失敗: ' + (error && error.stack ? error.stack : error));
    return json_({ ok: false, error: 'server_error' });
  }
}

/** スプレッドシートを開いたときに、メニューを追加する */
function onOpen() {
  SpreadsheetApp.getUi().createMenu('依頼フォーム')
    .addItem('初期設定を実行', 'setup')
    .addItem('通知メールをテスト送信', 'sendTestNotification')
    .addToUi();
}

/** 「対応状況」を手で書き換えたら、「状況の更新日時」を自動で入れる */
function onEdit(e) {
  if (!e || !e.range) return;
  var range = e.range;
  var sheet = range.getSheet();
  if (sheet.getName() !== CONFIG.SHEET_NAME) return;
  if (range.getColumn() > COL.STATUS || range.getLastColumn() < COL.STATUS) return;
  var first = Math.max(range.getRow(), 2);
  var last = range.getLastRow();
  if (last < first) return;
  sheet.getRange(first, COL.UPDATED, last - first + 1, 1).setValue(new Date());
}

/* ============================== 初期設定 ============================== */

/** シートを作って見出しや書式を整える。最初に 1 回、手動で実行する。 */
function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    throw new Error('スプレッドシートの「拡張機能 → Apps Script」から開いたエディタで実行してください。');
  }
  ss.setSpreadsheetTimeZone(CONFIG.TIME_ZONE);
  var sheet = getSheet_(ss, true);
  formatSheet_(sheet);
  // 通知メールを送る権限も、ここでまとめて承認してもらう
  var quota = MailApp.getRemainingDailyQuota();
  var message = '準備ができました。次は「デプロイ → 新しいデプロイ」でウェブアプリとして公開してください。';
  ss.toast(message, '依頼フォーム', 10);
  return message + '（今日送れる通知メールの残り: ' + quota + ' 通）';
}

/** 通知メールが届くかを確かめる */
function sendTestNotification() {
  var now = new Date();
  notify_('REQ-TEST-TEST-TEST', {
    category: 'other', name: 'テスト 太郎', email: 'test@example.com', organization: '', url: '', budget: '',
    message: 'これは通知メールのテストです。実際の依頼ではありません。'
  }, now, true);
  SpreadsheetApp.getActiveSpreadsheet().toast('テストの通知メールを送りました。受信トレイを確認してください。', '依頼フォーム', 8);
}

function getSheet_(ss, create) {
  var sheet = ss.getSheetByName(CONFIG.SHEET_NAME);
  if (!sheet) {
    if (!create) throw new Error('シート「' + CONFIG.SHEET_NAME + '」がありません。');
    sheet = ss.insertSheet(CONFIG.SHEET_NAME);
  }
  if (sheet.getLastRow() === 0) formatSheet_(sheet);
  return sheet;
}

function statusRule_() {
  return SpreadsheetApp.newDataValidation()
    .requireValueInList(CONFIG.STATUSES, true)
    .setAllowInvalid(false)
    .build();
}

function formatSheet_(sheet) {
  sheet.getRange(1, 1, 1, COLUMNS.length)
    .setValues([COLUMNS])
    .setFontWeight('bold')
    .setBackground('#101010')
    .setFontColor('#39ff14');
  sheet.setFrozenRows(1);

  var widths = [170, 150, 100, 150, 220, 160, 170, 420, 200, 180, 220, 150];
  for (var i = 0; i < widths.length; i++) sheet.setColumnWidth(i + 1, widths[i]);

  var rows = Math.max(sheet.getMaxRows() - 1, 1);
  var statusRange = sheet.getRange(2, COL.STATUS, rows, 1);
  statusRange.setDataValidation(statusRule_());
  sheet.getRange(2, COL.RECEIVED, rows, 1).setNumberFormat(DATE_FORMAT);
  sheet.getRange(2, COL.UPDATED, rows, 1).setNumberFormat(DATE_FORMAT);
  sheet.getRange(2, COL.MESSAGE, rows, 1).setWrap(true);
  sheet.getRange(2, 1, rows, COLUMNS.length).setVerticalAlignment('top');

  // 対応状況に色を付けて、未対応を見落としにくくする
  sheet.setConditionalFormatRules([
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('未対応')
      .setBackground('#fce8e6').setFontColor('#a50e0e').setRanges([statusRange]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('対応中')
      .setBackground('#fef7e0').setFontColor('#7a5c00').setRanges([statusRange]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('完了')
      .setBackground('#e6f4ea').setFontColor('#0d652d').setRanges([statusRange]).build()
  ]);
}

/* ============================== 依頼の受付 ============================== */

function handlePost_(e) {
  var body = e && e.postData && typeof e.postData.contents === 'string' ? e.postData.contents : '';
  if (!body || body.length > CONFIG.LIMITS.bodyMax) return { ok: false, error: 'bad_request' };

  var input;
  try {
    input = JSON.parse(body);
  } catch (error) {
    return { ok: false, error: 'bad_request' };
  }
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, error: 'bad_request' };

  // 人には見えない入力欄（ハニーポット）が埋まっていたら、機械的な送信とみなす
  if (input.hp) return { ok: false, error: 'rejected' };
  if (!(Number(input.elapsedMs) >= CONFIG.MIN_ELAPSED_MS)) return { ok: false, error: 'too_fast' };

  var result = validateRequest_(input);
  if (!result.ok) return { ok: false, error: 'validation', fields: result.errors };
  var value = result.value;

  var now = new Date();
  var ticket;
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
  } catch (error) {
    return { ok: false, error: 'busy' };
  }
  try {
    var cache = CacheService.getScriptCache();

    // 連打や再送で同じ内容がもう一度届いたら、行を増やさずに最初の受付番号を返す
    var duplicateKey = 'dup:' + sha256Hex_(value.email.toLowerCase() + '\n' + value.message);
    var existing = cache.get(duplicateKey);
    if (existing) return { ok: true, ticket: existing, duplicate: true };

    var allowed = withinRate_(cache, 'post', [
      ['m', 60, CONFIG.RATE.perMinute],
      ['h', 3600, CONFIG.RATE.perHour],
      ['s', 21600, CONFIG.RATE.perSixHours]
    ], now.getTime());
    if (!allowed) return { ok: false, error: 'rate_limited' };

    ticket = newTicket_();
    var sheet = getSheet_(SpreadsheetApp.getActiveSpreadsheet(), true);
    var row = sheet.getLastRow() + 1;
    var record = [ticket, now, CONFIG.STATUSES[0], value.name, value.email, value.organization,
      CONFIG.CATEGORIES[value.category], value.message, value.url, value.budget, '', now];
    sheet.getRange(row, 1, 1, COLUMNS.length).setValues([record.map(safeCell_)]);
    sheet.getRange(row, COL.STATUS).setDataValidation(statusRule_());
    sheet.getRange(row, COL.RECEIVED).setNumberFormat(DATE_FORMAT);
    sheet.getRange(row, COL.UPDATED).setNumberFormat(DATE_FORMAT);

    cache.put(duplicateKey, ticket, CONFIG.DUPLICATE_WINDOW_SEC);
  } finally {
    lock.releaseLock();
  }

  notify_(ticket, value, now, false);
  return { ok: true, ticket: ticket };
}

/**
 * セルに入れる文字列を無害化する。
 * = + - @ で始まる文字列は、スプレッドシートが「数式」として実行してしまう（数式インジェクション）。
 * 先頭に ' を付けると、ただの文字として扱われる。
 */
function safeCell_(value) {
  if (typeof value !== 'string') return value;
  return /^[=+\-@\t\r]/.test(value) ? "'" + value : value;
}

/** REQ-XXXX-XXXX-XXXX の形の、推測できない受付番号を作る */
function newTicket_() {
  var seed = Utilities.getUuid() + '|' + Date.now() + '|' + Math.random();
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, seed, Utilities.Charset.UTF_8);
  var chars = '';
  for (var i = 0; i < 12; i++) {
    chars += TICKET_ALPHABET.charAt((bytes[i] & 0xff) % TICKET_ALPHABET.length);
  }
  return 'REQ-' + chars.slice(0, 4) + '-' + chars.slice(4, 8) + '-' + chars.slice(8, 12);
}

function sha256Hex_(text) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8);
  var hex = '';
  for (var i = 0; i < bytes.length; i++) {
    var byte = (bytes[i] & 0xff).toString(16);
    hex += byte.length === 1 ? '0' + byte : byte;
  }
  return hex;
}

/**
 * 一定時間あたりの回数を数え、上限以内なら true を返して 1 回分を記録する。
 * @param {Cache} cache
 * @param {string} name 用途の名前
 * @param {Array} buckets [識別子, 秒数, 上限] の配列
 * @param {number} [nowMs]
 */
function withinRate_(cache, name, buckets, nowMs) {
  var now = nowMs || Date.now();
  var keys = buckets.map(function (bucket) {
    return 'rate:' + name + ':' + bucket[0] + ':' + Math.floor(now / (bucket[1] * 1000));
  });
  var current = cache.getAll(keys) || {};
  var i;
  for (i = 0; i < buckets.length; i++) {
    if (Number(current[keys[i]] || 0) >= buckets[i][2]) return false;
  }
  for (i = 0; i < buckets.length; i++) {
    // キャッシュの保持時間は最長 6 時間（21600 秒）
    cache.put(keys[i], String(Number(current[keys[i]] || 0) + 1), Math.min(21600, buckets[i][1] * 2));
  }
  return true;
}

/** 新しい依頼を、自分宛てのメールで知らせる。失敗しても受付そのものは成功のままにする。 */
function notify_(ticket, value, now, force) {
  try {
    var props = PropertiesService.getScriptProperties();
    if (!force && props.getProperty('NOTIFY') === 'off') return;
    var to = props.getProperty('NOTIFY_EMAIL') || Session.getEffectiveUser().getEmail();
    if (!to) return;

    var category = CONFIG.CATEGORIES[value.category] || value.category;
    var lines = [
      '依頼フォームから新しいご依頼が届きました。',
      '',
      '受付番号: ' + ticket,
      '受付日時: ' + Utilities.formatDate(now, CONFIG.TIME_ZONE, 'yyyy-MM-dd HH:mm'),
      'ご依頼の種類: ' + category,
      'お名前: ' + value.name,
      'メールアドレス: ' + value.email,
      '会社名・所属: ' + (value.organization || '（記入なし）'),
      '参考URL: ' + (value.url || '（記入なし）'),
      'ご予算・希望納期: ' + (value.budget || '（記入なし）'),
      '',
      '--- ご依頼内容 ---',
      value.message,
      '',
      '一覧: ' + SpreadsheetApp.getActiveSpreadsheet().getUrl(),
      '',
      'このメールにそのまま返信すると、依頼者（' + value.email + '）宛てに送られます。',
      '対応の進み具合は、スプレッドシートの「対応状況」列で変更できます（依頼者は受付番号で確認できます）。'
    ];
    MailApp.sendEmail({
      to: to,
      replyTo: value.email,
      name: '依頼フォーム',
      subject: '【依頼フォーム】' + ticket + '（' + category + '）',
      body: lines.join('\n')
    });
  } catch (error) {
    console.error('通知メールの送信に失敗: ' + error);
  }
}

/* ============================== 対応状況の確認 ============================== */

function lookupStatus_(input) {
  var ticket = String(input || '').toUpperCase().replace(/\s+/g, '');
  if (!TICKET_PATTERN.test(ticket)) return { ok: false, error: 'bad_ticket' };

  var cache = CacheService.getScriptCache();
  if (!withinRate_(cache, 'status', [['m', 60, CONFIG.RATE.statusPerMinute]])) {
    return { ok: false, error: 'rate_limited' };
  }

  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(CONFIG.SHEET_NAME);
  var last = sheet ? sheet.getLastRow() : 0;
  if (last < 2) return { ok: false, error: 'not_found' };

  var found = sheet.getRange(2, COL.TICKET, last - 1, 1).createTextFinder(ticket).matchEntireCell(true).findNext();
  if (!found) return { ok: false, error: 'not_found' };

  var values = sheet.getRange(found.getRow(), 1, 1, COLUMNS.length).getValues()[0];
  // 返すのは状況と日時だけ。名前や依頼内容は返さない。
  return {
    ok: true,
    ticket: ticket,
    status: STATUS_CODES[String(values[COL.STATUS - 1])] || 'new',
    receivedAt: toIso_(values[COL.RECEIVED - 1]),
    updatedAt: toIso_(values[COL.UPDATED - 1])
  };
}

function toIso_(value) {
  return value instanceof Date && !isNaN(value.getTime()) ? value.toISOString() : '';
}

function json_(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(ContentService.MimeType.JSON);
}

/* ============================== 入力チェック ============================== */
/* ここから下は assets/js/lib/validate.js と同じ規則です。 */

function codePointLength_(text) {
  return Array.from(text).length;
}

/** 1 行の入力欄用：制御文字と改行を空白にし、連続する空白を 1 つにまとめる */
function cleanLine_(value) {
  return String(value === null || value === undefined ? '' : value)
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 複数行の入力欄用：改行をそろえ、タブと改行以外の制御文字を取り除く */
function cleanText_(value) {
  return String(value === null || value === undefined ? '' : value)
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .trim();
}

/** メールアドレス用：全角の英数字・記号を半角にそろえる */
function cleanEmail_(value) {
  return cleanLine_(value).normalize('NFKC').replace(/\s+/g, '');
}

function nameError_(name) {
  var size = codePointLength_(name);
  if (!size) return 'required';
  if (size > CONFIG.LIMITS.nameMax) return 'too_long';
  if (NAME_FORBIDDEN.test(name) || /https?:/i.test(name)) return 'invalid';
  if (codePointLength_(name.replace(NAME_SEPARATORS, '')) < CONFIG.LIMITS.nameMin) return 'too_short';
  return null;
}

function emailError_(email) {
  if (!email) return 'required';
  if (email.length > CONFIG.LIMITS.emailMax) return 'too_long';
  if (!EMAIL_PATTERN.test(email)) return 'invalid';
  return null;
}

/**
 * 依頼内容を検査し、整えた値と、項目ごとのエラーコードを返す。
 * エラーコード: required / too_short / too_long / invalid
 */
function validateRequest_(input) {
  var source = input && typeof input === 'object' ? input : {};
  var limits = CONFIG.LIMITS;
  var value = {
    category: cleanLine_(source.category),
    name: cleanLine_(source.name),
    email: cleanEmail_(source.email),
    organization: cleanLine_(source.organization),
    url: cleanLine_(source.url),
    budget: cleanLine_(source.budget),
    message: cleanText_(source.message),
    consent: source.consent === true
  };
  var errors = {};

  if (!value.category) errors.category = 'required';
  else if (!Object.prototype.hasOwnProperty.call(CONFIG.CATEGORIES, value.category)) errors.category = 'invalid';

  var nameProblem = nameError_(value.name);
  if (nameProblem) errors.name = nameProblem;

  var emailProblem = emailError_(value.email);
  if (emailProblem) errors.email = emailProblem;

  if (codePointLength_(value.organization) > limits.organizationMax) errors.organization = 'too_long';

  if (value.url) {
    if (value.url.length > limits.urlMax) errors.url = 'too_long';
    else if (!URL_PATTERN.test(value.url)) errors.url = 'invalid';
  }

  if (codePointLength_(value.budget) > limits.budgetMax) errors.budget = 'too_long';

  var messageSize = codePointLength_(value.message);
  if (!messageSize) errors.message = 'required';
  else if (messageSize < limits.messageMin) errors.message = 'too_short';
  else if (messageSize > limits.messageMax) errors.message = 'too_long';

  if (!value.consent) errors.consent = 'required';

  return { ok: Object.keys(errors).length === 0, errors: errors, value: value };
}
