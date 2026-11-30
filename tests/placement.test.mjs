// 실행: npm test (tests/README.md 참고)
// 기타 줄 자동 배치 (stringPlacement.js): 손 폭, 손 이동, 울리는 줄, 붙임줄, 정해진 줄, 속도
import assert from 'node:assert/strict';
import { assignStrings } from '../src/lib/stringPlacement.js';
import { STANDARD_TUNING as T, STRING_COUNT, MAX_FRET, fretOf } from '../src/lib/guitar.js';

const M = (beats, timeSig = { num: 4, den: 4 }) => ({ id: 1, timeSig, beats });
const beat = (time, notes, extra = {}) => ({ time, duration: 48, notes, ...extra });
const tab = (measures) => measures.flatMap((m) => m.beats.map((b) => b.notes.map((n) => (n.string ? `${n.string}:${fretOf(n)}` : `p${n.pitch}`)).join(' ')));

// 예전 방식 (비교용): 비트마다 따로, 높은 음부터 빈 줄 중 가장 낮은 프렛
const greedy = (measures) => measures.map((m) => ({ ...m, beats: m.beats.map((b) => {
  const used = new Set(); const keep = [];
  b.notes.filter((n) => n.string).forEach((n) => { used.add(n.string); keep.push(n); });
  b.notes.filter((n) => !n.string).sort((a, c) => c.pitch - a.pitch).forEach((n) => {
    let best = null;
    for (let s = 1; s <= STRING_COUNT; s++) { const f = n.pitch - T[s]; if (!used.has(s) && f >= 0 && f <= MAX_FRET && (!best || f < best.f)) best = { s, f }; }
    if (best) { used.add(best.s); keep.push({ ...n, string: best.s }); } else keep.push(n);
  });
  return { ...b, notes: keep };
}) }));

// 손 이동 합: 누르는 프렛(개방현 제외)을 덮는 4프렛 창을 가장 적게 옮긴 거리의 합
const handTravel = (measures) => {
  let H = null; let total = 0;
  measures.forEach((m) => m.beats.forEach((b) => {
    const f = b.notes.filter((n) => n.string && !n.mute).map((n) => n.pitch - T[n.string]).filter((x) => x > 0);
    if (!f.length) return;
    const lo = Math.min(...f); const hi = Math.max(...f);
    const next = H == null ? lo : hi - lo > 3 ? lo : Math.min(Math.max(H, hi - 3), lo);
    if (H != null) total += Math.abs(next - H);
    H = next;
  }));
  return total;
};
const maxWidth = (measures) => Math.max(0, ...measures.flatMap((m) => m.beats.map((b) => {
  const f = b.notes.filter((n) => n.string && !n.mute).map((n) => n.pitch - T[n.string]).filter((x) => x > 0);
  return f.length ? Math.max(...f) - Math.min(...f) : 0;
})));

// 1. 손 폭: C3 + E5를 동시에 → 5번 줄 3프렛 + 1번 줄 12프렛(폭 9)이 아니라 6번 줄 8프렛 + 1번 줄 12프렛(폭 4)
let r = assignStrings([M([beat(0, [{ pitch: 48 }, { pitch: 76 }])])]);
assert.deepEqual(tab(r.measures), ['1:12 6:8']);
assert.deepEqual(tab(greedy([M([beat(0, [{ pitch: 48 }, { pitch: 76 }])])])), ['1:12 5:3'], 'old way was unplayable');

// 2. 손 이동: 7프렛 근처에 정해진 음이 있으면 멜로디도 그 근처 (개방현은 손이 필요 없어 괜찮음)
const phrase = [M([
  beat(0, [{ pitch: 52, string: 5 }]),   // 5번 줄 7프렛 (정해진 음)
  beat(48, [{ pitch: 62 }]), beat(96, [{ pitch: 64 }]), beat(144, [{ pitch: 67 }]),
]), M([beat(0, [{ pitch: 52, string: 5 }]), beat(48, [{ pitch: 69 }]), beat(96, [{ pitch: 62 }])])];
r = assignStrings(phrase);
const old = greedy(phrase);
assert.ok(handTravel(r.measures) < handTravel(old), `travel ${handTravel(r.measures)} < ${handTravel(old)}`);
assert.equal(r.measures[0].beats[0].notes[0].string, 5, 'fixed note kept');
r.measures.forEach((m) => m.beats.forEach((b) => b.notes.forEach((n) => {
  const f = n.pitch - T[n.string];
  assert.ok(f === 0 || (f >= 5 && f <= 10), `stays near 7th fret: ${n.pitch}@${n.string}:${f}`);
})));

