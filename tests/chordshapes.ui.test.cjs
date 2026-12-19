// 실행: npm test (tests/README.md 참고)
// 코드 창의 기타 모양: 모양 열, 잘라낸 코드 그림(너트 / "3fr", o x), 모양대로 음 넣기,
// Alt+↑↓ 같은 줄 다른 모양, Alt+Shift+↑↓ 근음 줄 바꾸기, 모양 열 클릭으로 넣은 음 바꾸기. 피아노는 모양 열 없음
const { BASE_URL, output } = require('./support/env.cjs');
const { clickLane } = require('./support/lane.cjs');
const { chromium } = require('playwright');
const assert = require('assert');
(async () => {
  const b = await chromium.launch();
  const page = await b.newPage({ viewport: { width: 1400, height: 900 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto(BASE_URL);
  const open = async (instrument, extra = {}) => {
    await page.evaluate(([inst, x]) => {
      localStorage.clear();
      localStorage.setItem('tabEditorPianoKeys', '0');
      Object.entries(x).forEach(([k, v]) => localStorage.setItem(k, v));
      const d = { version: 4, bpm: 120, measures: [{ id: 1, timeSig: { num: 4, den: 4 }, beats: [] }] };
      if (inst) d.instrument = inst;
      localStorage.setItem('tabEditorScore', JSON.stringify(d));
    }, [instrument, extra]);
    await page.reload(); await page.waitForTimeout(300);
    await page.click('body', { position: { x: 5, y: 5 } });
    assert.equal(await page.locator('.chord-panel').count(), 1);
    await clickLane(page, 1);   // 키가 코드 구역에 들게
  };
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('tabEditorScore')));
  const key = async (k) => { await page.keyboard.press(k); await page.waitForTimeout(40); };
  const status = () => page.textContent('.status-message');
  const notesAt = async (m, t) => {
    const beat = (await saved()).measures[m].beats.find(x => x.time === t);
    return beat ? beat.notes.map(n => `${n.string}:${n.pitch}`).sort() : null;
  };
  const symbols = async () => (await saved()).measures.flatMap((m) => (m.chords || []).map(c => c.root + (c.quality === 'maj' ? '' : c.quality) + (c.bass ? '/' + c.bass : '')));
  const pressedShape = () => page.getAttribute('.chord-shape-item[aria-pressed="true"]', 'title');
  const shapeItem = (pattern) => `.chord-shape-item[title="운지 ${pattern} (6번 줄부터)"]`;
  const C_OPEN = ['1:64', '2:60', '3:55', '4:52', '5:48'];

  await open(null, { tabEditorChordSymbolOnly: '0' });
  // 모양 열: 개방 코드가 맨 앞에 골라져 있음. 그림 = 너트 + 6번 줄 x + 개방현 o
  assert.equal(await page.locator('.chord-shapes .chord-shape-item').count() >= 4, true);
  assert.equal(await page.textContent('.chord-shapes .chord-shape-item:first-child .chord-shape-label'), '개방 코드');
  assert.ok((await pressedShape()).includes('x32010'));
  assert.equal(await page.locator('.chord-picture .chord-box').count(), 1);
  assert.equal(await page.locator('.chord-box-nut').count(), 1);
  assert.equal(await page.locator('.chord-box-fret').count(), 0);
  const marks = await page.locator('.chord-box-mark').allTextContents();
  assert.deepEqual(marks, ['x', 'o', 'o'], 'x32010: 6번 줄 x, 3·1번 줄 o');
  assert.equal(await page.locator('.chord-box-dot').count(), 3);
  // 다른 모양을 고르면 그림이 "3fr"로
  await page.click(shapeItem('x35553'));
  assert.ok((await pressedShape()).includes('x35553'));
  assert.equal(await page.locator('.chord-box-nut').count(), 0);
  assert.equal(await page.textContent('.chord-box-fret'), '3fr');
  // Enter: 그 모양 그대로
  await page.click('body', { position: { x: 5, y: 5 } });
  await key('Enter');
  assert.deepEqual(await notesAt(0, 0), ['1:67', '2:64', '3:60', '4:55', '5:48']);
  assert.deepEqual(await symbols(), ['C']);
  // Alt+↑: 같은 근음 줄(5번)의 다음 모양 = 개방 코드 (기호는 그대로)
  await key('Alt+ArrowUp');
  assert.deepEqual(await notesAt(0, 0), C_OPEN);
  assert.deepEqual(await symbols(), ['C']);
  assert.ok(/모양: 개방 코드 \(x32010\)/.test(await status()), await status());
  assert.ok((await pressedShape()).includes('x32010'), 'panel follows');
  // Alt+Shift+↑: 근음 줄 5 → 4
  await key('Alt+Shift+ArrowUp');
  assert.deepEqual(await notesAt(0, 0), ['1:76', '2:72', '3:67', '4:60']);
  assert.ok(/4번 줄 10프렛/.test(await status()));
  // Alt+Shift+↓ 두 번: 5 → 6 (6번 줄 E 모양 바레)
  await key('Alt+Shift+ArrowDown'); await key('Alt+Shift+ArrowDown');
  assert.deepEqual(await notesAt(0, 0), ['1:72', '2:67', '3:64', '4:60', '5:55', '6:48']);
  assert.deepEqual(await symbols(), ['C']);
  // 모양 열 클릭으로도 넣은 음이 바뀜
  await page.click(shapeItem('x32010'));
  assert.deepEqual(await notesAt(0, 0), C_OPEN);
  // 되돌리기 한 번 = 모양 바꾸기 한 번
  await key('Control+z');
  assert.deepEqual(await notesAt(0, 0), ['1:72', '2:67', '3:64', '4:60', '5:55', '6:48']);

  // 슬래시 코드: 베이스음이 맨 아래인 모양 (G/B = x20003)
  await page.fill('.chord-search', 'G/B'); await page.press('.chord-search', 'Enter');
  assert.deepEqual(await notesAt(1, 0), ['1:67', '2:59', '3:55', '4:50', '5:47']);
  assert.deepEqual(await symbols(), ['C', 'G/B']);
  // 고른 음이 없을 때 Alt+↑↓는 창의 모양만 (악보는 그대로)
  await page.click('body', { position: { x: 5, y: 5 } });
  await key('Escape');
  const before = JSON.stringify(await saved());
  const was = await pressedShape();
  await key('Alt+ArrowDown');
  assert.notEqual(await pressedShape(), was);
  assert.equal(JSON.stringify(await saved()), before);

  // 개방 코드가 없는 코드(Bb): 첫 모양 = 6번 줄 6프렛 바레, 그림 "6fr"
  await page.fill('.chord-search', 'Bb'); await page.click('body', { position: { x: 5, y: 5 } });
  assert.ok((await pressedShape()).includes('688766'));
  assert.equal(await page.textContent('.chord-box-fret'), '6fr');
  for (const theme of ['light', 'dark']) {
    if (theme === 'dark') await page.click('button[title="어두운 화면으로"]');
    await page.waitForTimeout(150);
    await page.screenshot({ path: output(`chordshapes_${theme}.png`), clip: { x: 1080, y: 60, width: 320, height: 560 } });
  }
  await page.click('button[title="밝은 화면으로"]');

  // 피아노: 모양 열 없음, 그림은 오선보
  await open('piano');
  assert.equal(await page.locator('.chord-shapes').count(), 0);
  assert.equal(await page.locator('.chord-picture-staff').count(), 1);

  console.log(errs.join('\n') || 'chord shapes UI tests passed'); await b.close();
})().catch(e => { console.log('FAIL', e.message); process.exit(1); });
