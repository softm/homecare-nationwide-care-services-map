# /** SOFTM-OCCUPANCY-TEST START 날짜:20261231 : 0명과 미확인을 구분하고 급여 혼합과 수집일 오류를 방지한다. */
"""Offline tests for the optional occupancy field in the vacancy index."""
import gzip
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import build_nhis_vacancy_index as index


def sample(code, male, female, capacity=None, stamp="2026-12-29T15:30:00Z"):
    return {"serviceCode": code, "collectedAt": stamp, "sections": {"capacity": {
        "capacity": capacity, "current": {"male": male, "female": female}}}}


class OccupancyTests(unittest.TestCase):
    def test_independent_service_counts(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "01" / "01111111111.json.gz"
            path.parent.mkdir()
            services = {
                "A03": sample("A03", 0, 0),
                "B03": sample("B03", 10, 5, 8),
                "G31": sample("G31", 2, 1, 7),
                "C03": sample("C03", None, 2, 20),
                "C01": sample("C01", 3, 2),
                "B04": sample("C04", 1, 2),
            }
            path.write_bytes(gzip.compress(json.dumps({
                "institutionId": "01111111111", "serviceDetails": services
            }).encode()))
            with patch.object(index, "DETAILS_DIR", Path(tmp)):
                data = index.build_index()
            self.assertEqual(data["occupancy"], {
                "01111111111:A03": [0, "2026-12-30"],
                "01111111111:B03": [15, "2026-12-30"],
                "01111111111:G31": [3, "2026-12-30"],
            })
            self.assertEqual(data["vacant"], {"01111111111:G31": 4})
            self.assertEqual(data["schemaVersion"], 1)

    def test_missing_or_unreliable(self):
        row = sample("B03", 0, 0)
        for bad in (None, -1, 1.5, True, "0", "", {}):
            self.assertIsNone(index.occupied_on("B03", row, {"male": bad, "female": 1}))
        for bad in (None, "", "2026-12-01", "2026-02-30T00:00:00Z"):
            self.assertIsNone(index.occupied_on("B03", {**row, "collectedAt": bad},
                                              {"male": 0, "female": 0}))


if __name__ == "__main__":
    unittest.main()
# /** SOFTM-OCCUPANCY-TEST END */
