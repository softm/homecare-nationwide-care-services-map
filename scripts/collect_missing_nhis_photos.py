#!/usr/bin/env python3
"""공단 사진 미수집 기관과 과거 상한에 걸린 기관을 재개 가능한 방식으로 수집한다."""

# /** SOFTM-NHIS-MISSING-PHOTOS START 날짜:20260904 : 상세 완료 체크포인트와 기존 사진을 건드리지 않고 사진만 안전하게 채우기 위한 전용 실행기 */
import argparse
from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait
import fcntl
import json
from pathlib import Path
import signal
import threading
import time

import requests
import sync_nhis_static as sync

DATA = sync.DATA_ROOT
STOP = threading.Event()
LEGACY_PHOTO_CAP = 10


def photo_path(institution_id):
    return DATA / "photos" / institution_id[:2] / f"{institution_id}.json"


def valid_photo(document, institution_id):
    return (isinstance(document, dict) and document.get("id") == institution_id
            and isinstance(document.get("photos"), list)
            and document.get("count") == len(document["photos"])
            and bool(document.get("checkedAt")))


def needs_collection(document, institution_id, refresh_capped=False):
    if not valid_photo(document, institution_id):
        return True
    return bool(refresh_capped and not document.get("collectionComplete")
                and int(document.get("count") or 0) >= LEGACY_PHOTO_CAP)


def migration_progress(previous, candidate_count):
    previous_total = int(previous.get("migrationTotal") or previous.get("candidateCount") or 0)
    previous_remaining = int(previous.get("remaining") or 0)
    previous_completed = int(previous.get("migrationCompleted") or max(0, previous_total - previous_remaining))
    total = max(previous_total, previous_completed + candidate_count)
    return total, max(0, total - candidate_count)


def fetch_photo(institution, max_photos):
    code = sync.preferred_service(institution, "")
    if not code:
        return None, "급여종류 코드 없음", False
    for attempt in range(3):
        if STOP.is_set():
            return None, "수집 중지", False
        try:
            document = sync.collect_photos(institution, code, max_photos, "remote")
            if not valid_photo(document, institution["id"]):
                raise ValueError("사진 JSON 규격 불일치")
            sync.validate_photo_replacement(photo_path(institution["id"]), document, institution["id"])  # SOFTM-PHOTO-GUARD 날짜:20270101 : 제한 수집으로 기존 정상본을 대체하지 않음
            STOP.wait(0.4)
            return document, None, False
        # /** SOFTM-PHOTO-RETRY START 날짜:20270101 : 확정적인 검증 실패를 즉시 반복 호출하지 않고 원인을 남김 */
        except sync.PhotoResponseError as error:
            return None, str(error), False
        # /** SOFTM-PHOTO-RETRY END */
        except requests.HTTPError as error:
            status = error.response.status_code if error.response is not None else 0
            if status in {403, 429}:
                STOP.set()
                return None, f"공단 사진 페이지 HTTP {status}: 수집 중지", True
            message = f"공단 사진 페이지 HTTP {status}"
        except (requests.RequestException, ValueError) as error:
            message = type(error).__name__
        if attempt < 2:
            STOP.wait(2 ** (attempt + 1))
    return None, message, False


def save_progress(state, failures):
    photo_ids = sorted(path.stem for path in (DATA / "photos").glob("*/*.json"))
    remaining = max(0, state["candidateCount"] - state["success"])
    state.update(updatedAt=sync.now_iso(), photoManifestCount=len(photo_ids), remaining=remaining)
    if state.get("mode") == "capped-refresh":
        state.update(
            migrationCompleted=max(0, state["migrationTotal"] - remaining),
            migrationRate=round(max(0, state["migrationTotal"] - remaining) / state["migrationTotal"] * 100, 1)
            if state["migrationTotal"] else 100.0,
        )
    sync.write_json(DATA / "checkpoints" / "photos-missing.json", state)
    sync.write_json(DATA / "failures" / "photos.json", {
        "schemaVersion": 1, "generatedAt": state["updatedAt"], "items": list(failures.values())})
    manifest = sync.load_json(DATA / "manifest.json", {})
    manifest.update(photoIds=photo_ids, photoManifestCount=len(photo_ids),
                    updatedAt=state["updatedAt"], photoCollection=state.copy())
    sync.write_json(DATA / "manifest.json", manifest)
    print(json.dumps(state, ensure_ascii=False), flush=True)


