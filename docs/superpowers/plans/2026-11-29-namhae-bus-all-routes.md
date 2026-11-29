# 남해 버스 지도: 전체 노선·두 페이지·공개 주소 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 남해군 군내버스 시간표 이미지 8장의 노선을 모두 넣고, 화면을 [지금 버스]·[전체 시간표] 두 페이지와 글자 크기 설정으로 나눈 뒤, GitHub Pages 공개 주소로 자동 배포한다.

**Architecture:** 데이터(`data/timetables.json`, `data/stops.json`)와 순수 JS 엔진(`src/engine.js`)은 지금 구조를 그대로 넓힌다. 화면(`src/app.js`, `src/index.html`)은 한 파일 안에서 주소 해시(`#now`, `#timetable`)로 페이지를 바꾼다. `scripts/build.py`가 지금의 조각(`dist/namhae-bus.html`)과 Pages용 완전한 문서(`site/index.html`)를 함께 만들고, GitHub Actions가 `main`에서 배포한다.

**Tech Stack:** 빌드 도구 없는 HTML/CSS/JS, Leaflet 1.9.4(cdnjs), Python 3 표준 라이브러리, 헤드리스 Chrome 테스트, GitHub Actions + GitHub Pages

**Spec:** `docs/superpowers/specs/2026-11-29-namhae-bus-all-routes-design.md` (이전 설계 `docs/2026-11-29-namhae-bus-map-design.md`의 규칙도 그대로 유효하다)

## Global Constraints

- 데이터 형식은 바꾸지 않는다: `patterns: {id: {route, line, color, stops}}`, `trips: [{pattern, times}]`(`times`는 정류장과 1:1, `"HH:MM"` 또는 `null`), `meta: {sources, contact, notes}`.
- 새 노선 이름(정확히): `설천선`, `남면선`, `서면선`, `고현선`, `은점·미조선`(가운뎃점 U+00B7). 기존 패턴의 `line`(`상주·미조선`, `창선선`)은 그대로 둔다.
- `meta.sources`는 군청 페이지 순서로 8개다(노선 · revision · 파일): 설천선 `2025.12.22` `bus_time_img001_20251222.jpg` · 남면선 `2025.10` `bus_time_img002_202510.jpg` · 서면선 `2025.10` `bus_time_img003_202510.jpg` · 고현선 `2025.10` `bus_time_img004_202510.jpg` · 상주·미조선 `2025.12` `bus_time_img005_202512.jpg` · 은점·미조선 `2025.10` `bus_time_img006_202510.jpg` · 창선선-1 `2026.08` `bus_time_img007_202608.jpg` · 창선선-2 `2025.10` `bus_time_img008_202510.jpg`. url은 `https://www.namhae.go.kr/tour/_res/tour/img/sub/<파일>`.
- 노선 번호는 이미지에 인쇄된 그대로 쓴다(앞자리 0 포함 `030`·`050`·`060`, 하이픈 번호 `201-1`·`201-2`). 패턴 id는 `<번호>-<out|in|loop>[-HHMM]`이고, id를 쪼개 읽는 코드를 만들지 않는다(번호는 `route` 필드에서 읽는다).
- 원본 이미지는 `source-images/`, 정류장 CSV는 `stops_download/station20261109.csv`에 있다(둘 다 커밋 금지). 설천선 이미지(7016×9922)는 `bash scripts/crop_image.sh <이미지> <x> <y> <w> <h> <배율> <out.png>`로 잘라 원본 해상도 이상으로 읽는다.
- 빈칸 규칙: 그 번호 노선도에 정류장이 있으면 `null`(추정), 없으면 패턴에 넣지 않는다. 화살표(←, →)가 붙은 칸의 시각은 노선도 순서에 맞는 정류장에 넣는다. 각 운행의 인쇄 시각은 정류장 순서대로 늘어나야 한다(기존 테스트).
- 한 차의 운행이 표 두 줄에 걸치면(예: "터미널행" 줄과 "터미널발" 줄) 운행 하나로 합친다. 같은 운행이 두 이미지에 나오면(같은 번호, 같은 정류장에 같은 인쇄 시각) 하나로 합쳐 인쇄 시각을 모두 담는다. 두 이미지의 시각이 다르면 그 번호의 노선도가 있는 이미지 쪽 시각을 쓰고 `meta.notes`에 남긴다.
- 정류장 이름: 같은 장소면 `data/stops.json`의 기존 이름을 쓴다(예: `남해공용터미널`, `남해전통시장`, `사거리`, `효자문삼거리`, `유배문학관`, `이동`, `지족`). 같은 이름의 다른 장소는 `이름(면)`으로 적고 `data/stop-names.json`에서 CSV 이름으로 대응시킨다(설계 6절의 판단 기준).
- 좌표는 `python -I scripts/build_stops.py stops_download/station20261109.csv`로만 만든다.
- 갈아타기 규칙은 바꾸지 않는다: 1회, 두 버스 모두 인쇄 시각이 있는 정류장, 최소 5분.
- 남은 시간 문구(정확히): `곧 출발`, `12분 남음`, `약 12분 남음`, `1시간 남음`, `1시간 5분 남음`, `16:00 기준 12분`, `16:00 기준 약 12분`, `16:00 기준 곧 출발`.
- 거리 문구(정확히): 1 km 미만은 10 m 단위 반올림(최소 10 m) `약 150m`, 1 km 이상 10 km 미만은 `약 1.2km`, 10 km 이상은 `약 12km`. 1 km를 넘으면 경고 문구를 붙인다.
- 글자 크기: 저장 키 `namhae-bus.fontSize`, 값 `normal`(17px)·`large`(20px)·`larger`(24px)·`largest`(28px), 기본 `normal`. 루트 글자 크기만 바꾸고 나머지 크기는 `rem`/`em`으로 따라가게 한다. 저장소를 쓸 수 없으면 그 방문 동안만 적용한다.
- 페이지 주소: `#now`(기본), `#timetable`. 설정은 대화상자이며 주소를 바꾸지 않는다.
- 카카오맵 길 찾기 링크: `https://map.kakao.com/link/to/<encodeURIComponent(이름)>,<위도>,<경도>`, 새 탭(`target="_blank" rel="noopener"`).
- 누르는 곳은 높이 48px 이상, 글자와 배경의 명암 대비는 WCAG AA 이상, 라이트·다크 모두.
- 외부 라이브러리는 지금처럼 Leaflet 1.9.4(cdnjs)만 쓴다. Python은 표준 라이브러리만 쓴다.
- 실행 환경: 구현 환경(Codex)에는 인터넷, GitHub 로그인, Chrome이 없을 수 있다. 브라우저 테스트(`bash scripts/run_js_tests.sh`, `bash scripts/run_ui_tests.sh`, `bash scripts/run_pair_check.sh`)와 GitHub 작업(Pages 설정, PR)은 컨트롤러(Claude)가 실행한다. Python은 `python -I`로 실행한다.
- 테스트 명령: Python `python -I -m unittest discover -s tests -p "test_*.py"`(끝에 `OK`), 엔진 `bash scripts/run_js_tests.sh`(출력 `PASS <개수>`).

