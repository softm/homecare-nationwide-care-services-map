# /** SOFTM-PHOTO-REPAIR START 날짜:20270102 : 첨부 추출과 원본 검증을 분리하고 확인된 결과만 이어서 게시 */
# /** SOFTM-PHOTO-PACE START 날짜:20270102 : 동시에 실행하는 작업 수와 전체 요청 간격을 별도로 제한 */
import math
from email.utils import parsedate_to_datetime
from itertools import islice
# /** SOFTM-PHOTO-PACE END */
import argparse
import gzip
import json
import time
import threading
from concurrent.futures import ThreadPoolExecutor
from collections import Counter, defaultdict
from urllib.parse import urljoin

import requests
import sync_nhis_static as nhis
from original_photos import (ARTICLE, original_url, ORIGINAL, THUMB, article_id, attachment, needs_board, priority,
                             retain_verified, service_document, signature)

ROOT = nhis.DATA_ROOT
STATE = ROOT / 'checkpoints/photo-originals.json'


class Pause(Exception):
    pass


AGENT = 'NationwideCareStaticCollector/1.0'


# /** SOFTM-PHOTO-PACE START 날짜:20270102 : 실행 환경에 상관없이 같은 합산 상한과 간격을 적용한다 */
WORKERS = 10
INTERVAL = 0.5
REQUESTS = 15000
SECONDS = 7500


def retry_after(value):
    if not value:
        return 0
    try:
        if value.strip().isdigit():
            return int(time.time()) + int(value)
        return int(parsedate_to_datetime(value).timestamp())
    except (TypeError, ValueError, OverflowError, OSError):
        return 0
# /** SOFTM-PHOTO-PACE END */


class Client(requests.Session):
    """모든 스레드와 목록 이동 요청이 같은 횟수·시간·중단 상태를 공유한다."""
    def __init__(self, budget, seconds, interval=INTERVAL):  # SOFTM-PHOTO-PACE 날짜:20270102 : 합산 요청 간격 공통화
        super().__init__()
        self.headers.update({'User-Agent': AGENT, 'Accept-Language': 'ko-KR,ko;q=0.9'})
        self.calls = 0
        self.stats = Counter()
        self.end = time.monotonic() + seconds
        self.budget = budget
        self.lock = threading.Lock()
        self.stop = threading.Event()
        self.reason = ''
        self.interval = interval
        self.next_start = 0
        self.local = threading.local()
        self.sessions = []
        # /** SOFTM-PHOTO-PACE START 날짜:20270102 : 간격 대기 중에도 응답이 돌아온 요청은 동시 요청 수에서 뺀다 */
        self.meter = threading.Lock()
        self.active = self.peak = self.resume_after = 0
        self.first_start = None
        self.last_end = None

    def metrics(self, workers, verified):
        duration = self.last_end - self.first_start if self.first_start is not None else 0
        return dict(workers=workers, peakRequests=self.peak, interval=self.interval, requestLimit=self.budget,
                    elapsedSeconds=round(duration, 3), calls=self.calls, verified=verified,
                    requestsPerSecond=round(self.calls/duration, 3) if duration else 0,
                    verifiedPerHour=round(verified*3600/duration, 2) if duration else 0)
    # /** SOFTM-PHOTO-PACE END */

    def close(self):
        for session in self.sessions:
            session.close()
        super().close()

    def halt(self, reason):
        self.reason = reason
        self.stop.set()
        raise Pause(reason)

    def request(self, method, url, **options):
        kind = 'image' if url.startswith((ORIGINAL, THUMB)) else 'detail' if url.startswith(ARTICLE) else 'board'
        with self.lock:
            if self.stop.is_set():
                raise Pause(self.reason)
            if self.calls >= self.budget or max(self.next_start, time.monotonic()) >= self.end:
                raise Pause('budget')
            if self.stop.wait(max(0, self.next_start - time.monotonic())):
                raise Pause(self.reason)
            if time.monotonic() >= self.end:
                raise Pause('budget')
            self.next_start = time.monotonic() + self.interval
            self.calls += 1
            self.stats[kind] += 1
            slot = 'binary' if kind == 'image' else 'html'
            session = getattr(self.local, slot, None)
            if session is None:
                session = requests.Session()
                session.headers.update(self.headers)
                self.sessions.append(session)
                setattr(self.local, slot, session)
        # /** SOFTM-PHOTO-PACE START 날짜:20270102 : 실제 전송 구간만 측정하고 서버가 지정한 대기 시각은 빠뜨리지 않는다 */
        with self.meter:
            if self.first_start is None:
                self.first_start = time.monotonic()
            self.active += 1
            self.peak = max(self.peak, self.active)
            if self.calls % 120 == 0:
                print('photo progress', dict(self.stats), 'peak requests', self.peak, flush=True)
        try:
            response = session.request(method, url, **{**options, 'allow_redirects': False})
            if response.status_code in (403, 429) or response.status_code >= 500:
                with self.meter:
                    self.resume_after = max(self.resume_after, retry_after(response.headers.get('Retry-After')))
                response.close()
                self.halt('rate-limited' if response.status_code in (403, 429, 503) else 'upstream-error')
        finally:
            with self.meter:
                self.active -= 1
                self.last_end = time.monotonic()
        # /** SOFTM-PHOTO-PACE END */
        # The NHIS paging POST redirects to the same board. Never follow an attachment or foreign redirect.
        if response.status_code == 302 and url == nhis.PHOTO_PAGE and method.upper() == 'POST':
            target = urljoin(url, response.headers.get('Location', ''))
            response.close()
            if target.split('?', 1)[0] == nhis.PHOTO_PAGE:
                return self.get(target, timeout=(8, 25))
            raise ValueError('공단 목록 이동 경로 오류')
        if response.status_code != 200:  # SOFTM-PHOTO-PACE 날짜:20270102 : 제한과 서버 장애는 전송 단계에서 전체 워커에 알림
            response.close()
            raise ValueError(f'HTTP {response.status_code}')
        return response


