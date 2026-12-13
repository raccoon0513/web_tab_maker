// 실행: npm test (tests/README.md 참고)
// 리하모니 3단계 (REHARM_PLAN.md 6장, 13장): 반주 마디 표시(쓴 패턴 + 반주 음 지문), 코드가 바뀐 마디 찾기,
// 손대지 않은 반주만 같은 패턴으로 다시 만들기, 알림, 불러오기
import assert from 'node:assert/strict';
import * as A from '../src/lib/accompany.js';
import * as R from '../src/lib/reharm.js';
import { loadScoreData, serializeScore } from '../src/lib/scoreModel.js';

const ts44 = { num: 4, den: 4 };
const measure = (chords, beats = []) => ({ id: 1, timeSig: ts44, chords, beats });
const ch = (time, root, quality = 'maj') => ({ time, root, quality });
// 마디의 반주 음 음이름(pc) 모음
const accPcs = (sc, mi) => [...new Set(sc[mi].beats.flatMap((b) => b.notes.filter((n) => n.acc).map((n) => n.pitch % 12)))].sort((x, y) => x - y);
const accNotes = (sc, mi) => sc[mi].beats.flatMap((b) => b.notes.filter((n) => n.acc).map((n) => `${b.time}:${n.pitch}`));
// C | F | G | C, 1마디에 멜로디 E5 온음표
const song = () => [
  measure([ch(0, 'C')], [{ time: 0, duration: 192, notes: [{ pitch: 76 }] }]),
  measure([ch(0, 'F')]),
  measure([ch(0, 'G')]),
  measure([ch(0, 'C')]),
];
const pick = (sc, mIndex, method, unit = 'half') => R.reharmCandidates(sc, { mIndex, time: 0, unit }).find((c) => c.method === method);

// --- 마디 표시: 만들면 붙고, 지우면 빠짐 ---
{
  const made = A.accompany(song(), { pattern: 'block' }).score;
  made.forEach((m, mi) => {
    assert.equal(m.accomp.pattern, 'block', `${mi + 1}마디 패턴`);
    assert.equal(m.accomp.sig, A.accompSig(m), `${mi + 1}마디 지문 = 지금 반주 음`);
    assert.match(m.accomp.sig, /^[0-9a-f]{8}$/);
  });
  assert.equal(new Set(made.map((m) => m.accomp.sig)).size, 4, '마디마다 다른 지문');
  // 자동이면 실제로 쓴 패턴이 적힘
  const auto = A.accompany(song(), { bpm: 100 });
  auto.score.forEach((m, mi) => assert.equal(m.accomp.pattern, auto.groups.find((g) => g.fromMeasure <= mi && mi <= g.toMeasure).pattern));
  assert.ok(auto.score.every((m) => m.accomp.pattern !== A.AUTO_PATTERN));
  // 구간이 마디를 다 덮지 않으면 그 마디는 표시 없음 (일부만 다시 만든 마디는 다시 만들 패턴을 모름)
  const part = A.accompany(made, { pattern: 'beats', start: 0, end: 288 }).score;
  assert.equal(part[0].accomp.pattern, 'beats');
  assert.equal(part[1].accomp, undefined, '2마디는 반만 덮음');
  assert.deepEqual(part[2].accomp, made[2].accomp, '구간 밖은 그대로');
  // 지우기: 걸친 마디의 표시도 지움
  const cleared = A.clearAccompaniment(made, { start: 192, end: 384 }).score;
  assert.deepEqual(cleared.map((m) => !!m.accomp), [true, false, true, true]);
  assert.deepEqual(A.clearAccompaniment(made).score, song(), '모두 지우면 반주를 넣기 전 악보');
  // 옆 마디를 따로 만들어도(둘레 비트 길이를 다시 맞춰도) 앞 마디 지문은 그대로
  const two = A.accompany(A.accompany(song(), { pattern: 'alberti', start: 0, end: 384 }).score, { pattern: 'bassChord', start: 384, end: 768 }).score;
  two.forEach((m, mi) => assert.equal(m.accomp.sig, A.accompSig(m), `따로 만든 뒤 ${mi + 1}마디`));
}

// --- 저장·불러오기: 표시가 남고, 이상한 값은 버림 ---
{
  const made = A.accompany(song(), { pattern: 'block' }).score;
  const back = loadScoreData(JSON.parse(JSON.stringify(serializeScore(made, 100, null, 'piano'))));
  assert.deepEqual(back.measures.map((m) => m.accomp), made.map((m) => m.accomp));
  const bad = loadScoreData({ version: 4, bpm: 100, measures: [{ ...made[0], accomp: { pattern: 3 } }, { ...made[1], accomp: 'x' }] });
  assert.deepEqual(bad.measures.map((m) => 'accomp' in m), [false, false]);
}

