#!/usr/bin/env python3
"""프로그램 전용 배치의 격리·빈 결과·재개 조건을 확인한다."""
# /** SOFTM-PROGRAM-SERVER START 날짜:20261213 : 실제 네트워크 없이 서버 배치의 데이터 보존과 재시도를 검증 */
import copy
from pathlib import Path
from tempfile import TemporaryDirectory
import threading
import time
import unittest
from unittest.mock import patch
from refresh_nhis_programs import inventory, update_programs, collect_one, verified, MAX_ATTEMPTS
from sync_nhis_static import load_json, write_gzip_json
from test_nhis_programs import page, program_row


def document():
    return {'id': '24119001185', 'institutionTypeCode': 'B03', 'staff': {'careWorker': 5}, 'programs': [{'name': '통합목록'}], 'serviceDetails': {code: {'sections': {'programs': [{'name': '통합목록'}], 'capacity': {'capacity': 10}}, 'officialPage': {'tabs': {'11': {'fields': {'전화': '공개정보'}}}}} for code in ['B03', 'H31']}}


class BatchTest(unittest.TestCase):
    def test_update_preserves_other_services_and_sections(self):
        doc = document(); old = copy.deepcopy(doc)
        tab = {'serviceCode': 'H31', 'programs': []}
        update_programs(doc, 'H31', tab)
        self.assertTrue(verified(doc['serviceDetails']['H31'], 'H31'))
        self.assertEqual(doc['serviceDetails']['B03'], old['serviceDetails']['B03'])
        self.assertEqual(doc['serviceDetails']['H31']['sections']['capacity'], {'capacity': 10})
        self.assertEqual(doc['programs'], old['programs'])
        self.assertEqual(doc['staff'], old['staff'])
        with self.assertRaises(ValueError): update_programs(doc, 'B03', tab)

    def test_inventory_resumes_only_unverified_services_and_caps_retries(self):
        with TemporaryDirectory() as directory:
            root = Path(directory); doc = document()
            update_programs(doc, 'B03', {'serviceCode': 'B03', 'programs': []})
            path = root / 'data/nhis/details/24/24119001185.json.gz'; write_gzip_json(path, doc)
            pending, counts = inventory(root, {})
            self.assertEqual(pending, [(path, ['H31'])])
            self.assertEqual(counts['completedServices'], 1)
            pending, counts = inventory(root, {'24119001185:H31': {'attempts': MAX_ATTEMPTS}})
            self.assertEqual(pending, [])
            self.assertEqual(counts['blockedServices'], 1)
            self.assertEqual(counts['remainingInstitutions'], 1)

    def test_batch_keeps_old_data_on_failure_and_saves_verified_raw_table(self):
        with TemporaryDirectory() as directory:
            root = Path(directory); doc = document()
            path = root / 'data/nhis/details/24/24119001185.json.gz'; write_gzip_json(path, doc)
            def response(session, iid, code, tab):
                if code == 'H31': raise RuntimeError('일시적인 연결 실패')
                return page('B03', program_row('주간 체조', 38, '주 1회(1시간)'))
            with patch('refresh_nhis_programs.request_official_detail_tab', side_effect=response), patch('refresh_nhis_programs.time.sleep'):
                ok, errors = collect_one(root, (path, ['B03', 'H31']), {}, threading.Event(), time.monotonic() + 30)
            saved = load_json(path, {})
            self.assertEqual(ok, ['24119001185:B03'])
            self.assertEqual(errors['24119001185:H31']['attempts'], 1)
            self.assertEqual(saved['serviceDetails']['H31'], doc['serviceDetails']['H31'])
            self.assertEqual(saved['programs'][0]['targetCount'], 38)
            source = load_json(root / 'source-data/nhis/programs/24/24119001185.json.gz', {})
            self.assertEqual(set(source['services']), {'B03'})
            self.assertIn('searchType=B03', source['services']['B03']['sourceUrl'])

    def test_stopped_batch_does_not_touch_data(self):
        with TemporaryDirectory() as directory:
            root = Path(directory); path = root / 'data/nhis/details/24/24119001185.json.gz'
            write_gzip_json(path, document()); before = path.read_bytes()
            stop = threading.Event(); stop.set()
            with patch('refresh_nhis_programs.request_official_detail_tab') as request:
                self.assertEqual(collect_one(root, (path, ['B03']), {}, stop, time.monotonic() + 30), ([], {}))
                request.assert_not_called()
            self.assertEqual(path.read_bytes(), before)


if __name__ == '__main__': unittest.main()
# /** SOFTM-PROGRAM-SERVER END */
