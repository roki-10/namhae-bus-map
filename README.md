# 남해 버스

[남해 버스 열기](https://roki-10.github.io/namhae-bus-map/)

출발 정류장과 도착 정류장을 고르면 남해군 농어촌버스의 다음 차와 막차를 찾을 수 있습니다. 하루 전체 시간표를 보거나 지도에서 경로를 확인할 수도 있습니다. 남해군이 공개한 시간표를 기준으로 안내하며, 추정한 시각은 화면에 따로 표시합니다.

## 시간표 바꾸기

남해군 시간표 원본을 로컬의 `source-images/`에 두고 `data/timetables.json`을 수정합니다. 먼저 `meta.sources`에 출처 주소와 개정일을 반영합니다.

- **경로**를 `patterns`에 운행 방향과 정류장 순서대로 기록합니다. 노선 번호는 `030`처럼 앞자리 0까지 보존합니다. 같은 번호라도 경유지가 다르면 경로를 나눕니다. 정차 여부가 불확실한 곳은 경로에 넣지 않습니다.
- **운행**은 여러 표에 걸쳐 있어도 한 편당 `trips`에 한 번만 넣습니다. `pattern`으로 경로를 지정하고 `times`의 각 칸을 `stops`와 일대일로 맞춥니다. 원본에 적힌 시각은 24시간제 `HH:MM`으로 옮깁니다. 처음과 끝에는 반드시 원본 시각이 있어야 하며, 중간 시각은 순서대로 증가해야 합니다.
- **정차는 확실하지만 시각이 없는 곳**에만 `null`을 씁니다. 추정 시각을 직접 채우지 않습니다.
- **안내 문구**는 `meta.notes`에 적습니다. 예를 들어 지족에서 700번이 802번으로 바뀌어도 계속 타고 갈 수 있다는 안내는 `700-out`에 해당합니다. `pattern`과 `stop`으로 적용 대상을 지정하고 해당하지 않는 쪽은 `null`로 둡니다. `text`에는 승객에게 알릴 사실만 씁니다. 원본이 모호하거나 시각이 서로 맞지 않으면 검토할 내용을 풀 리퀘스트에 남깁니다.

### 정류장 다시 만들기

전국 버스 정류장 CSV를 CP949 인코딩 그대로 `stops_download/station20261109.csv`에 놓고 저장소 최상위 폴더에서 실행합니다.

```bash
python -I scripts/build_stops.py stops_download/station20261109.csv
```

이 명령은 `data/stops.json`을 다시 씁니다. 합쳐진 정류장, 위치를 찾지 못한 정류장, 같은 이름의 후보가 1km 넘게 떨어진 곳을 출력합니다. 앞뒤 정류장과 대조하고, 이름이 다르거나 동명이어서 구분이 필요하면 `data/stop-names.json`에 CSV 이름이나 `csv_ids`(모바일단축번호)를 지정한 뒤 다시 실행합니다. 위치를 확인할 수 없다면 좌표를 비워 둡니다.

원본과 대조한 뒤 개정으로 바뀐 노선, 시각, 안내 문구를 `tests/test_data.py`의 기대값에도 반영합니다. 아래 검사를 마치면 변경한 시간표와 정류장 JSON을 함께 커밋합니다. **`source-images/`, 정류장 CSV, 배포 결과물인 `site/`는 커밋하지 않습니다.**

## 검사하기

저장소 최상위 폴더에서 Python과 Bash로 실행합니다. Python 검사는 표준 라이브러리만 사용합니다. CSV가 없으면 원본 CSV를 읽는 두 검사만 건너뜁니다.

브라우저 검사에는 Chrome이 필요합니다. Windows의 Git Bash에서는 기본 Chrome 설치 경로와 `python`을 씁니다. 다른 경로를 쓸 때는 `CHROME`과 `PYTHON`에 실행 파일 경로를 지정합니다. 공백이 있는 경로는 따옴표로 감쌉니다. Ubuntu에서는 먼저 한글 글꼴을 설치하고 Chrome 실행 파일을 지정합니다.

```bash
sudo apt-get update
sudo apt-get install -y fonts-noto-cjk
export CHROME=google-chrome
```

준비가 끝나면 두 환경 모두 다음 명령으로 검사합니다.

```bash
python -I -m unittest discover -s tests -p "test_*.py"
bash scripts/run_js_tests.sh
bash scripts/run_ui_tests.sh
REDUCED_MOTION=1 bash scripts/run_ui_tests.sh
bash scripts/run_pair_check.sh
```

화면 검사는 360×800 프레임에서 기본 동작과 모션 줄이기 설정을 각각 확인합니다.

정류장 쌍 검사는 서로 다른 두 정류장 사이의 가는 길과 오는 길을 따로 셉니다. `PAIRS`는 전체 쌍 수입니다. 하루 동안 출발하는 버스를 모두 검색해 직행이나 한 번의 환승으로 갈 수 있는 쌍은 `CONNECTED`로 셉니다. 이 조건에 맞는 경로가 하나도 없으면 `UNREACHABLE`로 세고 처음 10쌍까지 예로 보여 줍니다. 이런 쌍이 있어도 검사는 통과할 수 있습니다.

같은 버스가 출발 정류장에 여러 번 서면 탈 수 있는 때마다 경로를 따로 찾습니다. 이렇게 찾은 하루치 경로를 첫차·막차 안내와 하루 시간표에 대조합니다. 출발 시각은 화면에 표시하는 시각을 기준으로 합니다.

| 검사 항목 | 정류장 쌍을 세는 조건 |
| --- | --- |
| `overallBeforeDirect` | 직행 막차가 있는데 환승까지 포함한 전체 막차가 그보다 먼저 출발하거나 표시되지 않습니다. |
| `lastNotLatest` | 전체 막차보다 늦게 출발하는 경로가 있거나, 경로가 있는데도 전체 막차가 표시되지 않습니다. |
| `firstNotEarliest` | 첫차보다 일찍 도착하는 경로가 있거나, 경로가 있는데도 첫차가 표시되지 않습니다. |
| `dayListUnsorted` | 하루 시간표에서 먼저 출발하는 차가 나중에 출발하는 차보다 뒤에 나옵니다. |
| `dayMissing` | 중복되거나 다른 경로보다 불리한 경로를 걸러 낸 뒤 남은 경로 중 하나라도 하루 시간표에서 빠졌습니다. |

`MISMATCH`는 이 다섯 수의 합입니다. 한 쌍이 여러 항목에 해당하면 항목마다 한 번씩 셉니다. 합이 0보다 크면 검사가 실패하고 항목별 건수와 예시를 최대 3쌍씩 출력합니다.

## GitHub Pages 배포

저장소의 **Settings → Pages → Build and deployment**에서 배포 소스를 **GitHub Actions**로 설정합니다. 이후에는 [Pages 워크플로](.github/workflows/pages.yml)가 다음 순서로 실행됩니다.

- 풀 리퀘스트에서는 `test`만 실행합니다.
- `main`에 푸시하면 `test`가 통과한 뒤 `build`가 `python -I scripts/build.py`를 실행합니다. 생성한 `site/`만 Pages 아티팩트로 올립니다.
- `deploy`가 이 아티팩트를 `github-pages` 환경에 배포합니다. 배포 중에는 다음 배포가 기다립니다. 배포만 실패했다면 해당 작업을 다시 실행해 같은 아티팩트를 사용할 수 있습니다.

`config/kakao.json`의 카카오 JavaScript 키는 등록된 도메인에서만 사용할 수 있는 공개 키입니다. 새 도메인에서 지도를 제공하려면 먼저 **Kakao Developers**에서 해당 앱의 허용 도메인에 새 도메인을 추가합니다.
