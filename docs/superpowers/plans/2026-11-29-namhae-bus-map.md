# 남해 버스 지도 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 상주·미조선과 창선선 정류장을 지도에 띄우고, 출발·도착 정류장을 고르면 직행과 1회 갈아타기 경로, 막차, 돌아오는 막차를 보여 주는 파일 하나짜리 웹페이지를 만든다.

**Architecture:** 시간표는 손으로 옮긴 JSON(`data/timetables.json`)에 담는다. 정류장 좌표는 국토부 CSV에서 Python 스크립트로 뽑아 `data/stops.json`을 만든다. 경로 계산은 DOM을 쓰지 않는 순수 JS 모듈(`src/engine.js`)에 두고, 화면은 `src/app.js`(Leaflet)에 둔다. `scripts/build.py`가 이것들을 모두 `dist/namhae-bus.html` 한 파일에 넣고, 이 파일을 비공개 Artifact로 올린다.

**Tech Stack:** 바닐라 JS(ES2020, 빌드 도구 없음), Leaflet 1.9.4(cdnjs), OpenStreetMap 타일, Python 3.15(표준 라이브러리만: csv·json·unittest). Node가 없으므로 JS 테스트는 `tests/engine.test.html`을 브라우저에서 열어 실행한다.

**Spec:** `docs/2026-11-29-namhae-bus-map-design.md`

## Global Constraints

- 노선은 상주·미조선(500·501·502·503·504)과 창선선(701·040·802·803·804·805·806·194·801)만 넣는다.
- 갈아타기는 최대 1회, 최소 여유 5분이다. 두 버스 모두 시각이 **인쇄된** 정류장에서만 갈아탄다.
- 추정 시각에는 "약"을 붙이고, 추정 **출발** 시각은 계산값보다 2분 이르게 표시한다.
- "마지막 버스"는 갈아타기를 포함해 오늘 도착 가능한 가장 늦은 출발이다. 직행 막차가 다르면 둘 다 표시한다.
- 시간표 출처는 아래 세 장이다. 원본 해상도로 옮기고 한 번 더 대조한다.
  - 상주·미조선: `https://www.namhae.go.kr/tour/_res/tour/img/sub/bus_time_img005_202512.jpg` (2000×2828)
  - 창선선-1: `https://www.namhae.go.kr/tour/_res/tour/img/sub/bus_time_img007_202608.jpg` (1768×2500)
  - 창선선-2: `https://www.namhae.go.kr/tour/_res/tour/img/sub/bus_time_img008_202510.jpg` (1768×2500)
- 좌표 출처는 `station20261109.csv`(CP949, 국토교통부 전국 버스정류장 위치정보)이며, 도시명이 `경상남도 남해군` 또는 `경상남도 사천시`인 행만 쓴다.
- 화면 하단에 기준(“상주·미조선 2025.12 / 창선선 2026.08·2025.10 개정”), 출처 링크, “계절별 변동 있음 · 문의 남흥여객”, OSM 출처 표기를 넣는다. 전화번호는 시간표 이미지에 적힌 번호를 쓴다.
- 지도 API 키는 쓰지 않는다. 외부 스크립트는 cdnjs의 고정 버전만 쓴다.
- 이 폴더는 Git 저장소가 아니므로 Task 1에서 `git init` 한다.

## Review Focus

1. **출발과 도착이 같은 정류장** → 결과 대신 "출발과 도착이 같아요" 안내 (Task 5 테스트 `same stop`).
2. **오늘 남은 버스가 없는 시각**(예: 21:30) → "오늘 남은 버스 없음"과 내일 첫차 시각을 표시 (Task 6 테스트 `after last bus`).
3. **순환 노선(701·040)처럼 같은 정류장을 두 번 지나는 운행** → 앞 방문에서 타고 뒤 방문에서 내리며, 도착보다 늦은 방문을 출발로 쓰지 않음 (Task 5 테스트 `loop route`).
4. **노선 방향이 반대인 운행**(도착 정류장이 출발보다 앞에 있음) → 그 운행은 결과에서 제외 (Task 5 테스트 `wrong direction`).
5. **좌표를 찾지 못한 정류장**(`located:false`) → 지도에는 없지만 검색 목록에서는 고를 수 있음 (Task 3 테스트 `unlocated stops kept`, Task 7 수동 확인).

---

## 파일 구조

