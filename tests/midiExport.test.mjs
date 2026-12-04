// 실행: npm test (tests/README.md 참고)
// MIDI 내보내기 → 다시 가져오기 → 기타/피아노 악보로 변환이 줄·뮤트·붙임줄·박자를 지키는지
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const { Midi } = createRequire(import.meta.url)('@tonejs/midi');
import { scoreToMidi, scoreToNoteEvents, MIDI_PPQ } from '../src/lib/midiExport.js';
import { parseMidi } from '../src/lib/midiImport.js';
import { sourceToScore } from '../src/lib/midiToScore.js';
import { fretOf } from '../src/lib/guitar.js';
import { assignStrings } from '../src/lib/stringPlacement.js';
import { makeMeasure } from '../src/lib/scoreModel.js';

// --- 시험용 기타 악보: 4/4 한 마디 + 3/4 한 마디 ---
const m1 = makeMeasure(1, { num: 4, den: 4 });
const m2 = makeMeasure(2, { num: 3, den: 4 });
m1.beats.push(
  // E 코드 일부 + 6번 줄 뮤트
  { time: 0, duration: 48, notes: [{ pitch: 64, string: 1 }, { pitch: 59, string: 2 }, { pitch: 56, string: 3 }, { string: 6, mute: true }] },
  // 2번 줄 8프렛, 다음 마디로 붙임줄
  { time: 96, duration: 96, notes: [{ pitch: 67, string: 2 }], tieId: 't1' },
);
m2.beats.push(
  { time: 0, duration: 48, notes: [{ pitch: 67, string: 2 }], tieId: 't1' },
  // 줄 없는 빨간 음 (E2보다 낮음) + 4번 줄 sustain
  { time: 48, duration: 48, notes: [{ pitch: 30 }, { pitch: 52, string: 4, sustain: 96 }] },
);
const guitarScore = [m1, m2];

// 펼친 음: 붙임줄은 한 음(96 + 48), sustain은 그 길이, 뮤트는 채널 7 + 6번 줄 개방현(40)
const ev = scoreToNoteEvents(guitarScore, 'guitar');
const tie = ev.find((e) => e.pitch === 67);
assert.deepEqual(tie, { channel: 2, pitch: 67, start: 96, end: 96 + 96 + 48 });
assert.deepEqual(ev.find((e) => e.channel === 7), { channel: 7, pitch: 40, start: 0, end: 48 });
assert.deepEqual(ev.find((e) => e.pitch === 52), { channel: 4, pitch: 52, start: 192 + 48, end: 192 + 48 + 96 });
assert.equal(ev.find((e) => e.pitch === 30).channel, 1, 'stringless note on channel 1');
assert.equal(ev.length, 7);

// --- 파일로 ---
const bytes = scoreToMidi(guitarScore, 110, 'guitar');
fs.mkdirSync(new URL('./output/', import.meta.url), { recursive: true });
fs.writeFileSync(new URL('./output/export_guitar.mid', import.meta.url), bytes);
const raw = new Midi(bytes);
assert.equal(raw.header.ppq, MIDI_PPQ);
assert.deepEqual(raw.tracks.map((t) => t.channel + 1), [1, 2, 3, 4, 7]); // 줄 없는 음 → 1, 6번 줄은 뮤트뿐 → 7
assert.deepEqual(raw.tracks.map((t) => t.instrument.number), [25, 25, 25, 25, 28]);
assert.deepEqual(raw.header.timeSignatures.map((t) => [t.ticks, ...t.timeSignature]), [[0, 4, 4], [192 * 10, 3, 4]]);
assert.equal(Math.round(raw.header.tempos[0].bpm), 110);

