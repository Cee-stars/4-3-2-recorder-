/**
 * 画面まわりの配線。
 * 準備 → セッション（4分/休憩/3分/休憩/2分）→ 結果 → 履歴。
 */

import {
  MAX_MEMO_WORDS, DEFAULT_SETTINGS,
  buildPhases, loadSettings, saveSettings, clamp, MODES,
} from './config.js';
import { findTopic, loadRecent, pickTopic, rememberTopic, sampleTopics } from './topics.js';
import {
  loadPattern, savePattern, setPattern, clearPattern, recordUse,
  usedCount, dayCount, usedTopics, isGraduated, GRADUATE_AT,
} from './pattern.js';
import { Session, formatClock, formatDuration } from './session.js';
import { Mic, Chime, isRecordingSupported, extensionFor } from './audio.js';
import { Transcriber, isSpeechSupported, countWords } from './speech.js';
import {
  putSession, getSession, deleteSession, clearSessions, listSessions, estimateUsage,
} from './storage.js';
import { exportSessions, importFile, fileNameFor, download, formatSize } from './transfer.js';

const $ = sel => document.querySelector(sel);
const RING_LENGTH = 2 * Math.PI * 92;

const state = {
  settings: loadSettings(),
  pattern: loadPattern(),
  memo: [],
  gaps: [],
  session: null,      // 進行中の Session
  record: null,       // 保存用のセッション記録
  viewing: null,      // 結果画面に出しているセッション
  urls: [],           // 後始末する Object URL
  wakeLock: null,
  levelRaf: 0,
};

const mic = new Mic();
const chime = new Chime();
let transcriber = null;

/* ---------------- 画面の高さ ---------------- */

/**
 * iOS Safari では position:fixed の高さがツールバーの出入りに追従せず、
 * スタートボタンの下に余白が残ることがある。
 * 実際に見えている高さを測って CSS に渡す。
 */
let viewportRaf = 0;
function syncViewportHeight() {
  // スクロール中に何度も呼ばれるため、1 フレームに 1 回だけ反映する。
  if (viewportRaf) return;
  viewportRaf = requestAnimationFrame(() => {
    viewportRaf = 0;
    const root = document.documentElement;
    const viewport = window.visualViewport;
    const layout = window.innerHeight;
    const visible = Math.round(viewport?.height ?? layout);

    // キーボードが出ると visualViewport だけが縮む。そこに画面全体を合わせると
    // カードもボタンも潰れてしまうので、広がる方向にだけ追従する。
    const height = Math.max(layout, visible);
    if (height > 0) root.style.setProperty('--app-height', `${height}px`);

    // キーボードで隠れるぶんは余白として確保し、中身をスクロールで届くようにする。
    const keyboard = Math.max(0, layout - visible - Math.round(viewport?.offsetTop ?? 0));
    root.style.setProperty('--keyboard', `${keyboard}px`);
  });
}

/** キーボードに隠れないよう、入力欄を見える位置まで送る。 */
function keepFocusVisible(event) {
  const target = event.target;
  if (!(target instanceof HTMLInputElement || target instanceof HTMLSelectElement)) return;
  setTimeout(() => target.scrollIntoView({ block: 'center', behavior: 'smooth' }), 300);
}

function watchViewportHeight() {
  syncViewportHeight();
  window.addEventListener('resize', syncViewportHeight);
  window.addEventListener('orientationchange', () => setTimeout(syncViewportHeight, 200));
  window.visualViewport?.addEventListener('resize', syncViewportHeight);
  // ツールバーの出入りはスクロール中に起きるので、その間も合わせ続ける。
  window.visualViewport?.addEventListener('scroll', syncViewportHeight);
  window.addEventListener('pageshow', syncViewportHeight);
  document.addEventListener('focusin', keepFocusVisible);
}

/* ---------------- 画面切り替え ---------------- */

function show(id) {
  document.querySelectorAll('.screen').forEach(el => el.classList.toggle('is-active', el.id === id));
  document.querySelector(`#${id} .scroll`)?.scrollTo(0, 0);
}

let toastTimer = 0;
function toast(message) {
  const el = $('#toast');
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
}

function releaseUrls() {
  state.urls.forEach(URL.revokeObjectURL);
  state.urls = [];
}

function objectUrl(blob) {
  const url = URL.createObjectURL(blob);
  state.urls.push(url);
  return url;
}

/* ---------------- 準備画面 ---------------- */

/* ----- お題 ----- */

/** 入力欄の中身に合う日本語の読みを出す。自分で打った話題のときは何も出さない。 */
function renderTopicJa() {
  const line = $('#topic-ja');
  if (!line) return;
  const topic = findTopic($('#input-topic').value);
  line.textContent = topic ? topic.ja : '';
  line.hidden = !topic;
}

/** ボタンの文字。1 つ目が入ったあとは「別のお題」の方が何が起きるか伝わる。 */
function renderPickLabel() {
  const label = $('#btn-pick-label');
  if (!label) return;
  label.textContent = $('#input-topic').value.trim() ? '別のお題にする' : 'お題を決めてもらう';
}

