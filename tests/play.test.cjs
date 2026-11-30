// 실행: npm test (tests/README.md 참고)
const { BASE_URL, fixture, output } = require('./support/env.cjs');
const { chromium } = require('playwright');
const assert = require('assert');
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const page = await b.newPage({ viewport: { width: 1400, height: 900 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('console', m => m.type()==='error' && errs.push(m.text()));
  await page.goto(BASE_URL); await page.evaluate(() => localStorage.clear()); await page.reload();
  // BPM 240, 4분음표 8개 (2마디) → 약 2초
  await page.fill('input[type=number]', '240');
  await page.mouse.click(5, 5);
  const key = async k => { await page.keyboard.down(k); await page.keyboard.up(k); await page.waitForTimeout(20); };
  for (const k of ['q','w','e','r','t','y','u','i']) await key(k);
  const info = await page.evaluate(() => { const c = new AudioContext(); return { state: c.state, out: c.outputLatency, base: c.baseLatency }; });
  console.log('audio', JSON.stringify(info));

  await page.click('button[title="처음부터 재생"]');
  const samples = [];
  const t0 = Date.now();
  while (Date.now() - t0 < 3000) {
    samples.push(await page.evaluate(() => {
      const el = document.querySelector('.playhead');
      return el ? { d: el.style.display, x: parseFloat(el.style.left), y: parseFloat(el.style.top) } : null;
    }));
    await page.waitForTimeout(40);
  }
  const vis = samples.filter(s => s && s.d === 'block');
  const xs = vis.map(s => s.x);
  const distinct = new Set(xs.map(x => Math.round(x))).size;
  console.log('visible samples', vis.length, 'distinct x', distinct, 'first', xs.slice(0, 5).map(Math.round), 'ys', [...new Set(vis.map(s => Math.round(s.y)))]);
  // 같은 줄 안에서는 단조 증가
  for (let i = 1; i < vis.length; i++) if (vis[i].y === vis[i-1].y) assert.ok(vis[i].x >= vis[i-1].x - 0.5, 'monotonic');
  assert.ok(distinct > 20, 'playhead should move continuously');
  // 끝나면 숨겨지고 정지 상태
  assert.equal(samples[samples.length - 1].d, 'none');
  const stopColor = await page.$eval('button[title="정지 (Space)"]', e => getComputedStyle(e).color);
  console.log('stop button color after end', stopColor);

  // 정지 버튼으로 즉시 정지 + 빠른 연타
  await page.click('button[title="처음부터 재생"]'); await page.click('button[title="처음부터 재생"]');
  await page.waitForTimeout(300);
  await key(' ');
  await page.waitForTimeout(100);
  const after = await page.evaluate(() => document.querySelector('.playhead').style.display);
  assert.equal(after, 'none');

  // 녹음: 악보 끝을 지나가면 마디가 늘어남
  await page.click('button[title="메트로놈 켜기/끄기"]');
  await page.click('button[title*="실시간 녹음"]');
  await page.waitForTimeout(3500);
  const len = await page.evaluate(() => JSON.parse(localStorage.getItem('tabEditorScore')).measures.length);
  await key(' ');
  console.log('measures after recording', len);
  assert.ok(errs.length === 0, errs.join('\n'));
  console.log('playback tests passed');
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
