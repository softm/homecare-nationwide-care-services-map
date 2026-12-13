#!/usr/bin/env python3
"""서버에서 공단 프로그램(17)만 급여별로 보완하고 배치 진행을 보존한다."""
# /** SOFTM-PROGRAM-SERVER START 날짜:20261213 : 다른 상세·사진 수집과 분리하고 검증된 급여 원문만 갱신 */
from __future__ import annotations
import argparse
import concurrent.futures
import copy
import json
import os
from pathlib import Path
import threading
import time
import requests
from sync_nhis_static import ROOT, PHOTO_PAGE, load_json, now_iso, parse_official_detail_tab, request_official_detail_tab, write_gzip_json, write_json

PROFILE = 'program-service-v1'
PRIORITY = ['24119001185', '32820000484', '32714000569']
MAX_ATTEMPTS = 3


def verified(detail, code):
    tab = detail.get('officialPage', {}).get('tabs', {}).get('17', {})
    return tab.get('serviceCode') == code and isinstance(tab.get('programs'), list) and detail.get('sections', {}).get('programs') == tab['programs']


def inventory(root, failures):
    paths = sorted((root / 'data/nhis/details').glob('*/*.json.gz'))
    counts = dict(totalInstitutions=len(paths), completedInstitutions=0, totalServices=0, completedServices=0, blockedServices=0)
    pending = []
    for path in paths:
        doc = load_json(path, None)
        if not doc or not doc.get('serviceDetails'):
            raise ValueError(f'상세 급여정보 누락: {path.name}')
        codes = []
        done = 0
        for code, detail in doc['serviceDetails'].items():
            counts['totalServices'] += 1
            if verified(detail, code):
                counts['completedServices'] += 1
                done += 1
            elif failures.get(f'{doc["id"]}:{code}', {}).get('attempts', 0) < MAX_ATTEMPTS:
                codes.append(code)
            else:
                counts['blockedServices'] += 1
        if done == len(doc['serviceDetails']):
            counts['completedInstitutions'] += 1
        if codes:
            pending.append((path, codes))
    pending.sort(key=lambda item: (PRIORITY.index(item[0].name[:-8]) if item[0].name[:-8] in PRIORITY else len(PRIORITY), str(item[0])))
    counts['remainingInstitutions'] = counts['totalInstitutions'] - counts['completedInstitutions']
    counts['remainingServices'] = counts['totalServices'] - counts['completedServices']
    counts['retryableInstitutions'] = len(pending)
    return pending, counts


def update_programs(document, code, tab):
    if tab.get('serviceCode') != code or not isinstance(tab.get('programs'), list):
        raise ValueError('검증되지 않은 급여별 프로그램')
    detail = document['serviceDetails'][code]
    detail.setdefault('officialPage', {}).setdefault('tabs', {})['17'] = tab
    detail.setdefault('sections', {})['programs'] = tab['programs']
    detail['unavailableSections'] = [v for v in detail.get('unavailableSections', []) if v != 'programs']
    detail['availableSections'] = [v for v in detail.get('availableSections', []) if v != 'programs'] + (['programs'] if tab['programs'] else [])
    detail['failures'] = [v for v in detail.get('failures', []) if v.get('section') not in ('programs', 'officialPage:17')]
    if document.get('institutionTypeCode') == code:
        document['programs'] = tab['programs']
        document.setdefault('officialPage', {}).setdefault('tabs', {})['17'] = tab