// --- 코드가 바뀐 마디 ---
{
  const s = song();
  assert.deepEqual(A.changedChordMeasures(s, s), [], '그대로');
  assert.deepEqual(A.changedChordMeasures(s, R.applyReharm(s, pick(s, 1, 'tension'))), [1], 'F → FM7');
  // C7 → F: C7은 1마디 뒤 반 (앞 코드 C 자리)
  const sec = pick(s, 1, 'secondary');
  assert.equal(sec.text, 'C7 → F');
  assert.deepEqual(A.changedChordMeasures(s, R.applyReharm(s, sec)), [0]);
  // 경과 dim: F → F#dim7 → G (2마디 뒤 반)
  assert.deepEqual(A.changedChordMeasures(s, R.applyReharm(s, pick(s, 1, 'passingDim'))), [1]);
  // 기호가 지워져 앞 코드가 길어져도 바뀐 것
  const gone = s.map((m, mi) => (mi === 2 ? { ...m, chords: [] } : m));
  assert.deepEqual(A.changedChordMeasures(s, gone), [2]);
}

// --- 손대지 않은 반주는 새 코드로 다시 만듦 ---
{
  const made = A.accompany(song(), { pattern: 'block' }).score;
  const after = R.applyReharm(made, pick(made, 1, 'tension'));   // F → FM7
  const f = A.followAccompaniment(made, after, { instrument: 'piano' });
  assert.deepEqual([f.remade, f.edited, f.unknown], [1, 0, 0]);
  assert.deepEqual(accPcs(made, 1), [0, 5, 9], 'F 반주');
  assert.deepEqual(accPcs(f.score, 1), [0, 4, 5, 9], 'FM7 반주 (E가 생김)');
  [0, 2, 3].forEach((mi) => assert.deepEqual(f.score[mi], after[mi], `${mi + 1}마디 그대로`));
  assert.equal(f.score[1].accomp.pattern, 'block', '같은 패턴');
  assert.equal(f.score[1].accomp.sig, A.accompSig(f.score[1]), '새 지문');
  assert.deepEqual(f.score.map((m) => m.chords), after.map((m) => m.chords), '코드는 리하모니 그대로');
  // 멜로디는 그대로: 세컨더리 C7은 1마디(멜로디 있음) 뒤 반에 들어감
  const sec = R.applyReharm(made, pick(made, 1, 'secondary'));
  const g = A.followAccompaniment(made, sec, { instrument: 'piano' });
  assert.equal(g.remade, 1);
  assert.ok(accNotes(g.score, 0).some((t) => t.startsWith('96:')), 'C7 자리에 반주');
  assert.ok(accPcs(g.score, 0).includes(10), 'C7의 Bb');
  assert.deepEqual(A.melodyNotes(g.score), A.melodyNotes(made));
  // 코드가 그대로면 아무것도 안 함
  const same = A.followAccompaniment(made, made);
  assert.equal(same.score, made);
  assert.deepEqual([same.remade, same.edited, same.unknown], [0, 0, 0]);
}

