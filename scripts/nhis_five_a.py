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


# Use NHIS round labels, not visit dates or the institution number's parity.
# A delayed 2021 evaluation may have taken place in 2022.
def regular_streak(row, service, history):
    current = row.get('ev') or {}
    if row.get('g') != 'A' or current.get('evaluationType') != 'regular':
        return []
    if service == 'facility':
        cycle = (2018, 2021, 2025)
    elif service in SERVICES.values() or service in ('short-stay', 'home-nursing'):
        cycle = {2023: (2016, 2019, 2023), 2024: (2017, 2020, 2024)}.get(current.get('year'))
    else:
        return []
    if not cycle or current.get('year') != cycle[-1] or not row.get('d'):
        return []
    entries = [item for item in history if item.get('service') == current.get('service')]
    regular = sorted((item for item in entries if item.get('evaluationType') == 'regular'),
                     key=lambda item: item.get('date') or '', reverse=True)
    if len(regular) < 2 or regular[0].get('date') != current.get('date'):
        return []
    if any(item.get('year') != year or item.get('grade') != 'A' or
           (item.get('date') or '') < row['d'] for item, year in zip(regular[:2], reversed(cycle))):
        return []
    if any(item.get('evaluationType') != 'regular' and (item.get('date') or '') >= regular[1]['date']
           for item in entries):
        return []
    # The older round is only available for some institutions in the 15127484 extract.
    third = regular[2:3]
    if third:
        if third[0].get('year') == cycle[0] and third[0].get('grade') == 'A' and (third[0].get('date') or '') >= row['d']:
            return list(cycle)
    elif cycle[0] in row.get('nhisAYears', []) and cycle[1] in row['nhisAYears']:
        return list(cycle)
    return list(cycle[1:])


def annotate_streaks(records, history):
    for service, rows in records.items():
        for row in rows:
            row.pop('regularAYears', None)
            years = regular_streak(row, service, history.get(row['i'], []))
            if years:
                row['regularAYears'] = years
