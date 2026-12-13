// 리하모니제이션 계산 (REHARM_PLAN.md 3~5장): 고른 코드 하나에 대해 "바꿔 볼 코드" 후보 목록을 만든다
//
// 말 (기획 1장)
//   X = 고른 코드 기호 (길이는 다음 기호 또는 곡 끝까지), P = X 앞 기호, N = X 뒤 기호
//   칸 = 코드 창 퀀타이즈 단위 (마디 / 반 마디 / 박 / 반 박). 끼워 넣는 코드 하나의 길이
//
// 후보 하나 = { method, methodName, placements: [{ abs, chord }], seq: [{ name, isNew, chord }], text, fit }
//   - placements: 악보에 놓을 코드 (절대 tick). 같은 자리의 기호는 바뀌고, 다른 자리 기호는 그대로
//     바꾸기 = X 자리에 새 코드, 앞에 끼우기 = X 앞 칸 k개 (P는 그만큼 짧아지고, 같은 길이면 P 자리가 바뀜),
//     뒤에 끼우기 = X 끝의 칸 하나
//   - seq: 목록에 보일 진행 (새 코드는 isNew), text = 'Dm7 → G7 → C'
//   - fit: 멜로디와 맞는 정도 (클수록 잘 맞음, 멜로디가 없으면 0)
//   - replacesPrev: 앞에 끼우는 코드가 P를 다 차지함 (P가 없어짐)
// 적용은 applyReharm (되돌리기·소리·고른 기호는 화면 단계에서)
//
// 구간 리하모니 (REHARM_PLAN.md 12장): rangeReharmOptions = 구간의 코드마다 한 방법을 앞에서부터 적용한 결과를 방법마다 (RANGE_METHODS)

import { buildMeasureStarts, fromAbs, timeSigAt, beatUnitTicks } from './scoreModel.js';
import {
  NC, qualityOf, chordName, pitchClassOf, defaultNoteName, transposeName,
  flattenChords, layoutChords, chordUnitTicks,
} from './chords.js';
import { keyAt } from './keys.js';

const mod12 = (n) => ((n % 12) + 12) % 12;

// 방법 (기획 3장 표 순서 = 목록 순서)
export const REHARM_METHODS = [
  { id: 'tension', name: '텐션' },
  { id: 'substitute', name: '대리' },
  { id: 'borrow', name: '차용' },
  { id: 'secondary', name: '세컨더리 도미넌트' },
  { id: 'toDominant', name: '도미넌트로' },
  { id: 'iiV', name: 'ii–V' },
  { id: 'tritone', name: '트라이톤' },
  { id: 'passingDim', name: '경과 dim' },
];
const METHOD_NAME = Object.fromEntries(REHARM_METHODS.map((m) => [m.id, m.name]));
const METHOD_ORDER = Object.fromEntries(REHARM_METHODS.map((m, i) => [m.id, i]));

// --- 코드 종류의 계열 ---

const FAMILY = {
  maj: 'major', 6: 'major', add9: 'major', 69: 'major', M7: 'major', M9: 'major',
  m: 'minor', m6: 'minor', madd9: 'minor', m7: 'minor', m9: 'minor', m11: 'minor', mM7: 'minor',
  7: 'dominant', 9: 'dominant', 13: 'dominant', '7b9': 'dominant', '7s9': 'dominant', '7b5': 'dominant', '7s5': 'dominant', 11: 'dominant',
  sus4: 'sus4', '7sus4': 'sus4', sus2: 'sus2',
  m7b5: 'halfdim', dim: 'dim', dim7: 'dim7', aug: 'aug',
};
export const familyOf = (quality) => FAMILY[quality] || null;

// --- 조 안의 자리 (도수) ---

const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const LETTER_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

