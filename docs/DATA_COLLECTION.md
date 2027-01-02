# 공단 데이터 수집 운영 가이드

<!-- SOFTM-NHIS-COLLECTION-DOC START 날짜:20260903 : GitHub Actions 수집 종류·주기·호출·완료 판정을 한 문서에서 확인하고 변경 시 함께 갱신 -->

## 수집 구조

```text
GitHub Actions
  → 공공데이터 API·원본 파일·공단 공개 사진 페이지 수집
  → scripts/sync_nhis_static.py 정규화
  → data/nhis 및 source-data 저장
  → npm run check
  → github-actions[bot] 커밋·푸시
  → GitHub Pages에서 두 지도에 제공
```

공단 상세·사진 수집에 Vercel을 사용하지 않는다. 브라우저도 공공데이터 API를 직접 호출하지 않으며, 두 지도는 GitHub Pages의 정적 JSON을 읽는다.

## 워크플로

| 항목 | 값 |
|---|---|
| 워크플로 이름 | `Refresh NHIS static data` |
| 실행 제목 | 수동 실행은 mode·scope·기관·shard, 자동 실행은 주기·범위를 표시 |
| 파일 | `.github/workflows/refresh-nhis-static.yml` |
| 실행 환경 | GitHub-hosted `ubuntu-latest` |
| 수집기 | `scripts/sync_nhis_static.py` |
| 필수 Secret | `DATA_GO_KR_SERVICE_KEY` |
| 동시 실행 | `nhis-static-refresh` 그룹에서 한 번에 하나 |
| 실행 제한시간 | 350분 |
| 자동 커밋 범위 | `data/nhis`, `source-data` |

Actions 목록의 `WORKFLOW` 열은 공통 워크플로 이름을 표시하고 `TITLE` 열은 실행별 목적을 표시한다. `run-name`은 새 실행부터 적용되며 이미 시작된 실행 제목은 바뀌지 않는다. <!-- SOFTM-NHIS-RUN-NAME 날짜:20260903 : 같은 워크플로의 여러 실행을 제목으로 구분하는 방법을 기록 -->

공개 사이트의 `data-status.html`에서는 배포된 `manifest.json`·변경 기록·체크포인트로 수집률과 샤드 경과를 표시하고, GitHub 공개 API로 최근 Actions 8회의 대기·실행·성공·실패 상태를 표시한다. 진행 중일 때만 90초 뒤 다시 확인하며 API 조회가 실패해도 배포된 정적 수집 현황은 계속 제공한다. <!-- SOFTM-DATA-STATUS 날짜:20260910 : 공개 반영 완료 자료와 현재 실행 상태를 한 페이지에서 구분해 확인 -->

| 실행 예 | Actions `TITLE` 표시 |
|---|---|
| 사진 제외 전체 수동 수집 | `NHIS 수동 · mode=full · scope=catalog,details,evaluations · 기관=전체 · shard=14` |
| 특정 기관 사진 수동 수집 | `NHIS 수동 · mode=institution · scope=photos · 기관=24119001267 · shard=14` |
| 매일 증분 자동 수집 | `NHIS 자동 · 매일 증분 · scope=all` |
| 매일 순환 자동 수집 | `NHIS 자동 · 매일 순환 · scope=details,photos` |
| 월간 원본 자동 수집 | `NHIS 자동 · 월간 원본 · scope=catalog,evaluations` |

## 수집 데이터와 저장 위치

| 범위 | 수집·생성 내용 | 외부 출처 | 저장 위치 |
|---|---|---|---|
| `catalog` | 기관명, 주소, 전화, 지역, 지정일, 급여종류, 정원 | 기관 검색 API·시설별 현황 XLSX | `data/nhis/catalog.json`, `changes.json` |
| `details` | 일반현황, 정원, 인력, 시설, 비급여, 프로그램, 협약, 복지용구, 기타 + 화면 기본정보·근속·CCTV | 시설별 상세조회 API + 공단 공개 상세 페이지의 11·14·19 탭 | `data/nhis/details/NN/{기관기호}.json.gz` | <!-- SOFTM-NHIS-GZIP 날짜:20260903 : 전체 상세 배포 용량이 GitHub Pages 한도를 넘지 않도록 압축 저장 위치 명시 -->
| `evaluations` | 기관·급여별 정기·수시평가 전체 회차의 등급·총점·영역별 평가 | 평가 결과 CSV·수시평가 결과 CSV·주기성 과거 파일 | `data/nhis/evaluations.json`, `evaluation-history/*.json.gz` |
| `photos` | 사진 키, 제목, 날짜, 공단 원본 URL | 공단 공개 사진 페이지 | `data/nhis/photos/NN/{기관기호}.json` |
| 실행상태 | 수집 ID, 실패, 샤드 체크포인트, 최근 결과 | 수집기 자체 생성 | `manifest.json`, `failures/*.json`, `checkpoints/*.json` |
| 원본 | 시설별 현황·평가 원본 | 공공데이터포털 파일 | `source-data/` |

