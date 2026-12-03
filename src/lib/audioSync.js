// 원곡 같이 재생: 악보 위치(tick) ↔ 원곡 소리 시각(초)
//
// 노래 → MIDI 변환 도구(web_tab_server의 tab-extract --sync-json)가 만든 "맞춤 정보" JSON을 읽는다.
//   { version: 1, source: '노래.mp3', bpm, beats_per_bar, warped, audio_start, beat_times: [초, ...] }
//   - beat_times[k]: MIDI의 k번째 4분음표 박(0부터)이 원곡의 몇 초인지. 사람이 친 곡은 템포가 흔들려서
//     BPM 하나로 계산하면 점점 어긋나므로 박마다 시각을 받는다. 사이는 선형으로, 처음·끝 바깥은 처음·마지막 간격으로 잇는다
//   - warped: false면 박에 맞춰 시간을 펴지 않은 MIDI (MIDI의 초 = 원곡의 초). beat_times 없이 bpm으로 계산
//
// MIDI를 악보로 바꿀 때 시작을 자르지 않으므로(midiToScore.js) 악보의 tick / TPQ = MIDI의 박 번호다.
//
// 사이트 안에서 쓰는 형태 (원곡 source.sync에 저장, 브라우저 저장소와 악보 파일에 같이 들어감)
//   { audioName, bpm, beatTimes: [초, ...], offset }
//   - audioName: 맞춤 정보가 만들어진 소리 파일 이름 (없으면 null)
//   - beatTimes가 비어 있으면 "MIDI 0초 = 원곡 0초"로 bpm만 씀 (맞춤 정보 없이 소리만 연 경우 포함)
//   - offset: 귀로 맞추는 미세 조정(초). +면 원곡이 그만큼 늦게 나옴

import { TPQ } from './scoreModel.js';

export const SYNC_VERSION = 1;
export const MAX_SYNC_OFFSET = 5;    // 미세 조정 한계 (초)
export const SYNC_OFFSET_STEP = 0.01;

const isFiniteNumber = (v) => typeof v === 'number' && Number.isFinite(v);
// 처음부터 끝까지 시각이 늘어나야 함 (같은 시각 두 박은 나눗셈이 안 됨)
const isIncreasing = (arr) => arr.every((t, i) => isFiniteNumber(t) && (i === 0 || t > arr[i - 1]));

export const clampOffset = (v) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  const clamped = Math.min(MAX_SYNC_OFFSET, Math.max(-MAX_SYNC_OFFSET, n));
  return Math.round(clamped * 1000) / 1000;
};

// 변환 도구의 맞춤 정보 JSON(파싱한 객체) → 사이트 형태. 읽을 수 없으면 null
export const parseSyncJson = (raw) => {
  if (!raw || typeof raw !== 'object' || raw.version !== SYNC_VERSION) return null;
  if (!isFiniteNumber(raw.bpm) || raw.bpm <= 0) return null;
  const audioName = typeof raw.source === 'string' && raw.source ? raw.source : null;
  if (raw.warped === false) return { audioName, bpm: raw.bpm, beatTimes: [], offset: 0 };
  if (!Array.isArray(raw.beat_times) || raw.beat_times.length < 2 || !isIncreasing(raw.beat_times)) return null;
  return { audioName, bpm: raw.bpm, beatTimes: [...raw.beat_times], offset: 0 };
};

// 저장해 둔 source.sync를 다시 읽음. 없거나 망가졌으면 "MIDI 0초 = 원곡 0초, fallbackBpm"
export const normalizeSync = (sync, fallbackBpm) => {
  const bpm = isFiniteNumber(fallbackBpm) && fallbackBpm > 0 ? fallbackBpm : 120;
  const empty = { audioName: null, bpm, beatTimes: [], offset: 0 };
  if (!sync || typeof sync !== 'object') return empty;
  const beatTimes = Array.isArray(sync.beatTimes) && sync.beatTimes.length >= 2 && isIncreasing(sync.beatTimes) ? sync.beatTimes : [];
  return {
    audioName: typeof sync.audioName === 'string' && sync.audioName ? sync.audioName : null,
    bpm: isFiniteNumber(sync.bpm) && sync.bpm > 0 ? sync.bpm : bpm,
    beatTimes,
    offset: clampOffset(sync.offset),
  };
};

// 원곡(source)의 맞춤 정보. 맞춤 정보가 없으면 MIDI의 첫 템포로
export const syncOfSource = (source) => normalizeSync(source && source.sync, source && source.tempos && source.tempos.length ? source.tempos[0].bpm : null);

// 맞춤 정보 → 바꾸는 함수 묶음
//   timeOfBeat(박 번호, 소수 가능) → 원곡 초, beatOfTime(원곡 초) → 박 번호
//   timeAtTick(악보 tick) → 원곡 초, tickAtTime(원곡 초) → 악보 tick
//   원곡 초는 미세 조정(offset)이 반영된 값: 악보 위치에서 "들려줄 원곡 지점"
export const makeTimeMap = (sync) => {
  const offset = sync.offset || 0;
  const beats = sync.beatTimes;
  let timeOfBeat;
  let beatOfTime;
  if (beats.length >= 2) {
    const n = beats.length;
    const first = beats[1] - beats[0];
    const last = beats[n - 1] - beats[n - 2];
    timeOfBeat = (b) => {
      if (b <= 0) return beats[0] + b * first - offset;
      if (b >= n - 1) return beats[n - 1] + (b - (n - 1)) * last - offset;
      const i = Math.floor(b);
      return beats[i] + (b - i) * (beats[i + 1] - beats[i]) - offset;
    };
    beatOfTime = (sec) => {
      const t = sec + offset;
      if (t <= beats[0]) return (t - beats[0]) / first;
      if (t >= beats[n - 1]) return n - 1 + (t - beats[n - 1]) / last;
      let lo = 0;
      let hi = n - 1;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (beats[mid] <= t) lo = mid; else hi = mid;
      }
      return lo + (t - beats[lo]) / (beats[hi] - beats[lo]);
    };
  } else {
    const secPerBeat = 60 / sync.bpm;
    timeOfBeat = (b) => b * secPerBeat - offset;
    beatOfTime = (sec) => (sec + offset) / secPerBeat;
  }
  return {
    timeOfBeat,
    beatOfTime,
    timeAtTick: (tick) => timeOfBeat(tick / TPQ),
    tickAtTime: (sec) => beatOfTime(sec) * TPQ,
  };
};
