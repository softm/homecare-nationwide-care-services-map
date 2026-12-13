#!/usr/bin/env python3
"""공단 프로그램의 급여 구분과 명시적 빈 결과를 보존한다."""
# /** SOFTM-PROGRAM-SCOPE START 날짜:20261213 : 통합 API 자료가 급여별 원문으로 재유입되는 회귀 방지 */
import unittest
from unittest.mock import patch
import xml.etree.ElementTree as ET

from sync_nhis_static import parse_official_detail_tab, request_official_detail_tab, fetch_detail, merge_detail_document


def page(code, rows):
    return '<div id="tab_17"></div><script>$("#search_type").val("' + code + '");</script><table><tr>' + ''.join('<th>' + h + '</th>' for h in ['프로그램 종류', '프로그램명', '대상(명)', '주기(시간)', '장소']) + '</tr>' + rows + '</table>'


def program_row(name, count, cycle):
    return '<tr>' + ''.join('<td>' + str(x) + '</td>' for x in ['인지기능향상', name, str(count) + '(명)', cycle, '프로그램실']) + '</tr>'


class ProgramsTest(unittest.TestCase):
    def test_service_programs_keep_targets_schedule_and_place(self):
        a = parse_official_detail_tab(page('B03', program_row('체조', 38, '일 1회(1시간)')), 17, 'B03')
        b = parse_official_detail_tab(page('H31', program_row('훈련', 21, '주 2회(30분)')), 17, 'H31')
        self.assertEqual(a['programs'][0]['targetCount'], 38)
        self.assertEqual(b['programs'][0]['targetCount'], 21)
        self.assertEqual(b['programs'][0]['cycle'], '주 2회(30분)')
        self.assertEqual(b['programs'][0]['place'], '프로그램실')
        self.assertEqual(b['serviceCode'], 'H31')

    def test_explicit_no_data_is_empty_not_missing(self):
        p = parse_official_detail_tab(page('B01', '<tr><td colspan="5">데이터가 존재하지 않습니다.</td></tr>'), 17, 'B01')
        self.assertEqual(p['programs'], [])

    def test_other_service_and_unparseable_table_are_rejected(self):
        for html in [page('all', program_row('다른 급여', 21, '주 1회')), page('H32', program_row('다른 급여', 12, '월 1회')), page('B03', '')]:
            with self.assertRaises(ValueError):
                parse_official_detail_tab(html, 17, 'B03')

    def test_request_passes_program_service_filter(self):
        class Session:
            def get(self, url, **kwargs):
                self.params = kwargs['params']
                class Response:
                    text = '24119001185 <div id="tab_17"></div>'
                    def raise_for_status(self): pass
                return Response()
        session = Session()
        request_official_detail_tab(session, '24119001185', 'H32', 17)
        self.assertEqual(session.params['searchType'], 'H32')

    def test_api_combined_programs_do_not_replace_failed_official_scope(self):
        class Client:
            def request_xml(self, *args):
                return ET.fromstring('<response><body><items><item><pgmNm>통합 자료</pgmNm></item></items></body></response>')
        with patch('sync_nhis_static.collect_official_detail_page', return_value=({'tabs': {}}, [{'section': 'officialPage:17', 'message': '일시 실패'}])):
            result = fetch_detail(Client(), {'id': '24119001185'}, 'B01')
        self.assertIsNone(result['sections']['programs'])
        self.assertIn('programs', result['unavailableSections'])

    def test_merge_preserves_previous_scoped_empty_result(self):
        previous = {'id': '24119001185', 'serviceDetails': {'B01': {'officialPage': {'tabs': {'17': {'programs': [], 'serviceCode': 'B01'}}}}}}
        detail = {'serviceCode': 'B01', 'sections': {'programs': [{'name': '통합 자료'}]}, 'officialPage': {'tabs': {}}, 'unavailableSections': ['programs'], 'availableSections': [], 'failures': [], 'collectedAt': ''}
        institution = {'id': '24119001185', 'name': '검증 기관', 'services': [], 'typeCode': 'B01'}
        merged = merge_detail_document(previous, institution, detail, {})
        self.assertEqual(merged['serviceDetails']['B01']['sections']['programs'], [])
        self.assertNotIn('programs', merged['serviceDetails']['B01']['unavailableSections'])


if __name__ == '__main__':
    unittest.main()
# /** SOFTM-PROGRAM-SCOPE END */
