# 돌봄한눈 전용 회원 서비스

기존 정적 웹을 유지하고 보호자 공통 한눈 계정·기관 아이디 계정, 회원 기록, 비공개 기관 증빙과 운영자 심사를 Workers/D1와 Supabase Storage에서 처리한다. 보호자 SNS 인증은 `softm-hannun-account`가 담당하고 이 Worker는 검증된 `homecare` 전용 UID만 로컬 보호자 계정에 연결한다. `../cloudflare-homecare`의 기관 운영정보 API와 승인된 멤버십을 재사용한다.

## 로컬 검증

Node 22.13 이상에서 이 디렉토리의 `npm install`, `npm test`를 실행한다. API 테스트는 실제 SQLite 제약과 트랜잭션을 사용한다. `npm run db:local`로 두 DB를 마이그레이션한 뒤 `npm run dev`로 두 Worker를 함께 실행한다. 기관 Worker의 무시된 로컬 파일 `../cloudflare-homecare/.dev.vars`에는 `DEV_ALLOWED_ORIGIN="http://127.0.0.1:3000"`을 설정한다. 정적 웹은 저장소 루트에서 `python3 -m http.server 3000 --bind 127.0.0.1`로 실행한다. 회원 화면은 `http://127.0.0.1:3000/care-account.html`, API는 `http://127.0.0.1:8788`이다.

로컬 Worker에는 `ENVIRONMENT=development`, `WEB_ORIGIN=http://127.0.0.1:3000`, `API_ORIGIN=http://127.0.0.1:8788`, `DEV_ORIGIN=http://127.0.0.1:3000`을 지정한다. 기관 Worker에는 동일한 `DEV_ALLOWED_ORIGIN`을 지정하고 두 Worker를 함께 실행한다. HTTP 개발 쿠키는 이 모드에만 사용한다. 운영 기본값은 `__Host-` HttpOnly·Secure 쿠키다.

가족 공유 URL을 개발할 때는 회원 Worker의 무시된 `.dev.vars`에 별도의 32바이트 난수 base64url 값인 `SHARE_URL_SECRET`을 둔다. 운영에는 같은 이름의 Worker secret을 등록하며 `wrangler.jsonc`의 vars에는 넣지 않는다. 키 변경은 이후 관리 API가 만드는 안정 URL만 바꾸며, DB에 해시로 남은 기존 링크는 만료·중단 전까지 계속 유효하다.

운영 secret은 Pages 게이트웨이가 아니라 서비스 바인딩 대상 `softm-homecare-members` Worker의 Production 환경에 등록한다. Pages의 `MEMBERS` binding은 요청을 전달할 뿐 대상 Worker secret을 전달하거나 설정하지 않는다. 키가 없으면 공유 이력 조회는 `url: null`, `urlStatus: "unavailable"`로 기존 소유자 메타데이터를 보존하고, 새 공유 생성·링크 재발급은 503으로 실패 폐쇄한다. <!-- SOFTM-SHARE-SECRET-SCOPE 날짜:20261216 : 대상 Worker의 런타임 secret 범위와 조회·쓰기 실패 정책을 구분 -->

## 운영 연결