## Review Focus

1. **두 이미지에 같은 버스가 나오는 경우**: 서면선 표의 406·407번(남면선 소속)과 은점·미조선 표의 700번(지족에서 창선선 802·805번으로 이어지는 같은 차). 같은 버스가 결과에 두 번 나오면 안 된다. → Task 1 `test_no_shared_printed_times`, Task 3의 406·407 개수 테스트.
2. **순환선과 화살표 칸**: 030·050·060·101·102·201-1·201-2·407 등. 터미널이 처음과 끝에 두 번 나오는 패턴에서 출발은 앞 방문, 도착은 뒤 방문으로 잡혀야 한다. → Task 3 엔진 테스트 `loop 101 terminal to 서상`.
3. **오늘 버스가 끝난 뒤(예: 22:30)**: [지금 버스]가 빈 화면이 아니라 "오늘 남은 버스가 없어요"와 내일 첫차를 보여 준다(지금 앱의 `tomorrow-first` 동작 유지). → Task 8 `ui: after last bus`.
4. **가장 큰 글자로 좁은 폰에서 볼 때**: 28px, 폭 360px에서 긴 정류장 이름과 "1시간 5분 남음"이 줄바꿈되고 가로 스크롤이 생기지 않아야 한다. → Task 7 `ui: no horizontal scroll at largest`.
5. **내 위치가 남해 밖이거나 권한이 거부될 때**: 1 km 넘게 떨어진 정류장을 아무 안내 없이 출발로 정하지 않고, 거부되면 이름 검색으로 안내한다. → Task 6 `nearestStop far point`, Task 8 `ui: far location warns`.

---

### Task 1: 데이터 점검 테스트 보강과 좌표 재생성 확인

**Files:**
- Modify: `tests/test_data.py`
- Modify: `scripts/build_stops.py`
- Modify: `tests/test_build_stops.py`
- Modify: `.gitignore` (`site/` 추가)

**Interfaces:**
- Produces: `far_candidate_names(candidates: dict[str, list[_Candidate]], threshold_m: float = 1000) -> list[str]` (`scripts/build_stops.py`): 후보 무리 중 서로 `threshold_m`보다 멀리 떨어진 쌍이 있는 이름을 정렬해 돌려준다. `main()`은 "같은 이름 후보가 1 km 넘게 떨어진 이름:" 아래에 이 목록을 출력한다(데이터 작업 때 검토용).

- [ ] **Step 1: 테스트 작성** — `PATTERN_ID_RE`를 `^(\d{3}(?:-\d)?)-(out|in|loop)(?:-(\d{4}))?$`로 바꾸고 다음을 추가한다.