사진 JSON은 사진 메타데이터와 공단 원본 URL을 저장하며 이미지 파일 자체는 저장하지 않는다.

<!-- SOFTM-EVALUATION-HISTORY START 날짜:20261205 : 평가일의 달력연도와 공식 평가회차를 혼동하거나 최신 행만 남기는 재발을 방지 -->

평가 원본은 동일 기관·급여에 여러 평가회차가 있어도 모두 보존한다. `evaluations.json`의 `count`는 평가가 있는 기관 수, `recordCount`는 전체 평가 이력 수, `years`는 `평가구분`에 적힌 공식 평가회차별 건수다. 목록·지도 검색 인덱스는 이 이력에서 선택 급여의 최신 평가를 파생해 사용하며 원본 이력을 삭제하지 않는다.

현재 정기평가 파일은 2021·2023·2024·2025년만 제공하지만 공공데이터포털의 `주기성 과거 데이터`에 보존된 2024-12-31 파일에는 2019·2020년 회차가 포함돼 있다. 최신 파일과 과거 파일을 함께 읽고 기관·급여·평가구분이 같은 행은 최신 공식 파일로 대체한다. 과거 파일의 평가일 오기가 최신 파일에서 정정된 경우 두 평가로 중복시키지 않기 위해서다. 평가일이 2022년인 행은 코로나19로 2022년까지 연장 실시된 `2021년 정기평가`이므로 별도의 2022년 평가회차로 만들지 않는다.

수시평가는 별도 공식 파일 `국민건강보험공단_장기요양기관 수시평가 결과`의 2023~2025년 자료를 합친다. 수시평가는 정기평가 최하위(E등급)·미실시 기관을 다음 해 다시 평가한 결과이고 정기평가와 지표 적용기간·등급결정 기준이 다르므로 `evaluationType: followup`으로 구분한다. 2025년 정기평가는 개편된 4개 영역이지만 2025년 수시평가는 기존 5개 영역 컬럼을 사용하므로 연도만으로 `criteriaVersion`을 결정하지 않고 실제 영역 컬럼으로 판별한다. <!-- SOFTM-EVALUATION-SOURCES 날짜:20261205 : 과거 정기평가와 별도 수시평가를 출처·기준 차이까지 보존 -->

공식 출처:

- 정기평가 및 주기성 과거 파일: `https://www.data.go.kr/data/15104801/fileData.do`
- 수시평가: `https://www.data.go.kr/data/15168158/fileData.do`

네트워크 재수집 없이 보관 중인 공식 CSV로 평가 이력만 다시 생성할 때는 다음 명령을 사용한다.

```bash
python3 scripts/nhis_evaluations.py \
  source-data/nhis_longtermcare_evaluations_20260625.csv \
  data/nhis/evaluations.json \
  --additional-input source-data/nhis_longtermcare_evaluations_20241231.csv \
  --additional-input source-data/nhis_longtermcare_followup_evaluations_20260917.csv
```

월간 수집에서는 `sync_nhis_static.py`가 최신 원본 파일을 확인한 뒤 같은 정규화 모듈을 호출한다. 원본 파일명은 실제 기준일에 맞춰 선택하며 예시 파일명을 고정해서 자동화하지 않는다.

<!-- SOFTM-EVALUATION-HISTORY END -->

<!-- SOFTM-PHOTO-FULL-TITLE START 날짜:20260904 : 공단 목록에서 잘린 제목을 정적 배포 전에 보완하는 추가 호출·재개 규격을 기록 -->

