// 악보 화면: VexFlow가 줄마다 오선보/TAB을 그리고, 그 위 투명한 층에서 커서·선택·클릭을 처리
//
// 입력 모드 마우스: 클릭 = 커서 옮기기, Shift+클릭 = 커서에서 그 자리까지 구간 선택,
// 끌기 = 누른 자리부터 끈 자리까지 구간 선택 (다음 줄로 넘어가도 이어짐). 4px 넘게 움직여야 끌기로 봄.
// 선택 모드 마우스: 음 클릭 = 그 음만 선택, Ctrl+클릭 = 넣거나 빼기, 빈 곳 클릭 = 선택 풀기,
// 끌기 = 네모(.select-marquee)에 걸린 음 선택, Ctrl+끌기 = 지금 선택에 더함. 오선보 머리나 TAB 숫자 어느 쪽에 걸려도 그 음.
//
// 코드 구역 마우스 (모든 모드): 맨 위 오선(TAB만 보기는 TAB) 위의 옅은 띠(.chord-lane).
//   빈 곳 클릭 = 그 칸, 코드 기호 클릭 = 그 기호 고르기, 빈 곳 끌기·Shift+클릭 = 코드 구간. 코드 창에서 끌어 온 코드는 악보 어디에 놓아도 됨.
//   끌기는 누르기 시작한 곳이 정함: 오선보에서 시작하면 띠를 지나가도 음, 띠에서 시작하면 오선보로 내려가도 코드.
//   띠까지 올라온 아주 높은 음은 음표 머리를 누르면 음으로 봄.
//
// 좌표는 모두 notation.js의 engrave 결과에서 가져온다. 그래서 오선보만, 둘 다, TAB만 세 가지 보기에서
// 커서·선택·클릭·재생 진행 바가 같은 코드로 동작한다.

import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Renderer } from 'vexflow/bravura';
import { engrave, timeToX, xToTime, chordRowY, chordLabelWidth, LINE_WIDTH } from '../lib/notation';
import { buildMeasureStarts } from '../lib/scoreModel';
import { chordsOf, chordName } from '../lib/chords';
import { keyChanges, keyName } from '../lib/keys';
import { CHORD_DRAG_TYPE } from './ChordPanel';

const CURSOR_HALF_WIDTH = 9;
const CURSOR_MARGIN = 7; // 줄 위아래로 넘치는 정도
const DRAG_THRESHOLD = 4; // 이만큼(px) 움직여야 끌기
const HIT_RADIUS = 9;     // 음을 클릭으로 고를 때 이만큼(px) 안이면 그 음
const LANE_ABOVE = 15;    // 코드 구역 띠: 코드 글자 밑선(chordRowY)에서 위로
const LANE_HEIGHT = 20;   // 띠 높이 (고른 기호 테두리와 같음)

// 테마 색을 CSS 변수에서 읽어 VexFlow에 넘김 (VexFlow는 색을 직접 받아야 함)
//   el: 악보 안의 요소. 테마는 .app의 data-theme로 정해지므로 문서 루트가 아니라 그 안에서 읽어야
//   테마를 바꾼 바로 그 렌더링에서 새 색을 얻음
const readColors = (el) => {
  const css = getComputedStyle(el);
  const v = (name) => css.getPropertyValue(name).trim();
  return { ink: v('--ink'), staff: v('--staff'), page: v('--page'), danger: v('--play'), moved: v('--moved') };
};

// 음 이름 (60 → C4). 옮긴 음 안내에 씀
const PITCH_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const pitchName = (p) => `${PITCH_NAMES[((p % 12) + 12) % 12]}${Math.floor(p / 12) - 1}`;

// 마디가 보이는 세로 범위 (오선 맨 위 줄 ~ TAB 맨 아래 줄)
export const measureSpanY = (m) => {
  const ys = [...(m.staffLines || []), ...(m.tabLines || [])];
  return [Math.min(...ys) - CURSOR_MARGIN, Math.max(...ys) + CURSOR_MARGIN];
};

