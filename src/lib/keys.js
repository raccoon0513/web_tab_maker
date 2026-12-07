// 조 (G장조, E단조): 사용자가 정하는 곡의 조와 조바꿈 (REHARM_PLAN.md 2장)
//
// 악보 데이터 (version 4, 고르지 않으면 필드 없음): Measure.key = { tonic, mode }
//   - tonic: 으뜸음 이름 'C', 'F#', 'Bb' ... (아래 목록의 표기)
//   - mode: 'major'(장조) | 'minor'(단조)
//   - 그 마디부터 다음 key가 있는 마디 앞까지가 그 조. 조는 마디 처음에서만 바뀐다.
//   - 앞과 같은 조는 저장하지 않는다 (setKeyAt이 정리). 조가 없는 곳은 "조 없음"
// 박자표처럼 마디 틀에 붙어 있으므로, 음을 지우고 당기거나 복제해도 조는 그 마디에 그대로 남는다.

import { pitchClassOf } from './chords.js';
import { ensureMeasures } from './scoreModel.js';

// 코드 창 조 목록. 검은 건반 으뜸음은 조표가 적은 쪽 표기 (Db장조, C#단조. 조표 6개인 F#장조와 Eb단조는 흔히 쓰는 쪽)
export const MAJOR_TONICS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
export const MINOR_TONICS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];

const MODES = ['major', 'minor'];

export const isValidKey = (k) => !!k && typeof k === 'object'
  && MODES.includes(k.mode) && pitchClassOf(k.tonic) !== null;

// 목록 값 'G:major' <-> { tonic: 'G', mode: 'major' }
export const keyId = (k) => `${k.tonic}:${k.mode}`;
export const parseKeyId = (id) => {
  if (typeof id !== 'string') return null;
  const [tonic, mode] = id.split(':');
  const k = { tonic, mode };
  return isValidKey(k) ? k : null;
};

// 코드 창 목록의 값 (Db장조를 C#로 적어 둔 파일이어도 목록의 Db장조를 가리킴)
export const keyChoiceId = (k) => {
  const list = k.mode === 'minor' ? MINOR_TONICS : MAJOR_TONICS;
  const pc = pitchClassOf(k.tonic);
  return keyId({ tonic: list.find((t) => pitchClassOf(t) === pc) || k.tonic, mode: k.mode });
};

// 'G장조', 'E단조'
export const keyName = (k) => `${k.tonic}${k.mode === 'minor' ? '단조' : '장조'}`;

// 같은 조인지 (C#장조와 Db장조는 같은 높이라 같은 조로 봄)
export const sameKey = (a, b) => {
  if (!a || !b) return !a && !b;
  return a.mode === b.mode && pitchClassOf(a.tonic) === pitchClassOf(b.tonic);
};

// 마디의 key를 정리: 쓸 수 있으면 { tonic, mode }만, 아니면 필드를 뺌
export const withKey = (measure, key) => {
  const out = { ...measure };
  if (isValidKey(key)) out.key = { tonic: key.tonic, mode: key.mode }; else delete out.key;
  return out;
};

// mIndex 마디에서의 조 (그 마디나 그 앞에서 가장 가까운 key). 없으면 null
export const keyAt = (score, mIndex) => {
  for (let i = Math.min(mIndex, score.length - 1); i >= 0; i--) {
    if (isValidKey(score[i].key)) return score[i].key;
  }
  return null;
};

// 조가 바뀌는 마디: [{ mIndex, key }] (악보에 그리는 자리). 앞과 같은 조는 바뀐 것이 아님
export const keyChanges = (score) => {
  const out = [];
  let prev = null;
  score.forEach((m, mIndex) => {
    if (!isValidKey(m.key) || sameKey(prev, m.key)) return;
    out.push({ mIndex, key: m.key });
    prev = m.key;
  });
  return out;
};

// 앞과 같은 조를 지움 (마디 하나만 바꾼 뒤 그 뒤쪽이 앞과 같아진 경우 등)
const dropRepeatedKeys = (score) => {
  let prev = null;
  return score.map((m) => {
    if (!isValidKey(m.key)) return m;
    if (sameKey(prev, m.key)) return withKey(m, null);
    prev = m.key;
    return m;
  });
};

// mIndex 마디부터 조를 바꿈. key가 null이면 "앞과 같음"(그 마디의 조바꿈을 지움). 새 악보를 돌려줌
// 커서가 악보 끝 뒤에 있으면 그 마디까지 늘림 (마지막 박자표)
export const setKeyAt = (score, mIndex, key) => {
  if (mIndex < 0) return score;
  const out = dropRepeatedKeys(ensureMeasures([...score], mIndex).map((m, i) => (i === mIndex ? withKey(m, key) : m)));
  // 조가 하나도 안 바뀌었으면 원래 악보 그대로 (되돌리기에 빈 편집이 쌓이지 않게)
  const unchanged = out.length === score.length && out.every((m, i) => sameKey(m.key, score[i].key));
  return unchanged ? score : out;
};
