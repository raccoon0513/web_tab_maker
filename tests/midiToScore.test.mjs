// 실행: npm test (tests/README.md 참고)
import assert from 'assert';
import { sourceToScore } from '../src/lib/midiToScore.js';
const src = (tracks, extra = {}) => ({ tempos: [{ tick: 0, bpm: 96.4 }], timeSignatures: [{ tick: 0, num: 4, den: 4 }], durationTicks: 0, tracks, ...extra });
const T = (id, notes, isDrum = false) => ({ id, isDrum, notes: notes.map(([pitch, tick, duration]) => ({ pitch, tick, duration, velocity: 90 })) });

// 퀀타이즈(16분 = 12tick): 시작 13 → 12, 끝 13+50=63 → 60
let r = sourceToScore(src([T(1, [[60, 13, 50]])]), { trackIds: [1] });
assert.deepEqual(r.measures[0].beats, [{ time: 12, duration: 48, notes: [{ pitch: 60 }] }]);
assert.equal(r.bpm, 96); assert.equal(r.noteCount, 1); assert.equal(r.measures.length, 1);
// 아주 짧은 음도 최소 한 칸
r = sourceToScore(src([T(1, [[60, 0, 2]])]), { trackIds: [1] });
assert.equal(r.measures[0].beats[0].duration, 12);
// 8분 격자
r = sourceToScore(src([T(1, [[60, 13, 50]])]), { trackIds: [1], grid: 8 });
assert.deepEqual(r.measures[0].beats[0], { time: 24, duration: 48, notes: [{ pitch: 60 }] });

// 트랙 합치기 + 드럼 빼기(선택 안 함) + 같은 시작은 한 비트
r = sourceToScore(src([T(1, [[72, 0, 48]]), T(2, [[48, 0, 48]]), T(9, [[36, 0, 10]], true)]), { trackIds: [1, 2] });
assert.deepEqual(r.measures[0].beats, [{ time: 0, duration: 48, notes: [{ pitch: 48 }, { pitch: 72 }] }]);
// 같은 시작·같은 높이 중복은 긴 쪽
r = sourceToScore(src([T(1, [[60, 0, 24]]), T(2, [[60, 0, 48]])]), { trackIds: [1, 2] });
assert.deepEqual(r.measures[0].beats[0].notes, [{ pitch: 60 }]); assert.equal(r.measures[0].beats[0].duration, 48);

// 길게 누른 베이스 + 멜로디: 비트는 다음 음까지, 베이스는 sustain
r = sourceToScore(src([T(1, [[48, 0, 192], [72, 0, 48], [74, 48, 48]])]), { trackIds: [1] });
assert.deepEqual(r.measures[0].beats, [
  { time: 0, duration: 48, notes: [{ pitch: 48, sustain: 192 }, { pitch: 72 }] },
  { time: 48, duration: 48, notes: [{ pitch: 74 }] },
]);
// 다음 음이 짧은 음보다 먼저 오면 그 앞까지
r = sourceToScore(src([T(1, [[60, 0, 96], [64, 24, 24]])]), { trackIds: [1] });
assert.deepEqual(r.measures[0].beats[0], { time: 0, duration: 24, notes: [{ pitch: 60, sustain: 96 }] });

// 마디를 넘는 음 → 쪼개서 붙임줄
r = sourceToScore(src([T(1, [[60, 144, 96]])]), { trackIds: [1] });
assert.equal(r.measures.length, 2);
const a = r.measures[0].beats[0], b = r.measures[1].beats[0];
assert.deepEqual([a.time, a.duration, b.time, b.duration], [144, 48, 0, 48]);
assert.ok(a.tieId && a.tieId === b.tieId);

// 박자 변화: 4/4 한 마디 후 3/4
r = sourceToScore(src([T(1, [[60, 0, 48], [62, 192, 48], [64, 336, 48]])], { timeSignatures: [{ tick: 0, num: 4, den: 4 }, { tick: 192, num: 3, den: 4 }] }), { trackIds: [1] });
assert.deepEqual(r.measures.map(m => [m.timeSig.num, m.timeSig.den]), [[4, 4], [3, 4], [3, 4]]);
assert.deepEqual(r.measures[2].beats[0].time, 0, '336 = 192 + 144 → 3마디 처음');
// 쓸 수 없는 박자 → 4/4
r = sourceToScore(src([T(1, [[60, 0, 48]])], { timeSignatures: [{ tick: 0, num: 4, den: 3 }] }), { trackIds: [1] });
assert.deepEqual(r.measures[0].timeSig, { num: 4, den: 4 });
// 템포 변화 세기 (같은 값 반복은 안 셈)
r = sourceToScore(src([T(1, [[60, 0, 48]])], { tempos: [{ tick: 0, bpm: 120 }, { tick: 96, bpm: 120 }, { tick: 192, bpm: 90 }] }), { trackIds: [1] });
assert.equal(r.tempoChanges, 1); assert.equal(r.bpm, 120);
// 고른 트랙이 없으면 빈 악보 한 마디
r = sourceToScore(src([T(1, [[60, 0, 48]])]), { trackIds: [] });
assert.equal(r.noteCount, 0); assert.equal(r.measures.length, 1);
console.log('midiToScore: all tests passed');
