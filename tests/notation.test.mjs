// 실행: npm test (tests/README.md 참고)
// 오선보 칸 나누기: 마디 리듬(measureEvents)과 큰보표 오선마다의 리듬(staffEvents, ACCOMP_PLAN.md 6장)
import assert from 'node:assert/strict';
import { measureEvents, staffEvents } from '../src/lib/notation.js';

const upper = (n) => n.pitch >= 60;
const lower = (n) => n.pitch < 60;
const brief = (evs) => evs.map((e) => [e.kind, e.time, e.ticks]);
const m44 = (beats) => ({ id: 1, timeSig: { num: 4, den: 4 }, beats });

// 왼손 온음표 화음(비트 길이 4분, sustain 192) + 오른손 4분음표 4개
const held = m44([0, 48, 96, 144].map((t) => ({
  time: t,
  duration: 48,
  notes: [{ pitch: 72 + t / 48 }, ...(t === 0 ? [{ pitch: 48, sustain: 192 }, { pitch: 55, sustain: 192 }] : [])],
})));
assert.deepEqual(brief(staffEvents(held, lower)), [['note', 0, 192]], '아래 오선은 온음표 하나');
assert.deepEqual(brief(staffEvents(held, upper)), [['note', 0, 48], ['note', 48, 48], ['note', 96, 48], ['note', 144, 48]]);
// 마디 리듬(TAB, 편집 좌표)은 그대로 비트 길이
assert.deepEqual(brief(measureEvents(held)), [['note', 0, 48], ['note', 48, 48], ['note', 96, 48], ['note', 144, 48]]);

// 한쪽 오선이 빈 마디: 그 오선은 쉼표 하나
const rightOnly = m44([0, 48, 96, 144].map((t) => ({ time: t, duration: 48, notes: [{ pitch: 72 }] })));
assert.deepEqual(brief(staffEvents(rightOnly, lower)), [['rest', 0, 192]]);

// 길게 울리는 음은 같은 오선의 다음 음에서 자름 (다른 오선의 음에서는 안 자름)
const cut = m44([
  { time: 0, duration: 48, notes: [{ pitch: 48, sustain: 192 }, { pitch: 72 }] },
  { time: 48, duration: 48, notes: [{ pitch: 74 }] },
  { time: 96, duration: 96, notes: [{ pitch: 43 }, { pitch: 76 }] },
]);
assert.deepEqual(brief(staffEvents(cut, lower)), [['note', 0, 96], ['note', 96, 96]]);
assert.deepEqual(brief(staffEvents(cut, upper)), [['note', 0, 48], ['note', 48, 48], ['note', 96, 96]]);

// 마디 끝을 넘는 길이는 마디 끝에서 자름, 앞의 빈 구간은 쉼표
const late = m44([{ time: 96, duration: 48, notes: [{ pitch: 48, sustain: 192 }] }]);
assert.deepEqual(brief(staffEvents(late, lower)), [['rest', 0, 96], ['note', 96, 96]]);

// 한 오선 안 화음의 길이가 서로 다르면 가장 긴 음 (ACCOMP_PLAN.md 6장 결정)
const mixed = m44([{ time: 0, duration: 48, notes: [{ pitch: 36, sustain: 144 }, { pitch: 52 }, { pitch: 55 }] }]);
assert.deepEqual(brief(staffEvents(mixed, lower)), [['note', 0, 144], ['rest', 144, 48]]);

// 울림이 비트보다 짧게 끝나면 그 뒤는 그 오선만 쉼표
const gap = m44([
  { time: 0, duration: 48, notes: [{ pitch: 48 }, { pitch: 72 }] },
  { time: 48, duration: 144, notes: [{ pitch: 74 }] },
]);
assert.deepEqual(brief(staffEvents(gap, lower)), [['note', 0, 48], ['rest', 48, 144]]);
assert.deepEqual(brief(staffEvents(gap, upper)), [['note', 0, 48], ['note', 48, 144]]);

// 3/4: 마디 길이를 박자에서 읽음
const waltz = { id: 1, timeSig: { num: 3, den: 4 }, beats: [{ time: 0, duration: 48, notes: [{ pitch: 43, sustain: 400 }] }] };
assert.deepEqual(brief(staffEvents(waltz, lower)), [['note', 0, 144]]);

console.log('notation tests passed');