사진 목록의 제목이 `...` 또는 `…`로 끝나면 `detailUrl`의 공단 사진 게시글을 한 번 더 조회해 전체 제목을 저장한다. `title`과 `alt`를 함께 갱신하고 `titleSource: "detail"`로 확인 결과를 기록한다. 게시글의 원래 제목 자체가 줄임표로 끝나는 경우에도 확인한 제목 그대로 보존한다. 추가 요청은 공공데이터 API 호출 수와 별개인 공개 HTML 조회이며 이미지 바이너리는 저장하지 않는다.

이미 수집된 제목만 보완할 때는 다음 명령을 사용한다.

```bash
.venv/bin/python -u scripts/collect_photo_titles.py --workers 3 --backup /tmp/nhis-photo-title-originals
```

최대 3개 동시 요청과 오류 재시도를 사용하고 HTTP 403·429는 중단한다. 재실행은 아직 보완되지 않은 제목만 조회한다. 변경 전 기관 JSON을 지정한 폴더에 보관하고, 처리 중 다른 작업이 바꾼 파일은 덮어쓰지 않는다. 사진 URL·날짜·순서·개수와 기존 manifest·사진 미수집·상세 체크포인트는 유지한다. 별도 `checkpoints/photo-titles.json`의 `status=complete`, `remaining=0`, `failures=[]`로 전체 보완 완료를 판단한다. 게시글에서 제목을 확인할 수 없으면 기존 제목과 사진을 보존하고 실패 기록을 남긴다. 정기 사진 수집에서도 확인할 수 없는 제목 하나 때문에 다른 사진까지 누락하지 않으며 `titleStatus: "unavailable"`로 구분한다. 다른 사진 수집기와 동시에 실행하지 않는다.

<!-- SOFTM-PHOTO-FULL-TITLE END -->

`details`는 공단 페이지 HTML 자체를 저장하지 않는다. 기본정보 탭의 이름·주소·전화·이메일·제공서비스·통합재가·홈페이지·지정/설치일·교통·운영시간·주차·보험·최종변경일과 인력/근속 및 CCTV 표의 셀·병합 정보를 JSON으로 구조화한다. 정원·시설·비급여·프로그램 등은 공식 시설별 상세조회 OpenAPI를 기준으로 결합하므로 브라우저나 Vercel에서 공단을 실시간 호출하지 않는다. <!-- SOFTM-NHIS-OFFICIAL-PAGE 날짜:20260903 : 공단 원문과 정적 스냅샷의 수집 범위를 오해하지 않도록 명시 -->

기관·급여 조합 하나의 `details` 갱신에는 공공데이터 상세 API 최대 9회와 공단 공개 화면 3회가 필요하다. `lastRun.apiCalls`와 `--max-calls`는 공공데이터 API 호출만 집계하며, 공개 화면 요청은 재시도와 짧은 요청 간격을 별도로 적용한다. 상세 규격은 `detailProfile`로 기록하고 값이 바뀌면 예전 전체수집 체크포인트를 이어받지 않는다. <!-- SOFTM-NHIS-OFFICIAL-PAGE 날짜:20260903 : 실행 시간과 체크포인트 초기화 조건을 운영자가 예측하도록 기록 -->

2026-09-03 전체 31,033개 기관 수집 실측에서 비압축 상세는 약 1.1GB였고, 기관별 `.json.gz` 전환 후 상세 디렉토리는 124MB, 전체 `data/nhis`는 146MB였다. 수집기는 이후 상세를 gzip으로 직접 저장하며 비압축 상세 JSON은 Git에 올리지 않는다. <!-- SOFTM-NHIS-GZIP 날짜:20260903 : GitHub Pages 1GB 게시 한도를 넘지 않도록 실제 용량과 운영 기준 기록 -->

## 자동 실행 주기

| 한국 시간 | 주기 | 모드 | 범위 | 최대 API 호출 | 목적 |
|---|---|---|---|---:|---|
| 03:23 | 매일 | `incremental` | `all` | 900 | 변경 기관 증분 수집 |
| 04:41 | 매일 | `rotation` | `details,photos` | 6,800 | 14개 샤드의 상세·사진 순환 갱신 |
| 05:17 | 매월 1일 | `incremental` | `catalog,evaluations` | 300 | 최신 시설·평가 원본 점검 |

예약 실행은 별도 명령이 필요 없다. GitHub가 비활성 저장소의 예약 실행을 중단한 경우 Actions 화면에서 워크플로를 다시 활성화한다.

