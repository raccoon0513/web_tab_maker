import { useState, useEffect, useLayoutEffect, useCallback, useMemo, useRef } from 'react';
import {
  IconPlayFromStart, IconPlayMeasure, IconPlay, IconRecord, IconStop, IconMetronome,
  IconSetLength, IconExtend, IconOpen, IconSave, IconNew, IconSun, IconMoon, IconHelp, IconMidi,
} from './components/Icons';
import { parseMidi, summarizeTrack, countMeasures, pitchName } from './lib/midiImport';
import { VIEW_STAFF, VIEW_BOTH, VIEW_TAB, DEFAULT_NOTATION, LINE_WIDTH, MIN_LINE_WIDTH, pitchLabel, timeToX, tieInfoOf } from './lib/notation';
import ScoreView, { findMeasure, measureSpanY } from './components/ScoreView';
import PianoRoll from './components/PianoRoll';
import KeyboardPanel from './components/KeyboardPanel';
import FretboardPanel from './components/FretboardPanel';
import { buildScoreTimeline, measureTime, measureAt, retimeTimeline } from './lib/tutorial';
import { sourceToScore, GRID_CHOICES, DEFAULT_GRID } from './lib/midiToScore';
import { scoreToMidi, MUTE_CHANNEL } from './lib/midiExport';
import { clearRange, deleteRange, beatSpanAt, nextBeatAfter, tieStartAt, copyRange, pasteAt, duplicateRange, addNoteAt } from './lib/scoreEdit';
import { createNotePlacer } from './lib/pitchDetect';
import { startMicInput } from './lib/micInput';
import MicMeter from './components/MicMeter';
import RecordLatencyDialog from './components/RecordLatencyDialog';
import {
  getAudioCtx, getOutputLatency, resumeAudioCtx, createBus, stopBus,
  playTone, playPercussiveMute, playMetronomeClick, releaseVoice,
  setToneMode, TONE_BASIC, TONE_PLUCK, setPluckBrightness, DEFAULT_PLUCK_BRIGHTNESS,
  setEq, DEFAULT_EQ, EQ_MIN_DB, EQ_MAX_DB,
  decodeAudioFile, playOriginal, fadeOutOriginal, setOriginalVolume, setBusScoreVolume,
  clampRecordLatency,
} from './lib/audio';
import { parseSyncJson, syncOfSource, makeTimeMap, clampOffset, MAX_SYNC_OFFSET, SYNC_OFFSET_STEP } from './lib/audioSync';
import {
  TPQ, DURATION_STEPS, TIME_SIG_DENOMINATORS, MAX_TIME_SIG_NUM,
  getTimeSig, timeSigLength, beatUnitTicks, measureLengthAt, timeSigAt,
  makeMeasure, createEmptyScore, cloneScore, ensureMeasures,
  buildMeasureStarts, toAbs, fromAbs, moveCursor, splitSpanByMeasures,
  loadScoreData, serializeScore, formatBeats,
} from './lib/scoreModel';
import { STANDARD_TUNING as TUNING, LOWEST_PITCH, STRING_COUNT, MAX_FRET, noteOnString, lowestFretString, noteId, findNoteById, fretOf } from './lib/guitar';
import { assignStrings } from './lib/stringPlacement';
import { arrangeForGuitar } from './lib/guitarArrange';
import {
  reduceForGuitar, normalizeConvertOptions, rolesForSource, scoreToSource, SCORE_TRACK_ID,
  GUITAR_MODES, BASS_RHYTHMS, CHORD_NOTE_CHOICES, CHORD_SPANS,
} from './lib/guitarReduce';
import GuitarSwitchDialog from './components/GuitarSwitchDialog';
import { PIANO_LOWEST, PIANO_HIGHEST } from './lib/tutorial';
import {
  chordsOf, chordName, chordAt, setChordAt, flattenChords, layoutChords, transposeChord, ROOT_CHOICES, NC,
  CHORD_QUANTIZE, DEFAULT_CHORD_QUANTIZE, chordUnitTicks, effectiveQuantize, halfMeasureAllowed,
  followDelete, followDuplicate, copyChords, pasteChords, chordPitches, pitchClassOf, withBassPc,
  recognizeChord, defaultNoteName,
} from './lib/chords';
import { guitarShapes, shapeNotes, sameShapeNotes, shapeFromNotes, shapeFromFrets } from './lib/chordShapes';
import { accompany, clearAccompaniment, accompanyScope, accompanySummary, patternsFor, AUTO_PATTERN } from './lib/accompany';
import ChordPanel, { CHORD_PANEL_WIDTH, CHORD_DRAG_TYPE } from './components/ChordPanel';
import { keyAt, keyChanges, keyChoiceId, keyName, parseKeyId, setKeyAt } from './lib/keys';

// --- 상수 모음 ---
const DEFAULT_BPM = 120;
const STORAGE_KEY = 'tabEditorScore';


// 재생 스케줄링: 소리는 이 시간만큼 앞서서만 예약 (긴 곡도 한꺼번에 예약하지 않음)
const SCHEDULE_LOOKAHEAD_SEC = 1.5;
const SCHEDULE_INTERVAL_MS = 100;

// 스트럼: 재생 시 화음을 6번줄 → 1번줄 순서(다운스트로크)로 조금씩 늦게 침
const STRUM_STEP_SEC = 0.012;     // 줄 사이 간격
const STRUM_MAX_RATIO = 0.4;      // 전체 스트럼이 음 길이의 이 비율을 넘지 않게 (빠른 패시지 보호)
const TONE_STORAGE_KEY = 'tabEditorTone';
const BRIGHTNESS_STORAGE_KEY = 'tabEditorToneBrightness';
const EQ_STORAGE_KEY = 'tabEditorEq';

const THEME_STORAGE_KEY = 'tabEditorTheme';
const VIEW_STORAGE_KEY = 'tabEditorView';
// 창 크기를 바꾼 뒤 악보 줄을 다시 나누기까지 기다리는 시간 (끄는 동안 계속 다시 그리지 않게)
const LINE_RESIZE_DELAY_MS = 150;

// 원곡 같이 재생: 원곡 볼륨과 악보 소리 볼륨(0~100). 악보가 아닌 개인 설정이라 따로 저장
const ORIGINAL_MIX_STORAGE_KEY = 'tabEditorOriginalMix';
const DEFAULT_ORIGINAL_MIX = Object.freeze({ original: 100, score: 50 });
const loadOriginalMix = () => {
  try {
    const saved = JSON.parse(localStorage.getItem(ORIGINAL_MIX_STORAGE_KEY));
    const ok = (v) => typeof v === 'number' && v >= 0 && v <= 100;
    if (saved && ok(saved.original) && ok(saved.score)) return { original: saved.original, score: saved.score };
  } catch { /* 저장된 값 없음 */ }
  return { ...DEFAULT_ORIGINAL_MIX };
};
// "원곡 소리 열기"에서 고를 수 있는 파일: 소리 파일 + 맞춤 정보(.json)
const ORIGINAL_ACCEPT = 'audio/*,.mp3,.m4a,.wav,.ogg,.flac,.aac,.opus,.json';
const isSyncFile = (file) => /\.json$/i.test(file.name);
// 원곡 소리 열기 단계를 브라우저 콘솔에 적을 때 붙이는 머리말 (안 열릴 때 어디서 멈췄는지 찾기용)
const ORIGINAL_LOG = '[원곡 소리]';
// 소리 풀기(디코딩)가 이보다 오래 걸리면 원곡 소리 줄과 콘솔에 알림
const SLOW_DECODE_SEC = 10;
const formatMB = (bytes) => `${(bytes / 1048576).toFixed(1)}MB`;
const errorName = (err) => (err && err.name) || '알 수 없는 오류';

const VIEW_TUTORIAL = 'tutorial'; // 튜토: 악보를 피아노 튜토리얼로 (편집 없음, 악보에 음이 있을 때만)
const VIEWS = [
  { id: VIEW_STAFF, label: '오선보' },
  { id: VIEW_BOTH, label: '둘 다' },
  { id: VIEW_TAB, label: 'TAB' },
  { id: VIEW_TUTORIAL, label: '튜토' },
];
const loadView = () => {
  try {
    const saved = localStorage.getItem(VIEW_STORAGE_KEY);
    if (VIEWS.some(v => v.id === saved)) return saved;
  } catch { /* 저장된 값 없음 */ }
  return VIEW_BOTH;
};

// 오선보 종류: 높은음(기타 관례) / 큰보표(피아노). 큰보표는 나누는 음 이상이 위 줄
const NOTATION_STORAGE_KEY = 'tabEditorNotation';
const SPLIT_CHOICES = Array.from({ length: 72 - 36 + 1 }, (_, i) => 72 - i); // C5 ~ C2 (높은 음부터)
const loadNotation = () => {
  try {
    const saved = JSON.parse(localStorage.getItem(NOTATION_STORAGE_KEY));
    if (saved && typeof saved.grand === 'boolean' && SPLIT_CHOICES.includes(saved.split)) return saved;
  } catch { /* 저장된 값 없음 */ }
  return DEFAULT_NOTATION;
};
const STATUS_CLEAR_MS = 4000;

// 저장된 테마, 없으면 운영체제 설정을 따름
const loadTheme = () => {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch { /* 저장된 값 없음 */ }
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
};

const MODES = [
  { id: 'INPUT', label: '입력', key: '`' },
  { id: 'SELECT', label: '선택', key: '`' },
  { id: 'TAB', label: 'TAB 입력', key: ']' },
  { id: 'CHORD', label: '코드', key: 'A, 컴퓨터 건반이 꺼져 있을 때' },
];
const MODE_HINTS = {
  INPUT: '건반으로 음 입력, Ctrl+←→ 옥타브',
  SELECT: '↑↓ 음정, Ctrl+↑↓ 줄 이동, -/= 길이',
  TAB: '숫자 = 프렛, ↑↓ 줄, X 뮤트',
  CHORD: '근음 Z~/ Q~P, 넣기 Enter·끌어다 놓기, 열 클릭 = 그 열의 코드, 기호 클릭 → Delete·↑↓',
};
// 코드 모드: 넣는 자리 단위(코드 퀀타이즈), "코드 표기만" 토글. 브라우저에 기억
const CHORD_QUANTIZE_STORAGE_KEY = 'tabEditorChordQuantize';
const CHORD_SYMBOL_ONLY_STORAGE_KEY = 'tabEditorChordSymbolOnly';
// "코드 같이": 음을 당기거나 밀고 복사·붙여넣을 때, 박자를 바꿀 때 코드 기호도 음과 같이 (CHORD_MODE_PLAN.md 10장)
const CHORD_FOLLOW_STORAGE_KEY = 'tabEditorChordFollow';
// "코드 같이" 알림 끝에 붙일 말 (지움·복제·같이 옮김 중 있는 것만)
const chordFollowNote = ({ removed = 0, copied = 0, moved = 0 }) => {
  const parts = [];
  if (removed) parts.push(`${removed}개 지움`);
  if (copied) parts.push(`${copied}개 복제`);
  if (moved) parts.push(`${moved}개 같이 옮김`);
  return parts.length ? ` 코드 기호 ${parts.join(', ')}.` : '';
};
const loadChordQuantize = () => {
  try {
    const saved = localStorage.getItem(CHORD_QUANTIZE_STORAGE_KEY);
    if (CHORD_QUANTIZE.some(q => q.id === saved)) return saved;
  } catch { /* 저장된 값 없음 */ }
  return DEFAULT_CHORD_QUANTIZE;
};
// 반주 만들기 (ACCOMP_PLAN.md 5장, 12장): 코드 창 반주 줄에서 고른 패턴. 악기마다 따로 브라우저에 기억
const ACCOMP_PATTERN_STORAGE_KEYS = { piano: 'tabEditorAccompPattern', guitar: 'tabEditorAccompPatternGuitar' };
const loadAccompPattern = (inst) => {
  try {
    const saved = localStorage.getItem(ACCOMP_PATTERN_STORAGE_KEYS[inst]);
    if (patternsFor(inst).some(p => p.id === saved)) return saved;
  } catch { /* 저장된 값 없음 */ }
  return AUTO_PATTERN;
};

const loadEq = () => {
  try {
    const saved = JSON.parse(localStorage.getItem(EQ_STORAGE_KEY));
    if (saved && ['low', 'mid', 'high'].every(k => typeof saved[k] === 'number')) return saved;
  } catch { /* 저장된 값 없음 */ }
  return { ...DEFAULT_EQ };
};

// 캐시(localStorage)에서 악보와 BPM 불러오기
const loadCachedData = () => {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const data = loadScoreData(JSON.parse(saved));
      if (data) return data;
      // 읽을 수 없는 형식(예: 더 새 버전에서 저장한 캐시)은 빈 악보로 덮어쓰기 전에 따로 보관
      localStorage.setItem(`${STORAGE_KEY}.unreadable`, saved);
    }
  } catch (e) {
    console.error("캐시 데이터를 읽는 중 오류가 발생했습니다.", e);
  }
  return { measures: createEmptyScore(), bpm: null, source: null, instrument: 'guitar' };
};

const GUITAR_MAX_NOTES = 6; // 기타가 동시에 낼 수 있는 최대 음 수 (원곡 표에서 넘는 트랙을 표시)

