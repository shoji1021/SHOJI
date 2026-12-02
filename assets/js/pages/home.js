/* HOME — 今日の一言、作品の抜粋、最近の活動 */
import { $, $$, el, config, store, timeAgo, fetchWithTimeout } from '../lib/util.js';
import { scramble } from '../lib/fx.js';
import { getWorksDocument } from '../lib/sitedata.js';
import { getEvents } from '../lib/github.js';
import { isSavedWord, isFreshWord } from '../lib/word.js';

/* 今日の一言（Google Apps Script が {"text": "..."} を返す）
 *   - 取得できた言葉は 1 時間このブラウザに覚えておき、その間は問い合わせない
 *   - 返事が来ないときは 1 回だけやり直す
 *   - それでも取れなければ、前に取れた言葉があればそれを出す
 */
const WORD_TIMEOUT_MS = 7000;

async function fetchWord() {
  const response = await fetchWithTimeout(config.wordEndpoint, {}, WORD_TIMEOUT_MS);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = await response.json();
  return data && data.text ? String(data.text) : '';
}

async function loadTodaysWord() {
  const target = $('#todays-word-text');
  if (!target || !config.wordEndpoint) return;
  const show = (text) => scramble(target, { text, duration: 800 });

  const saved = store.get('word', null);
  if (isFreshWord(saved)) { show(saved.text); return; }

  try {
    const text = await fetchWord().catch(() => fetchWord());
    if (text) store.set('word', { text, at: Date.now() });
    show(text || 'No Message');
  } catch (error) {
    console.error('今日の一言を取得できませんでした:', error);
    if (isSavedWord(saved)) show(saved.text);
    else target.textContent = 'Data Error';
  }
}

/* /works/ で data-featured を付けた作品カードを、そのままトップにも並べる */
async function loadFeaturedWorks() {
  const grid = $('#home-works');
  if (!grid) return;
  try {
    const doc = await getWorksDocument();
    const cards = $$('.work-card[data-featured]', doc);
    const picked = cards.length ? cards : $$('.work-card[data-work]', doc).slice(0, 4);
    for (const card of picked) {
      const copy = document.importNode(card, true);
      copy.removeAttribute('id');
      grid.append(copy);
    }
  } catch (error) {
    grid.append(el('p', { class: 'muted', text: '作品を読み込めませんでした。下のボタンから一覧をご覧ください。' }));
  }
  grid.classList.add('is-loaded'); // 読み込み待ちのあいだ確保していた高さを解放する
}

/* GitHub の最近の公開アクティビティ */
async function loadNow() {
  const list = $('#now-log');
  if (!list) return;
  try {
    const { data, stale } = await getEvents();
    list.replaceChildren();
    if (!data.length) {
      list.append(el('li', { class: 'log__empty', text: '最近の公開アクティビティはありません。' }));
      return;
    }
    for (const event of data.slice(0, 5)) {
      list.append(el('li', {},
        el('time', { datetime: event.at, title: new Date(event.at).toLocaleString('ja-JP') }, timeAgo(event.at)),
        el('span', {},
          el('b', { class: 'log__verb', text: event.verb }), ' ',
          el('a', { href: `https://github.com/${event.repo}`, target: '_blank', rel: 'noopener' }, event.repo),
          event.detail ? ` ${event.detail}` : '')));
    }
    if (stale) list.append(el('li', { class: 'log__empty', text: '（最新の取得に失敗したため、前回取得した内容を表示しています）' }));
  } catch (error) {
    list.replaceChildren(el('li', { class: 'log__empty', text: `${error.message}。しばらくしてから再読み込みしてください。` }));
  }
}

export default function initHome() {
  loadTodaysWord();
  loadFeaturedWorks();
  loadNow();
}