// 자리 하나: id(로마 숫자), step(조의 몇 번째 글자, 0부터), semis(으뜸음에서 반음), triad·seventh(그 자리의 3화음·7화음 종류),
//   family(계열), func(구실: T 으뜸, SD 버금딸림, D 딸림. 대리에 씀)
const deg = (id, step, semis, triad, seventh, family, func) => ({ id, step, semis, triad, seventh, family, func });
const MAJOR_DEGREES = [
  deg('I', 0, 0, 'maj', 'M7', 'major', 'T'),
  deg('ii', 1, 2, 'm', 'm7', 'minor', 'SD'),
  deg('iii', 2, 4, 'm', 'm7', 'minor', 'T'),
  deg('IV', 3, 5, 'maj', 'M7', 'major', 'SD'),
  deg('V', 4, 7, 'maj', '7', 'dominant', 'D'),
  deg('vi', 5, 9, 'm', 'm7', 'minor', 'T'),
  deg('vii', 6, 11, 'dim', 'm7b5', 'halfdim', 'D'),
];
// 단조: 자연단음계 + 화성단음계의 V, vii°7 (v, bVII은 대리에 쓰지 않음)
const MINOR_DEGREES = [
  deg('i', 0, 0, 'm', 'm7', 'minor', 'T'),
  deg('ii', 1, 2, 'dim', 'm7b5', 'halfdim', 'SD'),
  deg('III', 2, 3, 'maj', 'M7', 'major', 'T'),
  deg('iv', 3, 5, 'm', 'm7', 'minor', 'SD'),
  deg('V', 4, 7, 'maj', '7', 'dominant', 'D'),
  deg('v', 4, 7, 'm', 'm7', 'minor', null),
  deg('VI', 5, 8, 'maj', 'M7', 'major', 'SD'),
  deg('VII', 6, 10, 'maj', '7', 'dominant', null),
  deg('vii', 6, 11, 'dim', 'dim7', 'dim7', 'D'),
];
// 대리: 같은 구실 안에서 이 순서로 (C장조 C → Am7, Em7)
const FUNCTION_ORDER = {
  major: { T: ['I', 'vi', 'iii'], SD: ['IV', 'ii'], D: ['V', 'vii'] },
  minor: { T: ['i', 'III'], SD: ['iv', 'ii', 'VI'], D: ['V', 'vii'] },
};
// 조의 음 (텐션 후보가 조 밖 음을 만들지 않게). 단조는 자연단음계 + 올린 6·7음 (가락단음계·화성단음계)
const SCALE = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 9, 10, 11] };

const degreesOf = (key) => (key.mode === 'minor' ? MINOR_DEGREES : MAJOR_DEGREES);

// 조의 글자에 맞춘 음이름 (C장조 bVI = Ab, E장조 iii = G#). 겹올림·겹내림이 되면 기본 이름
const nameInKey = (key, step, semis) => {
  const letter = LETTERS[(LETTERS.indexOf(key.tonic[0]) + step) % 7];
  const pc = mod12(pitchClassOf(key.tonic) + semis);
  const diff = mod12(pc - LETTER_PC[letter] + 6) - 6;
  if (diff === 0) return letter;
  if (diff === 1) return `${letter}#`;
  if (diff === -1) return `${letter}b`;
  return defaultNoteName(pc);
};

// 코드의 계열이 그 자리와 맞는지 (V 자리는 3화음 G도, vii 자리는 dim 3화음도)
const fitsDegree = (chord, d) => {
  const fam = familyOf(chord.quality);
  switch (d.family) {
    case 'major': return fam === 'major';
    case 'minor': return fam === 'minor';
    case 'dominant': return fam === 'dominant' || fam === 'sus4' || chord.quality === 'maj' || chord.quality === 'add9';
    case 'halfdim': return fam === 'halfdim' || fam === 'dim';
    case 'dim7': return fam === 'dim7' || fam === 'dim' || fam === 'halfdim';
    default: return false;
  }
};

// 조 안에서 코드의 자리 (없으면 null). 근음이 그 자리이고 계열이 맞아야 함
export const degreeOf = (key, chord) => {
  if (!key || !chord || chord.quality === NC) return null;
  const offset = mod12(pitchClassOf(chord.root) - pitchClassOf(key.tonic));
  return degreesOf(key).find((d) => d.semis === offset && fitsDegree(chord, d)) || null;
};

const chordPcs = (chord) => {
  const q = qualityOf(chord.quality);
  if (!q || chord.quality === NC) return [];
  const root = pitchClassOf(chord.root);
  return q.intervals.map((iv) => mod12(root + iv));
};
const inScale = (key, chord) => {
  const tonic = pitchClassOf(key.tonic);
  const scale = SCALE[key.mode];
  return chordPcs(chord).every((pc) => scale.includes(mod12(pc - tonic)));
};

// --- 멜로디 음 분류 (기획 5장) ---

