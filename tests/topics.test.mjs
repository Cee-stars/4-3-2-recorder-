/** お題を勝手に決める：開いた時点で入っているか、振り直せるか、同じものが続かないか。 */
import { startServer, launch, createRunner, collectErrors, advance } from './helpers.mjs';

const { base, close } = await startServer();
const { browser, context } = await launch();
const { step, done } = createRunner();
const errors = [];
const page = await context.newPage();
collectErrors(page, errors);

await page.goto(base);
await page.waitForTimeout(300);

const topic = () => page.inputValue('#input-topic');

/** スイッチの input は見た目用の span に隠れているので、人と同じくラベルを押す。 */
async function setSwitch(id, on) {
  const input = page.locator(id);
  if ((await input.isChecked()) !== on) {
    await page.locator(`label.switch:has(${id})`).click();
  }
  if ((await input.isChecked()) !== on) throw new Error(`${id} が ${on} にならない`);
}

await step('開いた時点でお題が入っている', async () => {
  const v = (await topic()).trim();
  if (!v) throw new Error('空のまま');
});

await step('日本語の読みが下に出る', async () => {
  const line = page.locator('#topic-ja');
  if (await line.isHidden()) throw new Error('読みが出ていない');
  const ja = (await line.textContent()).trim();
  if (!ja) throw new Error('読みが空');
  if (!/[ぁ-んァ-ン一-龥]/.test(ja)) throw new Error(`日本語に見えない：「${ja}」`);
});

await step('ボタンの文字が「別のお題にする」になっている', async () => {
  const label = (await page.locator('#btn-pick-label').textContent()).trim();
  if (label !== '別のお題にする') throw new Error(`「${label}」`);
});

await step('押すたびに前と違うお題になる', async () => {
  let prev = await topic();
  for (let i = 0; i < 12; i += 1) {
    await page.locator('#btn-pick-topic').click();
    const next = await topic();
    if (!next.trim()) throw new Error(`${i + 1} 回目で空になった`);
    if (next === prev) throw new Error(`${i + 1} 回目で同じお題が続いた：「${next}」`);
    prev = next;
  }
});

await step('30 回振っても毎回ちゃんと入る（直近を避けて枯れない）', async () => {
  const seen = [];
  for (let i = 0; i < 30; i += 1) {
    await page.locator('#btn-pick-topic').click();
    const v = (await topic()).trim();
    if (!v) throw new Error(`${i + 1} 回目で空になった`);
    seen.push(v);
  }
  // 避けきれなくなっても構わないが、数本を回し続けるようでは意味がない。
  if (new Set(seen).size < 15) throw new Error(`30 回で ${new Set(seen).size} 種類しか出ない`);
});

await step('直近に出たお題は、すぐには戻ってこない', async () => {
  const seen = [];
  for (let i = 0; i < 10; i += 1) {
    await page.locator('#btn-pick-topic').click();
    seen.push((await topic()).trim());
  }
  if (new Set(seen).size !== seen.length) throw new Error(`10 回のうちに重複：${seen.join(' / ')}`);
});

await step('自分で打つと読みは消える', async () => {
  await page.fill('#input-topic', 'my own topic');
  if (await page.locator('#topic-ja').isVisible()) throw new Error('読みが残っている');
});

await step('空にするとボタンの文字が戻る', async () => {
  await page.fill('#input-topic', '');
  const label = (await page.locator('#btn-pick-label').textContent()).trim();
  if (label !== 'お題を決めてもらう') throw new Error(`「${label}」`);
});

await step('「自分で選ぶ」を開くと候補が並ぶ', async () => {
  await page.locator('#topic-more > summary').click();
  const chips = page.locator('#topic-suggestions .chip');
  const n = await chips.count();
  if (n !== 6) throw new Error(`候補が ${n} 件`);
  await chips.nth(2).click();
  if (!(await topic()).trim()) throw new Error('候補を押しても入らない');
  if (await page.locator('#topic-ja').isHidden()) throw new Error('候補からだと読みが出ない');
});

await step('開き直すと候補の顔ぶれが変わる', async () => {
  const first = await page.locator('#topic-suggestions .chip').allTextContents();
  let changed = false;
  for (let i = 0; i < 6 && !changed; i += 1) {
    await page.reload();
    await page.waitForTimeout(250);
    await page.locator('#topic-more > summary').click();
    const next = await page.locator('#topic-suggestions .chip').allTextContents();
    if (next.join('|') !== first.join('|')) changed = true;
  }
  if (!changed) throw new Error('毎回同じ 6 件が出ている');
});

await step('設定でオフにすると、開いてもお題は入らない', async () => {
  await page.locator('#btn-open-settings').click();
  await setSwitch('#set-autotopic', false);
  await page.locator('#btn-settings-back').click();
  await page.reload();
  await page.waitForTimeout(300);
  if ((await topic()).trim()) throw new Error('オフなのに入っている');
});

