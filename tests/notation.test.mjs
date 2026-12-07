// 실행: npm test (tests/README.md 참고)
// 오선보 칸 나누기: 마디 리듬(measureEvents)과 큰보표 오선마다의 리듬(staffEvents, ACCOMP_PLAN.md 6장),
// 붙임줄 조각의 음 수가 다를 때 그리기(tieInfoOf, engrave), 마디 최소 폭(8분음표 8개 마디)
import assert from 'node:assert/strict';
import { measureEvents, staffEvents, tieInfoOf, engrave, VIEW_STAFF, VIEW_BOTH, VIEW_TAB } from '../src/lib/notation.js';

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

// --- 붙임줄 조각의 음 수가 다를 때 (반주 만들기, 화음 쌓기로 뒤 조각에 음이 더해짐) ---
// 예전에는 VexFlow가 "Tied notes must have same number of indexes"로 멈춰 화면 전체가 하얗게 됐음.
// 붙임줄은 앞뒤 조각에 다 있는 음끼리만 그린다 (소리도 같은 음만 이어 냄, scoreNotes.js)
const tieScore = [
  m44([{ time: 0, duration: 96, notes: [{ pitch: 76 }] },
    { time: 96, duration: 96, notes: [{ pitch: 72 }, { pitch: 57 }], tieId: 't' }]),
  // 위 오선: G4를 더함(화음 쌓기), 아래 오선: 반주 F2·C3를 더함
  m44([{ time: 0, duration: 96, notes: [{ pitch: 72 }, { pitch: 67 }, { pitch: 57 }, { pitch: 41, acc: true }, { pitch: 48, acc: true }], tieId: 't' },
    { time: 96, duration: 96, notes: [{ pitch: 74 }] }]),
  // 앞 조각 아래 오선이 쉼표인 붙임줄 (실제 곡에서 나온 모양): 뒤 조각 반주 음은 이어 그리지 않음
  m44([{ time: 96, duration: 96, notes: [{ pitch: 79 }], tieId: 'u' }]),
  m44([{ time: 0, duration: 96, notes: [{ pitch: 79 }, { pitch: 45, acc: true }], tieId: 'u' }]),
];
const info = tieInfoOf(tieScore);
assert.deepEqual(info['0-96'], { hasPrev: false, hasNext: true, prevIds: [], nextIds: ['p72', 'p67', 'p57', 'p41', 'p48'] });
assert.deepEqual(info['1-0'], { hasPrev: true, hasNext: false, prevIds: ['p72', 'p57'], nextIds: [] });
assert.deepEqual(info['3-0'].prevIds, ['p79']);

// 그리기 (VexFlow는 글자 폭을 재려고 canvas를 찾으므로 node에서는 경고만 냄. 그리는 곳은 아무것도 안 하는 가짜)
const fakeCtx = new Proxy({}, { get: (t, k) => (k === 'measureText' ? () => ({ width: 10 }) : () => fakeCtx) });
const COLORS = { ink: '#000', staff: '#000', page: '#fff', danger: '#f00', moved: '#90f' };
const quietly = (fn) => {
  const warn = console.warn;
  console.warn = () => {};
  try { return fn(); } finally { console.warn = warn; }
};
const grand = { grand: true, split: 60, markUnplaced: false };
const drawAll = (score, tie, theme, width) => quietly(() => {
  const e = engrave(score, VIEW_STAFF, tie, theme, grand, width);
  e.lines.forEach((l) => l.draw(fakeCtx, COLORS));
  return e;
});
const eng = drawAll(tieScore, info, 'tie-test');
// 붙임줄로 잇는 음: 1→2마디 위 오선 C5만, 아래 오선 A3만 / 3→4마디 위 오선 G5만, 아래 오선 없음
const tieIds = (mi, k, kind) => eng.lines.flatMap((l) => l.measures).find((x) => x.mIndex === mi).built.staffs[k][kind].map((t) => t.ids);
assert.deepEqual(tieIds(0, 0, 'tieStarts'), [['p72']]);
assert.deepEqual(tieIds(0, 1, 'tieStarts'), [['p57']]);
assert.deepEqual(tieIds(1, 0, 'tieEnds'), [['p72']]);
assert.deepEqual(tieIds(1, 1, 'tieEnds'), [['p57']]);
assert.deepEqual(tieIds(3, 1, 'tieEnds'), [], 'no tie into the added accompaniment note');
// 줄이 넘어가는 붙임줄(반쪽씩)도 멈추지 않음: 한 줄에 한 마디만 들어가게 좁게
drawAll(tieScore, info, 'tie-test-narrow', 200);
// 앞뒤 음 정보가 없는 예전 형식(hasPrev/hasNext만)도 같은 음끼리만 이음
drawAll(tieScore, { '0-96': { hasPrev: false, hasNext: true }, '1-0': { hasPrev: true, hasNext: false } }, 'tie-test-old');

// --- 마디 최소 폭 = 4/4에 8분음표 8개가 있는 마디의 폭 (2026-12-07 사용자 결정) ---
// 같은 마디 둘을 그려 두 번째 마디 폭을 잼 (첫 마디는 줄 머리 장식 포함). 줄을 넓게 해서 늘리지 않음
const even = (n, len, num = 4, den = 4) => ({ id: 1, timeSig: { num, den },
  beats: Array.from({ length: n }, (_, i) => ({ time: i * len, duration: len, notes: [{ pitch: 64, string: 1 }] })) });
const widthOf = (m, view, nt) => {
  const e = quietly(() => engrave([m, { ...m, id: 2 }], view, {}, 'width-test', nt, 5000));
  const ms = e.lines.flatMap((l) => l.measures);
  assert.equal(e.lines.length, 1);
  return ms[1].x1 - ms[1].x0;
};
const guitar = { grand: false, split: 60, markUnplaced: true };
[[VIEW_STAFF, grand], [VIEW_BOTH, guitar], [VIEW_TAB, guitar]].forEach(([view, nt]) => {
  const ref = widthOf(even(8, 24), view, nt);
  assert.ok(ref > 120, `${view}: 8분음표 8개 마디 ${ref}`);
  // 빈 마디, 온음표 하나, 4분음표 넷, 3/4 마디는 모두 그 폭
  [even(0, 0), even(1, 192), even(4, 48), even(3, 48, 3, 4)].forEach((m) => assert.equal(widthOf(m, view, nt), ref, `${view}: ${m.beats.length}음`));
  // 음이 더 많은 마디는 더 넓게
  assert.ok(widthOf(even(16, 12), view, nt) > ref, `${view}: 16분음표 16개`);
});

console.log('notation tests passed');
