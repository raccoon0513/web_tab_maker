// 실행: npm test (tests/README.md 참고)
import assert from 'node:assert/strict';
import * as M from '../src/lib/scoreModel.js';
import * as G from '../src/lib/guitar.js';
const { TPQ } = M;

// 박자표 길이
assert.equal(M.timeSigLength({num:4,den:4}), 192);
assert.equal(M.timeSigLength({num:3,den:4}), 144);
assert.equal(M.timeSigLength({num:6,den:8}), 144);
assert.equal(M.timeSigLength({num:5,den:8}), 120);
assert.equal(M.timeSigLength({num:7,den:16}), 84);

// 혼합 박자 악보: 4/4, 3/4, 6/8
const score = [M.makeMeasure(1,{num:4,den:4}), M.makeMeasure(2,{num:3,den:4}), M.makeMeasure(3,{num:6,den:8})];
assert.deepEqual(M.buildMeasureStarts(score), [0,192,336,480]);
assert.deepEqual(M.fromAbs(score, 200), {mIndex:1, time:8});
assert.deepEqual(M.fromAbs(score, 480), {mIndex:3, time:0});      // 끝 이후: 6/8 연장
assert.deepEqual(M.fromAbs(score, 480+150), {mIndex:4, time:6});
assert.equal(M.toAbs(score, 4, 6), 630);
assert.equal(M.measureStart(score, 5), 480 + 2*144);
// 왕복 일치
for (let a=0;a<1500;a+=7) { const p=M.fromAbs(score,a); assert.equal(M.toAbs(score,p.mIndex,p.time), a); }

// 커서 이동
assert.deepEqual(M.moveCursor(score,{mIndex:0,time:180},48), {mIndex:1,time:36});
assert.deepEqual(M.moveCursor(score,{mIndex:1,time:0},-48), {mIndex:0,time:144});
assert.deepEqual(M.moveCursor(score,{mIndex:0,time:0},-48), {mIndex:0,time:0});

// 마디 경계 분할 (여러 마디 걸침, 마디 자동 생성)
const s2 = M.cloneScore(score);
const segs = M.splitSpanByMeasures(s2, 300, 400); // 1마디 time 108 ~ 
assert.deepEqual(segs, [{mIndex:1,time:108,duration:36},{mIndex:2,time:0,duration:144},{mIndex:3,time:0,duration:144},{mIndex:4,time:0,duration:76}]);
assert.equal(s2.length, 5);
assert.deepEqual(s2[4].timeSig, {num:6,den:8});
assert.equal(segs.reduce((a,b)=>a+b.duration,0), 400);

// v1 마이그레이션 (v1 → v2 → v3)
const v1 = [{id:1,beats:[{time:0,duration:1,notes:{1:0}},{time:1.5,duration:0.5,notes:{2:3}},{time:3,duration:2,notes:{3:2},tieId:'t'}]},{id:2,beats:[{time:0,duration:1,notes:{3:2},tieId:'t'}]}];
const d = M.loadScoreData(v1);
assert.equal(d.bpm, null);
assert.deepEqual(d.measures[0].beats.map(b=>[b.time,b.duration]), [[0,48],[72,24],[144,96]]);
assert.deepEqual(d.measures[0].timeSig, {num:4,den:4});
assert.deepEqual(d.measures[0].beats.map(b=>b.notes), [[{pitch:64,string:1}],[{pitch:62,string:2}],[{pitch:57,string:3}]]);
assert.equal(d.measures[1].beats[0].tieId, 't');

// v2 → v3: 줄·프렛이 음높이로, 뮤트와 sustain이 노트 안으로
const v2 = {version:2, bpm:100, measures:[{id:1, timeSig:{num:3,den:4}, beats:[
  {time:0, duration:48, notes:{6:0, 5:3, 1:12}, sustain:{5:96}},
  {time:48, duration:48, notes:{4:'X', 3:'X'}}]}]};
const d3 = M.loadScoreData(v2);
assert.equal(d3.bpm, 100);
assert.deepEqual(d3.measures[0].timeSig, {num:3,den:4});
const b0 = d3.measures[0].beats[0];
assert.equal(b0.sustain, undefined);
assert.deepEqual([...b0.notes].sort((a,b)=>a.string-b.string), [{pitch:76,string:1},{pitch:48,string:5,sustain:96},{pitch:40,string:6}]);
assert.deepEqual([...d3.measures[0].beats[1].notes].sort((a,b)=>a.string-b.string), [{string:3,mute:true},{string:4,mute:true}]);

// v3 왕복
const ser = M.serializeScore(d.measures, 90);
const d2 = M.loadScoreData(JSON.parse(JSON.stringify(ser)));
assert.equal(d2.bpm, 90);
assert.deepEqual(d2.measures, d.measures);
assert.equal(ser.version, 4);
// 잘못된 형식
assert.equal(M.loadScoreData({foo:1}), null);
assert.equal(M.loadScoreData(null), null);
assert.equal(M.loadScoreData({version:2, measures:[]}).measures.length, 1);

assert.equal(M.formatBeats(72), '1.5');
assert.equal(M.formatBeats(16), '0.333');
// guitar.js
assert.equal(G.fretOf({pitch:60, string:2}), 1);
assert.equal(G.fretOf({string:4, mute:true}), 'X');
assert.equal(G.pitchOf(6, 3), 43);
const beat = {notes:[{pitch:60,string:2}]};
assert.deepEqual(G.noteOnString(beat, 2), {pitch:60,string:2});
assert.equal(G.noteOnString(beat, 3), undefined);
assert.equal(G.lowestFretString(60, () => true), 2);              // C4: 2번줄 1프렛
assert.equal(G.lowestFretString(60, s => s !== 2), 3);            // 2번줄이 차 있으면 3번줄 5프렛
assert.equal(G.lowestFretString(39, () => true), null);           // E2보다 낮음
assert.equal(G.lowestFretString(88, () => true), 1);              // 1번줄 24프렛
assert.equal(G.lowestFretString(89, () => true), null);           // 24프렛 초과
console.log('scoreModel + guitar: all tests passed');
