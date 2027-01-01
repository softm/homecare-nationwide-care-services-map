# /** SOFTM-PHOTO-REPAIR START 날짜:20270101 : 원본을 하나씩 검증하고 확인된 결과만 이어서 게시 */
import argparse
import gzip
import json
import time
from collections import Counter, defaultdict
from urllib.parse import urljoin

import requests
import sync_nhis_static as nhis
from original_photos import (ORIGINAL, THUMB, article_id, attachment, needs_board, priority,
                             retain_verified, service_document, signature)

ROOT = nhis.DATA_ROOT
STATE = ROOT / 'checkpoints/photo-originals.json'


class Pause(Exception):
    pass


class Client(requests.Session):
    def __init__(self, budget, seconds):
        super().__init__()
        self.headers.update({'User-Agent': 'NationwideCareStaticCollector/1.0', 'Accept-Language': 'ko-KR,ko;q=0.9'})
        self.calls = 0
        self.end = time.monotonic() + seconds
        self.budget = budget

    def request(self, method, url, **options):
        if self.calls >= self.budget or time.monotonic() >= self.end:
            raise Pause('budget')
        if self.calls:
            time.sleep(2.55)
        self.calls += 1
        response = super().request(method, url, **{**options, 'allow_redirects': False})
        # The NHIS paging POST redirects to the same board. Never follow an attachment or foreign redirect.
        if response.status_code == 302 and url == nhis.PHOTO_PAGE and method.upper() == 'POST':
            target = urljoin(url, response.headers.get('Location', ''))
            response.close()
            if target.split('?', 1)[0] == nhis.PHOTO_PAGE:
                return self.get(target, timeout=(8, 25))
            raise ValueError('공단 목록 이동 경로 오류')
        if response.status_code in (403, 429, 503):
            response.close()
            raise Pause('rate-limited')
        if response.status_code != 200:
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
    raise ValueError('이미지 응답 형식 불명')


def resolve(client, doc, photo):
    identity, code, key = doc['id'], doc['serviceCode'], photo['key']
    number = article_id(photo, identity, code)
    if photo['thumbnailUrl'] != THUMB + key:
        raise ValueError('썸네일 키 불일치')
    body = client.get(photo['detailUrl'], timeout=(8, 25)).text
    nhis.check_article(body, {'articleId': number}, {'ltcAdminSym': identity, 'adminPttnCd': code})
    url = attachment(body, key)
    if not url:
        if image_prefix(client, photo['thumbnailUrl']):
            raise ValueError('첨부란은 비었으나 썸네일 존재')
        if photo.get('url', '').startswith(ORIGINAL):
            raise ValueError('기존 원본 보존')
        doc.setdefault('articlesWithoutAttachment', []).append({
            'articleId': number, 'key': key, 'page': photo['page'], 'detailUrl': photo['detailUrl'],
            'reason': 'empty-attachment-and-thumbnail'})
        doc['photos'].remove(photo)
        doc['count'] = len(doc['photos'])
        return
    if not image_prefix(client, url):
        raise ValueError('원본 0바이트')
    photo['url'] = url
    if not photo.get('title', '').strip() or nhis.needs_photo_title(photo):
        parser = nhis.PhotoTitleParser()
        parser.feed(body)
        title = nhis.clean(''.join(parser.parts))
        if title:
            photo.update(title=title, alt=title, titleSource='detail')
            photo.pop('titleStatus', None)
        else:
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


