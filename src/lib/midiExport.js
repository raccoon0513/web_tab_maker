// 악보 → MIDI 파일
//
// MIDI에는 "어느 줄로 쳤는지"를 넣을 자리가 없다. 그래서 기타 악보는 MIDI 기타 장비의 관례처럼
// 줄마다 채널을 나눠 담는다. 이 사이트에서 다시 가져오면 채널을 보고 줄을 되살린다 (midiImport.js).
//
//   채널 1    1번 줄 음 + 줄이 없는 음(빨간 음)     스틸 기타 소리
//   채널 2~6  2~6번 줄 음                          스틸 기타 소리
//   채널 7    뮤트. 음 높이 = 그 줄의 개방현        뮤트 기타 소리
//
// 피아노 악보는 전부 채널 1 (피아노 소리). 다른 프로그램에서 열면 보통 MIDI와 같다.
// @tonejs/midi는 트랙 하나에 채널 하나라서, 쓰는 채널마다 트랙을 하나씩 만든다.
//
// 그 밖에 담는 것: BPM, 마디마다 바뀌는 박자, 붙임줄(이어진 비트는 한 음으로), sustain(그 음의 실제 길이),
// 코드 기호(그 박에 글자 표시 marker로 이름: 'GM7', 'C/E'. 다시 가져오면 원곡의 코드로 읽음).
// 세기는 악보에 없으므로 모두 같은 값.

import { Midi } from '@tonejs/midi';
import { TPQ, buildMeasureStarts, getTimeSig, sameTimeSig } from './scoreModel.js';
import { MUTE_CHANNEL, scoreToNoteEvents } from './scoreNotes.js';
import { flattenChords, chordName } from './chords.js';

// 악보 → 음 목록은 scoreNotes.js (기타 솔로 편곡도 같이 씀). 예전처럼 여기서도 가져다 쓸 수 있게 다시 내보냄
export { MUTE_CHANNEL, scoreToNoteEvents };

export const MIDI_PPQ = 480;                 // 내보내는 파일의 해상도 (보통 쓰는 값)
const TICK_SCALE = MIDI_PPQ / TPQ;           // 우리 tick(4분음표 = 48) → MIDI tick
const VELOCITY = 0.8;

// General MIDI 악기 번호 (0부터)
const PROGRAM = { guitar: 25, mute: 28, piano: 0 }; // 스틸 기타, 뮤트 기타, 그랜드 피아노

const trackNameOf = (channel, instrument) => {
  if (instrument === 'piano') return 'Piano';
  return channel === MUTE_CHANNEL ? 'Guitar mute' : `Guitar string ${channel}`;
};

// 반환: MIDI 파일 바이트 (Uint8Array). 음이 하나도 없으면 null
export const scoreToMidi = (measures, bpm, instrument = 'guitar') => {
  const events = scoreToNoteEvents(measures, instrument);
  if (events.length === 0) return null;

  const midi = new Midi();
  midi.header.tempos.push({ ticks: 0, bpm });
  // 박자: 첫 마디, 그리고 앞 마디와 달라지는 곳마다
  const starts = buildMeasureStarts(measures);
  measures.forEach((m, mi) => {
    const sig = getTimeSig(m);
    if (mi === 0 || !sameTimeSig(sig, getTimeSig(measures[mi - 1]))) {
      midi.header.timeSignatures.push({ ticks: starts[mi] * TICK_SCALE, timeSignature: [sig.num, sig.den] });
    }
  });
  // 코드 기호: 첫 트랙(지휘 트랙)의 marker
  flattenChords(measures).forEach(({ abs, chord }) => {
    midi.header.meta.push({ type: 'marker', text: chordName(chord), ticks: abs * TICK_SCALE });
  });
  midi.header.update();

  const channels = [...new Set(events.map((e) => e.channel))].sort((a, b) => a - b);
  channels.forEach((channel) => {
    const track = midi.addTrack();
    track.name = trackNameOf(channel, instrument);
    track.channel = channel - 1; // 라이브러리는 0부터
    track.instrument.number = instrument === 'piano' ? PROGRAM.piano : channel === MUTE_CHANNEL ? PROGRAM.mute : PROGRAM.guitar;
    events.filter((e) => e.channel === channel).forEach((e) => {
      track.addNote({
        midi: e.pitch,
        ticks: e.start * TICK_SCALE,
        durationTicks: Math.max(1, (e.end - e.start) * TICK_SCALE),
        velocity: VELOCITY,
      });
    });
  });
  return midi.toArray();
};