```python
MAX_NEIGHBOR_KM = 8.0  # 지금 데이터의 최댓값 6.84 km(194번 수산→단항마을)에 여유를 둔 값

def km(a, b):  # 하버사인, 지구 반지름 6371 km
    ...

    def test_consecutive_located_stops_are_close(self):
        stops = json.loads((ROOT / "data" / "stops.json").read_text(encoding="utf-8"))
        by_alias = {alias: stop for stop in stops for alias in stop["aliases"]}
        for pid, pattern in self.patterns.items():
            previous = None
            for name in pattern["stops"]:
                stop = by_alias[name]
                if not stop["located"]:
                    continue
                if previous is not None and previous is not stop:
                    with self.subTest(pattern=pid, a=previous["id"], b=stop["id"]):
                        self.assertLessEqual(km(previous, stop), MAX_NEIGHBOR_KM)
                previous = stop

    def test_no_shared_printed_times(self):
        # 번호가 같은 서로 다른 두 운행이 같은 정류장에 같은 인쇄 시각을 가지면 같은 차가 두 번 들어간 것이다.
        seen = {}
        for i, trip in enumerate(self.trips):
            pattern = self.patterns[trip["pattern"]]
            for name, t in zip(pattern["stops"], trip["times"]):
                if t is None:
                    continue
                key = (pattern["route"], name, t)
                with self.subTest(key=key):
                    self.assertIn(seen.setdefault(key, i), (i,))
```

`tests/test_build_stops.py`에 추가:

```python
    def test_far_candidate_names(self):
        a = _Candidate((34.7000, 127.9000), True)
        b = _Candidate((34.7005, 127.9005), True)   # a에서 약 70 m
        c = _Candidate((34.8000, 127.9000), True)   # a에서 약 11 km
        self.assertEqual(far_candidate_names({"가": [a, b], "나": [a, c]}), ["나"])
```

- [ ] **Step 2: 실행** — `python -I -m unittest discover -s tests -p "test_*.py"`. 예상: `test_far_candidate_names`만 실패(`far_candidate_names` 없음). 데이터 테스트 2개는 지금 데이터로 통과한다(겹치는 인쇄 시각 0건, 최대 간격 6.84 km를 미리 확인했다).
- [ ] **Step 3: 구현** — `far_candidate_names`와 `main()` 출력, `.gitignore`의 `site/`.
- [ ] **Step 4: 실행** — 위 명령, 예상 `OK`. 이어서 `python -I scripts/build_stops.py stops_download/station20261109.csv`를 실행하고 `git diff --exit-code data/stops.json`이 차이 없음(다시 받은 CSV로 같은 결과)을 확인한다.
- [ ] **Step 5: 커밋** — `test: guard neighbor distances and duplicate trips; list far stop candidates`

### Task 2: 남면선 데이터

**Files:**
- Modify: `data/timetables.json`, `data/stop-names.json`, `data/stops.json`(재생성), `tests/test_data.py`
- Source: `source-images/bus_time_img002_202510.jpg`(1768×2500)

**Interfaces:**
- Consumes: Task 1의 테스트.
- Produces: `line: "남면선"` 패턴(번호 060·401·402·403·404·405·406·407·408)과 운행. Task 3이 406·407 운행을 서면선 표와 합칠 때 이 운행을 쓴다.

이미지 구성: 위쪽에 번호별 노선도 띠 9개, 아래에 `기점발`(터미널→다랭이) 18줄과 `종점발`(다랭이→터미널) 18줄이다. 060·407은 순환선이고("※ 060, 407은 순환선"), "터미널행" 줄과 "터미널발" 줄이 운행 하나다. 표의 `다랭이`는 노선도의 `가천다랭이`, `종점발` 머리글의 `홍덕(남면)`은 같은 이름 다른 장소 판단 대상이다. 문의처는 남흥여객 055-863-3506으로 기존과 같다.

- [ ] **Step 1: 테스트 작성** — `tests/test_data.py`에 노선별 고정값 테스트를 만든다. 고정값은 컨트롤러가 이미지에서 따로 읽은 값이며, 운행의 첫 인쇄 시각과 마지막 인쇄 시각이다(정류장 이름에 기대지 않는다).

```python
LINE_PINS = {
    "남면선": [("408", "06:20", "06:56"), ("402", "20:15", "21:05"), ("406", "06:50", "07:43"),
              ("408", "20:40", "21:10"), ("060", "06:45", "07:21"), ("407", "19:05", "20:01")],
}

def printed_span(trip):
    printed = [t for t in trip["times"] if t is not None]
    return printed[0], printed[-1]

    def test_line_pins(self):
        for line, pins in LINE_PINS.items():
            for route, first, last in pins:
                with self.subTest(line=line, route=route, first=first):
                    found = [t for t in self.trips
                             if self.patterns[t["pattern"]]["line"] == line
                             and self.patterns[t["pattern"]]["route"] == route
                             and printed_span(t) == (first, last)]
                    self.assertEqual(len(found), 1)
```

`EXPECTED_ROUTES`에 `060`, `401`~`408`을 더하고, 노선 집합 테스트에 `남면선`, 출처 테스트의 기대 목록에 `("남면선", "2025.10")`을 페이지 순서 자리에 넣는다.
- [ ] **Step 2: 실행** — Python 테스트, 예상: 새 고정값·노선·출처 테스트 실패.
- [ ] **Step 3: 옮겨 적기** — 노선도 띠에서 번호·방향별 패턴을, 표에서 운행을 옮긴다. `meta.sources`에 남면선을 넣고, 애매한 칸은 `meta.notes`에 적는다. 새 이름은 CSV 이름과 비교해 `data/stop-names.json`에 대응을 더하고 `build_stops.py`를 실행한다. 출력의 "위치 미확인"과 "1 km 넘게 떨어진 이름"을 하나씩 확인해 보고서에 적는다.
- [ ] **Step 4: 실행** — Python 테스트 `OK`. 컨트롤러가 `bash scripts/run_js_tests.sh`를 실행해 `PASS`를 확인한다.
- [ ] **Step 5: 커밋** — `data: transcribe 남면선 timetable`

