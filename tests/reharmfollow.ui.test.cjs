// 실행: npm test (tests/README.md 참고)
// 리하모니 3단계 (REHARM_PLAN.md 6장, 13장): 반주를 만든 뒤 코드를 바꾸면 손대지 않은 마디의 반주가 같은 패턴으로 새 코드를 따라감.
// 손으로 고친 마디는 그대로(알림), 코드와 반주가 되돌리기 한 번, 구간 리하모니도 같음, 밝은·어두운 화면
const { BASE_URL, output } = require('./support/env.cjs');
const { chromium } = require('playwright');
const assert = require('assert');
(async () => {
  const b = await chromium.launch();
  const page = await b.newPage({ viewport: { width: 1400, height: 900 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto(BASE_URL);
  const ts = { num: 4, den: 4 };
  const whole = (pitch) => [{ time: 0, duration: 192, notes: [{ pitch }] }];
  // C장조 피아노: F(멜로디 A) → C(E) → Dm(F) → G(D)
  const measures = [
    { id: 1, timeSig: ts, key: { tonic: 'C', mode: 'major' }, beats: whole(69), chords: [{ time: 0, root: 'F', quality: 'maj' }] },
    { id: 2, timeSig: ts, beats: whole(64), chords: [{ time: 0, root: 'C', quality: 'maj' }] },
    { id: 3, timeSig: ts, beats: whole(65), chords: [{ time: 0, root: 'D', quality: 'm' }] },
    { id: 4, timeSig: ts, beats: whole(62), chords: [{ time: 0, root: 'G', quality: 'maj' }] },
  ];
  await page.evaluate((d) => {
    localStorage.clear();
    localStorage.setItem('tabEditorPianoKeys', '0');
    localStorage.setItem('tabEditorView', 'staff');
    localStorage.setItem('tabEditorScore', JSON.stringify(d));
  }, { version: 4, bpm: 100, instrument: 'piano', measures });
  await page.reload(); await page.waitForTimeout(300);
  await page.click('body', { position: { x: 5, y: 5 } });

  const key = async (k) => { await page.keyboard.press(k); await page.waitForTimeout(60); };
  const symbols = () => page.$$eval('.chord-symbol', es => es.map(e => e.textContent));
  const status = () => page.textContent('.status-message');
  // 저장된 악보의 1~4마디 (커서를 끝 너머로 옮기면 빈 마디가 붙을 수 있어서 앞 네 마디만 봄)
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('tabEditorScore')).measures.slice(0, 4));
  const accOf = (m) => m.beats.flatMap(bt => bt.notes.filter(n => n.acc).map(n => n.pitch));
  const pcs = (m) => [...new Set(accOf(m).map(p => p % 12))].sort((x, y) => x - y);
  const melodyOf = (ms) => ms.map(m => m.beats.flatMap(bt => bt.notes.filter(n => !n.acc).map(n => `${bt.time}:${n.pitch}`)));
  const pos = async () => (await page.textContent('.statusbar')).match(/위치\s*(\d+)마디 ([\d.]+)박/).slice(1).map(Number);
  // 커서를 (마디, 박)으로 (←→ 한 번 = 지금 칸 하나)
  const goTo = async (bar, beat) => {
    for (let i = 0; i < 60; i++) {
      const [m, bt] = await pos();
      if (m === bar && bt === beat) return;
      await key(m * 100 + bt < bar * 100 + beat ? 'ArrowRight' : 'ArrowLeft');
    }
    throw new Error(`커서를 ${bar}마디 ${beat}박으로 못 옮김: ${await pos()}`);
  };
  const clickRow = async (seq, method) => {
    const i = await page.$$eval('.chord-reharm-item', (es, [s, m]) => es.findIndex(e =>
      e.querySelector('.chord-reharm-seq').textContent === s && e.querySelector('.chord-reharm-method').textContent.startsWith(m)), [seq, method]);
    assert.ok(i >= 0, `${seq} ${method} 줄이 없음`);
    await page.locator('.chord-reharm-item').nth(i).click();
    await page.waitForTimeout(120);
  };

  // --- 반주 만들기 (박마다 화음, 곡 전체): 마디마다 쓴 패턴과 지문이 저장됨 ---
  await key('a');
  await page.click('.chord-quantize button[data-unit="half"]'); await page.waitForTimeout(80);
  await page.selectOption('.chord-accomp-pattern', 'beats');
  await page.click('.chord-accomp-make'); await page.waitForTimeout(150);
  const made = await saved();
  assert.deepEqual(made.map(m => m.accomp && m.accomp.pattern), ['beats', 'beats', 'beats', 'beats']);
  assert.ok(made.every(m => /^[0-9a-f]{8}$/.test(m.accomp.sig)));
  assert.deepEqual(made.map(m => m.beats.filter(bt => bt.notes.some(n => n.acc)).length), [4, 4, 4, 4], '박마다');
  assert.ok(!pcs(made[1]).includes(11), 'C 반주에 B 없음');

  // --- 기호 하나 리하모니: C → CM7. 2마디 반주가 새 코드로, 다른 마디는 그대로 ---
  await page.click('.chord-symbol:text-is("C")'); await page.waitForTimeout(100);
  await clickRow('CM7', '텐션');
  assert.equal(await status(), '코드를 바꿨습니다: CM7 (텐션). 반주 1마디도 새 코드로 다시 만들었습니다.');
  assert.deepEqual(await symbols(), ['F', 'CM7', 'Dm', 'G']);
  let now = await saved();
  assert.ok(pcs(now[1]).includes(11), `CM7 반주에 B: ${pcs(now[1])}`);
  assert.equal(now[1].beats.filter(bt => bt.notes.some(n => n.acc)).length, 4, '같은 패턴 (박마다)');
  assert.equal(now[1].accomp.pattern, 'beats');
  assert.notEqual(now[1].accomp.sig, made[1].accomp.sig, '새 지문');
  [0, 2, 3].forEach(mi => assert.deepEqual(now[mi], made[mi], `${mi + 1}마디 그대로`));
  assert.deepEqual(melodyOf(now), melodyOf(made), '멜로디 그대로');
  await page.screenshot({ path: output('reharm_follow_light.png') });
  await page.click('button[title="어두운 화면으로"]'); await page.waitForTimeout(100);
  await page.screenshot({ path: output('reharm_follow_dark.png') });
  await page.click('button[title="밝은 화면으로"]'); await page.waitForTimeout(80);
  // 되돌리기 한 번 = 코드와 반주가 함께
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await key('Control+z');
  assert.deepEqual(await symbols(), ['F', 'C', 'Dm', 'G']);
  assert.deepEqual(await saved(), made, '되돌리면 반주도 원래대로');

  // --- 손으로 고친 반주는 그대로: 입력 모드에서 2마디 2박 반주 음을 지움 ---
  await key('Escape');
  await key('a');   // 입력 모드
  await goTo(2, 2);
  await key('Backspace');
  const edited = await saved();
  assert.equal(edited[1].beats.filter(bt => bt.notes.some(n => n.acc)).length, 3, '반주 비트 하나 지움');
  assert.deepEqual(melodyOf(edited), melodyOf(made), '멜로디는 그대로');
  await key('a');   // 코드 모드
  await page.click('.chord-symbol:text-is("C")'); await page.waitForTimeout(100);
  await clickRow('CM7', '텐션');
  assert.equal(await status(), '코드를 바꿨습니다: CM7 (텐션). 반주 1마디는 그대로 두었습니다 (손으로 고친 반주).');
  now = await saved();
  assert.deepEqual(now[1].beats, edited[1].beats, '고친 마디 반주 그대로');
  assert.deepEqual(now[1].chords, [{ time: 0, root: 'C', quality: 'M7' }], '코드는 바뀜');
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await key('Control+z');
  assert.deepEqual(await saved(), edited);

  // --- 구간 리하모니 (1~4마디 텐션): 손대지 않은 세 마디만 따라감 ---
  await key('Escape');
  await page.click('.chord-quantize button[data-unit="measure"]'); await page.waitForTimeout(80);
  await goTo(1, 1);
  for (let i = 0; i < 3; i++) await key('Shift+ArrowRight');
  assert.ok((await page.textContent('.statusbar')).includes('선택 16박'));
  await clickRow('FM7 → CM7 → Dm7 → G7', '텐션');
  assert.equal(await status(), '코드 4곳을 바꿨습니다 (텐션). 반주는 3마디를 새 코드로 다시 만들고, 1마디는 그대로 두었습니다 (손으로 고친 반주).');
  now = await saved();
  assert.ok(pcs(now[0]).includes(4), `FM7 반주에 E: ${pcs(now[0])}`);
  assert.ok(pcs(now[2]).includes(0), `Dm7 반주에 C: ${pcs(now[2])}`);
  assert.ok(pcs(now[3]).includes(5), `G7 반주에 F: ${pcs(now[3])}`);
  assert.deepEqual(now[1].beats, edited[1].beats, '고친 2마디는 그대로');
  assert.deepEqual(melodyOf(now), melodyOf(made));
  assert.ok((await page.textContent('.statusbar')).includes('선택 16박'), '구간 그대로');
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await key('Control+z');
  assert.deepEqual(await saved(), edited, '되돌리기 한 번');
  assert.deepEqual(await symbols(), ['F', 'C', 'Dm', 'G']);

  // --- 새로고침해도 표시가 남아 따라감 ---
  await page.reload(); await page.waitForTimeout(300);
  await page.click('body', { position: { x: 5, y: 5 } });
  await key('a');
  await page.click('.chord-symbol:text-is("Dm")'); await page.waitForTimeout(100);
  await clickRow('Dm7', '텐션');
  assert.match(await status(), /반주 1마디도 새 코드로 다시 만들었습니다\.$/);

  assert.deepEqual(errs, []);
  console.log('reharm follow ui ok');
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
