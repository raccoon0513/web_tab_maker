// 실행: npm test (tests/README.md 참고)
// 리하모니 2단계 (REHARM_PLAN.md 7장): 악보의 기호를 고르면 코드 창에 "바꿔 볼 코드" 목록.
// 자리(그림 아래, 근음·종류 열 위), 진행 + 방법 이름, 퀀타이즈 칸에 따라 ii–V, 클릭 = 적용(소리, 알림, 고른 기호 그대로),
// 되돌리기 한 번, 목록 안 키(↑↓ Enter Esc가 악보 쪽으로 넘어가지 않음), 후보 없음, 밝은·어두운 화면
// 구간 리하모니 (12장): 구간을 고르면 방법마다 한 줄 + 바뀌는 곳 수, 0곳은 누를 수 없음, 적용(되돌리기 한 번, 구간 그대로), 반주 만들기와 이어 쓰기
const { BASE_URL, output } = require('./support/env.cjs');
const { clickLane } = require('./support/lane.cjs');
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
  const pos = async () => (await page.textContent('.statusbar')).match(/위치\s*(\d+마디 [\d.]+박)/)[1];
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

  // 어두운 화면 (Dm을 고른 목록), Esc로 음 쪽으로 돌아가면 없음
  await page.click('.chord-symbol:text-is("Dm")'); await page.waitForTimeout(80);
  assert.ok(await page.locator('.chord-reharm-item').count() > 0);
  await page.click('button[title="어두운 화면으로"]'); await page.waitForTimeout(100);
  await page.screenshot({ path: output('reharm_dark.png') });
  await page.click('button[title="밝은 화면으로"]');
  await key('Escape');
  assert.equal(await page.locator('.chord-reharm').count(), 0);

  // --- 구간 리하모니: 기호 대신 구간(1~4마디)을 고름 ---
  await page.evaluate((d) => localStorage.setItem('tabEditorScore', JSON.stringify(d)), { version: 4, bpm: 100, instrument: 'piano', measures });
  await page.reload(); await page.waitForTimeout(300);
  await page.click('body', { position: { x: 5, y: 5 } });
  await page.click('.chord-quantize button[data-unit="measure"]'); await page.waitForTimeout(80);
  assert.equal(await pos(), '1마디 1박');
  assert.equal(await page.locator('.chord-reharm').count(), 0, '구간도 기호도 없음');
  // 음 구간(입력 모드 Shift+→)에는 목록이 나오지 않음. 코드 구역을 클릭하면 음 구간은 풀림
  await key('Shift+ArrowRight');
  assert.ok((await page.textContent('.statusbar')).includes('선택 2박'));
  assert.equal(await page.locator('.chord-reharm').count(), 0, '음 구간에는 없음');
  await clickLane(page, 1);
  assert.ok(!(await page.textContent('.statusbar')).includes('선택 2박'));
  assert.equal(await page.locator('.chord-symbol.is-selected').count(), 1, '칸 첫머리의 기호를 고름');
  // Shift+→ 세 번 = 시작 마디 + 세 마디 = 1~4마디
  for (let i = 0; i < 3; i++) await key('Shift+ArrowRight');
  assert.ok((await page.textContent('.statusbar')).includes('선택 16박'));
  assert.equal(await page.locator('.chord-reharm').count(), 1);
  // 방법마다 한 줄 (대리·차용·도미넌트로는 없음). 마디 칸이면 끼울 자리가 없어 넷은 "바꿀 곳 없음"(누를 수 없음)
  assert.deepEqual(await rows(), [
    ['FM7 → CM7 → Dm7 → G7', '텐션 4곳'],
    ['바꿀 곳 없음', '세컨더리 도미넌트'],
    ['바꿀 곳 없음', 'ii–V'],
    ['바꿀 곳 없음', '트라이톤'],
    ['바꿀 곳 없음', '경과 dim'],
  ]);
  assert.deepEqual(await page.$$eval('.chord-reharm-item', es => es.map(e => e.disabled)), [false, true, true, true, true]);
  // 반 마디 칸: 세컨더리 3곳, 경과 dim 1곳 (구간은 그대로)
  await page.click('.chord-quantize button[data-unit="half"]'); await page.waitForTimeout(100);
  assert.ok((await page.textContent('.statusbar')).includes('선택 16박'));
  assert.deepEqual((await rows()).map(r => r[1]), ['텐션 4곳', '세컨더리 도미넌트 3곳', 'ii–V', '트라이톤', '경과 dim 1곳']);
  const secRow = page.locator('.chord-reharm-item', { hasText: '세컨더리' });
  assert.equal(await secRow.locator('.chord-reharm-seq').textContent(), 'F → G7 → C → A7 → Dm → D7 → G');
  assert.equal(await secRow.getAttribute('title'), 'F → G7 → C → A7 → Dm → D7 → G', '잘린 진행은 title로');
  assert.deepEqual(await secRow.locator('.chord-reharm-new').allTextContents(), ['G7', 'A7', 'D7']);
  await page.screenshot({ path: output('reharm_range_light.png') });

  // 클릭 = 적용: 끼운 코드 셋, 알림, 구간 그대로, 진행을 소리로 (코드 일곱, 0.45초 간격), 다시 계산한 목록
  await page.evaluate(() => { window.__starts = []; });
  await secRow.click(); await page.waitForTimeout(150);
  assert.deepEqual(await symbols(), ['F', 'G7', 'C', 'A7', 'Dm', 'D7', 'G', 'N.C.']);
  assert.equal(await status(), '코드 3곳을 바꿨습니다 (세컨더리 도미넌트).');
  assert.ok((await page.textContent('.statusbar')).includes('선택 16박'), '구간은 그대로');
  const rangeStarts = await page.evaluate(() => window.__starts);
  assert.equal(new Set(rangeStarts.map(t => t.toFixed(3))).size, 7, JSON.stringify(rangeStarts));
  assert.deepEqual((await rows()).map(r => r[1]).slice(0, 2), ['텐션 7곳', '세컨더리 도미넌트']);
  // 이어서 반주 만들기 = 그 구간만, 새 코드로 (2마디 뒤 반 A7의 C#이 반주에)
  await page.click('.chord-accomp-row button:text-is("만들기")'); await page.waitForTimeout(150);
  const acc = await page.evaluate(() => JSON.parse(localStorage.getItem('tabEditorScore')).measures
    .map(m => m.beats.flatMap(b => b.notes.filter(n => n.acc).map(n => ({ t: b.time, pc: n.pitch % 12 })))));
  assert.ok(acc.slice(0, 4).every(a => a.length > 0), '1~4마디 반주');
  assert.equal(acc[4].length, 0, '구간 밖(N.C.)은 없음');
  assert.ok(acc[1].some(a => a.t >= 96 && a.pc === 1), 'A7의 C#');
  // 되돌리기: 반주 한 번, 리하모니 한 번
  await key('Control+z');
  assert.ok((await page.evaluate(() => JSON.parse(localStorage.getItem('tabEditorScore')).measures.every(m => m.beats.every(b => b.notes.every(n => !n.acc))))));
  assert.deepEqual(await symbols(), ['F', 'G7', 'C', 'A7', 'Dm', 'D7', 'G', 'N.C.']);
  await key('Control+z');
  assert.deepEqual(await symbols(), ['F', 'C', 'Dm', 'G', 'N.C.']);
  // 되돌리면 구간은 풀림 (다른 편집과 같음) → 다시 고름
  assert.equal(await page.locator('.chord-reharm').count(), 0);
  for (let i = 0; i < 12 && await pos() !== '1마디 1박'; i++) await key('ArrowLeft');
  assert.equal(await pos(), '1마디 1박');
  // 반 마디 칸: 시작 칸 + 일곱 칸 = 1~4마디
  for (let i = 0; i < 7; i++) await key('Shift+ArrowRight');
  assert.ok((await page.textContent('.statusbar')).includes('선택 16박'));

  // 목록 안 키: 누를 수 없는 줄은 건너뜀 (텐션 → 세컨더리 → 경과 dim), Enter = 적용
  await page.focus('.chord-reharm-item[data-index="0"]');
  await key('ArrowDown');
  assert.equal(await active(), 1);
  await key('ArrowDown');
  assert.equal(await active(), 4);
  await key('ArrowDown');
  assert.equal(await active(), 4, '끝에서 멈춤');
  await key('Enter');
  assert.deepEqual(await symbols(), ['F', 'C', 'C#dim7', 'Dm', 'G', 'N.C.']);
  assert.equal(await status(), '코드 1곳을 바꿨습니다 (경과 dim).');
  // 어두운 화면 (경과 dim을 적용한 뒤의 구간 목록)
  await page.click('button[title="어두운 화면으로"]'); await page.waitForTimeout(100);
  await page.screenshot({ path: output('reharm_range_dark.png') });
  await page.click('button[title="밝은 화면으로"]');
  // Esc = 구간 풀기 → 목록 칸도 없음
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await key('Escape');
  assert.equal(await page.locator('.chord-reharm').count(), 0);
  await key('Control+z');
  assert.deepEqual(await symbols(), ['F', 'C', 'Dm', 'G', 'N.C.']);

  assert.deepEqual(errs, []);
  console.log('reharm ui ok');
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