### Task 3: 서면선·고현선 데이터

**Files:** Task 2와 같음. Source: `bus_time_img003_202510.jpg`(서면선), `bus_time_img004_202510.jpg`(고현선), 각 1768×2500. 엔진 테스트: `tests/engine.test.html`.

**Interfaces:**
- Consumes: Task 2의 남면선 406·407 운행.
- Produces: `line: "서면선"`(101·102), `line: "고현선"`(050·201-1·201-2·202·203·204) 패턴과 운행.

서면선: 노선도 띠는 101, 101(12:35, 연죽 경유 변형), 102(반대 방향)이고 셋 다 터미널로 돌아오는 순환이다("남면 외 전 노선 순환선"). 표는 `서면방면` 8줄, `대곡방면` 7줄이다. 표의 407(19:05 남면행)과 406(남면발 서상 07:21)은 남면선 운행과 같은 차이므로 새 운행을 만들지 말고 남면선 운행에 인쇄 시각을 더한다. 406의 터미널 도착은 남면선 표 07:43, 서면선 표 07:40으로 다르다. 남면선(번호의 노선도가 있는 이미지) 값을 쓰고 `meta.notes`에 적는다.

고현선: 노선도 띠는 050, 201-1, 201-2(순환), 202(터미널↔회룡), 203·204(터미널↔남치)다. 표는 `순환선` 3줄(201-2는 ← 방향), `기점발` 6줄, `종점발` 6줄이다. 표의 번호 글자색은 노선도 색과 맞지 않으므로 번호와 정류장으로 패턴을 정한다.

- [ ] **Step 1: 테스트 작성** — `LINE_PINS`에 추가:

```python
    "서면선": [("101", "06:40", "07:37"), ("101", "20:00", "20:44"),
              ("102", "08:10", "08:55"), ("102", "18:25", "19:10")],
    "고현선": [("201-2", "07:10", "07:42"), ("201-1", "17:00", "17:32"), ("050", "18:30", "19:03"),
              ("203", "07:05", "07:25"), ("204", "19:05", "19:25"),
              ("203", "07:30", "07:50"), ("204", "19:30", "19:49")],
```

합치기 테스트:

```python
    def test_cross_image_trips_merged(self):
        def trips_with(route, stop, time):
            return [t for t in self.trips if self.patterns[t["pattern"]]["route"] == route
                    and time_at(t, self.patterns[t["pattern"]], stop) == time]
        self.assertEqual(len(trips_with("407", "남해공용터미널", "19:05")), 1)
        self.assertEqual(len(trips_with("406", "남해공용터미널", "07:43")), 1)
        self.assertEqual(len(trips_with("406", "남해공용터미널", "07:40")), 0)
```

`EXPECTED_ROUTES`, 노선 집합, 출처 목록을 갱신한다. `tests/engine.test.html`에 실제 데이터 테스트를 추가한다(Review Focus 2):

```js
  test('loop 101 terminal to 서상', function () {
    var index = E.buildIndex(window.NAMHAE_DATA.timetables, window.NAMHAE_DATA.stops);
    var j = E.findJourneys(index, '남해공용터미널', '서상', E.toMin('06:40'), { maxTransfers: 0 })[0];
    eq([j.legs[0].route, E.displayDep(j.dep).text, E.fmt(j.arr.min)], ['101', '06:40', '06:52']);
  });
```
- [ ] **Step 2: 실행** — 예상: 새 테스트 실패.
- [ ] **Step 3: 옮겨 적기** — Task 2 Step 3과 같은 방법.
- [ ] **Step 4: 실행** — Python `OK`, 컨트롤러가 엔진 테스트 `PASS` 확인.
- [ ] **Step 5: 커밋** — `data: transcribe 서면선 and 고현선 timetables`

### Task 4: 은점·미조선 데이터

**Files:** Task 2와 같음. Source: `bus_time_img006_202510.jpg`(1768×2500).

**Interfaces:**
- Produces: `line: "은점·미조선"` 패턴(030·601·602·603·700)과 운행.

이미지 구성: 위쪽 지도 옆에 `기점발` 22줄(터미널→미조·설리), `종점발` 23줄, 아래쪽에 노선도 띠 030, 601(13:55 변형 포함), 601(11:20), 602, 603, 700이 있다. 030은 표에서 ← 표시가 붙은 칸(양화금, 지족)의 순서가 열 순서와 다르므로 노선도 순서를 따른다. 700은 "창선행 (802)", "창선발 (802)/(805)"로 표시되며 지족에서 창선선 802·805번으로 이어지는 같은 차다. 700 패턴은 이 이미지의 노선도 띠(터미널~삼동면사무소)만 담고, 창선선 운행은 새로 만들지 않는다. "700번은 지족에서 802·805번으로 이어집니다"를 `meta.notes`에 남긴다(패턴 단위 노트).

- [ ] **Step 1: 테스트 작성** — `LINE_PINS`에 추가:

