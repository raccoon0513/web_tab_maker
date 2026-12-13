// 실행: npm test (tests/README.md 참고)
import assert from 'assert';
import { buildScoreTimeline, measureTime, keyRange, layoutKeys, isBlackKey, notesInWindow, formatClock, measureAt } from '../src/lib/tutorial.js';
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
