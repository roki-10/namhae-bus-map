# 남해 버스 지도: 전체 노선·두 페이지·공개 주소 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 남해군 군내버스 시간표 이미지 8장의 노선을 모두 넣고, 폰을 열자마자 내 위치에서 가고 싶은 곳까지 지금 탈 버스가 보이는 화면(세그먼트 [지금 버스 | 전체 시간표 | 지도], 정류장 추천, 홈 화면 앱)을 만든 뒤, GitHub Pages 공개 주소로 자동 배포한다.

**Architecture:** 데이터(`data/timetables.json`, `data/stops.json`)와 순수 JS 엔진(`src/engine.js`)은 지금 구조를 그대로 넓힌다. 화면(`src/app.js`, `src/index.html`)은 한 파일 안에서 주소 해시(`#now`, `#timetable`, `#map`)로 화면을 바꾼다. `scripts/build.py`가 지금의 조각(`dist/namhae-bus.html`)과 Pages용 완전한 문서(`site/index.html`, 홈 화면 앱 파일 포함)를 함께 만들고, GitHub Actions가 `main`에서 배포한다.

**Tech Stack:** 빌드 도구 없는 HTML/CSS/JS, 카카오맵 JavaScript SDK([지도] 화면에서만), Python 3 표준 라이브러리, 헤드리스 Chrome 테스트, GitHub Actions + GitHub Pages

**Spec:** `docs/superpowers/specs/2026-11-29-namhae-bus-all-routes-design.md` (이전 설계 `docs/2026-11-29-namhae-bus-map-design.md`의 규칙도 그대로 유효하다). 화면은 `docs/superpowers/specs/2026-12-21-namhae-bus-phone-screen-design.md`가 앞의 설계를 바꾼다(작업 7~9B).

## Global Constraints

> **2026-12-23 전체 검토 뒤 바뀐 것**: 데이터 형식(`meta.through`, 안내의 `through`), 갈아타기 규칙, 예전 글자 크기 `larger`, 위치 `maximumAge`는 아래 줄과 작업 본문 대신 `docs/superpowers/specs/2026-12-21-namhae-bus-phone-screen-design.md` 14절을 따른다.

- 데이터 형식은 바꾸지 않는다: `patterns: {id: {route, line, color, stops}}`, `trips: [{pattern, times}]`(`times`는 정류장과 1:1, `"HH:MM"` 또는 `null`), `meta: {sources, contact, notes}`.
- 새 노선 이름(정확히): `설천선`, `남면선`, `서면선`, `고현선`, `은점·미조선`(가운뎃점 U+00B7). 기존 패턴의 `line`(`상주·미조선`, `창선선`)은 그대로 둔다.
- `meta.sources`는 군청 페이지 순서로 8개다(노선 · revision · 파일): 설천선 `2025.12.22` `bus_time_img001_20251222.jpg` · 남면선 `2025.10` `bus_time_img002_202510.jpg` · 서면선 `2025.10` `bus_time_img003_202510.jpg` · 고현선 `2025.10` `bus_time_img004_202510.jpg` · 상주·미조선 `2025.12` `bus_time_img005_202512.jpg` · 은점·미조선 `2025.10` `bus_time_img006_202510.jpg` · 창선선-1 `2026.08` `bus_time_img007_202608.jpg` · 창선선-2 `2025.10` `bus_time_img008_202510.jpg`. url은 `https://www.namhae.go.kr/tour/_res/tour/img/sub/<파일>`.
- 노선 번호는 이미지에 인쇄된 그대로 쓴다(앞자리 0 포함 `030`·`050`·`060`, 하이픈 번호 `201-1`·`201-2`). 패턴 id는 `<번호>-<out|in|loop>[-HHMM]`이고, id를 쪼개 읽는 코드를 만들지 않는다(번호는 `route` 필드에서 읽는다).
- 원본 이미지는 `source-images/`, 정류장 CSV는 `stops_download/station20261109.csv`에 있다(둘 다 커밋 금지). 설천선 이미지(7016×9922)는 `bash scripts/crop_image.sh <이미지> <x> <y> <w> <h> <배율> <out.png>`로 잘라 원본 해상도 이상으로 읽는다.
- 빈칸 규칙: 그 번호 노선도에 정류장이 있으면 `null`(추정), 없으면 패턴에 넣지 않는다. 화살표(←, →)가 붙은 칸의 시각은 노선도 순서에 맞는 정류장에 넣는다. 각 운행의 인쇄 시각은 정류장 순서대로 늘어나야 한다(기존 테스트).
- 한 차의 운행이 표 두 줄에 걸치면(예: "터미널행" 줄과 "터미널발" 줄) 운행 하나로 합친다. 같은 운행이 두 이미지에 나오면(같은 번호, 같은 정류장에 같은 인쇄 시각) 하나로 합쳐 인쇄 시각을 모두 담는다. 두 이미지의 시각이 다르면 그 번호의 노선도가 있는 이미지 쪽 시각을 쓰고 보고서의 우려 사항에 적는다.
- 애매한 시간표 판단(서는지 불분명한 정류장, 두 이미지의 다른 시각, 오타, 모르는 위치, 번호와 색이 다름)은 `meta.notes`에 쓰지 않는다. 보고서의 우려 사항에 선택지와 함께 적고, 컨트롤러가 사용자에게 묻는다(사용자, 2026-12-21). 사실 안내(예: 700번이 지족에서 802번으로 이어짐)는 `meta.notes`에 쓴다.
- 정류장 이름: 같은 장소면 `data/stops.json`의 기존 이름을 쓴다(예: `남해공용터미널`, `남해전통시장`, `사거리`, `효자문삼거리`, `유배문학관`, `이동`, `지족`). 같은 이름의 다른 장소는 `이름(면)`으로 적고 `data/stop-names.json`에서 CSV 이름으로 대응시킨다(설계 6절의 판단 기준).
- 좌표는 `python -I scripts/build_stops.py stops_download/station20261109.csv`로만 만든다.
- 갈아타기 규칙은 바꾸지 않는다: 1회, 두 버스 모두 인쇄 시각이 있는 정류장, 최소 5분.
- 남은 시간 문구(정확히): `곧 출발`, `12분 남음`, `약 12분 남음`, `1시간 남음`, `1시간 5분 남음`, `16:00 기준 12분`, `16:00 기준 약 12분`, `16:00 기준 곧 출발`.
- 거리 문구(정확히): 1 km 미만은 10 m 단위 반올림(최소 10 m) `약 150m`, 1 km 이상 10 km 미만은 `약 1.2km`, 10 km 이상은 `약 12km`. 1 km를 넘으면 경고 문구를 붙인다.
- 글자 크기: 저장 키 `namhae-bus.fontSize`, 값 `small`(14px)·`normal`(16px)·`large`(19px)·`largest`(22px), 기본 `normal`. 저장된 값이 이 넷이 아니면(예: 예전 `larger`) `normal`로 본다. 루트 글자 크기만 바꾸고 나머지 크기는 `rem`/`em`으로 따라가게 한다. 남은 시간은 `1.25rem`, 제목은 `1.125rem`. 저장소를 쓸 수 없으면 그 방문 동안만 적용한다.
- 화면 주소: `#now`(기본), `#timetable`, `#map`. 섹션 id가 주소와 같다(`now`, `timetable`, `map`). 지도 상자의 id는 `bus-map`. 화면은 요약 줄 아래 세그먼트 `[지금 버스 | 전체 시간표 | 지도]`로 바꾼다. 설정은 대화상자이며 주소를 바꾸지 않는다.
- 저장 키(모두 그 기기에만, 저장소 접근은 try/catch): `namhae-bus.fontSize`, `namhae-bus.lastFrom`, `namhae-bus.lastTo`(정류장 id), `namhae-bus.recentTo`(id JSON 배열, 최신순 최대 3개), `namhae-bus.homeHintDismissed`(`"1"`).
- 위치는 앱을 열 때 한 번 확인한다(`getCurrentPosition`, `timeout` 8000ms, `maximumAge` 300000ms). 위치 값은 기기 밖으로 보내지 않는다.
- 카카오맵 길 찾기 링크: `https://map.kakao.com/link/to/<encodeURIComponent(이름)>,<위도>,<경도>`, 새 탭(`target="_blank" rel="noopener"`).
- 여백은 `8px`·`16px`·`24px`만 쓴다(CSS 변수 `--gap-in: 8px`, `--pad: 16px`, `--gap-out: 24px`). 한 묶음 안 8px, 묶음 사이 24px, 화면 양옆과 칸 안쪽 16px. 모든 글줄은 같은 왼쪽 세로줄에서 시작한다(가운데 정렬·들여쓰기·오른쪽 정렬 글 없음). [설정], [닫기], 지도의 [크게 보기]만 오른쪽 끝.
- 화면 글자는 설계 13절의 짧은 문구를 쓴다. 이모티콘, 기호 글자, 화살표 글자는 쓰지 않는다. 아이콘은 `docs/superpowers/specs/2026-12-22-namhae-bus-icons.html`의 SVG 8개만 쓰고, 아이콘 버튼에는 글자를 보이지 않는다(사용자, 2026-12-22).
- 색: 라이트 `--bg #F5F8FC` `--surface #FFFFFF` `--fg #1A2433` `--muted #4A5668` `--line #C9D3E0` `--accent #1769E0` `--accent-soft #EAF2FD` `--on-accent #FFFFFF`, 다크 `--bg #0F1722` `--surface #182231` `--fg #E8EEF6` `--muted #A9B6C8` `--line #2E3B4E` `--accent #7DB3FF` `--accent-soft #1B2A40` `--on-accent #0F1722`. 노선 배지는 패턴 `color`.
- 누를 수 있는 범위는 높이 44px 이상(Task 9E부터 버튼·입력 칸·세그먼트는 눈에 36px), 글자와 배경의 명암 대비는 WCAG AA 이상(흐리게 보이는 지난 버스도 `--muted`로 4.5:1 이상), 라이트·다크 모두.
- 외부 라이브러리는 카카오맵 JavaScript SDK(`https://dapi.kakao.com/v2/maps/sdk.js`)만 쓰고, [지도] 화면을 처음 열 때만 부른다. Leaflet과 OpenStreetMap 타일은 뺀다(사용자 변경 2026-12-21). Python은 표준 라이브러리만 쓴다.
- 카카오맵 키: `config/kakao.json`의 `javascriptKey`. 공개용 JavaScript 키이며, 카카오 개발자 사이트에 등록한 도메인(`https://roki-10.github.io`, `http://localhost:8765`)에서만 동작한다. 키 받기와 도메인 등록은 끝났다(앱 "남해 버스", 카카오맵 사용 켬). 키가 비어 있으면 지도를 부르지 않고 지명 목록을 보인다. 카카오 로고는 가리지 않는다.
- 실행 환경: 구현 환경(Codex)에는 인터넷, GitHub 로그인, Chrome이 없을 수 있다. 브라우저 테스트(`bash scripts/run_js_tests.sh`, `bash scripts/run_ui_tests.sh`, `bash scripts/run_pair_check.sh`)와 GitHub 작업(Pages 설정, PR)은 컨트롤러(Claude)가 실행한다. Python은 `python -I`로 실행한다.
- 테스트 명령: Python `python -I -m unittest discover -s tests -p "test_*.py"`(끝에 `OK`), 엔진 `bash scripts/run_js_tests.sh`(출력 `PASS <개수>`).