// --- 다시 가져오기: 줄 정보 트랙 하나로 묶임 ---
const src = parseMidi(bytes, 'export_guitar.mid');
assert.equal(src.tracks.length, 1);
const gt = src.tracks[0];
assert.equal(gt.hasStrings, true);
assert.equal(gt.name, '기타 (줄 정보)');
assert.deepEqual(gt.channels, [1, 2, 3, 4, 7]);
assert.equal(gt.id, 1);
const at = (tick, pitch) => gt.notes.find((n) => n.tick === tick && n.pitch === pitch);
assert.equal(at(0, 64).string, 1);
assert.equal(at(0, 59).string, 2);
assert.deepEqual({ s: at(0, 40).string, m: at(0, 40).mute }, { s: 6, m: true });
assert.equal(at(96, 67).duration, 144, 'tie became one note');
assert.equal(at(240, 30).string, undefined, 'stringless stays stringless');
assert.equal(at(240, 52).duration, 96);

// --- 기타 악보로: 원래 TAB과 같음 ---
const tabOf = (measures) => measures.map((m) => m.beats.map((b) => [b.time, b.duration, b.tieId ? 'tie' : '',
  b.notes.map((n) => (n.string != null ? `${n.string}:${fretOf(n)}` : `p${n.pitch}`)).sort().join(' ')].join('|')));
const g = sourceToScore(src, { trackIds: [1], grid: 16, instrument: 'guitar' });
const placed = assignStrings(g.measures);
assert.equal(placed.unplaced, 1, 'E2 아래 음은 빨간 음으로');
assert.deepEqual(placed.measures.map((m) => m.timeSig), [{ num: 4, den: 4 }, { num: 3, den: 4 }]);
assert.equal(g.bpm, 110);
assert.deepEqual(tabOf(placed.measures), tabOf(guitarScore));
assert.equal(placed.measures[1].beats[1].notes.find((n) => n.pitch === 52).sustain, 96);

// 피아노 악보로: 뮤트는 빠지고, 줄 정보는 남음
const pianoFromGuitar = sourceToScore(src, { trackIds: [1], grid: 16, instrument: 'piano' });
const pnotes = pianoFromGuitar.measures.flatMap((m) => m.beats.flatMap((b) => b.notes));
assert.ok(pnotes.every((n) => !n.mute));
assert.equal(pnotes.find((n) => n.pitch === 64).string, 1);
assert.equal(pianoFromGuitar.noteCount, 6);

// --- 피아노 악보 내보내기: 채널 1 하나, 줄 정보로 읽지 않음 ---
const pianoScore = [makeMeasure(1)];
pianoScore[0].beats.push({ time: 0, duration: 96, notes: [{ pitch: 48 }, { pitch: 64, string: 1 }, { pitch: 67 }] });
const pbytes = scoreToMidi(pianoScore, 90, 'piano');
const praw = new Midi(pbytes);
assert.deepEqual(praw.tracks.map((t) => [t.channel, t.instrument.number, t.notes.length]), [[0, 0, 3]]);
const psrc = parseMidi(pbytes, 'p.mid');
assert.equal(psrc.tracks[0].hasStrings, undefined);
assert.equal(scoreToMidi([makeMeasure(1)], 120, 'guitar'), null, 'empty score');

// --- 보통 MIDI를 줄 정보로 잘못 읽지 않음 ---
const make = (tracks) => {
  const m = new Midi();
  m.header.tempos.push({ ticks: 0, bpm: 120 }); m.header.update();
  tracks.forEach(({ ch, prog, pitches }) => {
    const t = m.addTrack(); t.channel = ch - 1; t.instrument.number = prog;
    pitches.forEach((p, i) => t.addNote({ midi: p, ticks: i * 480, durationTicks: 480 }));
  });
  return parseMidi(m.toArray(), 'x.mid');
};
// 피아노(채널 1) + 플루트(채널 2, 2번 줄 음역 안): 기타 소리가 아니고 줄 채널이 하나뿐 → 그대로 두 트랙
const flute = make([{ ch: 1, prog: 0, pitches: [60, 62] }, { ch: 2, prog: 73, pitches: [72, 74] }]);
assert.equal(flute.tracks.length, 2);
assert.ok(flute.tracks.every((t) => !t.hasStrings));
// 줄 채널 음역 밖 음이 있으면 그대로
const outOfRange = make([{ ch: 2, prog: 25, pitches: [40] }, { ch: 3, prog: 25, pitches: [55] }]);
assert.equal(outOfRange.tracks.length, 2);
// MIDI 기타 녹음처럼 악기 번호가 없어도 줄 채널 셋 이상이면 줄 정보로
const midiGuitar = make([{ ch: 1, prog: 0, pitches: [64] }, { ch: 2, prog: 0, pitches: [60] }, { ch: 3, prog: 0, pitches: [57] }, { ch: 6, prog: 0, pitches: [43] }]);
assert.equal(midiGuitar.tracks.length, 1);
assert.deepEqual(midiGuitar.tracks[0].notes.map((n) => n.string), [6, 3, 2, 1]); // 같은 순간, 낮은 음부터
// 드럼은 따로 남음
const withDrums = make([{ ch: 2, prog: 25, pitches: [60] }, { ch: 10, prog: 0, pitches: [36] }]);
assert.deepEqual(withDrums.tracks.map((t) => [t.hasStrings || false, t.isDrum]), [[true, false], [false, true]]);

