/*
 * jwt.js — JWT（JSON Web Token）の中身を読む（LAB の「JWT デコード」で使用）
 * DOM に触らない純粋な関数。署名の検証はしません（ヘッダーとペイロードは誰でも読める、という確認用）。
 */

export class JwtError extends Error {}

function decodeSegment(segment, name) {
  if (!/^[A-Za-z0-9_-]+$/.test(segment)) throw new JwtError(`${name}に Base64URL で使えない文字が含まれています。`);
  let base64 = segment.replace(/-/g, '+').replace(/_/g, '/');
  while (base64.length % 4) base64 += '=';
  let text;
  try {
    const binary = atob(base64);
    text = new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(binary, (ch) => ch.charCodeAt(0)));
  } catch (error) {
    throw new JwtError(`${name}を Base64URL として復号できません。`);
  }
  try {
    const value = JSON.parse(text);
    if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error('not an object');
    return value;
  } catch (error) {
    throw new JwtError(`${name}は JSON のオブジェクトではありません。`);
  }
}

const TIME_CLAIMS = { exp: '有効期限 (exp)', iat: '発行日時 (iat)', nbf: '有効開始 (nbf)' };

/**
 * @param {string} token
 * @param {number} [now] 現在時刻（ミリ秒）
 * @returns {{header: object, payload: object, signature: string, times: {label: string, date: Date}[], expired: boolean|null}}
 */
export function decodeJwt(token, now = Date.now()) {
  const parts = String(token).trim().replace(/^Bearer\s+/i, '').split('.');
  if (parts.length !== 3) throw new JwtError('JWT は「ヘッダー.ペイロード.署名」の 3 つをピリオドでつないだ形です。');
  const header = decodeSegment(parts[0], 'ヘッダー');
  const payload = decodeSegment(parts[1], 'ペイロード');

  const times = [];
  for (const [claim, label] of Object.entries(TIME_CLAIMS)) {
    const value = payload[claim];
    if (typeof value === 'number' && Number.isFinite(value)) times.push({ claim, label, date: new Date(value * 1000) });
  }
  const expired = typeof payload.exp === 'number' ? payload.exp * 1000 <= now : null;

  return { header, payload, signature: parts[2], times, expired };
}
