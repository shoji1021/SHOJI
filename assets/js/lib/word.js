/*
 * 「今日の一言」を、このブラウザにしばらく覚えておくための判定
 *
 * 送信先（Google Apps Script）は応答に 2 秒ほどかかり、まれに返事が来ないことがある。
 * 取得できた言葉を覚えておけば、トップページを開き直すたびに問い合わせずに済み、
 * 取得に失敗したときも前回の言葉を出せる。
 */

/** 問い合わせずに使い回す時間 */
export const WORD_TTL_MS = 60 * 60 * 1000;

const MAX_LENGTH = 500;
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const jstDay = (time) => new Date(time + JST_OFFSET_MS).toISOString().slice(0, 10);

/** 覚えておいた値が、形として正しいか（壊れた値は使わない） */
export function isSavedWord(saved) {
  return Boolean(saved) && typeof saved === 'object'
    && typeof saved.text === 'string' && saved.text.length > 0 && saved.text.length <= MAX_LENGTH
    && Number.isFinite(saved.at);
}

/** 問い合わせずに使ってよいか: 取得から 1 時間以内で、日付（日本時間）が変わっていないもの */
export function isFreshWord(saved, now = Date.now()) {
  return isSavedWord(saved)
    && saved.at <= now && now - saved.at < WORD_TTL_MS
    && jstDay(saved.at) === jstDay(now);
}