/** お題を 1 つ入れる。入れたぶんは「直近」に積んで、すぐには戻ってこないようにする。 */
function setTopic(topic) {
  if (!topic) return;
  $('#input-topic').value = topic.en;
  rememberTopic(topic.en);
  renderTopicJa();
  renderPickLabel();
}

/** 勝手に決める。直近に出たものは避ける。 */
function autoPickTopic() {
  // 型で回すときは、その型でもう使ったお題も避ける。同じ型と同じ話の
  // 組み合わせを繰り返すと、同一反復に戻ってしまい、次の日に残らない。
  const recent = state.settings.mode === 'pattern'
    ? [...loadRecent(), ...usedTopics(state.pattern)]
    : loadRecent();
  const topic = pickTopic({ recent });
  if (!topic) return;
  setTopic(topic);
}

/** 候補は毎回引き直す。固定の 6 件だと、数日で全部見覚えのある顔になる。 */
function renderTopicSuggestions() {
  const box = $('#topic-suggestions');
  box.innerHTML = '';
  sampleTopics().forEach(topic => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chip';
    chip.textContent = topic.en;
    chip.title = topic.ja;
    chip.addEventListener('click', () => setTopic(topic));
    box.appendChild(chip);
  });
}

function renderMemo() {
  const box = $('#memo-list');
  box.innerHTML = '';
  state.memo.forEach((word, i) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chip';
    chip.innerHTML = `<span></span><span class="x">×</span>`;
    chip.firstElementChild.textContent = word;
    chip.title = '削除';
    chip.addEventListener('click', () => {
      state.memo.splice(i, 1);
      renderMemo();
    });
    box.appendChild(chip);
  });
  $('#memo-count').textContent = String(state.memo.length);
  $('#input-memo').disabled = state.memo.length >= MAX_MEMO_WORDS;
  $('#btn-add-memo').disabled = state.memo.length >= MAX_MEMO_WORDS;
}

/** モードの札。既定は 4/3/2。選び直すと進行表も入れ替わる。 */
function renderModePicker() {
  const box = $('#mode-picker');
  if (!box) return;
  box.innerHTML = '';
  MODES.forEach(mode => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chip';
    chip.dataset.mode = mode.id;
    chip.setAttribute('aria-pressed', String(state.settings.mode === mode.id));
    chip.textContent = mode.name;
    chip.addEventListener('click', () => {
      if (state.settings.mode === mode.id) return;
      state.settings.mode = mode.id;
      saveSettings(state.settings);
      renderModePicker();
      renderPlan();
      applyModeToSetup();
    });
    box.appendChild(chip);
  });
  const hint = $('#mode-hint');
  if (hint) hint.textContent = MODES.find(m => m.id === state.settings.mode)?.hint ?? '';
}

/** モードごとに、準備画面で使わないものを伏せる。 */
function applyModeToSetup() {
  const solo = state.settings.mode === 'solo';
  const card = $('#pattern-card');
  if (card) card.hidden = state.settings.mode !== 'pattern';
  renderPattern();
  renderWhy();
  const sw = $('#toggle-transcribe')?.closest('.switch');
  // 文字起こしはこのモードでは出さない。1分→1分では words/min が語数に
  // 退化し、弱点（組み立て）ではなく流暢さの側を褒める。iOS では
  // 音声認識が録音を止めてしまう端末もある。
  if (sw) sw.hidden = solo;
  if (solo && state.settings.transcribe) {
    state.settings.transcribe = false;
    saveSettings(state.settings);
    const t = $('#toggle-transcribe');
    if (t) t.checked = false;
  }
}

/** 「今日の型」の欄と、そこまでの成績。
 *
 * 出すのは「この型で何日目か」と「使えた回数」だけ。星や点数は出さない。
 * 出来栄えの自己採点は当てにならず、下手なときほど過大評価する
 * （Trofimovich, Isaacs & Kennedy 2016, N=134）。
 * 「使ったか使わなかったか」なら本人でも見分けられる二値の事実確認なので、
 * これだけを数える。
 */
function renderPattern() {
  const input = $('#input-pattern');
  if (!input) return;
  const p = state.pattern;
  if (document.activeElement !== input) input.value = p.text;
  const ex = $('#input-pattern-example');
  if (ex && document.activeElement !== ex) ex.value = p.example;

  const status = $('#pattern-status');
  const clear = $('#btn-clear-pattern');
  if (!p.text) {
    if (status) status.hidden = true;
    if (clear) clear.hidden = true;
    return;
  }
  const used = usedCount(p);
  const days = dayCount(p);
  const left = Math.max(0, GRADUATE_AT - used);
  if (status) {
    status.hidden = false;
    status.textContent = isGraduated(p)
      ? `この型で ${days} 日・使えた ${used} 回。卒業の目安に届いています`
      : `この型で ${days} 日・使えた ${used} 回（あと ${left} 回で卒業の目安）`;
    status.classList.toggle('is-done', isGraduated(p));
  }
  if (clear) clear.hidden = false;
}

