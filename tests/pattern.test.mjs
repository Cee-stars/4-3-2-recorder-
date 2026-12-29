/** 「型で回す」：型は据え置き、お題だけ変わる。
 *  工程の置き場所が根拠どおりかを、実際に回して確かめる。 */
import { startServer, launch, createRunner, collectErrors, advance } from './helpers.mjs';

const { base, close } = await startServer();
const { browser, context } = await launch();
const { step, done } = createRunner();
const errors = [];
const page = await context.newPage();
collectErrors(page, errors);

await page.clock.install();
await page.goto(base);
await page.waitForTimeout(250);

const PATTERN = 'I ended up Ving.';
const EXAMPLE = 'I ended up staying home all day.';

/** 結果画面に着くまで時計を進める。フェーズの切り替わりは録音の停止を
 *  待つので、進めたあとにブラウザへ時間を返してやる必要がある。 */
async function runToResult(p) {
  for (let i = 0; i < 40; i += 1) {
    if (await p.locator('#screen-result.is-active').count()) return;
    await advance(p, 30);
    await p.waitForTimeout(150);
  }
  throw new Error('結果画面に着かない');
}

async function selectPattern(p) {
  await p.click('#mode-picker .chip[data-mode="pattern"]');
  await p.waitForTimeout(150);
}

await step('モードに「型で回す」がある', async () => {
  const chips = await page.locator('#mode-picker .chip').allTextContents();
  if (!chips.includes('型で回す')) throw new Error(`札は ${chips.join(' / ')}`);
});

await step('4/3/2 を選んでいるあいだは型の欄を出さない', async () => {
  if (await page.locator('#pattern-card').isVisible()) throw new Error('型の欄が見えている');
});

await step('「型で回す」を選ぶと型の欄が出る', async () => {
  await selectPattern(page);
  if (!await page.locator('#pattern-card').isVisible()) throw new Error('型の欄が出ない');
});

await step('進行は 準備 → 4分 → 見比べ → 3分 → 2分', async () => {
  const labels = await page.locator('#plan-preview li .t').allTextContents();
  const want = ['準備 1分', '1ラウンド目 4分', '見比べる 8分', '2ラウンド目 3分', '3ラウンド目 2分'];
  if (labels.join('|') !== want.join('|')) throw new Error(labels.join(' / '));
});

await step('2ラウンド目と3ラウンド目のあいだには何も挟まない', async () => {
  const phases = await page.evaluate(async () => {
    const { buildPhases } = await import('/src/config.js');
    return buildPhases({
      mode: 'pattern', roundMinutes: [4, 3, 2], breakMinutes: 1, compareMinutes: 8,
    }).map(p => ({ label: p.label, records: !!p.records }));
  });
  const i2 = phases.findIndex(p => p.label.startsWith('2ラウンド目'));
  const i3 = phases.findIndex(p => p.label.startsWith('3ラウンド目'));
  if (i3 - i2 !== 1) throw new Error(`あいだに ${i3 - i2 - 1} 工程ある`);
});

await step('録音する最後のフェーズにだけ last が立つ', async () => {
  const phases = await page.evaluate(async () => {
    const { buildPhases } = await import('/src/config.js');
    return buildPhases({
      mode: 'pattern', roundMinutes: [4, 3, 2], breakMinutes: 1, compareMinutes: 8,
    }).map(p => ({ label: p.label, records: !!p.records, last: !!p.last }));
  });
  const rounds = phases.filter(p => p.records);
  if (rounds.length !== 3) throw new Error(`録音が ${rounds.length} 本`);
  if (phases.filter(p => p.last).length !== 1) throw new Error('last が1つでない');
  if (!rounds.at(-1).last) throw new Error('last が最後の録音にない');
});

await step('型が空のままではスタートしない', async () => {
  await page.fill('#input-pattern', '');
  await page.locator('#input-pattern').blur();
  await page.click('#btn-start');
  await page.waitForTimeout(200);
  if (await page.locator('#screen-session.is-active').count()) throw new Error('始まってしまった');
});