def image_prefix(client, url):
    with client.get(url, timeout=(8, 25), stream=True) as response:
        head = next(response.iter_content(512), b'')
    if not head:
        return False
    if len(head) >= 32 and (head.startswith((b'\xff\xd8\xff', b'\x89PNG\r\n\x1a\n', b'GIF87a', b'GIF89a', b'BM'))
                            or (head.startswith(b'RIFF') and head[8:12] == b'WEBP')):
        return True
    nhis.reject_photo_notice(head.decode('utf-8', errors='ignore'))
    raise ValueError('이미지 응답 형식 불명')


def extract(client, doc, photo):
    identity, code, key = doc['id'], doc['serviceCode'], photo['key']
    number = article_id(photo, identity, code)
    if photo['thumbnailUrl'] != THUMB + key:
        raise ValueError('썸네일 키 불일치')
    body = client.get(photo['detailUrl'], timeout=(8, 25)).text
    nhis.check_article(body, {'articleId': number}, {'ltcAdminSym': identity, 'adminPttnCd': code})
    url = attachment(body, key)
    result = {'detailUrl': photo['detailUrl'], 'url': url}
    if url and (not photo.get('title', '').strip() or nhis.needs_photo_title(photo)):
        parser = nhis.PhotoTitleParser()
        parser.feed(body)
        result['title'] = nhis.clean(''.join(parser.parts))
    return result


def validate_candidate(board, photo, item):
    article_id(photo, board['id'], board['serviceCode'])
    if item['detailUrl'] != photo['detailUrl'] or photo['thumbnailUrl'] != THUMB + photo['key']:
        raise ValueError('게시글 또는 썸네일 변경')
    if not isinstance(item['url'], str) or item['url'] != original_url(item['url'], photo['key']):
        raise ValueError('검증 대기 원본 주소 불일치')


def verify(client, doc, photo, item):
    validate_candidate(doc, photo, item)
    if not item['url']:
        if image_prefix(client, photo['thumbnailUrl']):
            raise ValueError('첨부란은 비었으나 썸네일 존재')
    elif not image_prefix(client, item['url']):
        raise ValueError('원본 0바이트')


