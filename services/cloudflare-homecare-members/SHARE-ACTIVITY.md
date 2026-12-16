# 공유 이력·비로그인 상담 기록 (2026-12-14)

웹은 dolbomhannun, API·D1은 기존 homecare-nationwide-care-services-map의 회원 Worker를 사용한다. 상담신청/기관 수신함과 개인 상담노트는 별개다. 전화 클릭은 preparing 노트 생성만 하며 기관에 전송하거나 통화 완료로 표시하지 않는다.

## 스키마 및 API

- 0006_share_activity.sql: share_activity, share_visits, guest_records. 원격 적용 전 백업·스키마 확인 후 기존 migrations 다음에 적용한다. 로컬 코드·SQLite 테스트 완료는 운영 DB 적용을 뜻하지 않는다.
- /api/activity/shares GET/POST: 인증 사용자는 기존 HttpOnly 세션·CSRF, 비로그인은 X-Care-Guest capability 소유권으로 조회/생성. 가족 기록은 기존 shareSnapshot 허용목록과 명시적 답변·메모 선택을 유지한다. 임의 URL/주소는 받지 않고 기관 유형·기관기호로 공개 URL을 만든다.
- /api/activity/shares GET와 /:id GET: 소유권을 확인한 기록에만 `url`을 반환한다. 링크가 만료·중단됐으면 `url: null`이며, 활성 가족 공유에는 반복 조회·재발급에 같은 URL을 제공한다. 링크 키 설정 오류일 때는 조회 가능한 이력의 메타데이터를 보존해 `url: null`, `urlStatus: "unavailable"`을 반환하지만, 생성·재발급은 503으로 실패 폐쇄한다. 원문 링크 토큰은 저장하지 않는다. <!-- SOFTM-SHARE-METADATA-FALLBACK 날짜:20261216 : 키 운영오류와 이력 조회를 분리하고 쓰기에서 토큰 생성을 막음 -->
- /api/activity/shares/:id PATCH/DELETE: 자기 소유 링크의 복사·공유 동작 기록 및 중단. 기존 /api/me/shares 링크도 관리목록·중단에 포함한다.
- 가족 링크 토큰은 `SHARE_URL_SECRET`을 키로 한 HMAC-SHA-256 파생값이며, DB에는 기존 `token_hash` 또는 별칭 테이블의 SHA-256 해시만 저장한다. 이 키는 32바이트 난수의 base64url 43자 형식으로 회원 Worker secret에 등록하고 `wrangler.jsonc`나 로그에 기록하지 않는다. 기존 랜덤 링크와 해시 별칭은 유지되며 키 회전 후에도 저장된 기존 토큰 해시는 만료·중단 전까지 유효하다. 회전 후 관리 API가 새 키의 안정 토큰 별칭을 추가할 수 있다.
- /api/activity/visit POST: 공개 링크 sid별 방문 이벤트. /api/shared POST는 가족 비밀 토큰 검증 후 연결된 방문 이벤트를 기록한다. 원본 IP/UA는 기록하지 않으며 visitor는 링크별 해시, eventId는 중복 요청 제거에만 사용한다. 요청 제한용 기존 IP 해시 단기 저장은 유지한다.
- /api/guest/records GET/PUT: 임의 256-bit 키의 해시로 소유권 확인. cleanRecord 허용 필드, 최대 200건/500KB, If-Match revision. 다른 브라우저 소유권을 추정하지 않는다. 충돌 시 덮어쓰지 않고 사용자에게 새로 열도록 안내한다.

## 수명·정의

가족 공유와 선택 내용 7일, 공개 공유 이력/방문 90일, 비로그인 상담 마지막 저장 후 90일. scheduled 정리에서 만료 자료 삭제. 공유 중단 시 가족 payload 즉시 제거; 공개 기관 자체는 계속 공개된다. 기존 계정 보관소/탈퇴 삭제에서 회원 공유 이력을 함께 삭제한다. 비로그인 상담 삭제는 전체 스냅샷에서 해당 항목 제거를 서버에 저장한다. HMAC 키가 없거나 형식이 맞지 않으면 가족 링크 생성·재발급은 503으로 실패하며 임의 ID 토큰으로 대체하지 않는다. 소유자가 볼 수 있는 기존 이력은 `urlStatus: "unavailable"` 상태로 계속 표시하며 실제 중단·만료 검증은 유지한다. 현재 마이그레이션 0007의 해시 별칭 테이블을 재사용하므로 추가 마이그레이션은 필요하지 않다. <!-- SOFTM-SHARE-METADATA-FALLBACK 날짜:20261216 : 키 설정 오류가 저장된 공유 이력 조회를 가리지 않게 함 -->

Production `SHARE_URL_SECRET`은 Pages 게이트웨이가 아니라 서비스 바인딩 대상인 `softm-homecare-members` Worker의 Production secret이어야 한다. Pages `MEMBERS` binding은 요청을 대상 Worker에 전달할 뿐 secret/환경변수를 전달하지 않으며, Wrangler `vars`에 이 키를 넣지 않는다. <!-- SOFTM-SHARE-SECRET-SCOPE 날짜:20261216 : 비밀키의 실제 런타임 소유자와 Pages 바인딩 경계를 분명히 함 -->

공유 '링크 생성', '복사', '공유 창 전달', '취소'는 구분하며 실제 메시지 수신·통화 성공으로 집계하지 않는다. 방문 횟수는 중복 요청을 제외한 열람 이벤트이며 고유 사람 수가 아니다. 비로그인 key를 브라우저에서 지우면 복원할 수 없으며 인증 토큰·개인 노트를 URL에 넣지 않는다. 로그인 시 기록은 기존 workspace 병합 정책을 따르고, 계정 간 개인 노트를 복사하지 않는다. 공유 이력은 로그인·비로그인 소유자를 자동 합치지 않는다.

모바일 하단 분할의 상담 iframe은 부모 화면의 단일 guest 저장 흐름을 사용한다. 기존 상담 요청 폼/동의/수신함은 다른 작업의 구현을 유지한다.