await step('型を入れると成績の行が出る', async () => {
  await page.fill('#input-pattern', PATTERN);
  await page.fill('#input-pattern-example', EXAMPLE);
  await page.locator('#input-pattern-example').blur();
  await page.waitForTimeout(200);
  const text = await page.locator('#pattern-status').textContent();
  if (!text.includes('あと 3 回')) throw new Error(text);
});

await step('型は localStorage に残る', async () => {
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('432recorder.pattern.v1')));
  if (stored?.text !== PATTERN) throw new Error(JSON.stringify(stored));
  if (stored?.example !== EXAMPLE) throw new Error(JSON.stringify(stored));
});

await step('準備の工程では型を画面に出す', async () => {
  await page.click('#btn-start');
  await page.waitForTimeout(400);
  if (!await page.locator('#pattern-panel').isVisible()) throw new Error('型のパネルが出ない');
  const shown = await page.locator('#pattern-panel-text').textContent();
  if (shown !== PATTERN) throw new Error(shown);
  const badge = await page.locator('#phase-badge').textContent();
  if (!badge.includes('準備')) throw new Error(badge);
});

await step('録音が始まると型を画面から消す', async () => {
  await advance(page, 61);
  await page.waitForTimeout(300);
  const badge = await page.locator('#phase-badge').textContent();
  if (!badge.includes('1ラウンド目')) throw new Error(badge);
  if (await page.locator('#pattern-panel').isVisible()) throw new Error('録音中に型が出ている');
});

await step('1ラウンド目のあとに見比べの工程が来て、問いが出る', async () => {
  await advance(page, 4 * 60 + 5);
  await page.waitForTimeout(400);
  if (!await page.locator('#compare-panel').isVisible()) throw new Error('見比べのパネルが出ない');
  const q = await page.locator('#compare-panel .break-title').textContent();
  if (!q.includes('違うところはどこ')) throw new Error(q);
  const ex = await page.locator('#compare-example').textContent();
  if (!ex.includes(EXAMPLE)) throw new Error(ex);
});

await step('見比べは時間が来ても勝手に進まない', async () => {
  await advance(page, 9 * 60);
  await page.waitForTimeout(400);
  if (!await page.locator('#compare-panel').isVisible()) throw new Error('勝手に進んだ');
  const badge = await page.locator('#phase-badge').textContent();
  if (!badge.includes('次へ')) throw new Error(badge);
});

await step('気づいたことを書ける', async () => {
  await page.fill('#input-notice', 'staying と stay');
  await page.locator('#notice-form button[type="submit"]').click();
  await page.waitForTimeout(150);
  const n = await page.locator('#notice-list li').count();
  if (n !== 1) throw new Error(`${n} 件`);
});

await step('次へ進むと2ラウンド目に入り、型はまた消えている', async () => {
  await page.click('#btn-skip');
  await page.waitForTimeout(500);
  const badge = await page.locator('#phase-badge').textContent();
  if (!badge.includes('2ラウンド目')) throw new Error(badge);
  if (await page.locator('#pattern-panel').isVisible()) throw new Error('録音中に型が出ている');
  if (await page.locator('#compare-panel').isVisible()) throw new Error('見比べが残っている');
});

await step('最後まで回ると結果画面に着く', async () => {
  await runToResult(page);
  if (!await page.locator('#screen-result.is-active').count()) throw new Error('着かない');
});

await step('結果に「この型を使えた？」が出る', async () => {
  if (!await page.locator('#result-pattern-card').isVisible()) throw new Error('出ていない');
  const shown = await page.locator('#result-pattern-text').textContent();
  if (shown !== PATTERN) throw new Error(shown);
});

await step('書いた気づきは「調べる単語」に残る', async () => {
  const items = await page.locator('#result-gaps li').allTextContents();
  if (!items.some(t => t.includes('staying'))) throw new Error(items.join(' / '));
});

