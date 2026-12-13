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
