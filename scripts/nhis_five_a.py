"""NHIS 15127484. Historical awards are specific to a service and designation."""
import hashlib
import re
from pathlib import Path


SOURCE = Path(__file__).resolve().parents[1] / 'source-data/nhis_five_a_20231231.xlsx'
DIGEST = '6fc6b5fe191c6b7d47be4db874ad71055618da73bd2ef2f4b78b579c51cbfc2c'
SERVICES = {'방문요양': 'home-care', '방문목욕': 'home-bath', '주야간보호': 'daycare',
            '복지용구': 'welfare-equipment', '입소시설30인이상': 'facility',
            '입소시설10인미만': 'facility', '입소시설10이상30인미만': 'facility'}


def read_awards(path=SOURCE):
    # One-off extract dated 2024-03-22. Review any replacement before publication.
    if hashlib.sha256(path.read_bytes()).hexdigest() != DIGEST:
        raise ValueError('15127484 원본 변경 감지. 집계기간과 급여구분을 재검토하세요.')
    import openpyxl  # Only XLSX builds need the collector dependency.
    book = openpyxl.load_workbook(path, read_only=True, data_only=True)
    awards = {}
    try:
        for sheet in book.worksheets[1:]:
            rows = sheet.values
            header = next(rows)
            end = header.index('A등급횟수')
            for row in rows:
                if not any(row[:3]):
                    continue
                code = row[2].replace('-', '')
                years = [int(header[i][:-1]) for i in range(8, end) if row[i] == 'A']
                key = (SERVICES[row[1]], code)
                if not re.fullmatch(r'\d{11}', code) or len(years) != row[end] or len(years) < 5 or key in awards:
                    raise ValueError(f'평가 원본 불일치 {sheet.title} {row[0]}')
                if not row[7]:
                    awards[key] = (row[6], years)
    finally:
        book.close()
    return awards


def annotate(records, awards):
    for service, rows in records.items():
        for row in rows:
            row.pop('nhisAYears', None)
            match = awards.get((service, row['i']))
            if match and match[0] and match[0] == row.get('d'):
                row['nhisAYears'] = match[1]


if __name__ == '__main__':
    from sync_nhis_static import refresh_source_file
    path = refresh_source_file({'id': '15127484', 'extension': 'xlsx', 'prefix': 'nhis_five_a_'})
    print(path, len(read_awards(path)))