/** 入力欄から型を取り込む。本文が変われば別の型なので、成績は引き継がない。 */
function commitPattern() {
  const text = $('#input-pattern').value.trim();
  const example = $('#input-pattern-example').value.trim();
  if (text === state.pattern.text && example === state.pattern.example) return;
  if (text !== state.pattern.text) {
    // 本文が変わった＝別の型。前の型の成績を持ち越すと、別物の回数を数えることになる。
    state.pattern = setPattern({ text, example });
  } else {
    // お手本を直しただけ。型は同じなので成績はそのまま残す。
    state.pattern = savePattern({ ...state.pattern, example });
  }
  renderPattern();
}

/** 「なぜこの順番なのか」。思いつきと根拠のあるものを混ぜない。 */
const WHY = {
  '432': [
    '同じ話を3回、時間を削っていくと流暢さが上がる（Thai & Boers 2016, N=20）。',
    'ただし時間に追われると、前の回をほぼ丸写しする人が多い。正確さは上がらない。そこを直したのが「型で回す」。',
  ],
  solo: [
    '直す所を1つに絞るのは、指示が複雑だと流暢さのほうを失うため（Nielson & DeKeyser 2019）。',
  ],
  pattern: [
    '準備は1分。0秒／30秒／1分／2分／3分／5分を比べて、1分が有意な改善の閾値だった。30秒では足りず、5分では効果が逓減する（Li, Chen & Sun 2015）。',
    '録音中は型を画面から消す。話しながら形に注意を向けると正確さは上がるが、流暢さが落ちる（Ahmadian 2012, N=45）。4/3/2 の目的は流暢さ。',
    '見比べは1回目の後に1度だけ。「どこを見るか」を指定した問いを付けた群だけが伸びた。「自分で気づけ」の群は効果ゼロ（Campbell 2022, N=36）。',
    '2回目と3回目のあいだには何も挟まない。工程を足しすぎると、正確さの代償に流暢さが落ちる（Khezrlou 2024, N=94）。',
    '型は据え置き、お題だけ変える。同じ話を3回はその場だけ、同じ型で違う話は次の日に残った（Hunter 2017, N=64）。',
  ],
};

function renderWhy() {
  const box = $('#why-list');
  if (!box) return;
  box.innerHTML = '';
  (WHY[state.settings.mode] ?? []).forEach(line => {
    const p = document.createElement('p');
    p.textContent = line;
    box.appendChild(p);
  });
}

function renderPlan() {
  const list = $('#plan-preview');
  list.innerHTML = '';
  buildPhases(state.settings).forEach(phase => {
    const li = document.createElement('li');
    if (!phase.records) li.classList.add('is-break');
    const t = document.createElement('span');
    t.className = 't';
    t.textContent = phase.label;
    const d = document.createElement('span');
    d.className = 'd';
    d.textContent = phase.cue;
    li.append(t, d);
    list.appendChild(li);
  });
}

function renderChips(container, words) {
  container.innerHTML = '';
  words.forEach(word => {
    const chip = document.createElement('span');
    chip.className = 'chip';
    chip.textContent = word;
    container.appendChild(chip);
  });
}

function addMemoWord() {
  const input = $('#input-memo');
  const word = input.value.trim();
  if (!word) return;
  if (state.memo.length >= MAX_MEMO_WORDS) {
    toast(`メモは ${MAX_MEMO_WORDS} 単語までです`);
    return;
  }
  state.memo.push(word);
  input.value = '';
  renderMemo();
}

function checkEnvironment() {
  const note = $('#mic-note');
  const problems = [];
  if (!window.isSecureContext) {
    problems.push('このページは https（または localhost）で開かないとマイクを使えません。');
  }
  if (!isRecordingSupported()) {
    problems.push('このブラウザは録音に対応していません。タイマーとしては使えます。');
  }
  if (!isSpeechSupported()) {
    $('#toggle-transcribe').checked = false;
    $('#toggle-transcribe').disabled = true;
    state.settings.transcribe = false;
    $('#toggle-transcribe').closest('.switch').querySelector('small').textContent =
      'この端末は音声認識に対応していません。録音だけ行います。';
  }
  note.hidden = problems.length === 0;
  note.textContent = problems.join(' ');
}

/* ---------------- 画面の見た目（セッション中） ---------------- */

function setRing(fraction) {
  $('#ring-bar').style.strokeDashoffset = String(RING_LENGTH * (1 - clamp(fraction, 0, 1)));
}

function stopLevelMeter() {
  cancelAnimationFrame(state.levelRaf);
  state.levelRaf = 0;
  $('#level-bar').style.width = '0%';
}

function startLevelMeter() {
  const bar = $('#level-bar');
  const loop = () => {
    bar.style.width = `${Math.round(mic.level() * 100)}%`;
    state.levelRaf = requestAnimationFrame(loop);
  };
  stopLevelMeter();
  state.levelRaf = requestAnimationFrame(loop);
}

