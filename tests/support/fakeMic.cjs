// 마이크 화면 테스트가 함께 쓰는 가짜 마이크 (MIC_PLAN.md)
//   크롬은 --use-file-for-fake-audio-capture로 준 소리 파일을 마이크처럼 되풀이해서 넣어 줌 (마이크를 연 순간부터)
//   writeMelodyWav(파일): 2초 되풀이 = A3, C4, E4 (각 0.45초 + 쉼 0.05초), 그다음 0.5초 쉼. 48000Hz 16비트 한 채널
//   fakeMicArgs(파일): 크롬 실행 인자 (마이크 허용 창 없이, 가짜 장치, 그 파일)
const fs = require('fs');

const RATE = 48000;
const MELODY = [57, 60, 64];
const NOTE_SEC = 0.45;
const NOTE_GAP_SEC = 0.5;   // 음 시작 간격
const LOOP_SEC = 2;

const writeMelodyWav = (file) => {
  const n = RATE * LOOP_SEC;
  const pcm = new Int16Array(n);
  MELODY.forEach((midi, k) => {
    const f = 440 * 2 ** ((midi - 69) / 12);
    const from = Math.round(k * NOTE_GAP_SEC * RATE);
    const len = Math.round(NOTE_SEC * RATE);
    for (let i = 0; i < len; i += 1) {
      const t = i / RATE;
      const env = Math.min(1, t / 0.005, (len - i) / RATE / 0.005); // 앞뒤 5ms 부드럽게 (딸깍 소리 없이)
      const s = Math.sin(2 * Math.PI * f * t) + 0.5 * Math.sin(4 * Math.PI * f * t) + 0.3 * Math.sin(6 * Math.PI * f * t);
      pcm[from + i] = Math.round(0.3 * env * (s / 1.8) * 32767);
    }
  });
  const data = Buffer.from(pcm.buffer);
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVE', 8);
  head.write('fmt ', 12); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
  head.writeUInt32LE(RATE, 24); head.writeUInt32LE(RATE * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34);
  head.write('data', 36); head.writeUInt32LE(data.length, 40);
  fs.writeFileSync(file, Buffer.concat([head, data]));
};

const fakeMicArgs = (file) => [
  '--autoplay-policy=no-user-gesture-required',
  '--use-fake-ui-for-media-stream',
  '--use-fake-device-for-media-stream',
  `--use-file-for-fake-audio-capture=${file}`,
];

// 악보에 저장된 음 → [{ abs, len, pitch, string, tieId }] (마디를 넘은 붙임줄 묶음은 한 음, 길이는 조각을 합침). 마디 길이는 박자표대로
const scoreNotes = (data) => {
  const out = [];
  let mStart = 0;
  data.measures.forEach((m) => {
    m.beats.forEach((bt) => bt.notes.forEach((n) => {
      const len = n.sustain || bt.duration;
      const head = bt.tieId && out.find((x) => x.tieId === bt.tieId && x.pitch === n.pitch);
      if (head) head.len += len;
      else out.push({ abs: mStart + bt.time, len, pitch: n.pitch, string: n.string, tieId: bt.tieId });
    }));
    mStart += (m.timeSig.num * 192) / m.timeSig.den;
  });
  return out.sort((a, b) => a.abs - b.abs);
};

module.exports = { MELODY, NOTE_GAP_SEC, LOOP_SEC, writeMelodyWav, fakeMicArgs, scoreNotes };
