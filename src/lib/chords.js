// 코드 기호 (Am, G7, C/E): 이름, 구성음, 악보 안의 자리
//
// 악보 데이터 (version 4): 마디마다 chords: [{ time, root, quality, bass? }] (없으면 빈 목록과 같음)
//   - time: 마디 안 위치 (틱). 한 마디에 여러 개, 같은 자리에는 하나
//   - root: 근음 이름 'C', 'C#', 'Eb' ... (사용자가 고른 표기 그대로. 높이는 글자와 #/b로 계산)
//   - quality: 종류 id (아래 QUALITIES). 'NC' = 코드 없음(N.C.)이면 root가 없음
//   - bass: 슬래시 코드의 베이스음 이름 (C/E의 'E'). 없으면 근음이 베이스
// 이름 글자가 아니라 근음·종류·베이스로 저장하므로, 표기 방식을 바꿔도 다시 그릴 수 있다.
// 코드 기호는 음과 따로 있는 "코드 줄"이다. 음을 지우거나 고쳐도 기호는 그대로 남는다.

import { buildMeasureStarts, ensureMeasures, fromAbs, cloneScore, timeSigLength, beatUnitTicks } from './scoreModel.js';

// --- 근음 ---

const LETTER_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

// 코드 창 근음 열: 흰 건반은 이름 하나, 검은 건반은 둘 다. name = 악보에 쓰는 기본 표기
export const ROOT_CHOICES = [
  { pc: 0, label: 'C', name: 'C' },
  { pc: 1, label: 'C#/Db', name: 'C#' },
  { pc: 2, label: 'D', name: 'D' },
  { pc: 3, label: 'D#/Eb', name: 'Eb' },
  { pc: 4, label: 'E', name: 'E' },
  { pc: 5, label: 'F', name: 'F' },
  { pc: 6, label: 'F#/Gb', name: 'F#' },
  { pc: 7, label: 'G', name: 'G' },
  { pc: 8, label: 'G#/Ab', name: 'Ab' },
  { pc: 9, label: 'A', name: 'A' },
  { pc: 10, label: 'A#/Bb', name: 'Bb' },
  { pc: 11, label: 'B', name: 'B' },
];