```
data/stop-names.json      시간표·노선도 정류장 이름 → CSV 정류장 이름 대응표 (손으로 작성)
data/timetables.json      노선 변형(patterns)과 운행(trips) (손으로 옮김)
data/stops.json           생성물: 정류장 id·이름·좌표·located
scripts/build_stops.py    CSV + stop-names.json + timetables.json → stops.json
scripts/build.py          src + data → dist/namhae-bus.html
src/engine.js             순수 로직 (window.NamhaeBus.engine 로 노출)
src/app.js                지도와 화면
src/index.html            템플릿 (빌드 때 /*DATA*/, /*ENGINE*/, /*APP*/ 자리에 내용을 넣음)
tests/test_data.py        데이터 검사 (unittest)
tests/test_build_stops.py 좌표 매칭 검사 (unittest)
tests/engine.test.html    엔진 테스트 (브라우저에서 실행, 결과를 #result 에 "PASS n" / "FAIL ..." 로 출력)
dist/namhae-bus.html      생성물: 올릴 파일
```

## 데이터 형식 (모든 Task가 따른다)

```jsonc
// data/timetables.json
{
  "meta": { "sources": [{ "line": "상주·미조선", "url": "...", "revision": "2025.12" }, ...],
            "contact": "남흥여객 055-863-3506" },
  "patterns": {
    // id = "<번호>-<방향>"  방향: out(기점발) / in(종점발) / loop(순환)
    "501-out": { "route": "501", "line": "상주·미조선", "color": "#2e9e44",
                 "stops": ["남해공용터미널", "...노선도 순서대로...", "미조"] }
  },
  "trips": [
    // times 길이 == patterns[pattern].stops 길이. 인쇄된 시각은 "HH:MM", 아니면 null
    { "pattern": "501-out", "times": ["15:35", null, null, "15:48", ...] }
  ]
}
// data/stops.json
[{ "id": "남해공용터미널", "name": "남해공용터미널", "lat": 34.83, "lng": 127.89,
   "located": true, "lines": ["상주·미조선", "창선선"] }]
```

정류장 id는 표시 이름과 같고, 패턴의 `stops` 배열에 쓰는 이름과 똑같아야 한다.

---

### Task 1: 저장소와 테스트 틀

**Files:**
- Create: `.gitignore` (`stops_download/`, `*.csv`, `__pycache__/`)
- Create: `tests/engine.test.html`, `src/engine.js`

**Interfaces:**
- Produces: `NamhaeBus.engine.toMin(hhmm: string) -> number`, `NamhaeBus.engine.fmt(min: number) -> "HH:MM"`. 테스트 페이지는 `test(name, fn)`과 `eq(actual, expected)`를 제공하고, `#result`에 `PASS <개수>` 또는 `FAIL <이름>: <내용>`을 쓴다.

- [ ] **Step 1:** `git init`
- [ ] **Step 2: 실패하는 테스트 작성** (`tests/engine.test.html` 안)
  ```js
  test('toMin', () => { eq(E.toMin('07:05'), 425); eq(E.toMin('20:31'), 1231); });
  test('fmt',   () => { eq(E.fmt(425), '07:05'); eq(E.fmt(1231), '20:31'); });
  ```
- [ ] **Step 3: 실패 확인** — `.claude/launch.json`에 `python -m http.server 8765`를 등록하고 `preview_start` 후 `http://localhost:8765/tests/engine.test.html`을 연다. 예상: `#result`가 `FAIL toMin`.
- [ ] **Step 4:** `src/engine.js`에 `toMin`·`fmt`를 구현한다(IIFE로 `window.NamhaeBus = {engine}`).
- [ ] **Step 5: 통과 확인** — 다시 열어 `#result` = `PASS 2`.
- [ ] **Step 6: Commit** `chore: scaffold engine and browser test page`

### Task 2: 시간표 옮기기와 데이터 검사

**Files:**
- Create: `data/timetables.json`, `tests/test_data.py`

**Interfaces:**
- Produces: 위 데이터 형식의 `data/timetables.json`.