// --- 손으로 고친 반주, 표시 없는 반주는 그대로 ---
{
  const made = A.accompany(song(), { pattern: 'beats' }).score;
  // 2마디 반주 음 하나를 반음 올림 (손으로 고침)
  const edited = made.map((m, mi) => (mi !== 1 ? m : {
    ...m,
    beats: m.beats.map((b, bi) => (bi !== 0 ? b : { ...b, notes: b.notes.map((n, ni) => (ni === 0 ? { ...n, pitch: n.pitch + 1 } : n)) })),
  }));
  const after = R.applyReharm(edited, pick(edited, 1, 'tension'));
  const f = A.followAccompaniment(edited, after, { instrument: 'piano' });
  assert.deepEqual([f.remade, f.edited, f.unknown], [0, 1, 0]);
  assert.deepEqual(f.score[1].beats, edited[1].beats, '고친 마디 반주 그대로');
  // 반주 음 하나를 지워도 손으로 고친 것
  const fewer = made.map((m, mi) => (mi !== 1 ? m : { ...m, beats: m.beats.slice(1) }));
  assert.equal(A.followAccompaniment(fewer, R.applyReharm(fewer, pick(fewer, 1, 'tension'))).edited, 1);
  // 멜로디만 고치면 지문은 그대로 → 따라 바뀌고, 새 멜로디를 피함
  const sung = made.map((m, mi) => (mi !== 1 ? m : { ...m, beats: m.beats.map((b) => (b.time === 0 ? { ...b, notes: [...b.notes, { pitch: 77 }] } : b)) }));
  const fs = A.followAccompaniment(sung, R.applyReharm(sung, pick(sung, 1, 'tension')));
  assert.equal(fs.remade, 1);
  assert.ok(fs.score[1].beats[0].notes.some((n) => n.pitch === 77 && !n.acc), '멜로디 음 남음');
  // 표시가 없는 반주 (이 기능 전에 만든 것)
  const old = made.map((m) => { const c = { ...m }; delete c.accomp; return c; });
  const u = A.followAccompaniment(old, R.applyReharm(old, pick(old, 1, 'tension')));
  assert.deepEqual([u.remade, u.edited, u.unknown], [0, 0, 1]);
  // 반주가 없는 곡은 아무 일 없음
  const bare = song();
  assert.deepEqual(A.followAccompaniment(bare, R.applyReharm(bare, pick(bare, 1, 'tension'))).unknown, 0);
  // 피아노 패턴으로 만든 반주를 기타 악보에서: 패턴이 맞지 않아 그대로
  assert.equal(A.followAccompaniment(made, R.applyReharm(made, pick(made, 1, 'tension')), { instrument: 'guitar' }).unknown, 1);
}

// --- 구간 리하모니: 여러 마디를 한 번에, 이웃한 같은 패턴은 이어서 ---
{
  const made = A.accompany(song(), { pattern: 'block' }).score;
  const opt = R.rangeReharmOptions(made, { start: 0, end: 768, unit: 'half' }).find((o) => o.method === 'tension');
  assert.equal(opt.count, 4);
  const f = A.followAccompaniment(made, opt.score, { instrument: 'piano' });
  assert.deepEqual([f.remade, f.edited, f.unknown], [4, 0, 0]);
  assert.equal(opt.text, 'CM7 → FM7 → GM7 → CM7', '조가 없어서 G도 M7');
  assert.deepEqual(accPcs(f.score, 2), [2, 6, 7, 11], 'GM7 반주');
  f.score.forEach((m, mi) => assert.equal(m.accomp.sig, A.accompSig(m), `${mi + 1}마디 새 지문`));
  // 마디마다 패턴이 다르면 패턴마다 따로
  const mixed = A.accompany(A.accompany(song(), { pattern: 'block', start: 0, end: 384 }).score, { pattern: 'beats', start: 384, end: 768 }).score;
  const o2 = R.rangeReharmOptions(mixed, { start: 0, end: 768, unit: 'half' }).find((o) => o.method === 'tension');
  const f2 = A.followAccompaniment(mixed, o2.score);
  assert.equal(f2.remade, 4);
  assert.deepEqual(f2.score.map((m) => m.accomp.pattern), ['block', 'block', 'beats', 'beats']);
  assert.equal(f2.score[3].beats.filter((b) => b.notes.some((n) => n.acc)).length, 4, '4마디는 박마다');
  // 기타 반주도 같은 방법
  const gtr = A.accompany(song(), { pattern: 'strum', instrument: 'guitar' }).score;
  assert.ok(gtr[1].beats.some((b) => b.notes.some((n) => n.acc && n.string)));
  const gf = A.followAccompaniment(gtr, R.applyReharm(gtr, pick(gtr, 1, 'tension')), { instrument: 'guitar' });
  assert.equal(gf.remade, 1);
  assert.equal(gf.score[1].accomp.pattern, 'strum');
  assert.ok(accPcs(gf.score, 1).includes(4), 'FM7의 E');
}

// --- 알림 ---
{
  assert.equal(A.followSummary({ remade: 0, edited: 0, unknown: 0 }), '');
  assert.equal(A.followSummary({ remade: 2, edited: 0, unknown: 0 }), ' 반주 2마디도 새 코드로 다시 만들었습니다.');
  assert.equal(A.followSummary({ remade: 0, edited: 1, unknown: 0 }), ' 반주 1마디는 그대로 두었습니다 (손으로 고친 반주).');
  assert.equal(A.followSummary({ remade: 0, edited: 0, unknown: 3 }), ' 반주 3마디는 그대로 두었습니다 (예전에 만든 반주).');
  assert.equal(A.followSummary({ remade: 3, edited: 1, unknown: 1 }),
    ' 반주는 3마디를 새 코드로 다시 만들고, 2마디는 그대로 두었습니다 (손으로 고쳤거나 예전에 만든 반주).');
}

console.log('reharm follow tests passed');