1. 기존 Cloudflare 계정의 실제 D1/Supabase와 Worker 상태를 확인한다. 2026-11-20 전용 회원·기관 D1을 새로 생성해 실제 ID를 구성했으며, 단계별 현황은 [운영 연결 기록](../../docs/HOMECARE-DEPLOYMENT.md)을 따른다. DB 생성은 Worker 배포 완료를 의미하지 않는다. <!-- SOFTM-LIVE-D1 날짜:20261120 : 실제 생성된 DB와 아직 연결되지 않은 서비스를 구분 -->
2. 기존 전용 D1을 재사용하고 Supabase의 비공개 `homecare-documents`를 사용한다. 버킷과 `SUPABASE_SECRET_KEY` 연결·실제 Worker 배포 및 가상 기관 API 시험을 완료했다. `INSTITUTIONS_DB`는 기관 Worker의 DB와 같은 리소스다. `npm run deploy`의 preflight는 예시 ID를 거부하지만 실제 저장소 권한·DNS·SNS 연결까지 검증하지 않는다. <!-- SOFTM-LIVE-D1 날짜:20261121 : 서버 연결 완료와 운영 화면 검증을 구분 -->
3. 회원 DB에 `migrations/0001_members.sql`부터 `0007_share_management.sql`까지 기존 마이그레이션을 순서대로 적용하고, 이메일 인증을 활성화할 때 `0090_email_auth.sql`을 추가 적용한다. 기관 DB에는 기존 마이그레이션과 `0006_member_registration.sql`을 적용한다. 원격 적용 전 백업과 현재 스키마를 확인한다.
4. `api.dolbomhannun.kr`은 [Pages 게이트웨이](../cloudflare-homecare-gateway/README.md)의 `MEMBERS` 서비스 바인딩으로 전용 Worker에 연결한다. 기존 GitHub Pages 웹과 전체 네임서버는 유지한다. 기관 Worker의 `ACCOUNT` 바인딩은 `softm-homecare-members`, 회원 Worker의 `INSTITUTIONS` 바인딩은 `softm-homecare-pilot`, `COMMON_ACCOUNT` 바인딩은 `softm-hannun-account`다. 이전 API 주소는 새 주소 검증 전까지 한시 허용한다. <!-- SOFTM-DOMAIN-MIGRATION 날짜:20261124 : 외부 DNS를 유지하는 새 API 연결 경로 기록 -->
5. SNS 제공자 Client ID·Secret과 콜백은 공통 `softm-hannun-account` Worker에서만 관리한다. 홈케어 Worker나 GitHub 저장소에는 제공자 비밀값을 중복 등록하지 않는다. 웹은 공통 `/connect` PKCE 팝업에서 받은 짧은 수명의 `homecare` 토큰을 `/api/auth/common`으로 한 번 전달하고, 회원 Worker는 공통 Worker에서 UID를 검증한 뒤 HttpOnly 홈케어 세션을 발급한다.
6. 운영자도 일반 가입 후 본인 확인을 거쳐 D1 `administrators`에 해당 전용 계정의 UUID를 등록한다. 공개 가입 화면으로 운영자 권한을 받을 수 없다. 승인 작업은 최근 10분 내 인증이 필요하다.
7. 기존 기관 담당자는 새 기관회원 가입 후 운영자가 기존 권한과 증빙을 대조한다. 이메일 일치만으로 UID를 합치지 않는다. 이미 소유자가 있는 기관은 자동 승인되지 않으며 기존 소유권 이전을 별도 기록·트랜잭션으로 처리한다. 기존 공통 보관소는 `?legacyAccount=1`에서 명시적으로 복원한다.

<!-- SOFTM-SUPABASE-STORAGE START 날짜:20261121 : 운영 연결과 가상 시험을 구분하고 기관 담당자 제출 흐름을 유지 -->
기관 담당자가 가입 화면에서 사업자등록증을 직접 제출하고, 승인 후 기관 관리 화면에서 사진을 등록합니다. [파일 연결부](../homecare-storage/README.md)가 기존 소유권 검사와 삭제 재시도를 유지합니다. Worker secret·배포·실제 API의 가상 가입→승인→파일 등록·삭제 18개 검사는 완료했습니다. 사용자의 운영 재개 지시에 따라 `FILE_UPLOADS_ENABLED=true`를 배포했으며, 공식 HTTPS·운영 브라우저 검증은 [운영 연결 기록](../../docs/HOMECARE-DEPLOYMENT.md)에 별도로 남깁니다. 로컬 개발에 운영 키를 복사하지 않으며 자동 테스트는 저장소를 주입합니다. 독립 자동 백업은 아직 구현하지 않았습니다.
<!-- SOFTM-SUPABASE-STORAGE END -->

## 이메일 인증과 비밀번호 재설정

관리자와 기관회원은 같은 이메일 인증 API를 사용한다. 관리자 권한은 로그인 계정의 D1 `administrators.user_id` 관계로 판정하며, username이나 이메일만으로 권한을 부여하지 않는다. 일반회원은 기존 Google·카카오·네이버 SNS 로그인 흐름을 그대로 사용한다.