## Review Focus

1. **두 이미지에 같은 버스가 나오는 경우**: 서면선 표의 406·407번(남면선 소속)과 은점·미조선 표의 700번(지족에서 창선선 802·805번으로 이어지는 같은 차). 같은 버스가 결과에 두 번 나오면 안 된다. → Task 1 `test_no_shared_printed_times`, Task 3의 406·407 개수 테스트.
2. **정류장 이름을 틀리게 치거나 일부·초성만 칠 때**: 한 글자 틀린 이름(`남해공용터미날`), 초성(`ㄴㅎㄱㅇㅌㅁㄴ`), 다른 이름, 띄어쓰기·가운뎃점 차이에도 비슷한 정류장이 추천돼야 하고, 아무것도 맞지 않으면 빈 목록이 아니라 "비슷한 정류장이 없어요"가 보여야 한다. → Task 7A `suggestStops typo/chosung`, `ui: no suggestion message`.
3. **오늘 버스가 끝난 뒤(예: 22:30)**: [지금 버스]가 빈 화면이 아니라 "오늘 막차가 지났어요"와 내일 첫차를 보여 준다(지금 앱의 `tomorrow-first` 동작 유지). → Task 8 `ui: after last bus`.
4. **가장 큰 글자로 좁은 폰에서 볼 때**: 22px, 폭 360px에서 긴 정류장 이름과 "1시간 5분 남음"이 가로 스크롤 없이 보이고, 기본 크기(16px)에서는 남은 시간이 한 줄이어야 한다. → Task 7 `ui: no horizontal scroll at largest`, Task 8 `ui: wait text one line`.
5. **내 위치가 남해 밖이거나 권한이 거부될 때**: 앱을 열 때 1 km 넘게 떨어진 정류장을 아무 안내 없이 출발로 정하지 않고, 거부되면 마지막 출발 정류장(없으면 펼친 입력 칸)으로 시작한다. → Task 6 `nearestStop far point`, Task 8 `ui: far location warns`, `ui: location denied falls back`.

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

### Task 5A: 사용자 결정 반영 — 애매한 안내 글 지우기와 데이터 고치기

**Files:**
- Modify: `data/timetables.json`, `scripts/build_stops.py`, `data/stops.json`(재생성), `tests/test_data.py`, `tests/test_build_stops.py`
- Create: `data/stop-approx.json`

**Interfaces:**
- Produces:
  - `data/stop-approx.json`: `{"<정류장 이름>": {"between": ["<정류장 이름>", "<정류장 이름>"]}}`.
  - `build_stops(csv_path, names_path, timetables_path, approx_path=None) -> list[dict]`. `approx_path`의 이름은 CSV에서 찾지 않는다. 대신 `between` 두 정류장(이미 위치가 확인된 것)의 위도·경도 평균을 좌표로 쓰고 `"located": true, "approx": true`를 붙인다. 다른 기록에는 `approx` 키가 없다. `main()`은 `data/stop-approx.json`을 넘긴다.
  - Task 9A가 `approx`를 읽는다.

사용자 결정(2026-12-21, 진행 기록 "User decisions" UD1~UD7). 패턴과 운행은 아래 2번 말고는 그대로 둔다.
1. `meta.notes`에서 (`pattern`, `stop`)이 다음인 항목을 모두 지운다.
   - (`504-in-1950`, null), (`806-out`, `가인`), (null, `삼동면사무소`), (`806-out`, null), (`804-in-1050`, null)
   - (null, `상가`), (null, `두곡`), (`406-in-0650`, null) 두 개, (`408-in-2040`, null), (null, `무지개`), (null, null)
   - (`101-loop-1235`, `연죽마을앞`), (`202-out`·`202-in`·`203-out`·`203-in`·`204-out`·`204-in`, null), (`407-loop`, null), (null, `연죽마을앞`)
2. `806-out` 운행의 `가인`을 `null`에서 `"11:40"`으로 바꾼다. 인쇄된 14:40은 오타이고, 앞뒤 수산 시각은 11:30과 11:52다.
3. `data/stop-approx.json` = `{"상가": {"between": ["덕월리", "남구마을입구"]}}`.
4. 작업 4·5에서 나온 애매한 점에 대한 사용자 답은 컨트롤러가 이 작업의 지시서 끝에 붙인다.

- [ ] **Step 1: 테스트 작성** — `tests/test_data.py`(`TimetableDataTest`):