def publish(doc, photo, item):
    if not pending(photo):
        return
    if not item['url']:
        number = article_id(photo, doc['id'], doc['serviceCode'])
        doc.setdefault('articlesWithoutAttachment', []).append({
            'articleId': number, 'key': photo['key'], 'page': photo['page'], 'detailUrl': photo['detailUrl'],
            'reason': 'empty-attachment-and-thumbnail'})
        doc['photos'].remove(photo)
        doc['count'] = len(doc['photos'])
        return
    photo['url'] = item['url']
    if item.get('title') and (not photo.get('title') or nhis.needs_photo_title(photo)):
        photo.update(title=item['title'], alt=item['title'], titleSource='detail')
        photo.pop('titleStatus', None)
    elif 'title' in item and not item['title'] and not photo.get('title'):
        photo.update(titleStatus='source-empty', alt=photo.get('alt') or '기관 등록사진')


def reconcile(client, doc, code):
    board = nhis.collect_photos({'id': doc['id']}, code, 0, 'remote', client=client, resolve_titles=False)
    if not board.get('collectionComplete'):
        raise ValueError('게시판 미완료')
    if code == doc['serviceCode']:
        retain_verified(doc, board)
        doc.pop('verifiedServiceCodes', None)
        doc.update(board)
    elif signature(doc) == signature(board) and not needs_board(doc):
        doc['verifiedServiceCodes'] = sorted(set(doc.get('verifiedServiceCodes', [])) | {code})
    else:
        doc.setdefault('byService', {})[code] = board


def desired_codes():
    result = defaultdict(list)
    base = ROOT.parent / 'care'
    for config in json.loads((base / 'manifest.json').read_text()).values():
        if config['source'] == 'nhis':
            for row in json.loads(gzip.decompress((base / config['file']).read_bytes())):
                result[row['i']].append(row['t'])
    return result


def documents(doc):
    return [doc, *doc.get('byService', {}).values()]


def pending(photo):
    return not photo.get('url', '').startswith(ORIGINAL + '?')


def report(codes):
    counts = Counter()
    for path in (ROOT / 'photos').glob('*/*.json'):
        doc = json.loads(path.read_bytes())
        counts['institutions'] += 1
        counts['unverifiedServices'] += sum(service_document(doc, c) is None for c in codes[doc['id']])
        for board in documents(doc):
            counts['boardsToCheck'] += int(needs_board(board))
            counts['missingAttachments'] += len(board.get('articlesWithoutAttachment', []))
            counts['photos'] += len(board['photos'])
            counts['pending'] += sum(map(pending, board['photos']))
            counts['emptyTitles'] += sum(not p.get('title', '').strip() for p in board['photos'])
    counts['originals'] = counts['photos'] - counts['pending']
    return dict(counts)


def name_for(board, key):
    return f"{board['id']}/{board['serviceCode']}/{key}"


def reuse(doc, state):
    """이미 양쪽 게시판에 등재된 동일 첨부만 재사용한다. 급여별 사진 목록은 건드리지 않는다."""
    if not doc.get('byService'):
        return 0
    urls = defaultdict(set)
    targets = []
    for code, board in [(doc['serviceCode'], doc), *doc['byService'].items()]:
        if (board['serviceCode'] != code or board['id'] != doc['id'] or board.get('institutionId') != doc['id']
                or board.get('institutionTypeCode') != board['serviceCode'] or needs_board(board)):
            continue
        for photo in board['photos']:
            if photo['thumbnailUrl'] != THUMB + photo['key']:
                continue
            try:
                number = article_id(photo, board['id'], board['serviceCode'])
            except ValueError:
                continue
            pair = number, photo['key'], photo.get('date')
            name = name_for(board, photo['key'])
            if pending(photo):
                if name not in state.get('retry', {}) and name not in state.get('verification', {}):
                    targets.append((pair, photo))
            elif original_url(photo['url'], photo['key']):
                urls[pair].add(photo['url'])
    count = 0
    for pair, photo in targets:
        if len(urls[pair]) == 1:
            photo['url'] = next(iter(urls[pair]))
            count += 1
    return count


def reuse_existing(state):
    count = 0
    for path in (ROOT / 'photos').glob('*/*.json'):
        raw = path.read_bytes()
        if b'"byService"' not in raw:
            continue
        doc = json.loads(raw)
        if doc['id'] != path.stem:
            raise ValueError('사진 경로 기관 불일치')
        changed = reuse(doc, state)
        if changed:
            nhis.write_json(path, doc)
            count += changed
    return count


def attempt(client, fn, *args):
    try:
        return fn(client, *args)
    except Pause as exc:
        return exc
    except (requests.RequestException, ValueError) as exc:
        if isinstance(exc, nhis.PhotoResponseError) and '점검' in str(exc):
            client.reason = 'maintenance'
            client.stop.set()
            return Pause('maintenance')
        return exc