await step('オフでもボタンを押せば決まる', async () => {
  await page.locator('#btn-pick-topic').click();
  if (!(await topic()).trim()) throw new Error('押しても入らない');
});

await step('オンに戻すと、また入った状態で開く', async () => {
  await page.locator('#btn-open-settings').click();
  await setSwitch('#set-autotopic', true);
  await page.locator('#btn-settings-back').click();
  await page.reload();
  await page.waitForTimeout(300);
  if (!(await topic()).trim()) throw new Error('オンに戻しても入らない');
});

await step('iPhone 幅で、ボタンが画面の中に収まっている', async () => {
  const box = await page.locator('#btn-pick-topic').boundingBox();
  const width = page.viewportSize().width;
  if (!box) throw new Error('ボタンが見えない');
  if (box.x < 0 || box.x + box.width > width) throw new Error(`はみ出している（x=${box.x} w=${box.width}）`);
  if (box.height < 44) throw new Error(`指で押すには低い（${box.height}px）`);
});

await step('押しても、ボタンの位置がずれない', async () => {
  const before = await page.locator('#btn-pick-topic').boundingBox();
  await page.locator('#btn-pick-topic').click();
  await page.waitForTimeout(120);
  const after = await page.locator('#btn-pick-topic').boundingBox();
  if (Math.abs(before.y - after.y) > 1) throw new Error(`押すと ${before.y} → ${after.y} に動く`);
});

await step('画面に出ていないエラーがない', async () => {
  if (errors.length) throw new Error(errors.join(' / '));
});

/* ---- 終わったあと：「もう一度やる」で次のお題に変わるか ---- */

const page2 = await context.newPage();
collectErrors(page2, errors);
await page2.clock.install();
await page2.goto(base);
await page2.waitForTimeout(250);

const first = (await page2.inputValue('#input-topic')).trim();

/** 時計を早送りして結果画面まで回す。
 *  フェーズの切り替えは録音の停止を待つので、進めるだけでなく
 *  その都度ブラウザ側に時間を渡さないと、11分ぶん進めても途中で止まる。 */
async function runToResult(p) {
  for (let i = 0; i < 30; i += 1) {
    if (await p.locator('#screen-result.is-active').isVisible()) return;
    await advance(p, 30);
    await p.waitForTimeout(150);
  }
  await p.waitForSelector('#screen-result.is-active', { timeout: 8000 });
}

await step('決めてもらったお題のまま、通しで回りきる', async () => {
  if (!first) throw new Error('開いた時点でお題が入っていない');
  await page2.fill('#input-memo', 'coffee');
  await page2.locator('#btn-add-memo').click();
  await page2.waitForTimeout(80);
  await page2.click('#btn-start');
  await page2.waitForSelector('#screen-session.is-active');
  // 4分 + 休憩1分 + 3分 + 休憩1分 + 2分 ＝ 11分
  await runToResult(page2);
  const shown = (await page2.locator('#result-topic').textContent()).trim();
  if (shown !== first) throw new Error(`結果に出たお題が違う：「${shown}」`);
});

await step('「もう一度やる」で別のお題に変わる', async () => {
  await page2.click('#btn-again');
  await page2.waitForSelector('#screen-setup.is-active');
  await page2.waitForTimeout(150);
  const next = (await page2.inputValue('#input-topic')).trim();
  if (!next) throw new Error('空になった');
  if (next === first) throw new Error(`前と同じお題のまま：「${next}」`);
  if (await page2.locator('#topic-ja').isHidden()) throw new Error('読みが出ていない');
});

await step('お題が変わったら、前のメモは残さない', async () => {
  const n = await page2.locator('#memo-list .chip').count();
  if (n !== 0) throw new Error(`メモが ${n} 件残っている`);
});

await step('自動をオフにしていれば、お題は前のまま残る', async () => {
  await page2.locator('#btn-open-settings').click();
  const input = page2.locator('#set-autotopic');
  if (await input.isChecked()) await page2.locator('label.switch:has(#set-autotopic)').click();
  await page2.locator('#btn-settings-back').click();
  await page2.fill('#input-topic', 'keep this one');
  await page2.click('#btn-start');
  await page2.waitForSelector('#screen-session.is-active');
  await runToResult(page2);
  await page2.click('#btn-again');
  await page2.waitForSelector('#screen-setup.is-active');
  await page2.waitForTimeout(150);
  const kept = (await page2.inputValue('#input-topic')).trim();
  if (kept !== 'keep this one') throw new Error(`「${kept}」に変わっている`);
});

await step('2 枚目の画面でもエラーが出ていない', async () => {
  if (errors.length) throw new Error(errors.join(' / '));
});

await browser.close();
await close();
done('topics');