// 3. 울리는 줄: A2를 한 마디 내내 울리는 동안 B2를 같은 줄에 놓지 않음 (예전 방식은 5번 줄 개방 A2 위에 5번 줄 2프렛 B2)
const ringing = [M([beat(0, [{ pitch: 45, sustain: 192 }]), beat(48, [{ pitch: 47 }])])];
r = assignStrings(ringing);
const [a2, b2] = [r.measures[0].beats[0].notes[0], r.measures[0].beats[1].notes[0]];
assert.notEqual(a2.string, b2.string, `ringing A2 on ${a2.string}, B2 on ${b2.string}`);
const og = greedy(ringing);
assert.equal(og[0].beats[0].notes[0].string, og[0].beats[1].notes[0].string, 'old way cut the ringing note');
// 울림이 끝난 뒤면 같은 줄도 괜찮음 (sustain 없음)
r = assignStrings([M([beat(0, [{ pitch: 45 }]), beat(48, [{ pitch: 47 }])])]);
assert.deepEqual(tab(r.measures), ['5:0', '5:2']);

// 4. 붙임줄: 앞 조각이 정해진 줄(3번 줄 5프렛)이면 뒤 조각도 그 줄
r = assignStrings([M([beat(0, [{ pitch: 60, string: 3 }], { tieId: 't' }), beat(48, [{ pitch: 60 }], { tieId: 't' })])]);
assert.deepEqual(tab(r.measures), ['3:5', '3:5']);
// 마디를 넘는 붙임줄 + 앞 조각이 빨간 음이면 뒤 조각도 빨간 음
r = assignStrings([M([beat(144, [{ pitch: 30 }], { tieId: 'u' })]), M([beat(0, [{ pitch: 30 }], { tieId: 'u' })])]);
assert.equal(r.unplaced, 2);
assert.deepEqual(tab(r.measures), ['p30', 'p30']);

// 5. 7음 화음: 가장 낮은 음을 뺌 (멜로디를 지킴)
r = assignStrings([M([beat(0, [40, 45, 50, 55, 59, 64, 69].map((p) => ({ pitch: p })))])]);
assert.equal(r.unplaced, 1);
assert.deepEqual(r.measures[0].beats[0].notes.filter((n) => n.string == null).map((n) => n.pitch), [40]);

// 5-1. 다시 배치해도 같은 결과 (기타 → 피아노 → 기타 왕복이 그대로이려면). 빨간 음은 뒤에
const cluster = [M([beat(0, [48, 52, 55, 60, 62, 64, 65].map((p) => ({ pitch: p })))])];
const once = assignStrings(cluster).measures;
assert.deepEqual(assignStrings(once).measures, once);
assert.equal(once[0].beats[0].notes.at(-1).string, undefined, 'red note last');
assert.ok(once[0].beats[0].notes.some((n) => n.pitch === 48 && n.string === 6), 'bass kept');

// 6. 뮤트는 그 줄 그대로, 다른 음은 그 줄을 피함
r = assignStrings([M([beat(0, [{ string: 5, mute: true }, { pitch: 45 }])])]);
assert.deepEqual(tab(r.measures), ['5:X 6:5']);

// 7. 흔한 코드 모양은 그대로 잘 나옴 (C: x32010, G: 320003)
r = assignStrings([M([beat(0, [48, 52, 55, 60, 64].map((p) => ({ pitch: p }))), beat(48, [43, 47, 50, 55, 59, 67].map((p) => ({ pitch: p })))])]);
assert.deepEqual(tab(r.measures).map((t) => t.split(' ').sort().join(' ')), ['1:0 2:1 3:0 4:2 5:3', '1:3 2:0 3:0 4:0 5:2 6:3']);

// 8. 속도와 손 폭: 200마디, 비트마다 화음 3음 (예전 방식과 비교)
const big = [];
for (let i = 0; i < 200; i++) {
  const root = 48 + ((i * 5) % 12);
  big.push(M([0, 48, 96, 144].map((t, k) => beat(t, [root + k, root + 4 + k, root + 7 + k].map((p) => ({ pitch: p }))))));
}
const t0 = Date.now();
r = assignStrings(big);
const ms = Date.now() - t0;
assert.ok(ms < 3000, `200 measures took ${ms}ms`);
assert.ok(maxWidth(r.measures) <= 4, `max width ${maxWidth(r.measures)}`);
assert.ok(handTravel(r.measures) <= handTravel(greedy(big)), `big travel ${handTravel(r.measures)} <= ${handTravel(greedy(big))}`);
assert.equal(r.unplaced, 0);

console.log(`placement: all tests passed (200마디 ${ms}ms, 손 이동 ${handTravel(r.measures)} / 예전 ${handTravel(greedy(big))})`);