class Pipeline:
    def __init__(self, client, state, executor, mode='both'):
        self.client = client
        self.state = state
        self.executor = executor
        self.mode = mode
        self.queue = state.setdefault('verification', {})
        self.retry = state.setdefault('retry', {})
        self.jobs = {}
        self.dirty = {}
        self.now = int(time.time())
        self.stats = Counter()

    def fail(self, name, exc):
        tries = self.retry.get(name, {}).get('tries', 0) + 1
        reason = type(exc).__name__ if isinstance(exc, requests.RequestException) else str(exc)[:130]
        self.retry[name] = dict(reason=reason, tries=tries, next=self.now + 3600 * min(168, 2 ** min(tries, 8)))
        self.stats['failed'] += 1

    def board(self, path, doc, key, code):
        name = name_for(doc, key)
        if self.retry.get(name, {}).get('next', 0) > self.now:
            return
        result = attempt(self.client, reconcile, doc, code)
        if isinstance(result, Pause):
            raise result
        if isinstance(result, Exception):
            self.fail(name, result)
        else:
            self.retry.pop(name, None)
            nhis.write_json(path, doc)

    # /** SOFTM-PHOTO-PACE START 날짜:20270102 : 서로 다른 기관만 병렬화하고 기관별 페이지 처리와 파일 저장 순서를 유지한다 */
    def fetch_boards(self, doc, groups, refresh):
        results = []
        for group in (['board'] if refresh else []) + groups:
            if group != 'board' and service_document(doc, group) is not None:
                continue
            key = group.split(',')[0]
            code = doc['serviceCode'] if key == 'board' else key
            name = name_for(doc, key)
            if self.retry.get(name, {}).get('next', 0) > self.now:
                continue
            result = attempt(self.client, reconcile, doc, code)
            results.append((name, result))
            if isinstance(result, Pause):
                break
        return results

    def prepare_boards(self, batch, codes, phase):
        tasks = []
        for path, doc in batch:
            groups = sorted(set(codes[doc['id']]))
            missing = [g for g in groups if service_document(doc, g) is None]
            refresh = (phase == 'boards' or bool(missing)) and needs_board(doc)
            if refresh or missing:
                tasks.append((path, doc, self.executor.submit(self.fetch_boards, doc, groups, refresh)))
        # 수집 스레드가 재시도 목록을 다 읽은 뒤 단일 스레드에서만 결과를 합친다.
        completed = [(path, doc, task.result()) for path, doc, task in tasks]
        paused = None
        for path, doc, results in completed:
            changed = False
            for name, result in results:
                if isinstance(result, Pause):
                    paused = result
                elif isinstance(result, Exception):
                    self.fail(name, result)
                else:
                    self.retry.pop(name, None)
                    self.stats['boardsChecked'] += 1
                    changed = True
            if changed:
                nhis.write_json(path, doc)
        if paused:
            nhis.write_json(STATE, self.state)
            raise Pause(self.client.reason or str(paused))
    # /** SOFTM-PHOTO-PACE END */

    def add(self, path, doc, board, photo):
        name = name_for(board, photo['key'])
        if not pending(photo):
            self.queue.pop(name, None)
            self.retry.pop(name, None)
            return
        if name in self.queue:
            try:
                validate_candidate(board, photo, self.queue[name])
            except (ValueError, KeyError, TypeError):
                self.queue.pop(name)
        if self.retry.get(name, {}).get('next', 0) > self.now:
            return
        if (self.mode == 'verify' and name not in self.queue) or (self.mode == 'extract' and name in self.queue):
            return
        if self.mode == 'extract' and len(self.queue) >= 3000:
            raise Pause('verify-backlog')
        self.jobs[name] = (path, doc, board, photo)
        if len(self.jobs) >= 64:
            self.flush()

    def stage(self, checking):
        tasks = {}
        for name, (_, _, board, photo) in self.jobs.items():
            if checking and name in self.queue:
                tasks[name] = self.executor.submit(attempt, self.client, verify, board, photo, self.queue[name])
            elif not checking and name not in self.queue:
                tasks[name] = self.executor.submit(attempt, self.client, extract, board, photo)
        paused = None
        for name, task in tasks.items():
            result = task.result()
            path, doc, board, photo = self.jobs[name]
            if isinstance(result, Pause):
                paused = result
            elif isinstance(result, Exception):
                self.fail(name, result)
                if checking and (not self.queue[name]['url'] or self.retry[name]['tries'] % 3 == 0):
                    self.queue.pop(name)
            elif checking:
                item = self.queue.pop(name)
                publish(board, photo, item)
                self.dirty[path] = doc
                self.retry.pop(name, None)
                self.stats['verified' if item['url'] else 'empty'] += 1
            else:
                self.queue[name] = result
                self.stats['extracted' if result['url'] else 'emptyCell'] += 1
        for path, doc in self.dirty.items():
            nhis.write_json(path, doc)
        self.dirty.clear()
        if tasks:
            nhis.write_json(STATE, self.state)
        if paused:
            raise Pause(self.client.reason or str(paused))

    def flush(self):
        if not self.jobs:
            return
        # /** SOFTM-PHOTO-RESUME START 날짜:20270102 : 짧은 재개 실행에서도 이미 추출한 첨부부터 검증한다 */
        ready = [name for name in self.jobs if name in self.queue]
        if self.mode == 'both' and ready:
            self.stage(True)
            for name in ready:
                del self.jobs[name]
        # /** SOFTM-PHOTO-RESUME END */
        if self.mode != 'verify':
            self.stage(False)
        if self.mode != 'extract':
            self.stage(True)
        self.jobs.clear()


