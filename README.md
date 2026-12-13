# 돌봄한눈 — 전국 요양 통합 소스

로컬 Codex에서 두 지도 프로젝트를 한 번에 이어서 작업할 수 있도록 프런트엔드, 공식 원본 데이터, 정적 공단 스냅샷, 데이터 생성 스크립트, 광고 설정과 길찾기 서버 코드를 한 폴더에 모았습니다.

## 프로젝트 구분

| 별칭 | 시작 파일 | 역할 |
|---|---|---|
| 전국 요양 | `index.html` | 요양시설·주야간보호·방문요양·방문간호·방문목욕·단기보호·복지용구·치매전담형·요양병원 통합 지도 |
| 통합 시작 | `index.html` | 9개 기관 유형 선택 → 유형 안내 → 통합 지도 | <!-- SOFTM-INDEX-UNIFIED 날짜:20260904 : 실제 공통 진입 순서를 문서와 일치 -->

통합 시작 화면은 `index.html`의 전국 요양 통합 지도입니다. 이전 `nationwide-care-services-map.html` 주소는 같은 지도로 이동합니다. <!-- SOFTM-ROOT-MAP 날짜:20260925 : 실제 첫 화면과 공개 지도 주소를 하나로 통일 -->

공개 서비스 브랜드는 `돌봄한눈`이며 검색 노출에는 보호자가 사용하는 `요양원`, `주야간보호센터`, `방문요양센터`, `요양병원` 용어를 우선 사용합니다. 검색엔진에는 유형별 정적 소개 페이지를 제출하고 `index.html?type=...` 쿼리 주소는 실제 지도 도구로만 사용합니다. 주야간보호의 검색 대표 페이지는 `daycare-map.html` 안내이며, 실제 검색·비교는 다른 유형과 같은 `index.html?type=daycare` 지도에서 실행합니다. <!-- SOFTM-SEO-LANDING 날짜:20260904 : 브랜드·검색 페이지·지도 도구의 역할이 다시 혼재되지 않도록 운영 기준을 기록 -->

9개 안내 화면의 광고는 지도 찾기·자료 요약 다음에 한 개씩 배치합니다. 발급할 광고 규격과 연결 절차는 [`docs/AD_SETUP.md`](docs/AD_SETUP.md)를 참고하세요. <!-- SOFTM-LANDING-ADS 날짜:20260904 : 2단계 전용 광고 발급과 주야간보호의 동일한 진입 흐름을 안내 -->

<!-- SOFTM-WORKSPACE START 날짜:20260905 : 두 지도에서 검색과 방문 준비를 같은 흐름으로 인수인계 -->
## 기관 찾기와 방문 준비

두 지도는 **기관 찾기 → 담은 기관 → 비교하기 또는 경로탐색** 흐름을 공유합니다. PC는 왼쪽 목록·오른쪽 지도, 1,000px 이하는 검색창 아래 지도와 스크롤 목록을 함께 표시하고 검색조건 버튼으로 조건을 펼칩니다. 검색 체크와 담은 기관 목록은 별도로 유지하며 탭을 바꾸면 검색 조건·지도 위치·스크롤을 복원합니다.

담은 기관은 손잡이를 끌어 방문 순서를 바꿉니다. 경로탐색에서는 현재 위치 또는 검색한 주소 후보를 직접 선택해 출발지를 정합니다. 담은 기관의 `경로탐색`을 누르면 지정한 출발지에서 바로 계산하고, 출발지가 없으면 현재 위치를 확인해 이어서 실행합니다. 기존 지도 중심은 출발지로 사용하지 않습니다. <!-- SOFTM-ROUTE-DIRECT 날짜:20260930 : 경로 편집 진입과 실제 계산을 하나의 클릭으로 연결 --> 1~16곳은 `최적경로 찾기`가 기본으로 선택되어 출발지와 기관 좌표의 예상 이동거리가 짧은 순서로 배열을 바꾼 뒤 변경 전·후를 알립니다. 체크를 해제하면 표시된 순서로 방문합니다. 바뀐 배열은 담은 기관·지도 번호·도로 경로에 함께 적용합니다. 출발지·기관·순서·최적화 선택이 바뀌면 이전 경로를 취소하며, 출발지 초안은 현재 페이지 안에서 유지하고 공유 주소에는 넣지 않습니다.

