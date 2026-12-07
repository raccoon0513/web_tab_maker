// 실행: npm test (tests/README.md 참고)
// 조 (REHARM_PLAN.md 2장): 이름, 같은 조, 마디의 조, 조 바꾸기(앞과 같은 조 정리), 저장 형식(version 4)
import assert from 'node:assert/strict';
import * as K from '../src/lib/keys.js';
import * as M from '../src/lib/scoreModel.js';

const ts = { num: 4, den: 4 };
const bar = (extra = {}) => ({ id: 1, timeSig: ts, beats: [], ...extra });
const G = { tonic: 'G', mode: 'major' };
const D = { tonic: 'D', mode: 'major' };
const Em = { tonic: 'E', mode: 'minor' };

// --- 이름과 값 ---
assert.equal(K.MAJOR_TONICS.length, 12);
assert.equal(K.MINOR_TONICS.length, 12);
assert.equal(K.keyName(G), 'G장조');
assert.equal(K.keyName(Em), 'E단조');
assert.equal(K.keyId(G), 'G:major');
assert.deepEqual(K.parseKeyId('Bb:minor'), { tonic: 'Bb', mode: 'minor' });
assert.equal(K.parseKeyId('H:major'), null);
assert.equal(K.parseKeyId('G:dorian'), null);
assert.equal(K.parseKeyId('same'), null);
assert.equal(K.isValidKey({ tonic: 'F#', mode: 'major' }), true);
assert.equal(K.isValidKey({ tonic: 'F#' }), false);
assert.equal(K.isValidKey(null), false);
// 같은 높이면 같은 조 (C#장조 = Db장조), 장조와 단조는 다름
assert.equal(K.sameKey({ tonic: 'C#', mode: 'major' }, { tonic: 'Db', mode: 'major' }), true);
assert.equal(K.sameKey(G, { tonic: 'G', mode: 'minor' }), false);
assert.equal(K.sameKey(null, undefined), true);
assert.equal(K.sameKey(G, null), false);
// 코드 창 목록 값: 목록에 있는 표기로
assert.equal(K.keyChoiceId({ tonic: 'C#', mode: 'major' }), 'Db:major');
assert.equal(K.keyChoiceId({ tonic: 'Db', mode: 'minor' }), 'C#:minor');
assert.equal(K.keyChoiceId(G), 'G:major');
// 목록 표기는 모두 읽힘
[...K.MAJOR_TONICS.map((t) => `${t}:major`), ...K.MINOR_TONICS.map((t) => `${t}:minor`)]
  .forEach((id) => assert.equal(K.keyId(K.parseKeyId(id)), id));

// --- 마디의 조 ---
const s = [bar({ key: G }), bar(), bar(), bar({ key: Em }), bar()];
assert.deepEqual(K.keyAt(s, 0), G);
assert.deepEqual(K.keyAt(s, 2), G);
assert.deepEqual(K.keyAt(s, 3), Em);
assert.deepEqual(K.keyAt(s, 9), Em, '악보 끝 뒤 = 마지막 조');
assert.equal(K.keyAt([bar(), bar()], 1), null, '조 없음');
assert.deepEqual(K.keyChanges(s), [{ mIndex: 0, key: G }, { mIndex: 3, key: Em }]);
// 앞과 같은 조는 바뀐 것이 아님 (손으로 고친 파일)
assert.deepEqual(K.keyChanges([bar({ key: G }), bar({ key: { tonic: 'G', mode: 'major' } }), bar({ key: D })]),
  [{ mIndex: 0, key: G }, { mIndex: 2, key: D }]);

