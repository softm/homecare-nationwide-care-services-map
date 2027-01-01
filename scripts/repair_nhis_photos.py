# /** SOFTM-PHOTO-REPAIR START 날짜:20270102 : 첨부 추출과 원본 검증을 분리하고 확인된 결과만 이어서 게시 */
import argparse
import gzip
import json
import os
import time
import threading
from concurrent.futures import ThreadPoolExecutor
from urllib.robotparser import RobotFileParser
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
ROBOTS = 'https://www.longtermcare.or.kr/robots.txt'


def policy():
    with requests.get(ROBOTS, headers={'User-Agent': AGENT}, timeout=(8, 15), allow_redirects=False) as response:
        if response.status_code != 200 or not any(line.lower().strip().startswith('user-agent:') for line in response.text.splitlines()):
            raise Pause('policy-unavailable')
        rules = RobotFileParser()
        rules.parse(response.text.splitlines())
        if not all(rules.can_fetch(AGENT, url) for url in [ARTICLE, ORIGINAL, THUMB, nhis.PHOTO_PAGE]):
            raise Pause('policy-disallow')
        return rules


class Client(requests.Session):
    """모든 스레드와 목록 이동 요청이 같은 횟수·시간·중단 상태를 공유한다."""
    def __init__(self, budget, seconds, interval=2.55, rules=None):
        super().__init__()
        self.headers.update({'User-Agent': AGENT, 'Accept-Language': 'ko-KR,ko;q=0.9'})
        self.calls = 0
        self.stats = Counter()
        self.end = time.monotonic() + seconds
        self.budget = budget
        self.lock = threading.Lock()
        self.stop = threading.Event()
        self.reason = ''
        self.rules = rules
        self.interval = interval
        self.next_start = 0
        self.local = threading.local()
        self.sessions = []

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
            if self.rules and not self.rules.can_fetch(AGENT, url):
                self.halt('policy-disallow')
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
        response = session.request(method, url, **{**options, 'allow_redirects': False})
        # The NHIS paging POST redirects to the same board. Never follow an attachment or foreign redirect.
        if response.status_code == 302 and url == nhis.PHOTO_PAGE and method.upper() == 'POST':
            target = urljoin(url, response.headers.get('Location', ''))
            response.close()
            if target.split('?', 1)[0] == nhis.PHOTO_PAGE:
                return self.get(target, timeout=(8, 25))
            raise ValueError('공단 목록 이동 경로 오류')
        if response.status_code in (403, 429, 503):
            response.close()
            self.halt('rate-limited')
        if response.status_code != 200:
            response.close()
            if response.status_code >= 500:
                self.halt('upstream-error')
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
                pipe.retry.pop(name, None)
                pipe.queue.pop(name, None)
    pipe.flush()
    if pipe.mode == 'verify':
        return
    phases = ['covers', 'boards', 'remaining']
    initial = state.get('phase', 'covers')
    for phase in phases[phases.index(initial):]:
        state['phase'] = phase
        for path in paths:
            if path.stem < state.get('cursor', ''):
                continue
            if not pipe.jobs:
                state['cursor'] = path.stem
            doc = json.loads(path.read_bytes())
            if doc['id'] != path.stem:
                raise ValueError('사진 경로 기관 불일치')
            if pipe.mode == 'both' and phase in ('covers', 'boards'):
                groups = sorted(set(codes[doc['id']]))
                if phase == 'boards' or any(service_document(doc, c) is None for c in groups):
                    if needs_board(doc):
                        pipe.board(path, doc, 'board', doc['serviceCode'])
                    for group in groups:
                        if service_document(doc, group) is None:
                            code = group.split(',')[0]
                            pipe.board(path, doc, code, code)
            if phase != 'boards':
                for board in documents(doc):
                    ordered = sorted(board['photos'], key=priority)
                    for photo in ordered[:1] if phase == 'covers' else ordered:
                        pipe.add(path, doc, board, photo)
        pipe.flush()
        state['cursor'] = ''
    state['phase'] = 'covers'


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--requests', type=int, default=2800)
    parser.add_argument('--seconds', type=int, default=7600)
    parser.add_argument('--workers', type=int, choices=range(1, 11), default=1)
    parser.add_argument('--stage', choices=('both', 'extract', 'verify', 'reuse'), default='both')
    args = parser.parse_args()
    state = json.loads(STATE.read_bytes()) if STATE.exists() else {}
    if state.get('resumeAfter', 0) > time.time() and args.stage != 'reuse':
        print('Waiting for next permitted collection window')
        return
    reused = reuse_existing(state)
    status = 'local-only'
    client = None
    if args.stage != 'reuse':
        try:
            rules = policy()
            rate = rules.request_rate(AGENT)
            if rate and (rate.requests <= 0 or rate.seconds <= 0):
                raise Pause('policy-unavailable')
            delay = max(2.55, rules.crawl_delay(AGENT) or 0, rate.seconds / rate.requests if rate else 0)
            with Client(args.requests, args.seconds, delay, rules) as client, ThreadPoolExecutor(args.workers) as pool:
                pipe = Pipeline(client, state, pool, args.stage)
                run(pipe, desired_codes())
                status = 'scanned'
        except Pause as pause:
            status = str(pause)
        except requests.RequestException:
            if client is not None:
                raise
            status = 'policy-unavailable'
    if status.startswith('policy-'):
        summary = f'NHIS photo requests paused ({status}). Existing cursor preserved. Local reuse: {reused}.'
        print('::warning::' + summary)
        if os.environ.get('GITHUB_STEP_SUMMARY'):
            with open(os.environ['GITHUB_STEP_SUMMARY'], 'a', encoding='utf8') as stream:
                print(summary, file=stream)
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
        state.update(status=status, calls=client.calls, checkedAt=nhis.now_iso(),
                     lastBatch={**client.stats, **pipe.stats, 'queued': len(pipe.queue)},
                     resumeAfter=int(time.time()) + 86400 if status in ('rate-limited', 'maintenance', 'upstream-error') else 0)
    if reused:
        state['lastReuse'] = {'count': reused, 'checkedAt': nhis.now_iso()}
    state['totals'] = totals
    nhis.write_json(STATE, state)
    print(status, totals, 'reused:', reused, 'retry:', len(state.get('retry', {})))


if __name__ == '__main__':
    main()
# /** SOFTM-PHOTO-REPAIR END */