```python
    "은점·미조선": [("602", "06:35", "07:39"), ("601", "20:10", "21:00"), ("602", "06:20", "07:34"),
                  ("601", "19:00", "19:51"), ("700", "05:10", "05:32"), ("700", "12:47", "13:11")],
```

`EXPECTED_ROUTES`, 노선 집합, 출처 목록을 갱신한다.
- [ ] **Step 2: 실행** — 예상: 새 테스트 실패.
- [ ] **Step 3: 옮겨 적기** — Task 2 Step 3과 같은 방법.
- [ ] **Step 4: 실행** — Python `OK`, 컨트롤러가 엔진 테스트 `PASS` 확인.
- [ ] **Step 5: 커밋** — `data: transcribe 은점·미조선 timetable`

### Task 5: 설천선 데이터

**Files:** Task 2와 같음. Source: `bus_time_img001_20251222.jpg`(7016×9922).

**Interfaces:**
- Produces: `line: "설천선"` 패턴(301·302·303·304·305·306)과 운행.

이미지 구성: 노선도 띠 301~305, `기점발` 14줄, `종점발` 14줄이다. 306은 별도 띠가 없고 302 띠의 표시("동흥 306 차량", 끝의 "감암 306 차량")로 경로가 정해진다. "※ 감암은 도착 즉시 회차하여 노량에서 대기 후 출발"을 `meta.notes`에 남긴다. 이미지가 커서 `crop_image.sh`로 표를 몇 조각으로 나눠 배율 1 이상에서 읽는다.

- [ ] **Step 1: 테스트 작성** — `LINE_PINS`에 추가:

```python
    "설천선": [("304", "06:10", "06:35"), ("302", "20:00", "20:31"), ("304", "06:40", "07:04"),
              ("302", "20:40", "21:12"), ("306", "11:00", "11:41"), ("306", "11:41", "12:24")],
```

`EXPECTED_ROUTES`, 노선 집합을 갱신하고, 출처 테스트의 기대 목록을 Global Constraints의 8개 전체로 맞춘다.
- [ ] **Step 2: 실행** — 예상: 새 테스트 실패.
- [ ] **Step 3: 옮겨 적기** — Task 2 Step 3과 같은 방법.
- [ ] **Step 4: 실행** — Python `OK`, 컨트롤러가 엔진 테스트 `PASS` 확인.
- [ ] **Step 5: 커밋** — `data: transcribe 설천선 timetable`

### Task 6: 엔진 — 남은 시간, 하루 경로, 가까운 정류장

**Files:**
- Modify: `src/engine.js`, `src/app.js`(`uniqueJourneys`가 엔진 함수를 쓰게), `tests/engine.test.html`

**Interfaces:**
- Produces (`window.NamhaeBus.engine`):
  - `buildIndex(...)` 결과에 `visitTrips: Map<visit, trip>`를 더한다(앱의 같은 이름 Map은 이것으로 바꾼다).
  - `pruneJourneys(index, journeys) -> journey[]`: 지금 `app.js`의 `uniqueJourneys` 본문에서 `.slice(0, 8)`만 뺀 것. 정렬도 같다. 앱의 `uniqueJourneys(js)`는 `engine.pruneJourneys(index, js).slice(0, 8)`이 된다.
  - `dayJourneys(index, from, to) -> journey[]`: `pruneJourneys(index, findJourneys(index, from, to, 0, { limit: Infinity }))`를 `displayDep(dep).min` 오름차순, 같으면 `arr.min` 오름차순으로 다시 정렬한다.
  - `waitMinutes(visit, baseMin) -> number | null`: `displayDep(visit).min - baseMin`, 음수면 `null`.
  - `formatWait(minutes, estimated, baseMin, baseIsNow) -> string`: Global Constraints의 문구.
  - `formatDistance(km) -> string`: Global Constraints의 문구.
  - `nearestStop(stops, point) -> { stop, km } | null`: 위치가 확인된 정류장 중 가장 가까운 곳, 없으면 `null`.
  - `kakaoDirectionsUrl(stop) -> string`

- [ ] **Step 1: 테스트 작성** (`tests/engine.test.html`)

