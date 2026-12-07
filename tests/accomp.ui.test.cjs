// 실행: npm test (tests/README.md 참고)
// 반주 만들기 2단계 (ACCOMP_PLAN.md 5장): 코드 창 맨 아래 반주 줄. 패턴 고르기(브라우저에 기억), 만들기, 지우기,
// 범위(선택 구간 / 곡 전체), 되돌리기 한 번, 다시 만들면 이전 반주만 바뀜, 코드 없음 → 꺼짐,
// 기타(3단계): 기타 패턴 목록, 줄 있는 반주 음이 멜로디 줄 아래, 패턴은 악기마다 따로 기억
const { BASE_URL, output } = require('./support/env.cjs');
const { chromium } = require('playwright');
const assert = require('assert');
(async () => {
  const b = await chromium.launch();
  const page = await b.newPage({ viewport: { width: 1400, height: 900 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto(BASE_URL);
  const ts = { num: 4, den: 4 };
  const notes = (durs, pitches) => {
    let t = 0;
    return pitches.map((p, k) => { const beat = { time: t, duration: durs[k], notes: [{ pitch: p }] }; t += durs[k]; return beat; });
  };
  // 8마디: 앞 4마디는 2분음표 멜로디(느긋함 → 알베르티), 뒤 4마디는 4분음표(보통 → 베이스 + 화음)
  const melody = [
    ['C', notes([96, 96], [76, 79])], ['A', notes([96, 96], [81, 76])], ['F', notes([96, 96], [77, 81])], ['G', notes([192], [79])],
    ['C', notes([48, 48, 48, 48], [76, 74, 72, 76])], ['F', notes([48, 48, 48, 48], [77, 81, 79, 77])],
    ['G', notes([48, 48, 48, 48], [79, 77, 74, 71])], ['C', notes([192], [72])],
  ];
  const song = melody.map(([root, beats], i) => ({
    id: i + 1, timeSig: ts, beats,
    chords: [{ time: 0, root, quality: root === 'A' ? 'm' : i === 6 ? '7' : 'maj' }],
  }));
  const seed = (data, extra = {}) => page.evaluate(([d, x]) => {
    localStorage.clear();
    localStorage.setItem('tabEditorPianoKeys', '0');
    localStorage.setItem('tabEditorView', 'staff');
    localStorage.setItem('tabEditorNotation', JSON.stringify({ grand: true, split: 60 }));
    Object.entries(x).forEach(([k, v]) => localStorage.setItem(k, v));
    localStorage.setItem('tabEditorScore', JSON.stringify(d));
  }, [data, extra]);
  const open = async (data, extra) => {
    await seed(data, extra);
    await page.reload(); await page.waitForTimeout(300);
    await page.click('body', { position: { x: 5, y: 5 } });
    await page.keyboard.press('a');
    assert.equal(await page.locator('.chord-panel').count(), 1);
  };
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('tabEditorScore')));
  const key = async (k) => { await page.keyboard.press(k); await page.waitForTimeout(40); };
  const status = () => page.textContent('.status-message');
  const row = '.chord-accomp-row';
  const make = async () => { await page.click('.chord-accomp-make'); await page.waitForTimeout(100); };
  const clear = async () => { await page.click('.chord-accomp-clear'); await page.waitForTimeout(100); };
  const disabled = (sel) => page.isDisabled(sel);
  const title = (sel) => page.getAttribute(sel, 'title');
  // 마디마다 반주 음이 시작하는 자리 (중복 없이)
  const accTimes = async () => (await saved()).measures.map(m => [...new Set(m.beats.filter(x => x.notes.some(n => n.acc)).map(x => x.time))]);
  const accCount = async () => (await saved()).measures.reduce((s, m) => s + m.beats.reduce((t, x) => t + x.notes.filter(n => n.acc).length, 0), 0);
  const beatsOf = async () => (await saved()).measures.map(m => m.beats);
  const pos = async () => (await page.textContent('.statusbar')).match(/위치\s*(\d+마디 [\d.]+박)/)[1];

  // --- 피아노: 줄 모양 ---
  await open({ version: 4, bpm: 100, instrument: 'piano', measures: song });
  const original = await beatsOf();
  assert.equal(await page.locator(row).count(), 1);
  assert.deepEqual(await page.locator('.chord-accomp-pattern option').allTextContents(),
    ['자동', '블록', '박마다 화음', '베이스 + 화음', '알베르티', '펼침화음', '8비트 근음']);
  assert.equal(await page.inputValue('.chord-accomp-pattern'), 'auto', 'default auto');
  assert.equal(await disabled('.chord-accomp-make'), false);
  assert.equal(await title('.chord-accomp-make'), '곡 전체에 반주 만들기 (이전 반주는 바뀜)');
  assert.equal(await disabled('.chord-accomp-clear'), true, 'nothing to clear');
  assert.equal(await title('.chord-accomp-clear'), '곡 전체에 반주 음이 없음');

  // --- 자동으로 곡 전체: 앞 4마디 알베르티(8분음표), 뒤 4마디 베이스 + 화음(박마다) ---
  await make();
  const st = await status();
  const m = st.match(/^반주 (\d+)음을 넣었습니다 \(자동\): 1~4마디 알베르티, 5~8마디 베이스 \+ 화음$/);
  assert.ok(m, st);
  assert.equal(Number(m[1]), await accCount(), 'count in status = acc notes saved');
  const eighths = [0, 24, 48, 72, 96, 120, 144, 168];
  assert.deepEqual(await accTimes(), [eighths, eighths, eighths, eighths, [0, 48, 96, 144], [0, 48, 96, 144], [0, 48, 96, 144], [0, 48, 96, 144]]);
  const melodyOf = (beats) => beats.map(bs => bs.flatMap(x => x.notes.filter(n => !n.acc).map(n => [x.time, n.pitch])));
  assert.deepEqual(melodyOf(await beatsOf()), melodyOf(original), 'melody untouched');
  assert.equal(await disabled('.chord-accomp-clear'), false);
  assert.equal(await page.locator('.chord-panel').count(), 1, 'still chord mode');

  // 되돌리기 한 번에 반주가 모두 사라짐
  await page.click('body', { position: { x: 5, y: 5 } });
  await key('Control+z');
  assert.deepEqual(await beatsOf(), original, 'one undo');
  assert.equal(await disabled('.chord-accomp-clear'), true);

  // --- 다시 만들기: 블록으로 바꾸면 이전 반주는 바뀌고 멜로디는 그대로. 고른 패턴은 브라우저에 기억 ---
  await make();
  await page.selectOption('.chord-accomp-pattern', 'block');
  assert.equal(await page.evaluate(() => localStorage.getItem('tabEditorAccompPattern')), 'block');
  await make();
  assert.ok(/^반주 \d+음을 넣었습니다: 블록$/.test(await status()), await status());
  assert.deepEqual(await accTimes(), [[0], [0], [0], [0], [0], [0], [0], [0]], 'only block left');
  assert.deepEqual(melodyOf(await beatsOf()), melodyOf(original));

  // --- 선택 구간: 2마디만 박마다 화음으로, 그다음 2마디만 지우기 ---
  await page.click('body', { position: { x: 5, y: 5 } });
  await key('Escape');
  for (let i = 0; i < 20 && (await pos()) !== '1마디 1박'; i++) await key('ArrowLeft');
  // 코드 모드의 한 칸 = 코드 퀀타이즈(기본 마디). Shift+→는 처음에 두 칸이므로 Shift+←로 한 칸 줄임
  await key('ArrowRight');
  assert.equal(await pos(), '2마디 1박');
  await key('Shift+ArrowRight'); await key('Shift+ArrowLeft');
  assert.ok((await page.textContent('.statusbar')).includes('선택 4박'), await page.textContent('.statusbar'));
  assert.equal(await title('.chord-accomp-make'), '선택 구간에 반주 만들기 (이전 반주는 바뀜)');
  await page.selectOption('.chord-accomp-pattern', 'beats');
  await make();
  assert.ok(/^반주 \d+음을 넣었습니다: 박마다 화음$/.test(await status()), await status());
  assert.deepEqual(await accTimes(), [[0], [0, 48, 96, 144], [0], [0], [0], [0], [0], [0]], 'range only');
  assert.ok((await page.textContent('.statusbar')).includes('선택 4박'), 'range kept');
  assert.equal(await title('.chord-accomp-clear'), '선택 구간의 반주 음 지우기 (멜로디는 그대로)');
  await clear();
  assert.ok(/^반주 \d+음을 지웠습니다\.$/.test(await status()), await status());
  assert.deepEqual(await accTimes(), [[0], [], [0], [0], [0], [0], [0], [0]]);
  assert.deepEqual((await beatsOf())[1], original[1], 'measure 2 back to melody only');
  assert.equal(await disabled('.chord-accomp-clear'), true, 'no acc in range');
  assert.equal(await title('.chord-accomp-clear'), '선택 구간에 반주 음이 없음');
  // 구간을 풀면 곡 전체: 지우기 → 반주를 넣기 전 악보
  await page.click('body', { position: { x: 5, y: 5 } });
  await key('Escape');
  assert.equal(await title('.chord-accomp-clear'), '곡 전체의 반주 음 지우기 (멜로디는 그대로)');
  await clear();
  assert.deepEqual(await beatsOf(), original, 'clear all = original');

  // 새로고침해도 고른 패턴 그대로
  await page.reload(); await page.waitForTimeout(300);
  await page.click('body', { position: { x: 5, y: 5 } }); await page.keyboard.press('a');
  assert.equal(await page.inputValue('.chord-accomp-pattern'), 'beats', 'pattern remembered');

  // --- 코드 기호가 없으면 만들기가 꺼짐 ---
  await open({ version: 4, bpm: 100, instrument: 'piano', measures: song.map(x => ({ ...x, chords: [] })) });
  assert.equal(await disabled('.chord-accomp-make'), true);
  assert.equal(await title('.chord-accomp-make'), '곡 전체에 코드 기호가 없음');

  // --- 기타 (3단계): 기타 패턴 목록, 코드 모양 음(줄 있음), 멜로디 줄 아래, 패턴은 피아노와 따로 기억 ---
  // 멜로디: 1번 줄 (E4 = 개방, G4 = 3프렛 ...). 반주는 2번 줄보다 굵은 줄에
  const gMelody = (frets) => frets.map((f, k) => ({ time: k * 48, duration: 48, notes: [{ pitch: 64 + f, string: 1 }] }));
  const gSong = song.map((x, i) => ({ ...x, beats: i < 4 ? gMelody([0, 3, 0, 1]) : [] }));
  errs.length = 0;
  await open({ version: 4, bpm: 100, measures: gSong }, { tabEditorView: 'both', tabEditorNotation: JSON.stringify({ grand: false, split: 60 }) });
  const gOriginal = await beatsOf();
  assert.equal(await page.locator(row).count(), 1, 'guitar: row shown');
  assert.deepEqual(await page.locator('.chord-accomp-pattern option').allTextContents(), ['자동', '스트럼', '아르페지오', '트래비스', '붐-칙']);
  assert.equal(await page.inputValue('.chord-accomp-pattern'), 'auto');
  await make();
  const gst = await status();
  assert.ok(/^반주 \d+음을 넣었습니다: 트래비스 \(자동/.test(gst), gst);
  const gBeats = await beatsOf();
  gBeats.forEach((bs, mi) => bs.forEach(x => {
    const strings = x.notes.map(n => n.string);
    assert.equal(new Set(strings).size, strings.length, `${mi + 1}마디 ${x.time}: 같은 줄 둘`);
    x.notes.filter(n => n.acc).forEach(n => {
      assert.ok(n.string >= 1 && n.string <= 6, `acc string ${n.string}`);
      if (mi < 4) assert.ok(n.string >= 2 && n.pitch < 64, `${mi + 1}마디: 멜로디(1번 줄) 아래 ${n.string}:${n.pitch}`);
    });
  }));
  assert.ok(gBeats.slice(4).every(bs => bs.some(x => x.notes.some(n => n.acc && n.string === 1))), '멜로디 없는 마디는 1번 줄도 씀');
  assert.deepEqual(melodyOf(gBeats), melodyOf(gOriginal), 'guitar melody untouched');
  assert.deepEqual(errs, [], 'no drawing error');
  // 패턴은 악기마다 따로 기억
  await page.selectOption('.chord-accomp-pattern', 'strum');
  assert.equal(await page.evaluate(() => localStorage.getItem('tabEditorAccompPatternGuitar')), 'strum');
  assert.equal(await page.evaluate(() => localStorage.getItem('tabEditorAccompPattern')), 'auto', 'piano pattern separate');
  await make();
  assert.ok(/^반주 \d+음을 넣었습니다: 스트럼$/.test(await status()), await status());
  assert.deepEqual((await accTimes()).slice(4), [[0, 48, 96, 144], [0, 48, 96, 144], [0, 48, 96, 144], [0, 48, 96, 144]], 'strum on every beat');
  // 되돌리기 두 번 = 넣기 전, 지우기 = 넣기 전
  await page.click('body', { position: { x: 5, y: 5 } });
  await key('Control+z'); await key('Control+z');
  assert.deepEqual(await beatsOf(), gOriginal, 'undo twice');
  await make(); await clear();
  assert.deepEqual(await beatsOf(), gOriginal, 'clear = original');

  // --- 마디를 넘는 멜로디(붙임줄)의 뒤 조각에 반주가 더해져도 화면이 멈추지 않음 ---
  // 실제 보컬 곡에서 화면 전체가 하얗게 멈췄던 모양: 아래 오선 멜로디 A3가 1 → 2마디로 이어지고 2마디 첫 박에 반주가 들어감
  const tiedSong = [
    { id: 1, timeSig: ts, chords: [{ time: 0, root: 'A', quality: 'm' }],
      beats: [{ time: 0, duration: 96, notes: [{ pitch: 64 }] }, { time: 96, duration: 96, notes: [{ pitch: 57 }], tieId: 'm1' }] },
    { id: 2, timeSig: ts, chords: [{ time: 0, root: 'F', quality: 'maj' }],
      beats: [{ time: 0, duration: 96, notes: [{ pitch: 57 }], tieId: 'm1' }, { time: 96, duration: 96, notes: [{ pitch: 72 }] }] },
  ];
  errs.length = 0;
  await open({ version: 4, bpm: 100, instrument: 'piano', measures: tiedSong }, { tabEditorAccompPattern: 'block' });
  await make();
  const tiedBeat = (await saved()).measures[1].beats[0];
  assert.equal(tiedBeat.tieId, 'm1', 'melody tie kept');
  assert.ok(tiedBeat.notes.some(n => n.acc) && tiedBeat.notes.some(n => n.pitch === 57 && !n.acc), 'accompaniment joined the tied beat');
  assert.deepEqual(errs, [], 'no drawing error');
  assert.equal(await page.locator('.score-measure').count(), 2, 'score still drawn');
  await page.reload(); await page.waitForTimeout(300);
  assert.deepEqual(errs, [], 'no drawing error after reload');
  assert.equal(await page.locator('.score-measure').count(), 2);

  // --- 스크린샷: 자동 반주를 넣은 큰보표 + 코드 창, 기타(둘 다 보기) ---
  for (const theme of ['light', 'dark']) {
    await open({ version: 4, bpm: 100, instrument: 'piano', measures: song }, { tabEditorTheme: theme });
    await make();
    await page.screenshot({ path: output(`accomp_${theme}.png`) });
    await open({ version: 4, bpm: 100, measures: gSong },
      { tabEditorTheme: theme, tabEditorView: 'both', tabEditorNotation: JSON.stringify({ grand: false, split: 60 }) });
    await make();
    await page.screenshot({ path: output(`accomp_guitar_${theme}.png`) });
  }

  console.log(errs.join('\n') || 'accompaniment UI tests passed'); await b.close();
})().catch(e => { console.log('FAIL', e.message); process.exit(1); });