```python
    FACTUAL_NOTE_PATTERNS = {"700-out", "700-in", "802-in-1220", "805-loop-1725"}

    def test_only_factual_notes(self):
        for note in self.data["meta"]["notes"]:
            self.assertIn(note["pattern"], self.FACTUAL_NOTE_PATTERNS, note)

    def test_806_gain_typo_fixed(self):
        trip = next(t for t in self.trips if t["pattern"] == "806-out")
        self.assertEqual(time_at(trip, self.patterns["806-out"], "가인"), "11:40")

    def test_sangga_approx_location(self):
        stops = {s["id"]: s for s in json.loads((ROOT / "data" / "stops.json").read_text(encoding="utf-8"))}
        a, b, s = stops["덕월리"], stops["남구마을입구"], stops["상가"]
        self.assertEqual((s["located"], s["approx"]), (True, True))
        self.assertAlmostEqual(s["lat"], (a["lat"] + b["lat"]) / 2, places=6)
        self.assertAlmostEqual(s["lng"], (a["lng"] + b["lng"]) / 2, places=6)
        self.assertNotIn("approx", a)
```

  기존 테스트 정리:
  - 지운 안내 글을 확인하던 줄만 뺀다(`test_407_1905_skips_unconfirmed_village_stop` 등).
  - 데이터 확인(407 패턴에 연죽마을앞 없음, 408-in-2040에 무지개 없음, 804·504 공통 정류장만)은 그대로 둔다.
  - `time_at`이 다른 값(예: 정류장 이름)을 받는다면 그 함수의 실제 인자에 맞춘다.

  `tests/test_build_stops.py`에 `test_approx_entry_uses_midpoint`를 더한다.
  - 행 `A`(34.0, 128.0), `C`(34.002, 128.002), 정류장 순서 `A`, `B`, `C`, `approx_path` 파일 `{"B": {"between": ["A", "C"]}}`로 만든다.
  - `B`가 `(34.001, 128.001)`, `located` true, `approx` true인지 확인한다.
  - `B`가 CSV에 같은 이름으로 있어도 approx 좌표를 쓰는지 확인한다.
- [ ] **Step 2: 실행** — Python 테스트 실패 확인.
- [ ] **Step 3: 구현**
  - 위 결정을 데이터에 반영한다.
  - `build_stops.py`의 approx 처리를 넣는다.
  - `python -I scripts/build_stops.py stops_download/station20261109.csv`로 `data/stops.json`을 다시 만든다.
- [ ] **Step 4: 실행** — Python `OK`. 컨트롤러가 엔진 테스트 `PASS`를 확인하고, 806번 가인을 이미지와 대조한다.
- [ ] **Step 5: 커밋** — `data: apply the user's timetable decisions and drop ambiguity notes`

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

### Task 7: 화면 뼈대 — 요약 줄, 세그먼트, 설정, 색·여백·글자

**Files:**
- Modify: `src/index.html`, `src/app.js`, `scripts/build.py`, `tests/test_build.py`
- Create: `tests/ui.checks.js`, `scripts/run_ui_tests.sh`

**Interfaces:**
- Produces:
  - `build_site(repo_root, out_path) -> str` (`scripts/build.py`): 조각을 완전한 문서로 감싼다.
    - 머리 부분: `<!doctype html><html lang="ko"><head>`, `<meta charset="utf-8">`, viewport(`width=device-width,initial-scale=1,viewport-fit=cover`).
    - 조각 맨 앞의 `<title>`을 `<head>`로 옮기고 본문에는 남기지 않는다.
    - `__main__`은 `site/index.html`도 만든다. Task 9B와 Task 10이 쓴다.
  - `build_ui_test(repo_root, out_path) -> str`: `build_site` 결과의 `</body>` 앞에 `tests/ui.checks.js`를 넣어 `build/ui-test.html`을 만든다.
  - `scripts/run_ui_tests.sh`: 헤드리스 Chrome으로 `build/ui-test.html`을 폭 360px 창에서 연다.
    - `#ui-result`의 `PASS <개수>` 또는 `FAIL <이름>: <내용>`을 출력한다.
    - `run_js_tests.sh`와 같은 방식이고 `CHROME` 환경 변수를 받는다.
    - `tests/ui.checks.js`의 `test(name, fn)`은 `fn`이 Promise를 돌려주면 기다린다.
  - `window.NamhaeBus.app`(테스트용 훅):
    - `showPage(name)` — `'now' | 'timetable' | 'map'`
    - `applyFontSize(value)`
    - `setClock(fn)` — `fn() -> "HH:MM"`, 기본은 서울 시각
    - `setStops(fromId, toId)` — 사용자가 고른 것과 같은 경로
    - `refresh()`
    - `startup(options)` — 앱을 처음 열 때의 처리. `options.geolocation`은 `navigator.geolocation`과 같은 모양이고, 기본값이 그것이다.

화면 구성(보강 설계 1·4·6·9절). 위에서 아래로, 모두 왼쪽 세로줄에 맞춘다.
1. 제목 "남해 버스"와 오른쪽 끝 ⚙.
2. 요약 줄 `#summary`: `📍 상주(약 150m) → 남해공용터미널`. 위치를 쓰지 않았으면 📍와 거리를 빼고 `상주 → 남해공용터미널`.
3. 요약 줄 아래 줄에 [바꾸기] 버튼. 누르면 `#planner`가 펼쳐지고 다시 누르면 접힌다. `aria-expanded`로 상태를 알린다.
4. `#planner` 안의 순서: [📍 내 위치에서 출발], 출발 칸, 카카오맵 링크, 도착 칸, 최근 도착지 버튼(Task 8), ⇅, 출발 시각, [지금].
5. 세그먼트 `role="tablist"`: 세 개의 `role="tab"` 버튼 `지금 버스`·`전체 시간표`·`지도`.
   - 각각 `aria-controls`가 `now`·`timetable`·`map`을 가리킨다.
   - 고른 칸은 `--accent` 바탕에 `--on-accent` 글씨이고 `aria-selected="true"`다.
   - 누르면 `location.hash`를 바꾼다. 그래서 뒤로 가기로 이전 화면에 돌아간다.
6. 섹션 `#now`·`#timetable`·`#map` 가운데 하나만 보인다. 나머지는 `hidden`.
   - 지금의 지도 상자는 `#map` 섹션으로 옮기고 id를 `bus-map`으로 바꾼다.
   - `<datalist>`는 Task 7A에서 없앤다.
7. ⚙ 설정 대화상자(`<dialog>`):
   - 글자 크기 세그먼트 4칸(`작게`·`보통`·`크게`·`아주 크게`)과 미리 보기 문장 "12분 남음 · 16:45 출발".
   - 그 아래에 시간표 출처 목록, 문의 전화, 전체 안내 목록(`#source-list`, `#contact`, `#all-notes`를 여기로 옮긴다).
8. 색·여백·글자 크기는 Global Constraints의 값을 CSS 변수로만 쓴다. `gap`/`padding`/`margin`에 다른 px 값을 쓰지 않는다(0은 허용).

- [ ] **Step 1: 테스트 작성** — `tests/ui.checks.js`(각 검사는 실패하면 이름과 내용을 남긴다):
  - `ui: default page is now`: 해시가 없을 때 `#now`만 보이고 `#timetable`·`#map`은 `hidden`. 세그먼트의 `지금 버스`가 `aria-selected="true"`.
  - `ui: segment switches views`: `전체 시간표`를 누르면 `location.hash === '#timetable'`이고 `#timetable`만 보인다. `지도`를 누르면 `#map`만 보인다.
  - `ui: summary toggles planner`: 처음엔 `#planner`가 `hidden`이고 [바꾸기]의 `aria-expanded="false"`. 누르면 펼쳐지고 `"true"`.
  - `ui: font size saved and applied`: `applyFontSize('largest')` 뒤 다음이 모두 맞다.
    - `document.documentElement.dataset.fontSize === 'largest'`
    - 루트 계산 글자 크기 `22px`
    - `localStorage.getItem('namhae-bus.fontSize') === 'largest'`
    - `applyFontSize('normal')` 뒤 `16px`
    - 저장값 `'larger'`로 `startup` 하면 `16px`
  - `ui: no horizontal scroll at largest`: 글자 `largest`, `setStops('남해공용터미널', '상주')`, `#planner`를 펼친 상태에서 세 화면 모두 `document.documentElement.scrollWidth <= window.innerWidth`.
  - `ui: tap targets`: 보이는 모든 `button`, `a`, `[role=tab]`의 높이가 44px 이상.
  - `ui: spacing scale`: 보이는 모든 요소(`#bus-map`의 자손은 빼고)의 계산된 `row-gap`, `column-gap`, `padding-*`, `margin-*`가 `0px`, `8px`, `16px`, `24px` 가운데 하나다(`html` 루트 글자 크기 `normal`에서). `normal`이 아닌 `gap`은 `normal`로 본다.

  `tests/test_build.py`에 `test_site_is_full_document`를 더한다. `build_site` 결과가 다음을 모두 만족하는지 확인한다.
  - `<!doctype html>`로 시작한다.
  - `<html lang="ko">`가 있다.
  - `<head>` 안의 `<title>`이 정확히 1개다.
  - viewport meta가 있다.
  - 본문에 `<title>`이 없다.