def process(client, doc, codes, failures, phase, now, target=None):
    def attempt(board, key, action):
        name = f"{board['id']}/{board['serviceCode']}/{key}"
        old = failures.get(name, {})
        if old.get('next', 0) > now:
            return
        try:
            action()
            failures.pop(name, None)
        except (requests.RequestException, ValueError) as exc:
            tries = old.get('tries', 0) + 1
            reason = type(exc).__name__ if isinstance(exc, requests.RequestException) else str(exc)[:130]
            failures[name] = {'reason': reason, 'tries': tries,
                              'next': now + 3600 * min(168, 2 ** min(tries, 8))}
            if isinstance(exc, nhis.PhotoResponseError) and '점검' in str(exc):
                raise Pause('maintenance')
    if phase == 'retry':
        attempt(doc, target['key'], lambda: resolve(client, doc, target))
        return
    if phase == 'boards':
        if needs_board(doc):
            attempt(doc, 'board', lambda: reconcile(client, doc, doc['serviceCode']))
        for group in sorted(set(codes)):
            if service_document(doc, group) is None:
                code = group.split(',')[0]
                attempt(doc, code, lambda: reconcile(client, doc, code))
        return
    for board in documents(doc):
        ordered = sorted(board['photos'], key=priority)
        for photo in ordered[:1] if phase == 'covers' else ordered:
            if pending(photo):
                attempt(board, photo['key'], lambda: resolve(client, board, photo))


def run(client, state, codes):
    failures = state.setdefault('retry', {})
    now = int(time.time())
    paths = sorted((ROOT / 'photos').glob('*/*.json'))
    # Retry a small bounded set before walking the cursor, even on a multi-month migration.
    indexed = {path.stem: path for path in paths}
    for name, info in sorted(list(failures.items()), key=lambda pair: pair[1]['next']):
        if info['next'] > now or client.calls >= client.budget // 10:
            break
        identity, code, key = name.split('/', 2)
        path = indexed.get(identity)
        if not path:
            failures.pop(name)
            continue
        doc = json.loads(path.read_bytes())
        board = next((d for d in documents(doc) if d['serviceCode'] == code), None)
        photo = next((p for p in board['photos'] if p['key'] == key and pending(p)), None) if board else None
        if not board:
            failures.pop(name)
            continue
        if photo:
            process(client, board, [], failures, 'retry', now, target=photo)
        elif key == 'board' or key in {c.split(',')[0] for c in codes[identity]}:
            process(client, doc, codes[identity], failures, 'boards', now)
            if (key == 'board' and not needs_board(doc)) or service_document(doc, key):
                failures.pop(name, None)
        else:
            failures.pop(name)
        nhis.write_json(path, doc)
    phases = ['covers', 'boards', 'remaining']
    phase = state.get('phase', phases[0])
    for phase in phases[phases.index(phase):]:
        state['phase'] = phase
        for path in paths:
            if path.stem < state.get('cursor', ''):
                continue
            state['cursor'] = path.stem
            doc = json.loads(path.read_bytes())
            before = nhis.json_bytes(doc)
            try:
                if phase == 'covers' and any(service_document(doc, c) is None for c in codes[doc['id']]):
                    process(client, doc, codes[doc['id']], failures, 'boards', now)
                process(client, doc, codes[doc['id']], failures, phase, now)
            finally:
                if nhis.json_bytes(doc) != before:
                    nhis.write_json(path, doc)
        state['cursor'] = ''
    state['phase'] = phases[0]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--requests', type=int, default=2800)
    parser.add_argument('--seconds', type=int, default=7600)
    args = parser.parse_args()
    codes = desired_codes()
    state = nhis.load_json(STATE, {})
    if state.get('resumeAfter', 0) > time.time():
        print('Waiting for next permitted collection window')
        return
    with Client(args.requests, args.seconds) as client:
        try:
            run(client, state, codes)
            status = 'scanned'
        except Pause as pause:
            status = str(pause)
        totals = report(codes)
        if not any(totals[k] for k in ('pending', 'boardsToCheck', 'unverifiedServices')) and not state.get('retry'):
            status = 'complete'
        if status == 'complete' and not client.calls and state.get('totals') == totals:
            return
        state.update(status=status, totals=totals, calls=client.calls, checkedAt=nhis.now_iso(),
                     resumeAfter=int(time.time()) + 86400 if status in ('rate-limited', 'maintenance') else 0)
        nhis.write_json(STATE, state)
        print(status, totals, 'retry:', len(state.get('retry', {})))


if __name__ == '__main__':
    main()
# /** SOFTM-PHOTO-REPAIR END */
