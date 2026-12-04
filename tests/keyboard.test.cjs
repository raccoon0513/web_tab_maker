// 실행: npm test (tests/README.md 참고)
const { BASE_URL, fixture, output } = require('./support/env.cjs');
const { chromium } = require('playwright');
const assert = require('assert');
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const page = await b.newPage({ viewport: { width: 1440, height: 900 } }); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto(BASE_URL); await page.evaluate(() => localStorage.clear()); await page.reload(); await page.waitForTimeout(200);
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('tabEditorScore')));
  const pos = async () => (await page.textContent('.statusbar')).match(/위치\s*\d+마디 \d+박/)[0];
  const cNames = () => page.$$eval('.key-note', es => es.map(e => e.textContent));
  const octaveNow = () => page.getAttribute('.octave-bar', 'aria-valuenow');

  // 기본 C3: 건반 한 줄 C3~E5 (흰 건반 17개, 글자 없이 C 이름만)
  assert.equal(await octaveNow(), '3'); assert.deepEqual(await cNames(), ['C3', 'C4', 'C5']);
  assert.equal(await page.locator('.piano-keys .white-key').count(), 17); assert.equal(await page.locator('.piano-keys .black-key').count(), 12);
  assert.equal((await page.textContent('.piano-keys')).replace(/C\d/g, '').trim(), '', 'no computer key letters');
  // / 와 E는 같은 E4 건반
  await page.click('body', { position: { x: 5, y: 5 } });
  await page.keyboard.down('/'); assert.deepEqual(await page.$$eval('.piano-keys .down', es => es.map(e => e.getAttribute('aria-label'))), ['E4']);
  await page.keyboard.down('e'); assert.deepEqual(await page.$$eval('.piano-keys .down', es => es.map(e => e.getAttribute('aria-label'))), ['E4']);
  await page.keyboard.up('/'); await page.keyboard.up('e'); await page.waitForTimeout(80);
  let d0 = await saved(); assert.deepEqual(d0.measures[0].beats[0].notes.map(n => n.pitch), [64], 'same pitch once');
  await page.keyboard.press('ArrowLeft'); await page.keyboard.press('Delete');
  await page.click('body', { position: { x: 5, y: 5 } });
  // Ctrl+→ 두 번 → C5, 상태 줄, 저장
  await page.keyboard.press('Control+ArrowRight'); await page.keyboard.press('Control+ArrowRight');
  assert.equal(await octaveNow(), '5'); assert.ok((await page.textContent('.statusbar')).includes('옥타브 C5'));
  assert.equal(await page.evaluate(() => localStorage.getItem('tabEditorOctave')), '5');
  assert.equal(await pos(), '위치 1마디 1박', 'Ctrl+→ does not move cursor');
  // 끝: C6 다음은 막힘
  await page.keyboard.press('Control+ArrowRight'); await page.keyboard.press('Control+ArrowRight');
  assert.equal(await octaveNow(), '6'); assert.ok(/C1 ~ C6/.test(await page.textContent('.status-message')));
  // 바 클릭: C2 위치 → 2
  const bar = await page.locator('.octave-bar').boundingBox();
  const c2x = await page.evaluate(() => { const t = [...document.querySelectorAll('.octave-tick')].find(e => e.textContent === 'C2'); const r = t.getBoundingClientRect(); return r.x + 8; });
  await page.mouse.click(c2x, bar.y + bar.height / 2);
  assert.equal(await octaveNow(), '2');
  // 끌기: C2 → C4 위치
  const c4x = await page.evaluate(() => { const t = [...document.querySelectorAll('.octave-tick')].find(e => e.textContent === 'C4'); return t.getBoundingClientRect().x + 8; });
  await page.mouse.move(c2x, bar.y + 10); await page.mouse.down(); await page.mouse.move(c4x, bar.y + 10, { steps: 5 }); await page.mouse.up();
  assert.equal(await octaveNow(), '4');
  await page.keyboard.press('Control+ArrowLeft'); assert.equal(await octaveNow(), '3');
  // Ctrl을 누르고 건반 키를 눌러도 음이 들어가지 않음 (Z·X·C·V·D·Y는 명령이라 여기서는 명령이 아닌 G·B·M과, 음 없는 자리의 Ctrl+C)
  const beforeCtrl = JSON.stringify(await saved());
  for (const k of ['g', 'b', 'm', 'c']) await page.keyboard.press(`Control+${k}`);
  await page.waitForTimeout(80);
  assert.equal(JSON.stringify(await saved()), beforeCtrl, 'Ctrl+letter does not insert');
  assert.equal(await pos(), '위치 1마디 1박', 'Ctrl+letter does not move cursor');
  assert.equal(await page.locator('.piano-keys .down').count(), 0, 'no key shown pressed');

  // Alt+K: 컴퓨터 키보드 피아노 입력 끄기 → 건반 키는 음을 넣지 않음. 브라우저에 기억
  const kbToggle = () => page.getAttribute('.keyboard-input-toggle', 'aria-pressed');
  assert.equal(await kbToggle(), 'true');
  await page.keyboard.press('Alt+k');
  assert.equal(await kbToggle(), 'false'); assert.equal(await page.evaluate(() => localStorage.getItem('tabEditorPianoKeys')), '0');
  for (const k of ['z', 'q', '/', 'm']) await page.keyboard.press(k);
  await page.waitForTimeout(80);
  assert.equal(JSON.stringify(await saved()), beforeCtrl, 'piano keys off: no insert');
  assert.equal(await pos(), '위치 1마디 1박');
  assert.equal(await page.locator('.piano-keys .down').count(), 0);
  await page.reload(); await page.waitForTimeout(200); await page.click('body', { position: { x: 5, y: 5 } });
  assert.equal(await kbToggle(), 'false', 'remembered after reload');

  // 화면 건반 클릭: C3 입력 → 커서 전진 (컴퓨터 키보드 입력이 꺼져 있어도 됨)
  await page.click('.white-key[aria-label="C3"]'); await page.waitForTimeout(80);
  let d = await saved(); assert.deepEqual(d.measures[0].beats[0].notes.map(n => n.pitch), [48]); assert.equal(await pos(), '위치 1마디 2박');
  // 상태 줄 버튼으로 다시 켜기, Alt+K 두 번이면 그대로
  await page.click('.keyboard-input-toggle'); assert.equal(await kbToggle(), 'true');
  await page.keyboard.press('Alt+k'); await page.keyboard.press('Alt+k'); assert.equal(await kbToggle(), 'true');
  assert.equal(await pos(), '위치 1마디 2박');
  // Ctrl+클릭 두 번: 같은 자리에 화음, 커서 그대로 → 마지막은 그냥 클릭
  await page.click('.white-key[aria-label="E3"]', { modifiers: ['Control'] });
  await page.click('.black-key[aria-label="G#3"]', { modifiers: ['Control'] });
  assert.equal(await pos(), '위치 1마디 2박');
  await page.click('.white-key[aria-label="C4"]'); await page.waitForTimeout(80);
  d = await saved(); assert.deepEqual(d.measures[0].beats[1].notes.map(n => n.pitch).sort(), [52, 56, 60]);
  assert.equal(await pos(), '위치 1마디 3박');

  // 길이 버튼 ↔ 단축키
  const pressedDur = () => page.$$eval('.length-buttons button[aria-pressed="true"]', es => es.map(e => e.getAttribute('aria-label')));
  assert.deepEqual(await pressedDur(), ['4분음표']);
  await page.keyboard.press('-'); assert.deepEqual(await pressedDur(), ['8분음표']);
  await page.keyboard.press('\\'); assert.deepEqual(await pressedDur(), ['8분음표', '점음표']);
  await page.click('button[aria-label="온음표"]'); await page.click('button[aria-label="점음표"]');
  assert.deepEqual(await pressedDur(), ['온음표']);
  await page.click('button[aria-label="16분음표"]');
  await page.click('.white-key[aria-label="D3"]'); await page.waitForTimeout(80);
  d = await saved(); assert.equal(d.measures[0].beats.find(x => x.time === 96).duration, 12, '16th from button');

  // 선택 모드: 건반 숨김, Shift+→는 선택 늘리기 (옥타브 그대로)
  await page.click('button:text-is("선택")');
  assert.equal(await page.locator('.key-panel').count(), 0);
  await page.keyboard.press('Shift+ArrowRight');
  assert.equal(await page.evaluate(() => localStorage.getItem('tabEditorOctave')), '3');
  await page.click('button:text-is("TAB 입력")'); assert.equal(await page.locator('.key-panel').count(), 0); assert.equal(await page.locator('.fret-panel').count(), 1);
  await page.click('button:text-is("입력")'); assert.equal(await page.locator('.key-panel').count(), 1);
  // 피아노면 기타 범위 흐림 없음
  assert.equal(await page.locator('.octave-out-of-range').count(), 2);
  await page.click('button:text-is("피아노")'); assert.equal(await page.locator('.octave-out-of-range').count(), 0);
  console.log(errs.join('\n') || 'keyboard tests passed'); await b.close();
})().catch(e => { console.log('FAIL', e.message); process.exit(1); });
