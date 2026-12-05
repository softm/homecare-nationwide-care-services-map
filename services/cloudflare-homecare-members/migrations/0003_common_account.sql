-- 보호자 SNS 인증은 공통 한눈 계정에서 수행하고, 서비스 전용 UID만 홈케어 회원에 연결한다.
CREATE TABLE common_accounts (
 common_uid TEXT PRIMARY KEY,
 user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
 linked_at INTEGER NOT NULL
);