## 수동 실행 모드

| 모드 | 대상 | 사용 시점 | 체크포인트 |
|---|---|---|---|
| `institution` | 지정 기관기호 | 특정 기관 즉시 확인·재수집 | 사용 안 함 |
| `incremental` | 변경 감지 기관 | 변경분만 수집 | 사용 안 함 |
| `rotation` | 당일 선택된 샤드 | 예약 순환 수집 | 이어받음 |
| `full` | 14개 전체 샤드 | 전체 재수집 | 이어받음 |
| `retry` | 실패 목록의 기관 | 오류 기관 재처리 | 사용 안 함 |

`full`과 `rotation`은 `force=false`일 때 기존 체크포인트 다음부터 이어진다. `force=true`는 체크포인트를 무시하고 처음부터 다시 시작하므로 전체 장기 수집에는 사용하지 않는다.

## 주요 실행 명령

모든 명령은 저장소 루트에서 실행한다.

### 사진 제외 전체 수집

```bash
gh workflow run refresh-nhis-static.yml \
  --repo softm/homecare-nationwide-care-services-map \
  -f mode=full \
  -f scope=catalog,details,evaluations \
  -f shard_count=14 \
  -f force=false
```

### 상세·평가·사진 포함 전체 수집

```bash
gh workflow run refresh-nhis-static.yml \
  --repo softm/homecare-nationwide-care-services-map \
  -f mode=full \
  -f scope=all \
  -f shard_count=14 \
  -f force=false
```

### 특정 기관 상세 수집

```bash
gh workflow run refresh-nhis-static.yml \
  --repo softm/homecare-nationwide-care-services-map \
  -f mode=institution \
  -f scope=details \
  -f institution_id=24121000299 \
  -f service_type=B03 \
  -f force=true
```

위 명령 한 번으로 해당 기관의 OpenAPI 상세와 공단 화면 기본·근속·CCTV가 함께 갱신된다. 사진은 `scope=photos`를 별도로 실행할 때만 갱신된다. <!-- SOFTM-NHIS-OFFICIAL-PAGE 날짜:20260903 : 상세 수집과 사진 수집의 실행 범위를 분리 -->

### 특정 기관 사진 수집

```bash
gh workflow run refresh-nhis-static.yml \
  --repo softm/homecare-nationwide-care-services-map \
  -f mode=institution \
  -f scope=photos \
  -f institution_id=24119001267 \
  -f service_type=B03 \
  -f force=true
```

### 로컬 미수집·과거 상한 사진정보 전체 수집

<!-- SOFTM-NHIS-MISSING-PHOTOS START 날짜:20260904 : 상세 전체 완료 기록을 사진 수집이 재사용해 건너뛰거나 지우지 않도록 실행 경로를 분리 -->

```bash
.venv/bin/python -u scripts/collect_missing_nhis_photos.py --workers 3 --max-photos 0 --refresh-capped
```

- 유효한 사진 JSON이 없는 기관과 과거 10장 상한에 걸렸지만 `collectionComplete`가 없는 기관을 처리한다. 사진이 없다는 전체 조회 결과도 기존 수집 결과로 보존한다.
- `--max-photos 0`은 공단의 `totalPageCount` 마지막 페이지까지 사진 URL·제목·날짜를 모두 저장한다. 이미지 파일은 다운로드하지 않는다.
- 동시 수집은 최대 3개이며 일시적인 통신 오류는 최대 3회 시도한다. HTTP 403·429는 추가 기관 요청을 중지한다.
- 재실행하면 `collectionComplete=true`인 결과를 건너뛰고 미완료 기관부터 이어간다. 같은 실행기의 중복 프로세스는 잠금으로 차단한다. 다른 공단 수집기와 동시에 실행하지 않는다.
- 진행 기록은 `data/nhis/checkpoints/photos-missing.json`, 실패는 `data/nhis/failures/photos.json`이다. 25곳 처리마다와 종료 시 갱신한다.
- `manifest.json`의 `photoCollection`은 이번 실행의 처리·성공·실패·빈 목록 수를 구분하고, `remaining`은 전체 수집 이관이 남은 기관 수다. 기존 상세 `full-00.json`부터 `full-13.json`까지와 상세 완료 정보는 유지한다.
- 전체 완료는 `photoCollection.status=complete`, `photoCollection.remaining=0`, 사진 실패 목록 0건으로 판정한다. 로컬 생성물은 별도 커밋·푸시 전까지 공개 사이트에 반영되지 않는다.

