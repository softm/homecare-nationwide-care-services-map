#!/usr/bin/env python3
"""공단 평가 CSV의 연도별 이력 보존을 검사한다."""

# /** SOFTM-EVALUATION-HISTORY START 날짜:20261205 : 동일 기관·급여의 과거 평가가 최신 평가에 의해 제거되는 회귀를 방지 */
import csv
import gzip
import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from nhis_evaluations import build_evaluation_document, read_evaluation_rows, write_evaluation_history_shards


FIELDS = [
    "평가구분", "장기요양기관기호", "급여종류", "평가일자", "평가등급", "평가총점",
    "기관운영", "환경및안전", "수급자권리보장", "급여제공과정", "급여제공결과",
    "기관운영(2025)", "수급자존중(2025)", "서비스제공(2025)", "서비스결과(2025)",
]


class EvaluationHistoryTest(unittest.TestCase):
    def test_same_service_keeps_every_evaluation_year(self):
        with TemporaryDirectory() as directory:
            path = Path(directory) / "evaluations.csv"
            rows = [
                {
                    "평가구분": "2021년 정기평가", "장기요양기관기호": "1-11110-00001",
                    "급여종류": "03.입소시설10인미만", "평가일자": "2022-06-01", "평가등급": "B",
                    "평가총점": "82.5", "기관운영": "80", "환경및안전": "90",
                    "수급자권리보장": "75", "급여제공과정": "83", "급여제공결과": "85",
                },
                {
                    "평가구분": "2025년 정기평가", "장기요양기관기호": "1-11110-00001",
                    "급여종류": "03.입소시설10인미만", "평가일자": "2025-07-01", "평가등급": "A",
                    "평가총점": "94.2", "기관운영(2025)": "92", "수급자존중(2025)": "96",
                    "서비스제공(2025)": "93", "서비스결과(2025)": "95",
                },
            ]
            with path.open("w", encoding="cp949", newline="") as handle:
                writer = csv.DictWriter(handle, fieldnames=FIELDS)
                writer.writeheader()
                writer.writerows(rows)

            evaluations = read_evaluation_rows(path)["11111000001"]
            self.assertEqual([row["year"] for row in evaluations], [2025, 2021])
            self.assertEqual([row["grade"] for row in evaluations], ["A", "B"])
            self.assertEqual(evaluations[0]["criteriaVersion"], "2025")
            self.assertEqual(evaluations[0]["service2025"], 93)
            self.assertEqual(evaluations[1]["criteriaVersion"], "legacy")
            self.assertEqual(evaluations[1]["safety"], 90)
            shard_paths = write_evaluation_history_shards({"11111000001": evaluations}, Path(directory) / "shards", "2026-12-05T00:00:00Z")
            self.assertEqual([path.name for path in shard_paths], ["11.json.gz"])
            with gzip.open(shard_paths[0], "rt", encoding="utf-8") as handle:
                shard = json.load(handle)
            self.assertEqual(shard["recordCount"], 2)
            self.assertEqual([row["year"] for row in shard["institutions"]["11111000001"]], [2025, 2021])

    def test_calendar_year_does_not_replace_missing_evaluation_cycle(self):
        with TemporaryDirectory() as directory:
            path = Path(directory) / "evaluations.csv"
            with path.open("w", encoding="cp949", newline="") as handle:
                writer = csv.DictWriter(handle, fieldnames=FIELDS)
                writer.writeheader()
                writer.writerow({
                    "평가구분": "정기평가", "장기요양기관기호": "1-11110-00002",
                    "급여종류": "01.입소시설30인이상", "평가일자": "2022-06-01",
                    "평가등급": "B", "평가총점": "80",
                })

            evaluation = read_evaluation_rows(path)["11111000002"][0]
            self.assertIsNone(evaluation["year"])
            self.assertEqual(evaluation["criteriaVersion"], "legacy")

    def test_periodic_history_and_followup_sources_are_merged(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            old_path = root / "nhis_longtermcare_evaluations_20241231.csv"
            current_path = root / "nhis_longtermcare_evaluations_20260625.csv"
            followup_path = root / "nhis_longtermcare_followup_evaluations_20260917.csv"
            fixtures = [
                (old_path, {
                    "평가구분": "2020년 정기평가", "장기요양기관기호": "1-11110-00003",
                    "급여종류": "04.방문요양", "평가일자": "2020-08-03", "평가등급": "B",
                    "기관운영": "80", "환경및안전": "90", "수급자권리보장": "75",
                    "급여제공과정": "83", "급여제공결과": "85",
                }),
                (current_path, {
                    "평가구분": "2025년 정기평가", "장기요양기관기호": "1-11110-00003",
                    "급여종류": "01.입소시설30인이상", "평가일자": "2025-07-01", "평가등급": "A",
                    "평가총점": "94.2", "기관운영(2025)": "92", "수급자존중(2025)": "96",
                    "서비스제공(2025)": "93", "서비스결과(2025)": "95",
                }),
                (followup_path, {
                    "평가구분": "2025년 수시평가", "장기요양기관기호": "1-11110-00003",
                    "급여종류": "03.입소시설10인미만", "평가일자": "2025-11-03", "평가등급": "C",
                    "평가총점": "78", "기관운영": "70", "환경및안전": "80",
                    "수급자권리보장": "75", "급여제공과정": "79", "급여제공결과": "86",
                }),
            ]
            for path, row in fixtures:
                with path.open("w", encoding="cp949", newline="") as handle:
                    writer = csv.DictWriter(handle, fieldnames=FIELDS)
                    writer.writeheader()
                    writer.writerow(row)

            document = build_evaluation_document([current_path, followup_path, old_path], "2026-12-05T00:00:00Z")
            evaluations = document["institutions"]["11111000003"]
            self.assertEqual(document["recordCount"], 3)
            self.assertEqual(document["years"], {"2020": 1, "2025": 2})
            self.assertEqual(document["sources"], ["data.go.kr:15104801", "data.go.kr:15168158"])
            self.assertEqual([row["evaluationType"] for row in evaluations], ["followup", "regular", "regular"])
            self.assertEqual(evaluations[0]["criteriaVersion"], "legacy")
            self.assertEqual(evaluations[1]["criteriaVersion"], "2025")
            self.assertIsNone(evaluations[2]["score"])

    def test_latest_official_file_replaces_corrected_evaluation_date(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            paths = [
                root / "nhis_longtermcare_evaluations_20241231.csv",
                root / "nhis_longtermcare_evaluations_20260625.csv",
            ]
            dates = ["4700-12-31", "2024-11-04"]
            for path, date in zip(paths, dates):
                with path.open("w", encoding="cp949", newline="") as handle:
                    writer = csv.DictWriter(handle, fieldnames=FIELDS)
                    writer.writeheader()
                    writer.writerow({
                        "평가구분": "2024년 정기평가", "장기요양기관기호": "2-41430-00129",
                        "급여종류": "09.복지용구", "평가일자": date, "평가등급": "A",
                        "평가총점": "95",
                    })

            evaluations = read_evaluation_rows(paths)["24143000129"]
            self.assertEqual(len(evaluations), 1)
            self.assertEqual(evaluations[0]["date"], "2024-11-04")


if __name__ == "__main__":
    unittest.main()
# /** SOFTM-EVALUATION-HISTORY END */