def run(workers=3, max_photos=0, limit=0, refresh_capped=False, institution_ids=None):
    catalog = sync.load_json(DATA / "catalog.json", {})["institutions"]
    requested = {str(value) for value in (institution_ids or [])}
    candidates = [item for item in catalog if (not requested or item["id"] in requested)
                  and needs_collection(sync.load_json(photo_path(item["id"]), {}), item["id"], refresh_capped)]
    targets = candidates[:limit] if limit else candidates
    target_ids = {item["id"] for item in candidates}
    failures = sync.photo_failures_by_id(DATA)  # SOFTM-PHOTO-RETRY 날짜:20270101 : 이번 후보 이외의 기존 실패도 보존
    previous = sync.load_json(DATA / "manifest.json", {}).get("photoCollection", {})
    migration_total, migration_completed = migration_progress(previous, len(candidates)) if refresh_capped else (0, 0)
    state = {"schemaVersion": 1, "scope": ["photos"], "mode": "capped-refresh" if refresh_capped else "missing-only",
             "startedAt": sync.now_iso(), "catalogCount": len(catalog),
             "candidateCount": len(candidates), "targets": len(targets), "preserved": len(catalog) - len(candidates),
             "processed": 0, "success": 0, "failed": 0, "withPhotos": 0,
             "empty": 0, "photoUrls": 0, "workers": workers, "maxPhotos": max_photos or "all", "status": "running"}
    if refresh_capped:
        state.update(migrationTotal=migration_total, migrationCompleted=migration_completed,
                     migrationRate=round(migration_completed / migration_total * 100, 1)
                     if migration_total else 100.0)
    # SOFTM-NHIS-PHOTO-PROGRESS 날짜:20261205 : 회차별 후보 수가 줄어도 최초 전체 대상과 누적 완료율을 유지
    save_progress(state, failures)
    iterator = iter(targets)
    rate_limited = False
    with ThreadPoolExecutor(max_workers=workers) as executor:
        pending = {}

        def submit_next():
            item = next(iterator, None)
            if item is not None and not STOP.is_set():
                pending[executor.submit(fetch_photo, item, max_photos)] = item

        for _ in range(workers):
            submit_next()
        while pending:
            done, _ = wait(pending, timeout=1, return_when=FIRST_COMPLETED)
            for future in done:
                item = pending.pop(future)
                document, error, limited = future.result()
                rate_limited |= limited
                if error == "수집 중지":
                    continue
                state["processed"] += 1
                if document is not None:
                    sync.write_json(photo_path(item["id"]), document)
                    failures.pop(item["id"], None)
                    state["success"] += 1
                    state["withPhotos" if document["count"] else "empty"] += 1
                    state["photoUrls"] += document["count"]
                else:
                    state["failed"] += 1
                    failures[item["id"]] = {"id": item["id"], "scope": "photos", "message": error}
                state["lastId"] = item["id"]
                if state["processed"] % 25 == 0:
                    save_progress(state, failures)
                submit_next()
    state["status"] = ("rate-limited" if rate_limited else "stopped" if STOP.is_set()
                       else "partial" if target_ids.intersection(failures) or len(targets) < len(candidates) else "complete")  # SOFTM-PHOTO-RETRY 날짜:20270101 : 타 작업 실패로 이관 상태를 변경하지 않음
    save_progress(state, failures)
    return 0 if state["status"] == "complete" else 2


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workers", type=int, choices=range(1, 4), default=3)
    parser.add_argument("--max-photos", type=int, choices=range(0, 1001), default=0,
                        help="기관당 상한. 0은 공단의 전체 페이지를 수집합니다.")
    parser.add_argument("--limit", type=int, default=0)
    parser.add_argument("--refresh-capped", action="store_true",
                        help="과거 10장 상한에 걸렸고 전체 수집 완료 표시가 없는 기관을 다시 수집합니다.")
    parser.add_argument("--institution", action="append", default=[],
                        help="지정한 기관기호만 처리합니다. 여러 번 지정할 수 있습니다.")
    args = parser.parse_args()
    if args.limit < 0:
        parser.error("--limit은 0 이상이어야 합니다.")
    for sig in (signal.SIGINT, signal.SIGTERM):
        signal.signal(sig, lambda *_: STOP.set())
    with (sync.ROOT / ".git" / "nhis-photos-collection.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            parser.error("다른 사진 전용 수집기가 이미 실행 중입니다.")
        return run(args.workers, args.max_photos, args.limit, args.refresh_capped, args.institution)


if __name__ == "__main__":
    raise SystemExit(main())
# /** SOFTM-NHIS-MISSING-PHOTOS END */
