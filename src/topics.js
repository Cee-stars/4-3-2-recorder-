/**
 * お題（話題）の種と、勝手に決めるための選び方。
 *
 * 入っているのは全部「自分のこと」。4/3/2 は慣れた内容でないと、
 * 削って速くする練習ではなく「何を話すか考える練習」になってしまう。
 * だから知識が要る話題（ニュース・社会問題・賛成反対）は入れない。
 *
 * ja は日本語の読み。訳ではなく「どの話か」が一目で分かるための一行で、
 * これがないと英語の一文を読み解く時間がそのまま準備時間になる。
 */

const RECENT_KEY = '432recorder.topics.v1';

/** 直近に出たぶんを覚えておく数。
 *  多すぎると候補が枯れて同じ数本を回し続け、少なすぎると同じ話題がすぐ戻る。 */
export const RECENT_MAX = 24;

/** 候補チップに並べる数（準備画面を縦に伸ばさない範囲）。 */
export const SUGGESTION_COUNT = 6;

export const TOPICS = [
  // ── ふだんのこと ──
  { en: 'My morning routine', ja: '朝起きてから家を出るまで' },
  { en: 'What I eat in a normal day', ja: 'ふだん何を食べているか' },
  { en: 'How I get to work or school', ja: '通勤・通学の道のり' },
  { en: 'What my room looks like', ja: '自分の部屋の様子' },
  { en: 'How I spend a day off', ja: '休みの日の過ごし方' },
  { en: 'My phone and what I use it for', ja: 'スマホで何をしているか' },
  { en: 'How I fall asleep at night', ja: '夜、寝るまでにすること' },
  { en: 'The last thing I bought', ja: '最近買ったもの' },
  { en: 'What I do when I am tired', ja: '疲れたときにすること' },
  { en: 'How I keep my things in order', ja: '片づけのやり方' },
  { en: 'What I do first when I get home', ja: '家に帰って最初にすること' },
  { en: 'My usual weekend', ja: 'いつもの週末' },

  // ── 食べもの ──
  { en: 'My favorite food', ja: '好きな食べもの' },
  { en: 'A meal I will never forget', ja: '忘れられない食事' },
  { en: 'Something I cook well', ja: '自分が作れる料理' },
  { en: 'A restaurant I keep going back to', ja: '通っている店' },
  { en: 'Food I could not eat as a child', ja: '子どものころ食べられなかったもの' },
  { en: 'Coffee, tea, or neither', ja: 'コーヒーか紅茶か、どちらでもないか' },

  // ── 場所 ──
  { en: 'A place I want to go back to', ja: 'また行きたい場所' },
  { en: 'The town I grew up in', ja: '育った町' },
  { en: 'A trip that did not go as planned', ja: '予定どおりにいかなかった旅行' },
  { en: 'My favorite place to be alone', ja: 'ひとりになれる好きな場所' },
  { en: 'A place I have never been but want to see', ja: '行ったことがないが見たい場所' },
  { en: 'The longest trip I have taken', ja: 'いちばん長かった移動' },
  { en: 'A place that has changed since I was a child', ja: '子どものころと変わった場所' },

  // ── 人 ──
  { en: 'A person I respect', ja: '尊敬している人' },
  { en: 'My oldest friend', ja: 'いちばん古い友だち' },
  { en: 'A teacher I remember', ja: '覚えている先生' },
  { en: 'Someone who helped me when I needed it', ja: '困ったときに助けてくれた人' },
  { en: 'A family member I am like', ja: '自分と似ている家族' },
  { en: 'Someone I would like to meet again', ja: 'もう一度会いたい人' },
  { en: 'The kindest thing someone did for me', ja: 'してもらっていちばん嬉しかったこと' },

  // ── 思い出 ──
  { en: 'What I did last weekend', ja: '先週末にしたこと' },
  { en: 'My first day at a new place', ja: '新しい場所での初日' },
  { en: 'A time I was really nervous', ja: 'すごく緊張したとき' },
  { en: 'The best news I ever got', ja: 'いちばん嬉しかった知らせ' },
  { en: 'A mistake I still remember', ja: 'まだ覚えている失敗' },
  { en: 'Something I was proud of as a child', ja: '子どものころ自慢だったこと' },
  { en: 'A day that started badly and ended well', ja: '出だしは悪かったのに良く終わった日' },
  { en: 'The last time I laughed a lot', ja: '最近よく笑ったこと' },
  { en: 'Something I lost and found again', ja: 'なくして、また見つけたもの' },

  // ── 好き・習慣 ──
  { en: 'A song I keep listening to', ja: '何度も聞いている曲' },
  { en: 'A book or comic I have read twice', ja: '2 回読んだ本・漫画' },
  { en: 'A show I finished in a few days', ja: '数日で見終えた番組' },
  { en: 'Something I collect', ja: '集めているもの' },
  { en: 'A hobby I stopped and why', ja: 'やめた趣味と、その理由' },
  { en: 'Something I do every day without thinking', ja: '考えずに毎日していること' },
  { en: 'A game I was good at', ja: '得意だったゲーム' },
  { en: 'How I choose what to watch', ja: '何を見るかの決め方' },

  // ── 学び ──
  { en: 'The last thing I learned', ja: '最近覚えたこと' },
  { en: 'Why I study English', ja: '英語をやっている理由' },
  { en: 'Something I am bad at but keep doing', ja: '下手だけど続けていること' },
  { en: 'How I remember new words', ja: '単語の覚え方' },
  { en: 'A skill I want in a year', ja: '1 年後にできていたいこと' },
  { en: 'Something I taught someone else', ja: '人に教えたこと' },
  { en: 'What I wish I had started earlier', ja: 'もっと早く始めたかったこと' },

  // ── 考え ──
  { en: 'What makes a good day for me', ja: '自分にとって良い日とは' },
  { en: 'Something small that makes me happy', ja: '小さくても嬉しいこと' },
  { en: 'Something that annoys me', ja: 'いらっとすること' },
  { en: 'What I spend money on without thinking twice', ja: '迷わずお金を出すもの' },
  { en: 'Morning person or night person', ja: '朝型か夜型か' },
  { en: 'Alone or with people', ja: 'ひとりか、人と一緒か' },
  { en: 'Plans or no plans', ja: '計画を立てるか、立てないか' },
  { en: 'Something I changed my mind about', ja: '考えが変わったこと' },
  { en: 'A free day with no phone', ja: 'スマホなしの一日があったら' },
  { en: 'A rule I make for myself', ja: '自分に課している決まり' },

  // ── 最近・これから ──
  { en: 'What I have been busy with lately', ja: '最近忙しかったこと' },
  { en: 'Something I am looking forward to', ja: '楽しみにしていること' },
  { en: 'Something I want to finish this month', ja: '今月中に終えたいこと' },
  { en: 'How this year has been so far', ja: '今年はここまでどうだったか' },
  { en: 'What I would tell myself five years ago', ja: '5 年前の自分に言うこと' },
  { en: 'One thing I want to stop doing', ja: 'やめたいこと' },
];

