/*
 * CONTACT — お仕事依頼フォーム
 *   入力 → 確認 → 送信（Google Apps Script へ）→ 受付番号の表示
 *   受付番号による対応状況の確認
 *
 * 送信先の URL は assets/js/config.js の contactEndpoint。空のあいだは「準備中」と表示して送信させない。
 */
import { $, $$, el, config, store, debounce, copyText, fetchWithTimeout, formatJst } from '../lib/util.js';
import { validateRequest, messageFor, suggestEmail, normalizeTicket, CATEGORIES, LIMITS } from '../lib/validate.js';
import { scramble } from '../lib/fx.js';
import { sound } from '../lib/sound.js';

const DRAFT_KEY = 'shoji:contact-draft';
const TEXT_FIELDS = ['name', 'email', 'organization', 'url', 'budget', 'message'];
const ALL_FIELDS = ['category', ...TEXT_FIELDS, 'consent'];
const LABELS = {
  category: 'ご依頼の種類', name: 'お名前（本名）', email: 'メールアドレス', organization: '会社名・所属',
  url: '参考 URL', budget: 'ご予算・希望納期', message: 'ご依頼内容', consent: '個人情報の取り扱いへの同意'
};
const FOCUS_TARGET = { category: 'f-category-web', consent: 'f-consent' };
const openedAt = Date.now();
const endpoint = String(config.contactEndpoint || '').trim();
const fallback = config.fallbackContact || { label: 'X', href: 'https://x.com/' };

const fallbackLink = () => el('a', { href: fallback.href, target: '_blank', rel: 'noopener' }, fallback.label);

/* ------------------------------ 入力の読み書き ------------------------------ */
function readForm(form) {
  const data = new FormData(form);
  const text = (name) => String(data.get(name) || '');
  return {
    category: text('category'),
    name: text('name'),
    email: text('email'),
    organization: text('organization'),
    url: text('url'),
    budget: text('budget'),
    message: text('message'),
    consent: form.elements.consent.checked,
    hp: text('hp')
  };
}

function saveDraft(form) {
  const { consent, hp, ...draft } = readForm(form);
  try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft)); } catch (error) { /* 下書きを残せなくても送信はできる */ }
}

function restoreDraft(form) {
  let draft;
  try { draft = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || 'null'); } catch (error) { draft = null; }
  if (!draft || typeof draft !== 'object') return;
  for (const name of TEXT_FIELDS) {
    if (typeof draft[name] === 'string') form.elements[name].value = draft[name];
  }
  if (Object.prototype.hasOwnProperty.call(CATEGORIES, draft.category)) form.elements.category.value = draft.category;
}

function clearDraft() {
  try { sessionStorage.removeItem(DRAFT_KEY); } catch (error) { /* 何もしない */ }
}

/* ------------------------------ エラー表示 ------------------------------ */
function controlsOf(form, field) {
  if (field === 'category') return [$('#field-category')];
  return [form.elements[field]];
}

function setFieldError(form, field, code) {
  const message = $(`#error-${field}`);
  if (!message) return;
  message.textContent = code ? messageFor(field, code) : '';
  message.hidden = !code;
  for (const control of controlsOf(form, field)) {
    if (code) control.setAttribute('aria-invalid', 'true'); else control.removeAttribute('aria-invalid');
  }
}

function showErrors(form, errors, { summary = true } = {}) {
  for (const field of ALL_FIELDS) setFieldError(form, field, errors[field]);
  const box = $('#form-errors');
  const fields = ALL_FIELDS.filter((field) => errors[field]);
  if (!summary || !fields.length) { box.hidden = true; return; }
  box.replaceChildren(
    el('p', { text: `入力内容に ${fields.length} か所の不備があります。次の項目を確認してください。` }),
    el('ul', {}, fields.map((field) => el('li', {},
      el('a', { href: `#${FOCUS_TARGET[field] || `f-${field}`}` }, LABELS[field]), `: ${messageFor(field, errors[field])}`))));
  box.hidden = false;
  box.focus();
  sound.play('error');
}

/* ------------------------------ 画面の切り替え ------------------------------ */
function showStep(step) {
  $('#contact-form').hidden = step !== 'edit';
  $('#contact-confirm').hidden = step !== 'confirm';
  $('#contact-done').hidden = step !== 'done';
  for (const item of $$('#steps li')) {
    if (item.dataset.step === step) item.setAttribute('aria-current', 'step'); else item.removeAttribute('aria-current');
  }
  const heading = { edit: null, confirm: $('#confirm-title'), done: $('#done-title') }[step];
  if (heading) heading.focus({ preventScroll: true });
  $('#steps').scrollIntoView({ block: 'start', behavior: 'auto' });
}

