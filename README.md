# 남해 버스 지도

남해군 농어촌버스 8개 시간표에서 출발·도착 정류장 사이의 직행과 한 번 갈아타는 경로를 찾습니다. `지금 버스`에서 남은 시간과 막차를 확인하고, `전체 시간표`에서 하루 운행을 출발 시각순으로 볼 수 있습니다. [남해 버스 지도 열기](https://roki-10.github.io/namhae-bus-map/)

## 시간표 갱신

1. 남해군청의 원본 시간표 이미지를 `source-images/`에 두고 원본 해상도로 확인합니다. 설천선처럼 큰 이미지는 `bash scripts/crop_image.sh <이미지> <x> <y> <w> <h> <배율> <출력.png>`로 잘라 읽을 수 있습니다. `data/timetables.json`의 `meta.sources`에 군청 페이지 순서대로 노선, 개정 표기, 이미지 주소를 기록합니다. 문의처가 노선마다 다르면 노선별 안내에도 남깁니다.
2. 해당 번호의 노선도 순서대로 `patterns`에 정류장을 적습니다. `route`는 `030`, `201-1`처럼 앞자리 0과 하이픈까지 인쇄 표기를 따릅니다. 패턴 ID 형식은 `<번호>-<out|in|loop>[-HHMM]`입니다. 순환 구간에서 같은 정류장을 다시 지나면 방문 순서대로 모두 적습니다.
3. `trips`의 각 `times` 배열은 패턴의 정류장과 하나씩 대응합니다. 인쇄 시각은 `HH:MM`으로 적고 방문 순서대로 증가하는지 확인합니다. 노선도에 있고 시각 칸이 비어 있으면 `null`로 둡니다. 노선도에 없는 정류장은 패턴에서 뺍니다. 화살표가 붙은 시각은 노선도 순서를 확인해 해당 정류장에 배정합니다.
4. 한 차의 운행이 표 두 줄에 걸치면 한 운행으로 합칩니다. 같은 번호의 버스가 같은 정류장에 같은 인쇄 시각으로 두 이미지에 나오면 같은 운행으로 보고 인쇄 시각을 합칩니다. 두 이미지의 시각이 다르면 해당 번호의 노선도가 있는 이미지의 시각을 쓰고 근거를 `meta.notes`에 남깁니다.
5. 번호와 색이 어긋나는 등 애매한 표기와 같은 차량으로 이어 타는 안내는 `meta.notes`에 `{pattern, stop, text}` 형식으로 기록합니다. 패턴 전체에 붙는 안내는 `stop: null`을 씁니다. 경로 검색은 양쪽 버스의 인쇄 시각이 있는 정류장에서 최소 5분을 두고 한 번 갈아타는 경우까지 찾습니다.
6. 같은 장소는 기존 정류장 이름을 씁니다. 동명 정류장의 CSV 후보들이 1km 넘게 떨어져 있고 각 노선의 앞뒤 정류장이 서로 다른 후보를 가리키면 `신기(남면)`처럼 면 이름을 붙여 구분합니다. 시간표와 CSV의 이름이 다르면 `data/stop-names.json`에 대응을 추가합니다. 좌표를 확정하기 어려운 곳은 위치 미확인으로 둡니다.

시간표와 정류장 이름을 수정한 뒤 공식 CSV로 `data/stops.json`을 다시 만들고, 검토자가 원본 이미지와 한 줄씩 대조합니다. 원본 이미지와 CSV는 로컬에 보관합니다.

```bash
python -I scripts/build_stops.py stops_download/station20261109.csv
python -I scripts/build.py
```

## 테스트

```bash
python -I -m unittest discover -s tests -p "test_*.py"
bash scripts/run_js_tests.sh
bash scripts/run_ui_tests.sh
bash scripts/run_pair_check.sh
```

브라우저 스크립트에서 실행 파일 경로가 다르면 `CHROME`과 `PYTHON` 환경 변수로 지정합니다. `stops_download/station20261109.csv`가 없으면 공식 CSV가 필요한 Python 테스트 두 개를 건너뜁니다. 나머지 Python 테스트와 브라우저 테스트는 저장소의 데이터로 실행합니다.

전수 점검은 모든 출발·도착 정류장 쌍에서 첫차, 막차, 전체 시간표의 정렬과 빠진 승차 회차를 확인합니다. `UNREACHABLE`은 직행이나 한 번 갈아타기로 연결되지 않는 쌍의 수이고, 검증 통과 기준은 `MISMATCH 0`입니다.

## 배포

빌드를 다시 실행한 뒤 `dist/namhae-bus.html`을 변경분과 함께 커밋합니다. GitHub 저장소의 **Settings → Pages → Source**를 **GitHub Actions**로 설정합니다. `.github/workflows/pages.yml`은 PR에서 Python·엔진·UI 테스트를 실행합니다. `main`에 푸시하면 같은 테스트가 통과한 뒤 정식 HTML 문서인 `site/index.html`을 빌드해 Pages에 배포합니다. `pages` 그룹에서는 한 번에 하나의 배포가 실행되며 진행 중인 배포는 계속됩니다.