/** en から日本語の読みを引く。自分で打った話題は見つからない（null）。 */
export function findTopic(en) {
  const key = String(en ?? '').trim();
  if (!key) return null;
  return TOPICS.find(t => t.en === key) ?? null;
}

/** 直近に出たお題（古い順）。壊れた値が入っていても空として扱う。 */
export function loadRecent() {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    if (!Array.isArray(raw)) return [];
    return raw.filter(x => typeof x === 'string').slice(-RECENT_MAX);
  } catch {
    return [];
  }
}

function saveRecent(list) {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch {
    // 保存できなくても、お題を決めること自体は続けられる。
  }
}

/** 出したお題を直近に積む。同じものがあれば末尾に寄せ直す。 */
export function rememberTopic(en, recent = loadRecent()) {
  const next = recent.filter(x => x !== en);
  next.push(en);
  while (next.length > RECENT_MAX) next.shift();
  saveRecent(next);
  return next;
}

/**
 * お題を 1 つ選ぶ。直近に出たものは避ける。
 *
 * 避けた結果 1 つも残らないことがある（お題より RECENT_MAX が大きい場合や、
 * 一覧を減らした場合）。そこで必ず何かを返す造りにしてある。
 * null を返すと「決めてもらう」を押しても無反応になり、
 * 押せていないのか決まらないのかが画面から分からなくなる。
 */
export function pickTopic({ topics = TOPICS, recent = loadRecent(), random = Math.random } = {}) {
  if (!topics.length) return null;
  let pool = topics.filter(t => !recent.includes(t.en));
  if (!pool.length) {
    // 出し切ったときは、新しい方の半分だけを避けて選び直す。
    const freshest = recent.slice(-Math.ceil(topics.length / 2));
    pool = topics.filter(t => !freshest.includes(t.en));
  }
  if (!pool.length) pool = topics;
  return pool[Math.floor(random() * pool.length)];
}

/** 候補チップ用に、重複なしで n 件取る。 */
export function sampleTopics(count = SUGGESTION_COUNT, { topics = TOPICS, random = Math.random } = {}) {
  const pool = topics.slice();
  const out = [];
  while (out.length < count && pool.length) {
    out.push(pool.splice(Math.floor(random() * pool.length), 1)[0]);
  }
  return out;
}
