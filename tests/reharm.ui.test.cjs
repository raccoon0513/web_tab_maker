// 실행: npm test (tests/README.md 참고)
// 리하모니 2단계 (REHARM_PLAN.md 7장): 코드 모드에서 기호를 고르면 코드 창에 "바꿔 볼 코드" 목록.
// 자리(그림 아래, 근음·종류 열 위), 진행 + 방법 이름, 퀀타이즈 칸에 따라 ii–V, 클릭 = 적용(소리, 알림, 고른 기호 그대로),
// 되돌리기 한 번, 목록 안 키(↑↓ Enter Esc가 악보 쪽으로 넘어가지 않음), 후보 없음, 밝은·어두운 화면
const { BASE_URL, output } = require('./support/env.cjs');
const { chromium } = require('playwright');
const assert = require('assert');
(async () => {
  const b = await chromium.launch();
  const page = await b.newPage({ viewport: { width: 1400, height: 900 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  // 삼각파 소리가 시작하는 시각 기록 (적용하면 바뀐 진행을 들려줌)
  await page.addInitScript(() => {
    window.__starts = [];
    const orig = AudioScheduledSourceNode.prototype.start;
    AudioScheduledSourceNode.prototype.start = function (t) {
      if (this instanceof OscillatorNode && this.type === 'triangle') window.__starts.push(t);
      return orig.apply(this, arguments);
    };
  });
  await page.goto(BASE_URL);
  const ts = { num: 4, den: 4 };
  const whole = (pitch) => [{ time: 0, duration: 192, notes: [{ pitch }] }];
  // C장조: F(멜로디 A) → C(E) → Dm(F) → G(D) → N.C.
  const measures = [
    { id: 1, timeSig: ts, key: { tonic: 'C', mode: 'major' }, beats: whole(69), chords: [{ time: 0, root: 'F', quality: 'maj' }] },
    { id: 2, timeSig: ts, beats: whole(64), chords: [{ time: 0, root: 'C', quality: 'maj' }] },
    { id: 3, timeSig: ts, beats: whole(65), chords: [{ time: 0, root: 'D', quality: 'm' }] },
    { id: 4, timeSig: ts, beats: whole(62), chords: [{ time: 0, root: 'G', quality: 'maj' }] },
    { id: 5, timeSig: ts, beats: [], chords: [{ time: 0, quality: 'NC' }] },
  ];
  await page.evaluate((d) => {
    localStorage.clear();
    localStorage.setItem('tabEditorPianoKeys', '0');
    localStorage.setItem('tabEditorView', 'staff');
    localStorage.setItem('tabEditorScore', JSON.stringify(d));
  }, { version: 4, bpm: 100, instrument: 'piano', measures });
  await page.reload(); await page.waitForTimeout(300);
  await page.click('body', { position: { x: 5, y: 5 } });
  await page.keyboard.press('a');
  assert.equal(await page.locator('.chord-panel').count(), 1);

  const symbols = () => page.$$eval('.chord-symbol', es => es.map(e => e.textContent));
  const rows = () => page.$$eval('.chord-reharm-item', es => es.map(e => [e.querySelector('.chord-reharm-seq').textContent, e.querySelector('.chord-reharm-method').textContent]));
  const rowTexts = async () => (await rows()).map(r => r[0]);
  const status = () => page.textContent('.status-message');
  const selected = () => page.$$eval('.chord-symbol.is-selected', es => es.map(e => e.textContent));
  const active = () => page.evaluate(() => {
    const el = document.activeElement;
    return el && el.classList.contains('chord-reharm-item') ? Number(el.dataset.index) : el.tagName;
  });
  const key = async (k) => { await page.keyboard.press(k); await page.waitForTimeout(60); };

  // 기호를 고르지 않았으면 목록 칸이 없음
  assert.equal(await page.locator('.chord-reharm').count(), 0);

  // C를 고르면: 그림 줄 아래, 근음·종류 열 위
  await page.click('.chord-symbol:text-is("C")'); await page.waitForTimeout(100);
  assert.deepEqual(await selected(), ['C']);
  assert.equal(await page.locator('.chord-reharm').count(), 1);
  assert.deepEqual(await page.$eval('.chord-reharm', el => [el.previousElementSibling.className, el.nextElementSibling.className]),
    ['chord-panel-top', 'chord-panel-lists']);
  assert.equal(await page.textContent('.chord-reharm-title'), '바꿔 볼 코드');
  let list = await rows();
  assert.deepEqual(list[0], ['CM7', '텐션']);
  assert.ok(list.some(([t, m]) => t === 'Am7' && m === '대리'), JSON.stringify(list));
  assert.ok(list.some(([t, m]) => t === 'G7 → C' && m === '세컨더리 도미넌트'), JSON.stringify(list));
  // 칸 = 마디: F 한 마디에 ii–V 두 칸이 안 들어감. 반 마디로 바꾸면 나옴
  assert.ok(!(await rowTexts()).includes('Dm7 → G7 → C'));
  await page.click('.chord-quantize button[data-unit="half"]'); await page.waitForTimeout(100);
  assert.ok((await rowTexts()).includes('Dm7 → G7 → C'), JSON.stringify(await rowTexts()));
  // 새 코드와 그대로인 코드는 다르게 (그대로인 C는 흐린 색)
  const iiV = page.locator('.chord-reharm-item', { hasText: 'Dm7 → G7 → C' });
  assert.deepEqual(await iiV.locator('.chord-reharm-new').allTextContents(), ['Dm7', 'G7']);
  assert.deepEqual(await iiV.locator('.chord-reharm-old').allTextContents(), ['C']);
  // 목록이 길면 목록만 스크롤 (창 전체 높이는 그대로)
  assert.equal(await page.$eval('.chord-reharm-list', el => getComputedStyle(el).overflowY), 'auto');
  assert.ok(await page.$eval('.chord-reharm-list', el => el.getBoundingClientRect().height <= 151));
  await page.screenshot({ path: output('reharm_light.png') });

  // 클릭 = 적용: F 자리가 Dm7 + G7 (반 마디씩), 알림, 고른 기호는 C 그대로, 바뀐 진행을 소리로 (코드 셋, 0.45초 간격)
  await page.evaluate(() => { window.__starts = []; });
  await iiV.click(); await page.waitForTimeout(150);
  assert.deepEqual(await symbols(), ['Dm7', 'G7', 'C', 'Dm', 'G', 'N.C.']);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('tabEditorScore')).measures.map(m => (m.chords || []).map(c => `${c.time}:${c.root || ''}${c.quality}`)));
  assert.deepEqual(saved, [['0:Dm7', '96:G7'], ['0:Cmaj'], ['0:Dm'], ['0:Gmaj'], ['0:NC']]);
  assert.equal(await status(), '코드를 바꿨습니다: Dm7 → G7 → C (ii–V).');
  assert.deepEqual(await selected(), ['C']);
  assert.equal(await page.textContent('.chord-current'), 'C');
  const starts = await page.evaluate(() => window.__starts);
  const groups = [...new Set(starts.map(t => t.toFixed(3)))].map(Number).sort((x, y) => x - y);
  assert.equal(groups.length, 3, JSON.stringify(starts));
  assert.equal(starts.length, 4 + 4 + 3, 'Dm7 G7 C');
  assert.ok(Math.abs(groups[1] - groups[0] - 0.45) < 0.01 && Math.abs(groups[2] - groups[1] - 0.45) < 0.01, JSON.stringify(groups));
  // 이미 울리는 진행은 목록에서 빠짐
  assert.ok(!(await rowTexts()).includes('Dm7 → G7 → C'));
  assert.ok(!(await rowTexts()).includes('G7 → C'), '앞이 이미 G7');

  // 되돌리기 한 번 = 적용 한 번
  await key('Control+z');
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('tabEditorScore')).measures[0].chords.map(c => c.root + c.quality)), ['Fmaj']);
  await key('Control+y');
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('tabEditorScore')).measures[0].chords.map(c => c.root + c.quality)), ['Dm7', 'G7']);

  // 목록 안 키: 포커스(Tab으로 들어온 것처럼)가 있으면 ↑↓는 줄 옮기기(기호 반음 옮기기가 아님), Enter = 적용, Esc = 나가기
  await page.click('.chord-symbol:text-is("C")'); await page.waitForTimeout(80);
  const before = await rowTexts();
  await page.focus('.chord-reharm-item[data-index="0"]');
  await key('ArrowDown');
  assert.equal(await active(), 1);
  await key('ArrowDown');
  assert.equal(await active(), 2);
  await key('ArrowUp');
  assert.equal(await active(), 1);
  assert.deepEqual(await selected(), ['C'], '기호는 반음 옮겨지지 않음');
  const symbolCount = (await symbols()).length;
  await key('Enter');
  assert.equal((await symbols()).length, symbolCount, 'Enter가 커서 자리에 코드를 넣지 않음');
  assert.ok((await symbols()).includes(before[1]), `두 번째 후보 ${before[1]} 적용`);
  assert.ok((await status()).startsWith(`코드를 바꿨습니다: ${before[1]} (`), await status());
  await key('Control+z');
  await page.focus('.chord-reharm-item[data-index="0"]');
  await key('Escape');
  assert.equal(await active(), 'BODY');
  assert.equal((await selected()).length, 1, '목록에서 Esc는 고른 기호를 풀지 않음');
  // 목록 밖 Esc는 기호를 풀고 목록 칸도 사라짐
  await key('Escape');
  assert.equal((await selected()).length, 0);
  assert.equal(await page.locator('.chord-reharm').count(), 0);

  // N.C.를 고르면 후보 없음
  await page.click('.chord-symbol:text-is("N.C.")'); await page.waitForTimeout(80);
  assert.equal(await page.textContent('.chord-reharm .chord-list-empty'), '바꿔 볼 코드 없음');
  assert.equal(await page.locator('.chord-reharm-item').count(), 0);

  // 어두운 화면 (Dm을 고른 목록), 코드 모드를 나가면 창과 함께 없음
  await page.click('.chord-symbol:text-is("Dm")'); await page.waitForTimeout(80);
  assert.ok(await page.locator('.chord-reharm-item').count() > 0);
  await page.click('button[title="어두운 화면으로"]'); await page.waitForTimeout(100);
  await page.screenshot({ path: output('reharm_dark.png') });
  await page.click('button[title="밝은 화면으로"]');
  await key('a');
  assert.equal(await page.locator('.chord-reharm').count(), 0);

  assert.deepEqual(errs, []);
  console.log('reharm ui ok');
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
