// 리하모니 따라 바꾸기 (REHARM_PLAN.md 6장, 13·14장): 코드가 바뀌면 손대지 않은 구성음(ct)과 반주(acc)가 새 코드를 따라감.
//   구성음 = 코드 모드에서 "코드 표기만"을 끄고 넣은 음 (ct 표시). 반주는 accompany.js의 followAccompaniment
//
// 구성음 묶음 = 한 비트의 ct 음들 (한 번 넣은 코드). 묶음이 울리는 시간 [abs, abs + 길이)에서 코드가 바뀌었을 때:
//   - 손대지 않았는지: 바꾸기 전 그 자리 코드를 지금 규칙으로 넣었을 때의 음과 같은지
//     (피아노: placedChordPitches의 높이 모음, 어느 옥타브든. 기타: 그 코드의 모양 중 하나, 모양이 없을 때 넣는 기본형도)
//     음 길이가 모두 같고 붙임줄이 아니어야 함
//   - 같으면 묶음을 지우고, 그 시간을 새 코드가 바뀌는 곳에서 나눠 조각마다 새 코드의 구성음 (길이 = 조각, 끼운 코드 경계에서 자름)
//     피아노는 같은 옥타브, 기타는 앞 모양과 가까운 모양 (같은 근음 줄, 비슷한 높이. 울리는 음이 있는 줄을 쓰지 않는 것 먼저)
//   - 다르면 그대로 (손으로 고친 구성음)
// React를 모르는 모듈이다.

import { flatten } from './scoreEdit.js';
import { flattenChords, chordPitches, placedChordPitches, pitchClassOf, NC } from './chords.js';
import { guitarShapes, shapeNotes, sameShapeNotes } from './chordShapes.js';
import { rewriteNotes, followAccompaniment, followSummary } from './accompany.js';
import { STANDARD_TUNING, LOWEST_PITCH, MAX_FRET } from './guitar.js';
import { PIANO_LOWEST, PIANO_HIGHEST } from './tutorial.js';

// 악기 음역 (구성음 넣기와 같음)
const rangeOf = (instrument) => (instrument === 'guitar' ? [LOWEST_PITCH, STANDARD_TUNING[1] + MAX_FRET] : [PIANO_LOWEST, PIANO_HIGHEST]);

const chordKey = (c) => (c ? `${c.root || ''}|${c.quality}|${c.bass || ''}` : '');
// 시각 t에 울리는 코드 (기호 목록에서 t 이하의 마지막). 없으면 null
const chordAtTime = (items, t) => items.reduce((c, it) => (it.abs <= t ? it.chord : c), null);
// [a, b)를 코드가 바뀌는 곳에서 나눔: [{ start, end, chord }]
const segmentsOf = (items, a, b) => {
  const cuts = [a, ...new Set(items.map((it) => it.abs).filter((t) => t > a && t < b)), b];
  return cuts.slice(0, -1).map((t, i) => ({ start: t, end: cuts[i + 1], chord: chordAtTime(items, t) }));
};
// [a, b)에서 두 코드 목록이 한 곳이라도 다른지
const chordsDiffer = (xs, ys, a, b) => {
  const cuts = [a, ...[...xs, ...ys].map((it) => it.abs).filter((t) => t > a && t < b)];
  return cuts.some((t) => chordKey(chordAtTime(xs, t)) !== chordKey(chordAtTime(ys, t)));
};

const sorted = (xs) => [...xs].sort((p, q) => p - q);
const samePitches = (xs, ys) => {
  const a = sorted(xs);
  const b = sorted(ys);
  return a.length === b.length && a.every((p, i) => p === b[i]);
};
const OCTAVES = Array.from({ length: 11 }, (_, k) => k * 12);

// 구성음을 넣은 옥타브(그 C의 높이): 지금 규칙으로 chord를 넣었을 때 pitches와 같아지는 C. 없으면 null
//   음역 끝에서 옮겨진 높이는 여러 옥타브가 같은 결과라, 옮기지 않고 같은 옥타브를 먼저 고름
const placedOctave = (chord, pitches, low, high) => {
  const fits = (c) => samePitches(placedChordPitches(chord, c, low, high), pitches);
  const plain = OCTAVES.find((c) => fits(c) && samePitches(chordPitches(chord, c + pitchClassOf(chord.root)), pitches));
  if (plain != null) return plain;
  return OCTAVES.find(fits) ?? null;
};

// 시각 t에 울리는 음이 있는 기타 줄 (skipAbs 비트의 구성음은 빼고: 바꿀 묶음)
const busyStrings = (score, t, skipAbs) => {
  const busy = new Set();
  flatten(score).forEach(({ abs, beat }) => beat.notes.forEach((n) => {
    if (n.string == null || n.mute || (n.ct && abs === skipAbs)) return;
    if (abs <= t && t < abs + (n.sustain || beat.duration)) busy.add(n.string);
  }));
  return busy;
};

// 기타 운지의 손 자리: 누르는 프렛의 평균(모두 개방현이면 0)과 개방현을 쓰는지
const handOf = (notes) => {
  const frets = notes.map((n) => n.pitch - STANDARD_TUNING[n.string]);
  const pressed = frets.filter((f) => f > 0);
  return { center: pressed.length ? pressed.reduce((a, b) => a + b, 0) / pressed.length : 0, open: frets.some((f) => f === 0) };
};
// 앞 운지 기준: 맨 아래 음, 근음 줄, 손 자리
const refOf = (notes, lowestPitch, bassString) => ({ lowestPitch, bassString, ...handOf(notes) });