- `GET /api/auth/email`: 로그인한 계정의 이메일 인증 상태를 조회한다.
- `POST /api/auth/email/signup/request` 및 `POST /api/auth/signup`: 기관회원 가입 OTP를 발송하고 검증한 뒤 계정을 만든다.
- `POST /api/auth/email/enroll/request` 및 `/confirm`: 현재 비밀번호를 확인하고 계정 이메일을 검증·연결한다.
- `POST /api/auth/email/reset/request` 및 `/confirm`: 등록된 이메일로 OTP를 발송하고 검증한 뒤 같은 계정의 비밀번호를 변경한다. 등록 여부와 발송 실패는 요청자에게 구분되지 않는다.

운영 Worker에는 기존 Resend 도메인·`RESEND_API_KEY`·`EMAIL_FROM` 구성을 유지한다. `EMAIL_OTP_HMAC_KEY`는 최소 32자 비밀값으로 별도 설정하고, `EMAIL_ENABLED=true`는 키와 발송 설정이 준비된 경우에만 운영자가 활성화한다. 비밀값은 `wrangler.jsonc`, 저장소, 테스트 로그에 기록하지 않는다. 테스트는 Resend 응답을 모의 처리하며 실제 메일을 발송하지 않는다.

`0090_email_auth.sql`은 `member_emails`와 `email_challenges`만 추가하며 기존 `users`, SNS 연결, credentials, 기관 멤버십과 회원 자료를 이관·삭제하지 않는다. OTP는 5분 만료·최대 5회 입력이고, 성공한 비밀번호 변경은 해당 계정의 기존 세션을 모두 폐기한다.

## 저장과 권한

- 보호자는 공통 한눈 계정의 Google·카카오·네이버 SNS로만 가입하며 이름·휴대전화·약관이 필수다. 관심지역의 시도·시군구는 선택이며 둘 중 하나만 저장하지 않는다. 휴대전화 입력은 본인인증이 아니다.
- 기관 계정은 SNS를 사용하지 않는다. 증빙 제출로 가입을 마치고 승인된 기관에만 운영정보 수정 권한을 받는다. 승인과 멤버십 부여, 심사 이력은 같은 기관 D1의 트리거로 원자 처리한다.
- 증빙은 PDF/JPG/PNG, 최대 10MiB이며 Supabase 공개 URL을 만들지 않는다. 기관 공개사진 버킷과 별개다. 심사·파일 변경은 revision으로 충돌을 검사한다.
- 개인 작업공간은 `If-Match` revision이 일치해야 저장된다. 첫 로그인에서는 기기와 서버의 담은 기관·상담 기록을 병합하고, 이후 담기·해제와 기록 변경은 로그인 세션에서 자동 저장한다. 상담 공유는 선택한 질문·확인 상태만 기본 포함하며 답변/메모는 명시 선택, 주소/연락처는 제외한다.
- 비밀번호는 salt를 붙인 scrypt(N=16384,r=8,p=5), 세션·복구·공유 코드는 SHA-256 해시만 DB에 남긴다. 로그인 쿠키 원문은 JavaScript 저장소에 넣지 않는다. 운영 Workers의 CPU·동시 로그인 자원 한도에서 해시 비용을 검증하고 강도를 낮추지 않는다.
- 삭제 작업은 파일 저장소 실패를 숨기지 않고 재시도 큐에 남긴다. 삭제 중인 계정은 다른 쓰기에서 차단한다. 기관 공공자료/공식 운영자료와 개인 기록은 구분한다. 탈퇴는 멤버십을 해제하며 기관 공개자료를 임의 삭제하지 않는다.

## Android

웹 보호자 로그인은 공통 한눈 계정의 `/connect` PKCE 흐름을 사용한다. Android WebView에서 외부 브라우저 인증을 연결할 때는 공통 계정의 네이티브 브리지 규격을 별도로 적용해야 하며, 현재 웹 팝업 검증을 Android 실기기 검증으로 대신하지 않는다. 현재 `.well-known/assetlinks.json`은 확인한 공통 로컬 Release 인증서를 포함한다. 실제 Play 앱 서명 인증서가 다르면 Play Console에서 확인한 인증서를 추가하고 운영 도메인에서 재검증해야 한다. 업로드 키를 Play 앱 서명 키로 단정하지 않는다.

