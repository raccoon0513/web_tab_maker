// 반주 만들기 (ACCOMP_PLAN.md 1~4장): 코드 기호와 멜로디를 보고 피아노 왼손 반주 음을 만든다. 휴리스틱.
//
// 넣는 것
//   - 코드: 악보의 코드 기호. 한 코드는 다음 기호(또는 곡 끝)까지. N.C.와 첫 코드 앞은 반주 없음
//   - 멜로디: 악보에 이미 있는 음 전부 (전에 만든 반주 음 acc는 뺌). 멜로디가 없으면 코드만 보고 만든다.
//     "그 순간 멜로디 음" = 그 시각에 울리는 가장 높은 음
// 하는 일
//   1) 패턴: 직접 고른 것, 또는 자동(4마디 묶음마다 박자·빠르기·멜로디가 바쁜 정도로, choosePattern)
//   2) 음 배치(voiceChord): 베이스(근음, 슬래시 코드는 베이스음) + 위 화음 음 3개까지.
//      멜로디보다 단3도 이상 아래, 앞 화음에서 가장 적게 움직이게, 4음 이상 코드는 덜 중요한 음(완전5도, 근음)부터 뺌
//   3) 패턴대로 시각과 길이 (마디마다, 코드가 바뀌는 곳에서 다시 시작. 1박 이하로 짧은 코드는 블록)
//   4) 악보에 합침(applyAccompaniment): 반주 음에는 acc 표시. 다시 만들면 그 구간의 acc 음만 지우고 새로 넣음
// React를 모르는 모듈이다 (화면은 ACCOMP_PLAN.md 7장 2단계).

import { TPQ, getTimeSig, beatUnitTicks, buildMeasureStarts } from './scoreModel.js';
import { flattenChords, qualityOf, pitchClassOf, NC } from './chords.js';
import { flatten, layout } from './scoreEdit.js';

export const AUTO_PATTERN = 'auto';
// 피아노 왼손 패턴 (ACCOMP_PLAN.md 2장)
export const ACCOMP_PATTERNS = [
  { id: AUTO_PATTERN, label: '자동' },
  { id: 'block', label: '블록' },             // 마디(또는 코드)마다 화음 하나를 길게
  { id: 'beats', label: '박마다 화음' },      // 박마다 베이스 + 화음
  { id: 'bassChord', label: '베이스 + 화음' }, // 첫 박 베이스, 나머지 박 화음 (3/4는 쿵-짝-짝)
  { id: 'alberti', label: '알베르티' },        // 8분음표 낮은음-높은음-가운데음-높은음
  { id: 'arpeggio', label: '펼침화음' },       // 8분음표 근음-5도-옥타브-10도 (위로 펼쳤다 내려옴)
  { id: 'rootEighths', label: '8비트 근음' },  // 8분음표 근음 옥타브
];
const PATTERN_IDS = new Set(ACCOMP_PATTERNS.map((p) => p.id));
export const patternLabel = (id) => (ACCOMP_PATTERNS.find((p) => p.id === id) || { label: id }).label;

const EIGHTH = TPQ / 2;
// 음역 (ACCOMP_PLAN.md 4장)
const BASS_LOW = 40;       // E2 (낮은음자리표 아래 덧줄 하나)
const BASS_HIGH = 51;      // D#3 (E2부터 한 옥타브: 모든 음이름이 한 번씩)
const BASS_HOME = 43;      // G2: 앞 베이스가 없을 때 이 근처
const UPPER_LOW = 52;      // E3: 위 화음 음의 아래 끝 (멜로디가 낮으면 C3까지 내려감)
const UPPER_LOW_MIN = 48;  // C3: 이 아래로는 화음 음을 두지 않음 (낮은 3도 쌓기 없음)
const UPPER_HIGH = 64;     // E4: 위 화음 음의 위 끝 (멜로디가 높아도). 반주 음은 큰보표 아래 오선에 그리므로 덧줄 둘까지
const UPPER_SPAN = 12;     // 위 화음은 한 옥타브 안 (닫힌 배치)
const UPPER_HOME = 60;     // C4: 앞 화음이 없을 때 이 근처
const MELODY_GAP = 3;      // 반주 맨 위 음은 그 순간 멜로디보다 단3도 이상 아래
// 위 화음 맨 아래 음은 베이스보다 장3도 이상 위 (베이스가 C3 이상이면 단3도도 됨: 낮은 곳이 아니라 탁하지 않음)
const bassGap = (bass) => (bass >= UPPER_LOW_MIN ? 3 : 4);
const MAX_UPPER = 3;

