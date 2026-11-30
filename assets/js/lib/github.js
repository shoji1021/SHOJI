/*
 * github.js — GitHub の公開 API からプロフィール・リポジトリ・最近の活動を取得する
 *
 * 認証なしの API は 1 時間あたり 60 回までなので、結果を 30 分間ブラウザに保存して使い回します。
 */
import { config, store, fetchWithTimeout } from './util.js';

const API = 'https://api.github.com';
const TTL_MS = 30 * 60 * 1000;

export class GitHubError extends Error {
  constructor(kind, message) {
    super(message || kind);
    this.kind = kind; // 'rate_limit' | 'not_found' | 'network' | 'http'
  }
}

async function request(path) {
  let response;
  try {
    response = await fetchWithTimeout(API + path, { headers: { Accept: 'application/vnd.github+json' } }, 12000);
  } catch (error) {
    throw new GitHubError('network', 'GitHub に接続できませんでした');
  }
  if (response.status === 403 || response.status === 429) throw new GitHubError('rate_limit', 'GitHub API の利用上限に達しました');
  if (response.status === 404) throw new GitHubError('not_found', 'GitHub のユーザーが見つかりません');
  if (!response.ok) throw new GitHubError('http', `GitHub API がエラーを返しました (${response.status})`);
  return response.json();
}

/**
 * 保存済みの結果が新しければそれを返す。取得に失敗したときは、古くても保存済みの結果があれば返す。
 * @returns {Promise<{data: any, fetchedAt: number, stale: boolean}>}
 */
async function cached(key, path, slim) {
  const saved = store.get(`gh:${key}`, null);
  if (saved && Date.now() - saved.t < TTL_MS) return { data: saved.d, fetchedAt: saved.t, stale: false };
  try {
    const data = slim(await request(path));
    const fetchedAt = Date.now();
    store.set(`gh:${key}`, { t: fetchedAt, d: data });
    return { data, fetchedAt, stale: false };
  } catch (error) {
    if (saved) return { data: saved.d, fetchedAt: saved.t, stale: true };
    throw error;
  }
}

const user = () => encodeURIComponent(config.githubUser);

export function getUser() {
  return cached('user', `/users/${user()}`, (u) => ({
    login: u.login,
    name: u.name,
    url: u.html_url,
    repos: u.public_repos,
    followers: u.followers,
    following: u.following,
    createdAt: u.created_at
  }));
}

export function getRepos() {
  return cached('repos', `/users/${user()}/repos?per_page=100&sort=pushed`, (list) => list.map((r) => ({
    name: r.name,
    url: r.html_url,
    desc: r.description || '',
    lang: r.language || '',
    stars: r.stargazers_count || 0,
    forks: r.forks_count || 0,
    fork: Boolean(r.fork),
    archived: Boolean(r.archived),
    homepage: r.homepage || '',
    createdAt: r.created_at,
    pushedAt: r.pushed_at
  })));
}

/* イベントの種類ごとに、表示に必要な分だけ取り出す */
function summarizeEvent(event) {
  const payload = event.payload || {};
  const base = { type: event.type, repo: event.repo ? event.repo.name : '', at: event.created_at };
  switch (event.type) {
    case 'PushEvent':
      return { ...base, verb: 'push', detail: payload.ref ? payload.ref.replace('refs/heads/', '') : '' };
    case 'CreateEvent':
      return { ...base, verb: 'create', detail: [payload.ref_type, payload.ref].filter(Boolean).join(' ') };
    case 'DeleteEvent':
      return { ...base, verb: 'delete', detail: [payload.ref_type, payload.ref].filter(Boolean).join(' ') };
    case 'WatchEvent':
      return { ...base, verb: 'star', detail: '' };
    case 'ForkEvent':
      return { ...base, verb: 'fork', detail: '' };
    case 'PullRequestEvent':
      return { ...base, verb: 'pull-request', detail: [payload.action, payload.number ? `#${payload.number}` : ''].filter(Boolean).join(' ') };
    case 'IssuesEvent':
      return { ...base, verb: 'issue', detail: [payload.action, payload.issue ? `#${payload.issue.number}` : ''].filter(Boolean).join(' ') };
    case 'IssueCommentEvent':
      return { ...base, verb: 'comment', detail: payload.issue ? `#${payload.issue.number}` : '' };
    case 'ReleaseEvent':
      return { ...base, verb: 'release', detail: payload.release ? payload.release.tag_name : '' };
    case 'PublicEvent':
      return { ...base, verb: 'publish', detail: '' };
    default:
      return { ...base, verb: event.type.replace(/Event$/, '').toLowerCase(), detail: '' };
  }
}

export function getEvents() {
  return cached('events', `/users/${user()}/events/public?per_page=30`, (list) => list.map(summarizeEvent));
}

/* ------------------------------ 集計（純粋な関数） ------------------------------ */

/** 言語ごとのリポジトリ数（フォークは除く）を多い順に返す */
export function languageBreakdown(repos) {
  const counts = new Map();
  for (const repo of repos) {
    if (repo.fork || !repo.lang) continue;
    counts.set(repo.lang, (counts.get(repo.lang) || 0) + 1);
  }
  const total = Array.from(counts.values()).reduce((sum, n) => sum + n, 0);
  return Array.from(counts, ([lang, count]) => ({ lang, count, share: total ? count / total : 0 }))
    .sort((a, b) => b.count - a.count || a.lang.localeCompare(b.lang));
}

export const totalStars = (repos) => repos.reduce((sum, repo) => sum + (repo.fork ? 0 : repo.stars), 0);

/**
 * 公開されている数字から「レベル」を出すお遊びの計算。
 * 経験値 = リポジトリ数×10 + スター数×5 + フォロワー数×5、レベル n に必要な累計経験値 = 10×n²。
 */
export function levelFrom({ repos = 0, stars = 0, followers = 0 }) {
  const exp = repos * 10 + stars * 5 + followers * 5;
  const level = Math.max(1, Math.floor(Math.sqrt(exp / 10)));
  const floor = 10 * level * level;
  const next = 10 * (level + 1) * (level + 1);
  return { exp, level, next, progress: Math.min(1, Math.max(0, (exp - floor) / (next - floor))) };
}