// 계열마다 쓸 수 있는 텐션 (근음에서 반음 수). 구성음도 텐션도 아니면 피할 음
const TENSIONS = {
  major: [2, 6, 9, 11],            // 9, #11, 13, (3화음 위의) 7
  minor: [2, 5],                   // 9, 11 (7도가 없는 3화음이면 b7도)
  dominant: [1, 2, 3, 6, 8, 9],    // b9, 9, #9, #11, b13, 13 (11만 피할 음)
  sus4: [2, 9],                    // 3도가 피할 음
  sus2: [5, 9],
  halfdim: [2, 5, 8],              // 9, 11, b13 (b9는 피할 음)
  dim: [2, 5, 8],
  dim7: [2, 5, 8, 11],             // 구성음 각각의 온음 위
  aug: [2, 6],
};

// 멜로디 음(pc) 하나가 코드에 대해: 'chord' 구성음 / 'tension' 쓸 수 있는 텐션 / 'avoid' 피할 음
export const classifyNote = (chord, pc) => {
  const pcs = chordPcs(chord);
  if (pcs.length === 0) return 'tension';
  const root = pitchClassOf(chord.root);
  const iv = mod12(pc - root);
  if (pcs.includes(mod12(pc))) return 'chord';
  const fam = familyOf(chord.quality);
  const list = [...(TENSIONS[fam] || [])];
  // 7도·6도가 없는 코드 위의 b7은 색깔 음 (Am 위의 G, sus4 위의 b7, dim 위의 b7). Am6 위의 G는 6도와 반음으로 부딪혀 피할 음
  const hasSixOrSeven = pcs.some((p) => [9, 10, 11].includes(mod12(p - root)));
  if (!hasSixOrSeven && ['minor', 'sus4', 'sus2', 'dim', 'aug'].includes(fam)) list.push(10);
  return list.includes(iv) ? 'tension' : 'avoid';
};

// 악보의 멜로디 음 = 반주(acc)·구성음(ct)·뮤트가 아닌 음. 붙임줄은 한 음으로 합침
//   [{ start, end, pitch, weak }] (weak = 박 위에서 시작하지 않음)
export const melodyOf = (score) => {
  const starts = buildMeasureStarts(score);
  const notes = [];
  const tied = new Map();
  score.forEach((m, mi) => {
    const beat = beatOfMeasure(score, mi);
    m.beats.forEach((b) => {
      const abs = starts[mi] + b.time;
      b.notes.forEach((n) => {
        if (n.mute || n.acc || n.ct || typeof n.pitch !== 'number') return;
        const end = abs + (n.sustain || b.duration);
        const tieKey = b.tieId ? `${b.tieId}:${n.pitch}` : null;
        const prev = tieKey && tied.get(tieKey);
        if (prev && prev.end === abs) { prev.end = Math.max(prev.end, end); return; }
        const note = { start: abs, end, pitch: n.pitch, weak: b.time % beat !== 0 };
        notes.push(note);
        if (tieKey) tied.set(tieKey, note);
      });
    });
  });
  return notes;
};

// 한 박의 길이 (6/8·9/8·12/8은 점4분)
const beatOfMeasure = (score, mi) => {
  const ts = timeSigAt(score, mi);
  return ts.den === 8 && ts.num % 3 === 0 ? beatUnitTicks(ts) * 3 : beatUnitTicks(ts);
};

// 새 코드 하나가 [s, e) 동안 멜로디와 맞는지
//   { ok, fit }: 피할 음이 한 박 이상 울리거나 피할 음 무게가 길이의 1/4을 넘으면 ok = false
//   무게 = 울리는 시간, 반 박보다 짧고 박 위가 아닌 음(경과음)은 반
export const checkMelody = (chord, notes, s, e, beat) => {
  const len = e - s;
  let chordW = 0;
  let tensionW = 0;
  let avoidW = 0;
  let longAvoid = false;
  notes.forEach((n) => {
    const overlap = Math.min(n.end, e) - Math.max(n.start, s);
    if (overlap <= 0) return;
    const w = (n.end - n.start < beat / 2 && n.weak) ? overlap / 2 : overlap;
    const kind = classifyNote(chord, n.pitch);
    if (kind === 'chord') chordW += w;
    else if (kind === 'tension') tensionW += w;
    else {
      avoidW += w;
      if (overlap >= beat) longAvoid = true;
    }
  });
  return { ok: !longAvoid && avoidW <= len / 4, fit: len > 0 ? (chordW + tensionW / 2 - avoidW) / len : 0 };
};

// --- 방법별 후보 (기획 3장) ---