// --- 조 바꾸기 ---
const base = [bar(), bar(), bar(), bar(), bar(), bar()];
let t = K.setKeyAt(base, 0, G);
assert.notEqual(t, base, '새 악보');
assert.equal(base[0].key, undefined, '원본은 그대로');
assert.deepEqual(t[0].key, G);
t = K.setKeyAt(t, 4, D);
assert.deepEqual(K.keyChanges(t).map((k) => [k.mIndex, K.keyName(k.key)]), [[0, 'G장조'], [4, 'D장조']]);
// 같은 조를 또 고르면 악보 그대로 (되돌리기에 빈 편집이 쌓이지 않게)
assert.equal(K.setKeyAt(t, 4, D), t);
assert.equal(K.setKeyAt(t, 2, G), t, '앞과 같은 조');
assert.equal(K.setKeyAt(t, 2, null), t, '앞과 같음인 마디에 앞과 같음');
// 1마디를 D장조로 바꾸면 5마디의 D장조는 앞과 같아져서 지움
const t2 = K.setKeyAt(t, 0, D);
assert.deepEqual(K.keyChanges(t2).map((k) => k.mIndex), [0]);
assert.equal(t2[4].key, undefined);
// 앞과 같음(null) = 그 마디의 조바꿈을 지움
const t3 = K.setKeyAt(t, 4, null);
assert.deepEqual(K.keyChanges(t3).map((k) => k.mIndex), [0]);
assert.equal(t3[4].key, undefined);
// 1마디를 조 없음으로
assert.deepEqual(K.keyChanges(K.setKeyAt(t, 0, null)).map((k) => k.mIndex), [4]);
// 마디 안의 음·코드는 그대로
const withNotes = [bar({ beats: [{ time: 0, duration: 48, notes: [{ pitch: 60 }] }], chords: [{ time: 0, root: 'C', quality: 'maj' }] })];
const kn = K.setKeyAt(withNotes, 0, Em);
assert.deepEqual(kn[0].beats, withNotes[0].beats);
assert.deepEqual(kn[0].chords, withNotes[0].chords);
// 커서가 악보 끝 뒤에 있으면 그 마디까지 늘림 (마지막 박자표)
const waltz = [{ id: 1, timeSig: { num: 3, den: 4 }, beats: [] }];
const ext = K.setKeyAt(waltz, 2, Em);
assert.equal(ext.length, 3);
assert.deepEqual(ext[2].timeSig, { num: 3, den: 4 });
assert.deepEqual(ext[2].key, Em);
assert.equal(waltz.length, 1, '원본은 그대로');
assert.equal(K.setKeyAt(waltz, -1, Em), waltz);
// 못 쓰는 조는 조 없음과 같음
assert.equal(K.setKeyAt(base, 0, { tonic: 'H', mode: 'major' }), base);

// --- 저장 형식 (version 4, 필드 하나 더) ---
const loaded = M.loadScoreData({ version: 4, bpm: 100, measures: [
  bar({ key: { tonic: 'G', mode: 'major', extra: 1 } }), bar(), bar({ key: { tonic: 'X', mode: 'major' } }), bar({ key: 'G' }), bar({ key: Em }),
] });
assert.deepEqual(loaded.measures[0].key, G, '필요한 것만 남김');
assert.equal('key' in loaded.measures[2], false, '못 쓰는 조는 버림');
assert.equal('key' in loaded.measures[3], false);
assert.deepEqual(loaded.measures[4].key, Em);
assert.equal('key' in loaded.measures[1], false, '조가 없는 마디에는 필드 없음');
// 저장 → 다시 읽기
const saved = JSON.parse(JSON.stringify(M.serializeScore(loaded.measures, 100)));
assert.equal(saved.version, 4);
const again = M.loadScoreData(saved);
assert.deepEqual(K.keyChanges(again.measures), [{ mIndex: 0, key: G }, { mIndex: 4, key: Em }]);
// 조가 없는 예전 파일은 그대로
const old = M.loadScoreData({ version: 3, bpm: 100, measures: [{ id: 1, timeSig: ts, beats: [] }] });
assert.equal('key' in old.measures[0], false);

console.log('keys ok');