// --- 같은 순간 같은 줄에 소리 나는 음과 뮤트가 겹치면 뮤트를 버림 ---
const clash = make([{ ch: 3, prog: 25, pitches: [57] }, { ch: 7, prog: 28, pitches: [55] }]);
const clashScore = sourceToScore(clash, { trackIds: [1], grid: 16, instrument: 'guitar' });
assert.deepEqual(clashScore.measures[0].beats[0].notes, [{ pitch: 57, string: 3 }]);

// --- 코드 기호: 내보낼 때 marker 글자, 다시 가져오면 원곡의 코드 → 악보로 변환하면 코드 기호 ---
const chordScore = [makeMeasure(1, { num: 4, den: 4 }), makeMeasure(2, { num: 3, den: 4 })];
chordScore[0].beats.push({ time: 0, duration: 48, notes: [{ pitch: 60 }] });
chordScore[0].chords = [{ time: 0, root: 'C', quality: 'maj', bass: 'E' }, { time: 96, root: 'Bb', quality: 'm7b5' }];
chordScore[1].chords = [{ time: 48, quality: 'NC' }];
const chordMidi = new Midi(scoreToMidi(chordScore, 100, 'piano'));
assert.deepEqual(chordMidi.header.meta.map((e) => [e.type, e.text, e.ticks]),
  [['marker', 'C/E', 0], ['marker', 'Bbm7(b5)', 96 * MIDI_PPQ / 48], ['marker', 'N.C.', (192 + 48) * MIDI_PPQ / 48]]);
const chordSource = parseMidi(scoreToMidi(chordScore, 100, 'piano'), 'chords.mid');
assert.deepEqual(chordSource.chords, [
  { tick: 0, root: 'C', quality: 'maj', bass: 'E' }, { tick: 96, root: 'Bb', quality: 'm7b5' }, { tick: 240, quality: 'NC' },
]);
const chordBack = sourceToScore(chordSource, { trackIds: chordSource.tracks.map((t) => t.id), grid: 16, instrument: 'piano' });
assert.equal(chordBack.measures.length, 2);
assert.deepEqual(chordBack.measures[0].chords, chordScore[0].chords);
assert.deepEqual(chordBack.measures[1].chords, chordScore[1].chords);
// 코드 이름이 아닌 글자 표시(구간 이름)는 버리고, 코드가 없으면 chords 필드도 없음
const marked = new Midi();
marked.header.meta.push({ type: 'marker', text: 'Verse', ticks: 0 }, { type: 'text', text: 'Am', ticks: 480 }, { type: 'lyrics', text: 'C', ticks: 960 });
marked.addTrack().addNote({ midi: 60, ticks: 0, durationTicks: 480 });
assert.deepEqual(parseMidi(marked.toArray(), 'marked.mid').chords, [{ tick: 48, root: 'A', quality: 'm' }]);
assert.equal('chords' in parseMidi(scoreToMidi(guitarScore, 100, 'guitar'), 'g.mid'), false);

console.log('midiExport: all tests passed');