<!-- SOFTM-NHIS-MISSING-PHOTOS END -->

### 실패 기관 상세 재처리

```bash
gh workflow run refresh-nhis-static.yml \
  --repo softm/homecare-nationwide-care-services-map \
  -f mode=retry \
  -f scope=details
```

## 실행 확인

최근 실행 목록을 확인한다.

```bash
gh run list \
  --repo softm/homecare-nationwide-care-services-map \
  --workflow refresh-nhis-static.yml
```

특정 실행의 상태를 확인한다. `RUN_ID`는 `gh run list`의 `ID` 열에 표시되는 실행별 고유 번호다.

```bash
gh run view RUN_ID \
  --repo softm/homecare-nationwide-care-services-map
```

완료될 때까지 기다리고 실패 시 오류 종료코드를 받는다.

```bash
gh run watch RUN_ID \
  --repo softm/homecare-nationwide-care-services-map \
  --exit-status
```

GitHub 화면에서는 `Actions` → `Refresh NHIS static data` → 해당 실행을 연다. 노란 원은 실행 중, 초록 체크는 성공, 빨간 X는 실패 또는 취소를 뜻한다.

## 전체 수집 완료 판정

초록 체크는 해당 실행 회차가 성공했다는 뜻이며 전국 전체 수집 완료를 뜻하지 않을 수 있다. 전체 완료는 원격 `main`의 `data/nhis/manifest.json`에서 판단한다.

| 필드 | 완료 기준 |
|---|---|
| `completedShards` | `0`부터 `13`까지 14개가 모두 존재 |
| `detailCount` | 상세 수집 대상 기관 수에 도달 |
| `failureCount` | 최근 회차 실패 원인을 점검하고 필요한 경우 `retry` 실행 |
| `lastRun.scope` | 요청한 범위와 일치 |
| `lastRun.photoSuccess` | 사진 제외 실행이면 `0` |

원격 매니페스트는 로컬 pull 없이 다음 명령으로 확인할 수 있다.

```bash
gh api \
  -H 'Accept: application/vnd.github.raw+json' \
  'repos/softm/homecare-nationwide-care-services-map/contents/data/nhis/manifest.json?ref=main' \
  | jq '{catalogCount,detailCount,photoManifestCount,evaluationCount,completedShards,lastRun,updatedAt}'
```

## 장기 전체 수집 운영 규칙

1. 전체 실행은 한 회차만 호출한다.
2. 해당 실행이 초록 체크로 끝나고 `github-actions[bot]` 커밋이 `main`에 반영될 때까지 기다린다.
3. 다음 회차는 반드시 그 이후에 호출한다.
4. 실행 중 다음 회차를 미리 예약하면 새 실행이 이전 커밋 SHA에서 시작해 체크포인트를 이어받지 못할 수 있다.
5. 같은 날 여러 전체 실행을 호출하면 워크플로별 8,000회 제한과 별개로 일일 누적 호출량이 증가하므로 운영 호출 예산을 확인한다.
6. 사진 제외 수집은 항상 `scope=catalog,details,evaluations`인지 확인한다.

## 문서 갱신 규칙

다음 항목을 변경하면 이 문서와 `docs/INFRASTRUCTURE.md`, `README.md`, `AGENTS.md`를 함께 검토한다.

- `.github/workflows/refresh-nhis-static.yml`의 cron, mode, scope, 호출 한도, Secret, 실행 단계
- `scripts/sync_nhis_static.py`의 수집 범위, 스키마, 출력 경로, 체크포인트 방식
- `data/nhis/manifest.json`의 완료 판정 필드
- GitHub 저장소명이나 기본 브랜치
- 사진 저장 정책 또는 공단 원본 URL 사용 방식

<!-- SOFTM-NHIS-COLLECTION-DOC END -->