// 자동 고르기 (ACCOMP_PLAN.md 3장)
export const GROUP_MEASURES = 4;
export const SLOW_BPM = 72;
export const FAST_BPM = 120;

const mod12 = (n) => ((n % 12) + 12) % 12;
const isCompound = (ts) => ts.den === 8 && ts.num % 3 === 0;   // 6/8, 9/8, 12/8: 8분음표 셋이 한 박
const beatOf = (ts) => (isCompound(ts) ? EIGHTH * 3 : beatUnitTicks(ts));

// --- 코드 시간표 ---

// [{ start, end, chord }] (절대 tick). 한 코드는 다음 기호(또는 곡 끝)까지. N.C.는 빠짐
export const chordSpans = (score) => {
  const songEnd = buildMeasureStarts(score).at(-1);
  const items = flattenChords(score);
  const spans = [];
  items.forEach((it, i) => {
    const end = i + 1 < items.length ? items[i + 1].abs : songEnd;
    if (it.chord.quality === NC || !qualityOf(it.chord.quality) || end <= it.abs) return;
    spans.push({ start: it.abs, end, chord: it.chord });
  });
  return spans;
};

// --- 멜로디 ---

// 악보에 이미 있는 음 (뮤트와 전에 만든 반주 음은 뺌): [{ start, end, pitch }]
export const melodyNotes = (score) => flatten(score).flatMap(({ abs, beat }) => beat.notes
  .filter((n) => !n.mute && !n.acc && typeof n.pitch === 'number')
  .map((n) => ({ start: abs, end: abs + (n.sustain || beat.duration), pitch: n.pitch })));

// 마디마다 그 마디에 걸친 멜로디 음 (찾기를 빠르게)
const bucketByMeasure = (notes, starts) => {
  const buckets = starts.slice(0, -1).map(() => []);
  const measureOf = (t) => {
    let lo = 0;
    let hi = buckets.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= t) lo = mid; else hi = mid - 1;
    }
    return lo;
  };
  notes.forEach((n) => {
    if (buckets.length === 0) return;
    const last = measureOf(Math.max(n.start, n.end - 1));
    for (let mi = measureOf(n.start); mi <= last; mi += 1) buckets[mi].push(n);
  });
  return { buckets, measureOf };
};

// 시각 t에 울리는 가장 높은 음 (없으면 null)
const topAt = (notes, t) => notes.reduce((top, n) => (n.start <= t && t < n.end && (top === null || n.pitch > top) ? n.pitch : top), null);

// [s, e) 동안 "그 순간 멜로디 음"의 가장 낮은 값 (멜로디가 없으면 null)
const lowestTop = (notes, s, e) => {
  const points = [s, ...notes.filter((n) => n.start > s && n.start < e).map((n) => n.start)];
  let low = null;
  points.forEach((p) => {
    const top = topAt(notes, p);
    if (top !== null && (low === null || top < low)) low = top;
  });
  return low;
};

// [s, e) 멜로디가 얼마나 바쁜지: none(없음) / sparse(느긋함: 마디당 2음 이하) / busy(바쁨: 절반 넘게 8분음표 이하) / normal(보통)
// full: 시작하는 순간 절반 이상에서 3음 이상이 같이 울림 (멜로디 쪽에 화음이 이미 있음)
export const melodyActivity = (notes, s, e, measures) => {
  const onsets = [...new Set(notes.filter((n) => n.start >= s && n.start < e).map((n) => n.start))].sort((a, b) => a - b);
  if (onsets.length === 0) return { level: 'none', full: false };
  let short = 0;
  let thick = 0;
  onsets.forEach((o, i) => {
    const sounding = notes.filter((n) => n.start <= o && o < n.end);
    const topEnd = Math.max(...notes.filter((n) => n.start === o).map((n) => n.end));
    const len = Math.min(topEnd, i + 1 < onsets.length ? onsets[i + 1] : topEnd) - o;
    if (len <= EIGHTH) short += 1;
    if (new Set(sounding.map((n) => n.pitch)).size >= 3) thick += 1;
  });
  const full = thick * 2 >= onsets.length;
  if (short * 2 > onsets.length) return { level: 'busy', full };
  if (onsets.length <= 2 * measures) return { level: 'sparse', full };
  return { level: 'normal', full };
};