- [ ] **Step 1: 실패하는 검사 작성** (`tests/test_data.py`, unittest)
  - `test_times_align`: 모든 trip의 `len(times) == len(patterns[p].stops)`.
  - `test_monotonic`: trip마다 null이 아닌 시각이 순서대로 엄격히 증가한다.
  - `test_first_last_printed`: trip의 첫 시각과 마지막 시각이 null이 아니다.
  - `test_known_rows`: 대조용 고정값. 상주·미조선 `501-out` 운행 중에 `남해공용터미널 15:35, 상주 16:04`가 있고, `504-in` 운행 중에 `상주 20:00, 남해공용터미널 20:31`가 있다. `500` 패턴의 stops에 `상주`가 없다.
  - `test_route_set`: 패턴들의 route 집합이 `{500,501,502,503,504,701,040,802,803,804,805,806,194,801}`과 같다.
- [ ] **Step 2: 실패 확인** — `python -I -m unittest tests.test_data -v`. 예상: 파일이 없어서 실패.
- [ ] **Step 3: 옮기기** — 내장 브라우저에서 세 이미지를 원본 해상도로 열고(`zoom`으로 표 구역을 나눠 읽음), 노선도 띠에서 번호별 정류장 순서를, 표에서 운행별 시각을 옮긴다. 표의 열 이름(“터미널”)은 정류장 표시 이름(“남해공용터미널”)으로 바꾼다. 빈칸 규칙: 그 번호의 노선도에 정류장이 있으면 `null`, 없으면 패턴에 넣지 않는다. 순환 노선 701·040은 `-loop` 하나로 만들고, 표에서 “종점/도착”으로 두 줄인 시각은 같은 운행의 앞 방문과 뒤 방문으로 넣는다.
- [ ] **Step 4: 통과 확인** — 같은 명령. 예상: OK.
- [ ] **Step 5: 이중 대조** — 운행마다 이미지의 해당 줄을 다시 확대해 JSON과 한 칸씩 비교한다. 틀린 곳을 고치고, 비교한 운행 수를 커밋 메시지에 적는다.
- [ ] **Step 6: Commit** `data: transcribe 상주·미조선 and 창선선 timetables (N trips verified)`

### Task 3: 정류장 좌표 만들기

**Files:**
- Create: `data/stop-names.json`, `scripts/build_stops.py`, `tests/test_build_stops.py`, 생성물 `data/stops.json`

**Interfaces:**
- Consumes: `data/timetables.json`의 패턴 정류장 이름.
- Produces: `build_stops(csv_path, names_path, timetables_path) -> list[dict]`. 실행하면 `data/stops.json`을 쓴다. 명령: `python -I scripts/build_stops.py <csv 경로>`.

- [ ] **Step 1: 실패하는 테스트 작성** (작은 가짜 CSV를 테스트 안에서 만들어 사용)
  - `test_merges_pair`: 같은 이름으로 300m 안에 있는 두 행은 하나가 되고, 좌표는 두 행의 평균이다.
  - `test_far_same_name_not_merged`: 같은 이름이라도 300m를 넘으면 합치지 않는다. 이때 노선 정류장에는 stop-names.json에 지정한 쪽(가장 가까운 이전 정류장 기준)을 쓴다.
  - `test_alias`: `stop-names.json`의 `"남해공용터미널": ["남해공용터미널(시점)", "남해공용터미널(종점)"]`이 한 정류장으로 합쳐진다.
  - `test_unlocated_stops_kept`: CSV에 없는 이름은 `located:false, lat:null, lng:null`로 남는다.
  - `test_every_pattern_stop_present`: 실제 데이터로 돌렸을 때 모든 패턴 정류장이 stops.json에 있다.
- [ ] **Step 2: 실패 확인** — `python -I -m unittest tests.test_build_stops -v`
- [ ] **Step 3: 구현** — CSV는 `encoding='cp949'`로 읽는다. 거리는 하버사인 공식으로 계산한다. 이름이 같은 후보가 여러 묶음이면, 노선 순서상 앞뒤 정류장과 가장 가까운 묶음을 고른다. `stop-names.json`은 이름이 다른 정류장(터미널·어시장·복곡 등)만 적는다. 확신할 수 없으면 적지 않아서 `located:false`가 되게 한다.
- [ ] **Step 4: 통과 확인 + 실제 생성** — 테스트 OK. `python -I scripts/build_stops.py "<scratchpad>/stops_download/stops.csv"`를 실행하고, 출력된 `located:false` 목록을 기록한다.
- [ ] **Step 5: Commit** `data: build stop coordinates from MOLIT CSV`

### Task 4: 운행 펼치기와 시각 추정

**Files:**
- Modify: `src/engine.js`, `tests/engine.test.html`

