// 실행: npm test (tests/README.md 참고)
// 조 (REHARM_PLAN.md 2장): 코드 창 맨 위 조 줄. 커서가 있는 마디부터 바꿈, 첫 줄(조 없음 / 앞과 같음),
// 악보의 조 이름(마디 번호 오른쪽, 다른 색), 알림 문구, 되돌리기 한 번, 새로고침해도 그대로, 밝은·어두운 화면
const { BASE_URL, output } = require('./support/env.cjs');
const { clickLane } = require('./support/lane.cjs');
const { chromium } = require('playwright');
const assert = require('assert');
(async () => {
  const b = await chromium.launch();
  const page = await b.newPage({ viewport: { width: 1400, height: 900 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto(BASE_URL);
  const ts = { num: 4, den: 4 };
  const roots = ['C', 'A', 'F', 'G', 'E', 'A', 'B', 'E'];
  const song = roots.map((root, i) => ({
    id: i + 1, timeSig: ts,
    beats: [{ time: 0, duration: 192, notes: [{ pitch: 72 + (i % 3) }] }],
    chords: [{ time: 0, root, quality: i === 1 || i >= 4 ? 'm' : 'maj' }],
  }));
  await page.evaluate((d) => {
    localStorage.clear();
    localStorage.setItem('tabEditorPianoKeys', '0');
    localStorage.setItem('tabEditorView', 'staff');
    localStorage.setItem('tabEditorScore', JSON.stringify(d));
  }, { version: 4, bpm: 100, instrument: 'piano', measures: song });
  await page.reload(); await page.waitForTimeout(300);
  assert.equal(await page.locator('.chord-panel').count(), 1);
  await clickLane(page, 1);   // ←→가 한 마디씩 (코드 퀀타이즈 기본 = 마디)

  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('tabEditorScore')));
  const keysSaved = async () => (await saved()).measures.map((m, i) => (m.key ? `${i + 1}:${m.key.tonic}:${m.key.mode}` : null)).filter(Boolean);
  const labels = () => page.$$eval('.key-label', es => es.map(e => e.textContent));
  const status = () => page.textContent('.status-message');
  const pos = async () => (await page.textContent('.statusbar')).match(/위치\s*(\d+마디 [\d.]+박)/)[1];
  const value = () => page.inputValue('.chord-key');
  const firstOption = () => page.$eval('.chord-key option', o => o.textContent);
  const pick = async (v) => { await page.selectOption('.chord-key', v); await page.waitForTimeout(80); };
  const key = async (k) => { await page.keyboard.press(k); await page.waitForTimeout(40); };

  // 조 줄: 코드 창 맨 위, 장조 12 + 단조 12 + 첫 줄. 처음은 조 없음
  assert.equal(await page.locator('.chord-key-row').count(), 1);
  assert.equal(await page.$eval('.chord-panel', p => p.firstElementChild.className), 'chord-key-row');
  assert.equal(await page.locator('.chord-key option').count(), 25);
  assert.deepEqual(await page.$$eval('.chord-key optgroup', gs => gs.map(g => [g.label, g.children.length])), [['장조', 12], ['단조', 12]]);
  assert.equal(await value(), 'same');
  assert.equal(await firstOption(), '조 없음');
  assert.equal(await page.getAttribute('.chord-key', 'title'), '조 (1마디부터)');
  assert.deepEqual(await labels(), []);

  // 1마디: G장조. 악보에 조 이름, 알림, 고른 뒤 칸에서 나옴 (단축키가 바로 됨)
  await pick('G:major');
  assert.deepEqual(await keysSaved(), ['1:G:major']);
  assert.deepEqual(await labels(), ['G장조']);
  assert.equal(await status(), '1마디부터 G장조로 바꿨습니다.');
  assert.equal(await page.evaluate(() => document.activeElement.tagName), 'BODY');
  assert.equal(await value(), 'G:major');

  // 5마디로 가면 첫 줄 = 앞과 같음 (G장조). E단조로 바꿈
  for (let i = 0; i < 4; i++) await key('ArrowRight');
  assert.equal(await pos(), '5마디 1박');
  assert.equal(await value(), 'same');
  assert.equal(await firstOption(), '앞과 같음 (G장조)');
  assert.equal(await page.getAttribute('.chord-key', 'title'), '조 (5마디부터)');
  await pick('E:minor');
  assert.deepEqual(await keysSaved(), ['1:G:major', '5:E:minor']);
  assert.deepEqual(await labels(), ['G장조', 'E단조']);
  assert.equal(await status(), '5마디부터 E단조로 바꿨습니다.');
  // 6마디는 앞과 같음 (E단조)
  await key('ArrowRight');
  assert.equal(await firstOption(), '앞과 같음 (E단조)');
  // 이미 그 조인 것을 고르면 악보는 그대로, 알림만
  await pick('E:minor');
  assert.equal(await status(), '6마디는 이미 E단조입니다.');
  assert.deepEqual(await keysSaved(), ['1:G:major', '5:E:minor']);
  assert.equal(await value(), 'same', '목록은 앞과 같음 그대로');
  await key('ArrowLeft');

  // 조 이름: 그 마디 번호 줄(3px 위), 번호 오른쪽. 색은 --key-text (코드 기호, 마디 번호와 다름)
  const place = await page.evaluate(() => {
    const label = [...document.querySelectorAll('.key-label')].find(e => e.textContent === 'E단조');
    const g = label.closest('.score-measure');
    const num = g.querySelector('.measure-number');
    const chord = g.querySelector('.chord-symbol');
    return {
      number: num.textContent, row: Number(num.getAttribute('y')) - Number(label.getAttribute('y')),
      right: label.getBoundingClientRect().left > num.getBoundingClientRect().right,
      color: getComputedStyle(label).fill, chordColor: getComputedStyle(chord).fill, numberColor: getComputedStyle(num).fill,
      expected: getComputedStyle(label).getPropertyValue('--key-text').trim(),
    };
  });
  assert.equal(place.number, '5');
  assert.equal(place.row, 3, 'measure number row, 3px up');
  assert.ok(place.right, 'right of the number');
  assert.equal(place.color, 'rgb(29, 122, 88)');
  assert.equal(place.expected, '#1d7a58');
  assert.notEqual(place.color, place.chordColor);
  assert.notEqual(place.color, place.numberColor);
  // 겹치지 않음: 조 이름을 숨기고, 그 글자가 차지하던 자리(밑선 9px 위 ~ 1px 아래)에 다른 잉크가 없어야 함.
  // 1마디 = 줄 첫 마디라 높은음자리표 꼭대기, 5마디 = 바로 위 코드 기호(Em)
  const inkUnder = async (text) => {
    const box = await page.evaluate((t) => {
      const label = [...document.querySelectorAll('.key-label')].find(e => e.textContent === t);
      const r = label.getBoundingClientRect();
      const base = label.ownerSVGElement.getBoundingClientRect().top + Number(label.getAttribute('y'));
      document.querySelectorAll('.key-label').forEach(e => { e.style.visibility = 'hidden'; });
      return { x: Math.floor(r.left), y: Math.floor(base - 9), width: Math.ceil(r.width), height: 10 };
    }, text);
    const png = await page.screenshot({ clip: box });
    await page.evaluate(() => document.querySelectorAll('.key-label').forEach(e => { e.style.visibility = ''; }));
    return page.evaluate(async (b64) => {
      const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode();
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
      const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0);
      const d = ctx.getImageData(0, 0, c.width, c.height).data;
      let dark = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] < 3 * 160) dark += 1;
      return dark;
    }, png.toString('base64'));
  };
  assert.equal(await inkUnder('G장조'), 0, 'clear of the treble clef');
  assert.equal(await inkUnder('E단조'), 0, 'clear of the chord symbol');
  await page.screenshot({ path: output('key_light.png') });

  // 되돌리기 한 번 = 조 바꾸기 한 번
  await key('Control+z');
  assert.deepEqual(await keysSaved(), ['1:G:major']);
  assert.deepEqual(await labels(), ['G장조']);
  await key('Control+y');
  assert.deepEqual(await keysSaved(), ['1:G:major', '5:E:minor']);

  // 5마디를 앞과 같음으로 = 조바꿈을 지움
  assert.equal(await pos(), '5마디 1박');
  await pick('same');
  assert.deepEqual(await keysSaved(), ['1:G:major']);
  assert.equal(await status(), '5마디부터 앞과 같은 조(G장조)로 바꿨습니다.');
  await pick('E:minor');

  // 1마디를 E단조로 바꾸면 5마디의 E단조는 앞과 같아져서 지움
  for (let i = 0; i < 4; i++) await key('ArrowLeft');
  assert.equal(await pos(), '1마디 1박');
  await pick('E:minor');
  assert.deepEqual(await keysSaved(), ['1:E:minor']);
  assert.deepEqual(await labels(), ['E단조']);
  // 1마디를 조 없음으로
  await pick('same');
  assert.deepEqual(await keysSaved(), []);
  assert.equal(await status(), '1마디부터 조 없음으로 바꿨습니다.');
  assert.deepEqual(await labels(), []);
  await key('Control+z');
  assert.deepEqual(await keysSaved(), ['1:E:minor']);

  // 새로고침해도 그대로. 코드 창을 접어도 악보에 조 이름이 보임
  await pick('G:major');
  for (let i = 0; i < 4; i++) await key('ArrowRight');
  await pick('E:minor');
  await page.reload(); await page.waitForTimeout(300);
  assert.deepEqual(await labels(), ['G장조', 'E단조']);
  await page.click('.chord-panel-fold'); await page.waitForTimeout(80);
  assert.equal(await page.locator('.chord-panel').count(), 0, 'folded');
  assert.deepEqual(await labels(), ['G장조', 'E단조']);
  await page.click('.chord-panel-fold');
  // TAB만 보기에서도 마디 번호 줄에
  await page.evaluate(() => localStorage.setItem('tabEditorView', 'tab'));
  await page.reload(); await page.waitForTimeout(300);
  assert.deepEqual(await labels(), ['G장조', 'E단조']);
  await page.evaluate(() => localStorage.setItem('tabEditorView', 'staff'));
  await page.reload(); await page.waitForTimeout(300);

  // 어두운 화면: 조 이름 색이 바뀜
  await page.click('button[title="어두운 화면으로"]'); await page.waitForTimeout(100);
  assert.equal(await page.$eval('.key-label', e => getComputedStyle(e).fill), 'rgb(92, 199, 156)');
  await page.screenshot({ path: output('key_dark.png') });
  await page.click('button[title="밝은 화면으로"]');

  assert.deepEqual(errs, []);
  console.log('key ui ok');
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