```js
  test('waitMinutes uses displayed departure', function () {
    eq(E.waitMinutes({ min: 1005, estimated: false }, 993), 12);
    eq(E.waitMinutes({ min: 1005, estimated: true }, 993), 10);
    eq(E.waitMinutes({ min: 990, estimated: false }, 993), null);
  });
  test('formatWait now', function () {
    eq(E.formatWait(12, false, 993, true), '12분 남음');
    eq(E.formatWait(12, true, 993, true), '약 12분 남음');
    eq(E.formatWait(0, false, 993, true), '곧 출발');
    eq(E.formatWait(60, false, 993, true), '1시간 남음');
    eq(E.formatWait(65, false, 993, true), '1시간 5분 남음');
  });
  test('formatWait chosen time', function () {
    eq(E.formatWait(12, false, 960, false), '16:00 기준 12분');
    eq(E.formatWait(12, true, 960, false), '16:00 기준 약 12분');
    eq(E.formatWait(0, false, 960, false), '16:00 기준 곧 출발');
  });
  test('formatDistance', function () {
    eq(E.formatDistance(0.153), '약 150m');
    eq(E.formatDistance(0.004), '약 10m');
    eq(E.formatDistance(1.234), '약 1.2km');
    eq(E.formatDistance(12.04), '약 12km');
  });
  test('nearestStop', function () {
    var stops = distanceStops().concat([{ id: 'X', aliases: ['X'], lat: null, lng: null, located: false }]);
    var near = E.nearestStop(stops, { lat: 34.0 + 0.4 / 111.195, lng: 128.0 });
    eq([near.stop.id, Math.round(near.km * 10) / 10], ['A', 0.4]);
    eq(E.nearestStop([], { lat: 34, lng: 128 }), null);
  });
  test('nearestStop far point', function () {
    var far = E.nearestStop(distanceStops(), { lat: 37.5665, lng: 126.978 });  // 서울
    eq([far.stop.id, far.km > 1], ['C', true]);
  });
  test('kakaoDirectionsUrl', function () {
    eq(E.kakaoDirectionsUrl({ name: '상주', lat: 34.7205, lng: 127.981 }),
       'https://map.kakao.com/link/to/%EC%83%81%EC%A3%BC,34.7205,127.981');
  });
  test('dayJourneys real data', function () {
    var index = E.buildIndex(window.NAMHAE_DATA.timetables, window.NAMHAE_DATA.stops);
    var list = E.dayJourneys(index, '남해공용터미널', '상주');
    var deps = list.map(function (j) { return E.displayDep(j.dep).min; });
    eq(deps.slice().sort(function (a, b) { return a - b; }), deps);
    eq(list.some(function (j) { return E.displayDep(j.dep).text === '15:35' && E.fmt(j.arr.min) === '16:04'; }), true);
  });
```

- [ ] **Step 2: 실행** — 컨트롤러가 `bash scripts/run_js_tests.sh` 실행, 예상: 새 테스트 실패.
- [ ] **Step 3: 구현** — 위 함수들. 앱은 `uniqueJourneys`와 `visitTrips`만 엔진 것으로 바꾸고 화면 동작은 그대로 둔다.
- [ ] **Step 4: 실행** — 엔진 테스트 `PASS`, Python `OK`.
- [ ] **Step 5: 커밋** — `feat(engine): wait text, all-day journeys, nearest stop helpers`

### Task 7: 화면 뼈대 — 공통 영역, 두 페이지, 글자 크기 설정

**Files:**
- Modify: `src/index.html`, `src/app.js`, `scripts/build.py`
- Create: `tests/ui.checks.js`, `scripts/run_ui_tests.sh`
- Modify: `tests/test_build.py`

**Interfaces:**
- Produces:
  - `build_site(repo_root, out_path) -> str` (`scripts/build.py`): 조각을 완전한 문서로 감싼다. `<!doctype html><html lang="ko"><head>`에 `<meta charset="utf-8">`, viewport(`width=device-width,initial-scale=1,viewport-fit=cover`), 조각 맨 앞의 `<title>`을 옮겨 넣고 본문에는 남기지 않는다. `__main__`은 `site/index.html`도 만든다. Task 10이 배포에 쓴다.
  - `build_ui_test(repo_root, out_path) -> str`: `build_site` 결과의 `</body>` 앞에 `tests/ui.checks.js`를 넣은 `build/ui-test.html`.
  - `window.NamhaeBus.app`(테스트용 훅): `showPage(name)`, `applyFontSize(value)`, `setClock(fn)`(`fn() -> "HH:MM"`, 기본은 서울 시각), `refresh()`.
  - `scripts/run_ui_tests.sh`: 헤드리스 Chrome으로 `build/ui-test.html`을 폭 360px 창에서 열고 `#ui-result`의 `PASS <개수>` 또는 `FAIL <이름>: <내용>`을 출력한다(`run_js_tests.sh`와 같은 방식, `CHROME` 환경 변수 지원).

화면 구성(설계 5절·8절): 맨 위 공통 영역에 큰 [📍 내 위치에서 출발] 버튼, 출발·도착 입력, ⇅, 출발 시각. 그 아래 탭 [지금 버스] [전체 시간표](각각 `#now`, `#timetable` 섹션, 고른 정류장은 함께 쓴다). 오른쪽 위 ⚙ 버튼은 설정 대화상자(`<dialog>`)를 열고, 글자 크기 라디오 4개와 미리 보기 문장 "12분 남음 · 16:45 출발"을 보여 준다.

- [ ] **Step 1: 테스트 작성** — `tests/ui.checks.js`에 다음 검사를 만든다(각 검사는 실패하면 이름과 내용을 남긴다).
  - `ui: default page is now`: 해시가 없을 때 `#now` 섹션만 보이고 `#timetable` 섹션은 `hidden`.
  - `ui: hash opens timetable`: `location.hash = '#timetable'` 뒤 `hashchange`가 처리되면 `#timetable`만 보인다.
  - `ui: font size saved and applied`: `applyFontSize('largest')` 뒤 `document.documentElement.dataset.fontSize === 'largest'`, 루트 계산 글자 크기 `28px`, `localStorage.getItem('namhae-bus.fontSize') === 'largest'`.
  - `ui: no horizontal scroll at largest`: 위 상태, 출발 `남해공용터미널`, 도착 `상주`에서 두 페이지 모두 `document.documentElement.scrollWidth <= window.innerWidth`.
  - `ui: tap targets`: 공통 영역과 탭의 버튼 높이가 모두 48px 이상.

  `tests/test_build.py`에 `test_site_is_full_document`: `build_site` 결과가 `<!doctype html>`로 시작하고, `<html lang="ko">`, `<head>` 안의 `<title>` 정확히 1개, viewport meta가 있고, 본문에 `<title>`이 없다.