**Interfaces:**
- Produces: `expandTrip(trip, pattern, stopsById) -> Array<{stop: string, min: number, estimated: boolean}>` (패턴 순서대로, 방문마다 1개). `displayDep(visit) -> {text: string}` → 인쇄된 시각이면 `"16:04"`, 추정이면 `"약 16:10"`이고 값은 `min-2`.

- [ ] **Step 1: 실패하는 테스트 작성**
  - `interp by distance`: 정류장 A(0,0) 10:00, B는 A에서 1km, C는 A에서 3km 지점 10:30 → B = 10:10, estimated true.
  - `printed kept`: 인쇄된 시각은 그대로이고 `estimated:false`.
  - `unlocated falls back to index`: 사이에 좌표 없는 정류장이 있으면 그 구간은 정류장 개수로 균등 분할한다.
  - `displayDep estimated`: `{min: 610, estimated: true}` → `"약 10:08"`.
- [ ] **Step 2: 실패 확인** — 테스트 페이지에서 FAIL.
- [ ] **Step 3: 구현** — 거리는 하버사인 공식으로 계산하고, 추정 시각은 반올림한 분으로 둔다.
- [ ] **Step 4: 통과 확인** — PASS.
- [ ] **Step 5: Commit** `feat(engine): expand trips with distance-based estimates`

### Task 5: 경로 찾기 (직행 + 1회 갈아타기)

**Files:**
- Modify: `src/engine.js`, `tests/engine.test.html`

**Interfaces:**
- Consumes: `expandTrip`.
- Produces: `buildIndex(timetables, stopsById) -> Index` (모든 운행을 펼쳐 둔 객체). `findJourneys(index, from, to, afterMin, opts={transferMin:5, limit:8}) -> Journey[]`. 반환 형식:
  `Journey = {legs: Leg[], dep: Visit, arr: Visit}`, `Leg = {route, pattern, from: Visit, to: Visit}`, `Visit = {stop, min, estimated}`. 정렬은 도착이 빠른 순, 같으면 출발이 늦은 순이다. 같은 첫 운행이면 가장 좋은 것 하나만 남긴다.

- [ ] **Step 1: 실패하는 테스트 작성** (작은 가짜 시간표 사용)
  - `direct`: A→C 운행 하나 → 다리 1개, 출발과 도착이 맞다.
  - `wrong direction`: C가 A보다 앞인 운행은 결과에 없다.
  - `loop route`: 패턴 [T, X, Y, T]에서 X→T 경로는 마지막 T 방문을 도착으로 쓰고, T→X는 첫 방문을 출발로 쓴다.
  - `transfer 5 min`: 1번 운행이 T에 10:00 도착하고 2번 운행이 T에서 10:05 출발하면 경로가 있다. 10:04 출발이면 없다.
  - `transfer only at printed`: T 도착 시각이 추정이면 갈아타기 경로가 없다.
  - `same stop`: from == to → 빈 배열.
  - `after filter`: afterMin보다 앞서 출발하는 경로는 없다(추정 출발은 `min-2` 기준으로 비교).
  - 실데이터 고정값: `남해공용터미널 → 상주`, afterMin 16:20 → 첫 결과가 `16:45 → 17:14 501`.
- [ ] **Step 2: 실패 확인**
- [ ] **Step 3: 구현** — 직행은 운행마다 from 방문 i와 to 방문 j(i<j)를 찾는다. 갈아타기는 첫 운행의 i 이후 인쇄된 방문 k를 환승 정류장으로 삼고, 그 정류장에서 `arr + transferMin` 이후 출발하는 다른 운행 중 to까지 가는 것을 찾는다. 운행 수가 수백 개라 이중 반복이면 충분하다.
- [ ] **Step 4: 통과 확인**
- [ ] **Step 5: Commit** `feat(engine): direct and one-transfer journeys`

### Task 6: 막차와 돌아오는 막차

**Files:**
- Modify: `src/engine.js`, `tests/engine.test.html`

**Interfaces:**
- Consumes: `findJourneys`.
- Produces: `lastJourneys(index, from, to) -> {overall: Journey|null, direct: Journey|null}`. `overall`은 갈아타기를 포함해 출발이 가장 늦은 경로이고, `direct`는 직행 중 출발이 가장 늦은 경로다. `firstJourney(index, from, to) -> Journey|null`은 내일 첫차 표시에 쓴다.

