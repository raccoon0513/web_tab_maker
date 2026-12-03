// 실행: npm test (tests/README.md 참고)
import assert from 'assert';
import { buildScoreTimeline, measureTime, keyRange, layoutKeys, isBlackKey, notesInWindow, formatClock, measureAt, retimeTimeline } from '../src/lib/tutorial.js';
import { makeTimeMap } from '../src/lib/audioSync.js';
// 120bpm: 4분음표(48tick) = 0.5초, 4/4 마디 = 2초
const M = (id, beats, timeSig = { num: 4, den: 4 }) => ({ id, timeSig, beats });
const score = [
  M(1, [{ time: 0, duration: 48, notes: [{ pitch: 64, string: 1 }, { pitch: 52, string: 4, sustain: 192 }] },
        { time: 48, duration: 48, notes: [{ string: 3, mute: true }] },
        { time: 144, duration: 48, notes: [{ pitch: 67, string: 1 }], tieId: 't' }]),
  M(2, [{ time: 0, duration: 96, notes: [{ pitch: 67, string: 1 }], tieId: 't' }], { num: 3, den: 4 }),
  M(3, []),
];
let tl = buildScoreTimeline(score, 120);
assert.deepEqual(tl.notes.map(n => [n.pitch, n.start, n.end]), [[52, 0, 2], [64, 0, 0.5], [67, 1.5, 3]], 'sustain, mute skipped, tie merged');
assert.deepEqual(tl.measures.map(m => m.time), [0, 2, 3.5], '4/4 then 3/4');
assert.equal(tl.duration, 3); assert.equal(tl.maxNoteLength, 2); assert.equal(tl.lowest, 52); assert.equal(tl.highest, 67);
assert.equal(measureTime(tl, 1), 2); assert.equal(measureTime(tl, 99), 3.5);
assert.equal(measureAt(tl, 0), 1); assert.equal(measureAt(tl, 2.5), 2); assert.equal(measureAt(tl, 3.6), 3); assert.equal(measureAt(tl, -1), 1);
// BPM 반영
assert.equal(buildScoreTimeline(score, 60).notes[2].start, 3);
// 빈 악보
tl = buildScoreTimeline([M(1, [])], 120); assert.equal(tl.notes.length, 0);
assert.equal(buildScoreTimeline(score, 120).start, 0, 'score BPM: score starts at 0s');

// 원곡 같이 재생: 원곡 박 시각으로 (원곡 0.5초에 0번 박, 박 하나 1초, 4번 박부터는 0.5초)
const beatTimes = [0.5, 1.5, 2.5, 3.5, 4.5, 5, 5.5, 6, 6.5, 7, 7.5];
const map = makeTimeMap({ audioName: 'a.mp3', bpm: 60, beatTimes, offset: 0 });
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg}: ${a} != ${b}`);
const follow = buildScoreTimeline(score, 120, map.timeAtTick);
near(follow.start, 0.5, 'start = beat 0 of the original');
assert.deepEqual(follow.notes.map(n => n.pitch), [52, 64, 67], 'same notes');
near(follow.notes[1].start, 0.5, 'beat 0'); near(follow.notes[1].end, 1.5, 'quarter = one original beat');
near(follow.notes[0].end, 4.5, 'sustain 4 beats');
near(follow.notes[2].start, 3.5, 'beat 3'); near(follow.notes[2].end, 5.5, 'tie over a tempo change (1s + 0.5s + 0.5s)');
near(follow.measures[1].time, 4.5, 'measure 2 at beat 4'); near(follow.measures[2].time, 6, 'measure 3 at beat 7');
near(follow.duration, 5.5, 'duration in original seconds');
// 맞춤 조정 +0.2초(원곡이 늦게) = 같은 박이 원곡의 0.2초 앞 지점
near(buildScoreTimeline(score, 120, makeTimeMap({ audioName: 'a.mp3', bpm: 60, beatTimes, offset: 0.2 }).timeAtTick).start, 0.3, 'offset');
// 원곡이 악보보다 늦게 시작하는 곡: 악보 맨 앞이 음수 시각
near(buildScoreTimeline(score, 120, makeTimeMap({ audioName: 'a.mp3', bpm: 60, beatTimes: [-0.8, 0.2, 1.2], offset: 0 }).timeAtTick).start, -0.8, 'negative start');

// 시간 기준이 바뀌어도 보던 자리 그대로 (악보 BPM 2초 마디 ↔ 원곡 4초 마디)
const plain = buildScoreTimeline(score, 120);
near(retimeTimeline(plain, follow, 1), 2.5, 'half of measure 1');
near(retimeTimeline(follow, plain, 2.5), 1, 'and back');
near(retimeTimeline(plain, follow, 2.75), 4.5 + 0.5 * 1.5, 'half of measure 2 (3/4)');
near(retimeTimeline(plain, follow, -1.5), 0.5 - 1.5, 'before the score: same seconds before measure 1');
near(retimeTimeline(plain, follow, 4), 6 + 0.5, 'in the last measure: same seconds after its line');
near(retimeTimeline(plain, plain, 1.234), 1.234, 'same timeline');

let r = keyRange(60, 64); assert.ok(r.hi - r.lo + 1 >= 25 && !isBlackKey(r.lo) && !isBlackKey(r.hi), JSON.stringify(r));
r = keyRange(21, 108); assert.deepEqual(r, { lo: 21, hi: 108 });
const k = layoutKeys({ lo: 60, hi: 71 }, 700);
assert.equal(k.whiteWidth, 100); assert.equal(k.keys[62].x, 100);
assert.ok(k.keys[61].black && Math.abs(k.keys[61].x - 70) < 1e-9);
tl = buildScoreTimeline(score, 120);
assert.deepEqual(notesInWindow(tl, 1, 1.4).map(n => n.pitch), [52], 'long note still sounding');
assert.equal(notesInWindow(tl, 3.1, 4).length, 0);
assert.equal(formatClock(65.9), '1:05');
console.log('tutorial: all tests passed');
