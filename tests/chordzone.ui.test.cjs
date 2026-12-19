// 실행: npm test (tests/README.md 참고)
// 코드 구역과 음 구역 (2026-12-19 사용자 결정, CHORD_MODE_PLAN.md 13장): 코드 창은 늘 보이고, 악보 위 띠를 클릭하면 키가 코드에,
// 오선보·TAB을 클릭하거나 Esc면 음에. 끌기는 누르기 시작한 곳이 정함. 음 구간과 코드 구간은 서로 건드리지 않음.
// 선택·TAB 입력 모드에서도 같음, 넣은 구성음이 골라진 채 음 키로 이어 가기, 높은 음은 음이 먼저, 접기(기억, 좁은 화면), 음표 그림 안 잘림
const { BASE_URL, output } = require('./support/env.cjs');
const { lanePoint, clickLane } = require('./support/lane.cjs');
const { chromium } = require('playwright');
const assert = require('assert');
(async () => {
  const b = await chromium.launch();
  const page = await b.newPage({ viewport: { width: 1400, height: 900 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto(BASE_URL);
  const ts = { num: 4, den: 4 };
  const q = (time, pitch, string) => ({ time, duration: 48, notes: [{ pitch, string }] });
  const open = async (measures, extra = {}, more = {}) => {
    await page.evaluate(([d, x]) => {
      localStorage.clear();
      Object.entries(x).forEach(([k, v]) => localStorage.setItem(k, v));
      localStorage.setItem('tabEditorScore', JSON.stringify(d));
    }, [{ version: 4, bpm: 120, measures, ...more }, extra]);
    await page.reload(); await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(250);
    await page.click('body', { position: { x: 5, y: 5 } });
  };
  const saved = async () => (await page.evaluate(() => JSON.parse(localStorage.getItem('tabEditorScore')))).measures;
  const key = async (k) => { await page.keyboard.press(k); await page.waitForTimeout(50); };
  const status = () => page.textContent('.status-message');
  const bar = () => page.textContent('.status-row');
  const inLane = async () => (await page.locator('.chord-zone-cell').count()) === 1;
  const pos = async () => (await bar()).match(/위치\s*(\d+마디 [\d.]+박)/)[1];
  const notes = async () => (await saved()).map(m => m.beats.map(x => [x.time, ...x.notes.map(n => n.pitch)]));
  const symbols = async () => (await saved()).map(m => (m.chords || []).map(c => `${c.time}:${c.root}${c.quality}`));
  const selected = () => page.$$eval('.chord-symbol.is-selected', es => es.map(e => e.textContent));
  const selectedNotes = () => page.locator('.selected-note').count();
  const mode = (name) => page.click(`#toolbar-modes button:text-is("${name}")`);
  // n번째 음표의 가운데 (오선보 머리 묶음), n번째 TAB 숫자 근처
  const staffNote = (i) => page.evaluate((k) => { const r = document.querySelectorAll('.vf-layer .vf-stavenote')[k].getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, i);
  const drag = async (from, to) => {
    await page.mouse.move(from.x, from.y); await page.mouse.down();
    await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 3 }); await page.mouse.move(to.x, to.y, { steps: 3 });
    await page.mouse.up(); await page.waitForTimeout(50);
  };
  const song = [
    { id: 1, timeSig: ts, beats: [q(0, 64, 1), q(48, 65, 1), q(96, 67, 1), q(144, 69, 1)], chords: [{ time: 0, root: 'C', quality: 'maj' }] },
    { id: 2, timeSig: ts, beats: [q(0, 60, 2), q(96, 62, 2)], chords: [{ time: 0, root: 'G', quality: '7' }] },
    { id: 3, timeSig: ts, beats: [] },
  ];

  // --- 띠는 기호가 없어도 보이고, 첫 기호를 넣어도 악보가 밀리지 않음 ---
  await open([{ id: 1, timeSig: ts, beats: [q(0, 64, 1)] }]);
  assert.equal(await page.locator('.chord-lane').count(), 1);
  const topOf = () => page.$eval('.vf-layer .vf-stave', e => e.getBoundingClientRect().top);
  const top0 = await topOf();
  assert.equal(await inLane(), false, '처음에는 음 쪽');
  assert.equal(await page.locator('.score-cursor').count(), 1);
  await clickLane(page, 1);
  assert.equal(await inLane(), true);
  assert.equal(await page.locator('.score-cursor').count(), 0, '음 커서는 숨김');
  assert.equal(await page.locator('.chord-lane-range').count(), 1, '고른 칸');
  await key('Enter');
  assert.deepEqual(await symbols(), [['0:Cmaj'], []]);
  assert.equal(await topOf(), top0, '악보가 밀리지 않음');
  assert.equal(await pos(), '2마디 1박');

  // --- 창 목록을 누르고 곧바로(포커스가 빠지기 전) Enter = 넣기, Tab으로 간 버튼에서 Enter = 그 버튼 누르기 ---
  await open([{ id: 1, timeSig: ts, beats: [q(0, 64, 1)] }]);
  const tagAtEnter = await page.evaluate(async () => {
    const item = [...document.querySelectorAll('.chord-roots .chord-item')].find(e => e.textContent === 'A');
    item.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })); item.focus(); item.click();
    for (let i = 0; i < 20; i++) await Promise.resolve(); // 화면 갱신만 기다리고 타이머(포커스 빼기)는 아직
    const tag = document.activeElement.tagName;
    item.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    return tag;
  });
  await page.waitForTimeout(50);
  assert.equal(tagAtEnter, 'BUTTON', '포커스가 아직 버튼에 있는 때');
  assert.deepEqual(await symbols(), [['0:Amaj'], []], '누르자마자 Enter');
  await page.focus('.chord-search'); await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.tagName), 'BUTTON');
  await page.keyboard.press('Enter'); await page.waitForTimeout(50);
  assert.deepEqual(await symbols(), [['0:Amaj'], []], 'Tab으로 간 버튼의 Enter는 넣기가 아님');

  // --- 음 키: 코드 구역에서는 안 들어가고 알림, Esc·오선보 클릭 뒤에는 들어감 ---
  await open(song);
  const noteBefore = await notes();
  await clickLane(page, 3);
  await key('z');
  assert.deepEqual(await notes(), noteBefore, '음이 들어가지 않음');
  assert.ok(/코드 구역입니다/.test(await status()), await status());
  await key('Control+c');
  assert.ok(/음에만 됩니다/.test(await status()), await status());
  await key('Escape');
  assert.equal(await inLane(), false);
  assert.equal(await page.locator('.score-cursor').count(), 1);
  await key('z');
  assert.deepEqual((await notes())[2], [[0, 48]], 'Esc 뒤에는 C3');
  await key('Control+z');
  // 화면 건반 클릭도 음 쪽으로
  await clickLane(page, 3);
  await page.click('.white-key[aria-label="D3"]'); await page.waitForTimeout(80);
  assert.equal(await inLane(), false);
  assert.deepEqual((await notes())[2], [[0, 50]]);
  await key('Control+z');

  // --- 코드 키: ←→는 한 칸씩 + 그 칸의 기호 고르기, ↑↓ 반음, Delete는 기호만 ---
  await clickLane(page, 1);
  assert.deepEqual(await selected(), ['C']);
  await key('ArrowRight');
  assert.deepEqual(await selected(), ['G7']);
  assert.equal(await page.textContent('.chord-current'), 'G7');
  await key('ArrowUp');
  assert.deepEqual(await symbols(), [['0:Cmaj'], ['0:G#7'], []]);
  await key('ArrowDown');
  assert.deepEqual((await symbols())[1], ['0:G7']);
  await key('ArrowRight');
  assert.deepEqual(await selected(), [], '빈 칸');
  assert.equal(await page.textContent('.chord-current'), 'G7', '빈 칸에서는 창의 코드 그대로');
  await key('ArrowLeft'); await key('Delete');
  assert.deepEqual(await symbols(), [['0:Cmaj'], [], []]);
  assert.deepEqual(await notes(), noteBefore, '음은 그대로');
  await key('Control+z');

  // --- 끌기는 시작한 곳이 정함 ---
  const l1 = await lanePoint(page, 1);
  const l2 = await lanePoint(page, 2, 60);
  const n1 = await staffNote(1);
  const n4 = await staffNote(4);
  // 띠에서 시작해 오선보로 내려가도 코드 구간
  await drag(l1, { x: l2.x, y: n4.y });
  assert.ok((await bar()).includes('코드 선택 8박'), await bar());
  assert.equal(await page.locator('.score-range').count(), 0);
  assert.ok(await page.locator('.chord-lane-range').count() >= 1);
  await page.screenshot({ path: output('chordzone_range_light.png') });
  await key('Delete');
  assert.deepEqual(await symbols(), [[], [], []]);
  assert.deepEqual(await notes(), noteBefore, '코드 구간 Delete는 음을 안 지움');
  await key('Control+z');
  // 오선보에서 시작해 띠로 올라가도 음 구간 (2~4박)
  const n3 = await staffNote(3);
  await drag(n1, { x: n3.x, y: l1.y });
  assert.equal(await inLane(), false);
  assert.ok((await bar()).includes('선택 3박') && !(await bar()).includes('코드 선택'), await bar());
  assert.equal(await page.locator('.chord-lane-range').count(), 0);
  assert.equal(await page.locator('.chord-reharm').count(), 0, '음 구간에는 바꿔 볼 코드가 없음');
  // 음 구간이 있을 때 띠를 클릭하면 구간은 풀리고, Delete는 그 칸의 기호만
  await clickLane(page, 2);
  assert.ok(!(await bar()).includes('선택 3박'));
  await key('Delete');
  assert.deepEqual(await symbols(), [['0:Cmaj'], [], []]);
  assert.deepEqual(await notes(), noteBefore);
  await key('Control+z');
  // Shift+클릭 = 커서 칸부터 그 칸까지 코드 구간
  await clickLane(page, 1); await clickLane(page, 3, { shift: true });
  assert.ok((await bar()).includes('코드 선택 12박'), await bar());
  // 기호에서 시작한 끌기는 그 기호를 고르는 것으로만
  const g7 = await page.evaluate(() => { const e = [...document.querySelectorAll('.chord-symbol')].find(x => x.textContent === 'G7'); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await drag(g7, { x: g7.x + 120, y: g7.y });
  assert.deepEqual(await selected(), ['G7']);
  assert.deepEqual(await symbols(), [['0:Cmaj'], ['0:G7'], []]);

  // --- 선택 모드: 띠 끌기는 코드 구간, 오선보 끌기는 음 네모. Enter = 고른 음의 칸에 ---
  await mode('선택');
  assert.equal(await inLane(), false, '모드를 바꾸면 음 쪽');
  assert.equal(await selectedNotes() > 0, true);
  await drag(l1, l2);
  assert.ok((await bar()).includes('코드 선택 8박'));
  assert.equal(await page.locator('.chord-follow-toggle').count(), 0);
  assert.equal(await selectedNotes(), 0, '음 선택은 풀림');
  await drag({ x: n1.x - 14, y: l1.y + 22 }, { x: n3.x + 14, y: n1.y + 60 });
  assert.equal(await inLane(), false);
  assert.ok(await selectedNotes() >= 3, '네모 선택');
  await page.click('.chord-quantize button[data-unit="beat"]');
  const solo = await staffNote(5);   // 2마디 3박의 음
  await page.mouse.click(solo.x, solo.y);
  if (await selectedNotes() === 0) {
    // 음표 머리를 누르지 못했으면(기둥 가운데) TAB 숫자를 누름
    const t = await page.evaluate(() => { const r = [...document.querySelectorAll('.vf-layer .vf-tabnote')][5].getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    await page.mouse.click(t.x, t.y);
  }
  assert.ok(await selectedNotes() >= 1, '음 하나를 고름');
  await page.click('.chord-roots .chord-item:text-is("F")'); await page.waitForTimeout(50);
  await key('Enter');
  assert.deepEqual((await symbols())[1], ['0:G7', '96:F7'], '고른 음의 칸에 넣음');
  assert.ok(await selectedNotes() >= 1, '고른 음은 그대로');
  await key('Control+z');

  // --- TAB 입력 모드: 띠를 클릭하면 숫자가 음을 넣지 않음, 지판 클릭은 음 쪽으로 ---
  await mode('TAB 입력');
  await clickLane(page, 3);
  assert.equal(await page.locator('.tab-string-cursor').count(), 0);
  await key('5');
  assert.deepEqual(await notes(), noteBefore);
  assert.ok(/코드 구역입니다/.test(await status()));
  await key('Escape');
  assert.equal(await page.locator('.tab-string-cursor').count(), 1);
  await key('5');
  assert.deepEqual((await notes())[2], [[0, 69]], '1번 줄 5프렛');
  await key('Control+z');

  // --- 코드 표기만을 끄고 입력 모드에서 Enter: 넣은 구성음이 골라져 ↑가 그 음에, 이어서 친 음 키는 음을 넣음 ---
  await mode('입력');
  await page.click('.chord-symbol-only');
  await page.click('.chord-quantize button[data-unit="measure"]');
  await page.click('.chord-roots .chord-item:text-is("C")'); await page.click('.chord-qualities .chord-item:text-is("maj")');
  await clickLane(page, 3); await key('Escape');
  assert.equal(await pos(), '3마디 1박');
  await key('Enter');
  assert.deepEqual((await notes())[2].map(x => x.slice(1).sort((m, n) => m - n)), [[48, 52, 55, 60, 64]]);
  assert.equal(await inLane(), false, 'Enter는 구역을 바꾸지 않음');
  assert.equal(await pos(), '4마디 1박');
  await key('ArrowUp');
  assert.deepEqual((await notes())[2].map(x => x.slice(1).sort((m, n) => m - n)), [[49, 53, 56, 61, 65]], '↑ = 넣은 음 반음');
  await key('z');
  assert.equal(await selectedNotes(), 0, '음을 치면 풀림');
  assert.deepEqual((await notes())[3], [[0, 48]]);

  // --- 띠까지 올라온 높은 음: 음표 머리를 누르면 음 ---
  await open([{ id: 1, timeSig: ts, beats: [{ time: 0, duration: 192, notes: [{ pitch: 79, string: 1 }] }] }], { tabEditorView: 'staff' });
  const high = await page.evaluate(() => {
    const lane = document.querySelector('.chord-lane').getBoundingClientRect();
    const r = document.querySelector('.vf-layer .vf-stavenote .vf-notehead').getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2, inLane: r.y + r.height / 2 > lane.top && r.y + r.height / 2 < lane.bottom };
  });
  assert.equal(high.inLane, true, 'G5는 띠 안에 그려짐 (한 옥타브 높게 적음)');
  await mode('선택'); await page.mouse.click(5, 300);
  await page.mouse.click(high.x, high.y); await page.waitForTimeout(50);
  assert.equal(await inLane(), false);
  assert.equal(await selectedNotes(), 1, '높은 음을 고름');
  await clickLane(page, 1);
  assert.equal(await inLane(), true, '음에서 떨어진 자리는 띠');

  // --- 접기: 접어도 띠는 그대로 쓰고, Enter는 넣지 않음. 브라우저에 기억. 튜토에서는 창도 버튼도 없음 ---
  await open(song);
  await page.click('.chord-panel-fold'); await page.waitForTimeout(80);
  assert.equal(await page.locator('.chord-panel').count(), 0);
  assert.equal(await page.textContent('.chord-panel-fold'), '코드');
  await page.reload(); await page.waitForTimeout(250);
  assert.equal(await page.locator('.chord-panel').count(), 0, '접은 것을 기억');
  await clickLane(page, 1);
  assert.deepEqual(await selected(), ['C']);
  await key('ArrowUp');
  assert.deepEqual((await symbols())[0], ['0:C#maj']);
  await key('Enter');
  assert.deepEqual((await symbols()).slice(1), [['0:G7'], []], '접혀 있으면 Enter로 넣지 않음');
  await page.click('button:text-is("튜토")'); await page.waitForTimeout(100);
  assert.equal(await page.locator('.chord-panel-fold').count(), 0);
  await page.click('button:text-is("둘 다")'); await page.waitForTimeout(100);
  await page.click('.chord-panel-fold');
  assert.equal(await page.locator('.chord-panel').count(), 1);
  // 좁은 화면에서는 고른 적이 없으면 접혀 있음
  await page.setViewportSize({ width: 700, height: 900 });
  await open(song);
  assert.equal(await page.locator('.chord-panel').count(), 0, '좁은 화면');
  await page.setViewportSize({ width: 1400, height: 900 });

  // --- 퀀타이즈·길이 버튼의 음표 그림이 아래에서 잘리지 않음: 버튼 안 맨 아래 1px 줄에 잉크가 없음 ---
  const zoom = await b.newPage({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 4 });
  await zoom.goto(BASE_URL); await zoom.evaluate(() => document.fonts.ready); await zoom.waitForTimeout(250);
  for (const sel of ['.chord-quantize button', '.length-buttons button']) {
    const buttons = zoom.locator(sel);
    for (let i = 0; i < await buttons.count(); i++) {
      const box = await buttons.nth(i).boundingBox();
      const strip = (y) => zoom.screenshot({ clip: { x: box.x + 2, y, width: box.width - 4, height: 1 } });
      // 글자가 없는 왼쪽 위 줄과 견줘 색이 하나뿐인지 본다
      const ink = await zoom.evaluate(async (b64) => {
        const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode();
        const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
        const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0);
        const d = ctx.getImageData(0, 0, c.width, c.height).data;
        let diff = 0;
        for (let k = 4; k < d.length; k += 4) if (Math.abs(d[k] - d[0]) + Math.abs(d[k + 1] - d[1]) + Math.abs(d[k + 2] - d[2]) > 60) diff += 1;
        return diff;
      }, (await strip(box.y + box.height - 1)).toString('base64'));
      assert.equal(ink, 0, `${sel} ${i}: 음표 아래가 잘림`);
    }
  }
  await zoom.close();

  // 어두운 화면
  await page.click('button[title="어두운 화면으로"]'); await page.waitForTimeout(150);
  if (await page.locator('.chord-panel').count() === 0) await page.click('.chord-panel-fold');
  await clickLane(page, 2);
  await page.screenshot({ path: output('chordzone_dark.png') });

  assert.deepEqual(errs, []);
  console.log('chord zone UI tests passed');
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
