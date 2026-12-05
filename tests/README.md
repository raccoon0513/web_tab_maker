# 테스트

앱을 실제 배포와 같은 방식(vite 빌드)으로 띄워 놓고, 크롬을 자동으로 조작해서 기능이 맞게 동작하는지 확인합니다.
계산만 하는 부분(데이터 형식, 변환, 튜토 계산)은 브라우저 없이 Node로 바로 확인합니다.

## 처음 한 번 준비

```
npm install -D playwright
npx playwright install chromium
```

첫 줄은 크롬 자동 조작 도구(Playwright)를 설치하고, 둘째 줄은 그 도구가 쓰는 크롬을 내려받습니다.

## 실행

```
npm test                     # 전부 (빌드 → 미리보기 서버 → 테스트 49개 → 요약)
npm test -- keyboard grand   # 이름에 keyboard 또는 grand가 들어간 것만
npm test -- --skip-build     # 빌드를 건너뛰고 지난 빌드로 (코드를 안 고쳤을 때)
```

- 빌드 결과는 `tests/output/dist`에 만들어서 배포용 `dist` 폴더는 건드리지 않습니다.
- 미리보기 서버는 `http://localhost:4174/web_tab_maker/`에 뜹니다. 그 포트를 다른 프로그램이 쓰고 있으면 실패합니다.
- 실패한 테스트는 출력 끝부분을 보여주고, 종료 코드 1로 끝납니다.
- 스크린샷과 저장 파일은 `tests/output/`에 남습니다. git에는 올라가지 않습니다.

## 파일 구조

| 위치 | 내용 |
|---|---|
| `*.test.mjs` | 계산 테스트 (Node, 브라우저 없음) |
| `*.test.cjs` | 화면 테스트 (Playwright로 크롬 조작) |
| `run-all.mjs` | 한 번에 돌리는 스크립트 (`npm test`) |
| `fixtures/` | 테스트용 MIDI 파일 |
| `support/env.cjs` | 화면 테스트 공통 설정: `BASE_URL`, `fixture(이름)`, `output(이름)` |
| `support/register-midi-shim.mjs` 외 2개 | Node에서 `@tonejs/midi`를 읽게 해 주는 연결 장치 (이름에 midi가 들어간 계산 테스트에 붙임) |
| `output/` | 실행 결과 (빌드, 스크린샷) |

## 무엇을 확인하나

**계산 테스트 (`.mjs`)**