let breatheTimer = 0;
function startBreathing() {
  // 8 秒周期のアニメーションに合わせて 4 秒ごとに文字を切り替える。
  const el = $('#breathe-text');
  let inhale = true;
  el.textContent = '吸って';
  clearInterval(breatheTimer);
  breatheTimer = setInterval(() => {
    inhale = !inhale;
    el.textContent = inhale ? '吸って' : '吐いて';
  }, 4000);
}

function stopBreathing() {
  clearInterval(breatheTimer);
  breatheTimer = 0;
}

function renderGapList(target, words, { editable }) {
  target.innerHTML = '';
  words.forEach((word, i) => {
    const li = document.createElement('li');
    const span = document.createElement('span');
    span.className = 'word';
    span.textContent = word;
    const link = document.createElement('a');
    link.href = `https://www.google.com/search?q=${encodeURIComponent(`${word} 意味 英語`)}`;
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = '調べる';
    li.append(span, link);
    if (editable) {
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'del';
      del.textContent = '×';
      del.setAttribute('aria-label', `${word} を削除`);
      del.addEventListener('click', () => {
        state.gaps.splice(i, 1);
        renderGapList(target, state.gaps, { editable: true });
      });
      li.appendChild(del);
    }
    target.appendChild(li);
  });
}

/* ---------------- セッション ---------------- */

async function requestWakeLock() {
  if (!navigator.wakeLock) return;
  try {
    state.wakeLock = await navigator.wakeLock.request('screen');
  } catch { /* 取れなくても進行に支障はない */ }
}

function releaseWakeLock() {
  state.wakeLock?.release().catch(() => {});
  state.wakeLock = null;
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && state.session && !state.session.finished) {
    requestWakeLock();
  }
});