- [ ] **Step 2: 실행** — Python 테스트가 실패하는지 확인한다. 컨트롤러가 `bash scripts/run_ui_tests.sh`가 실패하는지 확인한다.
- [ ] **Step 3: 구현** — 위 구성, 테스트 훅, `build_site`, `build_ui_test`, `run_ui_tests.sh`.
- [ ] **Step 4: 실행** — Python `OK`, 엔진 `PASS`, UI `PASS`.
- [ ] **Step 5: 커밋** — `feat(ui): summary line, segmented views, settings, colour and spacing scale`

### Task 7A: 정류장 추천

**Files:** Modify `src/engine.js`, `src/app.js`, `src/index.html`, `tests/engine.test.html`, `tests/ui.checks.js`

**Interfaces:**
- Produces (`window.NamhaeBus.engine`): `suggestStops(stops, query, limit) -> Array<{ stop, matched }>`(기본 `limit` 6).
  - `matched`는 맞은 글자다(이름 또는 다른 이름).
  - 입력 정리: 앞뒤 공백, 모든 공백, `·`를 빼고 영문은 소문자로 바꾼다. 정리한 입력이 비면 `[]`.
  - 점수(작을수록 앞):
    - 0 — 이름이 입력으로 시작한다.
    - 1 — 이름에 입력이 들어 있다.
    - 2 — `aliases` 중 하나가 입력으로 시작하거나 입력을 담고 있다.
    - 3 — 입력이 모두 한글 자음(ㄱ~ㅎ)이고 이름의 초성 문자열이 입력을 담고 있다.
    - 4 — 입력이 2글자 이상이고, 이름과 편집 거리(레벤슈타인)가 1이다.
  - 같은 점수 안에서는 이름 길이 짧은 순, 그다음 `localeCompare(…, 'ko')` 순이다.
  - 같은 정류장은 한 번만 낸다.
  - 초성 표: `ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ`. 음절 `c`의 초성은 `(c - 0xAC00) / 588`의 정수 부분이다.
- 화면: 출발·도착 칸 바로 밑에 `role="listbox"` 목록(`#from-suggest`, `#to-suggest`).
  - 칸은 `role="combobox"`이고 `aria-expanded`, `aria-controls`, `aria-activedescendant`를 쓴다.
  - 치는 동안(`input` 이벤트) 최대 6개를 보인다.
  - 각 줄 `role="option"`의 내용:
    - 첫 줄: 정류장 이름.
    - 둘째 줄: 지나는 노선(`stop.lines`를 `·`로 이은 것). 같은 이름의 다른 곳을 구분하는 데 쓴다.
  - 고르는 방법:
    - 손가락으로 누르면 그 정류장을 고르고(`setStops`와 같은 처리) 목록을 닫는다.
    - ↑↓로 옮기고 Enter로 고르며, Escape나 칸 밖을 누르면 닫는다.
  - 맞는 것이 없으면 목록 자리에 "비슷한 정류장이 없어요" 한 줄을 보인다.
  - `<datalist id="stop-options">`와 `list` 속성은 없앤다.

- [ ] **Step 1: 테스트 작성**
  - `tests/engine.test.html`(가짜 정류장 `S = [{id:'남해공용터미널', name:'남해공용터미널', aliases:['남해공용터미널','터미널'], lines:['서면선']}, {id:'상주', name:'상주', aliases:['상주'], lines:['상주·미조선']}, {id:'상주중학교', name:'상주중학교', aliases:['상주중학교'], lines:['상주·미조선']}, {id:'대곡(고현)', name:'대곡(고현)', aliases:['대곡(고현)'], lines:['고현선']}, {id:'대곡(창선)', name:'대곡(창선)', aliases:['대곡(창선)'], lines:['창선선']}]`):

```js
  test('suggestStops prefix then contains', function () {
    eq(E.suggestStops(S, '상주').map(function (r) { return r.stop.id; }), ['상주', '상주중학교']);
    eq(E.suggestStops(S, '중학').map(function (r) { return r.stop.id; }), ['상주중학교']);
  });
  test('suggestStops alias, spaces, empty', function () {
    eq(E.suggestStops(S, '터미널')[0].stop.id, '남해공용터미널');
    eq(E.suggestStops(S, ' 남해 공용 ')[0].stop.id, '남해공용터미널');
    eq(E.suggestStops(S, '  '), []);
  });
  test('suggestStops typo/chosung', function () {
    eq(E.suggestStops(S, '남해공용터미날')[0].stop.id, '남해공용터미널');
    eq(E.suggestStops(S, 'ㄴㅎㄱㅇㅌㅁㄴ')[0].stop.id, '남해공용터미널');
    eq(E.suggestStops(S, 'ㅅㅈ').map(function (r) { return r.stop.id; }), ['상주', '상주중학교']);
  });
  test('suggestStops same name places and limit', function () {
    eq(E.suggestStops(S, '대곡').map(function (r) { return r.stop.id; }), ['대곡(고현)', '대곡(창선)']);
    eq(E.suggestStops(S, '상', 1).length, 1);
  });
```

  - `tests/ui.checks.js`:
    - `ui: suggestions show similar stops`: 도착 칸에 `상주`를 넣고 `input` 이벤트를 보내면 `#to-suggest`가 보인다. 옵션은 1~6개이고, 첫 옵션 첫 줄은 `상주`로 시작한다.
    - `ui: pick suggestion`: 첫 옵션을 누르면 칸 값이 그 이름이 되고 목록이 닫히며, `#now` 결과가 다시 그려진다(요약 줄 도착 이름이 바뀐다).
    - `ui: keyboard suggestion`: `ArrowDown`, `Enter`로 첫 옵션을 고른다. `Escape`로 닫는다.
    - `ui: no suggestion message`: `ㅋㅋㅋㅋ`를 넣으면 "비슷한 정류장이 없어요"가 보인다.
    - `ui: no datalist`: 문서에 `datalist`가 없다.
- [ ] **Step 2: 실행** — 컨트롤러가 엔진과 UI 테스트가 실패하는지 확인한다.
- [ ] **Step 3: 구현**
- [ ] **Step 4: 실행** — Python `OK`, 엔진 `PASS`, UI `PASS`.
- [ ] **Step 5: 커밋** — `feat(ui): similar-stop suggestions under the stop fields`

### Task 8: [지금 버스] — 열자마자 내 위치에서, 도착지 기억

**Files:** Modify `src/app.js`, `src/index.html`, `tests/ui.checks.js`

**Interfaces:**
- Consumes: Task 6의 `waitMinutes`, `formatWait`, `formatDistance`, `nearestStop`, `kakaoDirectionsUrl`. Task 7의 훅.
- Produces:
  - `window.NamhaeBus.app.useLocation(point)`: 위치 결과(`{lat, lng}`)를 받은 것처럼 처리한다.
  - `window.NamhaeBus.app.locationFailed()`: 위치를 쓸 수 없을 때의 처리.
  - `startup`과 [📍] 버튼도 이 두 함수를 부른다. 테스트가 같은 경로를 쓰게 하기 위해서다.

동작(보강 설계 1~3·6절).
- **열 때(`startup`)**:
  1. 저장된 `lastTo`를 도착으로 넣는다.
  2. 위치를 한 번 요청한다(Global Constraints의 옵션).
  3. 성공하면 `useLocation`을 부른다.
     - `nearestStop`이 1 km 이하면 그 정류장을 출발로 넣는다.
     - 1 km를 넘으면 출발은 바꾸지 않는다. 요약 줄 아래에 "가까운 정류장이 멀어요(약 12km). 정류장을 직접 골라 주세요"를 보이고 `#planner`를 펼친다.
  4. 실패하거나 위치 기능이 없으면 `locationFailed`를 부른다.
     - 저장된 `lastFrom`을 출발로 넣는다.
     - `lastFrom`이 없으면 출발 칸을 비우고 `#planner`를 펼친다.
  5. 출발이나 도착이 비면 `#now`에 "출발 정류장을 골라 주세요" 또는 "가고 싶은 정류장을 골라 주세요"를 보인다.
