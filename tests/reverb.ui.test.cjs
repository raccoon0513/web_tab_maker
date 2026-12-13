// 실행: npm test (tests/README.md 참고)
// 리버브 노브 (툴바 음색 옆): 두 음색 모두 보임, 끌기·더블클릭, 저장·새로고침, 0이면 울림 경로를 만들지 않음,
// 켜면 컨볼버 → 울림 크기 → 마스터, 크기 = 값 × 0.9, 노브를 만진 뒤에도 스페이스바 재생, 밝은·어두운 화면
const { BASE_URL, output } = require('./support/env.cjs');
const { chromium } = require('playwright');
const assert = require('assert');
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const page = await b.newPage({ viewport: { width: 1500, height: 700 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  // 컨볼버를 만든 수, 컨볼버가 이어진 곳(울림 크기), 컨볼버에 들어오는 연결 수
  await page.addInitScript(() => {
    window.__convolvers = [];
    window.__wet = null;
    window.__into = 0;
    const make = BaseAudioContext.prototype.createConvolver;
    BaseAudioContext.prototype.createConvolver = function () {
      const c = make.apply(this, arguments);
      window.__convolvers.push(c);
      return c;
    };
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (dest) {
      if (this instanceof ConvolverNode) window.__wet = dest;
      if (dest instanceof ConvolverNode) window.__into += 1;
      return connect.apply(this, arguments);
    };
  });
  await page.goto(BASE_URL);
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('tabEditorScore', JSON.stringify({ version: 4, bpm: 120, instrument: 'piano',
      measures: [{ id: 1, timeSig: { num: 4, den: 4 }, beats: [{ time: 0, duration: 192, notes: [{ pitch: 60 }] }] }] }));
  });
  await page.reload();
  await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(100);

  const knob = page.locator('.reverb-knob');
  const text = () => knob.locator('.eq-knob-value').textContent();
  const saved = () => page.evaluate(() => localStorage.getItem('tabEditorReverb'));
  const audio = () => page.evaluate(() => ({
    convolvers: window.__convolvers.length,
    seconds: window.__convolvers[0] && window.__convolvers[0].buffer ? Math.round(window.__convolvers[0].buffer.duration * 10) / 10 : null,
    channels: window.__convolvers[0] && window.__convolvers[0].buffer ? window.__convolvers[0].buffer.numberOfChannels : null,
    wet: window.__wet ? Math.round(window.__wet.gain.value * 1000) / 1000 : null,
    into: window.__into,
  }));
  const play = async () => {
    await page.keyboard.press(' '); await page.waitForTimeout(300);
    const playing = await page.evaluate(() => document.querySelector('.playhead').style.display === 'block');
    await page.keyboard.press(' '); await page.waitForTimeout(100);
    return playing;
  };
  const drag = async (dy) => {
    const box = await knob.boundingBox();
    const cx = box.x + 10, cy = box.y + box.height / 2;
    await page.mouse.move(cx, cy); await page.mouse.down(); await page.mouse.move(cx, cy - dy, { steps: 5 }); await page.mouse.up();
    await page.waitForTimeout(250);
  };

  // 삼각파에서도 보임 (EQ 노브는 없음). 처음은 0% = 끔
  assert.equal(await page.$eval('button[title="음색: 삼각파"]', e => e.getAttribute('aria-pressed')), 'true');
  assert.equal(await page.locator('.eq-knob').count(), 1, '리버브 노브만');
  assert.equal(await text(), '리버브 0%');
  assert.equal(await knob.getAttribute('title'), '리버브: 울림 크기 (드래그: 조절, 더블클릭: 기본값 0%)');
  // 0이면 재생해도 울림 경로를 만들지 않음
  await page.click('body', { position: { x: 5, y: 5 } });
  assert.ok(await play(), 'space plays');
  assert.equal((await audio()).convolvers, 0);

  // 위로 50px = 33% (100 / 150px). 울림 경로를 만들고 크기 = 0.33 × 0.9
  await drag(50);
  assert.equal(await text(), '리버브 33%');
  assert.equal(await saved(), '33');
  let a = await audio();
  assert.equal(a.convolvers, 1);
  assert.equal(a.seconds, 2.2);
  assert.equal(a.channels, 2);
  assert.ok(Math.abs(a.wet - 0.297) < 0.01, JSON.stringify(a));
  assert.equal(a.into, 1, '음 합 하나만 들어감 (메트로놈은 아님)');
  // 노브를 만진 뒤에도 스페이스바 재생 (노브가 포커스를 가져가지 않음)
  assert.equal(await page.evaluate(() => document.activeElement.tagName), 'BODY');
  assert.ok(await play());
  // 끝까지 올리면 100%에서 멈춤, 더블클릭 = 0 (경로는 남고 크기만 0)
  await drag(400);
  assert.equal(await text(), '리버브 100%');
  assert.ok(Math.abs((await audio()).wet - 0.9) < 0.01);
  await knob.dblclick(); await page.waitForTimeout(250);
  assert.equal(await text(), '리버브 0%');
  assert.equal(await saved(), '0');
  a = await audio();
  assert.equal(a.convolvers, 1, '다시 만들지 않음');
  assert.ok(a.wet < 0.01);

  // 기타음에서도 보임 (톤·EQ 뒤)
  await page.click('button[title="음색: 기타음"]');
  assert.equal(await page.locator('.eq-knob').count(), 4);
  assert.deepEqual(await page.$$eval('.eq-knob .eq-knob-value', es => es.map(e => e.textContent.split(' ')[0])), ['L', 'M', 'H', '리버브']);
  await drag(60);
  assert.equal(await text(), '리버브 40%');

  // 새로고침해도 그대로. 켜져 있으면 처음 소리를 낼 때 울림 경로를 만듦
  await page.reload();
  await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(100);
  assert.equal(await text(), '리버브 40%');
  assert.equal((await audio()).convolvers, 0, '소리를 내기 전에는 없음');
  await page.click('body', { position: { x: 5, y: 5 } });
  assert.ok(await play());
  a = await audio();
  assert.equal(a.convolvers, 1);
  assert.ok(Math.abs(a.wet - 0.36) < 0.01, JSON.stringify(a));
  // 저장된 값이 이상하면 0
  await page.evaluate(() => localStorage.setItem('tabEditorReverb', 'abc'));
  await page.reload(); await page.waitForTimeout(200);
  assert.equal(await text(), '리버브 0%');
  await page.evaluate(() => localStorage.setItem('tabEditorReverb', '30'));
  await page.reload();
  await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(150);

  // 밝은·어두운 화면 (툴바 둘째 줄)
  const clip = { x: 0, y: 34, width: 1100, height: 34 };
  await page.screenshot({ path: output('reverb_light.png'), clip });
  await page.click('button[title="어두운 화면으로"]'); await page.waitForTimeout(100);
  await page.screenshot({ path: output('reverb_dark.png'), clip });
  await page.click('button[title="밝은 화면으로"]');

  assert.deepEqual(errs, []);
  console.log('reverb ui ok');
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