def run(pipe, codes):
    state = pipe.state
    paths = sorted((ROOT / 'photos').glob('*/*.json'))
    indexed = {path.stem: path for path in paths}
    # 대기열과 재시도는 커서보다 앞선 기관도 처리한다. 동일 기관은 한 번만 읽는다.
    grouped = defaultdict(list)
    for name in sorted(pipe.retry.keys() | pipe.queue.keys(), key=lambda n: pipe.retry.get(n, {}).get('next', 0)):
        if pipe.retry.get(name, {}).get('next', 0) <= pipe.now:
            grouped[name.split('/')[0]].append(name)
    for identity, names in grouped.items():
        path = indexed.get(identity)
        doc = json.loads(path.read_bytes()) if path else None
        if doc and doc['id'] != identity:
            raise ValueError('사진 경로 기관 불일치')
        for name in names:
            _, code, key = name.split('/', 2)
            board = next((d for d in documents(doc) if d['serviceCode'] == code), None) if doc else None
            photo = next((p for p in board['photos'] if p['key'] == key), None) if board else None
            if photo:
                pipe.add(path, doc, board, photo)
            elif board and (key == 'board' or key in {c.split(',')[0] for c in codes[identity]}):
                if pipe.mode == 'both':
                    pipe.flush()
                    if (key == 'board' and needs_board(doc)) or (key != 'board' and not service_document(doc, key)):
                        pipe.board(path, doc, key, code if key == 'board' else key)
                    else:
                        pipe.retry.pop(name, None)
            else:
                # /** SOFTM-PHOTO-RESUME START 날짜:20270102 : 정기 갱신으로 사라진 키의 실패 이력은 새 사진과 분리 보관 */
                if name in pipe.retry:
                    state.setdefault('retiredRetries', {})[name] = pipe.retry.pop(name)
                pipe.queue.pop(name, None)
                # /** SOFTM-PHOTO-RESUME END */
    pipe.flush()
    if pipe.mode == 'verify':
        return
    phases = ['covers', 'boards', 'remaining']
    initial = state.get('phase', 'covers')
    for phase in phases[phases.index(initial):]:
        state['phase'] = phase
        # /** SOFTM-PHOTO-PACE START 날짜:20270102 : 완료 전에는 미처리 묶음의 첫 기관보다 커서를 앞당기지 않는다 */
        cursor = state.get('cursor', '')
        remaining = (p for p in paths if p.stem >= cursor)
        while window := list(islice(remaining, 64)):
            if not pipe.jobs:
                state['cursor'] = window[0].stem
            batch = [(p, json.loads(p.read_bytes())) for p in window]
            if any(doc['id'] != path.stem for path, doc in batch):
                raise ValueError('사진 경로 기관 불일치')
            if pipe.mode == 'both' and phase in ('covers', 'boards'):
                pipe.prepare_boards(batch, codes, phase)
            if phase != 'boards':
                for path, doc in batch:
                    if not pipe.jobs:
                        state['cursor'] = path.stem
                    for board in documents(doc):
                        ordered = sorted(board['photos'], key=priority)
                        for photo in ordered[:1] if phase == 'covers' else ordered:
                            pipe.add(path, doc, board, photo)
        # /** SOFTM-PHOTO-PACE END */
        pipe.flush()
        state['cursor'] = ''
    state['phase'] = 'covers'