function renderConfirm(value) {
  const rows = [
    ['category', CATEGORIES[value.category]],
    ['name', value.name],
    ['email', value.email],
    ['organization', value.organization],
    ['url', value.url],
    ['budget', value.budget],
    ['message', value.message]
  ];
  $('#confirm-list').replaceChildren(...rows.map(([field, text]) => el('div', {},
    el('dt', { text: LABELS[field] }),
    el('dd', { class: text ? 'confirm-value' : 'confirm-value muted', text: text || '（記入なし）' }))));
}

/* ------------------------------ 送信 ------------------------------ */
const SEND_ERRORS = {
  network: '送信できませんでした。通信状況を確認して、もう一度「この内容で送信する」を押してください。入力内容は残っています。',
  rate_limited: 'いま送信が集中しているため、受け付けできませんでした。数分おいてから、もう一度お試しください。',
  busy: '処理が混み合っています。少しおいてから、もう一度お試しください。',
  too_fast: '入力から送信までが短すぎたため、受け付けできませんでした。もう一度「この内容で送信する」を押してください。',
  rejected: '送信を受け付けできませんでした。時間をおいてもう一度お試しください。',
  server_error: '送信先でエラーが起きました。時間をおいてもう一度お試しください。'
};

async function postRequest(value, hp) {
  const payload = { ...value, hp, elapsedMs: Date.now() - openedAt };
  let response;
  try {
    // Apps Script は事前確認 (preflight) に応答しないため、text/plain の「単純なリクエスト」として送る
    response = await fetchWithTimeout(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
      redirect: 'follow'
    }, 30000);
  } catch (error) {
    return { ok: false, error: 'network' };
  }
  if (!response.ok) return { ok: false, error: 'server_error' };
  try {
    const data = await response.json();
    return data && typeof data === 'object' ? data : { ok: false, error: 'server_error' };
  } catch (error) {
    return { ok: false, error: 'server_error' };
  }
}

function logLine(log, text) {
  const line = el('p', { class: 'send-log__line', text });
  log.append(line);
  return line;
}

function rememberTicket(ticket) {
  const saved = store.get('tickets', []);
  const list = [ticket, ...(Array.isArray(saved) ? saved : []).filter((item) => item !== ticket)].slice(0, 5);
  store.set('tickets', list);
}