const make = (chord, quality, extra = {}) => ({ root: chord.root, quality, ...extra });
const withRoot = (root, quality) => ({ root, quality });
// 트라이톤 대리 근음은 b 쪽 표기 (G7 → Db7)
const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const flatName = (pc) => FLAT_NAMES[mod12(pc)];

// 조가 없거나 조 밖의 코드일 때 텐션 (종류만 보고)
const TENSION_BY_QUALITY = {
  maj: ['M7', '6', 'add9'], m: ['m7', 'm9'], 7: ['9', '13'], M7: ['M9'], m7: ['m9', 'm11'],
  dim: ['m7b5', 'dim7'], sus4: ['7sus4'], 6: ['69'], madd9: ['m9'],
};
// 조 안 3화음의 텐션 (자리마다)
const TENSION_BY_DEGREE = {
  major: { I: ['M7', '6', 'add9'], ii: ['m7', 'm9'], iii: ['m7'], IV: ['M7', '6', 'add9'], V: ['7', '9', '13'], vi: ['m7', 'm9'], vii: ['m7b5'] },
  minor: { i: ['m7', 'm9', 'm6'], ii: ['m7b5'], III: ['M7', 'add9'], iv: ['m7', 'm9', 'm6'], V: ['7', '7b9'], v: ['m7'], VI: ['M7', 'add9'], VII: ['7', '9'], vii: ['dim7'] },
};
const TRIADS = ['maj', 'm', 'dim'];

const tensionChords = (x, key, d) => {
  let list;
  if (key && d && TRIADS.includes(x.quality)) list = TENSION_BY_DEGREE[key.mode][d.id] || [];
  else list = TENSION_BY_QUALITY[x.quality] || [];
  const extra = x.bass ? { bass: x.bass } : {};
  return list
    .filter((q) => q !== x.quality)
    .map((q) => make(x, q, extra))
    .filter((c) => !(key && d) || inScale(key, c));
};

const substituteChords = (key, d) => {
  if (!key || !d || !d.func) return [];
  return FUNCTION_ORDER[key.mode][d.func]
    .filter((id) => id !== d.id)
    .map((id) => degreesOf(key).find((e) => e.id === id))
    .map((e) => withRoot(nameInKey(key, e.step, e.semis), e.seventh));
};

// 같은 으뜸음 단조에서 빌림 (장조만): IV → iv, iv6 / vi → bVI, bVIM7 / V → bVII7 / ii → iiø7 / iii → bIIIM7
const borrowChords = (key, d) => {
  if (!key || key.mode !== 'major' || !d) return [];
  const at = (step, semis, quality) => withRoot(nameInKey(key, step, semis), quality);
  switch (d.id) {
    case 'IV': return [at(3, 5, 'm'), at(3, 5, 'm6')];
    case 'vi': return [at(5, 8, 'maj'), at(5, 8, 'M7')];
    case 'V': return [at(6, 10, '7')];
    case 'ii': return [at(1, 2, 'm7b5')];
    case 'iii': return [at(2, 3, 'M7')];
    default: return [];
  }
};

const NO_TARGET = ['halfdim', 'dim', 'dim7', 'aug'];  // 이 코드 앞에는 도미넌트를 끼우지 않음

// --- 후보 만들기 ---

// 고른 코드의 자리와 앞뒤: { items, i, x, p, n, xStart, xEnd }
const contextAt = (score, abs) => {
  const items = flattenChords(score);
  const i = items.findIndex((it) => it.abs === abs);
  if (i < 0) return null;
  const songEnd = buildMeasureStarts(score).at(-1);
  return {
    items,
    i,
    x: items[i].chord,
    p: i > 0 ? items[i - 1] : null,
    n: i + 1 < items.length ? items[i + 1] : null,
    xStart: abs,
    xEnd: i + 1 < items.length ? items[i + 1].abs : songEnd,
  };
};

const unitAt = (score, abs, unit) => chordUnitTicks(timeSigAt(score, fromAbs(score, abs).mIndex), unit);