const NOTE_NAME_RE = /^([A-G])([#b]?)$/;
export const isNoteName = (name) => typeof name === 'string' && NOTE_NAME_RE.test(name);

// 'Eb' → 3, 'B#' → 0
export const pitchClassOf = (name) => {
  const m = NOTE_NAME_RE.exec(name);
  if (!m) return null;
  const acc = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
  return (LETTER_PC[m[1]] + acc + 12) % 12;
};

// 높이(반음 수) → 기본 표기 (C#, Eb, F#, Ab, Bb)
export const defaultNoteName = (pc) => ROOT_CHOICES[((pc % 12) + 12) % 12].name;

// 음이름을 반음 옮김 (G → G#, G → Gb). 도착이 검은 건반이면: #이 붙은 이름은 # 쪽, b가 붙은 이름은 b 쪽,
// 흰 건반 이름에서 올리면 #, 내리면 b
export const transposeName = (name, semis) => {
  const pc = (pitchClassOf(name) + semis + 120) % 12;
  const choice = ROOT_CHOICES[pc];
  if (!choice.label.includes('/')) return choice.name;
  const [sharp, flat] = choice.label.split('/');
  if (name.endsWith('#')) return sharp;
  if (name.endsWith('b')) return flat;
  return semis > 0 ? sharp : flat;
};

// 코드를 반음 옮김 (근음과 베이스음 모두). N.C.는 그대로
export const transposeChord = (chord, semis) => {
  if (chord.quality === NC) return { ...chord };
  const out = { ...chord, root: transposeName(chord.root, semis) };
  if (chord.bass) out.bass = transposeName(chord.bass, semis);
  return out;
};

// --- 종류 ---
// suffix: 악보에 적는 글자 (C 뒤에 붙음). intervals: 근음에서 반음 수 (기본형, 낮은 음부터)
// degrees: 각 음이 근음에서 몇 도인지 (음이름 쓰기용: dim7의 9반음은 6도가 아니라 7도 = Bbb)
// group: 종류의 묶음 (CHORD_MODE_PLAN.md 2-3). 순서 = 코드 창 종류 열에 보이는 순서
// label: 종류 열에만 쓰는 글자 (없으면 suffix). 메이저·마이너 3화음은 maj, min (악보 기호는 C, Cm 그대로)
export const QUALITIES = [
  { id: 'maj', suffix: '', label: 'maj', intervals: [0, 4, 7], degrees: [1, 3, 5], group: '3화음' },
  { id: 'm', suffix: 'm', label: 'min', intervals: [0, 3, 7], degrees: [1, 3, 5], group: '3화음' },
  { id: 'sus4', suffix: 'sus4', intervals: [0, 5, 7], degrees: [1, 4, 5], group: '3화음' },
  { id: 'sus2', suffix: 'sus2', intervals: [0, 2, 7], degrees: [1, 2, 5], group: '3화음' },
  { id: 'dim', suffix: 'dim', intervals: [0, 3, 6], degrees: [1, 3, 5], group: '3화음' },
  { id: 'aug', suffix: 'aug', intervals: [0, 4, 8], degrees: [1, 3, 5], group: '3화음' },
  { id: '6', suffix: '6', intervals: [0, 4, 7, 9], degrees: [1, 3, 5, 6], group: '6화음' },
  { id: 'm6', suffix: 'm6', intervals: [0, 3, 7, 9], degrees: [1, 3, 5, 6], group: '6화음' },
  { id: '7', suffix: '7', intervals: [0, 4, 7, 10], degrees: [1, 3, 5, 7], group: '7화음' },
  { id: 'M7', suffix: 'M7', intervals: [0, 4, 7, 11], degrees: [1, 3, 5, 7], group: '7화음' },
  { id: 'm7', suffix: 'm7', intervals: [0, 3, 7, 10], degrees: [1, 3, 5, 7], group: '7화음' },
  { id: 'm7b5', suffix: 'm7(b5)', intervals: [0, 3, 6, 10], degrees: [1, 3, 5, 7], group: '7화음' },
  { id: 'dim7', suffix: 'dim7', intervals: [0, 3, 6, 9], degrees: [1, 3, 5, 7], group: '7화음' },
  { id: 'mM7', suffix: 'mM7', intervals: [0, 3, 7, 11], degrees: [1, 3, 5, 7], group: '7화음' },
  { id: '7sus4', suffix: '7sus4', intervals: [0, 5, 7, 10], degrees: [1, 4, 5, 7], group: '7화음' },
  { id: 'add9', suffix: 'add9', intervals: [0, 4, 7, 14], degrees: [1, 3, 5, 9], group: '더한 음' },
  { id: 'madd9', suffix: 'madd9', intervals: [0, 3, 7, 14], degrees: [1, 3, 5, 9], group: '더한 음' },
  { id: '69', suffix: '6/9', intervals: [0, 4, 7, 9, 14], degrees: [1, 3, 5, 6, 9], group: '더한 음' },
  { id: '9', suffix: '9', intervals: [0, 4, 7, 10, 14], degrees: [1, 3, 5, 7, 9], group: '9·11·13' },
  { id: 'M9', suffix: 'M9', intervals: [0, 4, 7, 11, 14], degrees: [1, 3, 5, 7, 9], group: '9·11·13' },
  { id: 'm9', suffix: 'm9', intervals: [0, 3, 7, 10, 14], degrees: [1, 3, 5, 7, 9], group: '9·11·13' },
  // 11: 3음과 11음이 부딪혀 보통 3음을 뺌. 13: 11음을 뺌
  { id: '11', suffix: '11', intervals: [0, 7, 10, 14, 17], degrees: [1, 5, 7, 9, 11], group: '9·11·13' },
  { id: 'm11', suffix: 'm11', intervals: [0, 3, 7, 10, 14, 17], degrees: [1, 3, 5, 7, 9, 11], group: '9·11·13' },
  { id: '13', suffix: '13', intervals: [0, 4, 7, 10, 14, 21], degrees: [1, 3, 5, 7, 9, 13], group: '9·11·13' },
  { id: '7b9', suffix: '7(b9)', intervals: [0, 4, 7, 10, 13], degrees: [1, 3, 5, 7, 9], group: '변화 화음' },
  { id: '7s9', suffix: '7(#9)', intervals: [0, 4, 7, 10, 15], degrees: [1, 3, 5, 7, 9], group: '변화 화음' },
  { id: '7b5', suffix: '7(b5)', intervals: [0, 4, 6, 10], degrees: [1, 3, 5, 7], group: '변화 화음' },
  { id: '7s5', suffix: '7(#5)', intervals: [0, 4, 8, 10], degrees: [1, 3, 5, 7], group: '변화 화음' },
  { id: 'NC', suffix: 'N.C.', label: 'N.C. (코드 없음)', intervals: [], degrees: [], group: '그 밖' },
];  
export const NC = 'NC';
const QUALITY_BY_ID = new Map(QUALITIES.map((q) => [q.id, q]));

// 검색칸에 종류만 쳤을 때 (M, m7, sus, maj) 보여 줄 종류: 악보 표기가 그 글자로 시작하는 것,
// 그 글자 자체가 별칭인 것(M = 메이저, - = 마이너), 낱말 별칭(maj, min, dim, sus, add)이 그 글자로 시작하는 것.
// 순서는 QUALITIES 그대로
export const qualitiesMatching = (text) => {
  const ids = new Set();
  QUALITIES.forEach((q) => { if (q.suffix.startsWith(text)) ids.add(q.id); });
  const exact = parseQuality(text);
  if (exact) ids.add(exact);
  const lower = text.toLowerCase();
  if (/^[a-z]{2,}/i.test(text)) {
    Object.entries(QUALITY_ALIASES).forEach(([alias, id]) => { if (/^[a-z]{2,}/i.test(alias) && alias.toLowerCase().startsWith(lower)) ids.add(id); });
  }
  return QUALITIES.filter((q) => ids.has(q.id));
};
export const qualityOf = (id) => QUALITY_BY_ID.get(id) || null;

// --- 이름 ---

// { root: 'G', quality: 'M7' } → 'GM7', { root: 'C', quality: 'maj', bass: 'E' } → 'C/E'
export const chordName = (chord) => {
  if (!chord) return '';
  if (chord.quality === NC) return 'N.C.';
  const q = qualityOf(chord.quality);
  return `${chord.root}${q ? q.suffix : ''}${chord.bass ? `/${chord.bass}` : ''}`;
};

// 저장된 코드가 쓸 수 있는 모양인지
export const isValidChord = (c) => !!c && typeof c === 'object'
  && Number.isInteger(c.time) && c.time >= 0
  && QUALITY_BY_ID.has(c.quality)
  && (c.quality === NC || isNoteName(c.root))
  && (c.bass == null || (c.quality !== NC && isNoteName(c.bass)));

// 검색칸·MIDI 글자 → 종류 id. 대소문자가 뜻을 가르는 것(M7 / m7)은 그대로 찾고,
// 낱말(maj, min, dim, sus, add)은 대소문자를 가리지 않음
const QUALITY_ALIASES = {
  '': 'maj', M: 'maj', maj: 'maj', major: 'maj',
  m: 'm', min: 'm', minor: 'm', '-': 'm', mi: 'm',
  sus4: 'sus4', sus: 'sus4', sus2: 'sus2',
  dim: 'dim', o: 'dim', '°': 'dim',
  aug: 'aug', '+': 'aug', '#5': 'aug',
  6: '6', M6: '6', maj6: '6', m6: 'm6', min6: 'm6', '-6': 'm6',
  7: '7', dom7: '7',
  M7: 'M7', maj7: 'M7', ma7: 'M7', j7: 'M7',
  m7: 'm7', min7: 'm7', '-7': 'm7', mi7: 'm7',
  m7b5: 'm7b5', 'm7-5': 'm7b5', min7b5: 'm7b5', 'ø': 'm7b5', 'ø7': 'm7b5', '-7b5': 'm7b5',
  dim7: 'dim7', o7: 'dim7', '°7': 'dim7',
  mM7: 'mM7', mmaj7: 'mM7', minmaj7: 'mM7', mMaj7: 'mM7', '-maj7': 'mM7', 'm#7': 'mM7',
  '7sus4': '7sus4', '7sus': '7sus4', sus47: '7sus4',
  add9: 'add9', add2: 'add9', madd9: 'madd9', minadd9: 'madd9', '-add9': 'madd9', madd2: 'madd9',
  '6/9': '69', 69: '69', '6add9': '69',
  9: '9', M9: 'M9', maj9: 'M9', m9: 'm9', min9: 'm9', '-9': 'm9',
  11: '11', m11: 'm11', min11: 'm11', '-11': 'm11',
  13: '13',
  '7b9': '7b9', '7-9': '7b9', '7#9': '7s9', '7+9': '7s9',
  '7b5': '7b5', '7-5': '7b5', '7#5': '7s5', '7+5': '7s5', aug7: '7s5', '+7': '7s5',
};
const LOWER_ALIASES = new Map(Object.entries(QUALITY_ALIASES)
  .filter(([k]) => /[a-z]{2,}/i.test(k))
  .map(([k, v]) => [k.toLowerCase(), v]));

// 종류 글자 정리: 괄호·공백 빼기, ♭♯ → b#, △Δ → maj
const normalizeSuffix = (s) => s
  .replace(/[\s()]/g, '')
  .replace(/♭/g, 'b').replace(/♯/g, '#')
  .replace(/[△Δ]/g, 'maj');

export const parseQuality = (suffix) => {
  const s = normalizeSuffix(suffix);
  if (Object.prototype.hasOwnProperty.call(QUALITY_ALIASES, s)) return QUALITY_ALIASES[s];
  return LOWER_ALIASES.get(s.toLowerCase()) || null;
};

const normalizeNote = (letter, acc) => `${letter.toUpperCase()}${acc === '♯' ? '#' : acc === '♭' ? 'b' : acc}`;

// 'GM7', 'Gmaj7', 'gm7', 'Bb7', 'C#m', 'C/E', 'N.C.' → { root, quality, bass? }. 알아볼 수 없으면 null
export const parseChordName = (text) => {
  if (typeof text !== 'string') return null;
  const t = text.trim();
  if (/^n\.?\s*c\.?$/i.test(t)) return { quality: NC };
  const m = /^([A-Ga-g])([#b♯♭]?)(.*)$/.exec(t.replace(/\s+/g, ''));
  if (!m) return null;
  let rest = m[3];
  let bass = null;
  // 맨 뒤의 /음이름 = 베이스 (6/9의 /9는 음이름이 아니라 종류)
  const slash = /\/([A-Ga-g])([#b♯♭]?)$/.exec(rest);
  if (slash) {
    bass = normalizeNote(slash[1], slash[2]);
    rest = rest.slice(0, slash.index);
  }
  const quality = parseQuality(rest);
  if (!quality) return null;
  const chord = { root: normalizeNote(m[1], m[2]), quality };
  if (bass && pitchClassOf(bass) !== pitchClassOf(chord.root)) chord.bass = bass;
  return chord;
};

// --- 구성음 ---

// 기본형 음높이. rootPitch = 근음의 MIDI 번호. 슬래시 코드는 베이스음을 근음 아래에 더함
export const chordPitches = (chord, rootPitch) => {
  const q = qualityOf(chord.quality);
  if (!q || chord.quality === NC) return [];
  const pitches = q.intervals.map((i) => rootPitch + i);
  // 베이스음은 근음 바로 아래에 (C/E = E C E G: 위쪽의 같은 이름 음은 그대로 둠)
  if (chord.bass) pitches.unshift(rootPitch - ((pitchClassOf(chord.root) - pitchClassOf(chord.bass) + 12) % 12 || 12));
  return pitches;
};

// 구성음 넣기의 높이 (CHORD_MODE_PLAN.md 7장): 근음 = cBase(어느 옥타브의 C) 위의 그 근음, 슬래시 베이스는 그 아래.
//   [low, high](악기 음역) 밖이면 옥타브째 옮김. 코드 창 "코드 표기만"을 끄고 넣을 때와 리하모니 따라 바꾸기가 같이 씀
export const placedChordPitches = (chord, cBase, low, high) => {
  let pitches = chordPitches(chord, cBase + pitchClassOf(chord.root));
  while (pitches.length && Math.min(...pitches) < low) pitches = pitches.map((x) => x + 12);
  while (pitches.length && Math.max(...pitches) > high && Math.min(...pitches) - 12 >= low) pitches = pitches.map((x) => x - 12);
  return pitches;
};

// 작은 오선보(높은음자리표)에 그릴 음: 근음 = 4옥타브의 그 글자, 나머지는 도수대로 글자를 정해 올바른 #/b
//   반환 [{ key: 'eb/4', acc: 'b' | '#' | 'bb' | '##' | null }] (낮은 음부터, 슬래시 코드는 베이스음이 맨 아래)
const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const ACC_TEXT = { '-2': 'bb', '-1': 'b', 0: null, 1: '#', 2: '##' };
const naturalPitch = (letterIdx, octave) => 12 * (octave + 1) + LETTER_PC[LETTERS[letterIdx]];
const accOf = (name) => (name.endsWith('#') ? 1 : name.endsWith('b') && name.length > 1 ? -1 : 0);
export const chordStaffKeys = (chord) => {
  const q = qualityOf(chord.quality);
  if (!q || chord.quality === NC) return [];
  const rootLetter = LETTERS.indexOf(chord.root[0]);
  const rootPitch = naturalPitch(rootLetter, 4) + accOf(chord.root);
  const key = (letterIdx, pitch) => {
    const octave = 4 + Math.floor(letterIdx / 7);
    const li = ((letterIdx % 7) + 7) % 7;
    const acc = ACC_TEXT[pitch - naturalPitch(li, octave)] ?? null;
    return { key: `${LETTERS[li].toLowerCase()}${acc || ''}/${octave}`, acc };
  };
  const keys = q.intervals.map((iv, k) => key(rootLetter + q.degrees[k] - 1, rootPitch + iv));
  if (chord.bass) {
    const bassPitch = rootPitch - ((pitchClassOf(chord.root) - pitchClassOf(chord.bass) + 12) % 12 || 12);
    const bassLetter = LETTERS.indexOf(chord.bass[0]);
    // 베이스 글자의 옥타브: 근음보다 아래에서 그 글자가 처음 나오는 곳
    const idx = bassLetter < rootLetter ? bassLetter : bassLetter - 7;
    keys.unshift(key(idx, bassPitch));
  }
  return keys;
};

// 코드 안의 음(pc)을 그 코드에 맞는 이름으로: Eb 코드의 3음 = G, C#m의 3음 = E, Ab의 3음 = C.
// 구성음이 아니거나 겹올림·겹내림이 되면 기본 이름(defaultNoteName)
export const chordToneName = (chord, pc) => {
  const q = qualityOf(chord.quality);
  const p = ((pc % 12) + 12) % 12;
  if (!q || chord.quality === NC || !isNoteName(chord.root)) return defaultNoteName(p);
  const rootPc = pitchClassOf(chord.root);
  const k = q.intervals.findIndex((iv) => (rootPc + iv) % 12 === p);
  if (k < 0) return defaultNoteName(p);
  const li = (LETTERS.indexOf(chord.root[0]) + q.degrees[k] - 1) % 7;
  const diff = ((p - LETTER_PC[LETTERS[li]] + 18) % 12) - 6;
  if (diff === 0) return LETTERS[li];
  if (diff === 1) return `${LETTERS[li]}#`;
  if (diff === -1) return `${LETTERS[li]}b`;
  return defaultNoteName(p);
};

// 맨 아래 음(pc)에 맞춰 슬래시 베이스를 고친 코드 (전위할 때). 근음이면 슬래시 없음, 원래 베이스면 그대로
export const withBassPc = (chord, pc) => {
  if (chord.quality === NC || !isNoteName(chord.root)) return chord;
  const p = ((pc % 12) + 12) % 12;
  const { bass, ...rest } = chord;
  if (p === pitchClassOf(chord.root)) return rest;
  if (bass && pitchClassOf(bass) === p) return chord;
  return { ...rest, bass: chordToneName(chord, p) };
};

// --- 음에서 코드 알아보기 (악보의 한 열을 클릭할 때, 코드 창에 보여 줌) ---
// pitches = MIDI 번호들, 맨 아래 음 = 베이스. 근음은 꼭 있어야 하고, 완전5도(3도가 있는 코드만. sus는 5도가 있어야 함)와
// 11·13 코드의 9도는 없어도 됨.
// 베이스가 구성음이면 전위(C/E), 아니면 베이스를 뺀 나머지로 보고 슬래시 코드(C/D).
// 후보가 여럿이면 빠진 음이 적은 것, 슬래시가 아닌 것, 종류 표에서 앞의 것(간단한 것): C E G A는 베이스가 C면 C6, A면 Am7.
// 알아볼 수 없으면 null (음 이름이 하나뿐이거나 맞는 종류가 없을 때, 예: C G)
export const recognizeChord = (pitches) => {
  const ps = pitches.filter((p) => Number.isFinite(p));
  if (ps.length === 0) return null;
  const pcOf = (p) => ((p % 12) + 12) % 12;
  const bassPc = pcOf(Math.min(...ps));
  const pcs = new Set(ps.map(pcOf));
  if (pcs.size < 2) return null;
  let best = null;
  for (let rootPc = 0; rootPc < 12; rootPc += 1) {
    if (!pcs.has(rootPc)) continue;
    QUALITIES.forEach((q, qi) => {
      if (q.id === NC) return;
      const tones = new Map(); // pc → 빼도 되는 음인지
      const hasThird = q.intervals.includes(3) || q.intervals.includes(4);
      q.intervals.forEach((iv) => {
        const optional = (iv === 7 && hasThird) || (iv === 14 && ['11', 'm11', '13'].includes(q.id));
        const pc = (rootPc + iv) % 12;
        tones.set(pc, (tones.has(pc) ? tones.get(pc) : true) && optional);
      });
      const bassOutside = !tones.has(bassPc);
      if ([...pcs].some((pc) => !(bassOutside && pc === bassPc) && !tones.has(pc))) return;
      let missing = 0;
      for (const [pc, optional] of tones) {
        if (pcs.has(pc)) continue;
        if (!optional) return;
        missing += 1;
      }
      const score = missing * 4 + (bassPc !== rootPc ? 2 : 0) + (bassOutside ? 3 : 0) + qi * 0.01;
      if (!best || score < best.score) best = { score, rootPc, quality: q.id };
    });
  }
  if (!best) return null;
  return withBassPc({ root: defaultNoteName(best.rootPc), quality: best.quality }, bassPc);
};

// --- 코드 퀀타이즈 (넣는 자리의 단위) ---
// 마디 / 반 마디 / 박 / 반 박. 박 = 박자표 분모 음표 (4/4는 4분, 6/8은 8분).
// 반 마디는 분자가 짝수일 때만 (6/8 = 점4분 둘). 3/4처럼 홀수면 박으로
export const CHORD_QUANTIZE = [
  { id: 'measure', label: '마디' },
  { id: 'half', label: '반 마디' },
  { id: 'beat', label: '박' },
  { id: 'halfbeat', label: '반 박' },
];
export const DEFAULT_CHORD_QUANTIZE = 'measure';
export const halfMeasureAllowed = (ts) => ts.num % 2 === 0;
// 그 박자에서 실제로 쓰는 단위 (반 마디를 못 쓰면 박)
export const effectiveQuantize = (ts, unit) => (unit === 'half' && !halfMeasureAllowed(ts) ? 'beat' : unit);
export const chordUnitTicks = (ts, unit) => {
  const len = timeSigLength(ts);
  const beat = beatUnitTicks(ts);
  switch (effectiveQuantize(ts, unit)) {
    case 'measure': return len;
    case 'half': return len / 2;
    case 'halfbeat': return beat / 2;
    default: return beat;
  }
};

// --- 악보 안의 자리 ---

export const chordsOf = (measure) => (measure && Array.isArray(measure.chords) ? measure.chords : []);
export const hasChords = (score) => score.some((m) => chordsOf(m).length > 0);

// 마디의 chords를 정리: 쓸 수 있는 것만, 시간순, 같은 자리는 뒤의 것. 비면 필드를 뺌
export const withChords = (measure, chords) => {
  const byTime = new Map();
  chords.filter(isValidChord).forEach((c) => byTime.set(c.time, { ...c }));
  const list = [...byTime.values()].sort((a, b) => a.time - b.time);
  const out = { ...measure };
  if (list.length) out.chords = list; else delete out.chords;
  return out;
};

// 곡 전체를 한 줄로: [{ abs, chord }] (chord에는 time이 없음)
export const flattenChords = (score) => {
  const starts = buildMeasureStarts(score);
  const items = [];
  score.forEach((m, mi) => chordsOf(m).forEach(({ time, ...chord }) => items.push({ abs: starts[mi] + time, chord })));
  return items.sort((a, b) => a.abs - b.abs);
};

// [{ abs, chord }]를 마디에 다시 나눠 담음 (마디 틀은 그대로, 모자라면 마지막 박자표로 늘림). 원본은 그대로
export const layoutChords = (score, items) => {
  const maxAbs = items.reduce((mx, it) => Math.max(mx, it.abs), -1);
  let out = score.map((m) => { const c = { ...m }; delete c.chords; return c; });
  if (maxAbs >= 0) out = ensureMeasures(out, fromAbs(out, maxAbs).mIndex);
  const lists = out.map(() => []);
  items.forEach(({ abs, chord }) => {
    const pos = fromAbs(out, abs);
    lists[pos.mIndex].push({ ...chord, time: pos.time });
  });
  return out.map((m, i) => (lists[i].length ? withChords(m, lists[i]) : m));
};

// 한 자리에 코드를 넣음 (같은 자리의 것은 바뀜). chord가 null이면 그 자리 코드를 지움. 새 악보를 돌려줌
export const setChordAt = (score, mIndex, time, chord) => {
  const out = mIndex >= score.length ? ensureMeasures(cloneScore(score), mIndex) : [...score];
  const rest = chordsOf(out[mIndex]).filter((c) => c.time !== time);
  out[mIndex] = withChords(out[mIndex], chord ? [...rest, { ...chord, time }] : rest);
  return out;
};

// 한 자리의 코드 (없으면 null)
export const chordAt = (score, mIndex, time) => chordsOf(score[mIndex]).find((c) => c.time === time) || null;

// --- 구간 편집과 같이 ("코드 같이" 토글, CHORD_MODE_PLAN.md 10장) ---
// 음 편집(scoreEdit.js)은 기호를 원래 (마디, 위치)에 남긴다. 토글이 켜져 있으면 아래 함수로 기호를 음과 같이 다시 놓는다.
// before = 편집 전 악보, after = 음만 바뀐 편집 후 악보. 구간은 [start, end) 절대 tick.
// 돌려주는 값: { score, removed: 지운 수, copied: 복제한 수, moved: 같이 옮긴 수 }

// Delete(지우고 당김): 구간 안 기호는 지우고, 뒤의 기호는 구간 길이만큼 앞으로
export const followDelete = (before, after, start, end) => {
  const len = end - start;
  let removed = 0;
  let moved = 0;
  const items = [];
  flattenChords(before).forEach((it) => {
    if (it.abs >= start && it.abs < end) { removed += 1; return; }
    if (it.abs >= end) { moved += 1; items.push({ abs: it.abs - len, chord: it.chord }); return; }
    items.push(it);
  });
  return { score: layoutChords(after, items), removed, copied: 0, moved };
};

// Ctrl+D(바로 뒤에 복제): 구간 안 기호는 구간 끝 뒤에 한 벌 더, 구간 끝부터의 기호는 구간 길이만큼 뒤로
export const followDuplicate = (before, after, start, end) => {
  const len = end - start;
  let copied = 0;
  let moved = 0;
  const items = [];
  flattenChords(before).forEach((it) => {
    if (it.abs >= end) { moved += 1; items.push({ abs: it.abs + len, chord: it.chord }); return; }
    items.push(it);
    if (it.abs >= start) { copied += 1; items.push({ abs: it.abs + len, chord: it.chord }); }
  });
  return { score: layoutChords(after, items), removed: 0, copied, moved };
};

// 구간 안 기호를 클립보드 모양으로: [{ offset, chord }]
export const copyChords = (score, start, end) => flattenChords(score)
  .filter((it) => it.abs >= start && it.abs < end)
  .map((it) => ({ offset: it.abs - start, chord: it.chord }));

// 클립보드 기호를 at부터 붙임. 같은 자리의 기호는 붙인 것으로 바뀜
export const pasteChords = (score, at, clipChords) => {
  if (!Array.isArray(clipChords) || clipChords.length === 0) return score;
  const incoming = clipChords.map((c) => ({ abs: at + c.offset, chord: c.chord }));
  const taken = new Set(incoming.map((it) => it.abs));
  return layoutChords(score, [...flattenChords(score).filter((it) => !taken.has(it.abs)), ...incoming]);
};

// 원곡의 코드 목록 [{ tick, root, quality, bass? }]을 새 악보 마디에 넣음 (격자 step에 맞춤)
export const placeSourceChords = (measures, chords, step = 1) => {
  if (!Array.isArray(chords) || chords.length === 0) return measures;
  const items = chords
    .filter((c) => Number.isFinite(c.tick) && c.tick >= 0)
    .map(({ tick, ...chord }) => ({ abs: Math.round(tick / step) * step, chord }))
    .filter((it) => isValidChord({ ...it.chord, time: 0 }));
  return items.length ? layoutChords(measures, items) : measures;
};