- [ ] **Step 1: 실패하는 테스트 작성**
  - 실데이터: `lastJourneys(남해공용터미널, 상주).direct.dep` = 20:20. `lastJourneys(상주, 남해공용터미널).direct` = 20:00 → 20:31.
  - `overall later than direct`: 가짜 데이터에서 갈아타기 막차가 더 늦으면 overall ≠ direct.
  - `after last bus`: `findJourneys(..., afterMin=toMin('21:30'))`이 빈 배열이고, `firstJourney`가 그날 첫 운행이다.
- [ ] **Step 2–4:** 실패 확인, 구현, 통과 확인.
- [ ] **Step 5: Commit** `feat(engine): last and first journeys`

### Task 7: 지도 화면과 한 파일 빌드

**Files:**
- Create: `src/index.html`, `src/app.js`, `scripts/build.py`, 생성물 `dist/namhae-bus.html`

**Interfaces:**
- Consumes: `NamhaeBus.engine` 전체, `window.NAMHAE_DATA = {timetables, stops}`(빌드 때 넣음).
- Produces: `python -I scripts/build.py` → `dist/namhae-bus.html`(외부 파일은 cdnjs의 Leaflet 1.9.4 CSS/JS만 씀).

- [ ] **Step 1: 화면 구현** — 설계 문서 7절 그림대로 만든다.
  - 지도에 패턴별 선(노선 색)과 `located` 정류장 마커를 그린다. 마커를 누르면 [출발로]/[도착으로] 버튼이 뜬다.
  - 출발/도착 검색 상자는 모든 정류장(located:false 포함)을 가나다순으로 보여 준다. ⇅ 버튼으로 둘을 바꾼다.
  - 출발 시각은 기본값이 "지금"(Asia/Seoul)이고 바꿀 수 있다.
  - 📍 버튼은 `navigator.geolocation`으로 가장 가까운 located 정류장을 출발로 정한다. API가 없거나 거부되면 버튼을 숨기거나 안내한다.
  - 결과 목록, ⚠ 오늘 마지막(`overall`; `direct`가 다르면 "직행 막차"도 한 줄 더), ↩ 돌아오는 막차(도착→출발, 같은 규칙), 남은 버스가 없을 때 안내와 내일 첫차, 하단 출처를 표시한다. 막차 줄의 출발이 추정이면 "약"과 "정류장에 일찍 나가세요"를 붙인다. 갈아타기 결과에는 환승 정류장과 기다리는 시간을 표시한다.
  - 타일을 불러오지 못하면(`tileerror` 다수) 배경 없이 선과 마커만 남긴다.
  - 폰 너비 375px에서 가로 스크롤이 없어야 하고, 다크 모드 색 토큰을 둔다.
- [ ] **Step 2: 빌드** — `python -I scripts/build.py`. 예상: `dist/namhae-bus.html`이 생성되고, 파일 안에 `/*DATA*/`가 남아 있지 않다.
- [ ] **Step 3: 수동 확인** (내장 브라우저, 375×812)
  - 터미널→상주, 16:20 → 첫 줄이 `16:45 → 17:14 501번`이다.
  - 막차 `20:20`, 돌아오는 막차 `상주 20:00 → 20:31`이다.
  - 상주→단항 같은 노선 간 경로에 갈아타기 줄이 나온다.
  - 21:30으로 바꾸면 "오늘 남은 버스 없음"과 내일 첫차가 나온다.
  - 같은 정류장을 고르면 안내가 나온다.
  - located:false 정류장도 검색으로 고를 수 있다.
  - 콘솔 오류가 없다.
- [ ] **Step 4: Commit** `feat: map UI and single-file build`

### Task 8: Artifact로 올리기

- [ ] **Step 1:** `artifact-design` 스킬을 읽고 `<title>`, 색 토큰, 다크 모드를 확인한다. 위치 기능 때문에 `artifact-capabilities` 스킬도 읽고, 필요하면 위치 권한을 선언한다.
- [ ] **Step 2:** `dist/namhae-bus.html`을 비공개 Artifact로 올린다(icon: `map`).
- [ ] **Step 3:** 올린 페이지를 열어 Task 7 Step 3의 확인 항목 중 첫 두 개와 지도 타일, 📍 버튼을 다시 확인한다. 타일이나 위치가 막히면 설계에 정한 대체 동작이 나오는지 확인한다.
- [ ] **Step 4: Commit** `chore: publish artifact`