def main():
    parser = argparse.ArgumentParser()
    # /** SOFTM-PHOTO-PACE START 날짜:20270102 : 로컬과 정기 실행의 병렬도와 속도 설정을 일치시킨다 */
    parser.add_argument('--requests', type=int, default=REQUESTS)
    parser.add_argument('--seconds', type=int, default=SECONDS)
    parser.add_argument('--workers', type=int, choices=range(1, WORKERS + 1), default=WORKERS)
    parser.add_argument('--interval', type=float, default=INTERVAL)
    # /** SOFTM-PHOTO-PACE END */
    parser.add_argument('--stage', choices=('both', 'extract', 'verify', 'reuse'), default='both')
    args = parser.parse_args()
    # /** SOFTM-PHOTO-PACE START 날짜:20270102 : 0·음수·무한대 설정에 의한 무제한 실행을 방지한다 */
    if not math.isfinite(args.interval) or args.interval <= 0 or min(args.seconds, args.requests) <= 0:
        parser.error('interval, seconds and requests must be positive')
    # /** SOFTM-PHOTO-PACE END */
    state = json.loads(STATE.read_bytes()) if STATE.exists() else {}
    if state.get('resumeAfter', 0) > time.time() and args.stage != 'reuse':
        print('Waiting for next permitted collection window')
        return
    reused = reuse_existing(state)
    status = 'local-only'
    client = None
    if args.stage != 'reuse':
        try:
            # SOFTM-PHOTO-RESUME 날짜:20270102 : 저장된 재개 시각과 실제 응답에 따라 미처리분부터 진행
            with Client(args.requests, args.seconds, args.interval) as client, ThreadPoolExecutor(args.workers) as pool:  # SOFTM-PHOTO-PACE 날짜:20270102 : 요청 간격 전달
                pipe = Pipeline(client, state, pool, args.stage)
                run(pipe, desired_codes())
                status = 'scanned'
        except Pause as pause:
            status = str(pause)
        # /** SOFTM-PHOTO-PACE START 날짜:20270102 : 마지막 이미지 앞부분 수신과 저장까지 실측에 포함한다 */
        if client.first_start is not None:
            client.last_end = time.monotonic()
        # /** SOFTM-PHOTO-PACE END */
    if client is None and not reused:
        print(status, 'saved progress retained')
        return
    totals = report(desired_codes())
    if client is not None:
        if (not any(totals[k] for k in ('pending', 'boardsToCheck', 'unverifiedServices'))
                and not state.get('retry') and not state.get('verification')):
            status = 'complete'
        if status == 'complete' and not client.calls and state.get('totals') == totals:
            return
        # /** SOFTM-PHOTO-PACE START 날짜:20270102 : 실제 검증 건수와 요청 수를 구별해 체크포인트와 실행 로그에 남긴다 */
        wait = int(time.time()) + 86400 if status in ('rate-limited', 'maintenance', 'upstream-error') else 0
        metrics = client.metrics(args.workers, pipe.stats['verified'])
        state.update(status=status, calls=client.calls, checkedAt=nhis.now_iso(),
                     lastBatch={**client.stats, **pipe.stats, 'queued': len(pipe.queue)},
                     throughput=metrics, resumeAfter=max(wait, client.resume_after))
        print('photo throughput', json.dumps(metrics), state['lastBatch'])
        # /** SOFTM-PHOTO-PACE END */
    if reused:
        state['lastReuse'] = {'count': reused, 'checkedAt': nhis.now_iso()}
    state['totals'] = totals
    nhis.write_json(STATE, state)
    print(status, totals, 'reused:', reused, 'retry:', len(state.get('retry', {})))


if __name__ == '__main__':
    main()
# /** SOFTM-PHOTO-REPAIR END */