function initForm() {
  const form = $('#contact-form');
  const notice = $('#form-notice');
  if (!form) return;

  // 送信先が未設定なら、入力させる前に「準備中」と伝える
  if (!endpoint) {
    notice.append(el('p', { class: 'notice notice--warn' },
      '依頼フォームは現在準備中で、送信できません。お急ぎの場合は ', fallbackLink(), ' からご連絡ください。'));
    for (const control of Array.from(form.elements)) control.disabled = true;
    return;
  }

  let touched = new Set();
  let confirmed = null; // 確認画面に出した、整形済みの入力
  let sending = false;

  restoreDraft(form);

  const counter = $('#message-count');
  const updateCounter = () => {
    const size = Array.from(form.elements.message.value.trim()).length;
    counter.textContent = `${size} / ${LIMITS.messageMax} 文字`;
    counter.classList.toggle('is-over', size > LIMITS.messageMax);
  };
  updateCounter();

  const validateField = (field) => {
    const { errors } = validateRequest(readForm(form));
    setFieldError(form, field, errors[field]);
  };

  form.addEventListener('input', debounce(() => saveDraft(form), 400));
  form.addEventListener('input', (event) => {
    const field = event.target.name;
    if (field === 'message') updateCounter();
    // いったんエラーが出た項目は、入力のたびに確かめ直して、直ったらすぐ消す
    if (touched.has(field)) validateField(field);
  });
  form.addEventListener('focusout', (event) => {
    const field = event.target.name;
    if (!field || field === 'hp' || field === 'category' || field === 'consent') return;
    if (!event.target.value.trim() && !touched.has(field)) return; // 空のまま通り過ぎただけなら、まだ指摘しない
    touched.add(field);
    validateField(field);
    if (field === 'email') showEmailSuggestion(form);
  });
  form.addEventListener('change', (event) => {
    if (event.target.name === 'category' || event.target.name === 'consent') {
      touched.add(event.target.name);
      validateField(event.target.name);
    }
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const input = readForm(form);
    const result = validateRequest(input);
    touched = new Set(ALL_FIELDS);
    showErrors(form, result.errors);
    if (!result.ok) return;
    confirmed = { value: result.value, hp: input.hp };
    renderConfirm(result.value);
    $('#send-error').hidden = true;
    $('#send-log').hidden = true;
    showStep('confirm');
    sound.play('enter');
  });

  $('#back-to-edit').addEventListener('click', () => {
    if (sending) return;
    showStep('edit');
    form.elements.name.focus();
  });

  $('#send').addEventListener('click', async () => {
    if (sending || !confirmed) return;
    sending = true;
    const sendButton = $('#send');
    const backButton = $('#back-to-edit');
    const errorBox = $('#send-error');
    const log = $('#send-log');
    sendButton.disabled = true;
    backButton.disabled = true;
    sendButton.textContent = '送信しています...';
    errorBox.hidden = true;
    log.replaceChildren();
    log.hidden = false;

    logLine(log, '> 入力内容を確認 ... OK');
    const progress = logLine(log, '> 送信しています ');
    const frames = ['|', '/', '-', '\\'];
    let frame = 0;
    const spinner = setInterval(() => { progress.textContent = `> 送信しています ${frames[frame++ % frames.length]}`; }, 120);
    $$('#confirm-list dd').forEach((cell) => scramble(cell, { duration: 900 }));

    const result = await postRequest(confirmed.value, confirmed.hp);
    clearInterval(spinner);
    sending = false;
    sendButton.disabled = false;
    backButton.disabled = false;
    sendButton.textContent = 'この内容で送信する';

    if (result.ok && typeof result.ticket === 'string') {
      progress.textContent = '> 送信しています ... OK';
      logLine(log, `> 受付番号を発行 ... ${result.ticket}`);
      sound.play('unlock');
      rememberTicket(result.ticket);
      clearDraft();
      $('#done-ticket').textContent = result.ticket;
      $('#done-email').textContent = confirmed.value.email;
      form.reset();
      updateCounter();
      touched = new Set();
      confirmed = null;
      showStep('done');
      renderRecentTickets();
      return;
    }

    progress.textContent = '> 送信しています ... 失敗';
    sound.play('error');

    if (result.error === 'validation' && result.fields && typeof result.fields === 'object') {
      // 送信先の検査で不備が見つかった場合は、入力画面に戻して該当の項目を示す
      showStep('edit');
      showErrors(form, result.fields);
      return;
    }
    errorBox.replaceChildren(
      el('p', { text: SEND_ERRORS[result.error] || SEND_ERRORS.server_error }),
      el('p', {}, '何度試しても送れない場合は、', fallbackLink(), ' からご連絡ください。'));
    errorBox.hidden = false;
  });

  $('#copy-ticket').addEventListener('click', async (event) => {
    const ok = await copyText($('#done-ticket').textContent);
    event.currentTarget.textContent = ok ? 'コピーしました' : 'コピーできませんでした（番号を選択してコピーしてください）';
  });

  $('#check-now').addEventListener('click', () => {
    $('#status-ticket').value = $('#done-ticket').textContent;
    $('#status').scrollIntoView({ block: 'start' });
    $('#status-form').requestSubmit();
  });
}

