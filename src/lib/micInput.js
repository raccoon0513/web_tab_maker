// 마이크 단음 입력의 브라우저 쪽 (MIC_PLAN.md 5장): 마이크 열기 → 표본 받기(AudioWorklet) → pitchDetect.js 계산
//
// 계산(음 높이 찾기, 음 나누기)은 pitchDetect.js. 여기는 브라우저 장치와 시각 맞추기만.
// 시각은 모두 오디오 시계(ctx.currentTime)로 넘김: 표본 묶음마다 worklet의 currentTime(그 묶음 첫 표본의 시각)을 같이 받아
// 처음 묶음의 시각 + 흐름 안 시각(pitchDetect의 프레임 time)으로 계산.

import { createPitchStream, createNoteTracker, midiOfFreq, MIN_RMS } from './pitchDetect.js';

// worklet: 마이크 표본을 1024개씩 모아 메인으로 보냄 (첫 표본의 오디오 시각과 같이)
// 따로 파일을 두지 않고 글자로 만들어 Blob 주소로 읽음 (빌드 설정 없이 배포 경로에서도 그대로 동작)
const WORKLET_SOURCE = `
class MicCapture extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(2048); this.n = 0; this.t0 = 0; }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch && ch.length) {
      if (this.n + ch.length > this.buf.length) this.send();
      if (this.n === 0) this.t0 = currentTime;
      this.buf.set(ch, this.n);
      this.n += ch.length;
      if (this.n >= 1024) this.send();
    }
    return true;
  }
  send() {
    if (this.n === 0) return;
    this.port.postMessage({ time: this.t0, samples: this.buf.slice(0, this.n) });
    this.n = 0;
  }
}
registerProcessor('mic-capture', MicCapture);
`;

const loadedContexts = new WeakSet();
const loadWorklet = async (ctx) => {
  if (loadedContexts.has(ctx)) return;
  const url = URL.createObjectURL(new Blob([WORKLET_SOURCE], { type: 'application/javascript' }));
  try {
    await ctx.audioWorklet.addModule(url);
    loadedContexts.add(ctx);
  } finally {
    URL.revokeObjectURL(url);
  }
};

// 마이크를 열고 음을 받기 시작함
//   onNote({ start, end, pitch }): 끝난 음 (오디오 시계 초)
//   onLevel({ time, rms, midi, active }): 프레임마다(16ms) 그 프레임 시각(오디오 시계 초), 소리 크기, 그 순간 높이(MIDI 소수, 없으면 null),
//     지금 울리는 음({ start, pitch } 또는 null)
// 반환 { inputLatency(초), flush() → 울리던 음을 끝내고 [음], close() }
// 실패하면 예외 (권한 거부 NotAllowedError, 마이크 없음 NotFoundError, 지원 안 함 등)
export const startMicInput = async (ctx, { onNote, onLevel }) => {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('이 브라우저는 마이크를 지원하지 않습니다 (https 주소에서만 됨)');
  if (!ctx.audioWorklet) throw new Error('이 브라우저는 AudioWorklet을 지원하지 않습니다');
  // 음악 소리가 망가지지 않게 브라우저의 에코 제거·잡음 제거·자동 음량은 끔 (그래서 이어폰이 필요)
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
  });
  let source = null;
  let node = null;
  let mute = null;
  const stopTracks = () => stream.getTracks().forEach((t) => t.stop());
  try {
    await loadWorklet(ctx);
    source = ctx.createMediaStreamSource(stream);
    node = new AudioWorkletNode(ctx, 'mic-capture', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
    // 출력이 이어져 있어야 처리되는 브라우저가 있어서 소리 0으로 스피커에 이음 (마이크 소리는 들리지 않음)
    mute = ctx.createGain();
    mute.gain.value = 0;
    source.connect(node);
    node.connect(mute);
    mute.connect(ctx.destination);
  } catch (e) {
    stopTracks();
    throw e;
  }

  const tracker = createNoteTracker();
  let streamStart = null;   // 첫 묶음 첫 표본의 오디오 시각
  const feed = createPitchStream({
    inputRate: ctx.sampleRate,
    onFrame: (frame) => {
      const fr = { ...frame, time: streamStart + frame.time };
      tracker.push(fr).forEach(onNote);
      onLevel({ time: fr.time, rms: fr.rms, midi: fr.freq && fr.rms >= MIN_RMS ? midiOfFreq(fr.freq) : null, active: tracker.active() });
    },
  });
  node.port.onmessage = (e) => {
    if (streamStart === null) streamStart = e.data.time;
    feed(e.data.samples);
  };

  const settings = stream.getAudioTracks()[0]?.getSettings?.() || {};
  let closed = false;
  return {
    inputLatency: typeof settings.latency === 'number' ? settings.latency : 0,
    flush: () => tracker.flush(),
    close: () => {
      if (closed) return;
      closed = true;
      node.port.onmessage = null;
      try { source.disconnect(); node.disconnect(); mute.disconnect(); } catch { /* 이미 끊김 */ }
      stopTracks();
    },
  };
};

// 소리 크기(rms) → 0~1 막대 길이 (-60dB = 0, 0dB = 1)
export const levelOfRms = (rms) => Math.max(0, Math.min(1, (20 * Math.log10(Math.max(rms, 1e-6)) + 60) / 60));
