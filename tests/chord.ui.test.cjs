// 실행: npm test (tests/README.md 참고)
// 코드 기호 화면: 악보 위에 그리기 (보기마다 자리), 저장, 되돌리기
const { BASE_URL, output } = require('./support/env.cjs');
const { chromium } = require('playwright');
const assert = require('assert');
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const page = await b.newPage({ viewport: { width: 1400, height: 900 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto(BASE_URL);
  const seed = (data) => page.evaluate((d) => { localStorage.clear(); localStorage.setItem('tabEditorScore', JSON.stringify(d)); }, data);
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('tabEditorScore')));
  const measures = [
    { id: 1, timeSig: { num: 4, den: 4 }, beats: [0, 48, 96, 144].map(t => ({ time: t, duration: 48, notes: [{ pitch: 64, string: 1 }] })),
      chords: [{ time: 0, root: 'C', quality: 'maj', bass: 'E' }, { time: 96, root: 'G', quality: 'M7' }] },
    { id: 2, timeSig: { num: 4, den: 4 }, beats: [{ time: 0, duration: 192, notes: [{ pitch: 55, string: 3 }] }],
      chords: [{ time: 0, root: 'Bb', quality: 'm7b5' }] },
  ];
  await seed({ version: 4, bpm: 120, measures });
  await page.reload(); await page.waitForTimeout(300);

  // 기호 글자와 자리: 같은 마디 안에서 시간순으로 오른쪽, 마디 번호보다 위
  const symbols = () => page.evaluate(() => {
    const num = document.querySelector('.measure-number').getBoundingClientRect();
    return [...document.querySelectorAll('.chord-symbol')].map((e) => {
      const r = e.getBoundingClientRect();
      return { text: e.textContent, x: Math.round(r.left), above: r.bottom <= num.top + 1 };
    });
  });
  let s = await symbols();
  assert.deepEqual(s.map(x => x.text), ['C/E', 'GM7', 'Bbm7(b5)']);
  assert.ok(s[0].x < s[1].x && s[1].x < s[2].x, JSON.stringify(s));
  assert.ok(s.every(x => x.above), 'above measure number (both): ' + JSON.stringify(s));
  // 코드 줄 자리: 코드가 있으면 오선이 조금 내려감
  const staffTop = () => page.evaluate(() => {
    const line = document.querySelector('.score-line').getBoundingClientRect();
    return Math.round(document.querySelector('.measure-number').getBoundingClientRect().top - line.top);
  });
  const topWith = await staffTop();
  for (const v of ['오선보', 'TAB']) {
    await page.click(`button:text-is("${v}")`); await page.waitForTimeout(100);
    s = await symbols();
    assert.equal(s.length, 3, v);
    assert.ok(s.every(x => x.above), `above (${v}): ${JSON.stringify(s)}`);
  }
  await page.screenshot({ path: output('chord_symbols_tab.png') });
  await page.click('button:text-is("둘 다")');
  await page.click('button[title="어두운 화면으로"]'); await page.waitForTimeout(100);
  await page.screenshot({ path: output('chord_symbols_dark.png'), clip: { x: 0, y: 0, width: 700, height: 420 } });
  await page.click('button[title="밝은 화면으로"]');
  // 피아노(큰보표)에서도 위 오선 위
  await page.click('button:text-is("피아노")'); await page.waitForTimeout(100);
  s = await symbols(); assert.equal(s.length, 3); assert.ok(s.every(x => x.above), 'piano');
  await page.click('button:text-is("기타")'); await page.waitForTimeout(100);

  // 저장: 다른 편집 뒤에도 코드가 남음 (Backspace로 음을 지워도 기호는 그대로)
  await page.click('body', { position: { x: 5, y: 5 } });
  await page.keyboard.press('Backspace'); await page.waitForTimeout(80);
  let d = await saved();
  assert.equal(d.version, 4);
  assert.equal(d.measures[0].beats.length, 3, 'note removed');
  assert.deepEqual(d.measures[0].chords, measures[0].chords, 'chords kept');
  assert.deepEqual(d.measures[1].chords, measures[1].chords);
  // Ctrl+Z는 음만 되살림 (기호는 원래 그대로)
  await page.keyboard.press('Control+z'); await page.waitForTimeout(80);
  d = await saved(); assert.equal(d.measures[0].beats.length, 4); assert.deepEqual(d.measures[0].chords, measures[0].chords);

  // 코드가 없는 악보: 기호 없음. 코드 구역 띠는 늘 있어서 오선 자리는 같음 (첫 코드를 넣어도 악보가 밀리지 않게)
  await seed({ version: 3, bpm: 120, measures: measures.map(({ chords, ...m }) => m) });
  await page.reload(); await page.waitForTimeout(300);
  assert.equal(await page.locator('.chord-symbol').count(), 0);
  assert.equal(await staffTop(), topWith, 'same staff position with and without chords');

  // 튜토에는 그리지 않음
  await seed({ version: 4, bpm: 120, measures });
  await page.reload(); await page.waitForTimeout(300);
  await page.click('button:text-is("튜토")'); await page.waitForTimeout(200);
  assert.equal(await page.locator('.chord-symbol').count(), 0, 'tutorial');
  await page.click('button:text-is("둘 다")');

  // 온음표 하나에 코드 넷: 마디가 넓어져 이름끼리 겹치지 않음
  await seed({ version: 4, bpm: 120, measures: [{ id: 1, timeSig: { num: 4, den: 4 }, beats: [{ time: 0, duration: 192, notes: [{ pitch: 60, string: 2 }] }],
    chords: [{ time: 0, root: 'C', quality: 'm7b5' }, { time: 48, root: 'F', quality: '7s9' }, { time: 96, root: 'Bb', quality: 'mM7' }, { time: 144, root: 'Eb', quality: '69' }] }] });
  await page.reload(); await page.waitForTimeout(300);
  const boxes = await page.evaluate(() => [...document.querySelectorAll('.chord-symbol')].map((e) => { const r = e.getBoundingClientRect(); return [e.textContent, r.left, r.right]; }));
  assert.equal(boxes.length, 4);
  for (let i = 1; i < boxes.length; i++) assert.ok(boxes[i][1] >= boxes[i - 1][2], 'no overlap: ' + JSON.stringify(boxes));
  // 4분음표 넷인 마디에서 앞 두 박에 긴 이름: 둘째 박 기호와 겹치지 않음 (마지막 줄이라 늘리지 않은 폭에서도)
  await page.evaluate(() => { localStorage.setItem('tabEditorScore', JSON.stringify({ version: 4, bpm: 120, measures: [{ id: 1, timeSig: { num: 4, den: 4 },
    beats: [0, 48, 96, 144].map(t => ({ time: t, duration: 48, notes: [{ pitch: 60, string: 2 }] })),
    chords: [{ time: 0, root: 'A#', quality: 'm7b5' }, { time: 48, root: 'C', quality: '7' }] }] })); });
  await page.reload(); await page.waitForTimeout(300);
  const two = await page.evaluate(() => [...document.querySelectorAll('.chord-symbol')].map((e) => { const r = e.getBoundingClientRect(); return [r.left, r.right]; }));
  assert.ok(two[1][0] >= two[0][1], 'no overlap (quarters): ' + JSON.stringify(two));

  console.log(errs.join('\n') || 'chord UI tests passed'); await b.close();
})().catch(e => { console.log('FAIL', e.message); process.exit(1); });
