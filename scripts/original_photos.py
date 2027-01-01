# /** SOFTM-PHOTO-ORIGINAL START 날짜:20270101 : 공단 목록·게시글·첨부의 식별자가 일치할 때만 원본을 사용 */
import html
import re
from collections import Counter
from html.parser import HTMLParser
from urllib.parse import urlsplit, urljoin, parse_qs

BASE = 'https://www.longtermcare.or.kr/npbs/attachfile/'
ORIGINAL = BASE + 'sendFile.web'
THUMB = BASE + 'sendFileThumbnailTop.web?keyValue='
ARTICLE = 'https://www.longtermcare.or.kr/npbs/r/a/201/selectBlbdArtiDtl.web'


def original_url(link, key):
    target = urlsplit(urljoin(BASE, link))
    query = parse_qs(target.query, keep_blank_values=True)
    order = query.get('fileOrd', [])
    if (target._replace(query='').geturl() != ORIGINAL or set(query) != {'keyValue', 'fileOrd'}
            or query['keyValue'] != [key] or len(order) != 1
            or not all(re.fullmatch('[a-zA-Z0-9_-]+', part) for part in [key, order[0]])):
        return ''
    return f'{ORIGINAL}?keyValue={key}&fileOrd={order[0]}'


def article_id(photo, identity, code):
    target = urlsplit(photo['detailUrl'])
    fields = parse_qs(target.query, keep_blank_values=True)
    ids = fields.get('artiId', [])
    if (target._replace(query='').geturl() != ARTICLE or fields.get('ltcAdminSym') != [identity]
            or fields.get('adminPttnCd') != [code] or fields.get('blbdId') != ['2203']
            or len(ids) != 1 or not ids[0]):
        raise ValueError('게시글 기관·급여·번호 불일치')
    return ids[0]


class AttachmentLinks(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = []

    def handle_starttag(self, tag, attrs):
        if tag == 'a':
            self.links.append(dict(attrs).get('href') or '')


def attachment(body, key):
    cells = re.findall(r'<th\b[^>]*>\s*첨부\s*</th>\s*<td\b[^>]*>(.*?)</td>', body, re.S | re.I)
    if len(cells) != 1:
        raise ValueError('첨부란 확인 불가')
    if not html.unescape(cells[0]).strip():
        return ''
    parser = AttachmentLinks()
    parser.feed(cells[0])
    # ThumbnailTop corresponds to the first attachment, not a guessed ordinal.
    link = original_url(parser.links[0], key) if parser.links else ''
    if not link:
        raise ValueError('원본 첨부 키·순번 확인 불가')
    return link


def priority(photo):
    if photo.get('isInstitutionCover'):
        return -1
    text = re.sub(r'\s+', '', photo.get('title') or photo.get('alt') or '')
    if re.search('화장실|욕실|목욕|세면|위생', text):
        return 4
    if re.search('식당|식사|급식|주방|조리|간식', text):
        return 3
    if re.search('프로그램|재활|물리치료|작업치료|인지|운동|체조', text):
        return 5
    # "외벽 공사" alone is not a facility category. Apply the exterior tie-break only within that category.
    if re.search('외관|외부|건물|시설전경|센터전경|주차|정원|옥상|입구|생활실|침실|거실|휴게|내부|복도|상담실|사무실', text):
        if re.search('외관|외부|건물전경|건물정면|외벽|시설전경|센터전경|건물전체|^건물$', text) and not re.search('내부|실내', text):
            return 0
        return 1
    return 2


def service_document(doc, codes):
    for code in str(codes).split(','):
        if code == doc.get('serviceCode') or code in doc.get('verifiedServiceCodes', []):
            return doc
        if code in doc.get('byService', {}):
            return doc['byService'][code]
    return None


def needs_board(doc):
    pages = doc.get('sourcePageCount')
    if not doc.get('collectionComplete') or not pages or pages != doc.get('collectedPageCount'):
        return True
    counts = Counter(p['page'] for p in doc['photos'] + doc.get('articlesWithoutAttachment', []))
    return any(counts[i] != 12 for i in range(1, pages)) or (not counts[pages] and not doc.get('explicitEmpty'))


def signature(doc):
    return [(p['key'], parse_qs(urlsplit(p['detailUrl']).query).get('artiId')) for p in doc['photos']]


def retain_verified(previous, doc):
    if not doc.get('serviceCode') or not previous or previous.get('id') != doc['id'] or previous.get('serviceCode') != doc.get('serviceCode'):
        return
    old = {(p['key'], p['detailUrl']): p for p in previous['photos']}
    absent = {(p.get('key'), p['detailUrl']): p for p in previous.get('articlesWithoutAttachment', []) if p.get('key')}
    kept = []
    for photo in doc['photos']:
        pair = photo['key'], photo['detailUrl']
        if pair in absent:
            doc.setdefault('articlesWithoutAttachment', []).append({**absent[pair], 'page': photo['page']})
            continue
        seen = old.get(pair, {})
        if seen.get('url', '').startswith(ORIGINAL + '?') and original_url(seen['url'], photo['key']):
            photo['url'] = seen['url']
        if seen.get('titleSource') == 'detail' and not photo.get('title'):
            for field in ('title', 'alt', 'titleSource'):
                photo[field] = seen[field]
        kept.append(photo)
    doc.update(photos=kept, count=len(kept))
    if previous.get('verifiedServiceCodes') and signature(previous) == signature(doc):
        doc['verifiedServiceCodes'] = previous['verifiedServiceCodes']
    if previous.get('byService'):
        doc['byService'] = previous['byService']
# /** SOFTM-PHOTO-ORIGINAL END */