const ACTIVITY_LABEL = { none: '없음', sparse: '느긋함', normal: '보통', busy: '바쁨' };

// --- 패턴 자동 고르기 (ACCOMP_PLAN.md 3장) ---

// 멜로디가 바쁘면 한 단계 단순하게: 펼침·알베르티 → 베이스 + 화음 → 박마다 → 블록
const SIMPLER = { arpeggio: 'bassChord', alberti: 'bassChord', bassChord: 'beats', beats: 'block', block: 'block', rootEighths: 'rootEighths' };

// { ts, bpm, activity: { level, full } } → { id, reason }
export const choosePattern = ({ ts, bpm, activity }) => {
  const { level, full } = activity;
  let id;
  if (full) id = 'rootEighths';                                 // 멜로디 쪽에 화음이 이미 있으면 근음만
  else if (ts.num === 3 && ts.den === 4) id = 'bassChord';      // 왈츠 (쿵-짝-짝)
  else if (isCompound(ts)) id = 'arpeggio';                     // 6/8: 8분음표 여섯 개 펼침
  else if (bpm <= SLOW_BPM) id = 'arpeggio';
  else if (bpm <= FAST_BPM) id = level === 'none' || level === 'sparse' ? 'alberti' : 'bassChord';
  else id = 'beats';
  if (level === 'busy' && !full) id = SIMPLER[id];
  const reason = `${ts.num}/${ts.den}·${Math.round(bpm)} BPM·멜로디 ${ACTIVITY_LABEL[level]}${full ? '(화음 있음)' : ''}`;
  return { id, reason };
};

// --- 음 배치 (ACCOMP_PLAN.md 4장) ---

// 코드의 음과 중요도 (rank가 작을수록 먼저 남김):
//   0 = 3도 (3도가 없는 코드는 sus의 4·2도, 11) / 1 = 7도·6도 / 2 = 변한 5도(b5, #5), 13도, 변한 9도(b9, #9)
//   3 = 그 밖의 9·11 / 4 = 근음 / 5 = 완전5도
export const chordTones = (chord) => {
  const q = qualityOf(chord.quality);
  if (!q || chord.quality === NC) return [];
  const rootPc = pitchClassOf(chord.root);
  const hasThird = q.degrees.includes(3);
  const tones = q.intervals.map((iv, i) => {
    const deg = q.degrees[i];
    let rank = 3;
    if (deg === 3 || (!hasThird && (deg === 4 || deg === 2 || deg === 11))) rank = 0;
    else if (deg === 7 || deg === 6) rank = 1;
    else if (deg === 5) rank = mod12(iv) === 7 ? 5 : 2;
    else if (deg === 13 || (deg === 9 && mod12(iv) !== 2)) rank = 2;
    else if (deg === 1) rank = 4;
    return { pc: mod12(rootPc + iv), rank, deg, order: i };
  });
  const seen = new Set();
  return tones.sort((a, b) => a.rank - b.rank || a.order - b.order).filter((t) => (seen.has(t.pc) ? false : seen.add(t.pc)));
};

// lo ~ hi 안에서 음이름이 pc인 음 높이들
const pitchesOfPc = (pc, lo, hi) => {
  const out = [];
  for (let p = lo + mod12(pc - lo); p <= hi; p += 12) out.push(p);
  return out;
};

// 앞 화음에서 움직인 정도: 각 음이 가장 가까운 앞 음까지 거리 + 앞 음마다 가장 가까운 새 음까지 거리
const moveCost = (cand, prev) => {
  const near = (p, set) => Math.min(...set.map((q) => Math.abs(p - q)));
  return cand.reduce((a, p) => a + near(p, prev), 0) + prev.reduce((a, q) => a + near(q, cand), 0);
};