공용 상태는 `map-experience.js`, 지도·경로 처리는 `care-basket-map.js`, 출발지 주소 후보는 `naver-geocoder.js`가 담당합니다. 경로 결과는 문구 파싱 없이 상태·거리·시간·출발지·방문 기관으로 전달합니다. `scripts/care-basket.test.mjs`에서 출발지 선택, 검색 상태 보존, 경유지 제한, 응답 취소와 오류를 검사합니다.
<!-- SOFTM-WORKSPACE END -->

## 로컬 실행

브라우저에서 HTML 파일을 직접 열지 말고 HTTP 서버로 실행합니다.

```bash
npm run serve
```

그다음 다음 주소를 엽니다.

- `http://localhost:3000/`
- `http://localhost:3000/index.html?type=daycare`

네이버 지도 클라이언트 설정에서 로컬 주소가 허용되지 않으면 지도 인증 오류가 날 수 있습니다. 현재 Maps Application의 Web 서비스 URL에는 배포 Origin과 `http://localhost:3000`을 등록해야 합니다. 로컬 통합 검증은 `python3 -m http.server 3000`으로 실행하며, 등록하지 않은 `127.0.0.1`로 바꾸면 별도 Origin으로 판정됩니다.

## 디렉터리

```text
.
├── index.html
├── index.html
├── care-data.js                    # 두 지도의 공용 검색 자료 로더
├── data/care/                      # 수집 JSON에서 생성한 압축 검색 인덱스
├── data/hira/                      # 심평원 요양병원 JSON
├── nationwide-care-ad-config.js
├── source-data/                    # 공단·심평원 원본
├── data/nhis/                      # GitHub Pages가 제공하는 정적 공단 JSON
├── nhis-static-data.js             # 두 지도의 상세·사진 공용 로더
├── scripts/                        # 데이터 재생성·검증
├── services/firebase-api/          # 이전 Firebase 길찾기 호환 구현(현재 프런트 미연결)
├── services/cloudflare-homecare/   # 기관 직접 정보·사진·조회 현황 무료 시범운영 API
└── docs/reference-images/          # 최근 UI·광고 검수 참고 이미지
```

