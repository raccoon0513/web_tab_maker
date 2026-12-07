// 실행: npm test (tests/README.md 참고)
// 코드 모드: A 키, 오른쪽 코드 창(근음·종류·검색·그림·토글·퀀타이즈), 기호 넣기(Enter·끌어다 놓기. 클릭은 커서만),
// 기호 고르기·바꾸기·반음·지우기, 구간 지우기, 되돌리기. 열 클릭으로 코드 알아보기·목록 끌기는 chordpick.ui.test.cjs
const { BASE_URL, output } = require('./support/env.cjs');
const { chromium } = require('playwright');
const assert = require('assert');
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const page = await b.newPage({ viewport: { width: 1440, height: 900 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto(BASE_URL);
  const n4 = (t, p) => ({ time: t, duration: 48, notes: [{ pitch: p, string: 2 }] });
  await page.evaluate((ms) => { localStorage.clear(); localStorage.setItem('tabEditorScore', JSON.stringify({ version: 4, bpm: 120, measures: ms })); }, [
    { id: 1, timeSig: { num: 4, den: 4 }, beats: [n4(0, 60), n4(48, 62), n4(96, 64), n4(144, 65)] },
    { id: 2, timeSig: { num: 4, den: 4 }, beats: [n4(0, 67)] },
    { id: 3, timeSig: { num: 3, den: 4 }, beats: [] },
  ]);
  await page.reload(); await page.waitForTimeout(300);
  await page.click('body', { position: { x: 5, y: 5 } });
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('tabEditorScore')));
  const chordsIn = async (mi) => ((await saved()).measures[mi].chords || []).map(c => [c.time, c.root || '', c.quality, c.bass || '']);
  const pos = async () => (await page.textContent('.statusbar')).match(/위치\s*(\d+마디 [\d.]+박)/)[1];
  const mode = () => page.$eval('#toolbar-modes button[aria-pressed="true"]', e => e.textContent);
  const current = () => page.textContent('.chord-current');
  const lineWidth = () => page.$eval('.score-line', e => e.getBoundingClientRect().width);
  // 줄 폭은 창 폭을 따라감 (코드 창이 없을 때의 폭을 재 두고, 창이 열리면 그보다 280px 좁음)
  let fullWidth = 0;
  const pressedIn = (sel) => page.$$eval(`${sel} .chord-item[aria-pressed="true"]`, es => es.map(e => e.textContent));
  // 퀀타이즈 버튼 묶음: 눌린 단위, 단위 고르기, 버튼마다 음표 그림(없으면 글자)
  const quant = () => page.getAttribute('.chord-quantize button[aria-pressed="true"]', 'data-unit');
  const pickQuant = (unit) => page.click(`.chord-quantize button[data-unit="${unit}"]`);
  const quantGlyphs = () => page.$$eval('.chord-quantize button', es => es.map(e => e.textContent));

  // A: 컴퓨터 건반 입력이 켜져 있으면 안 됨 (A는 건반 키가 아니라 음도 안 들어감)
  await page.keyboard.press('a');
  assert.equal(await mode(), '입력'); assert.equal(await page.locator('.chord-panel').count(), 0);
  fullWidth = await lineWidth();
  assert.ok(fullWidth > 1200, `line follows window: ${fullWidth}`);
  await page.keyboard.press('Alt+k'); await page.keyboard.press('a');
  assert.equal(await mode(), '코드');
  assert.equal(await page.locator('.chord-panel').count(), 1);
  assert.equal(await page.locator('.key-panel').count(), 0, 'no piano keys panel');
  assert.equal(await lineWidth(), fullWidth - 280, 'score narrows');
  // 창은 도구 줄 바로 아래에서 상태 줄 바로 위까지
  const geo = await page.evaluate(() => {
    const r = (s) => document.querySelector(s).getBoundingClientRect();
    return { panel: r('.chord-panel'), tool: r('.toolbar'), status: r('.statusbar'), w: innerWidth };
  });
  assert.ok(Math.abs(geo.panel.top - geo.tool.bottom) <= 1 && Math.abs(geo.panel.bottom - geo.status.top) <= 1 && Math.abs(geo.panel.right - geo.w) <= 1, JSON.stringify(geo));
  assert.equal(geo.panel.width, 280);
  // 퀀타이즈: 창 안의 음표 그림 버튼 묶음, 기본 마디. 4/4 = 온음표 / 2분 / 4분 / 8분
  assert.equal(await page.locator('.chord-panel .chord-quantize').count(), 1);
  assert.equal(await quant(), 'measure');
  assert.deepEqual(await quantGlyphs(), ['', '', '', '']);
  assert.equal(await current(), 'C');

  // 근음 키(고르기만): B = G, 종류 클릭 → GM7
  const before = JSON.stringify(await saved());
  await page.keyboard.press('b');
  assert.deepEqual(await pressedIn('.chord-roots'), ['G']);
  await page.click('.chord-qualities .chord-item:text-is("M7")');
  assert.equal(await current(), 'GM7');
  assert.equal(JSON.stringify(await saved()), before, 'picking does not insert');
  // Enter: 커서 칸에 넣고 한 칸(= 마디) 전진
  await page.keyboard.press('Enter');
  assert.deepEqual(await chordsIn(0), [[0, 'G', 'M7', '']]);
  assert.equal(await pos(), '2마디 1박');
  assert.deepEqual(await page.$$eval('.chord-symbol', es => es.map(e => e.textContent)), ['GM7']);
  // 같은 칸에 다시 넣으면 바뀜 (검은 건반 근음은 C#, Eb, F#, Ab, Bb로)
  await page.keyboard.press('ArrowLeft'); assert.equal(await pos(), '1마디 1박');
  await page.keyboard.press('h'); assert.equal(await current(), 'AbM7');
  await page.keyboard.press('Enter');
  assert.deepEqual(await chordsIn(0), [[0, 'Ab', 'M7', '']]);

  // 퀀타이즈 = 박, 검색칸: 이름 전체 → 바로 고름, Enter로 커서 칸에 넣고 전진
  await pickQuant('beat');
  assert.equal(await quant(), 'beat');
  await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight');
  assert.equal(await pos(), '2마디 3박');
  await page.click('.chord-search'); await page.keyboard.type('Am7/G');
  assert.equal(await current(), 'Am7/G');
  assert.deepEqual(await pressedIn('.chord-qualities'), ['m7']);
  await page.keyboard.press('Enter');
  assert.deepEqual(await chordsIn(1), [[96, 'A', 'm7', 'G']]);
  assert.equal(await page.inputValue('.chord-search'), '', 'search cleared');
  // 친 표기 그대로 (D#), 소문자 근음
  await page.keyboard.type('d#m'); await page.keyboard.press('Enter');
  assert.deepEqual(await chordsIn(1), [[96, 'A', 'm7', 'G'], [144, 'D#', 'm', '']]);
  // 종류만 치면 종류 열을 거름 (M = 메이저도). 못 읽는 이름은 알림
  await page.keyboard.type('M');
  assert.deepEqual(await page.$$eval('.chord-qualities .chord-item', es => es.map(e => e.textContent)), ['maj', 'M7', 'M9']);
  await page.keyboard.press('Backspace'); await page.keyboard.type('xyz'); await page.keyboard.press('Enter');
  assert.ok((await page.textContent('.status-message')).includes('읽을 수 없습니다'));
  await page.fill('.chord-search', ''); await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.activeElement.tagName), 'BODY', 'Esc leaves search');

  // 악보 클릭 = 커서만 그 칸(박)으로 (넣지 않음). 음 하나뿐인 열은 코드를 알아볼 수 없다고 알림. Enter로 넣기
  await page.keyboard.press('z'); await page.click('.chord-qualities .chord-item:text-is("7")');
  const second = await page.evaluate(() => { const r = document.querySelectorAll('.vf-layer .vf-stavenote')[1].getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await page.mouse.click(second.x, second.y);
  assert.deepEqual(await chordsIn(0), [[0, 'Ab', 'M7', '']], 'click does not insert');
  assert.equal(await pos(), '1마디 2박');
  assert.ok((await page.textContent('.status-message')).includes('알아볼 수 없습니다'), await page.textContent('.status-message'));
  assert.equal(await current(), 'C7', 'panel unchanged');
  await page.keyboard.press('Enter');
  assert.deepEqual(await chordsIn(0), [[0, 'Ab', 'M7', ''], [48, 'C', '7', '']]);
  assert.equal(await pos(), '1마디 3박');

  // 기호 클릭 = 고르기 → ↑ 반음, 종류 바꾸기, Delete
  await page.click('.chord-symbol:text-is("AbM7")');
  assert.equal(await page.locator('.chord-symbol.is-selected').count(), 1);
  assert.equal(await page.locator('.chord-symbol-box').count(), 1);
  assert.equal(await current(), 'AbM7', 'panel shows the symbol');
  await page.keyboard.press('ArrowUp');
  assert.deepEqual((await chordsIn(0))[0], [0, 'A', 'M7', '']);
  await page.keyboard.press('ArrowUp');
  assert.deepEqual((await chordsIn(0))[0], [0, 'A#', 'M7', ''], 'up from a natural = sharp (G → G#)');
  await page.click('.chord-qualities .chord-item:text-is("m7")');
  assert.deepEqual((await chordsIn(0))[0], [0, 'A#', 'm7', '']);
  await page.screenshot({ path: output('chordmode_light.png') });
  await page.keyboard.press('Delete');
  assert.deepEqual(await chordsIn(0), [[48, 'C', '7', '']]);
  assert.equal(await page.locator('.chord-symbol.is-selected').count(), 0);
  // 되돌리기
  await page.keyboard.press('Control+z');
  assert.deepEqual(await chordsIn(0), [[0, 'A#', 'm7', ''], [48, 'C', '7', '']]);

  // 구간 지우기: 2마디 1박부터 Shift+→ (박 단위) → Delete = 구간 안의 기호만, 음은 그대로
  await page.click('body', { position: { x: 5, y: 5 } });
  await page.keyboard.press('Escape');
  assert.equal(await pos(), '1마디 1박', 'undo puts cursor back');
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight');   // 1마디 1박 → 2마디 2박
  assert.equal(await pos(), '2마디 2박');
  await page.keyboard.press('Shift+ArrowRight');
  assert.ok((await page.textContent('.statusbar')).includes('선택 2박'));
  await page.keyboard.press('Delete');
  assert.deepEqual(await chordsIn(1), [[144, 'D#', 'm', '']], 'range [2,4) cleared');
  assert.ok((await page.textContent('.status-message')).includes('코드 기호 1개를 지웠습니다'));
  assert.equal((await saved()).measures[1].beats.length, 1, 'notes kept');
  // 구간 없이 Delete = 커서 칸의 기호
  assert.equal(await pos(), '2마디 3박', 'cursor at range head');
  await page.keyboard.press('ArrowRight'); assert.equal(await pos(), '2마디 4박');
  await page.keyboard.press('Backspace');
  assert.deepEqual(await chordsIn(1), []);

  // 그림을 악보로 끌어다 놓기: 2마디 첫 음 자리
  await page.keyboard.press('n');                       // A (종류는 앞에서 고른 m7 그대로)
  const target = await page.evaluate(() => {
    const ov = document.querySelector('.score-overlay').getBoundingClientRect();
    const r = document.querySelectorAll('.vf-layer .vf-stavenote')[4].getBoundingClientRect();
    return { x: r.x + r.width / 2 - ov.x, y: r.y + r.height / 2 - ov.y };
  });
  await page.dragAndDrop('.chord-picture', '.score-overlay', { targetPosition: target });
  assert.deepEqual(await chordsIn(1), [[0, 'A', 'm7', '']], 'dropped the panel chord (Am7)');

  // 3/4 마디: 반 마디를 막고 박을 씀
  await pickQuant('half');
  assert.equal(await quant(), 'half');
  for (let i = 0; i < 2; i++) await page.keyboard.press('ArrowRight');   // 2마디 1박 → 3마디 1박
  assert.equal(await pos(), '3마디 1박');
  assert.equal(await quant(), 'beat');
  assert.equal(await page.$eval('.chord-quantize button[data-unit="half"]', o => o.disabled), true);
  // 3/4: 마디 = 점2분, (막힌) 반 마디 = 점4분, 박 = 4분, 반 박 = 8분
  assert.deepEqual(await quantGlyphs(), ['', '', '', '']);
  await page.keyboard.press('Enter');
  assert.equal(await pos(), '3마디 2박', 'beat step in 3/4');
  assert.equal(await page.evaluate(() => localStorage.getItem('tabEditorChordQuantize')), 'half', 'choice kept');

  // "코드 표기만" 토글 (기본 켬, 기억)
  assert.equal(await page.getAttribute('.chord-symbol-only', 'aria-pressed'), 'true');

  // 어두운 화면
  await page.click('button[title="어두운 화면으로"]'); await page.waitForTimeout(100);
  await page.screenshot({ path: output('chordmode_dark.png') });
  await page.click('button[title="밝은 화면으로"]');

  // A로 나오기: 창 닫힘, 악보 폭 원래대로. 다른 모드에서는 기호를 클릭해도 고르지 않음
  await page.keyboard.press('a');
  assert.equal(await mode(), '입력');
  assert.equal(await page.locator('.chord-panel').count(), 0);
  assert.equal(await page.locator('.chord-quantize').count(), 0);
  assert.equal(await lineWidth(), fullWidth);
  await page.click('.chord-symbol:text-is("Am7")');
  assert.equal(await page.locator('.chord-symbol.is-selected').count(), 0);
  // 툴바 버튼으로도 들어감. 컴퓨터 건반이 켜져 있어도 코드 모드에서는 A로 나옴
  await page.click('#toolbar-modes button:text-is("코드")');
  assert.equal(await page.locator('.chord-panel').count(), 1);
  await page.keyboard.press('Alt+k');
  await page.keyboard.press('a');
  assert.equal(await mode(), '입력');
  await page.keyboard.press('a');
  assert.equal(await mode(), '입력', '건반이 켜져 있으면 A로 들어가지 않음');

  console.log(errs.join('\n') || 'chord mode UI tests passed'); await b.close();
})().catch(e => { console.log('FAIL', e.message); process.exit(1); });