// 위 화음 음 (닫힌 배치): pcs(중요한 것부터)를 lo ~ hi 안 한 옥타브 안에 놓는 자리 중 앞 화음에서 가장 적게 움직인 것.
// 다 못 놓으면 덜 중요한 음부터 뺌. 하나도 못 놓으면 []
const voiceUpper = (pcs, lows, hi, prev) => {
  for (let n = pcs.length; n >= 1; n -= 1) {
    const use = pcs.slice(0, n);
    for (const lo of lows) {
      const options = use.map((pc) => pitchesOfPc(pc, lo, hi));
      if (options.some((o) => o.length === 0)) continue;
      let best = null;
      let bestCost = Infinity;
      const walk = (k, picked) => {
        if (k === options.length) {
          const s = [...picked].sort((a, b) => a - b);
          if (s.at(-1) - s[0] > UPPER_SPAN) return;
          const cost = prev && prev.length
            ? moveCost(s, prev)
            : Math.abs(s.reduce((a, p) => a + p, 0) / s.length - Math.min(UPPER_HOME, (lo + hi) / 2));
          if (cost < bestCost - 1e-9 || (Math.abs(cost - bestCost) < 1e-9 && s[0] < best[0])) {
            best = s;
            bestCost = cost;
          }
          return;
        }
        options[k].forEach((p) => {
          picked.push(p);
          walk(k + 1, picked);
          picked.pop();
        });
      };
      walk(0, []);
      if (best) return best;
    }
  }
  return [];
};

// 베이스: 음이름 pc를 E2 ~ D#3 안에서 앞 베이스와 가장 가깝게 (앞이 없으면 G2 근처, 같으면 낮은 쪽)
const chooseBass = (pc, prevBass) => {
  const home = prevBass ?? BASS_HOME;
  return pitchesOfPc(pc, BASS_LOW, BASS_HIGH)
    .sort((a, b) => Math.abs(a - home) - Math.abs(b - home) || a - b)[0];
};

// 코드 하나의 배치: { bass, upper: [낮은 음부터], arp: [펼침화음 음들], roles: Map(pc → rank) }
//   ceiling: 위 화음 음의 위 끝 (멜로디에서 정함), prev: 앞 코드의 배치 (성부 진행)
export const voiceChord = (chord, { ceiling = UPPER_HIGH, prev = null } = {}) => {
  const tones = chordTones(chord);
  if (tones.length === 0) return null;
  const bassPc = chord.bass ? pitchClassOf(chord.bass) : pitchClassOf(chord.root);
  const hi = Math.min(UPPER_HIGH, ceiling);
  // 위 화음 음: 베이스와 다른 음이름 중 중요한 셋 (모자라면 베이스 음이름을 채움, G7 = B F D).
  // 자리가 모자라 줄일 때는 뒤에서부터 (베이스 음이름이 먼저 빠짐)
  const pcs = [...tones.filter((t) => t.pc !== bassPc), ...tones.filter((t) => t.pc === bassPc)].slice(0, MAX_UPPER).map((t) => t.pc);
  let bass = chooseBass(bassPc, prev ? prev.bass : null);
  const upperFor = (b) => {
    const lows = [...new Set([Math.max(UPPER_LOW, b + bassGap(b)), Math.max(UPPER_LOW_MIN, b + bassGap(b))])];
    return voiceUpper(pcs, lows, hi, prev ? prev.upper : null);
  };
  let upper = upperFor(bass);
  // 멜로디가 낮아 위 화음이 두 음도 안 들어가면 베이스를 한 옥타브 내려 자리를 만듦
  if (upper.length < Math.min(2, pcs.length) && bass - 12 >= BASS_LOW) {
    const lower = upperFor(bass - 12);
    if (lower.length > upper.length) {
      bass -= 12;
      upper = lower;
    }
  }
  const roles = new Map(tones.map((t) => [t.pc, t.rank]));
  const slash = bassPc !== pitchClassOf(chord.root);
  // 펼침화음이 위 끝에 걸려 잘리면 베이스를 한 옥타브 내려 다 들어가게 (E2 아래로는 안 내림)
  let arp = arpTones(tones, bass, hi, slash);
  if (arp.length < 4 && bass - 12 >= BASS_LOW) {
    const lower = arpTones(tones, bass - 12, hi, slash);
    if (lower.length > arp.length) arp = lower;
  }
  return { bass, upper, arp, alberti: albertiTones(tones, bassPc, hi), roles, hi };
};