| 파일 | 확인 내용 |
|---|---|
| `model.test.mjs` | 데이터 형식, 옛 형식(v1·v2) 변환, 시간 계산, 기타 줄·프렛 계산 |
| `chordShapes.test.mjs` | 기타 코드 모양 계산: 잘 알려진 개방 코드가 기본값(C x32010, G 320003 등), 없으면 바레(F 133211, Bb 688766, Bm 799777), Bb에 개방 코드 없음, 그림 시작 프렛, 슬래시 코드(C/E 032010, G/B x20003), 모든 모양의 맨 아래 음·손 폭·줄 순서, 모양 ↔ 음 |
| `chords.test.mjs` | 코드 기호: 이름 읽기(GM7, Gmaj7, gm7, C/E, 6/9, N.C.)와 쓰기, 모든 종류 왕복, 구성음(슬래시 코드), 반음 옮기기, 악보 안의 자리, "코드 같이"(지우고 당기기, 복제, 복사·붙여넣기), version 4 저장(못 쓰는 코드 버림), 원곡 코드 → 악보(격자), 악보 → 원곡 모양 |
| `instrument.test.mjs` | 악기 저장, 피아노 → 기타 줄 자동 배치, 칠 수 없는 음 |
| `scoreEdit.test.mjs` | 구간 편집: 펼치기·다시 나누기, Backspace(자리 유지)·Delete(당기기), 붙임줄 묶음, 자리 만들기, 복사·붙여넣기 합치기 규칙, 복제 |
| `placement.test.mjs` | 줄 자동 배치: 손 폭, 손 이동(예전 방식과 비교), 울리는 줄, 붙임줄, 7음 화음, 다시 배치해도 같음, 200마디 속도 |
| `arrange.test.mjs` | 기타 편곡 1단계: 음역 맞추기(옥타브, 겹치면 하나로), 한 비트 4음, 넓은 손 모양, 베이스 옥타브 올리기, 멜로디 지키기, 붙임줄, 다시 정리해도 같음, 200마디 속도 |
| `reduce.test.mjs` | 기타 편곡 2단계(솔로 편곡): 변환 옵션 검사, 트랙 지정은 그 원곡에서만, 자동 역할, 멜로디(큰 소리, 줄기), 베이스 리듬(강박·마디·박, 3/4), 화음(음이름 고르기, 멜로디 아래, 다시 치지 않기), 전체 흐름, 편집기 악보 → 원곡 모양(`scoreToSource`: 붙임줄·sustain·뮤트·박자 바뀜), 200마디 속도 |
| `accompany.test.mjs` | 반주 만들기 1단계: 코드 시간표(N.C.·첫 코드 앞 없음), 멜로디 읽기(acc 뺌), 피아노 패턴 6개(4/4, 3/4 왈츠, 6/8), 음 배치(성부 진행, G7 = F B D, 슬래시 코드, 13도, 모든 종류·근음 음역), 멜로디 아래·같은 음이름 3도 빼기, 자동 고르기(박자·빠르기·바쁜 정도·4마디 묶음·짧은 코드 블록), 범위, 합치기(비트 길이·sustain·acc, 다시 만들기), 200마디 속도 |
| `notation.test.mjs` | 오선보 칸 나누기: 마디 리듬(비트 길이)과 큰보표 오선마다의 리듬(sustain 반영, 같은 오선 다음 음·마디 끝에서 자름, 화음은 가장 긴 음, 빈 오선 쉼표) |
| `midi.test.mjs` | MIDI 파일 읽기 (`fixtures/test_song.mid`, `broken.mid`를 새로 만들어 씀) |
| `midiToScore.test.mjs` | MIDI → 피아노 악보 변환 (격자, 붙임줄, sustain, 박자 변화) |
| `midiExport.test.mjs` | MIDI 내보내기(줄마다 채널) → 다시 읽기 → 기타/피아노 악보: 줄·뮤트·붙임줄·박자 유지, 보통 MIDI를 줄 정보로 오해하지 않음. 코드 기호 → marker 글자 → 원곡 코드 → 악보 (코드 이름이 아닌 글자는 버림) |
| `tutorial.test.mjs` | 튜토 타임라인, 건반 배치, 원곡 시각 타임라인(박 간격이 바뀌는 곳의 붙임줄, 맞춤 조정, 음수 시작), 시간 기준이 바뀔 때 같은 자리(`retimeTimeline`) |
| `audioSync.test.mjs` | 원곡 같이 재생 계산: 맞춤 정보(.json) 읽기와 망가진 값, 박 ↔ 원곡 초(사이 선형, 바깥은 처음·마지막 간격), 정확한 역함수, 악보 tick, 미세 조정, 맞춤 정보 없을 때 BPM, 저장값 다시 읽기, 긴 곡 속도 |

**화면 테스트 (`.cjs`)**

