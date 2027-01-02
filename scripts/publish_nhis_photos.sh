#!/usr/bin/env bash
# /** SOFTM-PHOTO-PACE START 날짜:20270102 : 시작 구간과 후속 구간에 동일한 검증·게시 절차를 적용한다 */
set -euo pipefail
git add data/nhis/photos data/nhis/checkpoints/photo-originals.json
if git diff --cached --quiet; then exit 0; fi
python - <<'PYMETRICS' >> "$GITHUB_STEP_SUMMARY"
import json
from pathlib import Path
state = json.loads(Path("data/nhis/checkpoints/photo-originals.json").read_bytes())
print("### 원본 수집", state["checkedAt"], state["status"])
print()
print("| 작업자 | 동시 요청 최대 | 요청 수 | 경과(초) | 검증 완료 | 시간당 검증 | 잔여 | 재시도 |")
print("|---:|---:|---:|---:|---:|---:|---:|---:|")
m = state["throughput"]
print("|", m["workers"], "|", m["peakRequests"], "|", m["calls"], "|", m["elapsedSeconds"], "|",
      m["verified"], "|", m["verifiedPerHour"], "|", state["totals"]["pending"], "|", len(state["retry"]), "|")
print()
PYMETRICS
python scripts/build_care_photos.py
python scripts/validate_nhis_static.py
node --test scripts/care-photos.test.mjs
git add data/care-photos
git config user.name 'github-actions[bot]'
git config user.email '41898282+github-actions[bot]@users.noreply.github.com'
git commit -m "$(TZ=Asia/Seoul date +%Y%m%d)_nhis_photo_originals"
# /** SOFTM-PHOTO-PACE START 날짜:20270102 : 관계없는 커밋과 경합할 때 수집분을 강제 푸시 없이 보존한다 */
for attempt in 1 2 3; do
  git fetch origin main
  git rebase origin/main
  python scripts/build_care_photos.py --check
  if git push origin HEAD:main; then break; fi
  if [ "$attempt" = 3 ]; then exit 1; fi
done
# /** SOFTM-PHOTO-PACE END */
# SOFTM-PHOTO-PAGES 날짜:20270101 : 자동 Pages 실행이 이미 있으면 같은 SHA를 중복 배포하지 않음
sha=$(git rev-parse HEAD)
if [ "$(gh api "repos/$GITHUB_REPOSITORY/pages" --jq .build_type)" != legacy ]; then exit 0; fi
for delay in 5 10 20; do
  sleep "$delay"
  started=$(gh api "repos/$GITHUB_REPOSITORY/actions/runs?head_sha=$sha&event=dynamic" \
    --jq '[.workflow_runs[] | select(.name=="pages build and deployment" and .conclusion!="cancelled")] | length')
  if [ "$started" -gt 0 ]; then echo "Pages already started for $sha"; exit 0; fi
done
if [ "$(gh api "repos/$GITHUB_REPOSITORY/commits/main" --jq .sha)" = "$sha" ]; then
  gh api -X POST "repos/$GITHUB_REPOSITORY/pages/builds" --silent
fi
# /** SOFTM-PHOTO-PACE END */