async function startSession() {
  const topic = $('#input-topic').value.trim();
  if (!topic) {
    toast('まず話題を一つ決めましょう');
    $('#input-topic').focus();
    return;
  }
  if (state.settings.mode === 'pattern') {
    commitPattern();
    if (!state.pattern.text) {
      toast('今日の型を一つ入れてください');
      $('#input-pattern').focus();
      return;
    }
  }

  await chime.unlock();

  if (isRecordingSupported()) {
    try {
      await mic.open({ raw: state.settings.mode === 'solo' });
    } catch (err) {
      const denied = err?.name === 'NotAllowedError' || err?.name === 'SecurityError';
      toast(denied ? 'マイクが使えないので録音なしで進めます' : '録音を開始できませんでした');
    }
  }

  state.gaps = [];
  state.record = {
    id: `s_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    createdAt: Date.now(),
    topic,
    pattern: state.settings.mode === 'pattern' ? state.pattern.text : '',
    memo: [...state.memo],
    rounds: [],
    gaps: [],
    settings: {
      roundMinutes: [...state.settings.roundMinutes],
      breakMinutes: state.settings.breakMinutes,
    },
  };

  chime.enabled = state.settings.sound;
  renderChips($('#session-memo'), state.memo);
  renderGapList($('#gap-list'), state.gaps, { editable: true });
  $('#live-transcript').innerHTML = '';

  state.session = new Session(state.settings, {
    onPhaseStart: enterPhase,
    onTick: tickPhase,
    onHold: holdPhase,
    onPhaseEnd: leavePhase,
    onFinish: finishSession,
  });

  requestWakeLock();
  show('screen-session');
  state.session.start();
}

async function enterPhase(phase) {
  const stage = $('#stage');
  stage.classList.remove('is-final');
  // 見比べは読んで書く工程なので、時計を小さくして場所を空ける。
  stage.classList.toggle('is-compare', phase.compare === true);
  $('#phase-badge').textContent = phase.label;
  $('#cue').textContent = phase.cue;
  setRing(1);
  $('#clock').textContent = formatClock(phase.ms);
  $('#btn-skip').textContent = phase.skipLabel ?? (phase.records ? 'このラウンドを終える' : '次のラウンドへ');

  const isRound = phase.records === true;
  const isSilentBreak = phase.breathe === true;

  $('#pattern-panel').hidden = phase.showPattern !== true;
  if (phase.showPattern) fillPatternPanel();
  $('#compare-panel').hidden = phase.compare !== true;
  if (phase.compare) fillComparePanel();
  $('#break-notes').hidden = phase.notes !== true;
  $('#break-breathe').hidden = !isSilentBreak;
  if (isSilentBreak) startBreathing(); else stopBreathing();
  // 2 回目の休憩は「何も見ない」ので、メモも指示も伏せる。
  $('#session-memo').hidden = !(phase.showMemo ?? isRound);
  // 休憩はパネル側に同じ文言の見出しがあるため、上の一文は出さない（二重表示になる）。
  $('#cue').hidden = phase.hideCue === true;
  $('#level-wrap').hidden = !isRound;

  const wantsTranscript = isRound && state.settings.transcribe && isSpeechSupported();
  $('#live-transcript').hidden = !wantsTranscript;
  if (wantsTranscript) $('#live-transcript').innerHTML = '';

  if (!isRound) {
    $('#rec-indicator').classList.remove('is-on');
    stopLevelMeter();
    return;
  }

  // 着信などでマイクを取り上げられていることがあるので、ラウンドのたびに確かめて
  // 必要なら取り直す。2・3 ラウンド目が無音で終わるのを防ぐ。
  if (!mic.active && isRecordingSupported()) {
    try {
      await mic.open({ raw: state.settings.mode === 'solo' });
    } catch { /* 取れなければ録音なしで続ける */ }
  }

  if (mic.active) {
    try {
      mic.startRound();
      $('#rec-indicator').classList.add('is-on');
      startLevelMeter();
    } catch {
      toast('このラウンドは録音できませんでした');
    }
  } else {
    toast('マイクが使えないため、このラウンドは録音しません');
  }

  if (wantsTranscript) {
    transcriber = new Transcriber(state.settings.lang);
    transcriber.onUpdate = (final, interim) => {
      const box = $('#live-transcript');
      box.innerHTML = '';
      box.append(document.createTextNode(final ? `${final} ` : ''));
      const span = document.createElement('span');
      span.className = 'interim';
      span.textContent = interim;
      box.appendChild(span);
      box.scrollTop = box.scrollHeight;
    };
    transcriber.start();
  }
}

/** 準備の工程に型を出す。録音するフェーズでは出さない。 */
function fillPatternPanel() {
  $('#pattern-panel-text').textContent = state.pattern.text;
  const ex = $('#pattern-panel-example');
  ex.hidden = !state.pattern.example;
  ex.textContent = state.pattern.example ? `お手本：${state.pattern.example}` : '';
}

/** 見比べの工程。自分の1回目の録音とお手本を並べ、問いを固定で出す。
 *  問いを付けないと効果が出ないので、ここは省けない（Campbell 2022）。 */
function fillComparePanel() {
  const round = state.record?.rounds?.[0];
  const audio = $('#compare-audio');
  if (round?.blob) {
    audio.src = objectUrl(round.blob);
    audio.hidden = false;
  } else {
    audio.removeAttribute('src');
    audio.hidden = true;
  }
  const ex = $('#compare-example');
  ex.hidden = !state.pattern.example;
  ex.textContent = state.pattern.example ? `お手本：${state.pattern.example}` : '';
  renderGapList($('#notice-list'), state.gaps, { editable: true });
}

function tickPhase(remaining, phase, second) {
  $('#clock').textContent = formatClock(remaining);
  setRing(remaining / phase.ms);
  if (second <= 10 && second > 0) {
    $('#stage').classList.add('is-final');
    if (phase.tick) chime.tick();
  }
}

function holdPhase() {
  $('#clock').textContent = '0:00';
  $('#phase-badge').textContent = '準備ができたら次へ';
  chime.roundEnd();
}

async function leavePhase(phase, { elapsedMs }) {
  // 録音しないフェーズは、ここで引き返す。`type !== 'break'` で見ていると、
  // 録音しない新しい工程まで「ラウンドが終わった」扱いになり、
  // 中身のない偽のラウンドが記録に入る。
  if (!phase.records) {
    if (phase.keepGaps) state.record.gaps = [...state.gaps];
    return;
  }

  stopLevelMeter();
  $('#rec-indicator').classList.remove('is-on');

  const transcript = transcriber ? transcriber.stop() : '';
  transcriber = null;

  const recording = await mic.stopRound();
  const durationMs = recording?.durationMs ?? elapsedMs;

  state.record.rounds.push({
    index: phase.index,
    plannedMs: phase.ms,
    durationMs,
    blob: recording?.blob ?? null,
    mime: recording?.mime ?? '',
    transcript,
    words: countWords(transcript),
  });

  // iOS はバックグラウンドのページを容赦なく捨てる。12 分のセッションの
  // 途中で落ちても録音が残るよう、ラウンドが終わるたびに保存しておく。
  await saveProgress();

  const isLast = phase.last === true;
  if (isLast) chime.sessionEnd(); else chime.roundEnd();
}

/** 途中経過を保存する。最後まで終わったものと区別できるよう partial を立てる。 */
async function saveProgress() {
  if (!state.record) return;
  try {
    await putSession({ ...state.record, gaps: [...state.gaps], partial: true });
  } catch {
    toast('保存できませんでした（空き容量を確認してください）');
  }
}

async function finishSession() {
  stopBreathing();
  releaseWakeLock();
  mic.close();
  state.session = null;
  state.record.gaps = [...state.gaps];
  state.record.partial = false;

  try {
    await putSession(state.record);
  } catch {
    toast('保存できませんでした（空き容量を確認してください）');
  }
  renderResult(state.record);
  show('screen-result');
}

function abortSession() {
  if (!state.session) return;
  if (!confirm('セッションを中断しますか？ここまでの録音は保存されません。')) return;
  state.session.abort();
  state.session = null;
  stopBreathing();
  if (state.record) deleteSession(state.record.id).catch(() => {});
  state.record = null;
  transcriber?.stop();
  transcriber = null;
  stopLevelMeter();
  $('#rec-indicator').classList.remove('is-on');
  mic.stopRound().finally(() => mic.close());
  releaseWakeLock();
  show('screen-setup');
}

/* ---------------- 結果画面 ---------------- */

function renderResult(record) {
  releaseUrls();
  state.viewing = record;

  $('#result-title').textContent = record.id === state.record?.id ? 'お疲れさま' : '記録';
  $('#result-topic').textContent = record.topic;
  $('#result-date').textContent = new Date(record.createdAt).toLocaleString('ja-JP', {
    year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit',
  });
  renderChips($('#result-memo'), record.memo || []);

  // スピード比較（文字起こしがあるときだけ）
  const withWords = (record.rounds || []).filter(r => r.words > 0);
  const speedCard = $('#result-speed-card');
  speedCard.hidden = withWords.length < 2;
  if (!speedCard.hidden) {
    const wpms = record.rounds.map(r => (r.durationMs > 0 ? (r.words / (r.durationMs / 60_000)) : 0));
    const max = Math.max(...wpms, 1);
    const bars = $('#result-bars');
    bars.innerHTML = '';
    wpms.forEach((wpm, i) => {
      const row = document.createElement('div');
      row.className = 'bar-row';
      row.innerHTML = `<span class="lbl"></span><span class="track"><span class="fill"></span></span><span class="val"></span>`;
      row.querySelector('.lbl').textContent = `R${i + 1}`;
      row.querySelector('.fill').style.width = `${Math.round((wpm / max) * 100)}%`;
      row.querySelector('.val').textContent = `${Math.round(wpm)} wpm`;
      bars.appendChild(row);
    });
    const first = wpms[0];
    const last = wpms.at(-1);
    $('#result-speed-note').textContent = first > 0 && last > 0
      ? (last >= first
        ? `1 → 3 ラウンドで ${Math.round(((last / first) - 1) * 100)}% 速くなりました。`
        : '同じ内容をゆっくり整理できたラウンドでした。次は少し速く。')
      : '';
  }

  // 各ラウンド
  const box = $('#result-rounds');
  box.innerHTML = '';
  (record.rounds || []).forEach(round => {
    const card = document.createElement('div');
    card.className = 'card round-card';

    const head = document.createElement('div');
    head.className = 'round-head';
    const title = document.createElement('h3');
    title.textContent = `${round.index + 1}ラウンド目`;
    const meta = document.createElement('span');
    meta.className = 'meta';
    meta.textContent = [
      formatDuration(round.durationMs),
      round.words ? `${round.words} words` : '',
    ].filter(Boolean).join(' ・ ');
    head.append(title, meta);
    card.appendChild(head);

    if (round.blob) {
      const url = objectUrl(round.blob);
      const audio = document.createElement('audio');
      audio.controls = true;
      audio.preload = 'metadata';
      audio.src = url;
      card.appendChild(audio);

      const row = document.createElement('div');
      row.className = 'row';
      const dl = document.createElement('a');
      dl.className = 'btn btn-ghost';
      dl.style.textAlign = 'center';
      dl.style.textDecoration = 'none';
      dl.href = url;
      dl.download = `432_${new Date(record.createdAt).toISOString().slice(0, 10)}_R${round.index + 1}.${extensionFor(round.mime)}`;
      dl.textContent = '音声を保存';
      row.appendChild(dl);
      card.appendChild(row);
    } else {
      const p = document.createElement('p');
      p.className = 'hint';
      p.style.margin = '0';
      p.textContent = '録音なし（タイマーのみ）';
      card.appendChild(p);
    }

    if (round.transcript) {
      const t = document.createElement('div');
      t.className = 'transcript';
      t.textContent = round.transcript;
      card.appendChild(t);
    }

    box.appendChild(card);
  });

  // 型の○×は、その場で記録したセッションにだけ出す。履歴から開いた
  // 古いセッションに出すと、何日も前の記憶で押すことになる。
  const live = record.pattern && record === state.record;
  $('#result-pattern-card').hidden = !live;
  if (live) {
    $('#result-pattern-text').textContent = record.pattern;
    $('#result-pattern-after').hidden = true;
    $('#btn-used-yes').disabled = false;
    $('#btn-used-no').disabled = false;
  }

  const gaps = record.gaps || [];
  $('#result-gap-card').hidden = gaps.length === 0;
  if (gaps.length) renderGapList($('#result-gaps'), gaps, { editable: false });
}

/* ---------------- 書き出し・読み込み ---------------- */

async function exportRecords(records, emptyMessage) {
  if (!records.length) {
    toast(emptyMessage);
    return;
  }
  toast('書き出しています…');
  try {
    const blob = await exportSessions(records);
    download(blob, fileNameFor(records));
    toast(`${records.length} 件を書き出しました（${formatSize(blob.size)}）`);
  } catch {
    toast('書き出せませんでした');
  }
}

async function exportAll() {
  const records = await listSessions();
  await exportRecords(records, '書き出せる記録がありません');
}

/** ファイル選択を開き、読み込んだセッションを履歴に足す。 */
function openImportDialog() {
  const input = $('#import-file');
  input.value = '';
  input.click();
}

async function handleImportFile(file) {
  if (!file) return;
  toast('読み込んでいます…');
  let sessions;
  try {
    sessions = await importFile(file);
  } catch (err) {
    toast(err.message || '読み込めませんでした');
    return;
  }

  let added = 0;
  for (const session of sessions) {
    // 同じ id が既にある場合は上書きせず、別の記録として残す。
    const existing = await getSession(session.id).catch(() => null);
    if (existing) session.id = `${session.id}_i${Date.now().toString(36)}${added}`;
    try {
      await putSession(session);
      added += 1;
    } catch {
      toast('保存できませんでした（空き容量を確認してください）');
      break;
    }
  }

  if (added) {
    toast(`${added} 件を読み込みました`);
    show('screen-history');
    await renderHistory();
  }
}

/* ---------------- 履歴 ---------------- */

async function renderHistory() {
  const box = $('#history-list');
  box.innerHTML = '';
  let sessions = [];
  try {
    sessions = await listSessions();
  } catch {
    box.innerHTML = '<p class="empty">履歴を読み込めませんでした。</p>';
    return;
  }
  if (!sessions.length) {
    box.innerHTML = '<p class="empty">まだ記録がありません。<br>1 回やってみましょう。</p>';
    return;
  }
  sessions.forEach(record => {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'history-item';
    const main = document.createElement('div');
    main.className = 'h-main';
    const topic = document.createElement('div');
    topic.className = 'h-topic';
    topic.textContent = record.topic;
    const sub = document.createElement('div');
    sub.className = 'h-sub';
    const total = (record.rounds || []).reduce((sum, r) => sum + r.durationMs, 0);
    const when = new Date(record.createdAt).toLocaleString('ja-JP', {
      month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit',
    });
    // 最後まで終わらなかったセッション（アプリが落ちた等）は一目で分かるように。
    sub.textContent = [
      when,
      `${(record.rounds || []).length} ラウンド`,
      formatDuration(total),
      record.partial ? '途中まで' : '',
    ].filter(Boolean).join('・');
    main.append(topic, sub);
    const arrow = document.createElement('span');
    arrow.className = 'h-arrow';
    arrow.textContent = '›';
    item.append(main, arrow);
    item.addEventListener('click', async () => {
      const full = await getSession(record.id);
      if (!full) return;
      renderResult(full);
      show('screen-result');
    });
    box.appendChild(item);
  });
}

/* ---------------- 設定 ---------------- */

function fillSettingsForm() {
  const s = state.settings;
  $('#set-r1').value = s.roundMinutes[0];
  $('#set-r2').value = s.roundMinutes[1];
  $('#set-r3').value = s.roundMinutes[2];
  $('#set-break').value = s.breakMinutes;
  $('#set-compare').value = s.compareMinutes;
  $('#set-lang').value = s.lang;
  $('#set-sound').checked = s.sound;
  $('#set-autonext').checked = s.autoNextBreak;
  $('#set-autotopic').checked = s.autoTopic;
  $('#toggle-transcribe').checked = s.transcribe && isSpeechSupported();
}

function readSettingsForm() {
  const s = state.settings;
  s.roundMinutes = [
    clamp(Number($('#set-r1').value) || 4, 1, 15),
    clamp(Number($('#set-r2').value) || 3, 1, 15),
    clamp(Number($('#set-r3').value) || 2, 1, 15),
  ];
  s.breakMinutes = clamp(Number($('#set-break').value) || 0, 0, 10);
  s.compareMinutes = clamp(Number($('#set-compare').value) || 0, 0, 15);
  s.lang = $('#set-lang').value;
  s.sound = $('#set-sound').checked;
  s.autoNextBreak = $('#set-autonext').checked;
  s.autoTopic = $('#set-autotopic').checked;
  saveSettings(s);
  renderPlan();
}

/** 「使えた／使えなかった」を1回だけ記録する。押し直しはさせない。
 *  二値の事実確認なので、押したあとに迷って変えるのは記憶のほうの作業になる。 */
function markUsed(used) {
  if (!state.record?.pattern) return;
  state.pattern = recordUse({ topic: state.record.topic, used }, state.pattern);
  $('#btn-used-yes').disabled = true;
  $('#btn-used-no').disabled = true;
  const left = Math.max(0, GRADUATE_AT - usedCount(state.pattern));
  const after = $('#result-pattern-after');
  after.hidden = false;
  after.textContent = left === 0
    ? 'エラーなしが 3 回たまりました。別の型に移ってよい目安です。'
    : `記録しました。あと ${left} 回でこの型は卒業の目安です。`;
  renderPattern();
}

async function showUsage() {
  const usage = await estimateUsage();
  $('#storage-usage').textContent = usage
    ? `使用中の容量：約 ${(usage / 1024 / 1024).toFixed(1)} MB`
    : '';
}

/* ---------------- 起動 ---------------- */

function bind() {
  watchViewportHeight();
  renderTopicSuggestions();
  // 開いた時点でお題が入っていれば、「何を話そう」で止まらない。
  if (state.settings.autoTopic && !$('#input-topic').value.trim()) autoPickTopic();
  renderTopicJa();
  renderPickLabel();
  renderModePicker();
  renderMemo();
  renderPlan();
  fillSettingsForm();
  checkEnvironment();
  applyModeToSetup();

  $('#memo-form').addEventListener('submit', e => { e.preventDefault(); addMemoWord(); });
  $('#btn-start').addEventListener('click', startSession);

  // ボタンは設定に関わらず効かせる。自動をオフにした人も、
  // 決まらない日だけ押せる方が使える。
  $('#btn-pick-topic').addEventListener('click', autoPickTopic);
  $('#input-topic').addEventListener('input', () => {
    renderTopicJa();
    renderPickLabel();
  });
  $('#input-pattern').addEventListener('change', commitPattern);
  $('#input-pattern-example').addEventListener('change', commitPattern);
  $('#btn-clear-pattern').addEventListener('click', () => {
    if (!confirm('別の型にすると、この型の記録（使えた回数）は消えます。よろしいですか？')) return;
    state.pattern = clearPattern();
    $('#input-pattern').value = '';
    $('#input-pattern-example').value = '';
    renderPattern();
    $('#input-pattern').focus();
  });

  $('#notice-form').addEventListener('submit', e => {
    e.preventDefault();
    const input = $('#input-notice');
    const word = input.value.trim();
    if (!word) return;
    state.gaps.push(word);
    input.value = '';
    renderGapList($('#notice-list'), state.gaps, { editable: true });
  });

  $('#btn-used-yes').addEventListener('click', () => markUsed(true));
  $('#btn-used-no').addEventListener('click', () => markUsed(false));

  $('#toggle-transcribe').addEventListener('change', e => {
    state.settings.transcribe = e.target.checked;
    saveSettings(state.settings);
  });

  $('#btn-skip').addEventListener('click', () => state.session?.skip());
  $('#btn-abort').addEventListener('click', abortSession);

  $('#gap-form').addEventListener('submit', e => {
    e.preventDefault();
    const input = $('#input-gap');
    const word = input.value.trim();
    if (!word) return;
    state.gaps.push(word);
    input.value = '';
    renderGapList($('#gap-list'), state.gaps, { editable: true });
  });

  $('#btn-result-back').addEventListener('click', () => {
    releaseUrls();
    show('screen-setup');
  });
  $('#btn-again').addEventListener('click', () => {
    releaseUrls();
    show('screen-setup');
    if (state.settings.autoTopic) {
      // 次の練習は別の話。前のお題のまま残すと、同じ話を 2 セッション続けてしまう。
      // メモは前のお題のものなので一緒に白紙にする（残すと話題と中身が食い違う）。
      state.memo = [];
      renderMemo();
      renderTopicSuggestions();
      autoPickTopic();
    } else {
      $('#input-topic').focus();
    }
  });
  $('#btn-result-delete').addEventListener('click', async () => {
    if (!state.viewing) return;
    if (!confirm('この記録を削除しますか？')) return;
    await deleteSession(state.viewing.id);
    releaseUrls();
    state.viewing = null;
    toast('削除しました');
    show('screen-setup');
  });

  $('#btn-export-session').addEventListener('click', () => {
    exportRecords(state.viewing ? [state.viewing] : [], '書き出せる記録がありません');
  });
  $('#btn-export-all').addEventListener('click', exportAll);
  $('#btn-settings-export').addEventListener('click', exportAll);
  ['#btn-import-history', '#btn-settings-import']
    .forEach(sel => $(sel).addEventListener('click', openImportDialog));
  $('#import-file').addEventListener('change', e => handleImportFile(e.target.files?.[0]));

  $('#btn-open-history').addEventListener('click', async () => {
    show('screen-history');
    await renderHistory();
  });
  $('#btn-history-back').addEventListener('click', () => show('screen-setup'));

  $('#btn-open-settings').addEventListener('click', () => {
    fillSettingsForm();
    showUsage();
    show('screen-settings');
  });
  $('#btn-settings-back').addEventListener('click', () => show('screen-setup'));
  ['#set-r1', '#set-r2', '#set-r3', '#set-break', '#set-compare', '#set-lang', '#set-sound',
    '#set-autonext', '#set-autotopic']
    .forEach(sel => $(sel).addEventListener('change', readSettingsForm));
  $('#btn-reset-times').addEventListener('click', () => {
    state.settings.roundMinutes = [...DEFAULT_SETTINGS.roundMinutes];
    state.settings.breakMinutes = DEFAULT_SETTINGS.breakMinutes;
    saveSettings(state.settings);
    fillSettingsForm();
    renderPlan();
    toast('4 / 3 / 2 に戻しました');
  });
  $('#btn-clear-all').addEventListener('click', async () => {
    if (!confirm('すべての録音と履歴を削除します。よろしいですか？')) return;
    await clearSessions();
    releaseUrls();
    toast('すべて削除しました');
    showUsage();
  });

  // 練習中の誤操作でセッションを失わないようにする。
  window.addEventListener('beforeunload', e => {
    if (state.session && !state.session.finished) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
}

bind();

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  });
}
