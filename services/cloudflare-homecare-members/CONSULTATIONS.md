# 기관 상담 요청

웹 구현은 `dolbomhannun/care-consultation-request.mjs`에 있습니다. 지도 상세 팝업과 독립 기관 상세에서 같은 신청창을 엽니다.

## 접수 흐름

1. `POST /api/consultation-requests`: 비회원/회원 모두 접수합니다. 회원 쿠키가 있으면 기존 세션과 CSRF를 검증합니다. 서버가 회원 ID를 결정하며 본문의 회원 ID는 받지 않습니다.
2. DB 저장 이후 `POST /api/consultation-requests/notification`의 `action:start`으로 발송을 한 번만 허가합니다.
3. 브라우저가 기존 `partner-inquiry-config.js`의 공개 Web3Forms 키로 기존 수신처에 전송합니다. 수신 이메일을 신청자가 지정할 수 없습니다.
4. `action:finish`로 `reported_sent`, `failed`, `unknown`을 기록합니다. **reported_sent는 브라우저가 보고한 Web3Forms 성공 응답이며 실제 수신함 도착을 서버가 검증한 값이 아닙니다.**

Web3Forms 공개 키 방식은 브라우저 발송을 사용합니다. 별도 서버 API 키/요금제 없이 Worker에서 프록시 발송하지 않습니다. 신규 비밀값은 필요하지 않습니다. 사용자 문의만 메일로 전송하며 돌봄 대상자 프로필이나 인증 정보를 자동 첨부하지 않습니다.

## 오류와 중복

동일 requestId/본문/receiptToken 재접수는 같은 DB 행을 반환합니다. receiptToken은 무작위 32바이트이며 DB에는 해시만 저장합니다. 메일에는 이 토큰을 포함하지 않습니다. 발송 시작은 조건부 UPDATE로 한 번만 허가합니다. 명시적인 발송 실패만 최대 3회 재시도하며 타임아웃/응답 유실은 자동 재발송하지 않습니다. 브라우저 종료로 pending/sending 상태가 남을 수 있으므로 운영자는 DB 접수 건도 확인해야 합니다. 정기 작업은 5분 이상 지난 sending을 unknown으로 바꿉니다.

## 운영 조회와 보관

`GET /api/admin/consultation-requests`는 기존 운영자 계정만 최신 100건을 열람할 수 있습니다. 본문에는 이름·연락처가 포함되므로 로그/공개 화면으로 복사하지 않습니다. DB는 90일 보관 후 기존 정기 작업에서 삭제하며 회원 탈퇴 시 연결된 기록은 FK cascade로 삭제됩니다. 메일 사본은 상담 종료/삭제 요청 시 운영자가 따로 삭제합니다. 비회원 삭제 요청은 운영자 메일로 접수번호와 함께 받습니다.

## 반영 순서

1. 백엔드 저장소의 다른 작업을 보존하면서 최신 main과 통합합니다. 이 작업 당시 원격과 members 서비스 파일 차이는 없었으나 다른 파일의 미커밋 변경 때문에 전체 pull은 중단됐습니다.
2. `0004_consultation_requests.sql`을 운영 D1에 적용합니다. 기존 테이블을 변경하거나 삭제하지 않습니다.
3. 회원 Worker를 배포한 후 새 API를 확인합니다.
4. 웹 자산과 개인정보 안내를 배포합니다. `npm run build`로 PWA 셸을 생성합니다.
5. 운영 환경에서 승인된 테스트 접수 1건의 DB 저장, Web3Forms 성공 응답, 운영자 수신함 도착을 각각 확인합니다. 로컬 모의 메일 테스트는 실제 수신 검증을 대체하지 않습니다.

로컬 자동 테스트: `npm test` (서버), 웹 저장소 `node --test tests/consultation-request.test.mjs`.

## 기관 상담 수신함 (2026-12-14)

- `0005_consultation_inbox.sql`은 별도 동의 버전 `institution-consultation-20261214`와 `institutionConsent:true`로 접수한 건만 기관 수신함에 연결합니다. 기존 접수건은 자동 이관하지 않습니다. 접수 저장과 수신함 연결은 한 DB batch에서 처리합니다.
- 연결키는 `institution_id`입니다. 같은 기관의 급여유형은 원문에 별도로 보존합니다. 권한은 `INSTITUTIONS_DB.institution_memberships`의 승인된 owner/editor와 정지되지 않은 기관을 매 요청 검증합니다. 가입·기관기호 입력만으로 열람할 수 없습니다.
- `GET /api/institution-inbox`: 승인 기관별 총수·새 상담 수·최신 순번. 신청인 개인정보는 포함하지 않습니다.
- `GET /api/institution-inbox/:institutionId?status=all&before=:seq`: 50건 단위 수신함. `PATCH /:requestId`로 read/in_progress/completed 변경. 변경은 세션 CSRF 검증을 거칩니다.
- `GET/PUT /api/institution-inbox/:institutionId/receivers`: 담당자별 수신 휴대폰 저장. **TODO: 사용자 요청으로 문자 발송은 제외. 현재 smsReady=false, 활성화 요청은 거부하며 실제 문자 발송 코드는 없음.**
- 웹·앱이 열린 동안 공통 웹 셸에서 신규 순번을 확인합니다(전면 약 20초, 백그라운드 약 60초, 브라우저 절전으로 지연될 수 있음). 초기 접속은 기준값만 설정하며 기존 건을 새 알림으로 반복하지 않습니다. 시스템 알림은 기기별 명시적 허용 후 일반 문구만 표시합니다. 앱 종료 상태 원격 푸시는 이번 범위가 아닙니다.
- `dolbomhannun/scripts/serve-local.py`는 loopback Host/Origin과 두 POST 경로만 허용하는 비회원 접수 프록시를 제공합니다. 운영 쿠키·토큰을 복사하지 않습니다. 로컬 회원 API 인증 설정은 그대로 유지합니다.

### 보호자 상담 신청 조회·수정 (2026-12-19)
- POST `/api/consultation-requests/mine`: 회원 세션 또는 비회원의 접수번호·접수 증명 배열(`receipts`)로 만료되지 않은 본인 접수 목록만 조회한다.
- POST `/api/consultation-requests/mine/detail`: 본인 접수의 입력 내용과 수정 버전 조회.
- PATCH `/api/consultation-requests/mine/update`: 동일 소유권 및 수정 버전 확인 후 신청인·연락처·희망 지역·주제·문의 내용을 갱신한다. 기관, 최초 동의, 만료일은 변경하지 않는다. 기관 수신함이 있으면 새 상담 상태로 갱신하되 운영자 메일을 재전송하지 않는다.
- 비회원 증명은 브라우저에만 보관하고 가족 공유·상담 기록 스냅샷에는 넣지 않는다. 기존 90일 보존 및 회원 탈퇴 처리 유지. 신규 D1 마이그레이션 불필요.
