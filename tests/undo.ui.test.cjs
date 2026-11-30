// 실행: npm test (tests/README.md 참고)
// 되돌리기(Ctrl+Z) / 다시 하기(Ctrl+Shift+Z, Ctrl+Y): 입력·Delete·붙여넣기·선택 모드 편집·악기 전환. 커서는 편집 직전 자리로
const { BASE_URL } = require('./support/env.cjs');
const { chromium } = require('playwright');
const assert = require('assert');

(async () => {
  const b = await chromium.launch();
  const errs = [];
  const page = await b.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('pageerror', e => errs.push(e.message));
  page.on('dialog', d => d.accept());
  await page.goto(BASE_URL); await page.evaluate(() => localStorage.clear()); await page.reload(); await page.waitForTimeout(200);
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('tabEditorScore')));
  const notes = async () => (await saved()).measures.flatMap((m, mi) => m.beats.map(bt => [mi * 192 + bt.time, bt.notes.map(n => n.pitch).sort().join('+')]));
  const key = async (k) => { await page.keyboard.press(k); await page.waitForTimeout(40); };
  const status = () => page.textContent('.status-message');
  const pos = async () => (await page.textContent('.statusbar')).match(/위치\s*(\d+마디 [\d.]+박)/)[1];

  await page.click('body', { position: { x: 5, y: 5 } });
  // 되돌릴 게 없을 때
  await key('Control+z');
  assert.ok(/되돌릴 작업이 없습니다/.test(await status()));

  // 입력 3번 → 되돌리기 2번 → 다시 하기 1번
  await key('q'); await key('w'); await key('e');
  assert.deepEqual(await notes(), [[0, '60'], [48, '62'], [96, '64']]);
  await key('Control+z');
  assert.deepEqual(await notes(), [[0, '60'], [48, '62']]);
  assert.equal(await pos(), '1마디 3박', 'cursor back to where the undone note was entered');
  await key('Control+z');
  assert.deepEqual(await notes(), [[0, '60']]);
  await key('Control+Shift+z');
  assert.deepEqual(await notes(), [[0, '60'], [48, '62']]);
  assert.ok(/다시 했습니다/.test(await status()));

  // 새로 편집하면 다시 하기 목록은 비워짐
  await key('r');
  await key('Control+y');
  assert.ok(/다시 할 작업이 없습니다/.test(await status()));
  assert.deepEqual(await notes(), [[0, '60'], [48, '62'], [96, '65']]);

  // 커서를 끝 너머로 옮겨 빈 마디가 늘어난 것은 기록하지 않음 → Ctrl+Z는 F4 입력을 되돌림
  for (let i = 0; i < 8; i++) await key('ArrowRight');
  assert.ok((await saved()).measures.length >= 3);
  await key('Control+z');
  assert.deepEqual(await notes(), [[0, '60'], [48, '62']]);
  await key('Control+y');

  // Delete(당기기) 되돌리기
  for (let i = 0; i < 12; i++) await key('ArrowLeft');
  await key('Delete');
  assert.deepEqual(await notes(), [[0, '62'], [48, '65']]);
  await key('Control+z');
  assert.deepEqual(await notes(), [[0, '60'], [48, '62'], [96, '65']]);

  // 붙여넣기 되돌리기
  await key('Shift+ArrowRight'); await key('Control+c'); await key('ArrowRight'); await key('ArrowRight');
  await key('Control+v');
  assert.equal((await notes()).length, 5);
  await key('Control+z');
  assert.deepEqual(await notes(), [[0, '60'], [48, '62'], [96, '65']]);

  // 선택 모드에서 음 높이 바꾸기 → Ctrl+Z (선택 모드에서도 됨)
  await page.click('button:text-is("선택")');
  await key('ArrowUp');
  const changed = await notes();
  assert.notDeepEqual(changed, [[0, '60'], [48, '62'], [96, '65']]);
  await key('Control+z');
  assert.deepEqual(await notes(), [[0, '60'], [48, '62'], [96, '65']]);

  // 악기 전환도 되돌림
  await page.click('button:text-is("피아노")'); await page.waitForTimeout(80);
  assert.equal((await saved()).instrument, 'piano');
  await key('Control+z');
  assert.equal((await saved()).instrument, undefined, 'back to guitar');

  console.log(errs.join('\n') || 'undo/redo UI tests passed'); await b.close();
  if (errs.length) process.exit(1);
})().catch(e => { console.log('FAIL', e.message); process.exit(1); });