await step('「使えた」を押すと記録され、押し直せなくなる', async () => {
  await page.click('#btn-used-yes');
  await page.waitForTimeout(200);
  if (!await page.locator('#btn-used-yes').isDisabled()) throw new Error('まだ押せる');
  if (!await page.locator('#btn-used-no').isDisabled()) throw new Error('まだ押せる');
  const after = await page.locator('#result-pattern-after').textContent();
  if (!after.includes('あと 2 回')) throw new Error(after);
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('432recorder.pattern.v1')));
  if (stored.log.length !== 1 || stored.log[0].used !== true) throw new Error(JSON.stringify(stored.log));
});

await step('「もう一度やる」で型は残り、お題だけ変わる', async () => {
  const before = await page.locator('#result-topic').textContent();
  await page.click('#btn-again');
  await page.waitForTimeout(300);
  if (await page.locator('#input-pattern').inputValue() !== PATTERN) throw new Error('型が消えた');
  const topic = await page.locator('#input-topic').inputValue();
  if (!topic) throw new Error('お題が空');
  if (before.includes(topic)) throw new Error(`お題が同じ：${topic}`);
  const status = await page.locator('#pattern-status').textContent();
  if (!status.includes('使えた 1 回')) throw new Error(status);
});

await step('お手本だけ直しても、成績は消えない', async () => {
  await page.fill('#input-pattern-example', 'I ended up taking a nap.');
  await page.locator('#input-pattern-example').blur();
  await page.waitForTimeout(250);
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('432recorder.pattern.v1')));
  if (stored.example !== 'I ended up taking a nap.') throw new Error(stored.example);
  if (stored.log.length !== 1) throw new Error(`記録が ${stored.log.length} 件に減った`);
  if (stored.text !== PATTERN) throw new Error(stored.text);
});

await step('同じ型で使ったお題は、もう選ばれない', async () => {
  const used = await page.evaluate(() => {
    const p = JSON.parse(localStorage.getItem('432recorder.pattern.v1'));
    return p.log.map(e => e.topic);
  });
  const picked = [];
  for (let i = 0; i < 12; i += 1) {
    await page.click('#btn-pick-topic');
    picked.push(await page.locator('#input-topic').inputValue());
  }
  const clash = picked.filter(t => used.includes(t));
  if (clash.length) throw new Error(`使い回した：${clash.join(' / ')}`);
});

await step('型を変えると、その型の記録は消える', async () => {
  page.once('dialog', d => d.accept());
  await page.click('#btn-clear-pattern');
  await page.waitForTimeout(250);
  if (await page.locator('#input-pattern').inputValue() !== '') throw new Error('欄が残っている');
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('432recorder.pattern.v1')));
  if (stored.log.length !== 0) throw new Error(JSON.stringify(stored.log));
});

/* ---- 見比べを外した場合 ---- */
const page2 = await context.newPage();
collectErrors(page2, errors);
await page2.clock.install();
await page2.goto(base);
await page2.waitForTimeout(250);

await step('見比べを 0 分にすると工程ごと消える', async () => {
  await page2.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('432recorder.settings.v1') || '{}');
    localStorage.setItem('432recorder.settings.v1', JSON.stringify({ ...s, mode: 'pattern', compareMinutes: 0 }));
  });
  await page2.reload();
  await page2.waitForTimeout(300);
  const labels = await page2.locator('#plan-preview li .t').allTextContents();
  if (labels.some(t => t.includes('見比べ'))) throw new Error(labels.join(' / '));
  if (labels.length !== 4) throw new Error(`${labels.length} 行`);
});

await step('4/3/2 の進行は何も変わっていない', async () => {
  await page2.click('#mode-picker .chip[data-mode="432"]');
  await page2.waitForTimeout(200);
  const labels = await page2.locator('#plan-preview li .t').allTextContents();
  const want = ['1ラウンド目 4分', '休憩 1分', '2ラウンド目 3分', '休憩 1分', '3ラウンド目 2分'];
  if (labels.join('|') !== want.join('|')) throw new Error(labels.join(' / '));
});

await step('ページのエラーが出ていない', () => {
  if (errors.length) throw new Error(errors.join(' / '));
});

done('pattern');
await browser.close();
await close();