<!-- SOFTM-CARE-CATEGORIES START 날짜:20260904 : 수집 카탈로그와 지도 생성기의 분류 책임을 일치 -->
기본 급여 분류는 `scripts/care_categories.py`를 공용으로 사용한다. 복지용구 B06/C06, 시설 치매전담실 G/M·치매전담형 공동생활가정 S41, 주야간보호 치매전담실 H/I를 해당 기본 급여에 포함한다. 다음 카탈로그 생성부터 같은 분류를 사용하며 기존 상세 JSON·체크포인트·수집 규격은 유지한다. 지도 데이터는 `scripts/build_nationwide_care_services.py`로 두 지도를 함께 재생성한 뒤 `npm run check`를 실행한다. 평가도 같은 수집 JSON에서 두 지도에 함께 연결한다. <!-- SOFTM-DATA-UNIFIED 날짜:20260904 : 별도 평가 JS 재생성을 제거 -->
<!-- SOFTM-CARE-CATEGORIES END -->

<!-- SOFTM-DATA-UNIFIED START 날짜:20260904 : 수집 결과와 지도 목록이 따로 갱신되지 않도록 검색 자료 생성 절차를 고정 -->
## 수집 후 지도 반영

Actions는 수집 완료 후 `npm run build`로 지도 검색자료, 빈자리 인덱스, 요양시설 상세조건 인덱스를 재생성하고 검사한 뒤 `data`와 유형 안내를 함께 반영합니다. 로컬에서 목록·상세·평가를 수집했다면 같은 명령을 실행하고 `npm run check`로 확인합니다. 사진만 변경했다면 기관별 사진 JSON을 직접 읽으므로 검색 인덱스를 다시 만들 필요가 없습니다. <!-- SOFTM-FACILITY-SEARCH-FILTERS 날짜:20261205 : 상세 수집 갱신 뒤 파생 검색조건이 이전 회차에 남지 않도록 단일 빌드에 포함 -->

검색 인덱스의 입력은 `data/nhis`와 `data/hira`입니다. 공단 XLSX·CSV는 수집기의 원본 보관용으로 유지하며 지도 생성기가 직접 읽지 않습니다. `data/care`는 이 수집 자료에서 재생성하는 압축 검색 인덱스입니다. 기관기호·급여별 최신 평가·인력 연결과 기존 기관 누락을 확인하며, 기관 수를 이전 엑셀의 고정 수치에 맞추지 않습니다. 수집 체크포인트·실패 기록은 검색 자료 생성으로 변경하지 않습니다.

심평원 원본을 교체한 경우 `python scripts/import_hira_hospitals.py`로 `data/hira/nursing-hospitals.json`을 갱신한 다음 검색 자료를 생성합니다.
<!-- SOFTM-DATA-UNIFIED END -->

<!-- SOFTM-ADVANCED-SEARCH START 날짜:20260904 : 상세조건의 원문 보존·전국 완전성·재개 절차를 고정 -->
## 공단 상세검색 조건 갱신

```bash
python3 scripts/collect_nhis_search.py
npm run check
```

이 수집은 기존 목록·상세·사진 수집과 별개로 필요할 때 실행합니다. 공단 공개 검색 화면의 현재 시도 선택값을 읽고 설립주체 5종 및 제공서비스 조건 13종으로 전국을 조회합니다. 기본 2개 요청을 동시에 실행하고(`--workers 1~3` 지정 가능) 각 요청 후 0.4초 쉬며 실패는 최대 3회 시도합니다. API 비밀키는 사용하지 않습니다.

`source-data/nhis-search/YYYYMMDD/`에 검색 화면, 조건별 결과 원문(`.html.gz`), 요청 조건·수집시각·기관기호/급여코드 목록(`.json`)을 보존합니다. 화면에 보이는 첫 10개 행이 아닌 공단 결과의 전체 `adminList`를 사용하고 `totCntMap`과 건수·중복·조건 반영 여부를 대조합니다. 일부 요청이 실패하면 기존 배포 인덱스는 그대로 유지됩니다. 같은 날짜로 다시 실행하면 저장된 요청은 재사용하며 빠진 요청을 이어 수집합니다.

```bash
python3 scripts/collect_nhis_search.py --date 20260904
python3 scripts/collect_nhis_search.py --date 20260904 --build-only
```

모든 시도·조건이 원문 검사를 통과해야 `data/nhis/search-index.json.gz`를 교체합니다. 설립주체는 `0=미확인, 1=국가, 2=지방자치단체, 3=법인, 4=개인, 5=기타`이고 제공서비스는 인덱스의 `features` 순서에 따른 비트값입니다. 기록은 기관기호 단위이며 현재 선택 급여종류의 기관 목록과 교차하여 검색합니다. 기관 검색 자료에 없다는 이유로 폐업으로 판정하거나 목록에서 제거하지 않습니다.