// 엔그레이빙 결과에서 (마디, 위치)가 있는 줄과 마디 찾기
export const findMeasure = (engraving, mIndex) => {
  for (let li = 0; li < engraving.lines.length; li++) {
    const m = engraving.lines.at(li).measures.find((mm) => mm.mIndex === mIndex);
    if (m) return { lineIndex: li, measure: m };
  }
  return null;
};

export default function ScoreView({
  score, view, tieInfo, theme, notation, cursor, showCursor = true, range, tabString, selectedNotes, step, clickable, onPickPosition, onDragRange,
  selectable, onSelectNotes, engravingRef, lineElsRef,
  lineWidth = LINE_WIDTH, selectedChord = null, laneRange = null, onPickChord, onPickLane, onDragLane, onDropChord,
}) {
  const [marquee, setMarquee] = useState(null); // 선택 모드 끌기 네모 { left, top, width, height } (화면 좌표)
  const engraving = useMemo(() => engrave(score, view, tieInfo, theme, notation, lineWidth), [score, view, tieInfo, theme, notation, lineWidth]);
  const measureStarts = useMemo(() => buildMeasureStarts(score), [score]);
  // 조가 바뀌는 마디 → 조 (마디 번호 오른쪽에 조 이름)
  const keyByMeasure = useMemo(() => new Map(keyChanges(score).map(({ mIndex, key }) => [mIndex, key])), [score]);
  const overlayRefs = useRef([]);
  const dragRef = useRef(null);
  const vfRefs = useRef([]);
  const drawnRef = useRef([]); // 줄마다 마지막으로 그린 { line, theme } (바뀐 줄만 다시 그림)

  // 진행 바 계산용으로 바깥(App)에 최신 엔그레이빙을 알려 줌
  useLayoutEffect(() => {
    if (engravingRef) engravingRef.current = engraving;
  }, [engraving, engravingRef]);

  // VexFlow로 줄마다 그리기 (악보나 테마가 바뀔 때)
  useLayoutEffect(() => {
    const first = vfRefs.current.find(Boolean);
    if (!first) return;
    const colors = readColors(first);
    engraving.lines.forEach((line, i) => {
      const el = vfRefs.current[i];
      if (!el) return;
      const drawn = drawnRef.current[i];
      if (drawn && drawn.line === line && drawn.theme === theme && el.firstChild) return;
      drawnRef.current[i] = { line, theme };
      el.innerHTML = '';
      const renderer = new Renderer(el, Renderer.Backends.SVG);
      renderer.resize(line.width, line.height);
      line.draw(renderer.getContext(), colors);
    });
  }, [engraving, theme]);

  const isSelected = (mIndex, time, id) =>
    selectedNotes.some((s) => s.mIndex === mIndex && s.time === time && s.id === id);

  // 화면 좌표 → (마디, 단위 unit으로 내림한 위치. 기본은 입력 길이). clamp: 마디 밖이면 가장 가까운 마디로 (끌 때)
  const posAt = (clientX, clientY, li, clamp, unit = step) => {
    let lineIndex = li;
    if (clamp) {
      // 끌다가 다른 줄로 가면 그 줄을 씀 (세로로 가장 가까운 줄)
      let best = null;
      overlayRefs.current.forEach((el, i) => {
        if (!el || i >= engraving.lines.length) return;
        const r = el.getBoundingClientRect();
        const d = clientY < r.top ? r.top - clientY : clientY > r.bottom ? clientY - r.bottom : 0;
        if (!best || d < best.d) best = { i, d };
      });
      if (best) lineIndex = best.i;
    }
    const line = engraving.lines[lineIndex];
    const el = overlayRefs.current[lineIndex];
    if (!line || !el) return null;
    const x = clientX - el.getBoundingClientRect().left;
    let m = line.measures.find((mm) => x >= mm.x0 && x < mm.x1);
    if (!m) {
      if (!clamp) return null;
      m = x < line.measures[0].x0 ? line.measures[0] : line.measures.at(-1);
    }
    // 커서 막대는 열의 시작 위치를 가운데로 그려지므로, 막대 왼쪽 끝부터 그 열로 봄
    const time = Math.min(Math.max(0, xToTime(m, x + CURSOR_HALF_WIDTH)), m.len - 1);
    const pos = { mIndex: m.mIndex, time: Math.floor(time / unit) * unit };
    // TAB 줄 근처를 눌렀으면 그 줄 (TAB 입력 모드에서 현재 줄로 씀)
    if (m.tabLines) {
      const y = clientY - el.getBoundingClientRect().top;
      const [top, bottom] = m.tabLines;
      const gap = (bottom - top) / 5;
      if (y >= top - gap / 2 && y <= bottom + gap / 2) pos.string = Math.min(6, Math.max(1, Math.round((y - top) / gap) + 1));
    }
    return pos;
  };

  // 화면에 보이는 모든 음의 점 (오선보 머리, TAB 숫자) → 화면 좌표. 같은 음이 두 번 나올 수 있음 (둘 다 보기)
  const notePoints = () => {
    const pts = [];
    engraving.lines.forEach((line, li) => {
      const el = overlayRefs.current[li];
      if (!el) return;
      const r = el.getBoundingClientRect();
      line.measures.forEach((m) => m.events.forEach((ev) => ev.notes.forEach((n) => {
        const hit = { mIndex: m.mIndex, time: ev.time, id: n.id };
        if (n.staffY != null && ev.staffX != null) pts.push({ ...hit, x: r.left + ev.staffX, y: r.top + n.staffY });
        if (n.tabY != null && ev.tabX != null) pts.push({ ...hit, x: r.left + ev.tabX, y: r.top + n.tabY });
      })));
    });
    return pts;
  };
  // 화면 좌표에서 HIT_RADIUS 안의 가장 가까운 음 하나 (없으면 null)
  const noteAt = (clientX, clientY) => {
    let best = null;
    notePoints().forEach((p) => {
      const dist = Math.hypot(p.x - clientX, p.y - clientY);
      if (dist <= HIT_RADIUS && (!best || dist < best.dist)) best = { ...p, dist };
    });
    return best;
  };
  const uniqueHits = (pts) => {
    const seen = new Map();
    pts.forEach((p) => seen.set(`${p.mIndex}|${p.time}|${p.id}`, { mIndex: p.mIndex, time: p.time, id: p.id }));
    return [...seen.values()];
  };
  const rectOf = (d, e) => ({
    left: Math.min(d.x, e.clientX), top: Math.min(d.y, e.clientY),
    width: Math.abs(e.clientX - d.x), height: Math.abs(e.clientY - d.y),
  });

  // 누른 곳이 코드 구역이면 { chordHit: 누른 기호 | null }, 아니면 null
  const laneAt = (e, li) => {
    const sym = e.target.closest ? e.target.closest('.chord-symbol') : null;
    const y = e.clientY - overlayRefs.current[li].getBoundingClientRect().top;
    const top = chordRowY(engraving.lines[li].measures[0]) - LANE_ABOVE;
    if (!sym && (y < top || y > top + LANE_HEIGHT)) return null;
    if (noteAt(e.clientX, e.clientY)) return null;
    return { chordHit: sym ? { mIndex: Number(sym.dataset.mindex), time: Number(sym.dataset.time) } : null };
  };

  // 구간 { start, end }(절대 tick)이 마디 m에 걸친 부분의 { x, width } (없으면 null)
  const spanX = (m, { start, end }) => {
    const rs = start - measureStarts[m.mIndex];
    const re = end - measureStarts[m.mIndex];
    if (re <= 0 || rs >= m.len) return null;
    const xa = timeToX(m, Math.max(rs, 0)) - CURSOR_HALF_WIDTH;
    const xb = re >= m.len ? timeToX(m, m.len) : timeToX(m, re) - CURSOR_HALF_WIDTH;
    return { x: xa, width: Math.max(2, xb - xa) };
  };

  const handlePointerDown = (e, li) => {
    if (e.button !== 0) return;
    const start = { x: e.clientX, y: e.clientY, li, moved: false };
    const lane = laneAt(e, li);
    if (lane) dragRef.current = { ...start, lane: true, chordHit: lane.chordHit, anchor: posAt(e.clientX, e.clientY, li, true, 1) };
    else if (selectable) dragRef.current = { ...start, select: true, additive: e.ctrlKey || e.metaKey };
    else if (clickable) dragRef.current = { ...start, anchor: posAt(e.clientX, e.clientY, li, true) };
    else return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const handlePointerMove = (e) => {
    const d = dragRef.current;
    if (d && d.select) {
      if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < DRAG_THRESHOLD) return;
      d.moved = true;
      setMarquee(rectOf(d, e));
      return;
    }
    if (!d || !d.anchor) return;
    if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < DRAG_THRESHOLD) return;
    if (d.lane) {
      if (d.chordHit) return; // 기호에서 시작한 끌기는 그 기호를 누른 것으로만 봄 (떼면 고름)
      d.moved = true;
      const cell = posAt(e.clientX, e.clientY, d.li, true, 1);
      if (cell && onDragLane) onDragLane(d.anchor, cell);
      return;
    }
    d.moved = true;
    const head = posAt(e.clientX, e.clientY, d.li, true);
    if (head && onDragRange) onDragRange(d.anchor, head);
  };
  const handlePointerUp = (e) => {
    const d = dragRef.current;
    dragRef.current = null;
    if (d && d.select) {
      setMarquee(null);
      if (!onSelectNotes) return;
      if (d.moved) {
        // 네모 안에 들어온 음 (점 둘레로 조금 넉넉하게)
        const r = rectOf(d, e);
        const pad = 4;
        const inside = notePoints().filter((p) => p.x >= r.left - pad && p.x <= r.left + r.width + pad && p.y >= r.top - pad && p.y <= r.top + r.height + pad);
        onSelectNotes(uniqueHits(inside), { additive: d.additive });
      } else {
        // 클릭: 가장 가까운 음 하나 (없으면 빈 곳 클릭)
        const best = noteAt(e.clientX, e.clientY);
        onSelectNotes(best ? uniqueHits([best]) : [], { additive: d.additive, toggle: true });
      }
      return;
    }
    if (!d || d.moved) return;
    if (d.lane) {
      if (d.chordHit && !e.shiftKey) { onPickChord?.(d.chordHit); return; }
      const cell = posAt(e.clientX, e.clientY, d.li, !!d.chordHit, 1);
      if (cell) onPickLane?.(cell, { shift: e.shiftKey });
      return;
    }
    const pos = posAt(e.clientX, e.clientY, d.li, false);
    if (pos) onPickPosition(pos, { shift: e.shiftKey });
  };

  return (
    <>
      {engraving.lines.map((line, li) => (
        <div
          key={li}
          className="score-line"
          style={{ width: line.width, height: line.height }}
          ref={(el) => { if (lineElsRef) lineElsRef.current[li] = el; }}
        >
          <div className="vf-layer" ref={(el) => { vfRefs.current[li] = el; }} />

          <svg
            className="score-overlay"
            ref={(el) => { overlayRefs.current[li] = el; }}
            width={line.width}
            height={line.height}
            style={{ cursor: 'pointer', touchAction: 'none' }}
            onPointerDown={(e) => handlePointerDown(e, li)}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={() => { dragRef.current = null; setMarquee(null); }}
            onDragOver={(e) => { if (onDropChord && e.dataTransfer.types.includes(CHORD_DRAG_TYPE)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } }}
            onDrop={(e) => {
              if (!onDropChord) return;
              const raw = e.dataTransfer.getData(CHORD_DRAG_TYPE);
              if (!raw) return;
              e.preventDefault();
              e.stopPropagation();   // 작업 영역(App)의 "빈 곳에 놓기"와 겹치지 않게
              const pos = posAt(e.clientX, e.clientY, li, false, 1);
              if (pos) { onDropChord(pos, JSON.parse(raw)); return; }
              // 마지막 줄의 마지막 마디 뒤 빈 곳 = 마디를 하나 붙여서 넣기 (pos = null)
              const lastLine = li === engraving.lines.length - 1;
              const x = e.clientX - e.currentTarget.getBoundingClientRect().left;
              if (lastLine && x >= line.measures.at(-1).x1) onDropChord(null, JSON.parse(raw));
            }}
          >
            {/* 코드 구역 띠: 줄 전체에 하나 (마디마다 나누면 이음매가 보임). 첫 줄 왼쪽 끝에 이름 */}
            <rect className="chord-lane" x={line.measures[0].x0} y={chordRowY(line.measures[0]) - LANE_ABOVE}
              width={line.measures.at(-1).x1 - line.measures[0].x0} height={LANE_HEIGHT} />
            {li === 0 && <text className="chord-lane-label" x={line.measures[0].x0 + 4} y={chordRowY(line.measures[0]) - 1}>코드</text>}
            {line.measures.map((m) => {
              const [y0, y1] = measureSpanY(m);
              const cursorHere = showCursor && cursor.mIndex === m.mIndex && cursor.time < m.len;
              const numberY = (m.staffLines ? m.staffLines[0] : m.tabLines[0]) - 12;
              return (
                <g key={m.mIndex} className="score-measure">
                  {/* 마디 번호 */}
                  <text className="measure-number" x={m.x0 + 3} y={numberY} fontSize="10" fontStyle="italic" style={{ fill: 'var(--muted)' }}>
                    {m.mIndex + 1}
                  </text>
                  {/* 조가 바뀌는 마디: 조 이름 (마디 번호 글자 끝에서 조금 띄움). 줄 첫 마디의 높은음자리표 꼭대기에
                      닿지 않게 번호보다 3px 위 (그래도 코드 기호 줄과는 떨어져 있음) */}
                  {keyByMeasure.has(m.mIndex) && (
                    <text className="key-label" x={m.x0 + 3 + String(m.mIndex + 1).length * 6 + 5} y={numberY - 3}>
                      {keyName(keyByMeasure.get(m.mIndex))}
                    </text>
                  )}

                  {/* 코드 구역에서 고른 칸이나 구간: 이 마디에 걸친 부분만 */}
                  {laneRange && (() => {
                    const span = spanX(m, laneRange);
                    return span && (
                      <rect className="chord-lane-range" x={span.x} y={chordRowY(m) - LANE_ABOVE} width={span.width} height={LANE_HEIGHT} />
                    );
                  })()}

                  {/* 코드 기호 (음과 따로 있는 코드 줄): 맨 위 오선 위, TAB만 보기는 TAB 위. 글자 왼쪽 끝 = 그 박 */}
                  {(() => { let right = -Infinity; return chordsOf(score[m.mIndex]).map((c) => {
                    const name = chordName(c);
                    // 음표 간격이 시간에 꼭 비례하지는 않으므로, 앞 기호 글자 끝보다 왼쪽이면 그만큼 밈
                    const x = Math.max(timeToX(m, c.time) - 5, right + 4);
                    right = x + chordLabelWidth(name);
                    const y = chordRowY(m);
                    const selected = selectedChord && selectedChord.mIndex === m.mIndex && selectedChord.time === c.time;
                    return (
                      <g key={`c-${c.time}`}>
                        {selected && (
                          <rect className="chord-symbol-box" x={x - 3} y={y - LANE_ABOVE} width={chordLabelWidth(name) + 6} height={LANE_HEIGHT} rx={2}
                            style={{ fill: 'var(--accent-soft)', stroke: 'var(--accent)', strokeWidth: 1.5 }} />
                        )}
                        <text className={`chord-symbol${selected ? ' is-selected' : ''}`} x={x} y={y}
                          data-mindex={m.mIndex} data-time={c.time}>
                          {name}
                        </text>
                      </g>
                    );
                  }); })()}

                  {/* 편곡이 옥타브를 옮긴 음(from): TAB 숫자를 보라색으로 다시 씀 (오선보 머리는 VexFlow가 보라색으로 그림).
                      커서·구간보다 먼저 그려서 그 반투명 색이 위에 덮이게 함 */}
                  {m.tabLines && m.events.map((ev) => ev.notes.map((n) => {
                    if (n.from == null || n.tabY == null) return null;
                    const label = String(n.fret);
                    const w = label.length > 1 ? 16 : 11;
                    return (
                      <g key={`m-${ev.time}-${n.id}`} className="moved-note">
                        <title>{`편곡에서 옥타브를 옮긴 음 (원래 ${pitchName(n.from)})`}</title>
                        <rect className="moved-note-box" x={ev.tabTextX - w / 2} y={n.tabY - 7} width={w} height="14" rx="1.5" style={{ fill: 'var(--page)' }} />
                        <text x={ev.tabTextX} y={n.tabY + 4.5} fontSize="12" fontWeight="600" textAnchor="middle"
                          className="fret-text" style={{ fill: 'var(--moved)' }}>{label}</text>
                      </g>
                    );
                  }))}

                  {/* 선택 구간 (입력 모드): 이 마디에 걸친 부분만 */}
                  {range && (() => {
                    const span = spanX(m, range);
                    return span && (
                      <rect className="score-range" x={span.x} y={y0} width={span.width} height={y1 - y0}
                        style={{ fill: 'var(--accent-soft)', stroke: 'var(--accent)', strokeOpacity: 0.5 }} />
                    );
                  })()}

                  {/* TAB 입력 모드의 현재 줄: 커서 자리 TAB 줄 위 작은 네모 */}
                  {cursorHere && tabString && m.tabLines && (
                    <rect className="tab-string-cursor"
                      x={timeToX(m, cursor.time) - CURSOR_HALF_WIDTH + 1}
                      y={m.tabLines[0] + ((m.tabLines[1] - m.tabLines[0]) / 5) * (tabString - 1) - 7}
                      width={CURSOR_HALF_WIDTH * 2 - 2} height={14} rx={2}
                      style={{ fill: 'none', stroke: 'var(--accent)', strokeWidth: 1.5 }} />
                  )}

                  {/* 커서: 다음 음이 들어갈 자리 */}
                  {cursorHere && (
                    <rect
                      className="score-cursor"
                      x={timeToX(m, cursor.time) - CURSOR_HALF_WIDTH} y={y0}
                      width={CURSOR_HALF_WIDTH * 2} height={y1 - y0}
                      style={{ fill: 'var(--accent-soft)' }}
                    />
                  )}

                  {/* 기타로 칠 수 없는 음(줄이 없음): TAB 그 자리 위에 빨간 표시 */}
                  {m.tabLines && m.events.filter((ev) => ev.notes.some((n) => n.unplaced)).map((ev) => (
                    <text key={`u-${ev.time}`} x={ev.tabX ?? ev.staffX ?? ev.x} y={m.tabLines[0] - 5} fontSize="12" fontWeight="700"
                      textAnchor="middle" className="unplaced-mark" style={{ fill: 'var(--play)' }}>
                      <title>기타로 칠 수 없는 음 (E2보다 낮거나 줄이 모자람)</title>?
                    </text>
                  ))}

                  {/* 선택한 음: TAB은 숫자를 반전, 오선보는 음표 머리에 표시 */}
                  {m.events.map((ev) => ev.notes.map((n) => {
                    if (!isSelected(m.mIndex, ev.time, n.id)) return null;
                    const label = String(n.fret);
                    const w = label.length > 1 ? 16 : 11;
                    return (
                      <g key={`${ev.time}-${n.id}`} className="selected-note">
                        {n.tabY !== null && (
                          <>
                            <rect className="selected-note-box" x={ev.tabTextX - w / 2} y={n.tabY - 7} width={w} height="14" rx="1.5" style={{ fill: 'var(--accent)' }} />
                            <text x={ev.tabTextX} y={n.tabY + 4.5} fontSize="12" fontWeight="600" textAnchor="middle"
                              className="fret-text" style={{ fill: 'var(--accent-text)' }}>{label}</text>
                          </>
                        )}
                        {n.staffY !== null && (
                          <ellipse className="selected-note-head" cx={ev.staffX} cy={n.staffY} rx="7.5" ry="5.5"
                            style={{ fill: 'var(--accent)', fillOpacity: 0.45, stroke: 'var(--accent)', strokeWidth: 1.5 }} />
                        )}
                      </g>
                    );
                  }))}
                </g>
              );
            })}
          </svg>
        </div>
      ))}
      {/* 선택 모드 끌기 네모: 여러 줄에 걸칠 수 있어 화면 좌표로 그림 */}
      {marquee && <div className="select-marquee" style={marquee} />}
    </>
  );
}