- **기억**:
  - 출발을 직접 고르면 `lastFrom`을 저장한다. 위치로 고른 출발은 저장하지 않는다.
  - 도착을 고르면 `lastTo`를 저장하고 `recentTo` 맨 앞에 넣는다. 이미 있으면 앞으로 옮기고, 최대 3개를 둔다.
  - `#planner`의 도착 칸 밑에 `recentTo` 정류장을 버튼(정류장 이름)으로 보인다. 누르면 그 정류장이 도착이 된다.
- **버스 칸** `#journey-list > li`. 세 줄을 왼쪽에 맞춰 쌓고, 줄 사이는 8px, 칸 사이는 24px다.
  1. `.wait` — `formatWait` 문구, `1.25rem`, 한 줄(`white-space: nowrap`).
  2. `.journey-times` — `10:50 → 11:19`(추정이면 `약 `).
  3. `.journey-route` — 노선 배지(`.badge`, 바탕은 패턴 `color`, 글씨는 대비 4.5:1 이상이 되는 흰색 또는 `#1A2433`)와 "바로 가는 버스 · 29분".
     - 갈아타기는 이 줄을 두 줄로 나눈다.
     - 첫 줄: `[701] 지족까지 · 10:58 도착`.
     - 둘째 줄: `[805] 지족에서 11:05 출발(7분 기다림) · 모두 52분`.
  - 사실 안내(`notesFor`)는 그 칸 맨 아래에 한 줄씩 둔다.
- **시각 갱신**: "지금" 상태면 30초마다 시각을 확인해 분이 바뀌면 다시 그린다. 떠난 버스는 빠진다.
- **막차 뒤**: 남은 버스가 없으면 지금처럼 "오늘 남은 버스가 없어요"와 내일 첫차(`#tomorrow-first`)를 보인다.
- **기타**:
  - [카카오맵으로 길 찾기]는 `#planner`의 출발 칸 아래에 둔다.
  - 오늘 막차·돌아오는 막차는 Task 9의 화면으로 옮긴다.

- [ ] **Step 1: 테스트 작성** — `tests/ui.checks.js`:
  - `ui: wait text first`: 시계 `16:33`, `setStops('남해공용터미널','상주')`에서 첫 결과 칸의 첫 줄이 `/^(약 )?\d+분 남음$|^(약 )?\d+시간( \d+분)? 남음$|^곧 출발$/`에 맞는다.
  - `ui: wait text one line`: 글자 `normal`에서 결과 칸마다 `.wait`의 높이가 계산된 `line-height` 이하다.
  - `ui: left edge`: `setStops('남해공용터미널','상주')` 뒤 `#summary`, 세그먼트, 첫 결과 칸의 `.wait`·`.journey-times`·`.journey-route`의 `getBoundingClientRect().left`가 모두 같고(오차 1px), 각자의 계산된 `text-align`이 `left` 또는 `start`다.
  - `ui: departed bus removed`: 시계를 첫 결과의 출발 시각 다음 분으로 바꾸고 `refresh()` 하면 그 칸이 사라진다.
  - `ui: after last bus`: 시계 `22:30`에서 "오늘 남은 버스가 없어요"와 `#tomorrow-first`가 보인다.
  - `ui: location on open`: `startup({ geolocation: { getCurrentPosition: function (ok) { ok({ coords: { latitude: <상주 lat>, longitude: <상주 lng> } }); } } })` 뒤 다음이 맞다.
    - 출발이 `상주`다.
    - 요약 줄이 `📍 상주(약 10m) →`로 시작한다.
    - `localStorage`의 `namhae-bus.lastFrom`은 바뀌지 않는다.
  - `ui: far location warns`: `useLocation({ lat: 37.5665, lng: 126.978 })`(서울) 뒤 경고 문구가 보이고 `#planner`가 펼쳐진다. 가까운 위치(`상주` 좌표)에서는 경고가 보이지 않는다.
  - `ui: location denied falls back`: 다음 두 경우를 확인한다.
    - `lastFrom='이동'`을 저장하고 `startup({ geolocation: { getCurrentPosition: function (ok, fail) { fail({ code: 1 }); } } })` 하면 출발이 `이동`이다.
    - 저장값을 지우고 같은 호출을 하면 출발 칸이 비고 `#planner`가 펼쳐지며 "출발 정류장을 골라 주세요"가 보인다.
  - `ui: destination remembered`: 도착을 `상주`, `가천다랭이`, `미조`, `이동` 순으로 고른 뒤 다음이 맞다.
    - `recentTo`가 `["이동","미조","가천다랭이"]`다.
    - 최근 도착지 버튼 글자가 그 순서다.
    - `startup`(위치 실패)을 다시 부르면 도착이 `이동`이다.
  - `ui: kakao link`: 출발 `상주`일 때 링크 `href`가 `kakaoDirectionsUrl(상주 정류장)`과 같고 `target="_blank"`.
- [ ] **Step 2: 실행** — 컨트롤러가 UI 테스트가 실패하는지 확인한다.
- [ ] **Step 3: 구현**
- [ ] **Step 4: 실행** — Python `OK`, 엔진 `PASS`, UI `PASS`.
- [ ] **Step 5: 커밋** — `feat(ui): now view with location on open, remembered destinations, wait cards`

### Task 9: [전체 시간표] 화면

**Files:** Modify `src/app.js`, `src/index.html`, `tests/ui.checks.js`

**Interfaces:**
- Consumes: Task 6의 `dayJourneys`, Task 8의 버스 칸 둘째·셋째 줄 그리기(같은 함수를 쓴다).

동작:
- `dayJourneys`의 모든 경로를 출발 시각 순으로 보인다. 칸마다 Task 8 버스 칸의 둘째·셋째 줄(시각, 노선과 갈아타기)을 쓰고 남은 시간 줄은 없다.
- 기준 시각(출발 시각 입력값)보다 이른 출발은 `past` 클래스를 붙인다. 글씨는 `--muted`이고 대비 4.5:1 이상이다.
- 이후 첫 칸에는 맨 앞에 "▶ 다음"을 붙이고, 화면을 열 때 그 칸이 보이도록 스크롤한다.
- 모두 지났으면 "다음" 표시 없이 맨 위에 "오늘 남은 버스가 없어요"를 쓴다.
- 추정 시각에는 "약"을 붙인다.
- 목록 아래에 오늘 막차·돌아오는 막차(`#last-buses`)를 둔다.

- [ ] **Step 1: 테스트 작성** — `tests/ui.checks.js`:
  - `ui: timetable lists whole day`: 시계 `12:00`, `setStops('남해공용터미널','가천다랭이')`, `showPage('timetable')`에서 칸 수가 `dayJourneys` 결과 수와 같고, `06:20 → 06:56` 칸(408번)이 있다.
  - `ui: past rows dimmed and next marked`: 같은 조건에서 `past` 칸은 모두 `12:00` 이전 출발이다. "▶ 다음" 표시는 정확히 한 칸이고, 그 칸은 `past`가 아닌 첫 칸이다. `past` 칸 글씨와 배경의 대비는 4.5 이상이다.
  - `ui: transfer rows labelled`: 같은 노선에 없는 두 정류장(예: `가천다랭이`→`상주`)에서 칸마다 갈아타기 정류장 이름이 들어간다.
  - `ui: last buses on timetable`: `#last-buses`가 `#timetable` 안에 있고 `#now` 안에는 없다.
- [ ] **Step 2: 실행** — 컨트롤러가 UI 테스트가 실패하는지 확인한다.
- [ ] **Step 3: 구현**
- [ ] **Step 4: 실행** — Python `OK`, 엔진 `PASS`, UI `PASS`.
- [ ] **Step 5: 커밋** — `feat(ui): all-day timetable view`

### Task 9A: [지도] 화면과 전체 화면 (카카오맵)