수집 원본·인덱스·검사 결과를 함께 검토합니다. 기본 목록의 수집일과 서비스 확인일은 다를 수 있으므로 상세검색에 확인일을 별도로 표시합니다. 청구그린기관과 기관 패널은 평가등급이나 품질 가점으로 사용하지 않습니다.

요양시설의 평가·인력·프로그램·입소현황 조건은 별도 외부 검색을 호출하지 않고 다음 명령으로 현재 정적 상세에서 생성합니다.

```bash
python3 scripts/build_nhis_facility_filter_index.py
npm run check:facility-filters
```

`data/nhis/facility-filter-index.json.gz`에는 공단 공개 프로그램명, 남녀 현원·대기자, 식당·세면공간처럼 값이 확인된 조건만 비트값으로 보존합니다. 평가영역·인력·정원은 이미 목록에 연결된 동일 회차 자료로 브라우저에서 판정합니다. 누락값은 조건 충족으로 간주하지 않고, 현재 상세 전체가 비어 있는 방·의료·훈련실 항목과 조회 가능한 전국 목록이 없는 파트너 여부는 필터에 만들지 않습니다. <!-- SOFTM-FACILITY-SEARCH-FILTERS 날짜:20261205 : 표시 가능한 조건과 데이터 누락을 구분 -->
<!-- SOFTM-ADVANCED-SEARCH END -->

<!-- SOFTM-DATA-REGIONS 날짜:20260904 : 수집 후 지역 검색 페이지에 이전 기관 자료가 남지 않도록 생성 순서를 함께 기록 -->
지도·지역 검색 자료 전체 갱신은 `npm run build`로 실행합니다. 수집 JSON → `data/care` → 지역별 기관 목록 → 유형 안내·사이트맵 순서이며, 정기 수집도 같은 명령으로 갱신한 생성물을 함께 반영합니다.

<!-- SOFTM-NHIS-PUSH START 날짜:20260917 : 자동 수집 재실행과 동시 코드 반영의 실패 원인을 구분 -->
자동 수집 재실행은 해당 브랜치의 최신 커밋에서 시작한다. 수집·검증 후 반영 직전에 원격 브랜치를 가져와 rebase하며, 푸시 경합은 최대 3회 시도한다. 충돌은 실패로 남기고 강제 푸시하지 않는다. 공공데이터 서버 연결 시간 초과는 수집 단계의 외부 접속 오류이며 Node.js 액션 런타임 경고와 구분한다.
<!-- SOFTM-NHIS-PUSH END -->

## 급여별 프로그램 서버 재수집 (2026-12-13)

- `refresh-nhis-programs.yml`을 main에서 수동 실행한다. 기본 500기관·최대 동시 3기관이며 프로그램운영(17)만 조회한다. `continue_batches=true`이면 서버 커밋과 Pages 공개 확인 후 다음 배치를 호출한다.
- `scripts/refresh_nhis_programs.py`는 GitHub Actions에서만 실제 수집한다. 로컬 수집 데이터는 운영에 푸시하지 않는다.
- `data/nhis/checkpoints/programs-v1.json`에 전체·완료 기관/급여 수와 실패별 시도 횟수를 기록한다. 3회 실패는 `blockedServices`로 남기며 모두 완료했다고 표시하지 않는다. 제한 응답이나 연속 실패는 `paused`로 중단한다.
- `searchType` 선택값을 검증한 원문만 저장한다. 빈 결과는 `[]`로 보존하고 다른 급여의 프로그램을 채우지 않는다. 원문 표·주소·수집일은 `source-data/nhis/programs/NN/{기관기호}.json.gz`에 보존한다.
- 기존 상세·사진 수집과 `nhis-static-refresh` 동시 실행 그룹을 공유한다. 프로그램 외 상세는 변경하지 않으며, 프로그램 검색 인덱스와 정적 데이터 검증을 통과한 결과만 부모 디렉토리별로 커밋한다.
- Actions 토큰의 푸시만으로 Pages 게시가 되지 않으므로 Pages build API를 호출하고 공개 체크포인트가 같은 수집일로 갱신됐는지 확인한다.