// 기타: 새 코드의 모양 중 앞 운지(ref)와 가까운 것의 음. 울리는 음이 있는 줄(busy)을 안 쓰는 모양 먼저, 그래도 겹치면 그 줄 음은 뺌.
//   가까움 = 맨 아래 음 높이 차이 + 근음 줄이 다르면 5 + 누르는 자리 차이 + 개방현을 쓰는지가 다르면 2. 모양이 없으면 null
const guitarNotesFor = (chord, ref, busy) => {
  const shapes = guitarShapes(chord);
  if (shapes.length === 0) return null;
  const cost = (sh) => {
    const notes = shapeNotes(sh);
    const hand = handOf(notes);
    return (notes.some((n) => busy.has(n.string)) ? 1000 : 0)
      + Math.abs(sh.lowestPitch - ref.lowestPitch) + (sh.bassString === ref.bassString ? 0 : 5)
      + Math.abs(hand.center - ref.center) + (hand.open === ref.open ? 0 : 2);
  };
  const best = shapes.map((sh, i) => ({ sh, i, c: cost(sh) })).sort((x, y) => x.c - y.c || x.i - y.i)[0].sh;
  return shapeNotes(best).filter((n) => !busy.has(n.string));
};

// 손대지 않은 구성음 묶음을 새 코드로 → { score, changed, kept } (묶음 수). kept = 코드가 바뀌었는데 그대로 둔 묶음 (손으로 고침)
export const followChordTones = (before, after, { instrument = 'piano' } = {}) => {
  const guitar = instrument === 'guitar';
  const [low, high] = rangeOf(instrument);
  const oldItems = flattenChords(before);
  const newItems = flattenChords(after);
  const groups = flatten(after)
    .filter(({ beat }) => beat.notes.some((n) => n.ct))
    .map(({ abs, beat }) => ({ abs, beat, notes: beat.notes.filter((n) => n.ct) }));
  let score = after;
  let changed = 0;
  let kept = 0;
  groups.forEach(({ abs, beat, notes }) => {
    const lens = notes.map((n) => n.sustain || beat.duration);
    const len = Math.max(...lens);
    if (!chordsDiffer(oldItems, newItems, abs, abs + len)) return;
    const oldChord = chordAtTime(oldItems, abs);
    if (!oldChord || oldChord.quality === NC) return;
    const pitches = notes.map((n) => n.pitch);
    // 손대지 않았는지 + 새 음을 정할 기준 (피아노: 옥타브, 기타: 앞 모양)
    let octave = null;
    let ref = null;
    if (!beat.tieId && lens.every((x) => x === len) && notes.every((n) => !n.mute)) {
      if (guitar) {
        const sh = guitarShapes(oldChord).find((s) => sameShapeNotes(s, notes));
        if (sh) ref = refOf(notes, sh.lowestPitch, sh.bassString);
        else if (notes.every((n) => n.string != null) && placedOctave(oldChord, pitches, low, high) != null) {
          ref = refOf(notes, Math.min(...pitches), Math.max(...notes.map((n) => n.string)));
        }
      } else {
        octave = placedOctave(oldChord, pitches, low, high);
      }
    }
    if (octave == null && ref == null) { kept += 1; return; }
    const add = [];
    let ok = true;
    segmentsOf(newItems, abs, abs + len).forEach(({ start, end, chord }) => {
      if (!chord || chord.quality === NC) return;
      const fresh = guitar
        ? guitarNotesFor(chord, ref, busyStrings(score, start, abs))
        : placedChordPitches(chord, octave, low, high).map((pitch) => ({ pitch }));
      if (!fresh) { ok = false; return; }
      fresh.forEach((n) => add.push({ abs: start, ticks: end - start, note: { ...n, ct: true } }));
    });
    if (!ok) { kept += 1; return; }
    score = rewriteNotes(score, { drop: (n, a) => !!n.ct && a === abs, add, start: abs, end: abs + len }).score;
    changed += 1;
  });
  return { score, changed, kept };
};

// 리하모니 적용 뒤 따라 바꾸기: 구성음 먼저, 그다음 반주 (반주는 바뀐 구성음을 멜로디로 보고 피함)
//   반환 { score, ct: { changed, kept }, acc: { remade, edited, unknown } }
export const followReharm = (before, after, { instrument = 'piano' } = {}) => {
  const ct = followChordTones(before, after, { instrument });
  const acc = followAccompaniment(before, ct.score, { instrument });
  return {
    score: acc.score,
    ct: { changed: ct.changed, kept: ct.kept },
    acc: { remade: acc.remade, edited: acc.edited, unknown: acc.unknown },
  };
};

// 리하모니 알림 끝에 붙일 말 (구성음 → 반주 차례. 바뀐 것도 그대로 둔 것도 없으면 '')
export const reharmFollowSummary = ({ ct, acc }) => {
  let text = '';
  if (ct.changed > 0 && ct.kept > 0) text += ` 구성음은 ${ct.changed}곳을 새 코드로 바꾸고, ${ct.kept}곳은 그대로 두었습니다 (손으로 고친 구성음).`;
  else if (ct.changed > 0) text += ` 구성음 ${ct.changed}곳도 새 코드로 바꿨습니다.`;
  else if (ct.kept > 0) text += ` 구성음 ${ct.kept}곳은 그대로 두었습니다 (손으로 고친 구성음).`;
  return text + followSummary(acc);
};