**Files:**
- Modify: `src/app.js`, `src/index.html`, `scripts/build.py`, `tests/ui.checks.js`, `tests/test_build.py`
- Read only: `config/kakao.json` (이미 커밋됨, 실제 키가 들어 있다. 바꾸거나 비우지 않는다)

**Interfaces:**
- Consumes: Task 5A의 `approx`, Task 8의 첫 결과 경로, Task 7의 `build_site`.
- Produces:
  - `config/kakao.json` = `{"javascriptKey": "<키>"}` (커밋 4c59c83). 키 없음 처리 테스트는 이 파일을 고치지 말고, 키를 빈 문자열로 넘겨 확인한다.
  - 빌드(`build_site`와 조각 빌드 모두)는 `app.js`보다 앞에 `<script>window.NAMHAE_KAKAO_KEY = "<키>";</script>`를 넣는다(키는 JSON 문자열로 이스케이프).
  - `window.NamhaeBus.app.kakaoSdkUrl(key) -> string` = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=<encodeURIComponent(key)>&autoload=false`.
  - `window.NamhaeBus.app.setKakaoLoader(fn)`: `fn(url) -> Promise<kakao 이름공간>`. 기본 로더는 `<script src=url>`을 붙이고 `kakao.maps.load` 콜백에서 `window.kakao`로 끝난다. 테스트는 가짜 로더를 넣는다.
  - `window.NamhaeBus.app.setMapFull(on: boolean)`.

동작(보강 설계 5·11절):
- Leaflet의 스크립트, CSS(`src/index.html`의 `.leaflet-*` 규칙), 코드를 모두 뺀다.
- [지도] 화면을 처음 열 때만 로더를 한 번 부른다. 첫 화면을 느리게 하지 않고 무료 사용량을 아낀다.
- 키가 비었거나, 로더가 실패하거나, 8초 안에 끝나지 않으면 지명 목록(지금의 대체 화면)을 보인다. 이때도 ⛶가 동작한다. 지명 목록에 설천·남면·서면·고현·은점 쪽 지명을 더한다.
- 지도는 `new kakao.maps.Map(#bus-map, { center: new kakao.maps.LatLng(34.80, 127.95), level: 9 })`. 보이는 것:
  - 출발 정류장(큰 점, `--accent`)과 도착 정류장(점, `--fg`), 이름표. `kakao.maps.CustomOverlay`의 HTML로 그린다.
  - 내 위치 점(`useLocation`을 받은 경우).
  - `#now` 첫 결과의 탈 구간 정류장을 잇는 `kakao.maps.Polyline`(`strokeColor`는 계산된 `--accent` 값, `strokeWeight` 6, `strokeOpacity` 0.9). 갈아타면 구간마다 하나.
  - 출발·도착·경로가 모두 보이게 `map.setBounds(...)`.
  - `approx` 정류장의 이름표는 "상가 (대략 위치)"처럼 이름 뒤에 ` (대략 위치)`를 붙인다. `located: false` 정류장은 그리지 않는다.
- [지도] 화면에 들어올 때, 전체 화면을 열 때와 닫을 때마다 `map.relayout()`을 부르고 `setBounds`를 다시 한다.
- 지도 오른쪽 위 ⛶ 버튼(`aria-label="지도 전체 화면"`):
  - 누르면 `setMapFull(true)`가 된다. 지도 상자가 `position: fixed; inset: 0`으로 화면 전체를 덮고, 요약 줄과 세그먼트를 가린다.
  - 같은 자리에 ✕ 버튼(`aria-label="전체 화면 닫기"`)이 생긴다.
  - 열 때 `history.pushState({ mapFull: true }, '')`를 한다. 그래서 뒤로 가기(`popstate`)로 닫히고 `#map` 화면에 남는다.
  - ✕로 닫으면 `history.back()`을 부른다.
  - 아이폰 사파리를 위해 Fullscreen API는 쓰지 않는다. 카카오 로고(왼쪽 아래)를 가리지 않는다.

- [ ] **Step 1: 테스트 작성**
  - `tests/ui.checks.js`(가짜 `kakao`: `maps.Map`·`LatLng`·`LatLngBounds`·`CustomOverlay`·`Polyline`을 흉내 내고 만든 객체와 `relayout`·`setBounds` 호출을 기록한다. 키는 `window.NAMHAE_KAKAO_KEY = 'test-key'`):
    - `ui: map sdk only when map opened`: `startup` 뒤 `showPage('now')`에서는 로더 호출 0번. `showPage('map')` 뒤 1번이고 인자가 `kakaoSdkUrl('test-key')`다. `showPage('now')`, `showPage('map')`을 다시 해도 1번.
    - `ui: map view only on map tab`: `showPage('now')`에서 `#bus-map`이 보이지 않고, `showPage('map')`에서 보인다.
    - `ui: map shows route`: `setStops('남해공용터미널', '상주')` 뒤 `showPage('map')`. Polyline이 1개 이상이고, 그 경로에 두 정류장 좌표가 들어 있으며, `strokeColor`가 `#bus-map`에서 계산한 `--accent`와 같다. `setBounds`가 불렸다.
    - `ui: map falls back without key`: 키 `''`이면 로더를 부르지 않고 `#bus-map`에 지명 목록이 보인다.
    - `ui: map falls back on loader failure`: 로더가 거부하면 지명 목록이 보인다.
    - `ui: map full screen opens and closes`: ⛶를 누르면 `#bus-map`의 `getBoundingClientRect()`가 `(0, 0, innerWidth, innerHeight)`(오차 1px)이고 ✕가 보이며 `relayout`이 불렸다. ✕를 누르고 `popstate`를 기다리면 원래 크기로 돌아오고 해시는 `#map`이며 `relayout`이 다시 불렸다.
    - `ui: map full screen closes on back`: ⛶ 뒤 `history.back()`, `popstate`를 기다리면 닫혀 있다.
    - `ui: approx stop labelled`: `상가`를 출발로 고르면 그 이름표 내용이 `상가 (대략 위치)`로 시작한다.
  - `tests/test_build.py`:
    - `test_site_has_kakao_key`: `build_site` 결과에 `window.NAMHAE_KAKAO_KEY = `가 `app.js` 코드보다 앞에 있고 값이 `config/kakao.json`과 같다.
    - `test_site_has_no_leaflet`: 결과에 `leaflet`(대소문자 무시)과 `tile.openstreetmap.org`가 없다.
- [ ] **Step 2: 실행** — Python 테스트가 실패하는지 확인한다. 컨트롤러가 UI 테스트가 실패하는지 확인한다.
- [ ] **Step 3: 구현**
- [ ] **Step 4: 실행** — Python `OK`, 엔진 `PASS`, UI `PASS`. 사용자가 키를 주면 컨트롤러가 `config/kakao.json`에 넣고, `http://localhost:8765/#map`에서 실제 카카오 지도·경로 선·전체 화면을 확인한다.
- [ ] **Step 5: 커밋** — `feat(ui): Kakao map view with route highlight and full-screen button`

### Task 9B: 홈 화면 앱

**Files:**
- Modify: `scripts/build.py`, `src/index.html`, `src/app.js`, `tests/test_build.py`, `tests/ui.checks.js`
- Create: `scripts/make_icons.py`, `assets/icon-192.png`, `assets/icon-512.png`, `assets/apple-touch-icon.png`, `src/sw.js`

**Interfaces:**
- Consumes: Task 7의 `build_site`.
- Produces:
  - `make_icons(out_dir) -> list[Path]` (`scripts/make_icons.py`, 표준 라이브러리 `zlib`·`struct`만 사용): 192·512·180px PNG 3개를 만든다.
    - 바탕은 `#1769E0`이다.
    - 가운데에 흰색 버스 모양을 그린다: 둥근 사각형 몸체, 창 두 개, 바퀴 두 개.
    - 만든 파일은 커밋한다.
  - `build_site`는 `site/`에 다음 파일도 쓴다.
    - `manifest.webmanifest`
    - `sw.js`
    - `icon-192.png`, `icon-512.png`, `apple-touch-icon.png`
  - `build_site`는 `<head>`에 다음을 넣는다.
    - `<link rel="manifest" href="manifest.webmanifest">`
    - `<meta name="theme-color" content="#1769E0">`
    - `<link rel="apple-touch-icon" href="apple-touch-icon.png">`
    - `<meta name="apple-mobile-web-app-capable" content="yes">`
    - `<meta name="apple-mobile-web-app-title" content="남해 버스">`
  - 매니페스트:
    - `name`·`short_name` `"남해 버스"`, `lang` `"ko"`, `start_url` `"./#now"`, `scope` `"./"`
    - `display` `"standalone"`, `background_color` `"#F5F8FC"`, `theme_color` `"#1769E0"`
    - 아이콘 192·512(`purpose` `"any"`)
  - `src/sw.js`:
    - 캐시 이름은 `namhae-bus-<빌드한 index.html의 sha256 앞 12자>`다. `build_site`가 `sw.js`의 `__CACHE_VERSION__`을 바꿔 넣는다.
    - 설치 때 `./`, `./index.html`, 매니페스트, 아이콘을 저장한다.
    - 같은 출처의 페이지 요청은 네트워크를 먼저 쓰고, 실패하면 저장본을 쓴다.
    - 카카오맵 SDK와 지도 타일(`dapi.kakao.com`, `*.daumcdn.net` 등 다른 출처 요청)은 가로채지 않고 저장하지 않는다. 오프라인이면 [지도]는 지명 목록을 보인다.
    - 활성화 때 이전 이름의 캐시를 지운다.
  - `app.js`: `'serviceWorker' in navigator`이고 (`location.protocol === 'https:'` 또는 `location.hostname === 'localhost'`)일 때만 `navigator.serviceWorker.register('sw.js')`를 부른다. 그래서 파일로 연 테스트와 조각에서는 등록하지 않는다.
  - `window.NamhaeBus.app.homeHintNeeded({ userAgent, standalone, dismissed }) -> boolean`: 아래가 모두 맞을 때만 true다.
    - `userAgent`가 `/iPhone|iPad|iPod/`에 맞는다.
    - `standalone`이 false다(`navigator.standalone === true`나 `matchMedia('(display-mode: standalone)').matches`면 true).
    - `dismissed`가 false다.
  - 홈 화면 안내 `#home-hint`:
    - true면 요약 줄 위에 보인다. 문구는 "홈 화면에 추가하면 앱처럼 열 수 있어요. 아래 공유 버튼을 누르고 '홈 화면에 추가'를 고르세요."다.
    - [닫기]를 누르면 `namhae-bus.homeHintDismissed`를 `"1"`로 저장하고 숨긴다.

- [ ] **Step 1: 테스트 작성**
  - `tests/test_build.py`:
    - `test_site_has_app_files`:
      - `build_site` 뒤 `site/manifest.webmanifest`가 JSON이고, 위 필드 값이 정확히 같다.
      - `site/sw.js`에 `__CACHE_VERSION__`이 남아 있지 않고, `namhae-bus-` 뒤에 16진수 12자가 있다.
      - 세 아이콘이 PNG 서명으로 시작하고 IHDR 크기가 192·512·180이다.
      - `site/index.html`의 `<head>`에 위 다섯 태그가 있다.
    - `test_make_icons_sizes`: 임시 폴더에 `make_icons` 결과 3개가 있고 크기가 맞는다.
  - `tests/ui.checks.js`:
    - `ui: home hint rules`: `homeHintNeeded`가 아이폰·비독립·미닫음에서 true다. 안드로이드 UA, `standalone: true`, `dismissed: true`에서는 각각 false다.
    - `ui: home hint dismiss`: 안내를 보이게 한 뒤 [닫기]를 누르면 숨겨지고 저장값이 `"1"`이다.
- [ ] **Step 2: 실행** — Python 테스트가 실패하는지 확인한다. 컨트롤러가 UI 테스트가 실패하는지 확인한다.
- [ ] **Step 3: 구현**
- [ ] **Step 4: 실행** — Python `OK`, 엔진 `PASS`, UI `PASS`. 컨트롤러가 `python -I -m http.server --directory site 8765`로 `site/`를 띄우고 `http://localhost:8765/`를 브라우저에서 열어 다음을 확인한다.
  - 두 번째 로드에서 `navigator.serviceWorker.controller`가 있다.
  - 서버를 끈 뒤 다시 열어도 화면이 나온다.
- [ ] **Step 5: 커밋** — `feat: home-screen app (manifest, icons, offline cache, iPhone hint)`

### Task 9D: 짧은 글자, 이모티콘 대신 SVG 아이콘 (Task 9C보다 먼저 한다)

**Files:**
- Modify: `src/index.html`, `src/app.js`, `data/timetables.json`(`meta.notes`의 `text`만), `tests/ui.checks.js`, `tests/test_build.py`, `tests/test_data.py`(안내 글을 확인하는 곳만)

**Interfaces:**
- Consumes: Task 7~9B의 화면.
- Produces: 설계 13절의 문구와 아이콘 8개(배치와 크기는 Task 9E, 움직임은 Task 9C). 아이콘은 `src/index.html`의 `<template id="ico-…">`에 있고 `app.js`의 `icon(name)`이 복사본을 준다. 버튼 id(`open-settings`, `close-settings`, `map-full`, `swap-stops`, `locate-me`)와 공개 함수는 그대로다. 갈 수 없을 때의 도움말은 [지금 버스]와 [전체 시간표]에 모두 나온다.

- [ ] **Step 1: 테스트 작성** — 지금 문구를 확인하는 테스트를 13절의 새 문구로 바꾸고 다음을 더한다.
  - `ui: no emoji in any screen`: 지금 버스, 전체 시간표, 지도(보통·크게), 펼친 칸, 설정, 막차가 지난 때, 갈 수 없는 쌍에서 화면 글자와 `aria-label`, `placeholder`에 이모티콘·기호·화살표(U+2190–U+2BFF, U+FE0F, U+1F000–U+1FAFF)가 없다.
  - `ui: icon buttons`: 설정, 설정 닫기, 내 위치에서 출발, 반대 방향, 크게 보기, 지도 닫기 버튼은 보이는 글자가 없고, `svg[aria-hidden="true"]` 하나와 정확한 `aria-label`이 있고, 44px 이상이다.
  - `ui: information icons`: 다음 버스에 아이콘과 읽히는 글자 `다음 버스`가 한 번만 있고, 막차와 돌아오는 막차 제목에 아이콘이 있다.
  - `ui: short words`: 직행 카드 `직행 · N분`, 환승 카드 두 줄, 막차 제목 `막차`·`돌아오는 막차`, 시각 줄 `HH:MM 출발 · HH:MM 도착`이 정확하다.
  - `ui: no-route help on both screens`: 갈 수 없는 쌍에서 두 화면 모두 `남해공용터미널이나 지족까지 먼저 찾아보세요`를 보인다.
  - 가장 큰 글자에서 360px 폭의 가로 넘침 테스트와 44px 테스트는 그대로 통과한다.
- [ ] **Step 2: 실행** — 컨트롤러가 UI 테스트가 실패하는지 확인한다.
- [ ] **Step 3: 구현**
- [ ] **Step 4: 실행** — UI `PASS`, 엔진 `PASS`, Python `OK`. 컨트롤러가 375px 폭에서 모든 화면을 눈으로 확인한다.
- [ ] **Step 5: 커밋** — `feat(ui): short wording and line icons instead of emoji`

### Task 9E: 작은 크기와 둥근 모서리 (Task 9D 다음, Task 9C보다 먼저 한다)

**Files:**
- Modify: `src/index.html`, `src/app.js`, `tests/ui.checks.js`

**Interfaces:**
- Consumes: Task 9D의 아이콘 버튼과 문구.
- Produces: 설계 6항과 9항의 크기, 둥근 모서리(`--round: 12px`, `--round-card: 16px`, 배지 `999px`), 한 줄짜리 출발·도착·시각, 새 세그먼트 모양. 세그먼트의 파란 표시는 `.segment-mark` 하나이고 `placeMark(segments, column)`이 고른 칸에 놓는다(미끄러짐은 Task 9C). id, 역할, 공개 함수는 그대로다.

- [ ] **Step 1: 테스트 작성** — `tests/ui.checks.js`
  - `ui: tap targets`를 바꾼다: 상자 높이 대신 `elementFromPoint`로 누를 수 있는 범위를 재서 모든 버튼·탭·입력 칸이 네 글자 크기에서 세로 44px 이상(반올림 1px 허용)이고, 범위끼리 겹쳐 엉뚱한 버튼이 눌리지 않는다.
  - `ui: compact controls`: 보통 글자에서 버튼과 세그먼트의 보이는 높이는 36px, 세그먼트 글자는 14px, 입력 칸 글자는 16px다. 세그먼트 폭은 글자에 맞고 화면 폭보다 좁다. 360px 폭과 가장 큰 글자에서 세 화면 이름이 한 줄에 들어간다.
  - `ui: one-line fields`: 출발·도착·시각마다 이름표, 칸, 버튼의 세로 가운데가 같다. 칸은 12em 이하다. 추천 목록은 그 줄 아래에 전체 폭으로 나오고 다음 칸을 가리지 않는다.
  - `ui: compact cards`: 보통 글자에서 직행 카드(안내 없음) 높이가 96px 이하이고 박스 사이는 8px다. 남은 시간 18px, 시각 16px, 나머지 14px다.
  - `ui: segment mark`: 세 화면과 네 글자 크기에서 고른 칸과 표시의 위치·폭이 같다(360px 폭에서도).
  - `ui: rounded corners`: 보이는 버튼, 입력 칸, 추천 줄, 지도 틀은 12px, 버스 카드와 설정 창은 16px, 배지는 999px다. 카드와 지도는 화면 끝에서 8px 떨어지고 카드 글줄은 `#summary`와 같은 왼쪽 세로줄에 있다. 큰 지도는 0px이고 화면을 꽉 채운다.
- [ ] **Step 2: 실행** — 컨트롤러가 UI 테스트가 실패하는지 확인한다.
- [ ] **Step 3: 구현**
- [ ] **Step 4: 실행** — UI `PASS`, 엔진 `PASS`, Python `OK`. 컨트롤러가 375px 폭에서 모든 화면과 실제 카카오맵(로고, 모서리)을 확인한다.
- [ ] **Step 5: 커밋** — `feat(ui): compact controls and cards with rounded corners`

### Task 9C: 화면 움직임

**Files:**
- Modify: `src/index.html`, `src/app.js`, `scripts/run_ui_tests.sh`, `tests/ui.checks.js`

**Interfaces:**
- Consumes: Task 7의 `showPage`, Task 8의 `updateResults`·`updatePlanner`, Task 9A의 지도 전체 화면.
- Produces: 설계 12절의 움직임. CSS `@keyframes`와 `transition`만 쓰고 `opacity`, `transform`, `scale`, 색만 움직인다.
  - 버튼 움직임도 12절의 표를 따른다. 누르는 동안의 모양은 `:active`로 만든다(아이폰 사파리는 `touchstart` 듣는 곳이 있어야 `:active`를 적용한다). `:hover` 색은 `@media (hover: hover)` 안에 둔다.
  - 누른 상태와 아이콘 움직임은 `docs/superpowers/specs/2026-12-22-namhae-bus-icons.html`의 press state, icon motion 부분을 옮긴다. `playIcon(svg)` 하나가 `play` 클래스를 다시 붙인다. 위치를 찾는 동안에는 `busy` 클래스를 쓴다. 다음 버스·막차·돌아오는 막차는 `IntersectionObserver`로 처음 보일 때 한 번 움직인다.
  - 세그먼트와 글자 크기는 Task 9E의 `placeMark`에 같은 파일의 `slideMark` 움직임을 더한다. 두 곳이 같은 함수를 쓴다.
  - 지도 화면과 지도 전체 화면은 `opacity`만 움직인다. 지도 크기 계산(`relayout`)이 어긋나지 않게 하기 위해서다.
  - 카드 목록은 출발·도착·시각이 바뀌어 다시 그릴 때만 `enter` 클래스를 받는다. 1분 갱신과 앱 시작 때는 받지 않는다.
  - `hidden`, `aria-*`, 초점은 지금처럼 바로 바뀐다. 움직임이 끝나기를 기다리는 코드를 두지 않는다.
  - `run_ui_tests.sh`는 `REDUCED_MOTION=1`이면 Chrome에 `--force-prefers-reduced-motion`을, 아니면 `--force-prefers-no-reduced-motion`을 넘긴다. 이 컴퓨터는 Windows의 애니메이션 표시가 꺼져 있어서, 넘기지 않으면 보통 실행도 동작 줄이기로 돈다.

- [ ] **Step 1: 테스트 작성** — `tests/ui.checks.js`. 움직임은 `getAnimations()`로 확인하고, `matchMedia('(prefers-reduced-motion: reduce)').matches`면 모든 기대값이 0개다.
  - `ui: cards enter on a new trip`: `setStops`로 경로를 바꾸면 앞의 4장이 움직이고, 다섯째 장은 움직이지 않으며, 가장 늦은 `endTime`이 320ms 이하다.
  - `ui: minute refresh does not animate`: 시계를 1분 옮기고 `refresh()`를 부르면 카드의 움직임이 0개다.
  - `ui: startup does not animate`: 저장된 출발·도착으로 `startup`하면 카드의 움직임이 0개다.
  - `ui: every button has a press motion`: 모든 화면의 `button`, `a`, `[role="option"]`(지도 SDK 안은 빼고)에 `scale` 전환이 있고 0.2초를 넘지 않는다. 각 요소에 맞는 `:active` 규칙이 `scale`을 바꾼다.
  - `ui: segment mark slides`: 누르거나 화살표 키로 옮기면 `segment-slide`가 한 번 움직이고, 움직이는 중에 다시 누르면 그 자리에서 시작한다. 앱을 열 때와 같은 칸을 다시 누를 때는 움직이지 않는다.
  - `ui: icons move once per press`: 반대 방향을 누르면 그 아이콘이, 설정을 열면 닫기 아이콘이, 닫으면 설정 아이콘이, 지도를 크게 하고 닫으면 닫기와 크게 보기 아이콘이 움직이고 되풀이하지 않는다. 두 번 누르면 처음부터 다시 움직인다. `refresh()`는 아무 아이콘도 움직이지 않는다.
  - `ui: place icon while locating`: 위치를 찾는 동안에만 핀이 되풀이하고, 성공·거부·시간 초과 뒤에는 멈춘다.
  - `ui: swap moves both fields`: [반대 방향]을 누르면 두 칸이 서로 반대쪽으로 움직이고 값은 바로 바뀐다.
  - `ui: changed field is marked`: [지금], 최근 도착지, 누른 [내 위치에서 출발]이 바꾼 칸만 물든다. 앱을 열 때 위치로 채운 칸은 물들지 않는다.
  - `ui: screens and planner animate on open only`: 세그먼트로 연 화면, [바꾸기]로 연 칸, 연 설정 창에 움직임이 있다. 닫으면 같은 순간에 `hidden`(설정은 `open === false`)이다.
- [ ] **Step 2: 실행** — 컨트롤러가 UI 테스트가 실패하는지 확인한다.
- [ ] **Step 3: 구현**
- [ ] **Step 4: 실행** — UI `PASS`가 보통 실행과 `REDUCED_MOTION=1` 실행에서 모두 나온다. 엔진 `PASS`, Python `OK`. 컨트롤러가 브라우저에서 375px 폭으로 세 화면, [바꾸기], 지도 전체 화면을 눌러 본다.
- [ ] **Step 5: 커밋** — `feat(ui): icon, button and screen motion that respects reduced motion`

### Task 10: Pages 자동 배포

**Files:**
- Create: `.github/workflows/pages.yml`
- Modify: `scripts/run_js_tests.sh`, `scripts/run_ui_tests.sh`, `scripts/crop_image.sh`(`CHROME`·`PYTHON` 환경 변수, Linux 경로)
- Modify: `tests/test_build.py`

**Interfaces:**
- Consumes: Task 7의 `build_site`(Task 9B의 앱 파일 포함).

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

모든 작업 뒤 전체 테스트를 다시 돌리고 `dist/namhae-bus.html`을 다시 빌드해 커밋한다. PR을 열고, 사용자가 확인하면 병합한다. 병합 뒤 Pages 배포가 끝나면 사용자가 폰에서 열자마자 내 위치, 지도 전체 화면, 정류장 추천, 글자 크기, 홈 화면 추가를 확인한다.
