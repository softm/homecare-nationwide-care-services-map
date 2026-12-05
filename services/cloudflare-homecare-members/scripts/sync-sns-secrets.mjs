import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

// SOFTM-SNS-SECRET-SYNC START 날짜:20261205 : GitHub 비밀값에 등록된 SNS 자격정보만 Worker에 안전하게 동기화
const PROVIDERS = [
  {
    name: "google",
    clientIdKey: "GOOGLE_CLIENT_ID",
    clientSecretKey: "GOOGLE_CLIENT_SECRET",
  },
  {
    name: "kakao",
    clientIdKey: "KAKAO_CLIENT_ID",
    clientSecretKey: "KAKAO_CLIENT_SECRET",
  },
  {
    name: "naver",
    clientIdKey: "NAVER_CLIENT_ID",
    clientSecretKey: "NAVER_CLIENT_SECRET",
  },
];

function hasValue(value) {
  return typeof value === "string" && value.trim().length > 0;
}

export function collectProviderSecrets(env = process.env) {
  const secrets = {};
  const providerNames = [];

  for (const provider of PROVIDERS) {
    const clientId = env[provider.clientIdKey] ?? "";
    const clientSecret = env[provider.clientSecretKey] ?? "";
    const hasClientId = hasValue(clientId);
    const hasClientSecret = hasValue(clientSecret);

    if (!hasClientId && !hasClientSecret) {
      continue;
    }

    if (!hasClientId || !hasClientSecret) {
      const missingKey = hasClientId ? provider.clientSecretKey : provider.clientIdKey;
      throw new Error(`${provider.name} SNS 설정에 필요한 ${missingKey} 비밀값이 없습니다.`);
    }

    secrets[provider.clientIdKey] = clientId;
    secrets[provider.clientSecretKey] = clientSecret;
    providerNames.push(provider.name);
  }

  return { secrets, providerNames };
}

export function syncProviderSecrets({ env = process.env, run = spawnSync } = {}) {
  const { secrets, providerNames } = collectProviderSecrets(env);

  if (providerNames.length === 0) {
    console.log("SNS provider secrets not configured; skipping");
    return { synced: false, providerNames };
  }

  const serviceDirectory = fileURLToPath(new URL("../", import.meta.url));
  const wranglerPath = path.join(serviceDirectory, "node_modules", "wrangler", "bin", "wrangler.js");
  const result = run(
    process.execPath,
    [wranglerPath, "secret", "bulk", "--config", "wrangler.jsonc"],
    {
      cwd: serviceDirectory,
      env,
      input: JSON.stringify(secrets),
      encoding: "utf8",
      stdio: ["pipe", "inherit", "inherit"],
    },
  );

  if (result.error) {
    throw new Error(`SNS Worker 비밀값 동기화 실행 실패: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(`SNS Worker 비밀값 동기화 실패(종료 코드 ${result.status ?? "unknown"})`);
  }

  console.log(`SNS provider secrets synced: ${providerNames.join(", ")}`);
  return { synced: true, providerNames };
}

const isDirectExecution = process.argv[1]
  && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  try {
    syncProviderSecrets();
  } catch (error) {
    console.error(error instanceof Error ? error.message : "SNS Worker 비밀값 동기화에 실패했습니다.");
    process.exitCode = 1;
  }
}
// SOFTM-SNS-SECRET-SYNC END