def collect_one(root, item, previous_failures, stop, deadline):
    path, codes = item
    document = load_json(path, None)
    if not document:
        raise ValueError(f'상세 파일을 읽을 수 없습니다: {path}')
    original = copy.deepcopy(document)
    iid = document['id']
    source_path = root / 'source-data/nhis/programs' / iid[:2] / f'{iid}.json.gz'
    source = load_json(source_path, {'institutionId': iid, 'services': {}})
    successes, errors = [], {}
    with requests.Session() as session:
        session.headers.update({'User-Agent': 'NationwideCareStaticCollector/1.0', 'Accept-Language': 'ko-KR'})
        for code in codes:
            if stop.is_set() or time.monotonic() >= deadline:
                break
            key = f'{iid}:{code}'
            try:
                html = request_official_detail_tab(session, iid, code, 17)
                tab = parse_official_detail_tab(html, 17, code)
                tab['sourceUrl'] = PHOTO_PAGE + f'?ltcAdminSym={iid}&adminPttnCd={code}&aTab=17&searchType={code}'
                update_programs(document, code, tab)
                source['services'][code] = {k: tab[k] for k in ('sourceUrl', 'serviceCode', 'collectedAt', 'lastModifiedDate', 'tables')}
                successes.append(key)
            except (requests.RequestException, ValueError, RuntimeError) as error:
                message = str(error)[:300]
                errors[key] = {'attempts': previous_failures.get(key, {}).get('attempts', 0) + 1, 'lastError': message, 'updatedAt': now_iso()}
                if '429 Client Error' in message or '403 Client Error' in message:
                    stop.set()
            time.sleep(.2)
    if successes:
        # 프로그램 외 정원·인력·시설·비급여가 바뀌지 않았는지 저장 전에 검증한다.
        for code, detail in original['serviceDetails'].items():
            for key, value in detail.get('sections', {}).items():
                if key != 'programs':
                    assert document['serviceDetails'][code]['sections'][key] == value
        for key in ('basic', 'capacity', 'staff', 'facility', 'nonCovered', 'evaluation'):
            assert original.get(key) == document.get(key)
        write_gzip_json(path, document)
        write_gzip_json(source_path, source)
    return successes, errors


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--limit', type=int, default=500)
    parser.add_argument('--workers', type=int, default=3)
    parser.add_argument('--max-seconds', type=int, default=900)
    args = parser.parse_args()
    if not 1 <= args.limit <= 1000 or not 1 <= args.workers <= 3 or not 30 <= args.max_seconds <= 1200:
        parser.error('limit 1~1000, workers 1~3, max-seconds 30~1200')
    if os.environ.get('GITHUB_ACTIONS') != 'true':
        parser.error('실제 재수집은 GitHub Actions 서버에서만 실행합니다.')
    state_path = ROOT / 'data/nhis/checkpoints/programs-v1.json'
    state = load_json(state_path, {})
    if state.get('profile') not in (None, PROFILE):
        raise ValueError('지원하지 않는 프로그램 체크포인트')
    failures = dict(state.get('failures', {}))
    pending, before = inventory(ROOT, failures)
    print(json.dumps(before, ensure_ascii=False), flush=True)
    stop = threading.Event()
    deadline = time.monotonic() + args.max_seconds
    batch_success = batch_errors = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=args.workers) as pool:
        tasks = [pool.submit(collect_one, ROOT, item, failures, stop, deadline) for item in pending[:args.limit]]
        for future in concurrent.futures.as_completed(tasks):
            successes, errors = future.result()
            for key in successes:
                failures.pop(key, None)
            failures.update(errors)
            batch_success += len(successes)
            batch_errors += len(errors)
            if batch_errors >= 10 and batch_success == 0:
                stop.set()
            if successes or errors:
                print(f'급여 완료 {batch_success} / 이번 실패 {batch_errors}', flush=True)
    _, counts = inventory(ROOT, failures)
    status = 'paused' if stop.is_set() else 'running' if counts['retryableInstitutions'] else 'completed_with_failures' if counts['remainingServices'] else 'completed'
    state = {'profile': PROFILE, 'startedAt': state.get('startedAt') or now_iso(), 'updatedAt': now_iso(), 'status': status, **counts, 'batchCompletedServices': batch_success, 'batchFailedServices': batch_errors, 'failures': failures}
    write_json(state_path, state)
    print(json.dumps({k: v for k, v in state.items() if k != 'failures'}, ensure_ascii=False), flush=True)
    if os.environ.get('GITHUB_STEP_SUMMARY'):
        with open(os.environ['GITHUB_STEP_SUMMARY'], 'a') as output:
            output.write(f"## 급여별 프로그램 재수집\n\n|항목|값|\n|---|---:|\n|완료 기관|{counts['completedInstitutions']} / {counts['totalInstitutions']}|\n|완료 급여|{counts['completedServices']} / {counts['totalServices']}|\n|재시도 한도 도달|{counts['blockedServices']}|\n|상태|{status}|\n")
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
# /** SOFTM-PROGRAM-SERVER END */