// 펼침화음 음: 베이스 위로 5도 → (7·6도, 없으면 근음) → 3도를 차례로 바로 위에 (C: C3 G3 C4 E4 = 근음-5도-옥타브-10도).
// 슬래시 코드는 베이스 위로 근음 → 5도 → 3도 (C/E: E2 C3 G3 E4, 낮은 곳에서 3도로 붙지 않게). 위 끝(hi)을 넘는 음부터는 뺌
const arpTones = (tones, bass, hi, slash) => {
  const fifth = tones.find((t) => t.deg === 5);
  const middle = tones.find((t) => t.rank === 1) || tones.find((t) => t.deg === 1);
  const root = tones.find((t) => t.deg === 1);
  const third = tones.find((t) => t.rank === 0);
  const out = [bass];
  for (const t of (slash ? [root, fifth, third] : [fifth, middle, third]).filter(Boolean)) {
    const p = out.at(-1) + 1 + mod12(t.pc - (out.at(-1) + 1));
    if (p > hi) break;
    out.push(p);
  }
  return out;
};

// 알베르티 음 [낮은 음, 가운데, 높은 음]: 베이스 음이름을 C3 ~ B3에 두고 그 바로 위에 중요한 화음 음 둘 (닫힌 배치,
// C: C3 E3 G3 → C3 G3 E3 G3). 위 끝을 넘으면 한 옥타브 내림(E2까지). 그래도 안 되면 null (베이스 + 위 화음으로 대신)
const albertiTones = (tones, bassPc, hi) => {
  const others = tones.filter((t) => t.pc !== bassPc).slice(0, 2).map((t) => t.pc);
  if (others.length === 0) return null;
  for (const low of [pitchesOfPc(bassPc, UPPER_LOW_MIN, UPPER_LOW_MIN + 11)[0], pitchesOfPc(bassPc, 40, 51)[0]]) {
    const above = others.map((pc) => low + 1 + mod12(pc - (low + 1))).sort((a, b) => a - b);
    if (above.at(-1) <= hi) return [low, ...above];
  }
  return null;
};

// --- 패턴 → 시각과 음 ---

// 마디 안 [a, b)에서 칸이 시작하는 시각: a와, 마디 시작(ms)부터 unit 간격 격자 중 a 뒤의 것
const positions = (a, b, ms, unit) => {
  const out = [a];
  if (!Number.isFinite(unit)) return out;
  for (let t = ms + Math.ceil((a - ms + 1) / unit) * unit; t < b; t += unit) out.push(t);
  return out;
};

// 펼침화음 한 묶음의 순서: 위로 펼쳤다 내려옴을 묶음 길이만큼 (음 4개: 6칸 0 1 2 3 2 1, 4칸 0 1 2 3)
const arpCycle = (count, groupLen) => {
  if (count <= 1) return Array(groupLen).fill(0);
  const wave = [...Array(count).keys(), ...[...Array(count - 2).keys()].map((k) => count - 2 - k)];
  return [...Array(groupLen).keys()].map((i) => wave[i % wave.length]);
};