/* メールアドレスのドメインが打ち間違いらしいときに、直した候補を出す */
function showEmailSuggestion(form) {
  const box = $('#email-suggest');
  const suggestion = suggestEmail(form.elements.email.value);
  if (!suggestion) { box.hidden = true; return; }
  box.replaceChildren('もしかして ',
    el('button', {
      class: 'link-btn', type: 'button', onclick: () => {
        form.elements.email.value = suggestion;
        box.hidden = true;
        form.elements.email.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }, suggestion),
    ' ですか？（押すと置き換えます）');
  box.hidden = false;
}

/* ------------------------------ 対応状況の確認 ------------------------------ */
const STAGES = ['受付', '内容の確認', '対応中', '完了'];
const STATUS_VIEW = {
  new: { stage: 0, text: '受け付けました。内容の確認をお待ちください。' },
  read: { stage: 1, text: '内容を確認しました。メールでのご連絡をお待ちください。' },
  in_progress: { stage: 2, text: '対応を進めています。' },
  done: { stage: 3, text: '対応が完了しました。' },
  declined: { stage: -1, text: '今回はお受けできませんでした。詳しくはメールをご確認ください。' }
};
const STATUS_ERRORS = {
  not_found: 'この受付番号は見つかりませんでした。番号に間違いがないか確認してください。',
  bad_ticket: '受付番号は REQ-XXXX-XXXX-XXXX の形です。送信後の画面に表示された番号を入力してください。',
  rate_limited: '照会が集中しています。1 分ほどおいてから、もう一度お試しください。',
  network: '確認できませんでした。通信状況を確認して、もう一度お試しください。',
  server_error: '確認中にエラーが起きました。時間をおいてもう一度お試しください。'
};

async function fetchStatus(ticket) {
  const url = new URL(endpoint);
  url.searchParams.set('action', 'status');
  url.searchParams.set('ticket', ticket);
  let response;
  try {
    response = await fetchWithTimeout(url.toString(), { redirect: 'follow' }, 20000);
  } catch (error) {
    return { ok: false, error: 'network' };
  }
  if (!response.ok) return { ok: false, error: 'server_error' };
  try {
    const data = await response.json();
    return data && typeof data === 'object' ? data : { ok: false, error: 'server_error' };
  } catch (error) {
    return { ok: false, error: 'server_error' };
  }
}

function renderStatus(result, ticket) {
  const box = $('#status-result');
  if (!result.ok) {
    box.replaceChildren(el('p', { class: 'notice notice--error', text: STATUS_ERRORS[result.error] || STATUS_ERRORS.server_error }));
    return;
  }
  const view = STATUS_VIEW[result.status] || STATUS_VIEW.new;
  const dates = [];
  if (result.receivedAt) dates.push(`受付: ${formatJst(result.receivedAt)}`);
  if (result.updatedAt && result.updatedAt !== result.receivedAt) dates.push(`最終更新: ${formatJst(result.updatedAt)}`);

  box.replaceChildren(el('div', { class: 'status-card' },
    el('p', { class: 'status-card__ticket', text: ticket }),
    view.stage >= 0
      ? el('ol', { class: 'track', 'aria-label': '対応の進み具合' }, STAGES.map((label, index) => el('li', {
        class: index < view.stage ? 'is-done' : index === view.stage ? 'is-current' : '',
        ...(index === view.stage ? { 'aria-current': 'step' } : {})
      }, label)))
      : null,
    el('p', { class: 'status-card__text', text: view.text }),
    dates.length ? el('p', { class: 'status-card__dates', text: `${dates.join(' ／ ')}（日本時間）` }) : null));
}

function renderRecentTickets() {
  const box = $('#recent-tickets');
  const saved = store.get('tickets', []);
  const tickets = (Array.isArray(saved) ? saved : []).filter((item) => normalizeTicket(item) === item);
  if (!tickets.length) { box.hidden = true; return; }
  box.replaceChildren(
    el('span', { class: 'muted', text: 'この端末から送った依頼: ' }),
    ...tickets.map((ticket) => el('button', {
      class: 'btn btn--small btn--quiet input--mono', type: 'button', onclick: () => {
        $('#status-ticket').value = ticket;
        $('#status-form').requestSubmit();
      }
    }, ticket)));
  box.hidden = false;
}

function initStatus() {
  const form = $('#status-form');
  const input = $('#status-ticket');
  const button = $('#status-submit');
  const box = $('#status-result');
  if (!form) return;

  if (!endpoint) {
    input.disabled = true;
    button.disabled = true;
    box.append(el('p', { class: 'muted', text: '依頼フォームの準備ができると、ここで状況を確認できるようになります。' }));
    return;
  }

  renderRecentTickets();
  let busy = false;

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy) return;
    const ticket = normalizeTicket(input.value);
    if (!ticket) {
      renderStatus({ ok: false, error: 'bad_ticket' });
      input.focus();
      return;
    }
    input.value = ticket;
    busy = true;
    button.disabled = true;
    box.replaceChildren(el('p', { class: 'muted', text: '確認しています...' }));
    const result = await fetchStatus(ticket);
    busy = false;
    button.disabled = false;
    renderStatus(result, ticket);
  });

  // /contact/?ticket=REQ-... で開いたら、そのまま照会する
  const fromUrl = normalizeTicket(new URLSearchParams(location.search).get('ticket'));
  if (fromUrl) {
    input.value = fromUrl;
    $('#status').scrollIntoView({ block: 'start' });
    form.requestSubmit();
  }
}

export default function initContact() {
  initForm();
  initStatus();
}
