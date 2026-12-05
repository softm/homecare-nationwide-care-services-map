import assert from "node:assert/strict";
import test from "node:test";

import {
  collectProviderSecrets,
  syncProviderSecrets,
} from "../scripts/sync-sns-secrets.mjs";

// SOFTM-SNS-SECRET-SYNC-TEST START 날짜:20261205 : 미등록·부분 등록·완전 등록 비밀값 처리 회귀검증
test("등록된 SNS 비밀값이 없으면 Worker 동기화를 건너뛴다", () => {
  let called = false;
  const result = syncProviderSecrets({
    env: {},
    run() {
      called = true;
    },
  });

  assert.equal(result.synced, false);
  assert.deepEqual(result.providerNames, []);
  assert.equal(called, false);
});

test("SNS 제공자별 ID와 Secret이 모두 있을 때만 동기화 대상으로 수집한다", () => {
  const result = collectProviderSecrets({
    GOOGLE_CLIENT_ID: "google-id",
    GOOGLE_CLIENT_SECRET: "google-secret",
    NAVER_CLIENT_ID: "naver-id",
    NAVER_CLIENT_SECRET: "naver-secret",
  });

  assert.deepEqual(result.providerNames, ["google", "naver"]);
  assert.deepEqual(result.secrets, {
    GOOGLE_CLIENT_ID: "google-id",
    GOOGLE_CLIENT_SECRET: "google-secret",
    NAVER_CLIENT_ID: "naver-id",
    NAVER_CLIENT_SECRET: "naver-secret",
  });
});

test("SNS 자격정보가 한쪽만 등록되면 비밀값을 노출하지 않고 실패한다", () => {
  const secretValue = "do-not-print-this-secret";

  assert.throws(
    () => collectProviderSecrets({ KAKAO_CLIENT_SECRET: secretValue }),
    (error) => {
      assert.match(error.message, /KAKAO_CLIENT_ID/);
      assert.doesNotMatch(error.message, new RegExp(secretValue));
      return true;
    },
  );
});

test("완전한 SNS 자격정보는 Wrangler stdin으로만 전달한다", () => {
  let invocation;
  const result = syncProviderSecrets({
    env: {
      CLOUDFLARE_API_TOKEN: "cloudflare-token",
      GOOGLE_CLIENT_ID: "google-id",
      GOOGLE_CLIENT_SECRET: "google-secret",
    },
    run(command, args, options) {
      invocation = { command, args, options };
      return { status: 0 };
    },
  });

  assert.equal(result.synced, true);
  assert.deepEqual(result.providerNames, ["google"]);
  assert.equal(invocation.command, process.execPath);
  assert.deepEqual(invocation.args.slice(-4), ["secret", "bulk", "--config", "wrangler.jsonc"]);
  assert.deepEqual(JSON.parse(invocation.options.input), {
    GOOGLE_CLIENT_ID: "google-id",
    GOOGLE_CLIENT_SECRET: "google-secret",
  });
});
// SOFTM-SNS-SECRET-SYNC-TEST END
