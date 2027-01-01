# /** SOFTM-PHOTO-REPAIR START 날짜:20270101 : 응답 이상 시 보존하고 중단 후 동일 키에서 이어서 처리 */
from copy import deepcopy
import unittest
from unittest.mock import patch, Mock
import requests
import original_photos as o
import repair_nhis_photos as r

ID = '14119001017'
KEY = 'ST001003914'
LINK = o.ORIGINAL + '?keyValue=' + KEY + '&fileOrd=GT001028584'
ARTICLE = o.ARTICLE + '?ltcAdminSym=' + ID + '&adminPttnCd=A03&blbdId=2203&artiId=123'


def response(content):
    result = requests.Response()
    result._content = content if isinstance(content, bytes) else content.encode()
    result.status_code = 200
    result.encoding = 'utf-8'
    result._content_consumed = True
    return result


def detail(link=LINK, article=ARTICLE):
    a = f'<a href="{link}">전경</a>' if link else ''
    return response(f'<form action="{article}"><span class="tbl_tit">외부사진</span><th>첨부</th><td>{a}</td></form>')


class OriginalTests(unittest.TestCase):
    def setUp(self):
        self.p = dict(key=KEY, url=o.THUMB+KEY, thumbnailUrl=o.THUMB+KEY, title='', alt='등록사진', page=1, detailUrl=ARTICLE)
        self.d = dict(id=ID, serviceCode='A03', count=1, photos=[self.p], sourcePageCount=1, collectedPageCount=1, collectionComplete=True)
        self.c = Mock()
        self.jpeg = response(b'\xff\xd8\xff' + bytes(50))

    def test_fail_closed(self):
        old = deepcopy(self.d)
        for article, image in [(detail(), b''), (detail(), b'<html>maintenance</html>'),
                               (detail(LINK.replace(KEY, 'STother')), b''),
                               (detail(LINK.replace('www.longtermcare.or.kr', 'invalid.test')), b''),
                               (detail(LINK.split('&')[0]), b''), (detail(LINK + '&fileOrd=2'), b''),
                               (detail(article=ARTICLE.replace(ID, '11153000136')), b''),
                               (detail(article=ARTICLE.replace('123', '332')), b''),
                               (response('<h1>점검</h1>'), b'')]:
            self.c.get.side_effect = [article, response(image)]
            with self.assertRaises(ValueError):
                r.resolve(self.c, self.d, self.p)
            self.assertEqual(self.d, old)

    def test_resume(self):
        self.c.get.side_effect = [detail(), r.Pause('budget')]
        failures = {}
        with self.assertRaises(r.Pause):
            r.process(self.c, self.d, [], failures, 'covers', 1)
        self.assertEqual(self.p['url'], o.THUMB+KEY)
        self.c.get.side_effect = [detail(), self.jpeg]
        r.process(self.c, self.d, [], failures, 'covers', 2)
        r.process(self.c, self.d, [], failures, 'remaining', 3)
        self.assertEqual(self.c.get.call_count, 4)
        self.assertEqual((self.p['url'], self.p['title']), (LINK, '외부사진'))
        fresh = deepcopy(self.d)
        fresh['photos'][0]['url'] = ''
        o.retain_verified(self.d, fresh)
        self.assertEqual(fresh['photos'][0]['url'], LINK)

    def test_empty_cell_needs_second_check(self):
        old = deepcopy(self.d)
        self.c.get.side_effect = [detail(''), self.jpeg, detail(''), response(b'')]
        failures = {}
        r.process(self.c, self.d, [], failures, 'remaining', 1)
        self.assertEqual(self.d, old)
        self.assertEqual(len(failures), 1)
        r.process(self.c, self.d, [], failures, 'remaining', 10000)
        self.assertFalse(failures)
        self.assertEqual(self.d['count'], 0)
        self.assertEqual(self.d['articlesWithoutAttachment'][0]['key'], KEY)
        o.retain_verified(self.d, old)
        self.assertEqual(old['count'], 0)

    def test_match_service(self):
        self.assertIsNone(o.service_document(self.d, 'B03'))
        with patch.object(r.nhis, 'collect_photos', return_value=dict(self.d, serviceCode='B03')):
            r.reconcile(self.c, self.d, 'B03')
        self.assertIs(o.service_document(self.d, 'B03'), self.d)
        changed = dict(self.d, photos=[], count=0, serviceCode='B01', explicitEmpty=True)
        with patch.object(r.nhis, 'collect_photos', return_value=changed):
            r.reconcile(self.c, self.d, 'B01')
        self.assertEqual(o.service_document(self.d, 'B01')['photos'], [])
        self.assertTrue(o.needs_board(dict(self.d, collectionComplete=False)))
        self.assertTrue(o.needs_board(dict(self.d, sourcePageCount=2, collectedPageCount=2)))

    def test_category_before_exterior(self):
        choices = [{'title': title} for title in ['외벽 공사', '상담실', '건물 정면', '내부에서 본 외부']]
        self.assertEqual([o.priority(p) for p in choices], [2, 1, 0, 1])

    def test_limit_and_redirect(self):
        with r.Client(4, 300) as c, patch.object(requests.Session, 'request') as request, patch.object(r.time, 'sleep'):
            request.return_value.status_code = 302
            request.return_value.headers = {'Location': 'https://elsewhere.test'}
            with self.assertRaises(ValueError):
                c.post(r.nhis.PHOTO_PAGE)
            request.return_value.status_code = 429
            with self.assertRaises(r.Pause):
                c.get(LINK)


if __name__ == '__main__':
    unittest.main()
# /** SOFTM-PHOTO-REPAIR END */
