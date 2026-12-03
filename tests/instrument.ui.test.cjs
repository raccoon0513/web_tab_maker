// 실행: npm test (tests/README.md 참고)
const { BASE_URL, fixture, output } = require('./support/env.cjs');
const { chromium } = require('playwright');
const assert = require('assert');
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const page = await b.newPage({ viewport: { width: 1400, height: 900 } }); const errs = []; page.on('pageerror', e => errs.push(e.message));
  page.on('dialog', d => d.accept());
  await page.goto(BASE_URL); await page.evaluate(() => localStorage.clear()); await page.reload(); await page.waitForTimeout(200);
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('tabEditorScore')));
  const status = () => page.textContent('.status-message');
  const notesAt = async (m, t) => { const d = await saved(); const bt = d.measures[m].beats.find(x => x.time === t); return bt ? bt.notes : []; };
  // 피아노 → 기타: 묻는 창에서 "그대로"(줄 배치만)를 골라 바꾸기
  const toGuitarAsIs = async () => {
    await page.click('button:text-is("기타")'); await page.waitForSelector('.convert-dialog');
    await page.check('.convert-dialog input[value="plain"]'); await page.click('.convert-dialog-ok'); await page.waitForTimeout(150);
  };

  // 기타: C2 입력 막힘
  await page.click('body', { position: { x: 5, y: 5 } });
  await page.keyboard.press('Control+ArrowLeft'); await page.keyboard.press('z'); await page.waitForTimeout(80);
  assert.ok(/E2/.test(await status()), 'guitar blocks below E2');
  assert.equal((await notesAt(0, 0)).length, 0);
  assert.ok(/위치\s*1마디 1박/.test(await page.textContent('.statusbar')), 'blocked input keeps cursor');

  // 피아노로: TAB·둘 다 꺼짐, 큰보표, 높은음/큰보표 스위치 없음, TAB 입력 모드 꺼짐
  await page.click('button:text-is("피아노")'); await page.waitForTimeout(100);
  assert.ok(await page.isDisabled('button:text-is("TAB")') && await page.isDisabled('button:text-is("둘 다")') && await page.isDisabled('button:text-is("TAB 입력")'));
  assert.ok(!(await page.isVisible('button:text-is("큰보표")')) && await page.isVisible('select[aria-label="큰보표 나누는 음"]'));
  assert.equal(await page.locator('.vf-layer .vf-tabstave').count(), 0); assert.ok(await page.locator('.vf-layer .vf-stave').count() >= 2);
  assert.equal((await saved()).instrument, 'piano');
  // C2 입력 됨 (줄 없음)
  await page.keyboard.press('z'); await page.waitForTimeout(80);
  assert.deepEqual(await notesAt(0, 0), [{ pitch: 36 }]);
  await page.keyboard.press('Control+ArrowRight'); // 옥타브 C3로 되돌림
  // 7음 화음 (동시에 누름)
  for (const k of ['z', 'c', 'b', ',', '/', 'w', 'r']) await page.keyboard.down(k);
  for (const k of ['z', 'c', 'b', ',', '/', 'w', 'r']) await page.keyboard.up(k);
  await page.waitForTimeout(80);
  const chord = await notesAt(0, 48);
  assert.equal(chord.length, 7, 'piano 7-note chord: ' + JSON.stringify(chord));
  assert.ok(chord.every(n => n.string === undefined));
  // 재생해도 오류 없음
  await page.click('button[title="처음부터 재생"]'); await page.waitForTimeout(500); await page.click('button[title="정지 (Space)"]');
  // Ctrl+↑ 막힘 (커서를 처음으로 돌려 C2가 선택되게)
  await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft');
  await page.click('button:text-is("선택")'); await page.keyboard.press('Control+ArrowUp'); await page.waitForTimeout(50);
  assert.ok(/줄이 없습니다/.test(await status()));
  // ↑: 피아노는 음 높이만
  await page.keyboard.press('ArrowUp'); await page.waitForTimeout(80);
  assert.ok((await notesAt(0, 0)).some(n => n.pitch === 37), 'piano up');

  // 기타로 ("그대로"): 줄 배치, 칠 수 없는 음 빨간 표시
  await toGuitarAsIs();
  assert.ok(/칠 수 없는 음 2개/.test(await status()), await status());
  assert.deepEqual(await notesAt(0, 0), [{ pitch: 37 }]);
  assert.equal((await notesAt(0, 48)).filter(n => n.string != null).length, 6);
  assert.equal(await page.locator('.unplaced-mark').count(), 2);
  assert.equal((await saved()).instrument, undefined, 'guitar = no field');
  await page.screenshot({ path: output('inst_guitar_red.png'), clip: { x: 0, y: 0, width: 1400, height: 520 } });
  // 빨간 음을 Shift+↑ (한 옥타브)로 올리면 줄에 놓임
  await page.click('button:text-is("입력")'); await page.click('button:text-is("선택")');
  await page.keyboard.press('Shift+ArrowUp'); await page.waitForTimeout(100);
  const n0 = await notesAt(0, 0);
  assert.equal(n0.length, 1); assert.equal(n0[0].pitch, 49); assert.equal(n0[0].string, 5, JSON.stringify(n0));
  assert.equal(await page.locator('.unplaced-mark').count(), 1);
  // 피아노 → 기타 왕복 ("그대로"): 줄 정보 유지
  const before = JSON.stringify(await saved());
  await page.click('button:text-is("피아노")'); await toGuitarAsIs();
  assert.equal(JSON.stringify(await saved()), before, 'guitar→piano→guitar lossless');
  // JSON 불러오기로 피아노 악보
  await page.click('button:text-is("피아노")'); await page.reload(); await page.waitForTimeout(200);
  assert.ok(await page.isDisabled('button:text-is("TAB")'), 'piano persisted');
  console.log(errs.join('\n') || 'instrument UI tests passed'); await b.close();
})().catch(e => { console.log('FAIL', e.message); process.exit(1); });