// 초 → '1:04'
const formatDuration = (sec) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`;

// 키보드 매핑
const PIANO_MAP = {
  'z' : 48, 's' : 49, 'x' : 50, 'd' : 51, 
  'c' : 52, 'v' : 53, 'g' : 54, 'b' : 55, 
  'h' : 56, 'n' : 57, 'j' : 58, 'm' : 59, 
  ',' : 60, 'l' : 61, '.' : 62, ';' : 63, 
  '/' : 64, 
  'q' : 60, '2' : 61, 'w' : 62, '3' : 63, 
  'e' : 64, 'r' : 65, '5' : 66, 't' : 67, 
  '6' : 68, 'y' : 69, '7' : 70, 'u' : 71, 
  'i' : 72, '9' : 73, 'o' : 74, '0' : 75, 
  'p' : 76, 
};


// 입력 옥타브: 아랫줄(Z) 첫 키가 C 몇인지. PIANO_MAP은 C3 기준
const OCTAVE_STORAGE_KEY = 'tabEditorOctave';
const PIANO_KEYS_STORAGE_KEY = 'tabEditorPianoKeys'; // 컴퓨터 키보드 피아노 입력 켬/끔 ('1' / '0')
const RECORD_LATENCY_STORAGE_KEY = 'tabEditorRecordLatency'; // 녹음 지연 맞춤 (초, 기기마다 달라서 악보가 아니라 브라우저에)
const TAB_ADVANCE_STORAGE_KEY = 'tabEditorTabAdvance';
const GUITAR_CONVERT_STORAGE_KEY = 'tabEditorGuitarConvert';
const TWO_DIGIT_MS = 800; // TAB 입력: 이 시간 안에 두 번째 숫자를 치면 두 자리 프렛 (1 → 2 = 12)
const DEFAULT_OCTAVE = 3;
const MIN_OCTAVE = 1;
const MAX_OCTAVE = 6;
const loadOctave = () => {
  try {
    const n = Number(localStorage.getItem(OCTAVE_STORAGE_KEY));
    if (Number.isInteger(n) && n >= MIN_OCTAVE && n <= MAX_OCTAVE) return n;
  } catch { /* 저장된 값 없음 */ }
  return DEFAULT_OCTAVE;
};
// 기타로 칠 수 있는 음 범위 (6번 줄 개방 E2 ~ 1번 줄 24프렛 E6)
const GUITAR_RANGE = [40, 88];

// --- 마이크 단음 입력 (MIC_PLAN.md) ---
// 녹음 한 번(take)에 넣은 악보 → 그 녹음 번호. 되돌리기 쌓기가 한 녹음을 한 번으로 묶을 때 씀
const recordTakeOf = new WeakMap();
let recordTakeCount = 0;
// mIndex 마디까지 빈 마디를 붙인 악보 (이미 있으면 그대로). 녹음 중 악보면 녹음 번호를 이어 줌:
// 빈 마디 붙이기(진행 바·커서)와 마이크 음이 한 번에 반영될 때 번호가 끊기면 그 녹음이 되돌리기 두 번으로 나뉨
const growScore = (prev, mIndex) => {
  if (mIndex < prev.length) return prev;
  const next = ensureMeasures(cloneScore(prev), mIndex);
  const take = recordTakeOf.get(prev);
  if (take !== undefined) recordTakeOf.set(next, take);
  return next;
};
// 마이크·장치 지연 (초): 메트로놈은 출력 지연만큼 늦게 들리고, 거기에 맞춰 낸 소리는 마이크 지연만큼 늦게 들어옴
const micLatencyOf = (mic) => getOutputLatency() + (mic ? mic.inputLatency : 0);
// 녹음 중 마이크 음을 악보 칸에 맞추는 것 (pitchDetect.js createNotePlacer). 처음 마이크 음이 올 때 만듦
const placerOf = (take, mic) => {
  if (!take.placer) {
    take.placer = createNotePlacer({ tickAt: take.tickAt, originAbs: take.originAbs, step: take.step, latencySec: micLatencyOf(mic) + take.extraLatency });
  }
  return take.placer;
};
const micErrorText = (e) => {
  if (e && e.name === 'NotAllowedError') return '마이크를 쓸 수 없습니다 (브라우저에서 마이크 허용이 꺼져 있음).';
  if (e && e.name === 'NotFoundError') return '마이크를 찾지 못했습니다.';
  return `마이크를 열지 못했습니다 (${(e && (e.message || e.name)) || '알 수 없는 오류'}).`;
};

// 음표 길이 버튼: Bravura(악보 글꼴)의 음표 기호. DURATION_STEPS와 같은 순서
const DURATION_BUTTONS = [
  { glyph: '\uE1D9', label: '16분음표' },
  { glyph: '\uE1D7', label: '8분음표' },
  { glyph: '\uE1D5', label: '4분음표' },
  { glyph: '\uE1D3', label: '2분음표' },
  { glyph: '\uE1D2', label: '온음표' },
];
const DOT_GLYPH = '\uE1E7';


// 회전 노브: 위아래로 드래그해서 값 변경, 더블클릭하면 기본값
//    포커스를 받지 않으므로 스페이스바 등 단축키에 영향 없음
const KNOB_SIZE = 20;
const KNOB_DRAG_PX = 150; // 이만큼 드래그하면 전체 범위를 돎
const Knob = ({ label, value, min, max, defaultValue, onChange, title }) => {
  const dragRef = useRef(null);
  const ratio = (value - min) / (max - min);
  const angle = (-135 + ratio * 270) * (Math.PI / 180);
  const r = KNOB_SIZE / 2;
  const tipX = r + Math.sin(angle) * (r - 4);
  const tipY = r - Math.cos(angle) * (r - 4);

  const onPointerDown = (e) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { y: e.clientY, value };
  };
  const onPointerMove = (e) => {
    if (!dragRef.current) return;
    const delta = ((dragRef.current.y - e.clientY) / KNOB_DRAG_PX) * (max - min);
    const next = Math.round(Math.min(max, Math.max(min, dragRef.current.value + delta)));
    if (next !== value) onChange(next);
  };
  const onPointerUp = () => { dragRef.current = null; };

  return (
    <div
      className="eq-knob"
      title={`${title} (드래그: 조절, 더블클릭: 기본값 ${defaultValue > 0 ? '+' : ''}${defaultValue}dB)`}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
      onDoubleClick={() => onChange(defaultValue)}
      style={{ display: 'flex', alignItems: 'center', gap: '3px', cursor: 'ns-resize', userSelect: 'none', touchAction: 'none' }}
    >
      <svg className="eq-knob-dial" width={KNOB_SIZE} height={KNOB_SIZE}>
        <circle cx={r} cy={r} r={r - 1} style={{ fill: 'var(--chrome-3)', stroke: value === 0 ? 'var(--line)' : 'var(--accent)' }} strokeWidth="1.5" />
        <line x1={r} y1={r} x2={tipX} y2={tipY} style={{ stroke: 'var(--text)' }} strokeWidth="2" strokeLinecap="round" />
      </svg>
      <span className="eq-knob-value" style={{ fontSize: '11px', color: 'var(--muted)', minWidth: '27px', fontVariantNumeric: 'tabular-nums' }}>
        {label} {value > 0 ? '+' : ''}{value}
      </span>
    </div>
  );
};

// 원곡(MIDI에서 가져온 음) 정보: 제목, 템포, 박자, 길이, 트랙 표
// 변환할 트랙 기본값: 드럼을 뺀 전부
const defaultConvertTracks = (source) => (source ? source.tracks.filter(t => !t.isDrum).map(t => t.id) : []);

// 줄 정보 트랙의 채널 목록: [1,2,3,4,5,6,7] → '1~7', [1,3,7] → '1, 3, 7'
const formatChannels = (chs) => {
  const contiguous = chs.every((c, i) => i === 0 || c === chs[i - 1] + 1);
  return contiguous && chs.length > 2 ? `${chs[0]}~${chs.at(-1)}` : chs.join(', ');
};

// 원곡 패널의 "기타 변환" 옵션 줄: 편곡 방식, 솔로 편곡이면 멜로디·베이스 트랙, 베이스 리듬, 화음 음 수·간격
const GuitarConvertOptions = ({ source, options, onChange }) => {
  const solo = options.mode === 'solo';
  const roles = rolesForSource(options, source);
  const pitched = source.tracks.filter(t => !t.isDrum);
  // 선택 상자를 고른 뒤 포커스를 풀어야 단축키(건반 입력 등)가 다시 악보로 감
  const select = (key, value, label, choices, parse = (v) => v, extraTitle) => (
    <label className="source-option" title={extraTitle}>
      {label}
      <select className="input-box" aria-label={`기타 변환 ${label}`} value={value} disabled={key !== 'mode' && !solo}
        onChange={(e) => { onChange(key, parse(e.target.value)); e.target.blur(); }}>
        {choices.map(c => <option key={c.id} value={c.id} title={c.title}>{c.label}</option>)}
      </select>
    </label>
  );
  const trackChoices = [{ id: 'auto', label: '자동' }, ...pitched.map(t => ({ id: t.id, label: t.name }))];
  const trackId = (v) => (v === 'auto' ? 'auto' : Number(v));
  return (
    <div className="source-options" role="group" aria-label="기타 변환 옵션">
      <span className="source-options-title">기타 변환</span>
      {select('mode', options.mode, '편곡', GUITAR_MODES, (v) => v, GUITAR_MODES.find(m => m.id === options.mode).title)}
      {select('melody', roles.melody, '멜로디', trackChoices, trackId,
        '자동: 이름에 Vocal·Lead 등이 들어간 트랙, 없으면 그 순간 가장 높은 음')}
      {select('bass', roles.bass, '베이스', trackChoices, trackId,
        '자동: 멜로디가 아닌 음 중 그 박에서 가장 낮은 음')}
      {select('bassRhythm', options.bassRhythm, '베이스 리듬', BASS_RHYTHMS, (v) => v,
        '베이스를 치는 박. 강박: 4/4면 1·3박')}
      {select('chordNotes', options.chordNotes, '화음', CHORD_NOTE_CHOICES.map(n => ({ id: n, label: `${n}음` })), Number,
        '멜로디와 베이스 사이에 넣는 화음 음 수')}
      {select('chordSpan', options.chordSpan, '화음 간격', CHORD_SPANS, (v) => v,
        '이 간격마다 화음을 고름 (같은 화음이면 이어서 울림)')}
    </div>
  );
};

// 원곡 패널의 "원곡 소리" 줄: 원곡 소리 파일과 맞춤 정보(.json)를 열고, 같이 재생 켜기·볼륨·미세 조정
//   audio: 열어 둔 소리 { name, duration } (메모리에만 있어 새로고침하면 없음), sync: 이 원곡의 맞춤 정보 (audioSync.js)
//   note: 읽는 중이거나 못 열었을 때의 알림 { kind: 'busy' | 'error', text, slow } (없으면 null)
const OriginalAudioRow = ({ audio, sync, note, on, onToggle, mix, onMixChange, onOffsetChange, onOpen }) => {
  // 맞춤 조정 입력칸: 입력하는 동안의 글자("-", "0." 같은 중간 상태 포함). null이면 저장된 값을 보여줌
  const [offsetText, setOffsetText] = useState(null);
  const typeOffset = (text) => {
    setOffsetText(text);
    const n = Number(text);
    if (text.trim() !== '' && Number.isFinite(n)) onOffsetChange(n);
  };
  // ↑↓로 0.01초씩
  const stepOffset = (dir) => {
    const next = clampOffset(sync.offset + dir * SYNC_OFFSET_STEP);
    setOffsetText(null);
    onOffsetChange(next);
  };
  const slider = (key, label, title) => (
    <label className="source-option" title={title}>
      {label}
      <input className="tone-slider" type="range" min="0" max="100" value={mix[key]} aria-label={`${label} 볼륨`}
        onChange={(e) => onMixChange(key, Number(e.target.value))} onPointerUp={(e) => e.currentTarget.blur()} />
    </label>
  );
  return (
    <div className="source-audio" role="group" aria-label="원곡 소리">
      <span className="source-options-title">원곡 소리</span>
      <label className="tool-button source-audio-open" title="소리 파일(mp3 등)과 변환 도구가 만든 맞춤 정보(.json)를 함께 고를 수 있음">
        원곡 소리 열기
        <input type="file" multiple accept={ORIGINAL_ACCEPT} style={{ display: 'none' }} onChange={onOpen}
          onClick={() => console.info(`${ORIGINAL_LOG} 파일 고르는 창을 엽니다`)} />
      </label>
      <span className="source-audio-name">
        {note && note.kind === 'busy'
          ? <span className="source-audio-busy">원곡 소리 읽는 중… {note.text}{note.slow && ` (${SLOW_DECODE_SEC}초 넘게 걸리는 중)`}</span>
          : audio
            ? <><b>{audio.name}</b> {formatDuration(audio.duration)}</>
            : (sync.audioName ? <span className="source-audio-missing">{sync.audioName}을(를) 다시 열어 주세요</span> : '소리 파일 없음')}
      </span>
      <span className="source-audio-sync" title="맞춤 정보: 악보의 박마다 원곡의 몇 초인지 (노래 → MIDI 변환 도구의 --sync-json)">
        {sync.beatTimes.length > 0 ? `맞춤 정보: 박 ${sync.beatTimes.length}개` : '맞춤 정보 없음 (MIDI 0초 = 원곡 0초, BPM으로 맞춤)'}
      </span>
      <label className="source-option">
        <input type="checkbox" checked={on && !!audio} disabled={!audio} onChange={(e) => { onToggle(e.target.checked); e.target.blur(); }} />
        같이 재생
      </label>
      {slider('original', '원곡', '원곡 소리 크기')}
      {slider('score', '악보 소리', '원곡과 같이 재생할 때 악보 소리 크기 (0이면 원곡만)')}
      <label className="source-option" title={`+면 원곡이 늦게, -면 일찍 나옴. ↑↓로 ${SYNC_OFFSET_STEP}초씩 (±${MAX_SYNC_OFFSET}초까지)`}>
        맞춤 조정
        <input className="input-box source-audio-offset" type="text" inputMode="decimal"
          value={offsetText ?? String(sync.offset)} aria-label="원곡 맞춤 조정 (초)"
          onChange={(e) => typeOffset(e.target.value)}
          onBlur={() => setOffsetText(null)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
            else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); stepOffset(e.key === 'ArrowUp' ? 1 : -1); }
          }} />
        초
      </label>
      {note && note.kind === 'error' && <span className="source-audio-error" role="alert">{note.text}</span>}
    </div>
  );
};

const SourcePanel =({ source, onClear, convertTrackIds, onToggleTrack, grid, onGridChange, onConvert, guitarOptions, onGuitarOptionChange, original }) => {
  const firstTempo = source.tempos[0].bpm;
  const firstSig = source.timeSignatures[0];
  const tempoChanges = source.tempos.length - 1;
  const sigChanges = source.timeSignatures.length - 1;

  return (
    <section className="source-panel" aria-label="원곡">
      <div className="source-head">
        <span className="source-title">원곡 <b>{source.title}</b></span>
        <span className="source-stat">템포 <b>{firstTempo}</b>{tempoChanges > 0 && ` (${tempoChanges}번 바뀜)`}</span>
        <span className="source-stat">박자 <b>{firstSig.num}/{firstSig.den}</b>{sigChanges > 0 && ` (${sigChanges}번 바뀜)`}</span>
        <span className="source-stat">길이 <b>{countMeasures(source)}마디</b>, {formatDuration(source.durationSec)}</span>
        <span className="spacer" />
        <label className="source-grid" title="음의 시작과 길이를 이 음표 단위에 맞춤">
          격자
          <select className="input-box" value={grid} onChange={(e) => { onGridChange(Number(e.target.value)); e.target.blur(); }} aria-label="변환 격자">
            {GRID_CHOICES.map(g => <option key={g.id} value={g.id}>{g.label}</option>)}
          </select>
        </label>
        <button className="tool-button source-convert" onClick={() => onConvert('piano')} disabled={convertTrackIds.length === 0}
          title="체크한 트랙을 합쳐 피아노 악보로 만듦 (지금 악보를 덮어씀)">피아노 악보로 변환</button>
        <button className="tool-button source-convert" onClick={() => onConvert('guitar')} disabled={convertTrackIds.length === 0}
          title="체크한 트랙으로 기타 악보를 만듦. 아래 '기타 변환' 옵션대로 편곡 (지금 악보를 덮어씀)">기타 악보로 변환</button>
        <button className="tool-button" onClick={onClear}>원곡 지우기</button>
      </div>
      <GuitarConvertOptions source={source} options={guitarOptions} onChange={onGuitarOptionChange} />
      <OriginalAudioRow {...original} />
      <table className="source-tracks">
        <thead>
          <tr><th className="check">변환</th><th>트랙</th><th>악기</th><th className="num">채널</th><th className="num">음 개수</th><th>음역</th><th className="num">동시 최대</th></tr>
        </thead>
        <tbody>
          {source.tracks.map(track => {
            const sum = summarizeTrack(track);
            const overGuitar = !track.isDrum && sum.maxPolyphony > GUITAR_MAX_NOTES;
            return (
              <tr key={track.id}>
                <td className="check">
                  <input type="checkbox" checked={convertTrackIds.includes(track.id)} onChange={() => onToggleTrack(track.id)}
                    aria-label={`${track.name} 변환에 넣기`} />
                </td>
                <td>{track.name}</td>
                <td>{track.isDrum ? '드럼' : track.instrument}</td>
                <td className="num" title={track.hasStrings ? `줄마다 채널: 1~6 = 1~6번 줄, ${MUTE_CHANNEL} = 뮤트` : undefined}>
                  {track.hasStrings ? formatChannels(track.channels) : track.channel}
                </td>
                <td className="num">{sum.noteCount}</td>
                <td>{track.isDrum ? '타악기' : `${pitchName(sum.lowest)} ~ ${pitchName(sum.highest)}`}</td>
                <td className={`num${overGuitar ? ' over' : ''}`}
                  title={overGuitar ? `기타는 동시에 최대 ${GUITAR_MAX_NOTES}음까지 낼 수 있습니다` : undefined}>
                  {sum.maxPolyphony}음
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
};

// 음의 실제 높이 (뮤트는 그 줄의 개방현)
const soundOf = (n) => (n.mute ? TUNING[n.string] : n.pitch);

// 악보의 모든 노트를 (마디, 위치, 줄) 순으로 펼친 목록
const collectAllNotes = (score) => {
  const allNotes = [];
  score.forEach((measure, mIndex) => {
    measure.beats.forEach((beat) => {
      beat.notes.forEach((note) => {
        allNotes.push({ mIndex, time: beat.time, id: noteId(note), string: note.string, pitch: note.pitch, mute: !!note.mute, duration: beat.duration });
      });
    });
  });
  allNotes.sort((a, b) => {
    if (a.mIndex !== b.mIndex) return a.mIndex - b.mIndex;
    if (a.time !== b.time) return a.time - b.time;
    // 한 비트 안: 가는 줄(높은 음)부터. 줄이 없는 음은 음 높이로
    if (a.string != null && b.string != null) return a.string - b.string;
    return soundOf(b) - soundOf(a);
  });
  return allNotes;
};

export default function TabEditor() {
  // 캐시(localStorage)에서 악보와 BPM 불러오기 (구버전 데이터는 자동 변환)
  const [initialData] = useState(loadCachedData);
  const [score, setScore] = useState(initialData.measures);
  const [bpm, setBpm] = useState(initialData.bpm || DEFAULT_BPM);
  // MIDI에서 가져온 원곡. 기타 악보와 따로 보관하고, 가져오기는 기타 악보를 건드리지 않음
  const [source, setSource] = useState(initialData.source);
  // 악기: 기타는 E2 이상·한 박자 6음(줄 수)까지, TAB 있음 / 피아노는 제한 없음, 큰보표만 (Guitar Pro의 트랙 악기처럼)
  const [instrument, setInstrument] = useState(initialData.instrument || 'guitar');
  const isPiano = instrument === 'piano';

  // 악보나 BPM이 바뀔 때마다 자동으로 캐시에 저장
  // 원곡이 아주 크면 브라우저 저장 한도를 넘을 수 있으므로 실패해도 앱은 계속 동작
  const [cacheFull, setCacheFull] = useState(false);
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(serializeScore(score, bpm, source, instrument)));
      setCacheFull(false);
    } catch {
      setCacheFull(true);
    }
  }, [score, bpm, source, instrument]);
  const [editorMode, setEditorMode] = useState('INPUT'); // 'INPUT'(건반), 'SELECT', 'TAB'(TAB 숫자 입력)
  const [selectedNotes, setSelectedNotes] = useState([]); // 선택된 노트 배열: [{ mIndex, time, id, string, pitch }] (id: guitar.js noteId)
  const [isDebugMode, setIsDebugMode] = useState(false); // 박자 시각화 토글
  
  const [cursor, setCursor] = useState({ mIndex: 0, time: 0 });
  // TAB 입력 모드: 현재 줄(1 = 가장 가는 줄), 숫자를 치면 커서가 저절로 다음 자리로 갈지(토글, 브라우저에 기억)
  const [tabString, setTabString] = useState(1);
  const [tabAdvance, setTabAdvance] = useState(() => { try { return localStorage.getItem(TAB_ADVANCE_STORAGE_KEY) === '1'; } catch { return false; } });
  useEffect(() => { try { localStorage.setItem(TAB_ADVANCE_STORAGE_KEY, tabAdvance ? '1' : '0'); } catch { /* 저장 불가 환경 */ } }, [tabAdvance]);
  const pendingFretRef = useRef(null); // 두 자리 프렛을 기다리는 첫 숫자 { digit, at, pos, string, nextPos, timer }
  // 입력 모드의 구간 선택: 시작한 열(rangeAnchor)부터 커서가 있는 열까지. null이면 선택 없음
  //   시작 열은 고른 순간의 입력 길이로 고정(rangeAnchor.len), 반대쪽은 움직이는 경계선(rangeEdge, 절대 tick).
  //   구간 = [min(시작 열 앞, 경계선), max(시작 열 뒤, 경계선)). 선택한 뒤 입력 길이를 바꿔도 구간은 그대로이고,
  //   Shift+←→는 경계선을 지금 입력 길이만큼 옮김
  const [rangeAnchor, setRangeAnchor] = useState(null); // { mIndex, time, len }
  // 코드 모드: 창에서 고른 코드(N.C.여도 root를 들고 있음), 악보에서 고른 기호 { mIndex, time }
  const [chordSel, setChordSel] = useState({ root: 'C', quality: 'maj' });
  // 기타 모양 (CHORD_MODE_PLAN.md 5장): 창에서 고른 모양 { name: 코드 이름, key, shape? }. 다른 코드면 그 코드의 첫 모양.
  //   shape는 모양 열에 없는 운지(악보 한 열을 클릭해 알아본 것, chordShapes.js shapeFromNotes)일 때만
  const [shapePick, setShapePick] = useState(null);
  const panelShapes = useMemo(() => (isPiano ? null : guitarShapes(chordSel)), [isPiano, chordSel]);
  const [selectedChord, setSelectedChord] = useState(null);
  const [chordQuantize, setChordQuantize] = useState(loadChordQuantize);
  useEffect(() => { try { localStorage.setItem(CHORD_QUANTIZE_STORAGE_KEY, chordQuantize); } catch { /* 저장 불가 환경 */ } }, [chordQuantize]);
  const [chordSymbolOnly, setChordSymbolOnly] = useState(() => { try { return localStorage.getItem(CHORD_SYMBOL_ONLY_STORAGE_KEY) !== '0'; } catch { return true; } });
  useEffect(() => { try { localStorage.setItem(CHORD_SYMBOL_ONLY_STORAGE_KEY, chordSymbolOnly ? '1' : '0'); } catch { /* 저장 불가 환경 */ } }, [chordSymbolOnly]);
  const [chordFollow, setChordFollow] = useState(() => { try { return localStorage.getItem(CHORD_FOLLOW_STORAGE_KEY) !== '0'; } catch { return true; } });
  useEffect(() => { try { localStorage.setItem(CHORD_FOLLOW_STORAGE_KEY, chordFollow ? '1' : '0'); } catch { /* 저장 불가 환경 */ } }, [chordFollow]);
  const [accompPatterns, setAccompPatterns] = useState(() => ({ piano: loadAccompPattern('piano'), guitar: loadAccompPattern('guitar') }));
  useEffect(() => {
    try { Object.entries(accompPatterns).forEach(([inst, id]) => localStorage.setItem(ACCOMP_PATTERN_STORAGE_KEYS[inst], id)); } catch { /* 저장 불가 환경 */ }
  }, [accompPatterns]);
  const [rangeEdge, setRangeEdge] = useState(0);
  const [durIdx, setDurIdx] = useState(2); 
  const [isDotted, setIsDotted] = useState(false);
  const [status, setStatus] = useState(null); // 상태 줄 메시지 { text, isError }
  const statusTimerRef = useRef(null);
  const [theme, setTheme] = useState(loadTheme);
  // 보기: 오선보만 / 둘 다 / TAB만
  const [view, setView] = useState(loadView);
  const [notation, setNotation] = useState(loadNotation);
  useEffect(() => {
    try { localStorage.setItem(NOTATION_STORAGE_KEY, JSON.stringify(notation)); } catch { /* 저장 불가 환경 */ }
  }, [notation]);
  // 튜토는 악보에 칠 음(뮤트 제외)이 하나라도 있어야 볼 수 있음
  const hasPitchedNotes = useMemo(() => score.some(m => m.beats.some(b => b.notes.some(n => !n.mute))), [score]);
  // 튜토를 골라 뒀어도 악보에 음이 없으면 악보 화면을 보여줌 (고른 값은 그대로 저장)
  const isTutorialView = view === VIEW_TUTORIAL && hasPitchedNotes;
  // 실제로 그릴 악보 보기: 튜토를 골랐으면 둘 다, 피아노는 TAB이 없으므로 오선보만
  const scoreView = isPiano ? VIEW_STAFF : (view === VIEW_TUTORIAL ? VIEW_BOTH : view);
  // 실제로 그릴 오선보 종류: 피아노는 큰보표 고정, 기타는 칠 수 없는 음을 빨간색으로
  const drawNotation = useMemo(() => (isPiano
    ? { grand: true, split: notation.split, markUnplaced: false }
    : { grand: notation.grand, split: notation.split, markUnplaced: true }), [isPiano, notation]);
  const rollRef = useRef(null); // PianoRoll 조작 손잡이 { getTime, setTime, START_TIME }
  // 튜토로 들어가면 커서가 있는 마디에서 시작 (첫 음이 건반 조금 위에서 떨어지도록 1초 앞). 위치 맞추기는 handlePlayTutorial 아래
  const TUTORIAL_LEAD_SEC = 1;
  const cursorMeasureRef = useRef(0);
  cursorMeasureRef.current = cursor.mIndex;
  useEffect(() => {
    try { localStorage.setItem(VIEW_STORAGE_KEY, view); } catch { /* 저장 불가 환경 */ }
  }, [view]);
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  // 도구 줄·상태 줄 높이를 CSS 변수로 (코드 창이 그 사이에 붙어 있게: --toolbar-h, --statusbar-h)
  const appRef = useRef(null);
  const toolbarRef = useRef(null);
  const statusbarRef = useRef(null);
  useEffect(() => {
    const app = appRef.current;
    if (!app || typeof ResizeObserver === 'undefined') return undefined;
    const update = () => {
      if (toolbarRef.current) app.style.setProperty('--toolbar-h', `${toolbarRef.current.offsetHeight}px`);
      if (statusbarRef.current) app.style.setProperty('--statusbar-h', `${statusbarRef.current.offsetHeight}px`);
    };
    const ro = new ResizeObserver(update);
    [toolbarRef.current, statusbarRef.current].forEach(el => el && ro.observe(el));
    update();
    return () => ro.disconnect();
  }, []);
  // 악보 한 줄 폭은 화면 폭을 따라감 (2026-12-07 사용자 결정 "화면 폭 따라가기"):
  // 작업 영역 줄(.workspace-row) 폭 - 작업 영역·종이의 양옆 여백과 테두리. 코드 창 폭은 그릴 때 뺌 (창을 열고 닫을 때 바로 맞게).
  // 창 크기를 바꾸는 동안에는 기다렸다가 멈춘 뒤 한 번만 다시 나눔 (줄을 다시 그리는 일이라)
  const workspaceRowRef = useRef(null);
  const [scoreRoom, setScoreRoom] = useState(null);
  useLayoutEffect(() => {
    const row = workspaceRowRef.current;
    if (!row) return undefined;
    const sideOf = (el) => {
      if (!el) return 0;
      const s = getComputedStyle(el);
      return ['paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth'].reduce((sum, k) => sum + (parseFloat(s[k]) || 0), 0);
    };
    const measure = () => setScoreRoom(Math.floor(row.clientWidth - sideOf(row.querySelector('.workspace')) - sideOf(row.querySelector('.score-paper'))));
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    let timer = null;
    const ro = new ResizeObserver(() => { clearTimeout(timer); timer = setTimeout(measure, LINE_RESIZE_DELAY_MS); });
    ro.observe(row);
    return () => { clearTimeout(timer); ro.disconnect(); };
  }, []);
  
  // 재생 관련 상태
  const [playbackState, setPlaybackState] = useState('STOPPED'); // 'STOPPED', 'PLAYING', 'PAUSED'
  const [octave, setOctave] = useState(loadOctave);
  useEffect(() => {
    try { localStorage.setItem(OCTAVE_STORAGE_KEY, String(octave)); } catch { /* 저장 불가 환경 */ }
  }, [octave]);
  // 컴퓨터 키보드(Z~/, Q~P)로 음 넣기: Alt+K로 켜고 끔 (화면 건반은 늘 동작). 브라우저에 기억
  const [pianoKeysOn, setPianoKeysOn] = useState(() => { try { return localStorage.getItem(PIANO_KEYS_STORAGE_KEY) !== '0'; } catch { return true; } });
  useEffect(() => { try { localStorage.setItem(PIANO_KEYS_STORAGE_KEY, pianoKeysOn ? '1' : '0'); } catch { /* 저장 불가 환경 */ } }, [pianoKeysOn]);
  // 컴퓨터 키 → 지금 옥타브에서의 음높이
  const pitchOfKey = (key) => PIANO_MAP[key] + (octave - DEFAULT_OCTAVE) * 12;

  const prePlaybackCursorRef = useRef(null); // 재생 전 커서 위치 기억용
  const playbackRef = useRef(null);      // 현재 재생 세션 (스케줄러 타이머, 재생 버스)
  const playTokenRef = useRef(0);        // 재생/정지할 때마다 증가 (오디오 준비 중 겹친 재생 요청 무시용)
  const scoreAreaRef = useRef(null);     // 진행 바 좌표 기준이 되는 악보 영역
  const playheadRef = useRef(null);      // 진행 바 DOM
  const playheadLineRef = useRef(null);  // 진행 바가 있는 줄 (줄이 바뀌면 스크롤)
  const lineElsRef = useRef([]);         // 악보 줄 DOM (진행 바 좌표 계산용)
  const engravingRef = useRef(null);     // 최신 악보 배치 결과 (notation.js의 engrave)
  const scoreLenRef = useRef(score.length);
  const [isMetronome, setIsMetronome] = useState(false);
  // 음색 (삼각파 / 기타음). 악보가 아닌 개인 설정이라 따로 저장
  const [toneMode, setToneModeState] = useState(() => {
    try { return localStorage.getItem(TONE_STORAGE_KEY) === TONE_PLUCK ? TONE_PLUCK : TONE_BASIC; }
    catch { return TONE_BASIC; }
  });
  useEffect(() => {
    setToneMode(toneMode);
    try { localStorage.setItem(TONE_STORAGE_KEY, toneMode); } catch { /* 저장 불가 환경 */ }
  }, [toneMode]);
  // 기타음의 밝기 (0 = 가장 먹먹 ~ 100 = 가장 밝음)
  const [brightness, setBrightness] = useState(() => {
    try {
      const v = Number(localStorage.getItem(BRIGHTNESS_STORAGE_KEY));
      return localStorage.getItem(BRIGHTNESS_STORAGE_KEY) !== null && v >= 0 && v <= 100 ? v : Math.round(DEFAULT_PLUCK_BRIGHTNESS * 100);
    } catch { return Math.round(DEFAULT_PLUCK_BRIGHTNESS * 100); }
  });
  // 기타음 3밴드 EQ (dB)
  const [eq, setEqState] = useState(loadEq);
  useEffect(() => {
    setEq(eq);
    try { localStorage.setItem(EQ_STORAGE_KEY, JSON.stringify(eq)); } catch { /* 저장 불가 환경 */ }
  }, [eq]);
  useEffect(() => {
    setPluckBrightness(brightness / 100);
    try { localStorage.setItem(BRIGHTNESS_STORAGE_KEY, String(brightness)); } catch { /* 저장 불가 환경 */ }
  }, [brightness]);

  // 원곡 같이 재생
  //   originalAudio: 열어 둔 원곡 소리 { buffer, name, duration, forSource }. 커서 브라우저 저장소에 넣지 않고 메모리에만
  //     (새로고침하면 다시 열어야 함). forSource = 연 순간의 원곡(importedAt): 다른 원곡으로 바뀌면 쓰지 않음
  //   맞춤 정보(박마다 원곡 시각, 미세 조정)는 작아서 원곡(source.sync)에 넣어 악보와 같이 저장
  const [originalAudio, setOriginalAudio] = useState(null);
  const [originalOn, setOriginalOn] = useState(true);
  const [originalMix, setOriginalMix] = useState(loadOriginalMix);
  // 원곡 소리 줄에 남기는 알림 { kind: 'busy' | 'error', text, slow, forSource }: 읽는 중이거나 못 열었을 때
  //   (아래 안내 문구는 몇 초 뒤 사라지므로, 실패 이유는 다음에 열 때까지 줄에 남김)
  const [originalNote, setOriginalNote] = useState(null);
  const originalOpenSeqRef = useRef(0); // 여러 번 연속으로 열면 마지막 것만 반영
  useEffect(() => {
    try { localStorage.setItem(ORIGINAL_MIX_STORAGE_KEY, JSON.stringify(originalMix)); } catch { /* 저장 불가 환경 */ }
  }, [originalMix]);
  const activeAudio = originalAudio && source && originalAudio.forSource === source.importedAt ? originalAudio : null;
  const activeOriginalNote = originalNote && source && originalNote.forSource === source.importedAt ? originalNote : null;
  const sourceSync = useMemo(() => (source ? syncOfSource(source) : null), [source]);
  // 원곡을 따라 재생하는 중이면 악보 BPM 대신 원곡 템포 (BPM 칸은 막음)
  const followOriginal = !!activeAudio && originalOn;
  // 튜토: 악보를 초 단위 타임라인으로. 편집 중엔 계산하지 않음
  //   원곡 같이 재생이면 원곡의 박 시각으로 (타임라인 시각 = 원곡 시각), 아니면 악보 BPM으로
  const timeline = useMemo(() => {
    if (!isTutorialView) return null;
    return buildScoreTimeline(score, bpm, followOriginal ? makeTimeMap(sourceSync).timeAtTick : null);
  }, [isTutorialView, score, bpm, followOriginal, sourceSync]);
  const lastRecordPressTimeRef = useRef(null); // 녹음 중 건반을 누른 정확한 퀀타이즈 시점

  const [activeUIKeys, setActiveUIKeys] = useState(new Set());
  const activeKeysRef = useRef(new Set()); 
  const chordAccumulatorRef = useRef(new Set()); 
  // 컴퓨터 키보드 피아노 입력 켜고 끄기 (Alt+K, 상태 줄 버튼). 누르고 있던 건반은 버림
  const togglePianoKeys = () => {
    activeKeysRef.current.clear();
    chordAccumulatorRef.current.clear();
    setActiveUIKeys(new Set());
    const next = !pianoKeysOn;
    setPianoKeysOn(next);
    showStatus(next ? '컴퓨터 키보드로 음 넣기를 켰습니다.' : '컴퓨터 키보드로 음 넣기를 껐습니다 (화면 건반은 그대로).');
  };

  // 현재 입력/이동 단위 (틱)
  const currentStep = DURATION_STEPS[durIdx] * (isDotted ? 1.5 : 1);
  // 커서가 있는 마디의 박자표 (툴바 표시용)
  const cursorTimeSig = timeSigAt(score, cursor.mIndex);

  // 입력 모드 구간 선택 [start, end) 절대 tick: 시작한 열과 커서가 있는 열을 모두 포함
  const inputRange = useMemo(() => {
    if (!rangeAnchor || (editorMode !== 'INPUT' && editorMode !== 'TAB' && editorMode !== 'CHORD')) return null;
    const a = toAbs(score, rangeAnchor.mIndex, rangeAnchor.time);
    return { start: Math.min(a, rangeEdge), end: Math.max(a + rangeAnchor.len, rangeEdge) };
  }, [rangeAnchor, rangeEdge, editorMode, score]);

  // 구간 시작: pos 열(len 길이)에서 시작하고, 경계선은 그 열의 뒤
  const startRangeAt = (pos, len = currentStep) => {
    setRangeAnchor({ mIndex: pos.mIndex, time: pos.time, len });
    setRangeEdge(toAbs(score, pos.mIndex, pos.time) + len);
  };
  // 시작 열에서 head 열까지 (끌기, Shift+클릭): head가 시작 열 뒤면 head 열의 끝, 앞이면 head 열의 앞이 경계선
  const extendRangeTo = (anchor, head, len = currentStep) => {
    const a = toAbs(score, anchor.mIndex, anchor.time);
    const h = toAbs(score, head.mIndex, head.time);
    setRangeEdge(h >= a ? h + len : h);
    setCursor(head);
  };

  // 악보 클릭: 커서 옮기기. Shift+클릭은 커서(또는 선택 시작 열)에서 그 자리까지 구간 선택
  const handlePickPosition = (pos, { shift } = {}) => {
    cancelPendingFret();
    if (editorMode === 'CHORD') {
      // 코드 모드: 클릭 = 커서를 그 칸으로 + 그 열의 음이 무슨 코드인지 창에 보여 줌 (넣기는 Enter·끌어다 놓기로만),
      // Shift+클릭 = 구간 선택 (단위 = 코드 퀀타이즈)
      const p = snapChordPos(pos);
      setSelectedChord(null);
      setSelectedNotes([]);
      if (shift) {
        const anchor = rangeAnchor || snapChordPos(cursor);
        if (!rangeAnchor) setRangeAnchor({ ...anchor, len: chordUnitAt(anchor.mIndex) });
        extendRangeTo(anchor, p, chordUnitAt(p.mIndex));
        return;
      }
      setRangeAnchor(null);
      setCursor(p);
      recognizeColumn(pos);
      return;
    }
    if (editorMode === 'TAB' && pos.string) setTabString(pos.string);
    if (shift && (editorMode === 'INPUT' || editorMode === 'TAB')) {
      const anchor = rangeAnchor || cursor;
      if (!rangeAnchor) setRangeAnchor({ mIndex: cursor.mIndex, time: cursor.time, len: currentStep });
      extendRangeTo(anchor, pos);
      return;
    }
    setRangeAnchor(null);
    setCursor(pos);
  };
  // 선택 모드 마우스: hits = [{ mIndex, time, id }]. additive(Ctrl)면 지금 선택에 더하고, toggle(클릭)이면 이미 있던 음은 뺌
  const handleSelectNotes = (hits, { additive = false, toggle = false } = {}) => {
    const all = collectAllNotes(score);
    const keyOf = (n) => `${n.mIndex}|${n.time}|${n.id}`;
    const order = new Map(all.map((n, i) => [keyOf(n), i]));
    const found = hits.map(h => all[order.get(keyOf(h))]).filter(Boolean);
    if (!additive) { setSelectedNotes(found); return; }
    setSelectedNotes(prev => {
      const map = new Map(prev.map(n => [keyOf(n), n]));
      found.forEach(n => { if (toggle && map.has(keyOf(n))) map.delete(keyOf(n)); else map.set(keyOf(n), n); });
      return [...map.values()].sort((a, b) => (order.get(keyOf(a)) ?? 0) - (order.get(keyOf(b)) ?? 0));
    });
  };

  // 악보 끌기: 누른 열부터 끈 열까지 구간 선택
  const handleDragRange = (anchor, head) => {
    if (editorMode === 'CHORD') {
      const a = snapChordPos(anchor);
      const h = snapChordPos(head);
      setSelectedChord(null);
      setSelectedNotes([]);
      setRangeAnchor({ ...a, len: chordUnitAt(a.mIndex) });
      extendRangeTo(a, h, chordUnitAt(h.mIndex));
      return;
    }
    setRangeAnchor({ mIndex: anchor.mIndex, time: anchor.time, len: currentStep });
    extendRangeTo(anchor, head);
  };

  // --- 코드 모드 (CHORD_MODE_PLAN.md) ---
  // 코드 퀀타이즈 한 칸 (그 마디 박자 기준)
  const chordUnitAt = (mIndex) => chordUnitTicks(timeSigAt(score, mIndex), chordQuantize);
  const snapChordPos = (pos) => {
    const u = chordUnitAt(pos.mIndex);
    return { mIndex: pos.mIndex, time: Math.floor(pos.time / u) * u };
  };
  // 창에서 고른 코드 → 악보에 넣을 모양 (N.C.는 근음 없음)
  const chordToPlace = (c) => (c.quality === NC ? { quality: NC } : { root: c.root, quality: c.quality, ...(c.bass ? { bass: c.bass } : {}) });
  // 악보의 기호 → 창의 코드 (N.C.면 창의 근음은 그대로)
  const chordToPanel = (c) => ({ root: c.root || chordSel.root, quality: c.quality, ...(c.bass ? { bass: c.bass } : {}) });
  // 구성음 높이 (기본형): 근음 = 지금 입력 옥타브의 C~B (아랫줄 Z 기준), 슬래시 베이스는 그 아래.
  // 악기 음역 밖이면 옥타브째 옮김
  const chordNotePitches = (chord) => {
    let pitches = chordPitches(chord, pitchOfKey('z') + pitchClassOf(chord.root));
    const low = isPiano ? PIANO_LOWEST : LOWEST_PITCH;
    const high = isPiano ? PIANO_HIGHEST : TUNING[1] + MAX_FRET;
    while (pitches.length && Math.min(...pitches) < low) pitches = pitches.map(x => x + 12);
    while (pitches.length && Math.max(...pitches) > high && Math.min(...pitches) - 12 >= low) pitches = pitches.map(x => x - 12);
    return pitches;
  };
  // pos 칸에 코드 넣기 (같은 칸의 기호는 바뀜). advance면 커서를 한 칸 뒤로, 아니면 그 칸으로
  //   "코드 표기만"이 꺼져 있으면 구성음도 넣음 (CHORD_MODE_PLAN.md 7·8장): 길이 = 퀀타이즈 한 칸,
  //   같은 순간의 음과는 붙여넣기처럼 합침(피아노는 같은 높이 하나, 기타는 빈 줄 중 가장 낮은 프렛).
  //   넣은 음은 선택해 둠 (↑↓ 반음, Shift+↑↓ 옥타브, Ctrl+↑↓ 줄, -/= 길이, Delete, Alt+↑↓ 전위)
  //   base = 넣을 악보(마디를 붙인 뒤 넣을 때), shape = 쓸 기타 모양(끌어 온 운지. 없으면 창에서 고른 모양)
  const placeChordAt = (pos, chord = chordSel, { advance = false, base = score, shape = null } = {}) => {
    const p = snapChordPos(pos);
    let next = setChordAt(base, p.mIndex, p.time, chordToPlace(chord));
    let entered = null;
    if (!chordSymbolOnly && chord.quality !== NC) {
      const unit = chordUnitAt(p.mIndex);
      const abs = toAbs(next, p.mIndex, p.time);
      // 기타: 고른 모양의 줄·프렛 그대로 (모양을 못 찾으면 피아노처럼 기본형을 빈 줄에)
      if (!isPiano) {
        const sh = shape || pickedShape(chord, guitarShapes(chord));
        if (sh) {
          entered = shapeNotes(sh);
          setShapePick(shapePickOf(chord, sh));
        }
      }
      if (!entered) entered = chordNotePitches(chord).map(pitch => ({ pitch }));
      next = pasteAt(next, abs, { length: unit, items: [{ offset: 0, beat: { time: 0, duration: unit, notes: entered.map(n => ({ ...n })) } }] }, { isPiano });
    }
    let nextCursor = p;
    if (advance) {
      nextCursor = fromAbs(next, toAbs(next, p.mIndex, p.time) + chordUnitAt(p.mIndex));
      if (nextCursor.mIndex >= next.length) next = ensureMeasures(cloneScore(next), nextCursor.mIndex);
    }
    setScore(next);
    setCursor(nextCursor);
    setRangeAnchor(null);
    setSelectedChord(null);
    if (entered) {
      setSelectedNotes(collectAllNotes(next).filter(n => n.mIndex === p.mIndex && n.time === p.time
        && entered.some(x => x.pitch === n.pitch && (x.string == null || x.string === n.string))));
      const now = getAudioCtx().currentTime;
      entered.forEach(x => playTone(x.pitch, now, 0.6));
    } else {
      setSelectedNotes([]);
    }
  };
  // 코드의 기타 모양 중 지금 고른 것: 창에서 고른 것(악보 운지 포함)이 그 코드의 것이면 그것, 아니면 첫 모양(개방 코드가 있으면 그것)
  const pickedShape = (chord, shapes) => {
    if (shapePick && shapePick.name === chordName(chord)) {
      if (shapePick.shape) return shapePick.shape;
      const found = shapes.find(sh => sh.key === shapePick.key);
      if (found) return found;
    }
    return shapes[0] || null;
  };
  const shapePickOf = (chord, sh) => ({ name: chordName(chord), key: sh.key, ...(sh.custom ? { shape: sh } : {}) });
  // 악보 운지가 모양 열에 있는 것과 같으면 그 모양으로 (열에서 골라진 것으로 보이게)
  const listedShape = (chord, sh) => (sh && sh.custom ? guitarShapes(chord).find(x => x.pattern === sh.pattern) || sh : sh);
  // 고른 음이 "코드 기호가 있는 한 자리"의 음이면 { mIndex, time, symbol }, 아니면 null (모양 바꾸기의 대상)
  const enteredChordTarget = () => {
    if (selectedNotes.length === 0 || selectedChord) return null;
    const { mIndex, time } = selectedNotes[0];
    if (!selectedNotes.every(x => x.mIndex === mIndex && x.time === time)) return null;
    const symbol = chordAt(score, mIndex, time);
    return symbol && symbol.quality !== NC ? { mIndex, time, symbol } : null;
  };
  // 그 자리의 고른 음을 모양 sh의 음으로 바꿈 (모양이 쓰는 줄의 다른 음도 바뀜). 기호는 맨 아래 음에 맞춤(근음이면 그대로)
  const applyShapeAt = (target, sh) => {
    let next = cloneScore(score);
    const beat = next[target.mIndex].beats.find(b => b.time === target.time);
    if (!beat) return;
    const ids = new Set(selectedNotes.map(x => x.id));
    const notes = shapeNotes(sh);
    beat.notes = [...beat.notes.filter(n => !ids.has(noteId(n)) && !(n.string != null && sh.frets[n.string] != null)), ...notes.map(n => ({ ...n }))];
    next = setChordAt(next, target.mIndex, target.time, withBassPc(target.symbol, sh.lowestPitch % 12));
    setScore(next);
    setSelectedNotes(collectAllNotes(next).filter(n => n.mIndex === target.mIndex && n.time === target.time
      && notes.some(x => x.string === n.string && x.pitch === n.pitch)));
    const now = getAudioCtx().currentTime;
    notes.forEach(x => playTone(x.pitch, now, 0.6));
  };
  // 기타 Alt+↑↓: 같은 근음 줄에서 다음/이전 모양, Alt+Shift+↑↓: 근음 줄 바꾸기(↑ = 6 → 5 → 4번 줄).
  //   넣은 음이 골라져 있으면 그 음을 바꾸고, 아니면 창의 모양만 바꿈
  const cycleGuitarShape = (dir, changeString) => {
    const target = enteredChordTarget();
    if (selectedNotes.length > 0 && !target) { showStatus("모양은 코드 기호가 있는 한 자리의 음을 골랐을 때 바꿉니다.", true); return; }
    const chord = target ? target.symbol : chordSel;
    if (chord.quality === NC) return;
    const shapes = guitarShapes(chord);
    if (shapes.length === 0) { showStatus(`${chordName(chord)}의 기타 모양을 찾지 못했습니다.`, true); return; }
    // 지금 모양: 고른 음과 같은 줄·높이인 모양 (음을 고쳤으면 없음), 음이 없으면 창에서 고른 모양
    const cur = target ? shapes.find(sh => sameShapeNotes(sh, selectedNotes)) || null : pickedShape(chord, shapes);
    let next;
    if (changeString) {
      const strings = [6, 5, 4].filter(st => shapes.some(sh => sh.bassString === st));
      const curString = cur ? cur.bassString : Math.max(...selectedNotes.map(x => x.string || 0));
      const i = strings.indexOf(curString);
      next = shapes.find(sh => sh.bassString === strings[i < 0 ? 0 : (i + dir + strings.length) % strings.length]);
    } else {
      const group = cur ? shapes.filter(sh => sh.bassString === cur.bassString) : shapes;
      if (cur && group.length < 2) {
        showStatus(`${cur.bassString}번 줄에는 다른 모양이 없습니다. Alt+Shift+↑↓로 근음 줄을 바꿉니다.`, true);
        return;
      }
      const j = cur ? group.indexOf(cur) : -1;
      next = j < 0 ? group[0] : group[(j + dir + group.length) % group.length];
    }
    setShapePick({ name: chordName(chord), key: next.key });
    if (target) applyShapeAt(target, next);
    showStatus(`모양: ${next.label} (${next.pattern})`);
  };
  // 창의 모양 열 클릭: 고른 모양을 바꾸고, 넣은 음(같은 코드)이 골라져 있으면 그 음도 바꿈
  const pickShape = (sh) => {
    setShapePick({ name: chordName(chordSel), key: sh.key });
    const target = enteredChordTarget();
    if (target && chordName(target.symbol) === chordName(chordSel)) applyShapeAt(target, sh);
  };

  // 피아노 Alt+↑↓ 전위: 고른 음(한 자리)의 맨 아래 음을 한 옥타브 위로(↑), 맨 위 음을 한 옥타브 아래로(↓).
  //   그 자리의 코드 기호는 맨 아래 음에 맞춰 슬래시 표기로 (C → C/E → C/G → C). 기타는 모양 바꾸기(위)
  const invertSelectedChord = (up) => {
    const sels = selectedNotes.filter(x => !x.mute && x.pitch != null);
    const { mIndex, time } = sels[0] || {};
    if (sels.length < 2 || !sels.every(x => x.mIndex === mIndex && x.time === time)) {
      showStatus(selectedNotes.length === 0
        ? "전위할 음이 없습니다. '코드 표기만'을 끄고 코드를 넣으면 넣은 음이 골라집니다."
        : "전위는 한 자리에 있는 음을 두 개 이상 골랐을 때 됩니다.", true);
      return;
    }
    const beat = score[mIndex].beats.find(b => b.time === time);
    const sorted = [...sels].sort((a, b) => a.pitch - b.pitch);
    const target = up ? sorted[0] : sorted[sorted.length - 1];
    const orig = beat && findNoteById(beat, target.id);
    if (!orig) return;
    const taken = new Set(beat.notes.filter(n => !n.mute && noteId(n) !== target.id).map(n => n.pitch));
    let pitch = target.pitch;
    do { pitch += up ? 12 : -12; } while (taken.has(pitch));
    const low = isPiano ? PIANO_LOWEST : LOWEST_PITCH;
    const high = isPiano ? PIANO_HIGHEST : TUNING[1] + MAX_FRET;
    if (pitch < low || pitch > high) {
      showStatus(isPiano ? "피아노 건반(A0~C8) 범위를 벗어납니다." : "기타로 칠 수 있는 높이를 벗어납니다.", true);
      return;
    }
    const moved = { ...orig, pitch };
    delete moved.from;
    if (!isPiano) {
      const used = new Set(beat.notes.filter(n => noteId(n) !== target.id).map(n => n.string).filter(st => st != null));
      const st = lowestFretString(pitch, k => !used.has(k));
      if (!st) { showStatus("옮긴 음을 놓을 빈 줄이 없습니다.", true); return; }
      moved.string = st;
    }
    let next = cloneScore(score);
    const nb = next[mIndex].beats.find(b => b.time === time);
    nb.notes = [...nb.notes.filter(n => noteId(n) !== target.id), moved];
    const newPitches = sels.map(x => (x.id === target.id ? pitch : x.pitch));
    const symbol = chordAt(next, mIndex, time);
    let named = '';
    if (symbol && symbol.quality !== NC) {
      const renamed = withBassPc(symbol, Math.min(...newPitches) % 12);
      next = setChordAt(next, mIndex, time, renamed);
      named = ` 코드 기호: ${chordName(renamed)}`;
    }
    setScore(next);
    setSelectedNotes(selectedNotes.map(x => (x.mIndex === mIndex && x.time === time && x.id === target.id
      ? { ...x, id: noteId(moved), pitch, string: moved.string } : x)));
    const now = getAudioCtx().currentTime;
    newPitches.forEach(x => playTone(x, now, 0.6));
    showStatus(`${up ? '위로' : '아래로'} 전위했습니다.${named}`);
  };
  // 고른 기호를 다른 코드로
  const replaceSelectedChord = (chord) => {
    if (!selectedChord) return;
    setScore(setChordAt(score, selectedChord.mIndex, selectedChord.time, chordToPlace(chord)));
  };
  // 창에서 근음·종류 고르기 (기호를 골라 뒀으면 그 기호도 바뀜). 근음을 바꾸면 슬래시 베이스는 뺌
  const pickChordRoot = (choice) => {
    const next = { root: choice.name, quality: chordSel.quality };
    setChordSel(next);
    if (selectedChord && next.quality !== NC) replaceSelectedChord(next);
  };
  const pickChordQuality = (id) => {
    const next = { ...chordSel, quality: id };
    if (id === NC) delete next.bass;
    setChordSel(next);
    if (selectedChord) replaceSelectedChord(next);
  };
  // 검색칸 Enter: 고른 기호가 있으면 바꾸고, 없으면 커서 칸에 넣고 한 칸 전진
  const submitChordSearch = (chord, badText) => {
    if (!chord) { showStatus(`"${badText}"는 코드 이름으로 읽을 수 없습니다 (예: GM7, Am7, C/E, N.C.).`, true); return; }
    const panel = chordToPanel(chord);
    setChordSel(panel);
    if (selectedChord) replaceSelectedChord(panel);
    else placeChordAt(cursor, panel, { advance: true });
  };
  // 악보의 기호 클릭 (코드 모드): 그 기호를 고름
  const handlePickChord = (hit) => {
    const c = chordAt(score, hit.mIndex, hit.time);
    if (!c) return;
    setSelectedChord({ mIndex: hit.mIndex, time: hit.time });
    setSelectedNotes([]);
    setChordSel(chordToPanel(c));
    setCursor({ mIndex: hit.mIndex, time: hit.time });
    setRangeAnchor(null);
  };
  // 악보 한 열 클릭(코드 모드): 그 자리에서 울리는 비트(가장 늦게 시작한 것)의 음으로 코드를 알아봐 창에 보여 줌.
  //   기타는 그 열의 줄·프렛을 그림으로 (끌어서 넣으면 그 운지 그대로). 음이 없는 열은 커서만 옮김
  const recognizeColumn = (pos) => {
    const m = score[pos.mIndex];
    if (!m) return;
    const beat = m.beats.filter(b => b.time <= pos.time && pos.time < b.time + b.duration).sort((a, b) => b.time - a.time)[0];
    const pitched = beat ? beat.notes.filter(n => !n.mute && n.pitch != null) : [];
    if (pitched.length === 0) return;
    const chord = recognizeChord(pitched.map(n => n.pitch));
    if (!chord) {
      const names = [...new Set(pitched.map(n => defaultNoteName(n.pitch)))].join(', ');
      showStatus(`이 열의 음(${names})으로는 코드를 알아볼 수 없습니다.`, true);
      return;
    }
    setChordSel(chord);
    if (!isPiano) {
      const sh = listedShape(chord, shapeFromNotes(beat.notes));
      if (sh) setShapePick(shapePickOf(chord, sh));
    }
    showStatus(`이 열의 코드: ${chordName(chord)} (창의 그림을 끌어서 넣음)`);
  };
  // 창의 그림·목록을 악보에 끌어다 놓기. pos = null이면 마지막 마디 뒤 빈 곳: 마디를 하나 붙이고 그 첫 박에.
  //   data.frets(기타 운지)가 있으면 그 운지로
  const handleDropChord = (pos, data) => {
    const panel = chordToPanel(data);
    const shape = !isPiano && data.frets && panel.quality !== NC ? listedShape(panel, shapeFromFrets(data.frets)) : null;
    setChordSel(panel);
    if (shape) setShapePick(shapePickOf(panel, shape));
    if (!pos) {
      placeChordAt({ mIndex: score.length, time: 0 }, panel, { base: ensureMeasures(cloneScore(score), score.length), shape });
      return;
    }
    placeChordAt(pos, panel, { shape });
  };
  // 악보 줄 밖(종이의 빈 곳)에 놓기: 마지막 줄 위쪽 끝보다 아래면 마지막 마디 뒤로 봄
  const handlePaperDragOver = (e) => {
    if (editorMode === 'CHORD' && e.dataTransfer.types.includes(CHORD_DRAG_TYPE)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; }
  };
  const handlePaperDrop = (e) => {
    if (editorMode !== 'CHORD') return;
    const raw = e.dataTransfer.getData(CHORD_DRAG_TYPE);
    if (!raw) return;
    e.preventDefault();
    const lines = lineElsRef.current.filter(Boolean);
    const last = lines[lines.length - 1];
    if (last && e.clientY >= last.getBoundingClientRect().top) handleDropChord(null, JSON.parse(raw));
  };
  // [start, end) 안의 기호 지우기. 지운 개수
  const removeChordsIn = (start, end) => {
    const items = flattenChords(score);
    const kept = items.filter(it => it.abs < start || it.abs >= end);
    if (kept.length !== items.length) setScore(layoutChords(score, kept));
    return items.length - kept.length;
  };

  // 코드 모드 키
  //   Z~/ Q~P 근음 고르기, Enter 커서 칸에 넣고 전진, ←→ 한 칸, Shift+←→ 구간,
  //   고른 기호: Delete/Backspace 지우기, ↑↓ 반음. 고른 기호가 없으면 Delete/Backspace = 구간(없으면 커서 칸)의 기호 지우기
  //   넣은 구성음이 골라져 있으면 선택 모드와 같은 키(↑↓, Shift+↑↓, Ctrl+↑↓, -/=, Delete·Backspace)와 Alt+↑↓ 전위
  const handleChordModeInput = (e) => {
    const key = e.key.toLowerCase();
    const upDown = e.key === 'ArrowUp' || e.key === 'ArrowDown';
    if (e.altKey && !e.ctrlKey && !e.metaKey && upDown) {
      e.preventDefault();
      if (!isPiano) cycleGuitarShape(e.key === 'ArrowUp' ? 1 : -1, e.shiftKey);
      else if (!e.shiftKey) invertSelectedChord(e.key === 'ArrowUp');
      return;
    }
    if (selectedNotes.length > 0 && !selectedChord && !e.altKey && !e.metaKey
      && (upDown || e.key === 'Delete' || e.key === 'Backspace' || (!e.ctrlKey && (e.key === '-' || e.key === '=')))) {
      e.preventDefault();
      handleSelectModeInput(e);
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (PIANO_MAP[key] !== undefined) {
      if (!e.repeat) pickChordRoot(ROOT_CHOICES[PIANO_MAP[key] % 12]);
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      placeChordAt(cursor, chordSel, { advance: true });
      return;
    }
    if (e.key === 'Escape') { setSelectedChord(null); setSelectedNotes([]); setRangeAnchor(null); return; }
    if (selectedChord && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      const c = chordAt(score, selectedChord.mIndex, selectedChord.time);
      if (!c || c.quality === NC) return;
      const moved = transposeChord(c, e.key === 'ArrowUp' ? 1 : -1);
      setScore(setChordAt(score, selectedChord.mIndex, selectedChord.time, moved));
      setChordSel(chordToPanel(moved));
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      if (selectedChord) {
        setScore(setChordAt(score, selectedChord.mIndex, selectedChord.time, null));
        setSelectedChord(null);
        return;
      }
      const p = snapChordPos(cursor);
      const start = inputRange ? inputRange.start : toAbs(score, p.mIndex, p.time);
      const end = inputRange ? inputRange.end : start + chordUnitAt(p.mIndex);
      const n = removeChordsIn(start, end);
      setRangeAnchor(null);
      if (inputRange) showStatus(n > 0 ? `코드 기호 ${n}개를 지웠습니다 (음은 그대로).` : '선택한 구간에 코드 기호가 없습니다.');
      return;
    }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const right = e.key === 'ArrowRight';
      const p = snapChordPos(cursor);
      setSelectedChord(null);
      setSelectedNotes([]);
      if (e.shiftKey) {
        // 구간: 시작 칸은 고정, 경계선을 한 칸씩 (입력 모드와 같은 규칙, 한 칸 = 그 자리 마디의 코드 퀀타이즈)
        const unitAtAbs = (abs) => chordUnitAt(fromAbs(score, Math.max(0, abs)).mIndex);
        const pAbs = toAbs(score, p.mIndex, p.time);
        const anchorAbs = rangeAnchor ? toAbs(score, rangeAnchor.mIndex, rangeAnchor.time) : pAbs;
        const anchorLen = rangeAnchor ? rangeAnchor.len : chordUnitAt(p.mIndex);
        const from = rangeAnchor ? rangeEdge : (right ? anchorAbs + anchorLen : anchorAbs);
        const edge = Math.max(0, right ? from + unitAtAbs(from) : from - unitAtAbs(from - 1));
        if (!rangeAnchor) setRangeAnchor({ ...p, len: anchorLen });
        setRangeEdge(edge);
        const head = edge > anchorAbs ? snapChordPos(fromAbs(score, Math.max(anchorAbs, edge - 1))) : fromAbs(score, edge);
        setScore(prev => growScore(prev, fromAbs(prev, edge).mIndex));
        setCursor(head);
        return;
      }
      setRangeAnchor(null);
      const pAbs = toAbs(score, p.mIndex, p.time);
      const target = right ? pAbs + chordUnitAt(p.mIndex) : Math.max(0, pAbs - 1);
      const next = right ? fromAbs(score, target) : snapChordPos(fromAbs(score, target));
      setScore(prev => growScore(prev, next.mIndex));
      setCursor(right ? next : (pAbs === 0 ? p : next));
    }
  };

  // JSON 파일로 내보내기
  const handleExportJSON = () => {
    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(serializeScore(score, bpm, source, instrument), null, 2));
    const downloadAnchorNode = document.createElement('a');
    downloadAnchorNode.setAttribute("href", dataStr);
    downloadAnchorNode.setAttribute("download", "guitar_tab_score.json");
    document.body.appendChild(downloadAnchorNode);
    downloadAnchorNode.click();
    downloadAnchorNode.remove();
    showStatus("악보를 파일로 저장했습니다.");
  };

  // MIDI 파일로 내보내기. 기타는 줄마다 채널 (midiExport.js), 피아노는 채널 1
  const handleExportMidi = () => {
    const bytes = scoreToMidi(score, bpm, instrument);
    if (!bytes) {
      showStatus("내보낼 음이 없습니다.", true);
      return;
    }
    const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/midi' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = "guitar_tab_score.mid";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showStatus(instrument === 'piano'
      ? "MIDI 파일로 내보냈습니다."
      : `MIDI 파일로 내보냈습니다. 기타 줄은 채널 1~6, 뮤트는 채널 ${MUTE_CHANNEL}에 담았습니다 (이 사이트에서 다시 가져와 '기타 악보로 변환'하면 TAB 그대로).`);
  };

  // JSON 파일 불러오기
  const handleImportJSON = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        // 구버전(박 단위, 4/4 고정) 파일도 자동 변환됨
        const data = loadScoreData(JSON.parse(event.target.result));
        if (data) {
          setScore(data.measures);
          if (data.bpm) setBpm(data.bpm);
          setSource(data.source);
          setInstrument(data.instrument);
          setSelectedNotes([]);
          setCursor({ mIndex: 0, time: 0 });
          showStatus("악보를 불러왔습니다.");
        } else {
          showStatus("악보 파일(JSON) 형식이 아닙니다.", true);
        }
      } catch (err) {
        showStatus("악보 파일(JSON) 형식이 아닙니다.", true);
      }
    };
    reader.readAsText(file);
    e.target.value = null; // 같은 파일을 다시 불러올 수 있도록 input 초기화
    e.target.blur();       // 포커스가 남으면 단축키가 동작하지 않음
  };

  // 새 악보 (완전 초기화)
  const handleResetScore = () => {
    if (window.confirm("지금 악보와 가져온 원곡을 지우고 새 악보를 시작할까요? 저장하지 않은 내용은 사라집니다.")) {
      setScore(createEmptyScore());
      setSource(null);
      setSelectedNotes([]);
      setCursor({ mIndex: 0, time: 0 });
      showStatus("새 악보를 시작했습니다.");
    }
  };

  // MIDI 파일 가져오기 → 원곡으로 보관 (기타 악보는 그대로)
  const handleImportMidi = async (e) => {
    const file = e.target.files[0];
    e.target.value = null; // 같은 파일을 다시 고를 수 있게
    e.target.blur();
    if (!file) return;

    let parsed;
    try {
      parsed = parseMidi(await file.arrayBuffer(), file.name);
    } catch (err) {
      showStatus(err.message === 'NO_NOTES'
        ? "이 MIDI 파일에는 음이 없습니다."
        : "MIDI 파일을 읽지 못했습니다. 파일이 손상됐거나 MIDI 형식이 아닙니다.", true);
      return;
    }

    if (source && !window.confirm(`지금 원곡(${source.title})을 ${parsed.title}(으)로 바꿀까요?`)) return;
    setSource(parsed);
    const noteCount = parsed.tracks.reduce((sum, t) => sum + t.notes.length, 0);
    showStatus(`원곡을 가져왔습니다: 트랙 ${parsed.tracks.length}개, 음 ${noteCount}개`);
  };

  // MIDI 원곡 → 피아노 악보 (체크한 트랙, 고른 격자). 결과는 피아노 악기
  const [convertTrackIds, setConvertTrackIds] = useState(() => defaultConvertTracks(initialData.source));
  const [convertGrid, setConvertGrid] = useState(DEFAULT_GRID);
  useEffect(() => { setConvertTrackIds(defaultConvertTracks(source)); }, [source]);
  const toggleConvertTrack = (id) => setConvertTrackIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));

  // 기타 변환 옵션 (원곡 패널의 "기타 변환" 줄). 브라우저에 기억. 멜로디·베이스 트랙 지정은 고른 그 원곡에서만 씀
  const [guitarOptions, setGuitarOptions] = useState(() => {
    try { return normalizeConvertOptions(JSON.parse(localStorage.getItem(GUITAR_CONVERT_STORAGE_KEY))); } catch { return normalizeConvertOptions(null); }
  });
  useEffect(() => {
    try { localStorage.setItem(GUITAR_CONVERT_STORAGE_KEY, JSON.stringify(guitarOptions)); } catch { /* 저장 불가 환경 */ }
  }, [guitarOptions]);
  const changeGuitarOption = (key, value) => setGuitarOptions(prev => {
    const next = { ...prev, [key]: value };
    // 트랙을 고르면 그 원곡에 대한 지정으로 기억 (다른 쪽 지정은 같은 원곡이면 남기고, 아니면 자동)
    if ((key === 'melody' || key === 'bass') && source) {
      const kept = rolesForSource(prev, source);
      next.melody = key === 'melody' ? value : kept.melody;
      next.bass = key === 'bass' ? value : kept.bass;
      next.rolesFor = source.importedAt;
    }
    return next;
  });

  // 기타 편곡 결과 안내 (옮긴 음은 보라색으로 보임)
  const arrangeSummary = ({ moved, dropped }) =>
    `칠 수 있게 옥타브를 옮긴 음 ${moved}개(보라색), 뺀 음 ${dropped}개`;

  // target: 'piano' | 'guitar'.
  // 기타는 편곡 옵션에 따라: 그대로(줄 배치만) / 칠 수 있게(arrangeForGuitar) / 솔로 편곡(reduceForGuitar로 덜어낸 뒤 arrangeForGuitar).
  // 줄 정보가 있는 트랙(기타 MIDI)을 고르면 솔로 편곡이어도 덜어내지 않음 (이미 기타 파트)
  const handleConvertSource = (target) => {
    if (!source || convertTrackIds.length === 0) return;
    const label = target === 'guitar' ? '기타' : '피아노';
    const hasContent = score.some(m => m.beats.length > 0);
    if (hasContent && !window.confirm(`지금 악보를 원곡에서 만든 ${label} 악보로 바꿀까요? 지금 악보는 사라집니다.`)) return;
    if (playbackState !== 'STOPPED') handleStop();
    const notes = [];
    let mode = null;
    let reduced = null;
    let result;
    if (target === 'guitar') {
      mode = guitarOptions.mode;
      const hasStrings = source.tracks.some(t => convertTrackIds.includes(t.id) && t.hasStrings);
      if (hasStrings && mode === 'solo') {
        mode = 'playable';
        notes.push('줄 정보가 있는 트랙이라 덜어내지 않고 칠 수 있게만 바꿨습니다');
      }
      if (mode === 'solo') {
        reduced = reduceForGuitar(source, convertTrackIds, { ...guitarOptions, ...rolesForSource(guitarOptions, source) });
        result = sourceToScore(reduced.source, { trackIds: reduced.source.tracks.map(t => t.id), grid: convertGrid, instrument: 'guitar' });
      } else {
        result = sourceToScore(source, { trackIds: convertTrackIds, grid: convertGrid, instrument: 'guitar' });
      }
    } else {
      result = sourceToScore(source, { trackIds: convertTrackIds, grid: convertGrid, instrument: 'piano' });
    }
    const warnings = [];
    if (target === 'guitar' && mode === 'plain') {
      const placed = assignStrings(result.measures);
      setScore(placed.measures);
      if (placed.unplaced > 0) warnings.push(`기타로 칠 수 없는 음 ${placed.unplaced}개는 빨간색으로 표시했습니다`);
    } else if (target === 'guitar') {
      const arranged = arrangeForGuitar(result.measures);
      setScore(arranged.measures);
      if (arranged.moved > 0 || arranged.dropped > 0) notes.push(arrangeSummary(arranged));
    } else {
      setScore(result.measures);
      if (editorMode === 'TAB') setEditorMode('INPUT'); // 피아노에는 TAB 입력이 없음
    }
    setBpm(result.bpm);
    setInstrument(target);
    setSelectedNotes([]);
    setCursor({ mIndex: 0, time: 0 });
    if (result.tempoChanges > 0) warnings.push(`곡 중간의 템포 변화 ${result.tempoChanges}번은 반영되지 않았습니다 (악보는 BPM 하나)`);
    const modeLabel = mode ? ` (${GUITAR_MODES.find(m => m.id === mode).label})` : '';
    const counts = reduced
      ? `멜로디 ${reduced.stats.melody}음(${reduced.roles.melody}), 베이스 ${reduced.stats.bass}음(${reduced.roles.bass}), `
        + `화음 ${reduced.stats.chord}음 / 원곡 ${reduced.stats.original}음`
      : `음 ${result.noteCount}개`;
    const extra = [...notes, ...warnings];
    showStatus(`${label} 악보로 변환했습니다${modeLabel}: ${counts}, ${result.measures.length}마디, BPM ${result.bpm}`
      + extra.map(w => `. ${w}`).join('') + (extra.length ? '.' : ''),
      warnings.length > 0);
  };

  // 지금 기타 악보를 기타로 칠 수 있게 정리 (편곡 1단계). 되돌리기 가능
  const handleArrangeGuitar = () => {
    if (isPiano) return;
    if (!hasPitchedNotes) { showStatus("정리할 음이 없습니다.", true); return; }
    if (playbackState !== 'STOPPED') handleStop();
    const result = arrangeForGuitar(score);
    if (JSON.stringify(result.measures) === JSON.stringify(score)) {
      showStatus("이미 기타로 칠 수 있는 악보입니다. 바꾼 음이 없습니다.");
      return;
    }
    setScore(result.measures);
    setSelectedNotes([]);
    showStatus(`기타용으로 정리했습니다: ${arrangeSummary(result)}. 되돌리려면 Ctrl+Z.`);
  };

  const handleClearSource = () => {
    if (!window.confirm("가져온 원곡을 지울까요? 기타 악보는 그대로 남습니다.")) return;
    setSource(null);
    showStatus("원곡을 지웠습니다.");
  };

  // 원곡 소리 열기: 소리 파일과 맞춤 정보(.json)를 한 번에 (둘 중 하나만 열어도 됨)
  //   읽는 동안은 원곡 소리 줄에 "읽는 중", 못 열면 그 이유를 줄에 남김 (originalNote)
  //   단계마다 브라우저 콘솔에도 적음: 고른 파일 → 파일 읽음 → 소리 풂 (안 열릴 때 어디서 멈췄는지 보려고)
  const handleOpenOriginal = async (e) => {
    const files = [...e.target.files];
    e.target.value = null; // 같은 파일을 다시 고를 수 있게
    e.target.blur();
    console.info(`${ORIGINAL_LOG} 고른 파일 ${files.length}개:`, files.map(f => `${f.name} (${f.type || '종류 모름'}, ${f.size}바이트)`));
    if (!source || files.length === 0) return;
    const forSource = source.importedAt;
    const seq = ++originalOpenSeqRef.current;
    const stale = () => seq !== originalOpenSeqRef.current; // 그사이 다른 파일을 또 골랐으면 이번 것은 버림
    const fail = (text, detail) => {
      console.warn(`${ORIGINAL_LOG} ${text}`, detail ?? '');
      if (stale()) return;
      setOriginalNote({ kind: 'error', text, forSource });
      showStatus(text, true);
    };
    const syncFile = files.find(isSyncFile);
    const audioFile = files.find(f => !isSyncFile(f));
    setOriginalNote(audioFile ? { kind: 'busy', text: `${audioFile.name} (${formatMB(audioFile.size)})`, forSource } : null);

    let newSync = null;
    if (syncFile) {
      let raw; // 읽은 내용, 또는 JSON이 아니면 그 오류
      try { raw = JSON.parse(await syncFile.text()); } catch (err) { raw = err; }
      newSync = raw instanceof Error ? null : parseSyncJson(raw);
      if (!newSync) {
        fail(`맞춤 정보(${syncFile.name})를 읽지 못했습니다. 노래 → MIDI 변환 도구가 만든 .json인지 확인하세요.`, raw);
        return;
      }
    }
    let audio = null;
    if (audioFile) {
      // 파일 읽기와 소리 풀기를 나눠 둬서, 실패하면 어느 쪽인지 알 수 있게
      let bytes;
      try { bytes = await audioFile.arrayBuffer(); } catch (err) {
        fail(`소리 파일(${audioFile.name})을 열지 못했습니다 (${errorName(err)}). 파일이 그 자리에 있는지 확인하세요.`, err);
        return;
      }
      if (stale()) return;
      console.info(`${ORIGINAL_LOG} 파일 읽음 (${bytes.byteLength}바이트). 소리를 푸는 중`);
      const slowTimer = setTimeout(() => {
        console.warn(`${ORIGINAL_LOG} 소리를 푸는 데 ${SLOW_DECODE_SEC}초 넘게 걸리고 있습니다: ${audioFile.name}`);
        if (!stale()) setOriginalNote(n => (n && n.kind === 'busy' ? { ...n, slow: true } : n));
      }, SLOW_DECODE_SEC * 1000);
      try {
        const buffer = await decodeAudioFile(bytes);
        audio = { buffer, name: audioFile.name, duration: buffer.duration, forSource };
      } catch (err) {
        fail(`소리 파일(${audioFile.name})을 읽지 못했습니다 (${errorName(err)}). mp3, wav 같은 소리 파일인지 확인하세요.`, err);
        return;
      } finally {
        clearTimeout(slowTimer);
      }
      console.info(`${ORIGINAL_LOG} 소리 풂: ${formatDuration(audio.duration)}, ${audio.buffer.sampleRate}Hz, ${audio.buffer.numberOfChannels}채널`);
    }
    if (stale()) return;
    setOriginalNote(null);

    // 읽는 사이에 원곡이 바뀌었으면 맞춤 정보는 넣지 않음 (소리는 forSource로 걸러짐)
    if (newSync) setSource(prev => (prev && prev.importedAt === forSource ? { ...prev, sync: newSync } : prev));
    if (audio) { setOriginalAudio(audio); setOriginalOn(true); }

    const sync = newSync || syncOfSource(source);
    const audioName = audio ? audio.name : (activeAudio ? activeAudio.name : null);
    const parts = [];
    if (audio) parts.push(`원곡 소리를 열었습니다: ${audio.name} (${formatDuration(audio.duration)})`);
    if (newSync) parts.push(newSync.beatTimes.length > 0 ? `맞춤 정보: 박 ${newSync.beatTimes.length}개` : '맞춤 정보: 시간을 펴지 않은 MIDI (원곡 초 그대로)');
    const warnings = [];
    if (audio && !newSync && sync.beatTimes.length === 0 && !sync.audioName) {
      warnings.push('맞춤 정보(.json)가 없어 MIDI 0초 = 원곡 0초, BPM으로 맞춥니다. 어긋나면 "맞춤 조정"으로 맞추세요');
    }
    if (sync.audioName && audioName && sync.audioName !== audioName) warnings.push(`맞춤 정보는 ${sync.audioName}에서 만든 것입니다`);
    if (!audioName) warnings.push('소리 파일도 열어야 같이 재생됩니다');
    showStatus(parts.join(', ') + warnings.map(w => `. ${w}`).join('') + '.', warnings.length > 0);
  };
  const changeSyncOffset = (value) => setSource(prev => (prev ? { ...prev, sync: { ...syncOfSource(prev), offset: clampOffset(value) } } : prev));
  const changeOriginalMix = (key, value) => setOriginalMix(prev => ({ ...prev, [key]: value }));

  // 박자표 변경: 커서가 있는 마디부터 끝까지 적용
  //    마디가 짧아져서 밖으로 밀려나는 노트가 있으면 변경하지 않음
  //    코드 기호: "코드 같이"가 켜져 있으면 음처럼 (마디, 위치) 그대로(넘치면 막음), 꺼져 있으면 악보 처음부터의 시각 그대로
  const handleTimeSigChange = (num, den) => {
    const newTimeSig = { num, den };
    const newLen = timeSigLength(newTimeSig);
    const fromIdx = Math.min(cursor.mIndex, score.length - 1);

    const overflow = score.slice(fromIdx).some(m => m.beats.some(b => b.time >= newLen) || (chordFollow && chordsOf(m).some(c => c.time >= newLen)));
    if (overflow) {
      showStatus(chordFollow ? "마디 길이를 넘는 노트나 코드 기호가 있어 박자를 바꿀 수 없습니다." : "마디 길이를 넘는 노트가 있어 박자를 바꿀 수 없습니다.", true);
      return;
    }

    let next = score.map((m, i) => (i >= fromIdx ? { ...m, timeSig: { ...newTimeSig } } : m));
    const affected = score.slice(fromIdx).reduce((n, m) => n + chordsOf(m).length, 0);
    let note = '';
    if (affected > 0 && chordFollow) note = ` 코드 기호 ${affected}개도 음과 같이 옮겼습니다.`;
    if (affected > 0 && !chordFollow) {
      next = layoutChords(next, flattenChords(score));
      note = ' 코드 기호는 원래 시각에 그대로 두었습니다.';
    }
    setScore(next);
    if (cursor.time >= newLen) setCursor({ mIndex: cursor.mIndex, time: 0 });
    showStatus(`${fromIdx + 1}번 마디부터 ${num}/${den} 박자로 변경했습니다.${note}`);
  };

  // 테마 적용 (문서 전체에 걸어서 바탕색까지 바뀜)
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem(THEME_STORAGE_KEY, theme); } catch { /* 저장 불가 환경 */ }
  }, [theme]);

  // 악기 전환
  //   기타 → 피아노: 음은 그대로, 줄 정보도 지우지 않음 (다시 기타로 오면 TAB이 그대로)
  //   피아노 → 기타: 음이 있으면 어떻게 바꿀지 창(GuitarSwitchDialog)에서 묻고 switchToGuitar. 빈 악보면 바로
  const [isGuitarSwitchOpen, setIsGuitarSwitchOpen] = useState(false);
  const changeInstrument = (next) => {
    if (next === instrument) return;
    if (playbackState !== 'STOPPED') handleStop();
    setSelectedNotes([]);
    if (next === 'piano') {
      if (editorMode === 'TAB') setEditorMode('INPUT');
      setInstrument('piano');
      showStatus("피아노로 바꿨습니다. 음 범위와 개수 제한이 없고, 큰보표로 봅니다.");
      return;
    }
    if (hasPitchedNotes) { setIsGuitarSwitchOpen(true); return; }
    switchToGuitar({ mode: 'plain' }, false);
  };

  // 피아노 → 기타 (창에서 고른 방식). remember: 고른 방식을 원곡 패널 "기타 변환" 옵션에도 기억
  //   그대로: 줄이 맞는 음은 그대로, 나머지는 자동 배치, 못 놓는 음은 빨간색
  //   칠 수 있게: arrangeForGuitar (= "기타용으로 정리")
  //   솔로 편곡: 지금 악보를 원곡 모양으로 펼쳐(scoreToSource) 덜어낸 뒤(reduceForGuitar) 다시 악보로, 그리고 arrangeForGuitar
  const switchToGuitar = (choice, remember = true) => {
    setIsGuitarSwitchOpen(false);
    if (remember) {
      setGuitarOptions(prev => ({
        ...prev, mode: choice.mode, bassRhythm: choice.bassRhythm, chordNotes: choice.chordNotes, chordSpan: choice.chordSpan,
      }));
    }
    if (choice.mode === 'plain') {
      const { measures, unplaced } = assignStrings(score);
      setScore(measures);
      setInstrument('guitar');
      showStatus(unplaced > 0
        ? `기타로 바꿨습니다. 기타로 칠 수 없는 음 ${unplaced}개는 빨간색으로 표시했습니다 (E2보다 낮거나 줄이 모자람). '기타용으로 정리'를 누르면 칠 수 있게 바꿉니다.`
        : "기타로 바꿨습니다. 모든 음을 줄에 배치했습니다.", unplaced > 0);
      return;
    }
    if (choice.mode === 'playable') {
      const result = arrangeForGuitar(score);
      setScore(result.measures);
      setInstrument('guitar');
      showStatus(`기타로 바꿨습니다 (칠 수 있게): ${arrangeSummary(result)}. 되돌리려면 Ctrl+Z.`);
      return;
    }
    const reduced = reduceForGuitar(scoreToSource(score, bpm), [SCORE_TRACK_ID], { ...choice, melody: 'auto', bass: 'auto' });
    const converted = sourceToScore(reduced.source, { trackIds: reduced.source.tracks.map(t => t.id), grid: 32, instrument: 'guitar' });
    const result = arrangeForGuitar(converted.measures);
    setScore(result.measures);
    setInstrument('guitar');
    setCursor({ mIndex: 0, time: 0 });
    const { melody, bass, chord, original } = reduced.stats;
    showStatus(`기타로 바꿨습니다 (솔로 편곡): 멜로디 ${melody}음, 베이스 ${bass}음, 화음 ${chord}음 / 원래 ${original}음. `
      + `${arrangeSummary(result)}. 되돌리려면 Ctrl+Z.`);
  };

  // 모드 전환 (단축키와 도구 줄 버튼이 같이 씀). 선택 모드로 들어가면 커서에서 가장 가까운 노트를 선택
  const changeMode = (next) => {
    if (next === editorMode) return;
    setRangeAnchor(null);
    setSelectedChord(null);
    cancelPendingFret();
    if (next === 'TAB' && view === VIEW_STAFF) setView(VIEW_BOTH); // TAB 입력은 TAB이 보여야 함
    if (next === 'SELECT') {
      const allNotes = collectAllNotes(score);
      if (allNotes.length > 0) {
        const closestNote = allNotes.find(n => n.mIndex > cursor.mIndex || (n.mIndex === cursor.mIndex && n.time >= cursor.time)) || allNotes[allNotes.length - 1];
        setSelectedNotes([closestNote]);
      }
    } else {
      setSelectedNotes([]);
    }
    setEditorMode(next);
  };

  // 상태 줄 오른쪽에 잠시 메시지 표시 (오류는 붉게)
  const showStatus = useCallback((text, isError = false) => {
    clearTimeout(statusTimerRef.current);
    setStatus({ text, isError });
    statusTimerRef.current = setTimeout(() => setStatus(null), STATUS_CLEAR_MS);
  }, []);

  // --- 마이크 단음 입력 (MIC_PLAN.md) ---
  // 상태 줄 "마이크"를 켜면 녹음 버튼이 마이크 음도 받음: 음이 끝날 때마다 상태 줄 "길이" 칸에 맞춰 악보에 넣음 (건반 녹음도 그대로).
  // 녹음 한 번에 넣은 음은 되돌리기 한 번 (아래 되돌리기 쌓기). 마이크는 입력 모드의 악보 화면에서만 열림 (다른 모드·튜토에서는 닫고, 돌아오면 다시 엶)
  const [micOn, setMicOn] = useState(false);
  const micRef = useRef(null);            // 열린 마이크 (startMicInput 반환값)
  const micListenersRef = useRef(new Set());
  const subscribeMic = useCallback((fn) => {
    micListenersRef.current.add(fn);
    return () => micListenersRef.current.delete(fn);
  }, []);
  const recordTakeRef = useRef(null);     // 녹음 중: { id, tickAt(오디오 초 → 악보 tick), originAbs, step, isPiano, extraLatency, placer, added, skipped }

  // 녹음 지연 맞춤 (MIC_PLAN.md 4단계): 상태 줄 "녹음 지연" 버튼 → 창(RecordLatencyDialog). 녹음을 시작할 때의 값을 그 녹음에 씀
  const [recordLatency, setRecordLatency] = useState(() => { try { return clampRecordLatency(localStorage.getItem(RECORD_LATENCY_STORAGE_KEY) ?? 0); } catch { return 0; } });
  useEffect(() => { try { localStorage.setItem(RECORD_LATENCY_STORAGE_KEY, String(recordLatency)); } catch { /* 저장 불가 환경 */ } }, [recordLatency]);
  const [isLatencyOpen, setIsLatencyOpen] = useState(false);
  const [latencyAtOpen, setLatencyAtOpen] = useState(0);
  const openLatency = () => { setLatencyAtOpen(recordLatency); setIsLatencyOpen(true); };
  const closeLatency = () => {
    setIsLatencyOpen(false);
    if (recordLatency !== latencyAtOpen) showStatus(`녹음 지연을 ${recordLatency.toFixed(2)}초로 맞췄습니다.`);
  };

  // 마이크 음을 악보에 넣음 (악기 범위 밖은 버리고 셈). 녹음 중 연달아 오므로 앞 결과에 이어서(setScore 함수형)
  const insertTakeNotes = useCallback((take, list) => {
    const [lo, hi] = take.isPiano ? [PIANO_LOWEST, PIANO_HIGHEST] : [LOWEST_PITCH, GUITAR_RANGE[1]];
    const ok = list.filter((n) => n.pitch >= lo && n.pitch <= hi);
    take.skipped += list.length - ok.length;
    if (ok.length === 0) return;
    take.added += ok.length;
    setScore((prev) => {
      const next = ok.reduce((m, n) => addNoteAt(m, n.abs, n.ticks, n.pitch, { isPiano: take.isPiano, tuning: TUNING }), prev);
      recordTakeOf.set(next, take.id);
      return next;
    });
  }, []);
  // 마이크에서 끝난 음, 프레임(16ms마다: 소리 크기 표시 + 기다리던 짧은 음 넣기). 녹음 중일 때만 악보에
  const handleMicNote = useCallback((note) => {
    const take = recordTakeRef.current;
    if (take) insertTakeNotes(take, placerOf(take, micRef.current).add(note));
  }, [insertTakeNotes]);
  const handleMicFrame = useCallback((frame) => {
    micListenersRef.current.forEach((fn) => fn(frame));
    const take = recordTakeRef.current;
    if (take && take.placer) insertTakeNotes(take, take.placer.tick(frame.time, frame.active ? frame.active.start : null));
  }, [insertTakeNotes]);
  // 마이크에 남은 음(울리던 음, 기다리던 짧은 음)을 이 녹음에 넣음 (녹음이 끝나거나 마이크를 닫을 때)
  const drainMic = useCallback((take) => {
    const mic = micRef.current;
    if (!mic) return;
    const placer = placerOf(take, mic);
    insertTakeNotes(take, [...mic.flush().flatMap((n) => placer.add(n)), ...placer.flush()]);
  }, [insertTakeNotes]);
  // 녹음이 끝날 때 (finishPlayback): 남은 마이크 음을 넣고, 마이크를 썼으면 넣은 음 수를 알림
  const endRecordTake = useCallback(() => {
    const take = recordTakeRef.current;
    if (!take) return;
    drainMic(take);
    recordTakeRef.current = null;
    if (!take.placer) return;
    const skipped = take.skipped ? ` (${take.isPiano ? '피아노' : '기타'} 범위 밖 ${take.skipped}개는 넣지 않음)` : '';
    showStatus(take.added ? `마이크로 음 ${take.added}개를 넣었습니다.${skipped}` : `마이크로 넣은 음이 없습니다.${skipped}`);
  }, [drainMic, showStatus]);

  const toggleMic = () => {
    const next = !micOn;
    setMicOn(next);
    showStatus(next ? '마이크 입력을 켰습니다.' : '마이크 입력을 껐습니다.');
  };
  // 마이크 열고 닫기: 켜져 있고 입력 모드 악보 화면이면 엶. 여는 사이에 꺼지면 열린 뒤 바로 닫음
  const micLive = micOn && editorMode === 'INPUT' && !isTutorialView;
  useEffect(() => {
    if (!micLive) return undefined;
    let cancelled = false;
    let mic = null;
    resumeAudioCtx()
      .then((ctx) => startMicInput(ctx, { onNote: handleMicNote, onLevel: handleMicFrame }))
      .then((opened) => {
        if (cancelled) { opened.close(); return; }
        mic = opened;
        micRef.current = opened;
      })
      .catch((e) => {
        if (cancelled) return;
        setMicOn(false);
        showStatus(micErrorText(e), true);
      });
    return () => {
      cancelled = true;
      if (!mic) return;
      if (recordTakeRef.current) drainMic(recordTakeRef.current);
      micRef.current = null;
      mic.close();
    };
  }, [micLive, handleMicNote, handleMicFrame, drainMic, showStatus]);

  // 진행 바: 재생 위치(절대 틱)를 화면 좌표로 바꿔 세로선을 직접 옮김
  //    매 프레임 React 렌더링을 일으키지 않도록 DOM 스타일만 수정
  const updatePlayhead = (abs, playScore) => {
    const el = playheadRef.current;
    const area = scoreAreaRef.current;
    const engraving = engravingRef.current;
    if (!el || !area || !engraving) return;

    const { mIndex, time } = fromAbs(playScore, abs);
    const found = findMeasure(engraving, mIndex);
    const lineEl = found && lineElsRef.current[found.lineIndex];
    if (!found || !lineEl) {
      el.style.display = 'none'; // 악보 밖 (녹음 중 아직 없는 마디 등)
      return;
    }

    const areaRect = area.getBoundingClientRect();
    const r = lineEl.getBoundingClientRect();
    const [y0, y1] = measureSpanY(found.measure);
    el.style.display = 'block';
    el.style.left = `${r.left - areaRect.left + timeToX(found.measure, time) - 1}px`;
    el.style.top = `${r.top - areaRect.top + y0}px`;
    el.style.height = `${y1 - y0}px`;

    // 다음 줄로 넘어가면 화면을 따라 스크롤 (하단 건반 패널에 가리지 않게)
    if (playheadLineRef.current !== found.lineIndex) {
      playheadLineRef.current = found.lineIndex;
      if (r.top < 0 || r.bottom > window.innerHeight - 200) {
        window.scrollBy({ top: r.top - 120, behavior: 'smooth' });
      }
    }
  };

  // 재생 종료. hardStop이면 예약된 소리까지 끊고, 아니면(곡이 자연스럽게 끝남) 여운을 남김
  const finishPlayback = useCallback((hardStop) => {
    playTokenRef.current += 1;
    const pb = playbackRef.current;
    if (pb) {
      clearInterval(pb.schedTimer);
      cancelAnimationFrame(pb.rafId);
      if (hardStop) stopBus(pb.bus);
      else fadeOutOriginal(pb.original); // 악보가 끝나면 원곡도 같이 끝냄 (악보 소리의 여운은 남김)
      playbackRef.current = null;
    }
    if (playheadRef.current) playheadRef.current.style.display = 'none';
    playheadLineRef.current = null;
    endRecordTake();
    setPlaybackState('STOPPED');

    if (prePlaybackCursorRef.current) {
      setCursor(prePlaybackCursorRef.current);
      prePlaybackCursorRef.current = null;
    }
  }, [endRecordTake]);

  // 정지 로직: 예약된 오디오 취소 및 커서 원래 위치로 복귀
  const handleStop = useCallback(() => finishPlayback(true), [finishPlayback]);

  // 재생 및 녹음 로직
  //    - 시간 기준은 오디오 시계(ctx.currentTime) 하나. 화면은 출력 지연을 뺀 "들리는 시각"으로 그림
  //    - 소리는 SCHEDULE_LOOKAHEAD_SEC 앞까지만 조금씩 예약 (메트로놈/녹음은 정지할 때까지 계속)
  //    - 원곡 같이 재생(followOriginal, 녹음 포함): 원곡이 시계. 악보 위치(tick)를 맞춤 정보로 원곡 시각으로 바꿔
  //      소리·진행 바·메트로놈·녹음 칸 맞추기를 원곡의 실제 박에 맞춤 (악보 BPM은 쓰지 않음)
  //    - 녹음은 시작 마디 한 마디 앞(카운트인)부터 시계를 돌림: 그 한 마디의 박에 메트로놈, 원곡을 따라가면 원곡도 그 자리부터 틂
  const handlePlay = useCallback(async (playMode = 'ALL') => {
    const cursorToSave = prePlaybackCursorRef.current || cursor;
    handleStop();
    prePlaybackCursorRef.current = cursorToSave;

    const token = playTokenRef.current;
    const ctx = await resumeAudioCtx();
    if (token !== playTokenRef.current) return; // 준비하는 사이에 정지나 다른 재생이 들어옴
    const isRecording = playMode === 'RECORD';
    setPlaybackState(isRecording ? 'RECORDING' : 'PLAYING');
    setSelectedNotes([]);

    const playScore = score; // 재생 시작 시점의 악보 기준으로 계산
    const secondsPerTick = 60 / bpm / TPQ;
    const starts = buildMeasureStarts(playScore);

    // MEASURE 모드와 RECORD 모드는 커서가 있는 마디의 처음부터
    let startAbs = 0;
    if (playMode === 'CURSOR') {
      startAbs = toAbs(playScore, cursorToSave.mIndex, cursorToSave.time);
    } else if (playMode === 'MEASURE' || isRecording) {
      startAbs = toAbs(playScore, cursorToSave.mIndex, 0);
    }

    const follow = followOriginal ? makeTimeMap(sourceSync) : null;
    const bus = createBus(follow ? originalMix.score / 100 : 1);

    // 시계: 악보 위치 leadAbs가 오디오 시각 t0. 녹음이면 leadAbs = 시작 마디 한 마디 앞 (곡 처음이면 음수)
    const countInTs = timeSigAt(playScore, cursorToSave.mIndex);
    const leadAbs = isRecording ? startAbs - countInTs.num * beatUnitTicks(countInTs) : startAbs;
    const t0 = ctx.currentTime + 0.1;
    // 악보 위치(tick) → 오디오 시계, 길이(tick) → 초, 오디오 시계 → 악보 위치. 원곡을 따라가면 원곡의 박 시각으로
    const leadAudioSec = follow ? follow.timeAtTick(leadAbs) : 0;
    const toSec = follow
      ? (abs) => t0 + (follow.timeAtTick(abs) - leadAudioSec)
      : (abs) => t0 + (abs - leadAbs) * secondsPerTick;
    const tickAtSec = follow
      ? (sec) => follow.tickAtTime(leadAudioSec + (sec - t0))
      : (sec) => leadAbs + (sec - t0) / secondsPerTick;

    // 카운트인: 녹음 모드일 때 시작 마디의 박자표대로 한 마디 (원곡을 따라가면 원곡의 박에)
    if (isRecording) {
      const unit = beatUnitTicks(countInTs);
      for (let i = 0; i < countInTs.num; i++) {
        playMetronomeClick(toSec(leadAbs + i * unit), i === 0, bus);
      }
      // 이 녹음: 건반·마이크 음의 시각(오디오 시계)을 tickAt으로 악보 위치로 바꿔 칸에 맞춤
      recordTakeCount += 1;
      recordTakeRef.current = {
        id: recordTakeCount, tickAt: tickAtSec, originAbs: startAbs, step: currentStep, isPiano, extraLatency: recordLatency,
        placer: null, added: 0, skipped: 0,
      };
    }
    const lengthSec = follow
      ? (abs, ticks) => follow.timeAtTick(abs + ticks) - follow.timeAtTick(abs)
      : (abs, ticks) => ticks * secondsPerTick;

    // 붙임줄(tie)로 이어진 노트는 첫 조각에서 전체 길이로 한 번만 소리냄
    const tieGroups = {};
    playScore.forEach((measure, mIndex) => {
      measure.beats.forEach(beat => {
        if (!beat.tieId) return;
        const abs = starts[mIndex] + beat.time;
        const g = tieGroups[beat.tieId] || (tieGroups[beat.tieId] = { firstAbs: abs, total: 0 });
        g.firstAbs = Math.min(g.firstAbs, abs);
        g.total += beat.duration;
      });
    });

    // 재생할 소리 목록 (시간순)
    const events = [];
    let endAbs = startAbs;
    playScore.forEach((measure, mIndex) => {
      measure.beats.forEach(beat => {
        const absTime = starts[mIndex] + beat.time;
        if (absTime < startAbs) return;

        let durTicks = beat.duration;
        let skipSound = false;
        if (beat.tieId) {
          const g = tieGroups[beat.tieId];
          if (absTime === g.firstAbs) durTicks = g.total;            // 붙임줄 시작: 전체 길이
          else if (g.firstAbs >= startAbs) skipSound = true;        // 이미 앞 조각에서 소리냄
          else durTicks = g.total - (absTime - g.firstAbs);         // 재생 시작점이 붙임줄 중간
        }
        endAbs = Math.max(endAbs, absTime + beat.duration);
        if (skipSound) return;

        // 기타: 다운스트로크처럼 굵은 줄(6번, 낮은 음)부터 시차를 둠. 피아노: 동시에
        const entries = [...beat.notes].sort((a, b) => (!isPiano && a.string != null && b.string != null
          ? b.string - a.string
          : soundOf(a) - soundOf(b)));
        const strumStep = !isPiano && entries.length > 1
          ? Math.min(STRUM_STEP_SEC, (beat.duration * secondsPerTick * STRUM_MAX_RATIO) / (entries.length - 1))
          : 0;

        entries.forEach((note, i) => {
          const offsetSec = i * strumStep;
          if (note.mute) {
            events.push({ abs: absTime, offsetSec, voice: `s${note.string}`, mute: true });
            return;
          }
          // 노트별 울림 길이(sustain)가 있으면 우선 사용
          const noteTicks = note.sustain || durTicks;
          // 기타는 줄마다 한 소리, 피아노(또는 줄 없는 음)는 건반마다 한 소리
          const voice = !isPiano && note.string != null ? `s${note.string}` : `p${note.pitch}`;
          events.push({ abs: absTime, offsetSec, voice, midi: note.pitch, ticks: noteTicks });
          endAbs = Math.max(endAbs, absTime + noteTicks);
        });
      });
    });
    events.sort((a, b) => (a.abs - b.abs) || (a.offsetSec - b.offsetSec));

    if (events.length === 0 && !isRecording) {
      stopBus(bus);
      handleStop();
      return;
    }
    const endSec = toSec(endAbs);

    // 메트로놈 위치 (시작 지점 이후 첫 박부터)
    let metro = null;
    if (isMetronome || isRecording) {
      const p = fromAbs(playScore, startAbs);
      const unit = beatUnitTicks(timeSigAt(playScore, p.mIndex));
      metro = { mIdx: p.mIndex, mStart: startAbs - p.time, t: Math.ceil(p.time / unit) * unit };
    }

    // 스케줄러: 앞으로 SCHEDULE_LOOKAHEAD_SEC 안에 나올 소리만 예약
    let nextEvent = 0;
    const voiceOnString = {}; // 줄(피아노는 건반)마다 지금 울리고 있는 음 (같은 자리에 새 음이 오면 끊음)
    const schedule = () => {
      const horizon = ctx.currentTime + SCHEDULE_LOOKAHEAD_SEC;

      while (nextEvent < events.length && toSec(events[nextEvent].abs) < horizon) {
        const ev = events[nextEvent++];
        const t = toSec(ev.abs) + ev.offsetSec;
        // 실제 기타처럼 한 줄에는 한 소리만: 앞 음을 끊고 새 음(또는 뮤트)
        releaseVoice(voiceOnString[ev.voice], t);
        if (ev.mute) {
          playPercussiveMute(t, bus);
          voiceOnString[ev.voice] = null;
        } else {
          voiceOnString[ev.voice] = playTone(ev.midi, t, lengthSec(ev.abs, ev.ticks), bus);
        }
      }

      if (metro) {
        for (;;) {
          const ts = timeSigAt(playScore, metro.mIdx);
          const len = timeSigLength(ts);
          if (metro.t >= len) { metro.mIdx += 1; metro.mStart += len; metro.t = 0; continue; }
          const t = toSec(metro.mStart + metro.t);
          if (t >= horizon) break;
          if (!isRecording && t >= endSec) break; // 일반 재생은 곡 끝까지만
          playMetronomeClick(t, metro.t === 0, bus);
          metro.t += beatUnitTicks(ts);
        }
      }
    };

    // 원곡: 시작 위치의 원곡 지점부터 같은 시계로 재생 (원곡보다 악보가 먼저 시작하면 그만큼 늦게 틂)
    const session = { bus, schedTimer: null, rafId: null, original: null, follow: !!follow };
    if (follow) {
      const from = Math.max(0, leadAudioSec);
      if (from < activeAudio.buffer.duration) {
        session.original = playOriginal(activeAudio.buffer, t0 + Math.max(0, -leadAudioSec), from, originalMix.original / 100, bus);
      }
    }

    // 화면 루프: "지금 들리는 위치"에 진행 바를 그림
    const frame = () => {
      if (playbackRef.current !== session) return;
      const heardSec = ctx.currentTime - getOutputLatency();

      // 곡이 끝나면(소리가 실제로 다 나온 뒤) 자연 종료. 여운은 끊지 않음
      if (!isRecording && heardSec >= endSec) {
        finishPlayback(false);
        return;
      }

      const abs = Math.max(startAbs, tickAtSec(heardSec)); // 카운트인 동안은 시작 위치에
      // 녹음이 악보 끝을 지나가면 마디를 늘려서 진행 바가 계속 보이게 함
      if (isRecording) {
        const m = fromAbs(playScore, abs).mIndex;
        if (m >= scoreLenRef.current) {
          setScore(prev => growScore(prev, m));
        }
      }
      updatePlayhead(abs, playScore);
      session.rafId = requestAnimationFrame(frame);
    };

    playbackRef.current = session;
    schedule();
    session.schedTimer = setInterval(schedule, SCHEDULE_INTERVAL_MS);
    session.rafId = requestAnimationFrame(frame);
  }, [score, bpm, cursor, currentStep, recordLatency, handleStop, finishPlayback, isMetronome, isPiano, followOriginal, sourceSync, activeAudio, originalMix]);

  // 튜토 재생: 튜토 화면의 지금 위치부터, 화면에 떨어지는 막대 그대로 소리냄
  //    - 정지하면 그 자리에 멈춤 (다시 누르면 이어서). 끝까지 갔으면 처음부터
  //    - 원곡 같이 재생이면 타임라인 시각이 곧 원곡 시각이라, 원곡을 지금 위치부터 같은 시계로 틂
  //      (처음 위치처럼 원곡 0초보다 앞이면 그만큼 늦게 틂)
  const handlePlayTutorial = useCallback(async (fromStart = false) => {
    const roll = rollRef.current;
    if (!timeline || !roll) return;
    handleStop();
    const token = playTokenRef.current;
    const ctx = await resumeAudioCtx();
    if (token !== playTokenRef.current) return;

    const home = timeline.start + roll.START_TIME;
    let startPos = fromStart ? home : roll.getTime();
    if (startPos >= timeline.duration - 0.05) startPos = home;
    roll.setTime(startPos);
    setPlaybackState('PLAYING');

    const bus = createBus(followOriginal ? originalMix.score / 100 : 1);
    const ctxStart = ctx.currentTime + 0.1;
    const toCtx = (sec) => ctxStart + (sec - startPos);

    // 시작 위치에서 이미 울리고 있던 음은 남은 길이만큼, 그 뒤 음은 처음부터
    const events = timeline.notes.filter(n => n.end > startPos + 0.01);
    let next = 0;
    const voiceOnPitch = {}; // 같은 음이 겹치면 앞 소리를 끊음 (피아노도 같은 건반은 다시 누르면 새로 울림)
    const schedule = () => {
      const horizon = ctx.currentTime + SCHEDULE_LOOKAHEAD_SEC;
      while (next < events.length && toCtx(Math.max(events[next].start, startPos)) < horizon) {
        const n = events[next++];
        const from = Math.max(n.start, startPos);
        const t = toCtx(from);
        releaseVoice(voiceOnPitch[n.pitch], t);
        voiceOnPitch[n.pitch] = playTone(n.pitch, t, n.end - from, bus);
      }
    };

    const session = { bus, schedTimer: null, rafId: null, original: null, follow: followOriginal };
    if (followOriginal && startPos < activeAudio.buffer.duration) {
      session.original = playOriginal(activeAudio.buffer, ctxStart + Math.max(0, -startPos), Math.max(0, startPos), originalMix.original / 100, bus);
    }
    const frame = () => {
      if (playbackRef.current !== session) return;
      const heard = startPos + Math.max(0, ctx.currentTime - getOutputLatency() - ctxStart);
      roll.setTime(Math.min(heard, timeline.duration));
      if (heard >= timeline.duration) {
        finishPlayback(false);
        return;
      }
      session.rafId = requestAnimationFrame(frame);
    };

    playbackRef.current = session;
    schedule();
    session.schedTimer = setInterval(schedule, SCHEDULE_INTERVAL_MS);
    session.rafId = requestAnimationFrame(frame);
  }, [timeline, handleStop, finishPlayback, followOriginal, activeAudio, originalMix]);

  // 튜토 위치: 튜토로 들어가면 커서가 있는 마디에서 시작 (처음 마디면 처음 위치)
  //   튜토를 보는 중에 시간 기준이 바뀌면(같이 재생 켜고 끄기, 원곡 소리 열기, 맞춤 조정)
  //   재생은 멈추고 보던 자리는 새 시각으로 옮겨 그대로 둠
  const shownTimelineRef = useRef(null);
  useEffect(() => {
    const roll = rollRef.current;
    const prev = shownTimelineRef.current;
    shownTimelineRef.current = isTutorialView ? timeline : null;
    if (!isTutorialView || !roll || !timeline || prev === timeline) return;
    if (prev) {
      if (playbackRef.current) handleStop();
      roll.setTime(retimeTimeline(prev, timeline, roll.getTime()));
      return;
    }
    const m = cursorMeasureRef.current;
    roll.setTime(m === 0 ? timeline.start + roll.START_TIME : measureTime(timeline, m) - TUTORIAL_LEAD_SEC);
  }, [isTutorialView, timeline, handleStop]);

  // 원곡과 같이 재생하는 중에 볼륨을 바꾸면 바로 반영 (악보 화면·튜토 모두)
  useEffect(() => {
    const pb = playbackRef.current;
    if (!pb || !pb.follow) return;
    setBusScoreVolume(pb.bus, originalMix.score / 100);
    setOriginalVolume(pb.original, originalMix.original / 100);
  }, [originalMix]);

  useEffect(() => { scoreLenRef.current = score.length; }, [score.length]);

  // 화면을 떠날 때 재생 정리
  useEffect(() => () => {
    const pb = playbackRef.current;
    if (pb) { clearInterval(pb.schedTimer); cancelAnimationFrame(pb.rafId); stopBus(pb.bus); }
  }, []);

  // 붙임줄 조각마다 앞/뒤 조각이 있는지, 앞뒤 조각에 어떤 음이 있는지 (notation.js tieInfoOf)
  const tieInfo = useMemo(() => tieInfoOf(score), [score]);

  // 통상 입력과 실시간 녹음을 모두 처리하는 범용 insertChord
  //    마디 경계를 넘는 길이는 마디마다 잘라서 붙임줄(tieId)로 연결
  // pitches: 넣을 음높이들 (컴퓨터 키는 pitchOfKey로 바꿔서 넘김)
  // keepCursor: 화면 건반 Ctrl+클릭 (커서를 그대로 두고 음만 더해 화음을 쌓음)
  const insertChord = (pitches, overrideTime = null, keepCursor = false) => {
    const targetDur = currentStep;

    // overrideTime이 주어지면(녹음 중) 퀀타이즈된 위치 사용, 아니면 현재 커서 사용
    const basePos = overrideTime || cursor;
    const nextCursor = moveCursor(score, basePos, targetDur);

    // 결과를 먼저 계산함: 한 음도 못 넣었으면 악보도 커서도 그대로 (Guitar Pro처럼)
    const newScore = cloneScore(score);
    const startAbs = toAbs(newScore, basePos.mIndex, basePos.time);
    const segments = splitSpanByMeasures(newScore, startAbs, targetDur);
    ensureMeasures(newScore, fromAbs(newScore, startAbs + targetDur).mIndex);

    const tieId = segments.length > 1 ? Date.now().toString() : null;

    // 각 조각 위치에 비트를 찾거나 새로 만듦
    const segBeats = segments.map(seg => {
      const measure = newScore[seg.mIndex];
      let beat = measure.beats.find(b => b.time === seg.time);
      if (!beat) {
        beat = { time: seg.time, duration: seg.duration, notes: [], tieId };
        measure.beats.push(beat);
      }
      return { measure, beat };
    });

    let collisionOccurred = false;
    let outOfRange = false;
    let added = 0;

    // 같은 음을 내는 키(예: / 와 E)를 함께 눌러도 한 번만
    new Set(pitches).forEach(midi => {

      // 피아노: 줄 없이 음 높이만. 같은 음이 이미 있으면 그대로 둠 (그래도 입력한 것으로 봄)
      if (isPiano) {
        if (midi < PIANO_LOWEST || midi > PIANO_HIGHEST) { outOfRange = true; return; }
        segBeats.forEach(({ beat }) => {
          if (!beat.notes.some(n => !n.mute && n.pitch === midi)) beat.notes.push({ pitch: midi });
        });
        added += 1;
        return;
      }

      if (midi < LOWEST_PITCH || midi > GUITAR_RANGE[1]) {
        outOfRange = true;
        return;
      }

      // 모든 조각에서 비어 있는 줄 중 가장 낮은 프렛
      const bestString = lowestFretString(midi, (s) => segBeats.every(({ beat }) => !noteOnString(beat, s)));

      if (bestString) {
        segBeats.forEach(({ beat }) => { beat.notes.push({ pitch: midi, string: bestString }); });
        added += 1;
      } else {
        collisionOccurred = true;
      }
    });

    if (outOfRange) showStatus(isPiano ? "피아노 건반(A0~C8) 범위를 벗어나는 음입니다." : "기타(E2~E6) 범위를 벗어나는 음입니다. Ctrl+←→로 옥타브를 옮겨 보세요.", true);
    else if (collisionOccurred) showStatus("빈 줄이 없어서 입력하지 못했습니다.", true);

    // 한 음도 못 넣었으면 아무것도 바꾸지 않음
    if (added === 0) return;
    setRangeAnchor(null);

    // 노트가 하나도 안 들어간 비트는 제거
    segBeats.forEach(({ measure, beat }) => {
      if (beat.notes.length === 0) measure.beats = measure.beats.filter(b => b !== beat);
    });
    // 녹음 중 건반 음도 그 녹음의 되돌리기 한 번에 묶음
    if (overrideTime && recordTakeRef.current) recordTakeOf.set(newScore, recordTakeRef.current.id);
    setScore(newScore);

    // 녹음 모드가 아닐 때만 커서를 물리적으로 전진시킴
    if (!overrideTime && !keepCursor) {
      setCursor(nextCursor);
    }
  };

  // 키를 누르는 즉시 소리로 확인 (칠 수 있는 범위만)
  const previewPitch = (midi) => {
    const ok = isPiano ? midi >= PIANO_LOWEST && midi <= PIANO_HIGHEST : midi >= LOWEST_PITCH && midi <= GUITAR_RANGE[1];
    if (ok) playTone(midi, getAudioCtx().currentTime, 0.4);
  };

  // 화면 건반 클릭: 그 음을 입력. Ctrl+클릭은 커서 그대로
  const [mousePitch, setMousePitch] = useState(null); // 마우스로 누르고 있는 건반
  const handleScreenKeyPress = (pitch, keepCursor) => {
    if (playbackState === 'RECORDING') return;
    setMousePitch(pitch);
    previewPitch(pitch);
    insertChord([pitch], null, keepCursor);
  };
  const handleScreenKeyRelease = () => setMousePitch(null);
  // 화면 건반에서 눌린 음: 컴퓨터 키 + 마우스
  const activePitches = new Set([...activeUIKeys].map(pitchOfKey));
  if (mousePitch != null) activePitches.add(mousePitch);

  // 선택된 노트들의 길이를 바꾸고, 바뀐 만큼 뒤의 노트를 모두 당기거나 미는 리플 편집
  //    computeNewDuration(beat) → 새 길이(틱) 또는 { error: 메시지 }
  //    syncDurIdx: 하단 입력 박자를 첫 선택 노트의 새 길이에 맞출지
  const applyRippleDurations = (computeNewDuration, { syncDurIdx = false } = {}) => {
    const starts = buildMeasureStarts(score);

    // 1. 모든 비트를 절대 시간(틱) 기준 1차원 배열로 풀어서 정렬 (기존 위치 추적용 데이터 포함)
    const allBeats = [];
    score.forEach((m, mIdx) => {
      m.beats.forEach(b => {
        allBeats.push({ ...b, absTime: starts[mIdx] + b.time, originalMIndex: mIdx, originalTime: b.time });
      });
    });
    allBeats.sort((a, b) => a.absTime - b.absTime);

    // 2. 선택된 노트들의 절대 시간 수집 (중복 제거)
    const selectedAbsTimes = new Set(selectedNotes.map(sel => starts[sel.mIndex] + sel.time));
    if (selectedAbsTimes.size === 0) return false;

    let cumulativeShift = 0; // 복수 노트 변경으로 인한 누적 밀림/당김 시간
    const shiftedBeats = [];

    // 3. 누적 리플 연산 및 방어 로직
    for (const b of allBeats) {
      const newAbsTime = b.absTime + cumulativeShift;

      // 방어 1: 0박자 이전으로 당겨지는 경우
      if (newAbsTime < 0) {
        showStatus("더 이상 노트를 앞으로 당길 수 없습니다 (0박자 미만).", true);
        return false;
      }

      let newDuration = b.duration;

      // 이 비트가 사용자가 선택한 비트라면 박자 변경 및 누적값 갱신
      if (selectedAbsTimes.has(b.absTime)) {
        const result = computeNewDuration(b);
        if (typeof result === 'object' && result.error) {
          showStatus(result.error, true);
          return false;
        }
        newDuration = result;
        cumulativeShift += newDuration - b.duration;
      }

      shiftedBeats.push({ ...b, absTime: newAbsTime, duration: newDuration });
    }

    // 4. 악보 재조립 및 화음 병합 (마디별 박자표는 그대로 유지)
    // 코드 기호는 음과 따로라 원래 자리에 그대로
    const rebuiltScore = score.map(m => (m.chords ? { ...makeMeasure(m.id, getTimeSig(m)), chords: m.chords } : makeMeasure(m.id, getTimeSig(m))));
    const maxAbs = shiftedBeats.reduce((mx, b) => Math.max(mx, b.absTime), 0);
    ensureMeasures(rebuiltScore, fromAbs(rebuiltScore, maxAbs).mIndex);

    shiftedBeats.forEach(b => {
      const { mIndex: mIdx, time: localTime } = fromAbs(rebuiltScore, b.absTime);

      const existingBeat = rebuiltScore[mIdx].beats.find(eb => eb.time === localTime);
      if (existingBeat) {
        // 같은 음(같은 줄, 또는 줄 없는 같은 높이)이면 뒤에 온 노트가 이김
        const incoming = new Set(b.notes.map(noteId));
        existingBeat.notes = [...existingBeat.notes.filter(n => !incoming.has(noteId(n))), ...b.notes];
        // 한 행에 화음이 부딪혀 겹쳤을 때 "가장 짧은 노트 기준" 반영
        existingBeat.duration = Math.min(existingBeat.duration, b.duration);
      } else {
        rebuiltScore[mIdx].beats.push({ time: localTime, duration: b.duration, notes: b.notes, tieId: b.tieId });
      }
    });

    // 5. 튕겨나감 없는 복수 선택 영역 좌표 재추적
    const nextSelectedNotes = selectedNotes.map(sel => {
      const matchingShiftedBeat = shiftedBeats.find(b =>
        b.originalMIndex === sel.mIndex && b.originalTime === sel.time
      );
      if (matchingShiftedBeat) {
        return { ...sel, ...fromAbs(rebuiltScore, matchingShiftedBeat.absTime), duration: matchingShiftedBeat.duration };
      }
      return sel;
    });

    // 6. 상태 일괄 동기화 (커서 위치 및 UI 길이)
    const rebuiltStarts = buildMeasureStarts(rebuiltScore);
    const sortedNextSelected = [...nextSelectedNotes].sort((a, b) =>
      (rebuiltStarts[a.mIndex] + a.time) - (rebuiltStarts[b.mIndex] + b.time));
    const firstSel = sortedNextSelected[0];

    if (syncDurIdx) {
      const firstBeat = rebuiltScore[firstSel.mIndex].beats.find(b => b.time === firstSel.time);
      if (firstBeat) {
        const idx = DURATION_STEPS.findIndex(d => d === firstBeat.duration || d * 1.5 === firstBeat.duration);
        if (idx !== -1) setDurIdx(idx);
      }
    }

    setScore(rebuiltScore);
    setSelectedNotes(nextSelectedNotes);
    setCursor({ mIndex: firstSel.mIndex, time: firstSel.time });
    return true;
  };

  // [버튼] 선택한 노트들의 길이를 현재 입력 박자(하단 표시)로 맞춤 (리플 편집)
  const handleSetSelectedLength = () => {
    if (editorMode !== 'SELECT') return;
    if (selectedNotes.length === 0) { showStatus("선택된 노트가 없습니다.", true); return; }
    if (applyRippleDurations(() => currentStep)) {
      showStatus(`선택한 노트를 ${formatBeats(currentStep)}박으로 맞췄습니다.`);
    }
  };

  // [버튼] 선택한 노트를 다음 노트가 있는 위치까지 늘림 (뒤 노트는 움직이지 않음)
  //    - 한 열의 노트를 전부 선택: 열의 길이 자체를 늘림. 마디를 넘으면 붙임줄로 나눔
  //    - 화음 중 일부만 선택: 그 노트들의 울림 길이(sustain)만 늘림
  const handleExtendToNextNote = () => {
    if (editorMode !== 'SELECT') return;
    if (selectedNotes.length === 0) { showStatus("선택된 노트가 없습니다.", true); return; }

    const starts = buildMeasureStarts(score);
    const noteAbsTimes = [];
    score.forEach((m, mIdx) => m.beats.forEach(b => {
      if (b.notes.length > 0) noteAbsTimes.push(starts[mIdx] + b.time);
    }));
    noteAbsTimes.sort((a, b) => a - b);

    // 선택을 열(비트) 단위로 묶음
    const groups = new Map();
    selectedNotes.forEach(sel => {
      const key = `${sel.mIndex}-${sel.time}`;
      if (!groups.has(key)) groups.set(key, { mIndex: sel.mIndex, time: sel.time, ids: new Set() });
      groups.get(key).ids.add(sel.id);
    });

    const newScore = cloneScore(score);
    let changed = 0;
    let lastOnes = 0;

    groups.forEach(g => {
      const beat = newScore[g.mIndex] && newScore[g.mIndex].beats.find(b => b.time === g.time);
      if (!beat) return;
      const abs = starts[g.mIndex] + g.time;
      const nextAbs = noteAbsTimes.find(a => a > abs);
      if (nextAbs === undefined) { lastOnes += 1; return; }
      const gap = nextAbs - abs;

      const allSelected = beat.notes.every(n => g.ids.has(noteId(n)));
      if (allSelected) {
        // 다음 노트까지 빈 구간이므로, 마디 경계에서 나눠 붙임줄 조각을 만들어도 겹치지 않음
        const segments = splitSpanByMeasures(newScore, abs, gap);
        beat.duration = segments[0].duration;
        beat.notes.forEach(n => { delete n.sustain; });
        if (segments.length > 1) {
          const tieId = beat.tieId || `${Date.now()}-${abs}`;
          beat.tieId = tieId;
          segments.slice(1).forEach(seg => {
            newScore[seg.mIndex].beats.push({ time: seg.time, duration: seg.duration, notes: beat.notes.map(n => ({ ...n })), tieId });
          });
        }
      } else {
        beat.notes.forEach(n => { if (g.ids.has(noteId(n))) n.sustain = gap; });
      }
      changed += 1;
    });

    if (changed === 0) {
      showStatus("뒤에 노트가 없어서 늘릴 수 없습니다.", true);
      return;
    }
    setScore(newScore);
    showStatus(lastOnes > 0
      ? "다음 노트까지 늘렸습니다. (뒤에 노트가 없는 노트는 그대로 둠)"
      : "다음 노트까지 늘렸습니다.");
  };

  // 선택된 노트들을 옮길 계획을 세움 (아무것도 바꾸지 않음)
  //   moveOne(note, sel, isFree, isPitchFree) → { note: 옮긴 뒤의 노트 } 또는 { error }
  //     isFree(줄): 그 줄이 비었는지 / isPitchFree(음높이): 같은 높이의 음이 없는지 (피아노)
  //   lowFirst: 낮은 음(굵은 줄) 쪽 노트부터 처리할지. 같은 비트 안에서 노트끼리 자리를 비켜 주는 순서
  // 반환: { moves: [{ sel, note }] } 또는 { error }
  const planNoteMoves = (moveOne, lowFirst) => {
    const height = (sel) => (sel.string != null && !isPiano ? -sel.string : soundOf(sel));
    const ordered = [...selectedNotes].sort((a, b) => (lowFirst ? height(a) - height(b) : height(b) - height(a)));
    const occupied = {}; // 비트마다 차 있는 줄과 음높이
    const moves = [];

    for (const sel of ordered) {
      const beat = score[sel.mIndex] && score[sel.mIndex].beats.find(b => b.time === sel.time);
      const note = beat && findNoteById(beat, sel.id);
      if (!note) continue;

      const key = `${sel.mIndex}-${sel.time}`;
      if (!occupied[key]) {
        // 선택된 노트들은 어차피 옮겨 가므로 처음에는 빈자리로 봄
        const movingHere = new Set(selectedNotes.filter(s => s.mIndex === sel.mIndex && s.time === sel.time).map(s => s.id));
        const staying = beat.notes.filter(n => !movingHere.has(noteId(n)));
        occupied[key] = {
          strings: new Set(staying.map(n => n.string).filter(st => st != null)),
          pitches: new Set(staying.filter(n => !n.mute).map(n => n.pitch)),
        };
      }

      const occ = occupied[key];
      const result = moveOne(note, sel, (st) => !occ.strings.has(st), (p) => !occ.pitches.has(p));
      if (result.error) return { error: result.error };
      if (result.note.string != null) occ.strings.add(result.note.string);
      if (!result.note.mute) occ.pitches.add(result.note.pitch);
      moves.push({ sel, note: result.note });
    }
    return { moves };
  };

  // 계획한 이동을 악보에 적용하고, 옮긴 노트를 바로 들려줌
  const applyNoteMoves = (moves) => {
    const now = getAudioCtx().currentTime;
    // 확인 소리는 가장 앞 열(가장 이른 마디·위치)의 음만 (여러 열을 한꺼번에 울리면 소리가 너무 큼)
    const first = moves.reduce((f, { sel }) => (!f || sel.mIndex < f.mIndex || (sel.mIndex === f.mIndex && sel.time < f.time) ? sel : f), null);
    moves.filter(({ sel }) => sel.mIndex === first.mIndex && sel.time === first.time)
      .forEach(({ note }) => (note.mute ? playPercussiveMute(now) : playTone(note.pitch, now, 0.4)));

    setSelectedNotes(moves.map(({ sel, note }) => ({ ...sel, id: noteId(note), string: note.string, pitch: note.pitch, mute: !!note.mute })));
    setScore(prev => {
      const newScore = cloneScore(prev);
      const beatOf = (sel) => newScore[sel.mIndex] && newScore[sel.mIndex].beats.find(b => b.time === sel.time);
      // 먼저 전부 빼고 나서 넣어야 서로 자리를 바꾸는 이동도 안전함
      moves.forEach(({ sel }) => {
        const beat = beatOf(sel);
        if (beat) beat.notes = beat.notes.filter(n => noteId(n) !== sel.id);
      });
      moves.forEach(({ sel, note }) => {
        const beat = beatOf(sel);
        if (!beat) return;
        const placed = { ...note };
        // 편곡이 옮긴 음(from, 보라색)을 사용자가 직접 다른 높이로 옮기면 표시를 지움
        if (placed.from != null && sel.pitch != null && placed.pitch !== sel.pitch) delete placed.from;
        beat.notes.push(placed);
      });
      return newScore;
    });
  };

  const handleSelectModeInput = (e) => {
    // Delete / Backspace: 선택된 노트만 삭제
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      if (selectedNotes.length === 0) return;

      setScore(prev => {
        const newScore = cloneScore(prev);
        
        selectedNotes.forEach(sel => {
          const measure = newScore[sel.mIndex];
          if (!measure) return;
          
          const beatIdx = measure.beats.findIndex(b => b.time === sel.time);
          if (beatIdx !== -1) {
            const beat = measure.beats[beatIdx];
            
            // 선택한 노트만 삭제 (화음의 다른 노트는 보존)
            beat.notes = beat.notes.filter(n => noteId(n) !== sel.id);

            // 만약 지우고 났더니 해당 박자에 남은 노트가 하나도 없다면 비트 자체를 삭제
            if (beat.notes.length === 0) {
              measure.beats.splice(beatIdx, 1);
            }
          }
        });
        return newScore;
      });

      setSelectedNotes([]); // 삭제 후 선택 해제
      return;
    }

    const allNotes = collectAllNotes(score);
    if (allNotes.length === 0) return;

    if (selectedNotes.length === 0) {
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
        const firstNote = allNotes.find(n => n.mIndex > cursor.mIndex || (n.mIndex === cursor.mIndex && n.time >= cursor.time)) || allNotes[allNotes.length - 1];
        setSelectedNotes([firstNote]);
      }
      return;
    }

    // ← →: 다음/이전 노트 선택 (Shift: 여러 개 선택)
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      const isNext = e.key === 'ArrowRight';
      const referenceNote = isNext ? selectedNotes[selectedNotes.length - 1] : selectedNotes[0];
      const same = (a, b) => a.mIndex === b.mIndex && a.time === b.time && a.id === b.id;
      const currentIndex = allNotes.findIndex(n => same(n, referenceNote));

      if (isNext && currentIndex !== -1 && currentIndex < allNotes.length - 1) {
        const targetNote = allNotes[currentIndex + 1];
        if (e.shiftKey) {
          if (!selectedNotes.some(n => same(n, targetNote))) {
            setSelectedNotes(prev => [...prev, targetNote]);
          }
        } else {
          setSelectedNotes([targetNote]);
        }
      } else if (!isNext && currentIndex > 0) {
        const targetNote = allNotes[currentIndex - 1];
        if (e.shiftKey) {
          if (!selectedNotes.some(n => same(n, targetNote))) {
            setSelectedNotes(prev => [targetNote, ...prev]);
          }
        } else {
          setSelectedNotes([targetNote]);
        }
      }
      return;
    }

    // ↑ ↓: 음정 조절 (0프렛 아래로 내려가면 다른 줄로 옮김, 24프렛 제한 없음)
    if (!e.ctrlKey && !e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      const amount = e.shiftKey ? 12 : 1;
      const delta = e.key === 'ArrowUp' ? amount : -amount;

      // 내려갈 때는 낮은 음(굵은 줄) 쪽 노트부터, 올라갈 때는 높은 음 쪽부터 처리해야 서로 자리를 비켜 줌
      const plan = planNoteMoves((note, sel, isFree, isPitchFree) => {
        if (note.mute) return { note }; // 뮤트는 음높이가 없으므로 그대로
        const targetPitch = note.pitch + delta;

        // 피아노: 음 높이만 바꿈 (줄 정보는 그대로 둠: 기타로 돌아갈 때 다시 맞춤)
        if (isPiano) {
          if (targetPitch < PIANO_LOWEST || targetPitch > PIANO_HIGHEST) return { error: "피아노 건반(A0~C8) 범위를 벗어납니다." };
          if (!isPitchFree(targetPitch)) return { error: "같은 높이의 음이 이미 있습니다." };
          return { note: { ...note, pitch: targetPitch } };
        }
        // 기타인데 줄이 없는 음(빨간 음): 옮긴 높이로 줄에 놓을 수 있으면 놓음
        if (note.string == null) {
          if (!isPitchFree(targetPitch)) return { error: "같은 높이의 음이 이미 있습니다." };
          const s = targetPitch >= LOWEST_PITCH ? lowestFretString(targetPitch, isFree) : null;
          return { note: s ? { ...note, pitch: targetPitch, string: s } : { ...note, pitch: targetPitch } };
        }
        if (targetPitch < LOWEST_PITCH) return { error: "기타(E2)로 연주할 수 없는 낮은 음입니다." };

        // 내려가면 굵은 줄(+1) 쪽으로, 올라가면 가는 줄(-1) 쪽으로 빈 줄을 찾음
        const dir = delta < 0 ? 1 : -1;
        for (let s = sel.string; s >= 1 && s <= 6; s += dir) {
          if (targetPitch - TUNING[s] >= 0 && isFree(s)) return { note: { ...note, pitch: targetPitch, string: s } };
        }
        return { error: "이동할 수 있는 빈 줄이 없습니다." };
      }, delta < 0);

      if (plan.error) { showStatus(plan.error, true); return; }
      applyNoteMoves(plan.moves);
      return;
    }

    // Ctrl + ↑ ↓: 같은 음을 다른 줄로 옮김 (자리가 있으면 건너뜀, 0프렛 아래면 한 옥타브 올림)
    if (e.ctrlKey && !e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      if (isPiano) { showStatus("피아노에는 줄이 없습니다. 줄 이동은 기타 악보에서만 됩니다.", true); return; }
      if (selectedNotes.some(sel => sel.string == null)) {
        showStatus("줄이 없는 음(빨간 음)이 있습니다. ↑↓로 음 높이를 옮기면 칠 수 있는 줄에 놓입니다.", true);
        return;
      }
      const stringDelta = e.key === 'ArrowUp' ? -1 : 1;

      const plan = planNoteMoves((note, sel, isFree) => {
        // 옮기려는 방향으로 빈 줄을 찾을 때까지 한 칸씩 전진
        let target = null;
        for (let s = sel.string + stringDelta; s >= 1 && s <= 6; s += stringDelta) {
          if (isFree(s)) { target = s; break; }
        }
        if (target === null) return { error: "더 이상 이동할 빈 줄이 없습니다." };
        if (note.mute) return { note: { ...note, string: target } };

        // 그 줄의 개방현보다 낮으면 칠 수 없으므로 한 옥타브씩 올림
        let pitch = note.pitch;
        while (pitch < TUNING[target]) pitch += 12;
        return { note: { ...note, pitch, string: target } };
      }, stringDelta > 0);

      if (plan.error) { showStatus(plan.error, true); return; }
      applyNoteMoves(plan.moves);
      return;
    }

    // - / =: 선택된 노트 길이 조절 (리플 편집)
    if (e.key === '-' || e.key === '=') {
      const stepChange = e.key === '=' ? 1 : -1;
      applyRippleDurations((b) => {
        let currentDurIdx = DURATION_STEPS.findIndex(d => d === b.duration || d * 1.5 === b.duration);
        if (currentDurIdx === -1) currentDurIdx = durIdx;
        const nextDurIdx = currentDurIdx + stepChange;

        // 방어 2: 가장 짧은/긴 박자 제한
        if (nextDurIdx < 0) return { error: "가장 짧은 박자 제한에 도달하여 더 이상 줄일 수 없습니다." };
        if (nextDurIdx >= DURATION_STEPS.length) return { error: "더 이상 박자를 늘릴 수 없습니다." };
        return DURATION_STEPS[nextDurIdx] * (isDotted ? 1.5 : 1);
      }, { syncDurIdx: true });
      return;
    }
  };

  
  // 2. TAB 입력 모드 (Guitar Pro처럼 TAB 위에서 줄을 고르고 숫자로 프렛)
  //   ↑↓ 줄, 숫자 = 현재 줄의 프렛 (0.8초 안에 이어 치면 두 자리, 24까지), X = 뮤트.
  //   같은 자리의 다른 줄 음은 그대로라 줄을 옮겨 가며 치면 화음. 자동 전진(토글)이 켜져 있으면 치고 나서 다음 자리로.
  //   커서 자리에 비트가 있으면 그 비트(붙임줄이면 묶음 전체)에 넣고, 없으면 입력 길이로 새 비트 (마디를 넘으면 붙임줄).
  const cancelPendingFret = () => {
    const pending = pendingFretRef.current;
    if (pending && pending.timer) clearTimeout(pending.timer);
    pendingFretRef.current = null;
  };

  // spec: { fret } 또는 { mute: true }. at: 넣을 자리. 반환: 넣은 뒤의 { score, nextPos }
  const placeOnString = (string, spec, { at = cursor, advance = false } = {}) => {
    const note = spec.mute ? { string, mute: true } : { pitch: TUNING[string] + spec.fret, string };
    const beatHere = score[at.mIndex] && score[at.mIndex].beats.find(b => b.time === at.time);
    let next;
    if (beatHere) {
      const tieId = beatHere.tieId;
      next = score.map((m, mi) => ({
        ...m,
        beats: m.beats.map(b => {
          const target = (mi === at.mIndex && b.time === at.time) || (tieId && b.tieId === tieId);
          return target ? { ...b, notes: [...b.notes.filter(n => n.string !== string), { ...note }] } : b;
        }),
      }));
    } else {
      const abs = toAbs(score, at.mIndex, at.time);
      next = pasteAt(score, abs, { length: currentStep, items: [{ offset: 0, beat: { time: 0, duration: currentStep, notes: [note] } }] }, { isPiano: false });
    }
    const nextPos = moveCursor(next, at, currentStep);
    if (advance && nextPos.mIndex >= next.length) next = ensureMeasures(cloneScore(next), nextPos.mIndex);
    setScore(next);
    setRangeAnchor(null);
    if (advance) setCursor(nextPos);
    const now = getAudioCtx().currentTime;
    if (note.mute) playPercussiveMute(now); else playTone(note.pitch, now, 0.4);
    return { score: next, nextPos };
  };

  // 숫자 하나: 바로 넣고, 두 자리가 될 수 있으면(1, 2) 잠깐 기다림. 자동 전진이면 기다리는 동안 커서를 넘기지 않음
  const typeFretDigit = (d) => {
    const now = Date.now();
    const pending = pendingFretRef.current;
    if (pending && pending.string === tabString && now - pending.at <= TWO_DIGIT_MS && pending.digit * 10 + d <= MAX_FRET) {
      cancelPendingFret();
      placeOnString(tabString, { fret: pending.digit * 10 + d }, { at: pending.pos, advance: tabAdvance });
      return;
    }
    let at = cursor;
    if (pending) {
      // 이어지지 않는 숫자: 기다리던 전진을 먼저 끝내고 그다음 자리에 새로 넣음
      if (pending.timer && tabAdvance) at = pending.nextPos;
      cancelPendingFret();
    }
    const mayContinue = d >= 1 && d * 10 <= MAX_FRET;
    const wait = tabAdvance && mayContinue;
    const { nextPos } = placeOnString(tabString, { fret: d }, { at, advance: tabAdvance && !wait });
    const entry = { digit: d, at: now, pos: at, string: tabString, nextPos, timer: null };
    if (wait) {
      setCursor(at);
      entry.timer = setTimeout(() => {
        if (pendingFretRef.current !== entry) return;
        pendingFretRef.current = null;
        setScore(prev => growScore(prev, nextPos.mIndex));
        setCursor(nextPos);
      }, TWO_DIGIT_MS);
    }
    pendingFretRef.current = mayContinue ? entry : null;
  };

  // 현재 줄의 음만 지움 (Backspace, 구간 선택이 없을 때). 비트가 비면 비트도 지우고 자리는 그대로
  const removeOnString = (string) => {
    const beatHere = score[cursor.mIndex] && score[cursor.mIndex].beats.find(b => b.time === cursor.time);
    if (!beatHere || !beatHere.notes.some(n => n.string === string)) return;
    const tieId = beatHere.tieId;
    setScore(score.map((m, mi) => ({
      ...m,
      beats: m.beats
        .map(b => ((mi === cursor.mIndex && b.time === cursor.time) || (tieId && b.tieId === tieId)
          ? { ...b, notes: b.notes.filter(n => n.string !== string) } : b))
        .filter(b => b.notes.length > 0),
    })));
  };

  // 반환: 이 모드에서 처리했으면 true (아니면 입력 모드와 같은 처리로 넘김)
  const handleTabModeInput = (e) => {
    if (isPiano || e.ctrlKey || e.metaKey || e.altKey) return false;
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      setTabString(s => Math.min(STRING_COUNT, Math.max(1, s + (e.key === 'ArrowDown' ? 1 : -1))));
      return true;
    }
    if (/^[0-9]$/.test(e.key) && !e.shiftKey) {
      e.preventDefault();
      if (!e.repeat) typeFretDigit(Number(e.key));
      return true;
    }
    if (e.key.toLowerCase() === 'x' && !e.shiftKey) {
      placeOnString(tabString, { mute: true }, { advance: tabAdvance });
      return true;
    }
    if (e.key === 'Backspace' && !inputRange) {
      e.preventDefault();
      removeOnString(tabString);
      return true;
    }
    return false;
  };

  // 지판 클릭: 그 줄이 현재 줄이 되고 그 프렛을 입력. Ctrl+클릭은 자동 전진하지 않음
  const handleFretPick = (string, fret, keepCursor) => {
    cancelPendingFret();
    setTabString(string);
    placeOnString(string, { fret }, { advance: tabAdvance && !keepCursor });
  };

  // --- 되돌리기 / 다시 하기 ---
  // 악보(score)나 악기(instrument)가 바뀔 때마다 바뀌기 전 모습을 쌓아 둠 (최근 HISTORY_LIMIT번).
  // 음 편집, 붙여넣기, 박자표, 악기 전환, 원곡 변환, 파일 열기, 새 악보가 모두 여기로 들어옴. BPM은 넣지 않음.
  // 커서가 악보 끝을 넘어가며 빈 마디만 늘어난 것은 편집이 아니므로 쌓지 않음.
  // 되돌리면 커서는 그 편집 직전 자리로. 기록은 이 화면에만 (새로고침하면 사라짐).
  const HISTORY_LIMIT = 100;
  const undoStackRef = useRef([]);
  const redoStackRef = useRef([]);
  const lastStateRef = useRef(null);   // 마지막으로 화면에 반영된 { score, instrument, cursor }
  const restoringRef = useRef(null);   // 되돌리기로 넣은 상태는 다시 쌓지 않음
  const lastPushedTakeRef = useRef(undefined); // 마지막으로 쌓은 변화의 녹음 번호 (녹음 한 번 = 되돌리기 한 번)
  useEffect(() => {
    const last = lastStateRef.current;
    const now = { score, instrument, cursor };
    lastStateRef.current = now;
    const restoring = restoringRef.current;
    if (restoring && restoring.score === score && restoring.instrument === instrument) { restoringRef.current = null; return; }
    if (!last || (last.score === score && last.instrument === instrument)) return;
    const onlyEmptyMeasuresAdded = last.instrument === instrument && score.length > last.score.length
      && score.slice(last.score.length).every(m => m.beats.length === 0 && !(m.chords && m.chords.length) && !m.key)
      && JSON.stringify(score.slice(0, last.score.length)) === JSON.stringify(last.score);
    if (onlyEmptyMeasuresAdded) return;
    // 같은 녹음의 다음 음: 녹음 전 모습이 이미 쌓여 있음
    const take = recordTakeOf.get(score);
    if (take !== undefined && take === lastPushedTakeRef.current) return;
    lastPushedTakeRef.current = take;
    undoStackRef.current.push(last);
    if (undoStackRef.current.length > HISTORY_LIMIT) undoStackRef.current.shift();
    redoStackRef.current = [];
  }, [score, instrument, cursor]);

  const restoreState = (target) => {
    if (playbackState !== 'STOPPED') handleStop();
    restoringRef.current = target;
    setScore(target.score);
    setInstrument(target.instrument);
    setCursor(target.cursor);
    setSelectedNotes([]);
    setRangeAnchor(null);
  };
  const handleUndo = () => {
    const prev = undoStackRef.current.pop();
    if (!prev) { showStatus("되돌릴 작업이 없습니다.", true); return; }
    redoStackRef.current.push(lastStateRef.current);
    restoreState(prev);
    showStatus(`되돌렸습니다. (더 되돌릴 수 있는 작업 ${undoStackRef.current.length}개)`);
  };
  const handleRedo = () => {
    const next = redoStackRef.current.pop();
    if (!next) { showStatus("다시 할 작업이 없습니다.", true); return; }
    undoStackRef.current.push(lastStateRef.current);
    restoreState(next);
    showStatus(`다시 했습니다. (더 다시 할 수 있는 작업 ${redoStackRef.current.length}개)`);
  };

  // --- 복사·잘라내기·붙여넣기·복제 (입력 모드) ---
  // 클립보드는 이 화면 안에서만 (다른 프로그램과 주고받지 않음). { length, items } (scoreEdit.js copyRange)
  const clipboardRef = useRef(null);

  // 편집할 구간: 선택 구간, 없으면 커서 열 (커서 자리 음이 더 길면 그 길이를 입력 길이 단위로 올림)
  const editSpan = () => {
    if (inputRange) return inputRange;
    const c = toAbs(score, cursor.mIndex, cursor.time);
    const len = Math.ceil(Math.max(currentStep, beatSpanAt(score, c)) / currentStep) * currentStep;
    return { start: c, end: c + len };
  };

  // "코드 같이"가 켜져 있으면 클립보드에 구간 안 코드 기호도 넣고(chords: [{ offset, chord }]), 붙일 때 같이 붙임.
  // X는 자리 유지라 악보의 기호는 그대로. D는 기호도 복제하고 뒤의 기호를 밂
  const handleClipboardKey = (key) => {
    const opts = { isPiano };
    if (key === 'v') {
      const clip = clipboardRef.current;
      if (!clip) { showStatus("붙여넣을 내용이 없습니다. 먼저 Ctrl+C로 복사하세요.", true); return; }
      const at = inputRange ? inputRange.start : toAbs(score, cursor.mIndex, cursor.time);
      let next = pasteAt(score, at, clip, opts);
      const nChords = chordFollow && clip.chords ? clip.chords.length : 0;
      if (nChords) next = pasteChords(next, at, clip.chords);
      setScore(next);
      setRangeAnchor(null);
      setCursor(fromAbs(next, at + clip.length));
      showStatus(`붙여넣었습니다 (${formatBeats(clip.length)}박${nChords ? `, 코드 기호 ${nChords}개` : ''}).`);
      return;
    }
    const { start, end } = editSpan();
    const clip = copyRange(score, start, end);
    if (chordFollow) {
      const chords = copyChords(score, start, end);
      if (chords.length) clip.chords = chords;
    }
    const nChords = clip.chords ? clip.chords.length : 0;
    if (clip.items.length === 0 && nChords === 0) { showStatus("선택한 자리에 음이 없습니다.", true); return; }
    const withChordsText = nChords ? ` (코드 기호 ${nChords}개 포함)` : '';
    if (key === 'c') {
      clipboardRef.current = clip;
      showStatus(`${formatBeats(clip.length)}박을 복사했습니다${withChordsText}.`);
    } else if (key === 'x') {
      clipboardRef.current = clip;
      const next = clearRange(score, start, end);
      setScore(next);
      setRangeAnchor(null);
      setCursor(fromAbs(next, start));
      showStatus(`${formatBeats(clip.length)}박을 잘라냈습니다 (자리는 그대로${nChords ? `, 코드 기호 ${nChords}개는 복사만` : ''}).`);
    } else if (key === 'd') {
      // 바로 뒤에 복제하고, 복제한 쪽을 선택해 둠 (Ctrl+D를 다시 누르면 또 이어서 복제)
      const len = end - start;
      let next = duplicateRange(score, start, end, opts);
      let note = '';
      if (chordFollow) {
        const r = followDuplicate(score, next, start, end);
        next = r.score;
        note = chordFollowNote(r);
      }
      setScore(next);
      startRangeAt(fromAbs(next, end), len);
      setCursor(fromAbs(next, end));
      showStatus(`${formatBeats(len)}박을 바로 뒤에 복제했습니다.${note}`);
    }
  };

  // --- 반주 만들기 (ACCOMP_PLAN.md 5장, 기타는 12장): 코드 창 반주 줄. 패턴 목록은 악기마다 ---
  // 범위는 선택 구간이 있으면 그 구간, 없으면 곡 전체. 만들기·지우기 한 번이 되돌리기 한 번 (악보를 한 번에 바꿈)
  const accompInstrument = isPiano ? 'piano' : 'guitar';
  const accompPattern = accompPatterns[accompInstrument];
  const setAccompPattern = (id) => setAccompPatterns(prev => ({ ...prev, [accompInstrument]: id }));
  const accompScope = useMemo(
    () => (editorMode === 'CHORD' && !isTutorialView ? accompanyScope(score, inputRange || {}) : null),
    [editorMode, isTutorialView, score, inputRange],
  );
  const makeAccompaniment = () => {
    if (playbackState !== 'STOPPED') handleStop();
    const result = accompany(score, { bpm: bpm > 0 ? bpm : DEFAULT_BPM, pattern: accompPattern, instrument: accompInstrument, ...(inputRange || {}) });
    if (result.added === 0) { showStatus('넣을 반주 음이 없습니다.', true); return; }
    setScore(result.score);
    showStatus(accompanySummary({ ...result, pattern: accompPattern }));
  };
  const removeAccompaniment = () => {
    if (playbackState !== 'STOPPED') handleStop();
    const result = clearAccompaniment(score, inputRange || {});
    if (result.removed === 0) { showStatus('지울 반주 음이 없습니다.', true); return; }
    setScore(result.score);
    showStatus(`반주 ${result.removed}음을 지웠습니다.`);
  };

  // --- 조 (REHARM_PLAN.md 2장): 코드 창 맨 위 조 줄. 커서가 있는 마디부터 바뀜 (되돌리기 한 번) ---
  // value = 그 마디에서 조가 바뀌면 그 조, 아니면 'same'(앞과 같음 / 조 없음)
  const keyRow = useMemo(() => {
    if (editorMode !== 'CHORD' || isTutorialView) return null;
    const mi = cursor.mIndex;
    const own = keyChanges(score).find(k => k.mIndex === mi);
    return { value: own ? keyChoiceId(own.key) : 'same', prev: mi > 0 ? keyAt(score, mi - 1) : null, measure: mi + 1 };
  }, [editorMode, isTutorialView, score, cursor.mIndex]);
  const changeKey = (id) => {
    const mi = cursor.mIndex;
    const next = setKeyAt(score, mi, id === 'same' ? null : parseKeyId(id));
    if (next === score) {
      const cur = keyAt(score, mi);
      showStatus(`${mi + 1}마디는 이미 ${cur ? keyName(cur) : '조 없음'}입니다.`);
      return;
    }
    setScore(next);
    const now = keyAt(next, mi);
    showStatus(id === 'same'
      ? `${mi + 1}마디부터 ${now ? `앞과 같은 조(${keyName(now)})로` : '조 없음으로'} 바꿨습니다.`
      : `${mi + 1}마디부터 ${keyName(now)}로 바꿨습니다.`);
  };

  const handleKeyDown = useCallback((e) => {
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;

    // 단축키 안내가 열려 있으면 Esc로 닫기만 하고 편집 키는 막음
    if (isHelpOpen) {
      if (e.key === 'Escape') setIsHelpOpen(false);
      return;
    }
    // 기타로 바꾸기 창, 녹음 지연 창이 열려 있으면 편집 키는 막음 (Esc·Enter는 창이 직접 처리)
    if (isGuitarSwitchOpen || isLatencyOpen) return;

    // 스페이스바: 재생 / 녹음 / 정지 토글
    if (e.key === ' ') {
      e.preventDefault();
      // 키보드(Tab)로 버튼에 포커스가 가 있어도 그 버튼이 눌리지 않게 함
      if (document.activeElement && document.activeElement.tagName === 'BUTTON') document.activeElement.blur();
      if (playbackState === 'PLAYING' || playbackState === 'RECORDING') {
        handleStop();
      } else if (isTutorialView) {
        handlePlayTutorial();
      } else {
        handlePlay('MEASURE');
      }
      return;
    }

    // 튜토에서는 악보가 안 보이므로 편집 키를 막음
    if (isTutorialView) return;

    // Ctrl+Z 되돌리기, Ctrl+Shift+Z / Ctrl+Y 다시 하기 (입력·선택·TAB 입력 모드 모두)
    if ((e.ctrlKey || e.metaKey) && ['z', 'y'].includes(e.key.toLowerCase())) {
      e.preventDefault();
      if (e.key.toLowerCase() === 'y' || e.shiftKey) handleRedo();
      else handleUndo();
      return;
    }

    // Alt+K: 컴퓨터 키보드 피아노 입력 켜고 끄기 (어느 모드에서나, 맥 Option+K도 e.code로 알아봄)
    if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyK') {
      e.preventDefault();
      togglePianoKeys();
      return;
    }

    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) e.preventDefault();

    // A: 코드 모드 들어가기 (컴퓨터 건반 입력이 꺼져 있을 때만. 켜져 있으면 건반 옆 키라 잘못 누르기 쉬움).
    //    코드 모드에서는 A가 근음 키가 아니므로 건반이 켜져 있어도 나옴 (툴바 버튼으로 들어온 경우)
    if (e.key.toLowerCase() === 'a' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat && (!pianoKeysOn || editorMode === 'CHORD')) {
      e.preventDefault();
      changeMode(editorMode === 'CHORD' ? 'INPUT' : 'CHORD');
      return;
    }
    
    // 모드 전환
    if (e.key === '`') {
      e.preventDefault();
      changeMode(editorMode === 'SELECT' ? 'INPUT' : 'SELECT');
      return;
    }
    if (e.key === ']') {
      e.preventDefault();
      if (isPiano) { showStatus("TAB 입력은 기타 악보에서만 씁니다.", true); return; }
      changeMode(editorMode === 'TAB' ? 'INPUT' : 'TAB');
      return;
    }

    // 모드별 분기
    if (editorMode === 'SELECT') {
      handleSelectModeInput(e);
      return;
    }
    if (editorMode === 'CHORD') {
      handleChordModeInput(e);
      return;
    }
    // TAB 입력 모드 전용 키(숫자, ↑↓, X, 현재 줄 Backspace). 나머지(←→, 구간, 복사, Delete)는 입력 모드와 같이 아래에서
    if (editorMode === 'TAB') {
      if (!/^[0-9]$/.test(e.key)) cancelPendingFret();
      if (handleTabModeInput(e)) return;
    }

    // 입력 모드(+ TAB 입력 공용): 음 입력과 커서 이동
    const key = e.key.toLowerCase();
    
    // 화면 스크롤 방지
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();

    // Ctrl(맥은 Cmd)을 누르고 있으면 명령 키: 건반 입력으로 쓰지 않음 (Ctrl+C의 C가 E3로 들어가지 않게)
    const mod = e.ctrlKey || e.metaKey;

    // Ctrl + ← →: 입력 옥타브 옮기기 (건반 입력 모드에서만)
    if (mod && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      if (editorMode !== 'INPUT') return;
      const next = Math.min(MAX_OCTAVE, Math.max(MIN_OCTAVE, octave + (e.key === 'ArrowRight' ? 1 : -1)));
      if (next !== octave) setOctave(next);
      else showStatus(`옥타브는 C${MIN_OCTAVE} ~ C${MAX_OCTAVE} 사이에서 바꿀 수 있습니다.`, true);
      return;
    }
    // Ctrl + C / X / V / D: 복사, 잘라내기(자리 유지), 붙여넣기, 바로 뒤에 복제
    if (mod && !e.shiftKey && ['c', 'x', 'v', 'd'].includes(key)) {
      e.preventDefault(); // Ctrl+D는 브라우저 즐겨찾기 추가
      handleClipboardKey(key);
      return;
    }
    // 그 밖의 Ctrl 조합은 여기서 끝 (Ctrl + - / = 는 브라우저 확대·축소로 남겨 둠)
    if (mod) return;

    // Shift + ← →: 구간 선택을 한 열씩 늘리고 줄임 (처음 누르면 지금 커서 열에서 시작)
    if (e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      // 경계선을 지금 입력 길이만큼 옮김 (처음이면 커서 열에서 시작해 누른 쪽으로 한 열)
      const c = toAbs(score, cursor.mIndex, cursor.time);
      const right = e.key === 'ArrowRight';
      const anchorAbs = rangeAnchor ? toAbs(score, rangeAnchor.mIndex, rangeAnchor.time) : c;
      const anchorEnd = rangeAnchor ? anchorAbs + rangeAnchor.len : c + currentStep;
      const from = rangeAnchor ? rangeEdge : (right ? anchorEnd : anchorAbs);
      const edge = Math.max(0, from + (right ? currentStep : -currentStep));
      if (!rangeAnchor) setRangeAnchor({ mIndex: cursor.mIndex, time: cursor.time, len: currentStep });
      setRangeEdge(edge);
      // 커서는 움직이는 쪽 끝 열에
      const next = fromAbs(score, edge > anchorAbs ? Math.max(anchorAbs, edge - currentStep) : edge);
      setScore(prev => growScore(prev, fromAbs(prev, edge).mIndex));
      setCursor(next);
      return;
    }
    if (e.key === 'Escape') { setRangeAnchor(null); return; }

    if (editorMode === 'INPUT' && pianoKeysOn && !e.altKey && PIANO_MAP[key] !== undefined && !e.repeat) {
      // 녹음 모드일 때 첫 건반을 누른 순간의 "정확한 시간"을 측정하여 퀀타이즈(스냅)
      const take = recordTakeRef.current;
      if (playbackState === 'RECORDING' && take && chordAccumulatorRef.current.size === 0) {
        // 사용자는 출력 지연만큼 늦게 들리는 메트로놈(원곡)에 맞춰 누르므로 지연(+ 녹음 지연 맞춤)을 빼고 계산. 카운트인 중이면 녹음 시작 위치
        // (녹음의 시계 tickAt: 고정 BPM 또는 원곡의 박)
        const pressAbs = Math.max(take.originAbs, take.tickAt(getAudioCtx().currentTime - getOutputLatency() - take.extraLatency));

        // 마디 시작을 기준으로 입력 단위(step) 그리드에 가장 가까운 곳으로 반올림
        const pos = fromAbs(score, Math.floor(pressAbs));
        const snapped = Math.round((pos.time + (pressAbs - Math.floor(pressAbs))) / currentStep) * currentStep;

        lastRecordPressTimeRef.current = snapped >= measureLengthAt(score, pos.mIndex)
          ? { mIndex: pos.mIndex + 1, time: 0 }
          : { mIndex: pos.mIndex, time: snapped };
      }

      activeKeysRef.current.add(key);
      chordAccumulatorRef.current.add(key);
      setActiveUIKeys(new Set(activeKeysRef.current));

      previewPitch(pitchOfKey(key));
      return;
    }

    // - / = 또는 ↓ / ↑: 입력 길이 조절
    const durationKeys = editorMode === 'INPUT'; // TAB 입력에서 ↑↓는 줄 이동
    if (key === '-' || (durationKeys && e.key === 'ArrowDown')) setDurIdx(p => Math.max(0, p - 1));
    if (key === '=' || (durationKeys && e.key === 'ArrowUp')) setDurIdx(p => Math.min(DURATION_STEPS.length - 1, p + 1));
    if (key === '\\') setIsDotted(p => !p);

    // Backspace: 음만 지우고 자리는 남김. Delete: 지운 만큼 뒤의 음을 앞으로 당김
    //   구간 선택이 있으면 그 구간, 없으면 커서 자리 (Backspace는 그 음, 붙임줄이면 묶음 전체.
    //   Delete는 그 음의 길이만큼, 빈자리면 다음 음 전까지 최대 한 열만큼)
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      const c = toAbs(score, cursor.mIndex, cursor.time);
      let start;
      let end;
      if (inputRange) {
        ({ start, end } = inputRange);
      } else if (e.key === 'Backspace') {
        start = tieStartAt(score, c);
        end = start + 1;
      } else {
        start = c;
        end = c + (beatSpanAt(score, c) || Math.min(currentStep, nextBeatAfter(score, c) - c));
      }
      let next = e.key === 'Delete' ? deleteRange(score, start, end) : clearRange(score, start, end);
      // "코드 같이": Delete는 구간 안 기호를 지우고 뒤의 기호를 같이 당김 (Backspace는 자리가 그대로라 기호도 그대로)
      let note = '';
      if (e.key === 'Delete' && chordFollow) {
        const r = followDelete(score, next, start, end);
        next = r.score;
        note = chordFollowNote(r);
      }
      setScore(next);
      setRangeAnchor(null);
      if (inputRange) {
        setCursor(fromAbs(next, start));
        showStatus(e.key === 'Delete'
          ? `선택한 ${formatBeats(end - start)}박을 지우고 뒤의 음을 앞으로 당겼습니다.${note}`
          : `선택한 ${formatBeats(end - start)}박의 음을 지웠습니다 (자리는 그대로).`);
      } else if (note) {
        showStatus(note.trim());
      }
      return;
    }

    if (e.key === 'ArrowRight') {
      setRangeAnchor(null);
      const next = moveCursor(score, cursor, currentStep);
      // 커서가 악보 끝을 넘어가면 마디를 새로 만듦 (마지막 마디의 박자표를 이어받음)
      setScore(prev => growScore(prev, next.mIndex));
      setCursor(next);
    }

    if (e.key === 'ArrowLeft') {
      setRangeAnchor(null);
      setCursor(moveCursor(score, cursor, -currentStep));
    }
  }, [score, cursor, durIdx, isDotted, currentStep, bpm, octave, editorMode, selectedNotes, playbackState, handlePlay, handleStop, isHelpOpen, isGuitarSwitchOpen, isLatencyOpen, isTutorialView, handlePlayTutorial, isPiano, rangeAnchor, rangeEdge, inputRange, tabString, tabAdvance, view, pianoKeysOn, chordSel, selectedChord, chordQuantize, chordSymbolOnly, chordFollow, shapePick]);

  const handleKeyUp = useCallback((e) => {
    const key = e.key.toLowerCase();
    if (PIANO_MAP[key] !== undefined) {
      activeKeysRef.current.delete(key);
      setActiveUIKeys(new Set(activeKeysRef.current));

      if (activeKeysRef.current.size === 0 && chordAccumulatorRef.current.size > 0) {
        const keysToProcess = new Set(chordAccumulatorRef.current);
        chordAccumulatorRef.current.clear(); 
        
        // 녹음 중일 땐 퀀타이즈된 시간으로 전달, 아닐 땐 일반 입력
        if (playbackState === 'RECORDING' && lastRecordPressTimeRef.current) {
           insertChord([...keysToProcess].map(pitchOfKey), lastRecordPressTimeRef.current);
           lastRecordPressTimeRef.current = null;
        } else {
           insertChord([...keysToProcess].map(pitchOfKey));
        }
      }
    }
  }, [score, cursor, currentStep, octave, playbackState, isPiano]);

  // 버튼을 마우스로 눌러도 포커스를 가져가지 않게 함 (클릭은 그대로 동작)
  //    포커스가 남아 있으면 스페이스바를 눌렀을 때 그 버튼이 다시 눌리는 문제가 있었음.
  //    끌 수 있는 버튼(코드 창 목록)은 기본 동작을 막으면 끌기가 시작되지 않아서, 막지 않고 포커스만 바로 뺌
  useEffect(() => {
    const keepFocusOff = (e) => {
      const btn = e.target.closest && e.target.closest('button');
      if (!btn) return;
      if (btn.draggable) {
        setTimeout(() => { if (document.activeElement === btn) btn.blur(); }, 0);
        return;
      }
      e.preventDefault();
    };
    document.addEventListener('mousedown', keepFocusOff, true);
    return () => document.removeEventListener('mousedown', keepFocusOff, true);
  }, []);

  // 키보드 이벤트 등록
  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [handleKeyDown, handleKeyUp]);

  const isSelectMode = editorMode === 'SELECT';
  // "원곡 소리" 줄: 악보 화면은 원곡 패널 안에, 튜토는 튜토 위에 같은 줄
  const originalRowProps = {
    audio: activeAudio, sync: sourceSync, note: activeOriginalNote, on: originalOn, onToggle: setOriginalOn,
    mix: originalMix, onMixChange: changeOriginalMix, onOffsetChange: changeSyncOffset, onOpen: handleOpenOriginal,
  };
  const isRecording = playbackState === 'RECORDING';
  const cursorBeat = Math.round((cursor.time / beatUnitTicks(cursorTimeSig) + 1) * 100) / 100;
  // 코드 창이 열려 있으면 악보 줄을 창 폭만큼 좁힘
  const isChordPanelOpen = editorMode === 'CHORD' && !isTutorialView;
  // 악보 한 줄 폭: 잰 작업 영역 폭(재기 전에는 예전 기본 1200px)에서 코드 창 폭을 빼고, 너무 좁으면 최소 폭
  const scoreLineWidth = Math.max(MIN_LINE_WIDTH, (scoreRoom ?? LINE_WIDTH) - (isChordPanelOpen ? CHORD_PANEL_WIDTH : 0));

  return (
    <div className="app" data-theme={theme} ref={appRef}>

      {/* 도구 줄 */}
      <div className="toolbar" role="toolbar" aria-label="편집 도구" ref={toolbarRef}>

        <div id="toolbar-modes" className="tool-group">
          <div className="toggle-group" role="group" aria-label="편집 모드">
            {MODES.map(m => (
              <button key={m.id} aria-pressed={editorMode === m.id} onClick={() => changeMode(m.id)} disabled={isTutorialView || (isPiano && m.id === 'TAB')}
                title={`${m.label} 모드 (${m.key})`}>{m.label}</button>
            ))}
          </div>
        </div>


        <div id="toolbar-playback" className="tool-group" role="group" aria-label="재생">
          {isTutorialView ? (
            <>
              <button className="tool-button" onClick={() => handlePlayTutorial(true)} title="튜토를 처음부터 재생"><IconPlayFromStart /></button>
              <button className="tool-button" onClick={() => handlePlayTutorial()} title="튜토를 지금 위치부터 재생 (Space)"><IconPlay /></button>
            </>
          ) : (
            <>
              <button className="tool-button" onClick={() => handlePlay('ALL')} title="처음부터 재생"><IconPlayFromStart /></button>
              <button className="tool-button" onClick={() => handlePlay('MEASURE')} title="커서가 있는 마디부터 재생 (Space)"><IconPlayMeasure /></button>
              <button className="tool-button" onClick={() => handlePlay('CURSOR')} title="커서 위치부터 재생"><IconPlay /></button>
              <button className={`tool-button${isRecording ? ' is-recording' : ''}`} onClick={() => handlePlay('RECORD')}
                title="커서가 있는 마디부터 실시간 녹음 (한 마디 카운트인)"><IconRecord /></button>
            </>
          )}
          <button className="tool-button" onClick={handleStop} title={isTutorialView ? '멈춤 (Space, 그 자리에서 멈춤)' : '정지 (Space)'}><IconStop /></button>
          <button className="tool-button" aria-pressed={isMetronome} onClick={() => setIsMetronome(!isMetronome)} disabled={isTutorialView} title="메트로놈 켜기/끄기"><IconMetronome /></button>
        </div>

        <div id="toolbar-tempo" className="tool-group">
          <span className="tool-label">BPM</span>
          <input
            className="input-box bpm"
            type="number"
            value={bpm}
            onChange={(e) => setBpm(Number(e.target.value))}
            disabled={isTutorialView || followOriginal}
            title={followOriginal ? '원곡을 따라 재생 중: 원곡 템포를 씀 (원곡 패널에서 "같이 재생"을 끄면 BPM을 바꿀 수 있음)' : undefined}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur(); }}
            aria-label="BPM"
          />
          <span className="tool-label" style={{ marginLeft: '8px' }} title="커서가 있는 마디부터 끝까지 적용">박자</span>
          <select
            className="input-box"
            value={cursorTimeSig.num}
            onChange={(e) => { handleTimeSigChange(Number(e.target.value), cursorTimeSig.den); e.target.blur(); }}
            disabled={isTutorialView}
            aria-label="박자표 분자"
          >
            {Array.from({ length: MAX_TIME_SIG_NUM }, (_, i) => i + 1).map(n => <option key={n} value={n}>{n}</option>)}
          </select>
          <span className="time-sig-slash">/</span>
          <select
            className="input-box"
            value={cursorTimeSig.den}
            onChange={(e) => { handleTimeSigChange(cursorTimeSig.num, Number(e.target.value)); e.target.blur(); }}
            disabled={isTutorialView}
            aria-label="박자표 분모"
          >
            {TIME_SIG_DENOMINATORS.map(d => <option key={d} value={d}>{d}</option>)}
          </select>
        </div>

        {/* 선택 모드에서만 쓰는 편집 (한 번 누르면 한 번 실행) */}
        <div id="toolbar-edit-length" className="tool-group" role="group" aria-label="선택한 노트 편집">
          <button className="tool-button" onClick={handleSetSelectedLength} disabled={!isSelectMode || isTutorialView}
            title={`선택한 노트 길이를 현재 박자(${formatBeats(currentStep)}박)로 맞추고 뒤 노트를 당기거나 밂 (선택 모드)`}>
            <IconSetLength />{formatBeats(currentStep)}박으로
          </button>
          <button className="tool-button" onClick={handleExtendToNextNote} disabled={!isSelectMode || isTutorialView}
            title="선택한 노트를 다음 노트가 있는 위치까지 늘림 (선택 모드)">
            <IconExtend />다음 노트까지
          </button>
        </div>

        {/* 여기서 줄바꿈: 보기·음색·파일은 둘째 줄 */}
        <div className="toolbar-break" />

        <div id="toolbar-instrument" className="tool-group">
          <div className="toggle-group" role="group" aria-label="악기">
            <button aria-pressed={!isPiano} onClick={() => changeInstrument('guitar')} disabled={isTutorialView}
              title="기타: E2 이상, 한 박자 6음까지. TAB 있음">기타</button>
            <button aria-pressed={isPiano} onClick={() => changeInstrument('piano')} disabled={isTutorialView}
              title="피아노: 음 범위·개수 제한 없음. 큰보표로 봄 (TAB 없음)">피아노</button>
          </div>
          {!isPiano && (
            <button className="tool-button arrange-button" onClick={handleArrangeGuitar} disabled={isTutorialView || !hasPitchedNotes}
              title="기타로 칠 수 있게 정리: 음역 밖의 음은 옥타브를 옮기고(보라색), 한 박자 4음까지, 손이 닿게 (멜로디는 지킴). Ctrl+Z로 되돌림">
              기타용으로 정리
            </button>
          )}
        </div>

        <div id="toolbar-view" className="tool-group">
          <div className="toggle-group" role="group" aria-label="보기">
            {VIEWS.map(v => {
              const noNotes = v.id === VIEW_TUTORIAL && !hasPitchedNotes;
              const noTab = isPiano && (v.id === VIEW_TAB || v.id === VIEW_BOTH); // 피아노에는 TAB이 없음
              const pressed = v.id === VIEW_TUTORIAL ? isTutorialView : (!isTutorialView && scoreView === v.id);
              return (
                <button key={v.id} aria-pressed={pressed} disabled={noNotes || noTab}
                  onClick={() => {
                    if (playbackState !== 'STOPPED') handleStop();
                    // 튜토에서 악보로 돌아갈 때: 튜토에서 보던 마디로 커서를 옮김
                    if (isTutorialView && v.id !== VIEW_TUTORIAL && rollRef.current) {
                      const n = measureAt(timeline, Math.max(0, rollRef.current.getTime() + TUTORIAL_LEAD_SEC));
                      setCursor({ mIndex: Math.min(n - 1, score.length - 1), time: 0 });
                    }
                    setView(v.id);
                  }}
                  title={noNotes ? '튜토: 악보에 음을 넣으면 피아노 튜토리얼로 볼 수 있음'
                    : noTab ? `${v.label}: 피아노 악보에는 TAB이 없음`
                    : v.id === VIEW_TUTORIAL ? '보기: 악보를 피아노 튜토리얼로' : `보기: ${v.label}`}>
                  {v.label}
                </button>
              );
            })}
          </div>
          {/* 오선보가 보일 때만: 높은음 / 큰보표 (기타만), 큰보표면 나누는 음 */}
          {!isTutorialView && scoreView !== VIEW_TAB && (
            <>
              {!isPiano && <div className="toggle-group" role="group" aria-label="오선보 종류" style={{ marginLeft: '8px' }}>
                <button aria-pressed={!notation.grand} onClick={() => setNotation({ ...notation, grand: false })}
                  title="높은음자리표 하나 (기타 관례: 실제 소리보다 한 옥타브 높게 적음)">높은음</button>
                <button aria-pressed={notation.grand} onClick={() => setNotation({ ...notation, grand: true })}
                  title="큰보표: 높은음자리표 + 낮은음자리표 (피아노 악보, 실제 소리 높이)">큰보표</button>
              </div>}
              {drawNotation.grand && (
                <>
                  <span className="tool-label" style={{ marginLeft: '8px' }} title="이 음부터 위는 높은음자리표, 아래는 낮은음자리표">나눔</span>
                  <select
                    className="input-box"
                    value={notation.split}
                    onChange={(e) => { setNotation({ ...notation, split: Number(e.target.value) }); e.target.blur(); }}
                    aria-label="큰보표 나누는 음"
                    title="이 음부터 위는 높은음자리표, 아래는 낮은음자리표"
                  >
                    {SPLIT_CHOICES.map(p => <option key={p} value={p}>{pitchLabel(p)}{p === 60 ? ' (가운데 도)' : ''}</option>)}
                  </select>
                </>
              )}
            </>
          )}
        </div>

        <div id="toolbar-tone" className="tool-group">
          <div className="toggle-group" role="group" aria-label="음색">
            <button aria-pressed={toneMode === TONE_BASIC} onClick={() => setToneModeState(TONE_BASIC)} title="음색: 삼각파">삼각파</button>
            <button aria-pressed={toneMode === TONE_PLUCK} onClick={() => setToneModeState(TONE_PLUCK)} title="음색: 기타음">기타음</button>
          </div>
          {/* 톤과 EQ는 기타음에만 적용되므로 그때만 보여줌 */}
          {toneMode === TONE_PLUCK && (
            <>
              <label className="tool-label" style={{ display: 'flex', alignItems: 'center', gap: '4px', marginLeft: '6px' }}
                title="톤: 기타음의 고음 차단 (왼쪽일수록 먹먹)">
                톤
                <input className="tone-slider" type="range" min="0" max="100" value={brightness}
                  onChange={(e) => setBrightness(Number(e.target.value))}
                  onPointerUp={(e) => e.currentTarget.blur()} />
              </label>
              <Knob label="L" title="Low (200Hz 이하)" value={eq.low} min={EQ_MIN_DB} max={EQ_MAX_DB} defaultValue={DEFAULT_EQ.low}
                onChange={(v) => setEqState(p => ({ ...p, low: v }))} />
              <Knob label="M" title="Mid (800Hz 부근)" value={eq.mid} min={EQ_MIN_DB} max={EQ_MAX_DB} defaultValue={DEFAULT_EQ.mid}
                onChange={(v) => setEqState(p => ({ ...p, mid: v }))} />
              <Knob label="H" title="High (2.5kHz 이상)" value={eq.high} min={EQ_MIN_DB} max={EQ_MAX_DB} defaultValue={DEFAULT_EQ.high}
                onChange={(v) => setEqState(p => ({ ...p, high: v }))} />
            </>
          )}
        </div>

        <div className="spacer" />

        <div id="toolbar-file" className="tool-group" role="group" aria-label="파일">
          <label className="tool-button" title="MIDI 파일을 원곡으로 가져오기 (기타 악보는 그대로)">
            <IconMidi />MIDI 가져오기
            <input type="file" accept=".mid,.midi,audio/midi,audio/x-midi" style={{ display: 'none' }} onChange={handleImportMidi} />
          </label>
          <button className="tool-button" onClick={handleExportMidi}
            title="악보를 MIDI 파일로 내보내기. 기타는 줄마다 채널을 나눠 담아, 이 사이트로 다시 가져오면 TAB 그대로">
            <IconMidi />MIDI 내보내기
          </button>
          <label className="tool-button" title="저장해 둔 악보 파일(JSON) 열기">
            <IconOpen />
            <input type="file" accept=".json" style={{ display: 'none' }} onChange={handleImportJSON} />
          </label>
          <button className="tool-button" onClick={handleExportJSON} title="악보를 파일(JSON)로 저장"><IconSave /></button>
          <button className="tool-button" onClick={handleResetScore} title="새 악보 (지금 악보를 지우고 새로 시작)"><IconNew /></button>
        </div>

        <div id="toolbar-display" className="tool-group end">
          <button className="tool-button" onClick={() => setTheme(t => (t === 'dark' ? 'light' : 'dark'))}
            title={theme === 'dark' ? '밝은 화면으로' : '어두운 화면으로'}>
            {theme === 'dark' ? <IconSun /> : <IconMoon />}
          </button>
          <button className="tool-button" onClick={() => setIsHelpOpen(true)} title="단축키 안내"><IconHelp /></button>
        </div>
      </div>

      {/* 작업 영역: 회색 바탕 위의 악보 종이 (코드 모드면 오른쪽에 코드 창) */}
      <div className="workspace-row" ref={workspaceRowRef}>
      <div className="workspace">
        <div className="main-column">
        {/* 원곡 정보는 악보 보기에서만 (튜토는 아래 원곡 소리 줄만) */}
        {source && !isTutorialView && (
          <SourcePanel source={source} onClear={handleClearSource}
            convertTrackIds={convertTrackIds} onToggleTrack={toggleConvertTrack}
            grid={convertGrid} onGridChange={setConvertGrid} onConvert={handleConvertSource}
            guitarOptions={guitarOptions} onGuitarOptionChange={changeGuitarOption}
            original={originalRowProps} />
        )}
        {/* 튜토에서는 원곡 패널 대신 "원곡 소리" 줄만 (같이 재생, 볼륨, 맞춤 조정을 연습하면서 바꿀 수 있게) */}
        {source && isTutorialView && (
          <section className="tutorial-audio" aria-label="원곡 소리 (튜토)">
            <OriginalAudioRow {...originalRowProps} />
          </section>
        )}
        {cacheFull && (
          <p className="cache-warning" role="alert">
            원곡이 커서 브라우저에 자동 저장하지 못했습니다. 닫기 전에 저장 버튼으로 파일을 받아 두세요.
          </p>
        )}
        <div className="score-paper" ref={scoreAreaRef} onDragOver={handlePaperDragOver} onDrop={handlePaperDrop}>
          {/* 재생 진행 바 (재생 중에만 표시, 위치는 updatePlayhead가 매 프레임 갱신) */}
          <div ref={playheadRef} className="playhead" />
          {isTutorialView ? (
            <PianoRoll timeline={timeline} theme={theme} playing={playbackState === 'PLAYING'} controlRef={rollRef} width={scoreLineWidth} />
          ) : (
          <ScoreView
            score={score}
            view={scoreView}
            tieInfo={tieInfo}
            theme={theme}
            notation={drawNotation}
            cursor={cursor}
            selectedNotes={selectedNotes}
            step={editorMode === 'CHORD' ? 1 : currentStep}
            lineWidth={scoreLineWidth}
            clickable={editorMode === 'INPUT' || editorMode === 'TAB' || editorMode === 'CHORD'}
            chordMode={editorMode === 'CHORD'}
            selectedChord={editorMode === 'CHORD' ? selectedChord : null}
            onPickChord={handlePickChord}
            onDropChord={handleDropChord}
            tabString={editorMode === 'TAB' ? tabString : null}
            range={inputRange}
            onPickPosition={handlePickPosition}
            onDragRange={handleDragRange}
            selectable={editorMode === 'SELECT'}
            onSelectNotes={handleSelectNotes}
            engravingRef={engravingRef}
            lineElsRef={lineElsRef}
          />
          )}
        </div>
        </div>
      </div>
      {isChordPanelOpen && (
        <ChordPanel chord={chordSel} theme={theme} symbolOnly={chordSymbolOnly} onToggleSymbolOnly={() => setChordSymbolOnly(v => !v)}
          onPickRoot={pickChordRoot} onPickQuality={pickChordQuality} onSearchChord={(c) => setChordSel(chordToPanel(c))}
          onSubmit={submitChordSearch} selectedSymbol={!!selectedChord}
          quantize={{
            value: effectiveQuantize(cursorTimeSig, chordQuantize),
            options: CHORD_QUANTIZE.map(q => ({
              ...q,
              ticks: q.id === 'half' ? timeSigLength(cursorTimeSig) / 2 : chordUnitTicks(cursorTimeSig, q.id),
              disabled: q.id === 'half' && !halfMeasureAllowed(cursorTimeSig),
            })),
            onChange: setChordQuantize,
          }}
          shapes={panelShapes} shape={panelShapes ? pickedShape(chordSel, panelShapes) : null} onPickShape={pickShape}
          accomp={accompScope && {
            pattern: accompPattern, onPattern: setAccompPattern, onMake: makeAccompaniment, onClear: removeAccompaniment,
            rangeLabel: inputRange ? '선택 구간' : '곡 전체', hasChords: accompScope.hasChords, accNotes: accompScope.accNotes,
          }}
          keyRow={keyRow && { ...keyRow, onChange: changeKey }} />
      )}
      </div>

      {/* 상태 줄 + 건반 */}
      <div className="statusbar" ref={statusbarRef}>
        <div className="status-row">
          {isTutorialView ? (
            <>
              <span className="status-cell">보기 <b>튜토</b></span>
              <span className="status-cell">재생/멈춤 <kbd>Space</kbd></span>
              <span className="status-cell">멈춰 있을 때 마우스 휠로 앞뒤 이동</span>
              <span className="status-cell">편집은 오선보·TAB 보기에서</span>
            </>
          ) : (<>
          <span className="status-cell">모드 <b>{MODES.find(m => m.id === editorMode).label}</b></span>
          <span className="status-cell">{MODE_HINTS[editorMode]}</span>
          {editorMode === 'INPUT' && <span className="status-cell">옥타브 <b>C{octave}</b> <kbd>Ctrl</kbd>+<kbd>←</kbd><kbd>→</kbd></span>}
          {editorMode === 'INPUT' && (
            <span className="status-cell">
              <button className="tool-button advance-toggle keyboard-input-toggle" aria-pressed={pianoKeysOn} onClick={togglePianoKeys}
                title="켜면 컴퓨터 키보드(Z~/, Q~P)로 음을 넣음 (Alt+K). 화면 건반은 늘 동작">컴퓨터 건반</button>
            </span>
          )}
          {editorMode === 'INPUT' && (
            <span className="status-cell">
              <button className="tool-button advance-toggle mic-toggle" aria-pressed={micOn} onClick={toggleMic}
                title="켜면 녹음할 때 마이크로 부르거나 친 음(한 번에 한 음)도 넣음. 이어폰을 쓰면 메트로놈 소리가 섞이지 않음">마이크</button>
              {micOn && <MicMeter subscribe={subscribeMic} />}
              <button className="tool-button record-latency-button" onClick={openLatency}
                title="녹음한 음(건반·마이크)이 칸보다 늦게나 일찍 들어갈 때 맞춤">녹음 지연 <b>{recordLatency.toFixed(2)}초</b></button>
            </span>
          )}
          {editorMode === 'TAB' && <span className="status-cell">줄 <b>{tabString}번</b> <kbd>↑</kbd><kbd>↓</kbd></span>}
          {editorMode === 'TAB' && (
            <span className="status-cell">
              <button className="tool-button advance-toggle" aria-pressed={tabAdvance} onClick={() => setTabAdvance(v => !v)}
                title="켜면 숫자나 지판으로 음을 넣은 뒤 커서가 저절로 다음 자리로 감">자동 전진</button>
            </span>
          )}
          {(editorMode === 'INPUT' || editorMode === 'TAB' || editorMode === 'CHORD') && (
            <span className="status-cell">
              <button className="tool-button advance-toggle chord-follow-toggle" aria-pressed={chordFollow} onClick={() => setChordFollow(v => !v)}
                title="켜면 음을 당기거나 밀 때(Delete, Ctrl+D), 복사·붙여넣기, 박자를 바꿀 때 코드 기호도 음과 같이. 끄면 기호는 원래 시각에 그대로">코드 같이</button>
            </span>
          )}
          {/* 입력 길이: 음표 그림으로 지금 길이를 보여줌 (단축키 - = \ 와 같은 상태) */}
          {(editorMode === 'INPUT' || editorMode === 'TAB') && (
            <span className="status-cell length-cell">
              길이
              <span className="toggle-group length-buttons" role="group" aria-label="입력 길이">
                {DURATION_BUTTONS.map((d, i) => (
                  <button key={d.label} aria-pressed={durIdx === i} onClick={() => setDurIdx(i)}
                    aria-label={d.label} title={`${d.label} (- = 로 바꾸기)`}>
                    <span className="note-icon" aria-hidden="true">{d.glyph}</span>
                  </button>
                ))}
              </span>
              <span className="toggle-group length-buttons">
                <button aria-pressed={isDotted} onClick={() => setIsDotted(v => !v)}
                  aria-label="점음표" title="점음표: 길이 1.5배 (\\)">
                  <span className="note-icon" aria-hidden="true">{DURATION_BUTTONS[durIdx].glyph}{DOT_GLYPH}</span>
                </button>
              </span>
            </span>
          )}
          <span className="status-cell">위치 <b>{cursor.mIndex + 1}마디 {cursorBeat}박</b></span>
          {inputRange && <span className="status-cell range-cell">선택 <b>{formatBeats(inputRange.end - inputRange.start)}박</b></span>}
          </>)}
          <span className={`status-message${status && status.isError ? ' error' : ''}`} role="status" aria-live="polite">
            {status ? status.text : ''}
          </span>
        </div>

        {/* 건반 패널: 입력 모드에서만 (튜토에서는 숨김) */}
        {!isTutorialView && editorMode === 'INPUT' && (
          <KeyboardPanel
            low={pitchOfKey('z')} high={pitchOfKey('p')} activePitches={activePitches}
            octave={octave} minOctave={MIN_OCTAVE} maxOctave={MAX_OCTAVE} onOctaveChange={setOctave}
            usableRange={isPiano ? null : GUITAR_RANGE}
            onKeyPress={handleScreenKeyPress} onKeyRelease={handleScreenKeyRelease}
          />
        )}
        {/* 기타 지판: TAB 입력 모드에서만 (건반 자리). 커서 자리 비트의 음을 점으로 */}
        {!isTutorialView && editorMode === 'TAB' && (
          <FretboardPanel currentString={tabString} onPick={handleFretPick}
            notesAtCursor={((score[cursor.mIndex] && score[cursor.mIndex].beats.find(b => b.time === cursor.time)) || { notes: [] })
              .notes.filter(n => n.string != null).map(n => ({ string: n.string, fret: fretOf(n) }))} />
        )}
      </div>

      {/* 피아노 → 기타로 바꿀 때 묻는 창 */}
      {isGuitarSwitchOpen && (
        <GuitarSwitchDialog options={guitarOptions} onConfirm={(choice) => switchToGuitar(choice)}
          onCancel={() => { setIsGuitarSwitchOpen(false); showStatus("기타로 바꾸지 않았습니다."); }} />
      )}

      {/* 녹음 지연 맞추기 창 */}
      {isLatencyOpen && <RecordLatencyDialog value={recordLatency} onChange={setRecordLatency} onClose={closeLatency} />}

      {/* 단축키 안내 */}
      {isHelpOpen && (
        <div className="help-backdrop" onClick={() => setIsHelpOpen(false)}>
          <div className="help-dialog" role="dialog" aria-modal="true" aria-label="단축키 안내" tabIndex={-1} autoFocus onClick={e => e.stopPropagation()}>
            <h2>단축키</h2>

            <h3>입력 모드</h3>
            <table><tbody>
              <tr><td><kbd>Z</kbd> ~ <kbd>/</kbd></td><td>아래쪽 건반 (C3부터)</td></tr>
              <tr><td><kbd>Q</kbd> ~ <kbd>P</kbd></td><td>위쪽 건반 (C4부터)</td></tr>
              <tr><td><kbd>Alt</kbd>+<kbd>K</kbd></td><td>컴퓨터 키보드로 음 넣기 켜고 끄기 (상태 줄 "컴퓨터 건반" 버튼과 같음. 화면 건반은 늘 동작)</td></tr>
              <tr><td><kbd>-</kbd> <kbd>=</kbd> 또는 <kbd>↓</kbd> <kbd>↑</kbd></td><td>입력 길이 바꾸기 (툴바 음표 버튼으로도)</td></tr>
              <tr><td><kbd>\</kbd></td><td>점음표 켜기/끄기</td></tr>
              <tr><td><kbd>Ctrl</kbd>+<kbd>←</kbd> <kbd>→</kbd></td><td>입력 옥타브 내리기/올리기 (아랫줄 Z가 C1~C6). 건반 위 바를 클릭하거나 끌어도 됨</td></tr>
              <tr><td>화면 건반 클릭</td><td>그 음을 입력. <kbd>Ctrl</kbd>+클릭은 커서를 그대로 두고 음만 더함 (화음)</td></tr>
              <tr><td><kbd>←</kbd> <kbd>→</kbd>, 클릭</td><td>커서 이동 (선택 구간은 풀림)</td></tr>
              <tr><td><kbd>Shift</kbd>+<kbd>←</kbd> <kbd>→</kbd>, 끌기, <kbd>Shift</kbd>+클릭</td><td>구간 선택 (한 열 = 입력 길이 한 칸). <kbd>Esc</kbd>로 풀기</td></tr>
              <tr><td><kbd>Backspace</kbd></td><td>음만 지우고 자리는 그대로 (선택 구간이 있으면 그 구간)</td></tr>
              <tr><td><kbd>Del</kbd></td><td>지우고 뒤의 음을 그만큼 앞으로 당김 (선택 구간이 없으면 커서 자리 음의 길이만큼)</td></tr>
              <tr><td><kbd>Ctrl</kbd>+<kbd>C</kbd> / <kbd>X</kbd></td><td>선택 구간(없으면 커서 자리 음) 복사 / 잘라내기 (잘라내도 자리는 그대로)</td></tr>
              <tr><td><kbd>Ctrl</kbd>+<kbd>V</kbd></td><td>선택 구간의 맨 앞(없으면 커서 자리)에 붙여넣기. 같은 순간의 음과 합쳐지고, 기타는 같은 줄이면 붙여넣는 음으로 바뀜</td></tr>
              <tr><td><kbd>Ctrl</kbd>+<kbd>D</kbd></td><td>선택 구간을 바로 뒤에 복제 (뒤의 음은 밀림). 복제한 쪽이 선택되어 다시 누르면 이어서 복제</td></tr>
              <tr><td>코드 같이 버튼</td><td>켜면 <kbd>Del</kbd>, <kbd>Ctrl</kbd>+<kbd>C</kbd>/<kbd>X</kbd>/<kbd>V</kbd>/<kbd>D</kbd>, 박자 바꾸기에서 코드 기호도 음과 같이. 끄면 기호는 원래 시각에 그대로</td></tr>
            </tbody></table>

            <h3>선택 모드 (<kbd>`</kbd>로 들어가고 나옴)</h3>
            <table><tbody>
              <tr><td><kbd>←</kbd> <kbd>→</kbd></td><td>다음/이전 노트 선택, <kbd>Shift</kbd>와 함께 누르면 여러 개 선택</td></tr>
              <tr><td>음 클릭 / <kbd>Ctrl</kbd>+클릭</td><td>그 음만 선택 / 선택에 넣거나 빼기. 빈 곳을 클릭하면 선택 풀기</td></tr>
              <tr><td>끌기 / <kbd>Ctrl</kbd>+끌기</td><td>네모에 걸린 음 선택 / 지금 선택에 더하기 (오선보와 TAB 어느 쪽에 걸려도 됨)</td></tr>
              <tr><td><kbd>↑</kbd> <kbd>↓</kbd></td><td>반음씩 올리고 내리기 (자리가 없으면 다른 줄로)</td></tr>
              <tr><td><kbd>Shift</kbd>+<kbd>↑</kbd> <kbd>↓</kbd></td><td>한 옥타브 올리고 내리기</td></tr>
              <tr><td><kbd>Ctrl</kbd>+<kbd>↑</kbd> <kbd>↓</kbd></td><td>같은 음을 다른 줄로 옮기기</td></tr>
              <tr><td><kbd>-</kbd> <kbd>=</kbd></td><td>길이 바꾸기 (뒤 노트가 따라 움직임)</td></tr>
              <tr><td>{formatBeats(currentStep)}박으로 버튼</td><td>선택한 노트를 현재 입력 길이로 맞추기</td></tr>
              <tr><td>다음 노트까지 버튼</td><td>다음 노트가 나올 때까지 늘리기 (화음은 선택한 음만)</td></tr>
              <tr><td><kbd>Del</kbd> <kbd>Backspace</kbd></td><td>선택한 노트 지우기</td></tr>
            </tbody></table>

            <h3>TAB 입력 모드 (<kbd>]</kbd>로 들어가고 나옴, 기타만)</h3>
            <table><tbody>
              <tr><td><kbd>↑</kbd> <kbd>↓</kbd>, TAB 줄 클릭</td><td>현재 줄 바꾸기 (TAB 위 작은 네모)</td></tr>
              <tr><td><kbd>0</kbd> ~ <kbd>9</kbd></td><td>현재 줄의 커서 자리에 그 프렛. 0.8초 안에 이어 치면 두 자리 (1 → 2 = 12프렛, 24까지). 같은 자리 다른 줄은 그대로라 줄을 옮겨 가며 치면 화음</td></tr>
              <tr><td><kbd>X</kbd></td><td>현재 줄에 뮤트</td></tr>
              <tr><td>자동 전진 버튼</td><td>켜면 음을 넣은 뒤 커서가 다음 자리로 (1, 2를 치면 두 번째 숫자를 기다렸다가)</td></tr>
              <tr><td>지판 클릭 / <kbd>Ctrl</kbd>+클릭</td><td>그 줄·프렛을 입력 / 자동 전진 없이</td></tr>
              <tr><td><kbd>Backspace</kbd></td><td>현재 줄의 음만 지움 (선택 구간이 있으면 구간의 음을 지우고 자리는 그대로)</td></tr>
              <tr><td><kbd>Del</kbd></td><td>입력 모드와 같음: 지우고 뒤의 음을 앞으로 당김</td></tr>
              <tr><td><kbd>-</kbd> <kbd>=</kbd>, <kbd>←</kbd> <kbd>→</kbd>, 구간 선택, <kbd>Ctrl</kbd>+<kbd>C</kbd>/<kbd>X</kbd>/<kbd>V</kbd>/<kbd>D</kbd></td><td>입력 모드와 같음</td></tr>
            </tbody></table>

            <h3>코드 모드 (<kbd>A</kbd>로 들어가고 나옴, 컴퓨터 건반이 꺼져 있을 때)</h3>
            <table><tbody>
              <tr><td><kbd>Z</kbd> ~ <kbd>/</kbd>, <kbd>Q</kbd> ~ <kbd>P</kbd></td><td>근음 고르기 (종류는 오른쪽 창)</td></tr>
              <tr><td><kbd>Enter</kbd>, 창에서 끌어다 놓기</td><td>그 자리에 코드 기호 넣기 (<kbd>Enter</kbd>는 커서 자리에 넣고 다음 칸으로, 마지막 마디 뒤 빈 곳에 놓으면 마디를 붙임). 칸은 창의 퀀타이즈</td></tr>
              <tr><td>악보 클릭</td><td>커서 이동, 음이 있는 열이면 그 음의 코드를 창에 보여 줌 (기타는 그 운지)</td></tr>
              <tr><td>기호 클릭</td><td>그 기호 고르기: <kbd>Del</kbd> 지우기, <kbd>↑</kbd> <kbd>↓</kbd> 반음 옮기기, 근음·종류를 고르면 바뀜</td></tr>
              <tr><td><kbd>←</kbd> <kbd>→</kbd>, <kbd>Shift</kbd>+<kbd>←</kbd> <kbd>→</kbd></td><td>커서 이동 / 구간 선택 (퀀타이즈 한 칸씩). 구간에서 <kbd>Del</kbd>는 기호만 지움</td></tr>
              <tr><td>검색칸</td><td>코드 이름(GM7, Bb7, C/E)을 치고 <kbd>Enter</kbd>. 종류만 치면(m7) 종류 열을 거름</td></tr>
              <tr><td>코드 표기만 버튼</td><td>끄면 구성음도 넣음 (근음 = 입력 옥타브의 C~B, 길이 = 퀀타이즈 한 칸). 넣은 음은 골라진 채로: <kbd>↑</kbd> <kbd>↓</kbd>, <kbd>Shift</kbd>/<kbd>Ctrl</kbd>+<kbd>↑</kbd> <kbd>↓</kbd>, <kbd>-</kbd> <kbd>=</kbd>, <kbd>Del</kbd>는 선택 모드와 같음</td></tr>
              <tr><td><kbd>Alt</kbd>+<kbd>↑</kbd> <kbd>↓</kbd></td><td>피아노: 넣은 음 전위 (맨 아래 음을 한 옥타브 위로 / 맨 위 음을 아래로), 기호는 슬래시 표기로 (C/E). 기타: 같은 근음 줄의 다음/이전 모양</td></tr>
              <tr><td><kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>↑</kbd> <kbd>↓</kbd></td><td>기타: 근음 줄 바꾸기 (6 → 5 → 4번 줄)</td></tr>
              <tr><td>모양 열 (기타)</td><td>코드 모양 고르기 (개방 코드, 근음 줄과 프렛). 넣은 음이 골라져 있으면 그 음도 바뀜</td></tr>
              <tr><td><kbd>Esc</kbd></td><td>고른 기호·음·구간 풀기</td></tr>
            </tbody></table>

            <h3>보기</h3>
            <table><tbody>
              <tr><td>오선보 / 둘 다 / TAB</td><td>악보 표시 방식. 편집과 재생은 어느 보기에서나 같음</td></tr>
              <tr><td>기타 / 피아노</td><td>악기. 기타: E2 이상, 한 박자 6음까지, TAB 있음. 피아노: 음 범위·개수 제한 없음, 큰보표로 봄. 피아노 → 기타로 바꾸면 어떻게 바꿀지 묻는 창이 뜸: 그대로(줄만 자동으로 정하고 칠 수 없는 음은 빨간색, TAB 위 ?, ↑↓로 옮기면 줄에 놓임) / 칠 수 있게("기타용으로 정리"와 같음) / 솔로 편곡(멜로디 + 베이스 + 화음으로 덜어냄). 고른 값은 원곡 패널의 기타 변환 옵션과 함께 기억</td></tr>
              <tr><td>기타용으로 정리</td><td>기타 악보를 기타로 칠 수 있게 바꿈 (솔로 핑거스타일 기준). 음역 밖의 음은 옥타브를 옮겨 보라색으로 표시, 한 박자 4음까지, 손이 닿지 않으면 가운데 음부터 빼고 베이스는 한 옥타브 올려 봄 (멜로디는 지킴). 보라색 음을 ↑↓로 직접 옮기면 보라색이 사라짐. Ctrl+Z로 되돌림</td></tr>
              <tr><td>높은음 / 큰보표</td><td>오선보 종류. 높은음: 기타 관례대로 실제 소리보다 한 옥타브 높게 (음자리표 아래 8). 큰보표: 피아노 악보처럼 높은음자리표 + 낮은음자리표, 실제 소리 높이</td></tr>
              <tr><td>나눔</td><td>큰보표에서 이 음부터 위는 높은음자리표, 아래는 낮은음자리표</td></tr>
              <tr><td>(숫자)</td><td>TAB에서 앞 음에 붙임줄로 이어진 음 (다시 치지 않음)</td></tr>
              <tr><td>튜토</td><td>악보를 피아노 튜토리얼로: 떨어지는 막대가 건반에 닿을 때 그 음을 침. 커서가 있던 마디에서 시작하고, 악보로 돌아가면 튜토에서 보던 마디로 커서가 옴. 멈추면 그 자리에서 이어서, 멈춰 있을 때 마우스 휠로 앞뒤 이동. 편집은 다른 보기에서.
                원곡 소리를 열어 "같이 재생"이 켜져 있으면 막대가 원곡의 실제 박에 맞춰 떨어지고 원곡이 같이 나옴 (시계도 원곡 시간). 튜토 위의 원곡 소리 줄에서 켜고 끄기·볼륨·맞춤 조정</td></tr>
            </tbody></table>

            <h3>파일</h3>
            <table><tbody>
              <tr><td>MIDI 가져오기</td><td>MIDI 파일의 음을 전부 원곡으로 보관 (기타 악보는 그대로). 줄마다 채널을 나눈 기타 MIDI(이 사이트가 내보낸 파일, MIDI 기타 녹음)는 "기타 (줄 정보)" 트랙 하나로 묶음</td></tr>
              <tr><td>피아노 / 기타 악보로 변환</td><td>원곡 패널에서 체크한 트랙을 악보로. 피아노는 음을 그대로. 기타는 아래 "기타 변환" 옵션대로 (줄 정보가 있는 음은 그 줄 그대로)</td></tr>
              <tr><td>기타 변환 옵션</td><td>편곡: 그대로(줄 배치만, 칠 수 없는 음은 빨간색) / 칠 수 있게("기타용으로 정리"와 같음) / 솔로 편곡(멜로디 + 베이스 + 화음으로 덜어낸 뒤 칠 수 있게).
                솔로 편곡의 멜로디·베이스는 자동 또는 트랙 지정, 베이스 리듬(마디 첫 박 / 강박 / 모든 박), 화음 음 수(0~3), 화음 간격(마디 / 반 마디 / 박). 고른 값은 브라우저에 기억</td></tr>
              <tr><td>원곡 소리 열기</td><td>원곡 패널에서 원곡 소리(mp3 등)와 맞춤 정보(.json, 노래 → MIDI 변환 도구가 만든 것)를 함께 고름.
                "같이 재생"이 켜져 있으면 재생할 때 원곡이 같이 나오고, 악보 소리·진행 바·메트로놈이 원곡의 실제 박을 따라감 (그동안 BPM은 원곡 템포).
                맞춤 정보가 없으면 MIDI 0초 = 원곡 0초, BPM으로만 맞춤. "맞춤 조정"(+면 원곡이 늦게, ↑↓로 0.01초씩)으로 귀로 맞춤.
                소리 파일은 브라우저에 저장하지 않아 새로고침하면 다시 열어야 함. 박 번호로 맞추므로, 편집으로 음 위치를 당기거나 밀면 그 뒤부터 원곡과 어긋남.
                튜토에서도 같이 나옴 (튜토 위의 원곡 소리 줄). 녹음할 때는 원곡이 나오지 않음</td></tr>
              <tr><td>MIDI 내보내기</td><td>악보를 MIDI 파일로. 기타는 채널 1~6 = 1~6번 줄(줄 없는 음은 채널 1), 채널 7 = 뮤트. 다른 프로그램에서는 줄마다 트랙으로 보임</td></tr>
              <tr><td>열기 / 저장</td><td>기타 악보와 원곡을 JSON 파일 하나로</td></tr>
            </tbody></table>

            <h3>되돌리기</h3>
            <table><tbody>
              <tr><td><kbd>Ctrl</kbd>+<kbd>Z</kbd></td><td>되돌리기 (입력·선택·TAB 입력 모드 모두, 최근 100번). 커서는 그 편집 직전 자리로</td></tr>
              <tr><td><kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd>, <kbd>Ctrl</kbd>+<kbd>Y</kbd></td><td>다시 하기</td></tr>
            </tbody></table>

            <h3>재생</h3>
            <table><tbody>
              <tr><td><kbd>Space</kbd></td><td>커서가 있는 마디부터 재생, 다시 누르면 정지</td></tr>
            </tbody></table>

            <div className="close-row">
              <button className="tool-button" onClick={() => setIsHelpOpen(false)}>닫기 <kbd>Esc</kbd></button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}