/*
 * validate.js — お仕事依頼フォームの入力チェック（DOM に触らない純粋な関数）
 *
 * 同じ規則を送信先の Google Apps Script（gas/Code.gs の validateRequest_）でも実行します。
 * ブラウザ側のチェックは「入力しやすさ」のため、サーバー側のチェックが「本当の関所」です。
 * 規則を変えるときは、必ず両方を同じ内容にしてください（tests/contact.test.mjs が食い違いを検出します）。
 */

export const CATEGORIES = {
  web: 'Web制作・Web開発',
  tool: 'ツール開発・効率化',
  other: 'その他・まずは相談'
};

export const LIMITS = {
  nameMin: 2,
  nameMax: 60,
  emailMax: 254,
  organizationMax: 100,
  urlMax: 300,
  budgetMax: 200,
  messageMin: 10,
  messageMax: 4000
};

export const TICKET_PATTERN = /^REQ-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/;

const EMAIL_PATTERN = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
const URL_PATTERN = /^https?:\/\/[^\s<>"'`]{4,}$/i;
/* 名前に含まれていたら本名ではなさそうな文字（数字・記号・絵文字） */
const NAME_FORBIDDEN = /[0-9０-９@＠_#$%^*+=<>{}[\]|\\/:;"~`]|[\uD83C-\uD83F][\uDC00-\uDFFF]|[☀-➿]/;
const NAME_SEPARATORS = /[\s.,'’・･\-‐－()（）]/g;

const length = (text) => Array.from(text).length;

/** 1 行の入力欄用：制御文字と改行を空白にし、連続する空白を 1 つにまとめる */
export function cleanLine(value) {
  return String(value === null || value === undefined ? '' : value)
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 複数行の入力欄用：改行をそろえ、タブと改行以外の制御文字を取り除く */
export function cleanText(value) {
  return String(value === null || value === undefined ? '' : value)
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .trim();
}

/** メールアドレス用：全角の英数字・記号を半角にそろえる */
export function cleanEmail(value) {
  return cleanLine(value).normalize('NFKC').replace(/\s+/g, '');
}

function nameError(name) {
  const size = length(name);
  if (!size) return 'required';
  if (size > LIMITS.nameMax) return 'too_long';
  if (NAME_FORBIDDEN.test(name) || /https?:/i.test(name)) return 'invalid';
  if (length(name.replace(NAME_SEPARATORS, '')) < LIMITS.nameMin) return 'too_short';
  return null;
}

function emailError(email) {
  if (!email) return 'required';
  if (email.length > LIMITS.emailMax) return 'too_long';
  if (!EMAIL_PATTERN.test(email)) return 'invalid';
  return null;
}

/**
 * 依頼内容を検査し、整えた値と、項目ごとのエラーコードを返す。
 * エラーコード: required / too_short / too_long / invalid
 *
 * @param {object} input フォームの入力
 * @returns {{ok: boolean, errors: Record<string, string>, value: object}}
 */
export function validateRequest(input) {
  const source = input && typeof input === 'object' ? input : {};
  const value = {
    category: cleanLine(source.category),
    name: cleanLine(source.name),
    email: cleanEmail(source.email),
    organization: cleanLine(source.organization),
    url: cleanLine(source.url),
    budget: cleanLine(source.budget),
    message: cleanText(source.message),
    consent: source.consent === true
  };
  const errors = {};

  if (!value.category) errors.category = 'required';
  else if (!Object.prototype.hasOwnProperty.call(CATEGORIES, value.category)) errors.category = 'invalid';

  const nameProblem = nameError(value.name);
  if (nameProblem) errors.name = nameProblem;

  const emailProblem = emailError(value.email);
  if (emailProblem) errors.email = emailProblem;

  if (length(value.organization) > LIMITS.organizationMax) errors.organization = 'too_long';

  if (value.url) {
    if (value.url.length > LIMITS.urlMax) errors.url = 'too_long';
    else if (!URL_PATTERN.test(value.url)) errors.url = 'invalid';
  }

  if (length(value.budget) > LIMITS.budgetMax) errors.budget = 'too_long';

  const messageSize = length(value.message);
  if (!messageSize) errors.message = 'required';
  else if (messageSize < LIMITS.messageMin) errors.message = 'too_short';
  else if (messageSize > LIMITS.messageMax) errors.message = 'too_long';

  if (!value.consent) errors.consent = 'required';

  return { ok: Object.keys(errors).length === 0, errors, value };
}

/* 画面に出す文言（エラーコード → 日本語） */
export const MESSAGES = {
  category: {
    required: 'ご依頼の種類を選んでください。',
    invalid: 'ご依頼の種類を選び直してください。'
  },
  name: {
    required: 'お名前（本名）を入力してください。',
    too_short: 'お名前はフルネームで入力してください。',
    too_long: `お名前は ${LIMITS.nameMax} 文字以内で入力してください。`,
    invalid: 'お名前に数字や記号が含まれています。ハンドルネームではなく、本名をフルネームで入力してください。'
  },
  email: {
    required: 'メールアドレスを入力してください。',
    too_long: 'メールアドレスが長すぎます。入力内容を確認してください。',
    invalid: 'メールアドレスの形が正しくありません。name@example.com のように入力してください。'
  },
  organization: { too_long: `会社名・所属は ${LIMITS.organizationMax} 文字以内で入力してください。` },
  url: {
    too_long: `URL は ${LIMITS.urlMax} 文字以内で入力してください。`,
    invalid: 'URL は https:// または http:// から入力してください。'
  },
  budget: { too_long: `ご予算・希望納期は ${LIMITS.budgetMax} 文字以内で入力してください。` },
  message: {
    required: 'ご依頼内容を入力してください。',
    too_short: `ご依頼内容は ${LIMITS.messageMin} 文字以上で入力してください。`,
    too_long: `ご依頼内容は ${LIMITS.messageMax} 文字以内で入力してください。`
  },
  consent: { required: '送信するには、個人情報の取り扱いへの同意が必要です。' }
};

export function messageFor(field, code) {
  return (MESSAGES[field] && MESSAGES[field][code]) || '入力内容を確認してください。';
}

/* よくあるドメインの打ち間違い → 正しいドメイン */
const DOMAIN_TYPOS = {
  'gmial.com': 'gmail.com', 'gmai.com': 'gmail.com', 'gamil.com': 'gmail.com', 'gmail.co': 'gmail.com',
  'gmail.con': 'gmail.com', 'gmail.cm': 'gmail.com', 'gmail.comm': 'gmail.com', 'gnail.com': 'gmail.com',
  'yahooo.co.jp': 'yahoo.co.jp', 'yaho.co.jp': 'yahoo.co.jp', 'yahoo.co.jo': 'yahoo.co.jp', 'yahoo.cojp': 'yahoo.co.jp',
  'hotmial.com': 'hotmail.com', 'hotmai.com': 'hotmail.com', 'outlok.com': 'outlook.com', 'outlook.con': 'outlook.com',
  'icloud.co': 'icloud.com', 'icloud.con': 'icloud.com', 'docomo.ne.j': 'docomo.ne.jp', 'ezweb.ne.j': 'ezweb.ne.jp',
  'softbank.ne.j': 'softbank.ne.jp'
};

/** ドメインの打ち間違いらしければ、直した候補を返す（なければ null） */
export function suggestEmail(email) {
  const cleaned = cleanEmail(email);
  const at = cleaned.lastIndexOf('@');
  if (at < 1) return null;
  const domain = cleaned.slice(at + 1).toLowerCase();
  const fixed = DOMAIN_TYPOS[domain];
  return fixed ? `${cleaned.slice(0, at)}@${fixed}` : null;
}

/** 受付番号の入力をそろえる（小文字・空白・ハイフン抜けを直す）。形にならなければ null。 */
export function normalizeTicket(input) {
  const raw = String(input || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const body = raw.startsWith('REQ') ? raw.slice(3) : raw;
  if (body.length !== 12) return null;
  const ticket = `REQ-${body.slice(0, 4)}-${body.slice(4, 8)}-${body.slice(8, 12)}`;
  return TICKET_PATTERN.test(ticket) ? ticket : null;
}
