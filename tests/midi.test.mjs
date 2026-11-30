// 실행: npm test (tests/README.md 참고)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
// @tonejs/midi는 CommonJS라 Node에서는 require로 꺼냄 (midiImport.js 쪽은 support/register-midi-shim.mjs가 연결)
const { Midi } = createRequire(import.meta.url)('@tonejs/midi');
import { parseMidi, summarizeTrack, countMeasures, pitchName } from '../src/lib/midiImport.js';
import { serializeScore, loadScoreData, createEmptyScore } from '../src/lib/scoreModel.js';

// --- 테스트용 MIDI 만들기 (ppq 480) ---
const m = new Midi();
m.header.name = 'Test Song';
m.header.tempos.push({ ticks: 0, bpm: 100 }, { ticks: 480 * 6, bpm: 120 });   // 3/4 두 마디 뒤 템포 변경
m.header.timeSignatures.push({ ticks: 0, timeSignature: [3, 4] });
m.header.update();
const conductor = m.addTrack(); conductor.name = 'Conductor';                   // 음 없는 트랙
const piano = m.addTrack(); piano.name = 'Piano'; piano.instrument.number = 0;
[60, 64, 67].forEach(p => piano.addNote({ midi: p, ticks: 0, durationTicks: 960, velocity: 0.8 }));   // C 화음 (2박)
[62, 65, 69, 72].forEach(p => piano.addNote({ midi: p, ticks: 480, durationTicks: 480 }));            // 겹치는 4음 → 동시 최대 7
piano.addNote({ midi: 84, ticks: 1440, durationTicks: 7 });                                           // 아주 짧은 음 (480ppq 7틱 → 48ppq 0.7 → 1)
const bass = m.addTrack(); bass.name = '  '; bass.channel = 1; bass.instrument.number = 33;
bass.addNote({ midi: 36, ticks: 0, durationTicks: 1440 }); bass.addNote({ midi: 43, ticks: 1440 * 3, durationTicks: 1440 });
const drums = m.addTrack(); drums.name = 'Drums'; drums.channel = 9;
for (let i = 0; i < 6; i++) drums.addNote({ midi: i % 2 ? 38 : 36, ticks: i * 480, durationTicks: 120 });
const bytes = m.toArray();
fs.writeFileSync(new URL('./fixtures/test_song.mid', import.meta.url), bytes);

// --- 파싱 ---
const src = parseMidi(bytes, 'test_song.mid');
assert.equal(src.title, 'Test Song');
assert.equal(src.originalPpq, 480);
assert.equal(src.tracks.length, 3, 'conductor track dropped');
assert.deepEqual(src.tracks.map(t => t.name), ['Piano', '트랙 2', 'Drums']);        // 이름 없는 트랙
assert.deepEqual(src.tracks.map(t => t.channel), [1, 2, 10]);
assert.deepEqual(src.tracks.map(t => t.isDrum), [false, false, true]);
assert.equal(src.tracks[0].instrument, 'acoustic grand piano');
assert.equal(src.tracks[1].instrument, 'electric bass (finger)');
assert.equal(src.tracks[2].instrument, 'drums');
// 480ppq → 48: 960 → 96, 480 → 48
const p = src.tracks[0].notes;
assert.deepEqual(p.slice(0, 3).map(n => [n.pitch, n.tick, n.duration]), [[60, 0, 96], [64, 0, 96], [67, 0, 96]]);
assert.equal(p[0].velocity, 101);                                                     // 파일에는 정수로 저장: floor(0.8 × 127)
assert.deepEqual(p.at(-1), { pitch: 84, tick: 144, duration: 1, velocity: p.at(-1).velocity });   // 짧은 음도 1틱
assert.deepEqual(src.tempos, [{ tick: 0, bpm: 100 }, { tick: 288, bpm: 120 }]);
assert.deepEqual(src.timeSignatures, [{ tick: 0, num: 3, den: 4 }]);
assert.equal(src.durationTicks, 576);                                                // 베이스 마지막 음 432 + 144
assert.equal(countMeasures(src), 4);                                                 // 576 / 144
// 요약
assert.deepEqual(summarizeTrack(src.tracks[0]), { noteCount: 8, lowest: 60, highest: 84, maxPolyphony: 7 });
assert.deepEqual(summarizeTrack(src.tracks[1]), { noteCount: 2, lowest: 36, highest: 43, maxPolyphony: 1 });
assert.equal(pitchName(60), 'C4'); assert.equal(pitchName(40), 'E2'); assert.equal(pitchName(61), 'C#4');

// 붙어 있는 음(끝 = 다음 시작)은 겹친 것으로 세지 않음
assert.equal(summarizeTrack({ notes: [{ pitch: 60, tick: 0, duration: 48 }, { pitch: 62, tick: 48, duration: 48 }] }).maxPolyphony, 1);

// 템포·박자 정보가 없는 파일 → 120, 4/4
const bare = new Midi(); const t = bare.addTrack(); t.addNote({ midi: 60, ticks: 0, durationTicks: 480 });
bare.header.tempos.length = 0;
const s2 = parseMidi(bare.toArray(), 'bare.midi');
assert.equal(s2.title, 'bare'); assert.deepEqual(s2.timeSignatures, [{ tick: 0, num: 4, den: 4 }]);
assert.equal(s2.tempos.length, 1);

// 음이 하나도 없는 파일, 깨진 파일
const empty = new Midi(); empty.addTrack();
assert.throws(() => parseMidi(empty.toArray(), 'e.mid'), /NO_NOTES/);
assert.throws(() => parseMidi(new Uint8Array([1, 2, 3, 4, 5]), 'bad.mid'));
fs.writeFileSync(new URL('./fixtures/broken.mid', import.meta.url), new Uint8Array([0x4d, 0x54, 0x68, 0x64, 1, 2, 3]));

// 저장 / 불러오기에 원곡 포함
const saved = JSON.parse(JSON.stringify(serializeScore(createEmptyScore(), 90, src)));
assert.equal(saved.version, 3); assert.equal(saved.source.tracks.length, 3);
const back = loadScoreData(saved);
assert.deepEqual(back.source, src);
assert.equal(loadScoreData(serializeScore(createEmptyScore(), 90)).source, null);
assert.equal(loadScoreData({ ...saved, source: { tracks: 'x' } }).source, null);    // 깨진 원곡은 무시
console.log('midiImport: all tests passed');
