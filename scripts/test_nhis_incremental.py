#!/usr/bin/env python3
"""Offline P1 regression tests: no actual API calls or production writes."""
import argparse
import copy
import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch, Mock

import sync_nhis_static as sync
import build_nationwide_care_services as build

TARGET = "23014000688"
OTHER = "23014000689"
OLD = "23014000687"
DATE = "2026-12-24T00:00:00Z"
NAME = "(주)케어링 주간보호센터 대전 중구점"
ADDRESS = "대전광역시 중구 대종로 468 601호 (대흥동)"
# Official NHIS B03 tab 11, read-only verified 2026-12-24; no API secrets or fabricated source codes.
OFFICIAL_URL = "https://www.longtermcare.or.kr/npbs/r/a/201/selectLtcoSrchDetail.web?aTab=11&adminPttnCd=B03&ltcAdminSym=23014000688&showVlt=Y"


def candidate(key, name=NAME, codes=("B01", "B02", "B03"), region="", address=""):
    return {"id": key, "name": name, "region": region, "address": address, "regionCodes": {},
            "services": [{"code": code, "name": sync.TYPE_LABELS[code], "category": sync.category_for(code), "capacity": None} for code in codes]}


def detail(row, code, good=True, address=ADDRESS):
    key = row["id"]
    fields = {"장기요양기관": f"{row['name']}({key})", "주소": address}
    return {"serviceCode": code, "collectedAt": DATE,
            "sections": {section: None for section in sync.DETAIL_OPERATIONS},
            "officialPage": {"institutionId": key, "serviceCode": code,
                             "tabs": {str(tab): {"fields": fields} if tab == 11 else {} for tab in sync.OFFICIAL_DETAIL_TABS}},
            "availableSections": [], "unavailableSections": [], "failures": [] if good else [{"section": "general", "message": "fixture error"}]}


class FakeClient:
    service_key = "fixture-not-a-real-key"
    def __init__(self, budget=100):
        self.calls, self.budget = 0, budget

    def fetch(self, row, code):
        if self.calls >= self.budget:
            raise sync.ApiBudgetExceeded("fixture budget")
        self.calls += 1
        return detail(row, code)


class IncrementalTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name) / "data"
        self.data = self.root / "nhis"
        self.p = patch.object(sync, "DATA_ROOT", self.data)
        self.p.start()
        self.addCleanup(self.p.stop)
        self.old = candidate(OLD, "기존 주간보호", ("B03",), "대전광역시 중구", "대전광역시 중구 테스트로 1")
        self.old["regionCodes"] = {"province": "30", "city": "fixture-city"}
        self.doc = {"schemaVersion": 1, "generatedAt": "2026-09-30T00:00:00Z", "count": 1, "institutions": [self.old]}
        sync.write_json(self.data / "catalog.json", self.doc)
        document = sync.merge_detail_document({}, self.old, detail(self.old, "B03", address=self.old["address"]), {})
        sync.write_gzip_json(self.data / "details" / "23" / f"{OLD}.json.gz", document)
        sync.write_json(self.data / "photos" / "23" / f"{OLD}.json", {"id": OLD, "collectionComplete": True, "photos": [{"key": "preserve"}]})
        sync.write_json(self.data / "evaluations.json", {"institutions": {}})
        sync.write_json(self.root / "hira" / "nursing-hospitals.json", {"institutions": [], "sourceDate": "2026-12-01"})
        self.old_detail = (self.data / "details" / "23" / f"{OLD}.json.gz").read_bytes()
        self.old_photo = (self.data / "photos" / "23" / f"{OLD}.json").read_bytes()
        self.args = argparse.Namespace(mode="incremental", limit_institutions=0, type="", shard_index=8, shard_count=14)
        self.photo = Mock(side_effect=lambda row, *args: {"id": row["id"], "collectionComplete": True, "photos": [], "count": 0})
        self.photo_patch = patch.object(sync, "collect_photos", self.photo)
        self.photo_patch.start()
        self.addCleanup(self.photo_patch.stop)

    def run_once(self, rows, client, scopes=None, fetch=None):
        scopes = scopes or {"catalog", "details", "photos"}
        old = sync.load_json(self.data / "catalog.json", {})
        with patch.object(sync, "build_xlsx_catalog", return_value=copy.deepcopy(rows)), patch.object(sync, "merge_live_catalog", side_effect=lambda _, xs: (xs, {x["id"] for x in xs})), patch.object(sync, "fetch_detail", side_effect=lambda _client, row, code: (fetch or client.fetch)(row, code)) as mocked:
            result = sync.run_incremental(self.args, scopes, client, old, {"institutions": {}}, DATE)
        return result, mocked

    def queue(self):
        return sync.load_json(self.data / "checkpoints" / "incremental-pending.json", {})["items"]

    def public_ids(self):
        return {row["id"] for row in sync.load_json(self.data / "catalog.json", {})["institutions"]}

    def assert_old_untouched(self):
        self.assertEqual((self.data / "details" / "23" / f"{OLD}.json.gz").read_bytes(), self.old_detail)
        self.assertEqual((self.data / "photos" / "23" / f"{OLD}.json").read_bytes(), self.old_photo)

    def test_official_identity_and_region_then_seo(self):
        row = candidate(TARGET)
        _, calls = self.run_once([self.old, row], FakeClient())
        self.assertEqual(calls.call_count, 3)
        self.assertEqual(self.public_ids(), {OLD, TARGET})
        self.assertFalse(self.queue())
        self.assert_old_untouched()
        records, _, _ = build.build_records(self.root)
        for category in ("daycare", "home-care", "home-bath"):
            actual = next(r for r in records[category] if r["i"] == TARGET)
            self.assertEqual((actual["n"], actual["p"], actual["c"], actual["a"]), (NAME, "대전광역시", "중구", ADDRESS))
        # Execute the real unchanged SEO planner against generated fixture data.
        manifest = {}
        for typ in ("daycare", "facility", "home-care"):
            build.write_json(self.root / "care" / f"{typ}.json.gz", records[typ])
            manifest[typ] = {"file": f"{typ}.json.gz", "sourceDate": "2026-12-24", "count": len(records[typ])}
        sync.write_json(self.root / "care" / "manifest.json", manifest)
        script = sync.ROOT / "scripts" / "build-regional-seo.mjs"
        subprocess.run(["node", "--input-type=module", "-e",
                        f"import {{getRegionalSeoPages}} from {json.dumps(script.as_uri())}; const p=getRegionalSeoPages({json.dumps(str(self.root.parent))}); if (!p.pages.some(x=>x.type==='daycare'&&x.province==='대전광역시'&&x.city==='중구'&&x.count===2)) process.exit(1);"], check=True)

    def test_cap_keeps_completed_services_pending_and_resumes_without_repeating(self):
        rows = [self.old, candidate(TARGET), candidate(OTHER, "다른 기관", ("B03",))]
        (_, stats, _), calls = self.run_once(rows, FakeClient(1))
        self.assertTrue(stats["budgetExhausted"])
        self.assertEqual(self.public_ids(), {OLD})
        self.assertEqual(self.queue()[TARGET]["doneServices"], ["B01"])
        self.assertIn(OTHER, self.queue())
        self.assertFalse(self.photo.called)
        self.assertFalse((self.data / "details" / "23" / f"{TARGET}.json.gz").exists())
        self.assertTrue((self.data / "checkpoints" / "incremental-details" / "23" / f"{TARGET}.json.gz").exists())
        _, calls = self.run_once(rows, FakeClient())
        self.assertNotIn((TARGET, "B01"), [(x.args[1]["id"], x.args[2]) for x in calls.call_args_list])
        self.assertEqual(self.public_ids(), {OLD, TARGET, OTHER})
        self.assertEqual(self.photo.call_count, 2)
        self.assertFalse(self.queue())
        self.assert_old_untouched()

    def test_unresolved_candidate_does_not_block_other_or_replace_existing(self):
        new = candidate(TARGET)
        other = candidate(OTHER, "다른 기관", ("B03",))
        def collect(row, code):
            return detail(row, code, address="" if row["id"] == TARGET else ADDRESS)
        (_, stats, _), _ = self.run_once([self.old, new, other], FakeClient(), fetch=collect)
        self.assertEqual(self.public_ids(), {OLD, OTHER})
        self.assertIn(TARGET, self.queue())
        self.assertEqual(stats["pendingCount"], 1)
        self.assertEqual(self.queue()[TARGET]["doneServices"], [])
        self.assert_old_untouched()

    def test_failed_detail_keeps_old_snapshot_and_retries(self):
        changed = copy.deepcopy(self.old)
        changed["name"] = "변경 기관"
        self.run_once([changed], FakeClient(), fetch=lambda row, code: detail(row, code, good=False))
        self.assertEqual(self.public_ids(), {OLD})
        self.assert_old_untouched()
        self.assertIn(OLD, self.queue())
        self.assertFalse(self.photo.called)

    def test_catalog_only_and_retry_photo_do_not_repeat_detail(self):
        rows = [self.old, candidate(TARGET)]
        self.run_once(rows, FakeClient(), {"catalog"})
        self.assertIn(TARGET, self.queue())
        self.assertEqual(self.public_ids(), {OLD})
        self.photo.side_effect = RuntimeError("fixture photo issue")
        self.run_once(rows, FakeClient())
        self.assertEqual(self.public_ids(), {OLD, TARGET})
        self.assertEqual(self.queue()[TARGET]["needs"], ["photos"])
        self.args.mode = "retry"
        self.photo.side_effect = lambda row, *args: {"id": row["id"], "collectionComplete": True, "photos": [], "count": 0}
        _, calls = self.run_once([], FakeClient(), {"details", "photos"})
        self.assertEqual(calls.call_count, 0)
        self.assertFalse(self.queue())
        self.assert_old_untouched()

    def test_code_pair_resolution_and_conflict(self):
        row = candidate(TARGET)
        row["regionCodes"] = {"province": "30", "city": "fixture-city"}
        doc = {"basic": {"name": NAME}, "serviceDetails": {}}
        ready = sync.resolve_candidate(row, doc, sync.known_regions([self.old]))
        self.assertEqual(ready["region"], "대전광역시 중구")
        conflict = copy.deepcopy(self.old)
        conflict["region"] = "대전광역시 서구"
        self.assertIsNone(sync.resolve_candidate(row, doc, sync.known_regions([self.old, conflict])))
        self.assertIsNone(sync.resolve_candidate(candidate(TARGET, ""), {}, {}))

    def test_catalog_budget_exhausted_preserves_queue_and_catalog(self):
        self.run_once([self.old, candidate(TARGET)], FakeClient(), {"catalog"})
        before = copy.deepcopy(self.queue())
        with patch.object(sync, "build_xlsx_catalog", return_value=[self.old]), patch.object(sync, "merge_live_catalog", side_effect=sync.ApiBudgetExceeded("catalog cap")):
            _, stats, _ = sync.run_incremental(self.args, {"catalog", "details"}, FakeClient(0), self.doc, {"institutions": {}}, DATE)
        self.assertTrue(stats["budgetExhausted"])
        self.assertEqual(self.queue(), before)
        self.assertEqual(self.public_ids(), {OLD})

    def test_live_search_retains_province_and_city_codes(self):
        row = {"longTermAdminSym": TARGET, "adminNm": NAME, "adminPttnCd": "B03",
               "siGunGuCd": "fixture-city", "longTermPeribRgtDt": "20261201"}
        with patch.object(sync, "PROVINCE_CODES", ["30"]), patch.object(sync, "fetch_all_pages", return_value=[row]):
            rows, seen = sync.merge_live_catalog(FakeClient(), [])
        self.assertEqual(seen, {TARGET})
        self.assertEqual(rows[0]["regionCodes"], {"province": "30", "city": "fixture-city"})

    def test_manifest_retains_completed_photo_migration(self):
        migration = {"status": "complete", "migrationCompleted": 10931, "remaining": 0}
        sync.write_json(self.data / "manifest.json", {"photoCollection": migration})
        (catalog, stats, _), _ = self.run_once([self.old, candidate(TARGET)], FakeClient(1))
        sync.finalize_manifest(self.args, catalog, DATE, {}, stats)
        manifest = sync.load_json(self.data / "manifest.json", {})
        self.assertEqual(manifest["photoCollection"], migration)
        self.assertEqual(manifest["catalogCount"], 1)
        self.assertEqual(manifest["detailCount"], 1)
        self.assertEqual(manifest["lastRun"]["pendingCount"], 1)
        self.assertEqual(manifest["lastRun"]["apiCalls"], 1)

    def test_real_client_counts_retries_and_stops_at_limit(self):
        client = sync.DataGoClient("fixture", max_calls=2)
        response = Mock(status_code=503)
        with patch.object(client.session, "get", return_value=response) as get, patch.object(sync.time, "sleep"):
            with self.assertRaises(sync.ApiBudgetExceeded):
                client.request_xml("https://example.invalid", {})
        self.assertEqual(client.calls, 2)
        self.assertEqual(get.call_count, 2)

    def test_real_client_429_stops_immediately(self):
        client = sync.DataGoClient("fixture", max_calls=900)
        with patch.object(client.session, "get", return_value=Mock(status_code=429)) as get:
            with self.assertRaises(sync.ApiBudgetExceeded):
                client.request_xml("https://example.invalid", {})
        self.assertEqual(client.calls, 1)
        self.assertEqual(get.call_count, 1)


if __name__ == "__main__":
    unittest.main(verbosity=2)