// 고른 코드(mIndex, time)의 후보 목록. unit = 칸 ('measure' | 'half' | 'beat' | 'halfbeat')
//   조는 고른 코드가 있는 마디의 조 (keyAt). 조가 없으면 조가 필요 없는 방법만
//   melody: 미리 읽은 멜로디 (melodyOf, 코드만 바꾸는 동안은 같아서 구간 리하모니가 한 번만 읽음)
export const reharmCandidates = (score, { mIndex, time, unit = 'measure', melody: melodyIn = null }) => {
  const starts = buildMeasureStarts(score);
  if (mIndex >= score.length) return [];
  const ctx = contextAt(score, starts[mIndex] + time);
  if (!ctx || ctx.x.quality === NC || !qualityOf(ctx.x.quality)) return [];
  const { x, p, n, xStart, xEnd } = ctx;
  const key = keyAt(score, mIndex);
  const d = degreeOf(key, x);
  const xFam = familyOf(x.quality);
  const nOk = n && n.chord.quality !== NC && qualityOf(n.chord.quality);
  const raw = [];

  // 바꾸기: X 자리에 새 코드
  const replace = (method, chord, tail = []) => raw.push({ method, placements: [{ abs: xStart, chord }], seq: [{ chord, isNew: true }, ...tail] });
  // 앞에 끼우기: X 앞 칸 k개 (P에서 가져옴). P가 없거나 칸이 모자라면 없음
  const before = (method, chords) => {
    if (!p) return;
    const step = unitAt(score, xStart - 1, unit);
    const from = xStart - chords.length * step;
    if (from < p.abs) return;
    raw.push({
      method,
      placements: chords.map((chord, k) => ({ abs: from + k * step, chord })),
      seq: [...chords.map((chord) => ({ chord, isNew: true })), { chord: x, isNew: false }],
      replacesPrev: from === p.abs,
    });
  };

  tensionChords(x, key, d).forEach((c) => replace('tension', c));
  substituteChords(key, d).forEach((c) => replace('substitute', c));
  borrowChords(key, d).forEach((c) => replace('borrow', c));
  if (!NO_TARGET.includes(xFam)) before('secondary', [withRoot(transposeName(x.root, 7), '7')]);
  if (nOk && !['dominant', 'halfdim', 'dim', 'dim7', 'aug'].includes(xFam)
      && mod12(pitchClassOf(x.root) - pitchClassOf(n.chord.root)) === 7) {
    replace('toDominant', make(x, '7'), [{ chord: n.chord, isNew: false }]);
  }
  if (!NO_TARGET.includes(xFam)) {
    const ii = withRoot(transposeName(x.root, 2), xFam === 'minor' ? 'm7b5' : 'm7');
    before('iiV', [ii, withRoot(transposeName(x.root, 7), '7')]);
  }
  if (xFam === 'dominant') replace('tritone', withRoot(flatName(pitchClassOf(x.root) + 6), '7'));
  else if (!NO_TARGET.includes(xFam)) before('tritone', [withRoot(flatName(pitchClassOf(x.root) + 1), '7')]);
  if (nOk) {
    const gap = mod12(pitchClassOf(n.chord.root) - pitchClassOf(x.root));
    const step = unitAt(score, xEnd - 1, unit);
    if ((gap === 2 || gap === 10) && xEnd - xStart > step) {
      const dim = withRoot(transposeName(x.root, gap === 2 ? 1 : -1), 'dim7');
      raw.push({
        method: 'passingDim',
        placements: [{ abs: xEnd - step, chord: dim }],
        seq: [{ chord: x, isNew: false }, { chord: dim, isNew: true }, { chord: n.chord, isNew: false }],
      });
    }
  }

  // 바뀌는 것이 없는 후보(그 자리에서 이미 울리는 코드와 같음: 앞이 G7인데 G7을 끼우기)는 빼고, 같은 결과는 앞 방법 하나만
  const soundingAt = (abs) => {
    let name = null;
    ctx.items.forEach((it) => { if (it.abs <= abs) name = chordName(it.chord); });
    return name;
  };
  const seen = new Set();
  const melody = melodyIn || melodyOf(score);
  const out = [];
  raw.forEach((c) => {
    if (c.placements.every((pl) => soundingAt(pl.abs) === chordName(pl.chord))) return;
    const sig = c.placements.map((pl) => `${pl.abs}:${chordName(pl.chord)}`).join('|');
    if (seen.has(sig)) return;
    seen.add(sig);
    // 멜로디 검사: 놓는 코드마다 그 코드가 울리는 동안 (다음 기호까지)
    const nextAbs = (abs) => {
      const later = [...ctx.items.map((it) => it.abs), ...c.placements.map((pl) => pl.abs)].filter((a) => a > abs);
      return later.length ? Math.min(...later) : starts.at(-1);
    };
    let ok = true;
    let fitSum = 0;
    let lenSum = 0;
    c.placements.forEach((pl) => {
      const end = nextAbs(pl.abs);
      const r = checkMelody(pl.chord, melody, pl.abs, end, beatOfMeasure(score, fromAbs(score, pl.abs).mIndex));
      if (!r.ok) ok = false;
      fitSum += r.fit * (end - pl.abs);
      lenSum += end - pl.abs;
    });
    if (!ok) return;
    const seq = c.seq.map((s) => ({ name: chordName(s.chord), isNew: s.isNew, chord: s.chord }));
    out.push({
      method: c.method,
      methodName: METHOD_NAME[c.method],
      placements: c.placements,
      seq,
      text: seq.map((s) => s.name).join(' → '),
      fit: lenSum > 0 ? fitSum / lenSum : 0,
      replacesPrev: !!c.replacesPrev,
    });
  });
  // 표 순서 → 맞는 정도 순 (같으면 만든 순서)
  return out
    .map((c, i) => ({ c, i }))
    .sort((a, b) => METHOD_ORDER[a.c.method] - METHOD_ORDER[b.c.method] || b.c.fit - a.c.fit || a.i - b.i)
    .map(({ c }) => c);
};