웹 UI, API 테스트, Workers 번들, 실제 Cloudflare 배포, 실계정 SNS 로그인, 서명된 Android Release 설치 검증은 별도로 기록한다. 가족 링크 키 등록은 `npx wrangler secret put SHARE_URL_SECRET --config wrangler.jsonc`를 사용하고, 현재 배포 계정 연결·등록 상태를 확인하지 못한 경우 실제 배포 전까지 완료로 간주하지 않는다.

## 이메일 인증 운영 준비

기관회원과 `administrators`에 실제 등록된 관리자만 동일한 Resend 이메일 인증 API를 사용한다. 일반 `personal` 회원은 기존 Google·카카오·네이버 SNS 로그인만 유지하며 아이디·비밀번호 인증을 사용할 수 없다. 발송은 기존 Resend 계정과 검증된 `mail.dolbomhannun.kr` 발신 도메인을 재사용하고 SMTP 서버나 별도 메일 모듈을 추가하지 않는다.

운영 적용 전 `0090_email_auth.sql`을 백업·검토된 회원 D1에 적용하고, 기존 Resend `RESEND_API_KEY`와 `EMAIL_FROM`(검증된 `mail.dolbomhannun.kr` 발신 주소)을 유지한다. `EMAIL_OTP_HMAC_KEY`는 최소 32자 이상의 강한 비밀값으로 Worker secret에 등록하며, `EMAIL_ENABLED=true`는 스키마와 발신 구성이 확인된 뒤에만 켠다. 실제 키·주소 비밀값은 저장소나 로그에 기록하지 않는다. 이 작업 브랜치에서는 운영 DB·Resend Secret·Worker 설정을 변경하거나 배포하지 않는다.

기존 기관회원 및 승인된 관리자의 복구코드는 호환 경로로 유지한다. 관리자 권한은 비밀번호 변경·복구의 최종 DB 쓰기에서 실제 `administrators` 소속을 다시 검사한다. 이메일과 복구코드를 모두 사용할 수 없는 관리자는 공개 API가 아닌 [오프라인 비상 복구 절차](docs/admin-emergency-recovery.md)를 따른다. <!-- SOFTM-EMAIL-AUTH 날짜:20261216 : 동일 OTP 운영 경계와 기존 계정 호환·관리자 비상복구 정책을 명시 -->

인증된 증빙과 상담 CSV는 Android 시스템 문서 저장창으로 전달하고, 인쇄는 시스템 인쇄창을 사용한다. 파일 내용·로그인 쿠키를 외부 다운로드 URL에 전달하지 않는다. 최대 10MiB이며 선택 취소는 저장 완료로 표시하지 않는다. 새 웹 코드와 앱 버전을 함께 배포한 뒤 실제 문서 공급자에서 첨부·저장·취소를 추가 확인한다.

<!-- SOFTM-GUARDIAN START 날짜:20261120 : 별도 대상자 동의와 보호자 연락처 API 운영 기준 -->
## 돌봄 대상자

회원 DB 마이그레이션 0002를 적용한 뒤 새 Worker를 배포한다. 이미 0001을 사용하는 로컬/운영 DB에도 0002가 필요하다. `GET/PUT/DELETE /api/me/care-recipient`는 일반회원 자신의 한 명 대상자만 관리하며 PUT/DELETE에 CSRF·If-Match가 필요하다. 관계·성별·이동·필요 돌봄·동의 권한은 허용 값만 저장하고, 동의 버전/시각은 서버에서 기록한다. PUT 전에 계정 이름·휴대폰 저장이 필요하다. 연락처는 계정에서만 읽으며 대상자 전화번호·임의 수신자 필드는 저장하지 않는다.

`care_recipients`는 일반 작업공간·공유와 분리한다. 대상자 삭제·보관소 삭제·탈퇴에 동의 기록 삭제가 포함된다. 문의·회신 대상 표시는 있지만 실제 SMS/이메일 발송은 미연결이다. 별도 동의·다른 회원/기관 접근 차단·연락처 위조·revision 충돌·공유 제외·삭제는 `test/recipients.test.mjs`에서 검증한다.
<!-- SOFTM-GUARDIAN END -->