- [ ] **Step 2: 실행** — Python 테스트 실패 확인. 컨트롤러가 `bash scripts/run_ui_tests.sh` 실패 확인.
- [ ] **Step 3: 구현** — 공통 영역, 탭, 설정 대화상자, 글자 크기 저장(저장소 접근은 try/catch), `rem` 기반 크기, 테스트 훅, `build_site`, `build_ui_test`, `run_ui_tests.sh`.
- [ ] **Step 4: 실행** — Python `OK`, 엔진 `PASS`, UI `PASS`.
- [ ] **Step 5: 커밋** — `feat(ui): two pages, settings with font size, full-page build`

### Task 8: [지금 버스] 페이지

**Files:** Modify `src/app.js`, `src/index.html`, `tests/ui.checks.js`

**Interfaces:**
- Consumes: Task 6의 `waitMinutes`, `formatWait`, `formatDistance`, `nearestStop`, `kakaoDirectionsUrl`. Task 7의 훅.
- Produces: `window.NamhaeBus.app.useLocation(point)` — 위치 결과(`{lat, lng}`)를 받은 것처럼 처리한다. [📍] 버튼의 성공 처리도 이 함수를 부른다(테스트가 같은 경로를 쓴다).

동작(설계 5절): 결과 줄마다 남은 시간을 가장 크게 쓰고 그 옆에 `출발 → 도착`, 버스 번호, 갈아타기 정보를 둔다. "지금" 상태면 30초마다 시각을 확인해 분이 바뀌면 다시 그리고, 떠난 버스는 빠진다. 남은 버스가 없으면 지금처럼 "오늘 남은 버스가 없어요"와 내일 첫차를 보여 준다. 지도는 이 페이지에 있고 출발 정류장을 크게, 도착을 다른 색으로 표시한다. 위치 권한은 [📍]를 눌렀을 때만 묻는다(페이지를 열 때 묻지 않는다). [📍]를 누르면 `nearestStop`으로 출발을 고르고 내 위치 점과 "내 위치에서 약 150m"를 보여 주며, 1 km가 넘으면 "가까운 정류장이 멀어요. 정류장을 직접 골라 주세요"를 붙인다. 위치를 쓸 수 없거나 거부되면 지금처럼 이름으로 고르라고 안내한다. 출발 정류장 아래에 [카카오맵으로 길 찾기] 링크를 둔다. 오늘 막차와 돌아오는 막차는 이 페이지 아래에 둔다. 배경 지도가 없을 때 쓰는 지명 목록에 설천·남면·서면·고현·은점 쪽 지명을 더한다.

- [ ] **Step 1: 테스트 작성** — `tests/ui.checks.js`:
  - `ui: wait text first`: 시계 `16:33`, `남해공용터미널`→`상주`에서 첫 결과 줄의 첫 글자 영역이 `/^(약 )?\d+분 남음$|^(약 )?\d+시간( \d+분)? 남음$|^곧 출발$/`에 맞는다.
  - `ui: departed bus removed`: 시계를 첫 결과의 출발 시각 다음 분으로 바꾸고 `refresh()` 하면 그 줄이 사라진다.
  - `ui: after last bus`: 시계 `22:30`에서 "오늘 남은 버스가 없어요"와 `#tomorrow-first`가 보인다.
  - `ui: far location warns`: `useLocation({ lat: 37.5665, lng: 126.978 })`(서울) 뒤 경고 문구가 보이고, 가까운 위치(`상주` 정류장 좌표)에서는 보이지 않는다.
  - `ui: kakao link`: 출발 `상주`일 때 링크 `href`가 `kakaoDirectionsUrl(상주 정류장)`과 같고 `target="_blank"`.
- [ ] **Step 2: 실행** — 컨트롤러가 UI 테스트 실패 확인.
- [ ] **Step 3: 구현**
- [ ] **Step 4: 실행** — Python `OK`, 엔진 `PASS`, UI `PASS`.
- [ ] **Step 5: 커밋** — `feat(ui): now page with wait times, location distance, Kakao link`

### Task 9: [전체 시간표] 페이지

**Files:** Modify `src/app.js`, `src/index.html`, `tests/ui.checks.js`

**Interfaces:**
- Consumes: Task 6의 `dayJourneys`, 앱의 `renderJourney`(번호·갈아타기 문구 재사용).

동작(설계 5절): `dayJourneys`의 모든 경로를 출발 시각 순으로 한 줄씩 보여 준다(출발 → 도착, 번호, 걸리는 시간, 갈아타기면 "지족에서 갈아타기"처럼). 기준 시각(출발 시각 입력값)보다 이른 출발은 `past` 클래스로 흐리게, 이후 첫 줄에는 "▶다음" 표시를 붙이고 페이지를 열 때 그 줄이 보이도록 스크롤한다. 모두 지났으면 "다음" 표시 없이 맨 위에 "오늘 남은 버스가 없어요"를 쓴다. 추정 시각에는 "약"을 붙인다.

