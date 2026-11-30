// 실행: npm test (tests/README.md 참고)
import assert from 'assert';
import { noteId, fretOf } from '../src/lib/guitar.js';
import { assignStrings } from '../src/lib/stringPlacement.js';
import { loadScoreData, serializeScore } from '../src/lib/scoreModel.js';
const M = (beats) => ({ id: 1, timeSig: { num: 4, den: 4 }, beats });
// noteId: 줄 있으면 줄, 없으면 음높이
assert.equal(noteId({ pitch: 64, string: 1 }), 's1'); assert.equal(noteId({ pitch: 36 }), 'p36'); assert.equal(noteId({ string: 4, mute: true }), 's4');
assert.equal(fretOf({ pitch: 36 }), null);
// 이미 맞는 줄은 그대로 (5번 줄 7프렛 E3), 줄 없는 음은 그 손 위치 근처 (G4: 1번 줄 3프렛이 아니라 2번 줄 8프렛), E2 아래는 줄 없이
let r = assignStrings([M([{ time: 0, duration: 48, notes: [{ pitch: 52, string: 5 }, { pitch: 67 }, { pitch: 36 }] }])]);
assert.deepEqual(r.measures[0].beats[0].notes, [{ pitch: 52, string: 5 }, { pitch: 67, string: 2 }, { pitch: 36 }]);
assert.equal(r.unplaced, 1);
// 칠 수 없는 줄 정보(프렛 음수)는 다시 배치
r = assignStrings([M([{ time: 0, duration: 48, notes: [{ pitch: 45, string: 1 }] }])]);
assert.deepEqual(r.measures[0].beats[0].notes, [{ pitch: 45, string: 5 }]);
// 7음 화음: 6개만 줄에, 1개는 남음 (높은 음부터 배치하므로 가장 낮은 음이 남음)
r = assignStrings([M([{ time: 0, duration: 48, notes: [40, 45, 50, 55, 59, 64, 69].map(p => ({ pitch: p })) }])]);
assert.equal(r.unplaced, 1); assert.equal(r.measures[0].beats[0].notes.filter(n => n.string == null).length, 1);
// 붙임줄 조각은 같은 배치
r = assignStrings([M([{ time: 0, duration: 48, notes: [{ pitch: 60 }, { pitch: 64 }], tieId: 't' }, { time: 48, duration: 48, notes: [{ pitch: 60 }, { pitch: 64 }], tieId: 't' }])]);
assert.deepEqual(r.measures[0].beats[0].notes, r.measures[0].beats[1].notes);
// 원본은 바뀌지 않음
const orig = [M([{ time: 0, duration: 48, notes: [{ pitch: 60 }] }])]; assignStrings(orig); assert.deepEqual(orig[0].beats[0].notes, [{ pitch: 60 }]);
// 저장/불러오기: 악기
assert.equal(serializeScore([], 120).instrument, undefined, 'guitar omitted');
assert.equal(serializeScore([], 120, null, 'piano').instrument, 'piano');
assert.equal(loadScoreData({ version: 3, bpm: 100, measures: [] }).instrument, 'guitar');
assert.equal(loadScoreData({ version: 3, bpm: 100, measures: [], instrument: 'piano' }).instrument, 'piano');
assert.equal(loadScoreData({ version: 3, bpm: 100, measures: [], instrument: 'banjo' }).instrument, 'guitar');
console.log('instrument: all tests passed');
