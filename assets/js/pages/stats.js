/* STATS — GitHub のライブ統計 */
import { $, el, reducedMotion, timeAgo } from '../lib/util.js';
import { getUser, getRepos, getEvents, languageBreakdown, totalStars, levelFrom } from '../lib/github.js';

/** 数字が 0 から駆け上がる */
function countUp(node, to, duration = 900) {
  if (reducedMotion() || to <= 0) { node.textContent = String(to); return; }
  const start = performance.now();
  const frame = (now) => {
    const progress = Math.min(1, (now - start) / duration);
    const eased = 1 - Math.pow(1 - progress, 3);
    node.textContent = String(Math.round(to * eased));
    if (progress < 1) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

function accountAge(createdAt, now = new Date()) {
  const created = new Date(createdAt);
  let months = (now.getFullYear() - created.getFullYear()) * 12 + (now.getMonth() - created.getMonth());
  if (now.getDate() < created.getDate()) months--;
  months = Math.max(0, months);
  const years = Math.floor(months / 12);
  const rest = months % 12;
  if (!years) return `${rest}か月`;
  return rest ? `${years}年${rest}か月` : `${years}年`;
}

function renderSummary(user, repos) {
  const stars = totalStars(repos);
  const level = levelFrom({ repos: user.repos, stars, followers: user.followers });

  countUp($('#stat-level'), level.level);
  countUp($('#stat-repos'), user.repos);
  countUp($('#stat-stars'), stars);
  countUp($('#stat-followers'), user.followers);
  $('#stat-age').textContent = accountAge(user.createdAt);
  $('#stat-exp').textContent = `EXP ${level.exp} / ${level.next}（次のレベルまで ${level.next - level.exp}）`;

  const percent = Math.round(level.progress * 100);
  $('#stat-exp-meter').setAttribute('aria-valuenow', String(percent));
  // 幅は CSS 変数で渡す（描画後に入れることで、0 から伸びる動きになる）
  requestAnimationFrame(() => $('#stat-exp-fill').style.setProperty('--w', `${percent}%`));
}

function renderLanguages(repos) {
  const list = $('#lang-bars');
  const languages = languageBreakdown(repos).slice(0, 8);
  list.replaceChildren();
  if (!languages.length) {
    list.append(el('li', { class: 'muted', text: '言語の情報がありません。' }));
    return;
  }
  const max = languages[0].count;
  const fills = [];
  for (const language of languages) {
    const fill = el('span', { class: 'bar__fill' });
    fills.push([fill, (language.count / max) * 100]);
    list.append(el('li', { class: 'bar' },
      el('span', { class: 'bar__label', text: language.lang }),
      el('span', { class: 'bar__track', 'aria-hidden': 'true' }, fill),
      el('span', { class: 'bar__value', text: `${language.count} 件（${Math.round(language.share * 100)}%）` })));
  }
  requestAnimationFrame(() => fills.forEach(([fill, width]) => fill.style.setProperty('--w', `${width}%`)));
}

function renderActivity(events, stale) {
  const list = $('#activity-log');
  list.replaceChildren();
  if (!events.length) {
    list.append(el('li', { class: 'log__empty', text: '最近の公開アクティビティはありません。' }));
    return;
  }
  for (const event of events.slice(0, 15)) {
    list.append(el('li', {},
      el('time', { datetime: event.at, title: new Date(event.at).toLocaleString('ja-JP') }, timeAgo(event.at)),
      el('span', {},
        el('b', { class: 'log__verb', text: event.verb }), ' ',
        el('a', { href: `https://github.com/${event.repo}`, target: '_blank', rel: 'noopener' }, event.repo),
        event.detail ? ` ${event.detail}` : '')));
  }
  if (stale) list.append(el('li', { class: 'log__empty', text: '（最新の取得に失敗したため、前回取得した内容を表示しています）' }));
}

function showError(selector, message, tag = 'li') {
  $(selector).replaceChildren(el(tag, { class: 'muted', text: `${message}。しばらくしてから再読み込みしてください。下のカードは引き続き表示されます。` }));
}

export default async function initStats() {
  const [user, repos, events] = await Promise.allSettled([getUser(), getRepos(), getEvents()]);

  if (user.status === 'fulfilled' && repos.status === 'fulfilled') {
    renderSummary(user.value.data, repos.value.data);
  } else {
    const reason = (user.reason || repos.reason);
    $('#stat-note').textContent = `${reason.message}。しばらくしてから再読み込みしてください。`;
  }

  if (repos.status === 'fulfilled') renderLanguages(repos.value.data);
  else showError('#lang-bars', repos.reason.message);

  if (events.status === 'fulfilled') renderActivity(events.value.data, events.value.stale);
  else showError('#activity-log', events.reason.message);
}