// 마디 하나에 걸친 코드 조각 [a, b)의 반주: [{ abs, pitches, ticks, chordEvent }]
//   chordEvent: 화음을 한꺼번에 치는 칸 (멜로디와 같은 음이름의 3·7도를 뺄 수 있는 칸)
const partEvents = (pattern, { a, b, ms, ts }, v) => {
  const beat = beatOf(ts);
  const unit = { block: Infinity, beats: beat, bassChord: beat }[pattern] ?? EIGHTH;
  const pos = positions(a, b, ms, unit);
  // 알베르티: 자기 닫힌 배치(없으면 베이스 + 위 화음 맨 위 두 음)
  const [low, mid, top] = v.alberti
    || [v.bass, v.upper.length >= 2 ? v.upper.at(-2) : v.bass, v.upper.at(-1)];
  const groupLen = isCompound(ts) || (ts.num === 3 && ts.den === 4) ? 6 : 4;
  const cycle = arpCycle(v.arp.length, groupLen);
  return pos.map((t, i) => {
    const ticks = (pos[i + 1] ?? b) - t;
    let pitches;
    let chordEvent = false;
    switch (pattern) {
      case 'block':
      case 'beats':
        pitches = [v.bass, ...v.upper];
        chordEvent = true;
        break;
      case 'bassChord':
        pitches = i === 0 || v.upper.length === 0 ? [v.bass] : [...v.upper];
        chordEvent = i > 0;
        break;
      case 'alberti':
        pitches = top === undefined ? [low] : [[low], [top], [mid], [top]][i % 4];
        break;
      case 'arpeggio':
        pitches = [v.arp[cycle[i % groupLen]]];
        break;
      case 'rootEighths':
        pitches = v.bass + 12 <= v.hi ? [v.bass, v.bass + 12] : [v.bass];
        break;
      default:
        pitches = [v.bass];
    }
    return { abs: t, pitches, ticks, chordEvent };
  });
};

// --- 전체 ---

// 반주 음 계획. opts: { bpm, pattern: 'auto' | 패턴 id, start, end (절대 tick, 기본 곡 전체) }
// 반환 { notes: [{ abs, pitch, ticks }], groups: [{ fromMeasure, toMeasure, pattern, reason }] } (마디 번호는 0부터)
export const planAccompaniment = (score, { bpm = 120, pattern = AUTO_PATTERN, start = 0, end = Infinity } = {}) => {
  const want = PATTERN_IDS.has(pattern) ? pattern : AUTO_PATTERN;
  const starts = buildMeasureStarts(score);
  const melody = melodyNotes(score);
  const { buckets, measureOf } = bucketByMeasure(melody, starts);
  const songEnd = starts.at(-1);
  const from = Math.max(0, start);
  const to = Math.min(songEnd, end);

  // 자동: 4마디 묶음마다 하나 (같은 묶음은 같은 패턴, ACCOMP_PLAN.md 3장 5)
  const groupCache = new Map();
  const groupChoice = (mi) => {
    const g = Math.floor(mi / GROUP_MEASURES);
    if (!groupCache.has(g)) {
      const first = g * GROUP_MEASURES;
      const last = Math.min(score.length, first + GROUP_MEASURES) - 1;
      const gs = Math.max(from, starts[first]);
      const ge = Math.min(to, starts[last + 1]);
      const notes = buckets.slice(first, last + 1).flat();
      const activity = melodyActivity([...new Set(notes)], gs, ge, last - first + 1);
      const choice = want === AUTO_PATTERN
        ? choosePattern({ ts: getTimeSig(score[first]), bpm, activity })
        : { id: want, reason: '직접 고름' };
      groupCache.set(g, { fromMeasure: first, toMeasure: last, pattern: choice.id, reason: choice.reason, used: false });
    }
    return groupCache.get(g);
  };

  const out = [];
  let prev = null;
  chordSpans(score).forEach((span) => {
    const s = Math.max(span.start, from);
    const e = Math.min(span.end, to);
    if (e <= s) return;
    const near = [...new Set(buckets.slice(measureOf(s), measureOf(e - 1) + 1).flat())];
    const low = lowestTop(near, s, e);
    const v = voiceChord(span.chord, { ceiling: low === null ? UPPER_HIGH : low - MELODY_GAP, prev });
    if (!v) return;
    prev = v;
    // 1박 이하로 짧은 코드는 그 코드만 블록 (패턴을 중간에 자르지 않음)
    const short = span.end - span.start <= beatOf(getTimeSig(score[measureOf(span.start)]));
    for (let mi = measureOf(s); mi < score.length && starts[mi] < e; mi += 1) {
      const a = Math.max(s, starts[mi]);
      const b = Math.min(e, starts[mi + 1]);
      if (b <= a) continue;
      const group = groupChoice(mi);
      group.used = true;
      const ts = getTimeSig(score[mi]);
      partEvents(short ? 'block' : group.pattern, { a, b, ms: starts[mi], ts }, v).forEach((ev) => {
        const melTop = topAt(buckets[mi], ev.abs);
        let pitches = ev.pitches;
        // 멜로디와 같은 음이름의 3·7도(6도)는 반주 쪽에서 뺌 (화음 칸에서, 다른 음이 남을 때만)
        if (ev.chordEvent && melTop !== null) {
          const kept = pitches.filter((p) => p === v.bass || !(mod12(p) === mod12(melTop) && (v.roles.get(mod12(p)) ?? 9) <= 1));
          if (kept.some((p) => p !== v.bass) || !pitches.some((p) => p !== v.bass)) pitches = kept;
        }
        // 같은 순간에 시작하는 멜로디 음과 같은 높이는 넣지 않음
        const taken = new Set(buckets[mi].filter((n) => n.start === ev.abs).map((n) => n.pitch));
        [...new Set(pitches)].filter((p) => !taken.has(p)).forEach((pitch) => out.push({ abs: ev.abs, pitch, ticks: ev.ticks }));
      });
    }
  });
  out.sort((x, y) => x.abs - y.abs || x.pitch - y.pitch);
  const groups = [...groupCache.values()].filter((g) => g.used).sort((x, y) => x.fromMeasure - y.fromMeasure)
    .map(({ fromMeasure, toMeasure, pattern: p, reason }) => ({ fromMeasure, toMeasure, pattern: p, reason }));
  return { notes: out, groups };
};

