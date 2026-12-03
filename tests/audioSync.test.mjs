// 실행: npm test (tests/README.md 참고)
// 원곡 같이 재생 (audioSync.js): 맞춤 정보 읽기, 박 ↔ 원곡 초, 악보 tick ↔ 원곡 초, 미세 조정, 저장값 다시 읽기
import assert from 'node:assert/strict';
import {
  parseSyncJson, normalizeSync, syncOfSource, makeTimeMap, clampOffset, MAX_SYNC_OFFSET,
} from '../src/lib/audioSync.js';
import { TPQ } from '../src/lib/scoreModel.js';

const near = (a, b, msg, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${msg}: ${a} != ${b}`);

// 변환 도구가 쓰는 모양 (web_tab_server tab_extract sync_info)
const tool = (over = {}) => ({
  version: 1, source: 'song.mp3', bpm: 85, beats_per_bar: 4, warped: true,
  audio_start: -0.8, beat_times: [-0.8, -0.1, 0.6, 1.4, 2.1], ...over,
});

// 1. 읽기: 정상, 시간을 펴지 않은 MIDI, 망가진 것들
assert.deepEqual(parseSyncJson(tool()), { audioName: 'song.mp3', bpm: 85, beatTimes: [-0.8, -0.1, 0.6, 1.4, 2.1], offset: 0 });
assert.deepEqual(parseSyncJson(tool({ warped: false, beat_times: [], audio_start: 0 })), { audioName: 'song.mp3', bpm: 85, beatTimes: [], offset: 0 });
assert.equal(parseSyncJson(tool({ source: '' })).audioName, null);
assert.equal(parseSyncJson(null), null);
assert.equal(parseSyncJson([]), null);
assert.equal(parseSyncJson(tool({ version: 2 })), null, 'unknown version');
assert.equal(parseSyncJson(tool({ bpm: 0 })), null);
assert.equal(parseSyncJson(tool({ bpm: '85' })), null);
assert.equal(parseSyncJson(tool({ beat_times: [1] })), null, 'one beat is not enough');
assert.equal(parseSyncJson(tool({ beat_times: [0, 1, 1, 2] })), null, 'times must increase');
assert.equal(parseSyncJson(tool({ beat_times: [0, 1, null] })), null);
assert.equal(parseSyncJson(tool({ beat_times: 'x' })), null);
// 원본 배열을 그대로 쥐지 않음
const raw = tool();
parseSyncJson(raw).beatTimes.push(99);
assert.equal(raw.beat_times.length, 5);

// 2. 박 → 원곡 초: 사이는 선형, 바깥은 처음·마지막 간격으로
const m = makeTimeMap(parseSyncJson(tool()));
near(m.timeOfBeat(0), -0.8, 'beat 0');
near(m.timeOfBeat(2), 0.6, 'beat 2');
near(m.timeOfBeat(2.5), 1.0, 'between beats');
near(m.timeOfBeat(4), 2.1, 'last beat');
near(m.timeOfBeat(6), 2.1 + 2 * 0.7, 'after last uses last gap');
near(m.timeOfBeat(-1), -0.8 - 0.7, 'before first uses first gap');
// 원곡 초 → 박: 정확한 역함수
[-2, -1, -0.25, 0, 0.3, 1, 1.5, 2.999, 3, 4, 5.5, 9].forEach((b) => near(m.beatOfTime(m.timeOfBeat(b)), b, `round trip beat ${b}`, 1e-9));
[-3, -0.8, 0, 0.6, 0.61, 2.1, 5].forEach((t) => near(m.timeOfBeat(m.beatOfTime(t)), t, `round trip time ${t}`, 1e-9));
// 악보 tick (4분음표 = TPQ)
near(m.timeAtTick(2 * TPQ), 0.6, 'tick of beat 2');
near(m.timeAtTick(2 * TPQ + TPQ / 2), 1.0, 'eighth after beat 2');
near(m.tickAtTime(1.4), 3 * TPQ, 'time of beat 3', 1e-9);

// 3. 미세 조정: +면 원곡이 늦게 = 같은 악보 위치에서 원곡의 더 앞 지점
const shifted = makeTimeMap({ ...parseSyncJson(tool()), offset: 0.1 });
near(shifted.timeOfBeat(2), 0.5, 'offset moves audio later');
near(shifted.beatOfTime(0.5), 2, 'offset inverse');

// 4. 맞춤 정보 없이: MIDI 0초 = 원곡 0초, bpm만
const plain = makeTimeMap({ audioName: null, bpm: 120, beatTimes: [], offset: 0 });
near(plain.timeOfBeat(4), 2, 'bpm 120: 4 beats = 2s');
near(plain.timeAtTick(TPQ), 0.5, 'one quarter');
near(plain.tickAtTime(1.25), 2.5 * TPQ, 'inverse');
const plainOffset = makeTimeMap({ audioName: null, bpm: 120, beatTimes: [], offset: -0.25 });
near(plainOffset.timeOfBeat(0), 0.25, 'negative offset = audio earlier');
near(plainOffset.beatOfTime(0.25), 0, 'inverse with offset');

// 5. 미세 조정 범위와 반올림
assert.equal(clampOffset(0.123456), 0.123);
assert.equal(clampOffset(99), MAX_SYNC_OFFSET);
assert.equal(clampOffset(-99), -MAX_SYNC_OFFSET);
assert.equal(clampOffset('0.05'), 0.05);
assert.equal(clampOffset('x'), 0);
assert.equal(clampOffset(undefined), 0);

// 6. 저장값 다시 읽기: 망가진 값은 버리고, 없으면 MIDI 첫 템포
assert.deepEqual(normalizeSync(null, 96), { audioName: null, bpm: 96, beatTimes: [], offset: 0 });
assert.deepEqual(normalizeSync({ audioName: 'a.mp3', bpm: 85, beatTimes: [0, 1, 2], offset: 0.2 }, 96),
  { audioName: 'a.mp3', bpm: 85, beatTimes: [0, 1, 2], offset: 0.2 });
assert.deepEqual(normalizeSync({ bpm: -1, beatTimes: [2, 1], offset: 'x', audioName: 3 }, 96),
  { audioName: null, bpm: 96, beatTimes: [], offset: 0 });
assert.equal(normalizeSync(null, undefined).bpm, 120, 'no tempo at all');
assert.deepEqual(syncOfSource({ tempos: [{ tick: 0, bpm: 96 }] }), { audioName: null, bpm: 96, beatTimes: [], offset: 0 });
assert.deepEqual(syncOfSource({ tempos: [{ tick: 0, bpm: 96 }], sync: { audioName: 'x.wav', bpm: 85, beatTimes: [0, 0.7], offset: 0 } }).beatTimes, [0, 0.7]);
assert.equal(syncOfSource(null).bpm, 120);

// 7. 긴 곡도 빠르게 (박 2000개, 역함수 이분 탐색)
const long = makeTimeMap({ audioName: null, bpm: 90, beatTimes: Array.from({ length: 2000 }, (_, i) => i * 0.66 + Math.sin(i / 7) * 0.02), offset: 0 });
const t0 = performance.now();
for (let i = 0; i < 200000; i++) long.tickAtTime((i % 1300) + 0.123);
const ms = performance.now() - t0;
assert.ok(ms < 500, `200000 lookups took ${ms}ms`);

console.log(`audioSync: all tests passed (역함수 20만 번 ${Math.round(ms)}ms)`);