- [ ] **Step 1: 테스트 작성** — `tests/ui.checks.js`:
  - `ui: timetable lists whole day`: 시계 `12:00`, `남해공용터미널`→`가천다랭이`에서 줄 수가 `dayJourneys` 결과 수와 같고, `06:20 → 06:56` 줄(408번)이 있다.
  - `ui: past rows dimmed and next marked`: 같은 조건에서 `past` 줄은 모두 `12:00` 이전 출발이고, "▶다음" 표시는 정확히 한 줄, 그 줄은 `past`가 아닌 첫 줄이다.
  - `ui: transfer rows labelled`: 같은 노선에 없는 두 정류장(예: `가천다랭이`→`상주`)에서 줄마다 갈아타기 정류장 이름이 들어간다.
- [ ] **Step 2: 실행** — 컨트롤러가 UI 테스트 실패 확인.
- [ ] **Step 3: 구현**
- [ ] **Step 4: 실행** — Python `OK`, 엔진 `PASS`, UI `PASS`.
- [ ] **Step 5: 커밋** — `feat(ui): all-day timetable page`

### Task 10: Pages 자동 배포

**Files:**
- Create: `.github/workflows/pages.yml`
- Modify: `scripts/run_js_tests.sh`, `scripts/run_ui_tests.sh`, `scripts/crop_image.sh`(`CHROME`·`PYTHON` 환경 변수, Linux 경로)
- Modify: `tests/test_build.py`

**Interfaces:**
- Consumes: Task 7의 `build_site`.

- [ ] **Step 1: 테스트 작성** — `tests/test_build.py`에 `test_pages_workflow`: `.github/workflows/pages.yml`을 문자열로 읽어 `pull_request`와 `push`(branches `main`) 트리거, `python -I -m unittest discover -s tests -p "test_*.py"`, `scripts/build.py`, `actions/upload-pages-artifact`(path `site`), `actions/deploy-pages`, 권한 `pages: write`와 `id-token: write`가 있는지 확인한다(표준 라이브러리만 쓰므로 YAML 파서 없이 문자열 검사).
- [ ] **Step 2: 실행** — 실패 확인.
- [ ] **Step 3: 구현** — 워크플로: 테스트 작업(PR과 `main` 모두, Ubuntu에서 Python 테스트와 `CHROME=google-chrome bash scripts/run_js_tests.sh`·`run_ui_tests.sh`), 배포 작업(`main` push에서만, `python -I scripts/build.py` → `site/` 업로드 → 배포). 셸 스크립트는 `CHROME`(기본은 지금의 Windows 경로)과 `PYTHON`(기본 `python`)을 받고, Linux에서는 `file://<절대경로>` 주소를 만든다.
- [ ] **Step 4: 실행** — Python `OK`. 컨트롤러가 Windows에서 세 셸 스크립트가 지금처럼 동작하는지 확인한다. 저장소 Pages 설정을 "GitHub Actions"로 켜는 일(`gh api`)은 컨트롤러가 한다.
- [ ] **Step 5: 커밋** — `ci: test on pull requests and deploy GitHub Pages from main`

### Task 11: 전수 점검과 연결되지 않는 쌍 보고

**Files:**
- Create: `tests/pairs.check.html`, `scripts/run_pair_check.sh`

**Interfaces:**
- Consumes: 엔진 전체.

모든 정류장 순서쌍에 대해 다음을 센다. 앞의 네 개는 0이어야 한다.
- `overallBeforeDirect`: 전체 막차 출발이 직행 막차 출발보다 이르다.
- `lastNotLatest`: `findJourneys(…, 0, { limit: Infinity, dedupe: 'boarding' })` 중 전체 막차보다 늦게 출발하는 경로가 있다.
- `firstNotEarliest`: 첫차 도착이 같은 목록의 가장 이른 도착보다 늦다.
- `dayListUnsorted`: `dayJourneys`가 출발 순서가 아니다.
- `unreachable`: 경로가 하나도 없는 쌍의 수(0이 아니어도 되며, 앞의 10쌍을 함께 출력한다).

- [ ] **Step 1: 작성** — 검사 페이지와 실행 스크립트. 출력 형식: `PAIRS <n> CONNECTED <m> UNREACHABLE <k> MISMATCH <x>` 다음 줄에 연결되지 않는 쌍 예시.
- [ ] **Step 2: 실행** — 컨트롤러가 `bash scripts/run_pair_check.sh` 실행. 예상: `MISMATCH 0`. `UNREACHABLE` 수와 예시는 PR 본문에 적고, 많으면 사용자와 2회 갈아타기를 의논한다(설계 7절).
- [ ] **Step 3: 커밋** — `test: exhaustive pair check with unreachable report`

## 마무리 (계획 밖, 컨트롤러)

모든 작업 뒤 전체 테스트를 다시 돌리고 `dist/namhae-bus.html`을 다시 빌드해 커밋한다. PR을 열고, 사용자가 확인하면 병합한다. 병합 뒤 Pages 배포가 끝나면 사용자가 폰에서 내 위치, 배경 지도, 글자 크기를 확인한다.
