// 실행: npm test (tests/README.md 참고)
// 코드 창 다듬기 (2026-12-05 사용자 요청): 창 순서(이름 → 검색 → 퀀타이즈 → 코드 표기만), 종류 열 maj·min, 묶음 이름 없음,
// 악보 클릭 = 그 열의 코드 알아보기 (기타는 그 열의 운지 그림), 그림·근음·종류·모양 끌어다 놓기,
// 마지막 마디 뒤 빈 곳에 놓으면 마디를 붙임, 켜진 토글 버튼은 강조색
const { BASE_URL, output } = require('./support/env.cjs');
const { chromium } = require('playwright');
const assert = require('assert');
(async () => {
  const b = await chromium.launch();
  const page = await b.newPage({ viewport: { width: 1400, height: 900 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto(BASE_URL);
  const open = async (data, extra = {}) => {
    await page.evaluate(([d, x]) => {
      localStorage.clear();
      localStorage.setItem('tabEditorPianoKeys', '0');
      Object.entries(x).forEach(([k, v]) => localStorage.setItem(k, v));
      localStorage.setItem('tabEditorScore', JSON.stringify(d));
    }, [data, extra]);
    await page.reload(); await page.waitForTimeout(300);
    await page.click('body', { position: { x: 5, y: 5 } });
    assert.equal(await page.locator('.chord-panel').count(), 1);
  };
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('tabEditorScore')));
  const status = () => page.textContent('.status-message');
  const current = () => page.textContent('.chord-current');
  const pos = async () => (await page.textContent('.statusbar')).match(/위치\s*(\d+마디 [\d.]+박)/)[1];
  const symbols = async () => (await saved()).measures.flatMap((m, mi) => (m.chords || []).map(c => [mi + 1, c.time, c.quality === 'NC' ? 'N.C.' : c.root + (c.quality === 'maj' ? '' : c.quality) + (c.bass ? '/' + c.bass : '')]));
  const notesAt = async (m, t) => {
    const beat = (await saved()).measures[m].beats.find(x => x.time === t);
    return beat ? beat.notes.map(n => (n.string ? `${n.string}:${n.pitch}` : n.pitch)).sort((x, y) => String(x).localeCompare(String(y), 'en', { numeric: true })) : null;
  };
  // n번째 음표(오선보 머리 묶음)의 가운데 (화면 좌표)
  const noteCenter = (i) => page.evaluate((k) => { const r = document.querySelectorAll('.vf-layer .vf-stavenote')[k].getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, i);
  const clickNote = async (i) => { const c = await noteCenter(i); await page.mouse.click(c.x, c.y); await page.waitForTimeout(40); };
  // 마지막 줄 아래 빈 곳(종이 안)으로 끌어다 놓기
  const dropBelow = async (source) => {
    const t = await page.evaluate(() => {
      const paper = document.querySelector('.score-paper').getBoundingClientRect();
      const lines = document.querySelectorAll('.score-line');
      const last = lines[lines.length - 1].getBoundingClientRect();
      return { x: 300, y: last.bottom - paper.top + 8 };
    });
    await page.dragAndDrop(source, '.score-paper', { targetPosition: t });
    await page.waitForTimeout(60);
  };
  // 마지막 줄의 마지막 마디 오른쪽 빈 곳 (같은 줄 안)으로 끌어다 놓기
  const dropRightOfLast = async (source) => {
    const t = await page.evaluate(() => {
      const ovs = document.querySelectorAll('.score-overlay');
      const r = ovs[ovs.length - 1].getBoundingClientRect();
      return { index: ovs.length - 1, x: r.width - 20, y: r.height / 2 };
    });
    await page.dragAndDrop(source, `.score-line:nth-child(${t.index + 2}) .score-overlay`, { targetPosition: { x: t.x, y: t.y } });
    await page.waitForTimeout(60);
  };
  const s = (string, pitch) => ({ string, pitch });

  // --- 기타 ---
  // 1마디: 0 = 개방 C(x32010), 96 = 악보 운지 C(x3x010, 모양 열에 없음), 144 = 음 하나
  await open({ version: 4, bpm: 120, measures: [{ id: 1, timeSig: { num: 4, den: 4 }, beats: [
    { time: 0, duration: 96, notes: [s(5, 48), s(4, 52), s(3, 55), s(2, 60), s(1, 64)] },
    { time: 96, duration: 48, notes: [s(5, 48), s(3, 55), s(2, 60), s(1, 64), { string: 4, mute: true }] },
    { time: 144, duration: 48, notes: [s(2, 62)] },
  ] }] }, { tabEditorChordSymbolOnly: '0', tabEditorChordQuantize: 'beat' });

  // 창 순서: 이름 → 검색칸 → 퀀타이즈 → 코드 표기만. 툴바에는 퀀타이즈 없음
  const order = await page.$$eval('.chord-panel-info > *', es => es.map(e => e.className.split(' ').find(c => c.startsWith('chord-'))));
  assert.deepEqual(order, ['chord-current', 'chord-search', 'chord-quantize-row', 'chord-symbol-only']);
  assert.equal(await page.locator('.toolbar .chord-quantize').count(), 0);
  // 툴바 파일 묶음: 악보 파일(JSON) 열기는 MIDI 내보내기 바로 오른쪽
  const files = await page.$$eval('#toolbar-file > *', es => es.map(e => e.title));
  assert.equal(files.indexOf('저장해 둔 악보 파일(JSON) 열기'), files.findIndex(t => t.startsWith('악보를 MIDI 파일로 내보내기')) + 1, JSON.stringify(files));
  // 종류 열: 묶음 이름 없음, 메이저·마이너는 maj, min (악보 기호는 C, Cm 그대로)
  assert.equal(await page.locator('.chord-group-label').count(), 0);
  const qualities = await page.$$eval('.chord-qualities > *', es => es.map(e => e.textContent));
  assert.deepEqual(qualities.slice(0, 3), ['maj', 'min', 'sus4']);
  assert.equal(await page.locator('.chord-qualities > :not(.chord-item)').count(), 0, 'only items');
  // 검색: DMaj, DM = D, min7 = m7
  for (const [t, want] of [['DMaj', 'D'], ['DM', 'D'], ['Dmin7', 'Dm7'], ['dm7', 'Dm7']]) {
    await page.fill('.chord-search', t);
    assert.equal(await current(), want, t);
  }
  await page.fill('.chord-search', 'min');
  assert.deepEqual((await page.$$eval('.chord-qualities .chord-item', es => es.map(e => e.textContent))).slice(0, 2), ['min', 'm6']);
  await page.fill('.chord-search', '');
  await page.click('body', { position: { x: 5, y: 5 } });

  // 열 클릭 = 커서 이동 + 그 열의 코드 (넣지 않음). 개방 C는 모양 열의 개방 코드가 골라짐
  await clickNote(0);
  assert.equal(await current(), 'C');
  assert.ok(/이 열의 코드: C/.test(await status()), await status());
  assert.equal(await pos(), '1마디 1박');
  assert.ok((await page.getAttribute('.chord-shape-item[aria-pressed="true"]', 'title')).includes('x32010'));
  assert.deepEqual(await symbols(), [], 'click does not insert');
  // 모양 열에 없는 운지: 그림이 그 운지 그대로 (4번 줄 뮤트 = x), 모양 열은 아무것도 안 골라짐
  await clickNote(1);
  assert.equal(await current(), 'C');
  assert.equal(await pos(), '1마디 3박');
  assert.deepEqual(await page.locator('.chord-box-mark').allTextContents(), ['x', 'x', 'o', 'o']);
  assert.equal(await page.locator('.chord-box-dot').count(), 2);
  assert.equal(await page.locator('.chord-shape-item[aria-pressed="true"]').count(), 0);
  // 음 하나뿐인 열: 커서만 옮기고 창은 그대로 (멜로디를 고칠 때 알림이 뜨지 않게)
  await clickNote(2);
  assert.ok(!/알아볼 수 없습니다/.test(await status()), await status());
  assert.equal(await pos(), '1마디 4박');
  assert.equal(await current(), 'C');

  // 그림 끌기 → 마지막 줄 아래 빈 곳: 2마디를 붙이고 첫 박에 C + 그 운지(x3x010)
  await page.click('body', { position: { x: 5, y: 5 } });
  await page.keyboard.press('Escape');
  await dropBelow('.chord-picture');
  assert.equal((await saved()).measures.length, 2);
  assert.deepEqual(await symbols(), [[2, 0, 'C']]);
  assert.deepEqual(await notesAt(1, 0), ['1:64', '2:60', '3:55', '5:48']);
  assert.equal(await pos(), '2마디 1박');
  // 되돌리기 한 번에 마디도 없어짐
  await page.keyboard.press('Control+z'); await page.waitForTimeout(60);
  assert.equal((await saved()).measures.length, 1);
  assert.deepEqual(await symbols(), []);
  // 같은 줄의 마지막 마디 오른쪽 빈 곳에 놓아도 마디를 붙임
  await dropRightOfLast('.chord-picture');
  assert.equal((await saved()).measures.length, 2);
  assert.deepEqual(await symbols(), [[2, 0, 'C']]);

  // 근음 열 끌기 = 그 근음 + 지금 종류 (D, 기본 모양 = 개방 xx0232)
  await dropBelow('.chord-roots .chord-item:text-is("D")');
  assert.deepEqual((await symbols()).at(-1), [3, 0, 'D']);
  assert.deepEqual(await notesAt(2, 0), ['1:66', '2:62', '3:57', '4:50']);
  assert.equal(await current(), 'D', 'panel follows the drop');
  // 종류 열 끌기 = 지금 근음 + 그 종류 (Dm)
  await dropBelow('.chord-qualities .chord-item:text-is("min")');
  assert.deepEqual((await symbols()).at(-1), [4, 0, 'Dm']);
  assert.deepEqual(await notesAt(3, 0), ['1:65', '2:62', '3:57', '4:50']);
  // 모양 열 끌기 = 지금 코드 + 그 운지 (Dm의 5번 줄 5프렛)
  const shapeTitle = await page.$$eval('.chord-shape-item', es => es.map(e => e.title).find(t => t.includes('x57765')));
  assert.ok(shapeTitle, 'Dm x57765 in list');
  await dropBelow(`.chord-shape-item[title="${shapeTitle}"]`);
  assert.deepEqual((await symbols()).at(-1), [5, 0, 'Dm']);
  assert.deepEqual(await notesAt(4, 0), ['1:69', '2:65', '3:62', '4:57', '5:50']);
  assert.ok((await page.getAttribute('.chord-shape-item[aria-pressed="true"]', 'title')).includes('x57765'), 'panel shape follows');
  // 악보 안의 열에 놓기는 예전처럼 그 칸 (퀀타이즈 박): 1마디 첫 음 자리에 근음 G
  const n0 = await page.evaluate(() => {
    const ov = document.querySelector('.score-overlay').getBoundingClientRect();
    const r = document.querySelectorAll('.vf-layer .vf-stavenote')[0].getBoundingClientRect();
    return { x: r.x + r.width / 2 - ov.x, y: r.y + r.height / 2 - ov.y };
  });
  await page.dragAndDrop('.chord-roots .chord-item:text-is("G")', '.score-overlay', { targetPosition: n0 });
  assert.deepEqual((await symbols())[0], [1, 0, 'Gm']);
  assert.equal((await saved()).measures.length, 5, 'no new measure');

  // 켜진 토글 = 강조색 바탕 (모드 버튼의 눌린 색과 같음), 꺼진 토글은 테두리
  const colors = await page.evaluate(() => {
    const bg = (s) => getComputedStyle(document.querySelector(s)).backgroundColor;
    return {
      on: bg('.chord-follow-toggle[aria-pressed="true"]'),
      mode: bg('#toolbar-modes button[aria-pressed="true"]'),
      off: getComputedStyle(document.querySelector('.chord-symbol-only[aria-pressed="false"]')).borderTopColor,
      offBg: bg('.chord-symbol-only[aria-pressed="false"]'),
    };
  });
  assert.equal(colors.on, colors.mode, JSON.stringify(colors));
  assert.notEqual(colors.off, 'rgba(0, 0, 0, 0)', 'off toggle has a border');
  assert.notEqual(colors.offBg, colors.on);
  await page.click('.chord-symbol-only');
  assert.equal(await page.$eval('.chord-symbol-only', e => getComputedStyle(e).backgroundColor), colors.mode);
  for (const theme of ['light', 'dark']) {
    if (theme === 'dark') await page.click('button[title="어두운 화면으로"]');
    await page.waitForTimeout(150);
    await page.screenshot({ path: output(`chordpick_${theme}.png`) });
  }
  await page.click('button[title="밝은 화면으로"]');

  // --- 피아노: 전위는 슬래시로 (E G C = C/E), 모양 열 없음. 알아본 코드를 Enter로 커서 칸에 ---
  await open({ version: 4, bpm: 120, instrument: 'piano', measures: [{ id: 1, timeSig: { num: 4, den: 4 }, beats: [
    { time: 0, duration: 192, notes: [{ pitch: 52 }, { pitch: 55 }, { pitch: 60 }] },
  ] }] });
  await clickNote(0);
  assert.equal(await current(), 'C/E');
  assert.equal(await page.locator('.chord-shapes').count(), 0);
  await page.keyboard.press('Enter');
  assert.deepEqual(await symbols(), [[1, 0, 'C/E']]);

  // --- 줄이 꽉 찬 악보: 종이 밖 회색 바탕(다음 줄 첫 마디가 올 자리)에 놓아도 마디를 붙임 (2026-12-15 사용자 요청) ---
  await page.setViewportSize({ width: 1960, height: 900 });
  const full = [['C', 'maj', 48, 52, 55], ['G', 'maj', 55, 59, 62], ['A', 'm', 57, 60, 64], ['E', 'm', 52, 55, 59]].map(([root, quality, ...ps], i) => ({
    id: i + 1, timeSig: { num: 4, den: 4 }, chords: [{ time: 0, root, quality }],
    beats: [{ time: 0, duration: 192, notes: ps.map(pitch => ({ pitch })) }],
  }));
  await open({ version: 4, bpm: 120, instrument: 'piano', measures: full }, { tabEditorChordSymbolOnly: '0' });
  assert.equal(await page.locator('.score-line').count(), 1, '네 마디가 한 줄');
  // 작업 영역 기준 자리: below = 첫 마디 x, 종이 아래 80px / above = 종이 위 회색 바탕
  const grey = await page.evaluate(() => {
    const w = document.querySelector('.workspace').getBoundingClientRect();
    const paper = document.querySelector('.score-paper').getBoundingClientRect();
    return { below: { x: paper.left - w.left + 100, y: paper.bottom - w.top + 80 }, above: { x: paper.left - w.left + 100, y: (paper.top - w.top) / 2 }, height: w.height };
  });
  assert.ok(grey.below.y < grey.height, '종이 아래에 회색 바탕이 있음');
  const before = await saved();
  // 종이 위 회색 바탕은 놓을 수 없는 곳: 그대로
  await page.dragAndDrop('.chord-roots .chord-item:text-is("F")', '.workspace', { targetPosition: grey.above });
  await page.waitForTimeout(60);
  assert.deepEqual(await saved(), before, '위쪽에 놓으면 그대로');
  await page.dragAndDrop('.chord-roots .chord-item:text-is("F")', '.workspace', { targetPosition: grey.below });
  await page.waitForTimeout(80);
  assert.equal((await saved()).measures.length, 5, '회색 바탕에 놓으면 새 마디');
  assert.deepEqual((await symbols()).at(-1), [5, 0, 'F']);
  assert.deepEqual(await notesAt(4, 0), [53, 57, 60]);
  assert.equal(await pos(), '5마디 1박');
  assert.equal(await page.locator('.score-line').count(), 2, '새 마디는 다음 줄');
  for (const theme of ['light', 'dark']) {
    if (theme === 'dark') await page.click('button[title="어두운 화면으로"]');
    await page.waitForTimeout(150);
    await page.screenshot({ path: output(`chorddrop_newline_${theme}.png`) });
  }
  await page.click('button[title="밝은 화면으로"]');
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await page.keyboard.press('Control+z'); await page.waitForTimeout(60);
  assert.deepEqual((await saved()).measures, before.measures, '되돌리기 한 번에 마디와 코드');

  console.log(errs.join('\n') || 'chord pick UI tests passed'); await b.close();
})().catch(e => { console.log('FAIL', e.message); process.exit(1); });