| 파일 | 확인 내용 |
|---|---|
| `ui.test.cjs` | 기본 입력, 저장, 불러오기 |
| `play.test.cjs`, `strum.test.cjs` | 재생, 진행 바, 화음 긁기 순서 |
| `knob.test.cjs`, `slider.test.cjs` | EQ 노브, 음색 슬라이더 |
| `step2.test.cjs`, `v3.test.cjs` | 선택 모드 편집 (음 옮기기, 길이, 삭제) |
| `theme.test.cjs` | 밝은/어두운 화면, 모드, 단축키 안내 |
| `wrap.test.cjs` | 창 폭에 따른 툴바 두 줄 배치 |
| `viewmode.test.cjs` | 오선보/둘 다/TAB 전환, 클릭, 진행 바, 큰 악보 편집 속도 |
| `grand.test.cjs` | 큰보표, 나눔 음, 오선마다 자기 길이(온음표 화음 아래 4분음표, 빈 오선 온쉼표, TAB은 그대로), 오선보만 보기에서 커서가 박마다 오른쪽으로, 반주 음(acc)은 높이와 상관없이 아래 오선 |
| `instrument.ui.test.cjs` | 기타/피아노 전환("그대로"를 골라 줄 배치만), 빨간 음 |
| `blocked.test.cjs` | 막힌 입력은 커서 그대로 |
| `clipboard.ui.test.cjs` | 입력 모드 Ctrl+C·X·V·D (Ctrl+C의 C가 건반으로 들어가지 않음) |
| `tab.ui.test.cjs` | TAB 입력 모드: ↑↓ 줄, 숫자 프렛(두 자리), X, 현재 줄 Backspace, 자동 전진, 지판 클릭, TAB 줄 클릭, Delete, 되돌리기 |
| `select.ui.test.cjs` | 선택 모드 마우스: 음 클릭, Ctrl+클릭, 빈 곳 클릭, 끌기 네모, Ctrl+끌기, 고른 음 옮기고 되돌리기, 옮길 때 소리는 가장 앞 열만 |
| `undo.ui.test.cjs` | 되돌리기·다시 하기: 입력, Delete, 붙여넣기, 선택 모드 편집, 악기 전환. 빈 마디만 늘어난 건 기록 안 함 |
| `range.ui.test.cjs` | 입력 모드 구간 선택(Shift+←→, 끌기, Shift+클릭), Backspace와 Delete |
| `keyboard.test.cjs` | 옥타브(Ctrl+←→, 바 클릭·끌기), Ctrl+건반 키는 입력 안 됨, Alt+K 컴퓨터 키보드 입력 끄기·기억·다시 켜기, 화면 건반 클릭, 길이 버튼 |
| `tutorial.ui.test.cjs` | 튜토 화면, 재생/멈춤, 휠, 커서 연동 |
| `midi.ui.test.cjs`, `convert.ui.test.cjs` | MIDI 가져오기, 원곡 패널, 피아노 악보로 변환 |
| `midiexport.ui.test.cjs` | MIDI 내보내기 버튼 → 그 파일 가져오기 → 기타 악보로 변환하면 TAB 그대로 (E2 아래 빨간 음은 편곡이 옥타브를 올림) |
| `arrange.ui.test.cjs` | 기타용으로 정리: 버튼, 알림, 보라색(TAB 숫자 색과 오선보 머리), 다시 눌러도 그대로, 되돌리기·다시 하기, 직접 옮기면 보라색 지움, 피아노에서는 버튼 없음, 원곡 → 기타 변환("칠 수 있게")에도 적용 |
| `guitarconvert.ui.test.cjs` | 기타 변환 옵션 줄: 기본값, 솔로 편곡 알림과 결과, 그대로·칠 수 있게, 세부 옵션 꺼짐, 멜로디 트랙 지정, 화음 0음, 새로고침해도 기억, 다른 원곡이면 트랙 지정은 자동 |
| `guitarswitch.ui.test.cjs` | 피아노 → 기타로 바꿀 때 묻는 창: 기본값과 포커스, 그대로면 세부 옵션 꺼짐, 열린 동안 편집 키 막힘, Esc 취소, Enter = 솔로 편곡(원곡 없이), 되돌리기, 칠 수 있게, 고른 값 기억, 빈 악보는 창 없이 |
| `sync.ui.test.cjs` | 원곡 같이 재생: 원곡 소리 줄, 소리 + 맞춤 정보 열기, BPM 칸 막힘, 재생 시각이 원곡 박을 따라감(원곡 시작 지점, 음 간격, 커서 마디부터), 미세 조정(입력·↑, 입력 중 글자), 끄면 악보 BPM, 새로고침하면 맞춤 정보만 남음, 잘못된 .json, 소리 파일이 아닌 .mp3(못 연 이유가 원곡 소리 줄에 남고 안내 문구가 사라져도 그대로), 소리만 다시 열기(푸는 동안 "읽는 중", 앞의 실패 이유는 지워짐), 여는 단계가 콘솔에 `[원곡 소리]`로 적힘, 다른 원곡이면 소리 안 씀. 어두운 화면 실패 줄 스크린샷. 튜토에서도 같이: 튜토 위 원곡 소리 줄, 처음 위치에서 원곡이 늦게 0초부터, 막대 음이 원곡 박에 맞음, 재생 중 볼륨 바로 반영, 휠로 옮긴 자리에서 원곡도 그 자리부터, 같이 재생을 끄면 같은 자리를 악보 BPM 시각으로 (밝은·어두운 튜토 스크린샷). 소리 파일과 .json은 테스트가 `output/`에 만들어 씀. 예약되는 소리 시각을 기록해서 확인 |
| `unread.test.cjs` | 읽을 수 없는 저장 데이터 백업 |
| `chord.ui.test.cjs` | 코드 기호: 오선보·둘 다·TAB·피아노에서 맨 위 줄 위에 그림, 코드가 있으면 코드 줄 자리, Backspace·되돌리기에도 기호는 그대로, 튜토에는 없음, 한 마디에 여럿이면 마디가 넓어져 겹치지 않음(4분음표 칸에 긴 이름도) |
| `chordfollow.ui.test.cjs` | "코드 같이" 토글: 기본 켬, Delete(구간·커서 자리)는 기호를 지우고 당김, Backspace는 그대로, Ctrl+D 복제·밀기, Ctrl+C/V(같은 자리는 바뀜), Ctrl+X(기호는 복사만), 끄면 기호는 원래 시각, 새로고침해도 기억, 박자 바꾸기(꺼짐: 시각 그대로, 켬: 넘치면 막고 아니면 같이), 입력·TAB 입력·코드 모드에만 보임 (밝은·어두운 상태 줄 스크린샷) |
| `chordnotes.ui.test.cjs` | 코드 모드 구성음 넣기("코드 표기만" 끔): 피아노 C 기본형 C3 E3 G3·한 마디 길이, 넣은 음이 골라져 ↑↓·Shift+↑↓·-·Delete, Alt+↑↓ 전위와 슬래시 기호(C/E, C/G), 되돌리기, 고른 음 없을 때 알림, 박 퀀타이즈·옥타브 C4·슬래시 코드 Am7/G·있던 음과 합침, Esc, N.C., 다시 켜면 기호만. 기타: 개방 코드 모양 x32010 그대로, Ctrl+↓ (밝은·어두운 스크린샷) |
| `chordshapes.ui.test.cjs` | 코드 모드 기타 모양: 모양 열(개방 코드가 맨 앞), 코드 그림(너트, o x, "3fr" "6fr"), 고른 모양대로 넣기, Alt+↑ 같은 줄 다른 모양, Alt+Shift+↑↓ 근음 줄, 모양 열 클릭으로 넣은 음 바꾸기, 되돌리기, 슬래시 코드 G/B, 고른 음 없으면 창의 모양만, 피아노는 모양 열 없음 (밝은·어두운 창 스크린샷) |
| `chordmode.ui.test.cjs` | 코드 모드: 컴퓨터 건반이 켜져 있으면 `A`가 안 먹음, 창 자리(툴바 아래 ~ 상태 줄 위, 폭 280)와 악보 줄 폭, 창 안의 퀀타이즈 버튼(기본 마디, 4/4 음표 그림), 건반 키로 근음, 종류 클릭, Enter로 넣고 전진, 검색(Am7/G, d#m, 종류 거르기 M = maj·M7·M9, 못 읽는 이름), 클릭은 커서만(음 하나뿐인 열은 알림) → Enter로 넣기, 기호 고르기 → ↑ 반음·종류 바꾸기·Delete, 되돌리기, 구간 Delete, 그림 끌어다 놓기, 3/4에서 반 마디 막힘과 음표 그림(점2분·점4분), 다른 모드에서 기호 안 눌림 (밝은·어두운 스크린샷) |
| `chordpick.ui.test.cjs` | 코드 창 다듬기: 창 순서(이름 → 검색 → 퀀타이즈 → 코드 표기만, 툴바에 퀀타이즈 없음), 툴바의 악보 파일 열기는 MIDI 내보내기 바로 오른쪽, 종류 열 maj·min과 묶음 이름 없음, 검색 DMaj·DM·Dmin7, 열 클릭 = 그 열의 코드(개방 C는 모양 열에서 골라짐, 모양 열에 없는 운지는 그림에 그대로, 음 하나는 알림, 넣지 않음), 그림 끌기 → 마지막 줄 아래·같은 줄 오른쪽 빈 곳이면 마디를 붙이고 그 운지로, 되돌리기 한 번, 근음·종류·모양 열 끌기, 악보 안에 놓으면 그 칸, 켜진 토글 = 모드 버튼과 같은 강조색·꺼진 토글은 테두리, 피아노 C/E 알아보기 (밝은·어두운 스크린샷) |

## 새 테스트 쓰기

화면 테스트는 이 틀로 시작하면 됩니다. 파일 이름이 `.test.cjs`로 끝나면 `npm test`가 알아서 찾습니다.

```js
const { BASE_URL, fixture, output } = require('./support/env.cjs');
const { chromium } = require('playwright');
const assert = require('assert');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(BASE_URL);
  await page.evaluate(() => localStorage.clear());   // 깨끗한 상태에서 시작
  await page.reload();

  // ... 조작하고 assert로 확인 ...

  await page.screenshot({ path: output('my_shot.png') });
  console.log('my tests passed');
  await browser.close();
})().catch((e) => { console.log('FAIL', e.message); process.exit(1); });
```

- 앱의 상태는 브라우저 저장소(`localStorage`)의 `tabEditorScore` 등에 있어서, 테스트에서 직접 넣고 읽을 수 있습니다.
- 버튼은 화면 글자(`button:text-is("입력")`)나 `aria-label`로 찾는 게 가장 튼튼합니다. 클래스 이름은 `src/index.css` 맨 위 목차를 참고하세요.
