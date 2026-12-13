// 실행: npm test (tests/README.md 참고)
const { BASE_URL, fixture, output } = require('./support/env.cjs');
const { chromium } = require('playwright');
const assert = require('assert');
const fs = require('fs');
const read = page => page.evaluate(() => JSON.parse(localStorage.getItem('tabEditorScore')));
(async () => {
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 1440, height: 900 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('console', m => m.type() === 'error' && errs.push(m.text()));
  let dialogAnswer = true; const dialogs = [];
  page.on('dialog', d => { dialogs.push(d.message()); dialogAnswer ? d.accept() : d.dismiss(); });
  await page.goto(BASE_URL);
  const guitar = { version: 3, bpm: 96, measures: [{ id: 1, timeSig: { num: 4, den: 4 }, beats: [{ time: 0, duration: 48, notes: [{ pitch: 60, string: 2 }] }] }] };
  await page.evaluate(g => { localStorage.clear(); localStorage.setItem('tabEditorScore', JSON.stringify(g)); }, guitar);
  await page.reload(); await page.waitForTimeout(150);
  const midiInput = 'input[accept*=".mid"]';
  assert.equal(await page.$('.source-panel'), null, 'no panel before import');

  // 1) 가져오기: 원곡 패널, 기타 악보는 그대로
  await page.setInputFiles(midiInput, fixture('test_song.mid')); await page.waitForTimeout(200);
  let d = await read(page);
  assert.equal(d.source.title, 'Test Song'); assert.equal(d.source.tracks.length, 3);
  assert.deepEqual(d.measures, guitar.measures, 'guitar score untouched'); assert.equal(d.bpm, 96);
  assert.equal(await page.$eval('.status-message', e => e.textContent), '원곡을 가져왔습니다: 트랙 3개, 음 16개');
  const rows = await page.$$eval('.source-tracks tbody tr', trs => trs.map(tr => [...tr.cells].filter(c => !c.classList.contains('check')).map(c => c.textContent)));
  console.log(JSON.stringify(rows));
  assert.deepEqual(rows[0], ['Piano', 'acoustic grand piano', '1', '8', 'C4 ~ C6', '7음']);
  assert.deepEqual(rows[2].slice(1, 5), ['드럼', '10', '6', '타악기']);
  assert.equal(await page.$eval('.source-tracks tbody tr:first-child td:last-child', e => e.classList.contains('over')), true);
  const head = await page.$eval('.source-head', e => e.textContent);
  assert.ok(head.includes('템포 100 (1번 바뀜)') && head.includes('박자 3/4') && head.includes('길이 4마디'), head);
  // 원곡 같이 재생은 뺐음 (2026-12-13, 정적 사이트만): 원곡 소리 줄 없음
  assert.equal(await page.locator('.source-audio').count(), 0, 'no original audio row');

  // 2) 새로고침해도 남아 있음
  await page.reload(); await page.waitForTimeout(150);
  assert.ok(await page.$('.source-panel'));

  // 3) 다시 가져오면 바꿀지 물어봄 (취소하면 그대로)
  dialogAnswer = false;
  await page.setInputFiles(midiInput, fixture('test_song.mid')); await page.waitForTimeout(200);
  assert.ok(dialogs.at(-1).includes('Test Song'));
  const importedAt = (await read(page)).source.importedAt;
  dialogAnswer = true;

  // 4) 깨진 파일: 오류 메시지, 원곡 그대로
  await page.setInputFiles(midiInput, fixture('broken.mid')); await page.waitForTimeout(200);
  const msg = await page.$eval('.status-message', e => ({ t: e.textContent, err: e.classList.contains('error') }));
  assert.ok(msg.err && msg.t.startsWith('MIDI 파일을 읽지 못했습니다'), msg.t);
  assert.equal((await read(page)).source.importedAt, importedAt);

  // 5) 저장 파일에 원곡 포함 → 원곡 지우기 → 파일 열기로 복원
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('button[title^="악보를 파일"]')]);
  const savedPath = await dl.path();
  assert.equal(JSON.parse(fs.readFileSync(savedPath, 'utf8')).source.tracks.length, 3);
  await page.screenshot({ path: output('midi_light.png') });
  await page.click('.source-head button:text-is("원곡 지우기")');
  assert.equal(await page.$('.source-panel'), null);
  assert.equal((await read(page)).source, undefined);
  assert.deepEqual((await read(page)).measures, guitar.measures);
  fs.copyFileSync(savedPath, output('saved_with_source.json'));
  await page.setInputFiles('input[accept=".json"]', output('saved_with_source.json')); await page.waitForTimeout(200);
  assert.ok(await page.$('.source-panel'));

  // 6) 다크 모드 모습
  await page.click('button[title="어두운 화면으로"]'); await page.waitForTimeout(100);
  await page.screenshot({ path: output('midi_dark.png') });

  // 7) 새 악보: 원곡까지 지움
  await page.click('button[title^="새 악보"]'); await page.waitForTimeout(100);
  assert.equal(await page.$('.source-panel'), null);
  assert.ok(dialogs.at(-1).includes('가져온 원곡'));

  assert.ok(!errs.length, errs.join('\n'));
  console.log('MIDI import UI tests passed'); await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