<!-- SOFTM-PHOTO-STAGES START 날짜:20270102 : 추출 후 중단된 원본을 재조회하지 않고 검증 상태를 보존 -->
### 기존 사진 원본 전환

`NHIS photo originals`는 공공데이터포털 API와 별도로 동작한다. 기존 체크포인트와 검증 대기열에서 이어서 처리한다. 사전 중단 검사를 제거하고 HTTP 403·429·503, 서버 장애 및 점검 응답에 대한 중단과 재개 시각을 유지한다.

- `python scripts/repair_nhis_photos.py --stage reuse`는 네트워크 요청 없이 같은 기관에서 양쪽 급여 게시판에 이미 등록된 동일 게시글·사진 키·날짜가 일치할 때만 검증된 주소를 보완한다. 확인되지 않은 급여에 사진을 추가하지 않는다.
- 기본 `--stage both`는 최대 64건씩 아래 두 단계를 순서대로 처리한다. 이미 검증한 원본과 재시도 대기 중인 항목은 건너뛴다. 게시판과 대표사진 순회 위치는 기존 phase와 cursor를 이어 쓴다.
- `--stage extract`는 실제 첨부를 읽고 `data/nhis/checkpoints/photo-originals.json`의 verification에 대기 항목을 저장한다. 검증 대기가 3천 건 이상이면 다음 묶음 추출을 멈춘다. `--stage verify`는 검증 대기 항목만 처리한다. 대기 주소는 실제 사진 URL에 쓰지 않는다. 이미지 앞부분의 형식 확인은 전체 이미지 디코딩이나 해상도 검사와 구별한다.
<!-- SOFTM-PHOTO-PACE START 날짜:20270102 : 배포와 정기 실행에서 같은 속도와 재개 절차를 유지한다 -->
- `repair-nhis-photos.yml`은 한국 시간 06:07·09:07·12:07·15:07·18:07·21:07에 예약한다. Actions의 실제 시작 시각은 지연될 수 있다. 증분·순환 수집과 `nhis-static-refresh` 그룹을 공유하며 진행 중인 실행은 취소하지 않는다.
- 운영 설정은 `python -u scripts/repair_nhis_photos.py --workers 10 --interval 0.5 --requests 15000 --seconds 7500`에 해당한다. 수동·예약·코드 배포 경로에서 모두 같은 설정을 쓴다. 모든 작업자를 합쳐 0.5초 간격으로 요청을 시작한다. 게시판·이동·상세·이미지 요청이 예산을 공유한다. 작업자는 최대 10개이며 동시 요청 수는 응답 시간에 따라 달라진다. 게시판은 기관 간에만 병렬 처리하고 같은 기관의 급여·페이지는 순서대로 확인한다.
- 첫 300초 수집 후 `scripts/publish_nhis_photos.sh`가 검증·인덱스 생성·게시를 수행한다. 시간 또는 요청 예산으로 종료했고 남은 호출이 있으면 같은 작업 안에서 7,200초 동안 나머지 호출만 사용한다. 한 실행의 합계는 15,000회 이내다. 원격 재개는 마지막으로 푸시한 커밋이 기준이다. 제한·점검·서버 오류는 후속 구간을 시작하지 않고 하루 이상 대기한다. 서버의 `Retry-After`가 더 길면 그 시각까지 대기한다.
- 체크포인트 `throughput`은 각 저장 구간에서 실제 첫 요청부터 마지막 처리까지의 시간·요청 수·최대 동시 전송 수·이미지 검증 성공 수를 기록한다. `verifiedPerHour`는 해당 구간만의 환산값이며 시작 전 로컬 재사용, 전체 집계, 검증·배포, 예약 지연은 제외한다. 두 구간 합산 시 각 구간의 성공 건수 합계를 실측 시간 합계로 나눈다. 상세 추출만 끝난 건과 첨부 없음은 성공 사진에 포함하지 않는다.
<!-- SOFTM-PHOTO-PACE END -->
- 성공한 원본만 배포하고 사진 요약 인덱스를 다시 빌드한다. pending, boardsToCheck, unverifiedServices, verification 및 retry가 모두 비어야 완료다. 기존 총량의 단위는 급여별 사진 기록이며 동일 첨부 키가 여러 급여에 존재할 수 있다.
<!-- SOFTM-PHOTO-STAGES END -->