// 후보 적용: 놓는 코드를 그 자리에 (같은 자리는 바뀜). 새 악보를 돌려줌
export const applyReharm = (score, candidate) => {
  const taken = new Set(candidate.placements.map((pl) => pl.abs));
  const items = [
    ...flattenChords(score).filter((it) => !taken.has(it.abs)),
    ...candidate.placements.map((pl) => ({ abs: pl.abs, chord: { ...pl.chord } })),
  ];
  return layoutChords(score, items);
};

// --- 구간 리하모니 (REHARM_PLAN.md 12장) ---

// 구간에 한 번에 쓰는 방법. 대리·차용·도미넌트로는 곡이 너무 달라져서 코드 하나씩 고를 때만
export const RANGE_METHODS = ['tension', 'secondary', 'iiV', 'tritone', 'passingDim'];

// 구간 [start, end)에서 시작하는 코드마다 method를 앞에서부터 차례로 적용: { score, count }
//   코드마다 그 방법의 후보 중 맨 앞(멜로디와 가장 잘 맞는 것) 하나. 멜로디와 부딪혀 후보가 없으면 건너뜀
//   끼우는 코드는 구간 안에만, 앞 코드를 다 차지하지 않을 때만 (원래 코드가 사라지지 않게)
//   트라이톤은 도미넌트를 바꾸기만 (끼우지 않음)
export const reharmRange = (score, { start, end, unit = 'measure', method, melody = null }) => {
  const mel = melody || melodyOf(score);
  const targets = flattenChords(score)
    .filter((it) => it.abs >= start && it.abs < end && it.chord.quality !== NC)
    .map((it) => it.abs);
  let cur = score;
  let count = 0;
  targets.forEach((abs) => {
    const pos = fromAbs(cur, abs);
    const pick = reharmCandidates(cur, { mIndex: pos.mIndex, time: pos.time, unit, melody: mel }).find((c) => c.method === method
      && !c.replacesPrev
      && c.placements.every((pl) => pl.abs >= start && pl.abs < end)
      && (method !== 'tritone' || c.placements.every((pl) => pl.abs === abs)));
    if (!pick) return;
    cur = applyReharm(cur, pick);
    count += 1;
  });
  return { score: cur, count };
};

// 구간 목록: 방법마다 { method, methodName, count(바뀌는 곳), score(적용한 악보), seq(구간의 진행, 새 코드는 isNew), text }
export const rangeReharmOptions = (score, { start, end, unit = 'measure' }) => {
  const melody = melodyOf(score);
  const before = new Map(flattenChords(score).map((it) => [it.abs, chordName(it.chord)]));
  return RANGE_METHODS.map((method) => {
    const r = reharmRange(score, { start, end, unit, method, melody });
    const seq = flattenChords(r.score)
      .filter((it) => it.abs >= start && it.abs < end)
      .map((it) => ({ name: chordName(it.chord), isNew: before.get(it.abs) !== chordName(it.chord), chord: it.chord }));
    return { method, methodName: METHOD_NAME[method], count: r.count, score: r.score, seq, text: seq.map((x) => x.name).join(' → ') };
  });
};
