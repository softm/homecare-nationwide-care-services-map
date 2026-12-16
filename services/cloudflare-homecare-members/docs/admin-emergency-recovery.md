# 관리자 긴급 복구 (운영자 전용·오프라인)

공개 마스터 비밀번호나 관리자 전용 복구 API는 만들지 않는다. 기관회원과 승인된 관리자는 기존 공개 복구코드 경로를 사용할 수 있으며, 관리자의 실제 `administrators` 소속은 자격증명 변경 트랜잭션에서 다시 확인한다. 인증 이메일과 복구코드를 모두 사용할 수 없는 경우에만 Cloudflare 계정 운영자가 본인 확인을 별도 채널로 완료하고 승인 티켓을 기록한 뒤 진행한다. 새 관리자 계정을 만들거나 `administrators` 권한을 변경하지 않는다.

`src/admin-recovery.mjs`의 `recoverAdministratorOffline`은 Worker 라우터에서 import하지 않는 유지보수 전용 함수다. 기존 관리자 UUID, 기존 recovery hash snapshot, 새 임시 비밀번호를 받아 자격증명을 교체하고 모든 기존 세션과 미사용 이메일 OTP를 무효화한다. 해당 UUID가 현재 `administrators`에 없거나 자격증명 snapshot이 바뀌었거나 삭제 대기 중이면 변경하지 않고 충돌로 종료한다. 함수는 테스트에서만 메모리 SQLite D1 호환 DB로 실행했다.

승인된 별도 복구 작업에서는 변경 전 백업과 복구 가능성을 확인하고, 운영 D1과 연결되지 않은 오프라인 사본에 대해서만 아래 도구를 사용한다.

```bash
node scripts/recover-administrator-offline.mjs --offline-db members-offline-backup.sqlite
```

도구는 이름에 `offline` 또는 `backup`이 포함된 기존 `.db`/`.sqlite` 파일만 허용하고 `.wrangler` 상태 경로, 비대화형 입출력, Cloudflare API 자격증명이 설정된 셸을 거부한다. 승인 티켓과 기존 관리자 UUID를 입력하고 UUID를 다시 확인해야 한다. 도구는 임시 비밀번호와 복구코드를 TTY에 한 번만 출력한다. 원격 D1 binding, 배포된 Worker, `wrangler d1 execute --remote`는 이 절차에 사용하지 않는다. 두 값을 검증된 관리자에게 별도 보안 채널로 전달하고 GitHub·로그·셸 인수·SQL 문자열에 남기지 않는다. 최초 로그인 후 기존 비밀번호 변경 화면에서 즉시 교체하도록 안내한다.

이 기능 브랜치에서는 운영 D1을 조회·변경하거나 배포하지 않았다. 실제 운영 복구는 별도 승인, 백업 확인, 두 번째 운영자 검토가 확보된 유지보수 작업에서만 수행한다.
