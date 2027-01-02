# /** SOFTM-PHOTO-REPAIR START 날짜:20270102 : 응답 이상 시 보존하고 중단 후 동일 키에서 이어서 처리 */
from copy import deepcopy
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
import json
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
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        patched = patch.multiple(r, ROOT=root, STATE=root / 'state.json')
        patched.start()
        self.addCleanup(patched.stop)
        self.path = root / 'photos' / '14' / (ID + '.json')
        self.p = dict(key=KEY, url=o.THUMB+KEY, thumbnailUrl=o.THUMB+KEY, title='', alt='등록사진', page=1, detailUrl=ARTICLE)
        self.d = dict(id=ID, institutionId=ID, institutionTypeCode='A03', serviceCode='A03', count=1,
                      photos=[self.p], sourcePageCount=1, collectedPageCount=1, collectionComplete=True)
        self.c = Mock(reason='')
        self.jpeg = response(b'\xff\xd8\xff' + bytes(50))
        r.nhis.write_json(self.path, self.d)
        self.state = {'retry': {}, 'cursor': ID, 'phase': 'covers', 'sampleVerifiedAt': 'keep'}

    def batch(self, mode='both', workers=1):
        with ThreadPoolExecutor(workers) as pool:
            pipe = r.Pipeline(self.c, self.state, pool, mode)
            r.run(pipe, {ID: ['A03']})
            return pipe

    def saved(self):
        return json.loads(self.path.read_bytes())

    def test_fail_closed(self):
        for article, image in [(detail(), b''), (detail(), b'<html>maintenance</html>'),
                               (detail(LINK.replace(KEY, 'STother')), b''),
                               (detail(LINK.replace('www.longtermcare.or.kr', 'invalid.test')), b''),
                               (detail(LINK.split('&')[0]), b''), (detail(LINK + '&fileOrd=2'), b''),
                               (detail(article=ARTICLE.replace(ID, '11153000136')), b''),
                               (detail(article=ARTICLE.replace('123', '332')), b'')]:
            self.state = {}
            self.c.get.side_effect = [article, response(image)]
            self.assertEqual(len(self.batch().retry), 1)
            self.assertEqual(self.saved(), self.d)
        self.state = {}
        self.c.get.side_effect = [response('<h1>점검</h1>')]
        with self.assertRaisesRegex(r.Pause, 'maintenance'):
            self.batch()
        self.assertEqual(self.saved(), self.d)

    def test_resume(self):
        self.c.get.side_effect = [detail(), r.Pause('budget')]
        with self.assertRaises(r.Pause):
            self.batch()
        self.state = json.loads(r.STATE.read_bytes())
        self.assertEqual(self.state['sampleVerifiedAt'], 'keep')
        self.assertEqual(self.saved(), self.d)
        self.assertEqual(len(self.state['verification']), 1)
        self.c.get.side_effect = [self.jpeg]
        self.batch()
        self.batch()
        self.assertFalse(self.state['verification'])
        self.assertEqual(self.c.get.call_count, 3)
        self.assertEqual(self.c.get.call_args.args[0], LINK)
        photo = self.saved()['photos'][0]
        self.assertEqual((photo['url'], photo['title']), (LINK, '외부사진'))
        fresh = deepcopy(self.d)
        fresh['photos'][0]['url'] = ''
        o.retain_verified(self.saved(), fresh)
        self.assertEqual(fresh['photos'][0]['url'], LINK)

    def test_empty_cell_needs_second_check(self):
        self.c.get.side_effect = [detail(''), self.jpeg, detail(''), response(b'')]
        retry = self.batch().retry
        self.assertEqual(self.saved(), self.d)
        self.assertEqual(len(retry), 1)
        next(iter(retry.values()))['next'] = 0
        self.batch()
        self.assertFalse(retry)
        saved = self.saved()
        self.assertEqual(saved['count'], 0)
        self.assertEqual(saved['articlesWithoutAttachment'][0]['key'], KEY)
        o.retain_verified(saved, self.d)
        self.assertEqual(self.d['count'], 0)

    def test_separate_and_tampered(self):
        self.c.get.side_effect = [detail()]
        self.batch('extract')
        self.assertEqual(self.saved(), self.d)
        self.assertEqual(self.c.get.call_count, 1)
        item = next(iter(self.state['verification'].values()))
        item['url'] = 'https://example.org/other'
        self.batch('verify')
        self.assertEqual(self.c.get.call_count, 1)
        self.assertFalse(self.state['verification'])
        self.c.get.side_effect = [detail(), self.jpeg]
        self.batch('extract')
        self.batch('verify')
        self.assertEqual(self.saved()['photos'][0]['url'], LINK)

    def test_retry_verification_only(self):
        self.c.get.side_effect = [detail(), requests.Timeout(), self.jpeg]
        pipe = self.batch()
        self.assertEqual(len(pipe.retry), 1)
        self.batch()
        self.assertEqual(self.c.get.call_count, 2)
        next(iter(pipe.retry.values()))['next'] = 0
        self.batch()
        self.assertEqual(self.c.get.call_count, 3)
        self.assertFalse(pipe.retry)
        self.assertEqual(self.saved()['photos'][0]['url'], LINK)

    def test_same_article_only(self):
        self.p['url'] = LINK
        other = deepcopy(self.d)
        self.d['byService'] = {'G31': other}
        other.update(serviceCode='G31', institutionTypeCode='G31')
        target = other['photos'][0]
        target['url'] = ''
        target['detailUrl'] = ARTICLE.replace('A03', 'G31').replace('123', '999')
        self.assertEqual(r.reuse(self.d, {}), 0)
        target['detailUrl'] = ARTICLE.replace('A03', 'G31')
        self.assertEqual(r.reuse(self.d, {}), 1)
        self.assertEqual(target['url'], LINK)
        self.assertEqual(r.reuse(self.d, {}), 0)

    def test_shared_budget_and_pause(self):
        with r.Client(5, 30, 0) as c, patch.object(requests.Session, 'request') as request:
            request.return_value = self.jpeg
            with ThreadPoolExecutor(10) as pool:
                values = list(pool.map(lambda _: r.attempt(c, r.image_prefix, LINK), range(60)))
            self.assertEqual(c.calls, 5)
            self.assertEqual(request.call_count, 5)
            self.assertEqual(values.count(True), 5)
        with r.Client(12, 30, 0) as c, patch.object(requests.Session, 'request') as request:
            request.return_value.status_code = 429
            for _ in range(3):
                with self.assertRaisesRegex(r.Pause, 'rate-limited'):
                    c.get(LINK)
            self.assertEqual(request.call_count, 1)

    # /** SOFTM-PHOTO-RESUME START 날짜:20270102 : 대기 중인 원본만 요청하고 기존 진행 기록을 보존한다 */
    def test_resume_without_preflight(self):
        self.c.get.side_effect = [detail()]
        self.batch('extract')
        r.nhis.write_json(r.STATE, self.state)
        with patch('sys.argv', ['repair', '--stage', 'verify']), patch.object(r, 'desired_codes', return_value={ID: ['A03']}), \
                patch.object(requests.Session, 'request', return_value=self.jpeg) as request:
            r.main()
            self.assertEqual([call.args[1] for call in request.call_args_list], [LINK])
        saved = json.loads(r.STATE.read_bytes())
        self.assertEqual(saved['sampleVerifiedAt'], 'keep')
        self.assertEqual(saved['verification'], {})
        self.assertEqual(saved['lastBatch']['verified'], 1)

    def test_short_run_verifies_saved_url_before_detail_retry(self):
        self.c.get.side_effect = [detail()]
        self.batch('extract')
        other = dict(self.p, key='STother', thumbnailUrl=o.THUMB+'STother',
                     detailUrl=ARTICLE.replace('123', '456'))
        self.d['photos'].append(other)
        self.d['count'] = 2
        r.nhis.write_json(self.path, self.d)
        retry = r.name_for(self.d, other['key'])
        self.state['retry'][retry] = {'next': 0, 'tries': 1}
        self.c.get.reset_mock()
        self.c.get.side_effect = [self.jpeg, r.Pause('budget')]
        with self.assertRaisesRegex(r.Pause, 'budget'):
            self.batch()
        self.assertEqual([call.args[0] for call in self.c.get.call_args_list], [LINK, other['detailUrl']])
        self.assertEqual(self.saved()['photos'][0]['url'], LINK)
        self.assertEqual(self.state['retry'][retry], {'next': 0, 'tries': 1})
        self.assertFalse(self.state['verification'])

    def test_replaced_key_retains_retry_history(self):
        name = r.name_for(self.d, 'STold')
        old = {'next': 0, 'tries': 2, 'reason': '첨부 키 변경'}
        self.state['retry'][name] = old.copy()
        self.c.get.side_effect = [detail(), self.jpeg]
        self.batch()
        self.assertEqual(self.state['retiredRetries'][name], old)
        self.assertFalse(self.state['retry'])
        self.assertEqual(self.saved()['photos'][0]['url'], LINK)
        self.assertEqual(self.c.get.call_count, 2)

    def test_sessions(self):
        with r.Client(3, 30, 0) as c, patch.object(requests.Session, 'request', autospec=True) as request:
            request.return_value.status_code = 200
            c.get(ARTICLE)
            c.get(LINK)
            c.get(ARTICLE)
            a, b, again = [call.args[0] for call in request.call_args_list]
            self.assertIs(a, again)
            self.assertIsNot(a, b)

    # /** SOFTM-PHOTO-RESUME END */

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
        with r.Client(4, 300, 0) as c, patch.object(requests.Session, 'request') as request:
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