## 데이터 재생성

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
npm run build
npm run check
```

`build_nationwide_care_services.py`는 `data/nhis/catalog.json`·`evaluations.json`·기관별 상세와 `data/hira/nursing-hospitals.json`만 읽어 `data/care/*.json.gz`·`manifest.json`을 만듭니다. 두 지도는 `care-data.js`로 같은 검색 자료를 읽으며 상세·사진은 기존 기관별 JSON을 사용합니다. 검색 인덱스는 수만 개 상세 파일을 첫 화면에서 내려받지 않도록 만든 재생성 가능 자료이며 별도 원본이 아닙니다. 심평원 원본 교체 시에만 `python scripts/import_hira_hospitals.py`를 먼저 실행합니다. <!-- SOFTM-DATA-UNIFIED 날짜:20260904 : 수집 JSON을 지도 정보의 단일 입력으로 고정 -->

<!-- SOFTM-CARE-CATEGORIES START 날짜:20260904 : 재생성 시 기본 급여와 치매전담 포함 범위를 보존 -->
급여 분류는 `scripts/care_categories.py`를 생성기와 수집기가 공유합니다. 요양원·공동생활가정에는 시설 치매전담실과 치매전담형 공동생활가정을, 주·야간보호에는 치매전담실을 포함합니다. 복지용구(B06/C06)도 별도 안내·지도로 제공합니다. 치매전담형은 기본 유형에 포함된 기관의 모아보기이며 요양병원은 의료기관으로 구분합니다.

통합 데이터 생성 명령은 두 지도가 공용으로 읽는 자료와 유형 안내의 기관 수를 함께 갱신합니다. 두 지도의 주야간보호 기관기호·급여·정원·인력·평가는 항상 일치해야 하며 기관 수는 현재 수집 목록과 대조합니다. 기존 기관 데이터 JS와 별도 주간 평가 생성기는 제거했습니다. <!-- SOFTM-DATA-UNIFIED 날짜:20260904 : 과거 원본의 고정 개수와 별도 JS 재생성을 폐기 -->
<!-- SOFTM-CARE-CATEGORIES END -->

## 공단 정적 데이터

브라우저는 공단 상세 페이지나 공공데이터 API를 실시간 호출하지 않습니다. GitHub Actions가 공식 [기관 검색 API](https://www.data.go.kr/data/15059029/openapi.do), [시설별 상세조회 API](https://www.data.go.kr/data/15058856/openapi.do), [시설별 현황](https://www.data.go.kr/data/15124763/fileData.do), [평가 결과](https://www.data.go.kr/data/15104801/fileData.do)와 공단 공개 상세 페이지를 수집하고 `data/nhis`에 정규화합니다. 상세 페이지에서는 OpenAPI에 없는 기본정보(이메일·운영시간·보험·최종변경일), 인력 근속현황, CCTV현황을 보완하며 사진은 별도 JSON으로 수집합니다. 두 지도는 같은 기관별 상세·사진 JSON을 사용하며, 사진 탭 또는 모바일에서 보이는 기관 목록의 대표사진을 표시할 때 사진 매니페스트를 읽습니다. // SOFTM-NHIS-OFFICIAL-PAGE 날짜:20260903 : 공단 화면과 동일한 공개 항목을 Vercel 없이 정적 수집

자동·수동 수집 종류, 실행 주기, 명령, Run ID 확인과 전체 완료 판정은 [`docs/DATA_COLLECTION.md`](docs/DATA_COLLECTION.md)를 기준으로 운영합니다. <!-- SOFTM-NHIS-COLLECTION-DOC 날짜:20260903 : 실행 중복과 체크포인트 누락 없이 수집을 이어가도록 운영 절차를 단일 문서로 연결 -->

공개된 수집률, 최근 데이터 변경, 유형별 기준일과 최근 Actions 실행은 [`data-status.html`](data-status.html)에서 확인합니다. 페이지는 정적 수집 결과와 현재 실행 상태를 구분해 표시하며 비밀키를 사용하지 않습니다. <!-- SOFTM-DATA-STATUS 날짜:20260910 : 운영자가 별도 명령 없이 공개 데이터 갱신 경과를 확인 -->

로컬 키는 `.env.local`의 `DATA_GO_KR_SERVICE_KEY`에만 저장합니다. 저장소에는 빈 예제만 있고, GitHub Actions에는 같은 이름의 Repository Secret을 등록합니다.

로컬에서 미수집 사진과 과거 10장 상한 기관을 마지막 페이지까지 수집하려면 `.venv/bin/python -u scripts/collect_missing_nhis_photos.py --workers 3 --max-photos 0 --refresh-capped`를 실행합니다. `0`은 전체 페이지를 뜻하며 기존 완료 결과와 상세 체크포인트를 보존합니다. <!-- SOFTM-NHIS-ALL-PHOTOS 날짜:20261205 : 사진 10장 제한을 제거하고 재개 가능한 전체 수집 경로 안내 -->

```bash
# 특정 기관 전체 강제 갱신
.venv/bin/python scripts/sync_nhis_static.py --mode institution --scope all --institution 24119001267 --type B03 --force

# 14개 샤드 중 하나 갱신
.venv/bin/python scripts/sync_nhis_static.py --mode rotation --scope details,photos --shard-count 14 --shard-index 0 --max-calls 8000

# 실패 기관 재처리
.venv/bin/python scripts/sync_nhis_static.py --mode retry --scope details,photos --max-calls 8000

# 전국 전체 갱신(14개 샤드별 체크포인트를 이어서 실행)
.venv/bin/python scripts/sync_nhis_static.py --mode full --scope all --shard-count 14 --shard-index 0 --max-calls 570
```

워크플로는 서울 시간 매일 03:23 증분 갱신(최대 900회), 매일 04:41 순환 갱신(최대 6,800회), 매월 1일 05:17 기준자료 점검(최대 300회)을 예약해 예약 실행 합계를 하루 8,000회 이하로 제한합니다. GitHub가 공개 저장소의 비활성 예약 실행을 중단했다면 Actions 화면에서 `Refresh NHIS static data`를 수동 실행하거나 워크플로를 다시 활성화합니다. 현재 29,153개 기관에는 기관·급여 조합이 43,581개이고 조합마다 상세 API를 최대 9회 호출하므로 이론상 최대치는 392,229회입니다. 8,000회/일을 전부 상세에 사용해도 최소 50일이며, 예약 순환 몫 6,800회/일 기준으로는 최소 58일입니다. 따라서 14개 샤드는 여러 순환에 걸쳐 체크포인트부터 재개됩니다. 사진 분류는 공단 전체 목록 응답에 개별 분류값이 없어 빈 값으로 보존하고, 원문 목록의 `전체` 조회 맥락만 별도 기록합니다.

## 서버 구분

프런트 호스팅, 공단 수집, 정적 데이터, 길찾기 서버의 전체 연결 표는 [`docs/INFRASTRUCTURE.md`](docs/INFRASTRUCTURE.md)를 참고합니다. <!-- SOFTM-INFRA-LINK 날짜:20260903 : 운영 구성 변경 시 확인할 단일 인수인계 문서로 연결 -->

| 위치 | 주요 API | 현재 프런트 연결 |
|---|---|---|
| `softm/juyuhannun/services/cloudflare-directions` | directions | `juyuhannun-directions.softm.workers.dev/directions` |
| `services/cloudflare-homecare` | 기관 신청·운영정보·프로그램·사진·게시·조회 현황 | `softm-homecare-pilot.softm.workers.dev` | <!-- SOFTM-INSTITUTION-PILOT 날짜:20261118 : 기관 직접 제공 자료의 쓰기 API를 공단 정적 수집과 분리 -->

길찾기는 Cloudflare Worker `juyuhannun-directions`를 돌봄한눈·주유한눈이 공용으로 사용합니다. 실제 네이버 Client Secret은 Worker Secret에만 저장하며, Worker 소스와 배포 절차는 `softm/juyuhannun/services/cloudflare-directions`에서 관리합니다. 이전 Firebase·Vercel 프록시는 공개 화면에서 호출하지 않습니다. <!-- SOFTM-CLOUDFLARE-DIRECTIONS 날짜:20261206 : Firebase 결제 상태와 독립적인 공용 길찾기 런타임으로 전환 -->

주소→좌표와 좌표→주소 변환은 두 지도에서 `naver-geocoder.js`를 공유하며, 네이버 Maps JavaScript SDK의 `geocoder` 서브모듈을 브라우저에서 사용합니다. 기존 기관별 `daycareCoord`·`careCoord` 캐시는 계속 호환됩니다.

<!-- SOFTM-INSTITUTION-PILOT START 날짜:20261118 : 기관 담당자용 무료 시범운영의 기능·권한·게시 경계를 인수인계 -->
## 기관 운영정보 무료 시범운영

`institution-portal.html`은 기관 담당자가 운영정보·프로그램·사진을 임시 저장하고 명시적으로 공개한 뒤 최근 조회 현황을 확인하는 화면입니다. 로그인은 기존 Cloudflare 공통 계정의 1시간짜리 `homecare` 전용 세션을 사용하지만, 로그인만으로 기관 수정권한을 주지 않습니다. 일반 신청은 `pending`으로 저장하고 운영자가 확인한 `UID ↔ 기관기호` 멤버십 또는 1회 초대가 있어야 관리할 수 있습니다.

공개 상세의 `기관 직접 제공` 영역은 `institution-content.js`가 별도 Worker에서 `published` 자료만 읽어 표시합니다. 국민건강보험공단·심평원 정적 자료를 덮어쓰지 않으며 공단 평가와 검색순위에도 반영하지 않습니다. 프로필·프로그램·사진을 바꾸면 기관 직접 제공 영역은 다시 `draft`가 되고, 무료 시범운영 협약 동의 상태에서 `공개하기`를 눌러야 확인일과 함께 노출됩니다.

시범운영에는 결제수단 등록, 결제·구독 API, 자동결제·자동갱신·자동 유료 전환이 없습니다. 운영 절차, D1/R2 구성, API 계약, 초대·신청 승인과 검사는 [`services/cloudflare-homecare/README.md`](services/cloudflare-homecare/README.md)를 따릅니다.
<!-- SOFTM-INSTITUTION-PILOT END -->

## GitHub Pages

정적 파일은 저장소 루트 구조 그대로 게시할 수 있습니다. 새 프로젝트 저장소에서 Pages 주소가 `/nationwide-care-maps/`처럼 하위 경로가 되더라도 내부 데이터 파일은 상대경로라 동작합니다. 다만 `index.html`의 canonical·OG URL은 실제 공개 주소로 변경해야 합니다.

현재 공식 공개 주소와 검색 대표 Origin은 `https://dolbomhannun.kr`입니다. `CNAME`, 세 HTML의 canonical·OG·구조화 데이터, `robots.txt`, `sitemap.xml`, 네이버 Maps Web 서비스 URL과 Firebase `ALLOWED_ORIGINS`를 함께 맞춰야 합니다. <!-- SOFTM-FIREBASE-DIRECTIONS 날짜:20261026 : 도메인 변경 때 검색 대표 주소와 공용 함수 호출 출처를 함께 유지 -->

## 검색엔진 등록

<!-- SOFTM-SEO-REGIONAL START 날짜:20260904 : 기관 자료가 바뀔 때 검색 페이지와 사이트맵을 함께 갱신하도록 운영 명령을 기록 -->
주간보호센터·요양원·방문요양센터의 지역별 검색 페이지는 `regions/`에 실제 기관 목록을 담은 HTML로 배포합니다. 시도 페이지는 시군구별 기관 수와 목록 링크를, 시군구 페이지는 해당 지역 전체 기관의 주소·공개 평가연도와 지도 연결을 제공합니다.

기관 데이터를 재생성한 후에는 `npm run build`로 지역 페이지·유형별 탐색 링크·단일 사이트맵을 갱신하고 `npm run check`로 검증합니다. 생성된 지역 HTML은 직접 수정하지 않습니다. 공개 반영 확인은 `npm run check:search`로 수행하며, 검색엔진 접수·실제 노출·클릭은 아래 관리 도구에서 별도로 확인합니다.
<!-- SOFTM-SEO-REGIONAL END -->

<!-- SOFTM-SEARCH-REGISTRATION START 날짜:20260903 : 배포 후 소유권 확인과 사이트맵 제출 절차를 반복 가능하게 기록 -->

1. [Google Search Console](https://search.google.com/search-console/)에 `https://dolbomhannun.kr/` URL 접두어 속성을 추가하고 소유권을 확인합니다.
2. `sitemap.xml`을 제출하고 URL 검사에서 홈·전국 주간·전국 요양 대표 페이지의 색인을 요청합니다.
3. [네이버 서치어드바이저](https://searchadvisor.naver.com/)에 `https://dolbomhannun.kr`을 추가하고 소유권을 확인합니다.
4. 네이버 요청 메뉴에서 `robots.txt`를 검증한 뒤 `https://dolbomhannun.kr/sitemap.xml`을 제출합니다.
5. 필요하면 [Bing Webmaster Tools](https://www.bing.com/webmasters/)에서 Google Search Console 속성을 가져옵니다.

소유권 확인용 HTML 파일이나 메타 태그는 각 관리 도구가 발급한 실제 값만 사용하며, 확인 후에도 임의로 삭제하지 않습니다.

<!-- SOFTM-SEARCH-REGISTRATION END -->

## 검사

```bash
npm run check
```

검사는 로컬 참조·구문, 수집 목록과 검색 인덱스의 기관 집합, 유형별 개수·중복·평가, 두 지도의 동일 입력, gzip 로딩·실패 처리, 공단 정적 스키마·필수 표본·사진 키 중복과 전체 페이지 완주 상태를 확인합니다. <!-- SOFTM-NHIS-ALL-PHOTOS 날짜:20261205 : 고정 사진 상한 대신 전체 수집 무결성을 검증 -->

<!-- SOFTM-ADVANCED-SEARCH START 날짜:20260904 : 상세조건의 데이터 출처와 두 지도의 공통 사용 방법을 안내 -->
## 상세검색

두 지도에서 `상세검색`을 펼치면 현재 급여종류에 해당하는 설립주체·상세 주소·제공서비스 조건을 선택할 수 있습니다. 요양원·공동생활가정은 시설급여 세부유형도 구분합니다. 같은 묶음 안에서는 하나 이상, 다른 묶음끼리는 모두 충족하는 기관을 찾고 선택 즉시 목록과 마커에 적용합니다. 선택 조건은 개별 해제·초기화할 수 있고 공유 링크에도 포함됩니다.

공단 제공서비스 판정은 공개 기관 검색 결과를 정적으로 보존한 `data/nhis/search-index.json.gz`를 사용합니다. 기관명으로 서비스 여부를 추정하지 않습니다. 수집 기준일은 상세검색 안에 표시하며 갱신 방법은 [데이터 수집 문서](docs/DATA_COLLECTION.md)를 참고하세요.
<!-- SOFTM-ADVANCED-SEARCH END -->

<!-- SOFTM-SEARCH-FEEDBACK START 날짜:20260904 : 사용자가 조건 적용과 실제 결과 반영을 구분하도록 안내 -->
조건을 바꾸면 하단 진행바가 표시되고 실제 목록·지도 반영 후 결과 건수를 안내합니다. 상세검색 안내와 대표 건수는 지역·지도·등급 등 현재 조건을 모두 반영한 같은 조회 결과입니다. 페이지나 지도 처리 상한과 전체 조회 수를 구분하며 위치 미확인 기관은 목록에 포함하고 지도 표시 수와 함께 안내합니다. 연속 변경 시 마지막 결과만 알리고, `결과 보기`를 눌렀을 때만 결과 영역으로 이동합니다.
<!-- SOFTM-SEARCH-FEEDBACK END -->

<!-- SOFTM-PHOTO-EXPLORE START 날짜:20260910 : 사진 페이지 사용과 수집 후 요약 갱신 절차를 인수인계 -->
## 사진으로 기관 찾기

`care-photos.html`에서 유형·시도·시군구·기관명으로 사진 등록 기관을 찾고 기존 비교함에 담습니다. 사진 비교는 이 페이지와 두 지도의 담은 기관에서 같은 창으로 열립니다. 공간 분류는 제목 기준이며 사진 등록일을 촬영일로 해석하지 않습니다.

`npm run build`는 `scripts/build_care_photos.py`로 `data/care-photos` 요약 인덱스를 함께 생성합니다. GitHub Actions도 같은 빌드를 사용하므로 수집 뒤 자동 갱신됩니다. `npm run check`는 인덱스와 수집 원본의 일치를 검사합니다. 전체 사진은 기존 기관별 정적 JSON과 공단 이미지 주소를 사용하며 요양병원에는 공단 사진을 적용하지 않습니다.
<!-- SOFTM-PHOTO-EXPLORE END -->

<!-- SOFTM-PHOTO-DIRECT START 날짜:20260930 : 사진 탐색을 지도 준비와 분리하면서 현재 검색 결과와 복귀 모드를 보존 -->
사진 찾기는 지도 선택 없이 바로 이용합니다. 목록에서는 지역·평가·상세조건을 적용한 전체 기관을, 준비된 지도에서는 화면 안의 선택 마커를 사진 탐색으로 전달합니다. 기관 집합과 원래 목록·지도 URL은 `carePhotoScope:v1` 세션에 보관해 새로고침과 복귀 시 유지합니다. 지도 준비 중에도 현재 검색조건의 기관으로 사진을 볼 수 있습니다. `care-photos.html`을 직접 열면 전체 기관의 사진을 유형·지역·기관명으로 바로 찾습니다. 명시적으로 전달한 범위가 비었거나 만료됐을 때는 자동으로 전국으로 넓히지 않고 `전체 기관에서 찾기`를 제공합니다.
<!-- SOFTM-PHOTO-DIRECT END -->

급여별 프로그램 원문 보완은 서버 전용 `refresh-nhis-programs.yml`로 실행하며, 전체 진행 상태는 `data/nhis/checkpoints/programs-v1.json`에서 확인합니다. [실행·재개 기준](docs/DATA_COLLECTION.md#급여별-프로그램-서버-재수집-2026-12-13)을 따릅니다. <!-- SOFTM-PROGRAM-SERVER 날짜:20261213 -->
