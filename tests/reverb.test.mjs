// 실행: npm test (tests/README.md 참고)
// 리버브 계산 (audio.js): 노브 값 정리, 울림 크기, 울림 모양(임펄스 응답)
import assert from 'node:assert/strict';
import { clampReverb, reverbGain, reverbImpulse, DEFAULT_REVERB, REVERB_MAX } from '../src/lib/audio.js';

// 노브 값: 0~100 정수, 못 읽으면 기본값(0 = 끔)
assert.equal(DEFAULT_REVERB, 0);
assert.equal(REVERB_MAX, 100);
assert.equal(clampReverb(30), 30);
assert.equal(clampReverb('45'), 45, '저장소의 글자');
assert.equal(clampReverb(33.6), 34);
assert.equal(clampReverb(-5), 0);
assert.equal(clampReverb(250), 100);
assert.equal(clampReverb('abc'), 0);
assert.equal(clampReverb(undefined), 0);

// 울림 크기: 0이면 0, 100이면 0.9 (마른 소리는 그대로), 그 사이는 비례
assert.equal(reverbGain(0), 0);
assert.ok(Math.abs(reverbGain(100) - 0.9) < 1e-9);
assert.ok(Math.abs(reverbGain(50) - 0.45) < 1e-9);
assert.equal(reverbGain(500), reverbGain(100));

// 울림 모양: 두 채널, 길이 = 표본 속도 × 초, 앞 틈(12ms)은 0, 점점 줄어듦
const rate = 1000;
let seed = 1;
const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const [left, right] = reverbImpulse(rate, { seconds: 2, decay: 3, random });
assert.equal(left.length, 2000);
assert.equal(right.length, 2000);
assert.ok(left.slice(0, 12).every((v) => v === 0), '앞 12ms는 0');
assert.ok(left[12] !== 0);
assert.ok(left.every((v) => Math.abs(v) <= 1));
const energy = (a, from, to) => a.slice(from, to).reduce((s, v) => s + v * v, 0);
assert.ok(energy(left, 12, 500) > energy(left, 500, 1000) * 4, '앞이 뒤보다 큼');
assert.ok(energy(left, 1500, 2000) < energy(left, 12, 500) / 100, '끝은 거의 0');
assert.ok(left.some((v, i) => v !== right[i]), '왼쪽·오른쪽은 다른 잡음 (넓게 들림)');
// 같은 random이면 같은 결과
seed = 1;
const again = reverbImpulse(rate, { seconds: 2, decay: 3, random })[0];
assert.deepEqual(Array.from(again), Array.from(left));
// 기본값: 2.2초
assert.equal(reverbImpulse(rate)[0].length, 2200);

console.log('reverb: all tests passed');