// --- 악보에 합치기 ---
//
// 한 비트(열)는 두 오선을 합친 리듬이다: 비트 길이는 다음 비트 시작을 넘지 않고, 그보다 긴 음은 sustain으로 자기 길이를 든다.
// 반주를 넣거나 빼면 열이 생기고 없어지므로, 바뀐 곳 둘레의 비트 길이를 다시 맞춘다 (settle).

const partsOf = (beat) => beat.notes.map((note) => ({ note, len: note.sustain || beat.duration }));

// [start, end)에서 시작하는 비트에서 반주 음(acc)을 뺌. 반주만 있던 비트는 없어지고, 남은 음은 자기 길이를 들고 감 (parts)
const stripAccompaniment = (score, start, end) => {
  let removed = 0;
  const items = [];
  flatten(score).forEach(({ abs, beat }) => {
    if (abs < start || abs >= end || !beat.notes.some((n) => n.acc)) {
      items.push({ abs, beat });
      return;
    }
    const parts = partsOf(beat).filter((p) => !p.note.acc);
    removed += beat.notes.length - parts.length;
    if (parts.length > 0) items.push({ abs, beat, parts });
  });
  return { items, removed };
};

// 비트 길이 맞추기. 바뀐 비트(parts가 있음)와 [start, end) 둘레의 비트는 음들 중 가장 짧은 길이,
// 나머지는 원래 길이. 어느 쪽이든 다음 비트 시작에서 자름 (엇박 멜로디 앞에 반주 비트가 생겨도 겹치지 않게).
//   반주를 넣을 때 짧아진 멜로디 비트는 반주를 빼면 원래 길이로 돌아감
const settle = (items, start, end) => {
  const sorted = [...items].sort((x, y) => x.abs - y.abs);
  return sorted.map((it, i) => {
    const next = sorted[i + 1];
    const gap = next ? next.abs - it.abs : Infinity;
    const near = (it.abs >= start && it.abs < end) || (it.abs < start && next && next.abs >= start);
    const parts = it.parts || partsOf(it.beat);
    const base = (it.parts || near) && parts.length > 0 ? Math.min(...parts.map((p) => p.len)) : it.beat.duration;
    const duration = Math.min(base, gap);
    if (!it.parts && duration === it.beat.duration) return { abs: it.abs, beat: it.beat };
    return {
      abs: it.abs,
      beat: {
        ...it.beat,
        duration,
        notes: parts.map(({ note, len }) => {
          const n = { ...note };
          delete n.sustain;
          if (len > duration) n.sustain = len;
          return n;
        }),
      },
    };
  });
};

