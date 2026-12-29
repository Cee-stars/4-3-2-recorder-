/**
 * 「今日の型」の入れ物。
 *
 * 型（I ended up Ving. のような構文）は日をまたいで据え置き、お題だけ差し替える。
 * 同じ話を 3 回する 4/3/2 は、その場では流暢さが上がるが、
 * 事前⇄事後では上がらない（Hunter 2017, N=64）。
 * 上がったのは「同じ型で違う話を 3 つ」やった側だった。
 * だから残したければ、変えるのは 3 回の中ではなく、翌日の話題のほう。
 *
 * 卒業の目安を「使えた回数 3 回」にしてあるのは、
 * 長期の保持には、間違いなくできたセッションが 3 回要るという報告による
 * （Serfaty 2026 / Rawson & Dunlosky 2011）。
 * ただし元は語彙とペア学習の研究で、話す練習での検証ではない。
 */

const KEY = '432recorder.pattern.v1';

/** この回数「使えた」が溜まったら、卒業の目安とする。 */
export const GRADUATE_AT = 3;

const EMPTY = { text: '', ja: '', example: '', log: [] };

/** 保存してある型。壊れていても必ず形の揃ったものを返す。 */
export function loadPattern() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (!raw || typeof raw !== 'object') return { ...EMPTY };
    return {
      text: typeof raw.text === 'string' ? raw.text : '',
      ja: typeof raw.ja === 'string' ? raw.ja : '',
      example: typeof raw.example === 'string' ? raw.example : '',
      log: Array.isArray(raw.log) ? raw.log.filter(isEntry) : [],
    };
  } catch {
    return { ...EMPTY };
  }
}

function isEntry(x) {
  return x && typeof x === 'object' && typeof x.at === 'number';
}

export function savePattern(pattern) {
  try {
    localStorage.setItem(KEY, JSON.stringify(pattern));
  } catch {
    // 保存できなくても、その日の練習は続けられる。
  }
  return pattern;
}

/** 型を差し替える。記録は引き継がない（別の型の成績になってしまう）。 */
export function setPattern({ text, ja = '', example = '' }) {
  const next = {
    text: String(text ?? '').trim(),
    ja: String(ja ?? '').trim(),
    example: String(example ?? '').trim(),
    log: [],
  };
  return savePattern(next);
}

export function clearPattern() {
  return savePattern({ ...EMPTY });
}

export function hasPattern(pattern = loadPattern()) {
  return !!pattern.text;
}

/** セッション 1 回ぶんの結果を足す。used は「その型を使えたか」の二値。 */
export function recordUse({ topic = '', used = false }, pattern = loadPattern()) {
  if (!pattern.text) return pattern;
  const next = { ...pattern, log: [...pattern.log, { at: Date.now(), topic, used: !!used }] };
  return savePattern(next);
}

/** 使えた回数。星の数ではなく○×だけを数える。
 *  出来栄えの自己採点は当てにならない（下手なときほど過大評価する。
 *  Trofimovich, Isaacs & Kennedy 2016, N=134）。
 *  「使ったか使わなかったか」なら本人でも見分けられる二値の事実確認。 */
export function usedCount(pattern = loadPattern()) {
  return pattern.log.filter(e => e.used).length;
}

/** この型で練習した日数（同じ日に複数回やっても 1 日と数える）。 */
export function dayCount(pattern = loadPattern()) {
  return new Set(pattern.log.map(e => dayKey(e.at))).size;
}

/** この型でもう使ったお題。お題を差し替えるとき、同じものを避けるために使う。 */
export function usedTopics(pattern = loadPattern()) {
  return pattern.log.map(e => e.topic).filter(Boolean);
}

export function isGraduated(pattern = loadPattern()) {
  return usedCount(pattern) >= GRADUATE_AT;
}

function dayKey(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}