// 반주 음을 악보에 합침 → { score, added }. [start, end)에서 시작하는 이전 반주 음(acc)은 먼저 지움 (멜로디는 안 건드림).
//   같은 순간의 기존 비트에 더하고(같은 높이가 이미 있으면 뺌), 없으면 새 비트. 비트 길이는 settle
export const applyAccompaniment = (score, notes, { start = 0, end = Infinity } = {}) => {
  const { items } = stripAccompaniment(score, start, end);
  const byAbs = new Map(items.map((it) => [it.abs, it]));
  let added = 0;
  notes.forEach(({ abs, pitch, ticks }) => {
    let target = byAbs.get(abs);
    if (!target) {
      target = { abs, beat: { time: 0, duration: ticks, notes: [] }, parts: [] };
      byAbs.set(abs, target);
      items.push(target);
    }
    if (!target.parts) target.parts = partsOf(target.beat);
    if (target.parts.some((p) => !p.note.mute && p.note.pitch === pitch)) return;
    target.parts.push({ note: { pitch, acc: true }, len: ticks });
    added += 1;
  });
  return { score: layout(score, settle(items, start, end)), added };
};

// [start, end)에서 시작하는 반주 음만 지움 → { score, removed }. 멜로디 비트는 반주를 넣기 전 길이로
export const clearAccompaniment = (score, { start = 0, end = Infinity } = {}) => {
  const { items, removed } = stripAccompaniment(score, start, end);
  if (removed === 0) return { score, removed };
  return { score: layout(score, settle(items, start, end)), removed };
};

// 계획 + 합치기: { score, added, groups }
export const accompany = (score, opts = {}) => {
  const { notes, groups } = planAccompaniment(score, opts);
  const { score: out, added } = applyAccompaniment(score, notes, opts);
  return { score: out, added, groups };
};

// 반주 줄의 버튼 상태: [start, end)에 걸친 코드가 있는지, 그 안에서 시작하는 반주 음 수
export const accompanyScope = (score, { start = 0, end = Infinity } = {}) => ({
  hasChords: chordSpans(score).some((s) => s.start < end && s.end > start),
  accNotes: flatten(score).reduce((sum, { abs, beat }) => (abs >= start && abs < end ? sum + beat.notes.filter((n) => n.acc).length : sum), 0),
});

// 상태 줄 알림. 자동이면 묶음을 이웃한 같은 패턴끼리 합쳐 "1~4마디 알베르티, 5~8마디 베이스 + 화음",
// 3갈래가 넘으면 패턴별 마디 수. 패턴이 하나면 그 이유(이유가 다 같을 때)
export const accompanySummary = ({ added, groups, pattern }) => {
  const head = `반주 ${added}음을 넣었습니다`;
  if (pattern !== AUTO_PATTERN || groups.length === 0) return `${head}: ${patternLabel(groups[0]?.pattern || pattern)}`;
  const runs = [];
  groups.forEach((g) => {
    const last = runs.at(-1);
    if (last && last.pattern === g.pattern && last.toMeasure + 1 === g.fromMeasure) {
      last.toMeasure = g.toMeasure;
      last.reasons.add(g.reason);
    } else {
      runs.push({ ...g, reasons: new Set([g.reason]) });
    }
  });
  if (runs.length === 1) {
    const [r] = runs;
    return `${head}: ${patternLabel(r.pattern)} (자동${r.reasons.size === 1 ? `: ${r.reason}` : ''})`;
  }
  const span = (r) => (r.fromMeasure === r.toMeasure ? `${r.fromMeasure + 1}마디` : `${r.fromMeasure + 1}~${r.toMeasure + 1}마디`);
  if (runs.length <= 3) return `${head} (자동): ${runs.map((r) => `${span(r)} ${patternLabel(r.pattern)}`).join(', ')}`;
  const count = new Map();
  runs.forEach((r) => count.set(r.pattern, (count.get(r.pattern) || 0) + r.toMeasure - r.fromMeasure + 1));
  return `${head} (자동): ${[...count].map(([p, n]) => `${patternLabel(p)} ${n}마디`).join(', ')}`;
};
