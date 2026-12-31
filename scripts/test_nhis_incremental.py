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


# /** SOFTM-PHOTO-GUARD START 날짜:20270101 : 공단 비정상 응답이 정상본과 타 기관의 재시도를 지우지 않는지 검증 */
class PhotoGuardTests(unittest.TestCase):
    def setUp(self):
        import collect_missing_nhis_photos as additional
        self.extra = additional
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.row = candidate(OLD, codes=("B03",))
        self.path = self.root / "photos" / OLD[:2] / f"{OLD}.json"
        self.failures = self.root / "failures" / "photos.json"
        sync.write_json(self.root / "catalog.json", {"institutions": [self.row]})
        sync.write_json(self.failures, {"items": [{"id": OTHER, "scope": "photos", "message": "other"}]})
        sync.write_json(self.path, {"id": OLD, "checkedAt": DATE, "count": 10, "photos": [{"key": str(i)} for i in range(10)]})
        self.before = self.path.read_bytes()
        self.session = Mock()
        for ctx in (patch.object(sync, "DATA_ROOT", self.root), patch.object(additional, "DATA", self.root),
                    patch.object(sync.time, "sleep"), patch.object(additional.STOP, "wait"),
                    patch.object(sync.requests, "Session", return_value=self.session),
                    patch.dict(sync.os.environ, DATA_GO_KR_SERVICE_KEY="", NHIS_MAX_PHOTOS_PER_INSTITUTION="all")):
            ctx.start()
            self.addCleanup(ctx.stop)

    @staticmethod
    def link(i):
        return f"/npbs/r/a/201/selectBlbdArtiDtl.web?ltcAdminSym={OLD}&amp;adminPttnCd=B03&amp;blbdId=2203&amp;artiId=A{i}"

    def article(self, i, key=None):
        key = f"ST{i}" if key is None else key
        return (f'<li><a href="{self.link(i)}"><img src="/npbs/attachfile/sendFileThumbnailTop.web?keyValue={key}"></a>'
                f'<a href="{self.link(i)}">전경{i}</a><a href="{self.link(i)}">2026-12-30</a></li>')

    def page(self, rows, page=1, total=1):
        return (f'<form action="?ltcAdminSym={OLD}&amp;adminPttnCd=B03"></form>'
                f'<div class="board-img-list"><ul>{rows}</ul></div>'
                f'<script>var pageInfo = {{currentPageNo: {page}, totalPageCount : {total}, recordCountPerPage: 12}};</script>')

    def collect(self, first, second="", detail=""):
        self.session.get.side_effect = [Mock(text=first), Mock(text=detail)]
        self.session.post.return_value = Mock(text=second)
        return sync.collect_photos(self.row, "B03", 0, "remote")

    def test_explicit_empty_only(self):
        empty = self.page('<li><p class="none"><strong>자료가 없습니다</strong></p></li>')
        doc = self.collect(empty)
        self.assertTrue(doc["explicitEmpty"])
        self.assertEqual((doc["count"], doc["articleCount"]), (0, 0))
        for page in ("<html>서비스 점검 중</html>", self.page(""), empty.replace(OLD, OTHER),
                     empty.replace("자료가 없습니다", "잠시 후 다시 시도"), empty.replace("totalPageCount", "unknown"),
                     self.page(self.article(1).replace(OLD, OTHER)), self.page(self.article(1).replace("B03", "B01")),
                     self.page(self.article(1).replace("ST1", "ST1!")), self.page(self.article(1), total=2)):
            with self.subTest(page=page[:120]), self.assertRaises(sync.PhotoResponseError):
                self.collect(page)

    def test_no_attachment_is_still_an_article(self):
        blank = self.article(1, "")
        detail = f'<form action="{self.link(1)}"></form><table><tr><th>첨부</th><td> </td></tr></table>'
        doc = self.collect(self.page(blank), detail=detail)
        self.assertFalse(doc["explicitEmpty"])
        self.assertEqual(doc["count"], 0)
        self.assertEqual(doc["articlesWithoutAttachment"][0]["articleId"], "A1")
        mixed = self.collect(self.page(blank + "".join(self.article(i) for i in range(2, 13)), total=2),
                             self.page(self.article(13), 2, 2), detail)
        self.assertEqual((mixed["articleCount"], mixed["count"]), (13, 12))
        for body in ("점검", detail.replace(OLD, OTHER), detail.replace("A1", "A9"),
                     detail.replace("<td> ", "<td><a>첨부파일</a>")):
            with self.assertRaises(sync.PhotoResponseError):
                self.collect(self.page(blank), detail=body)

    def test_notice_or_wrong_title_identity_is_not_a_title_fallback(self):
        first = self.page(self.article(1).replace("전경1", "전경..."))
        for detail in ("<title>정기 점검</title>", f'<form action="{self.link(2)}"></form>'):
            with self.assertRaises(sync.PhotoResponseError):
                self.collect(first, detail=detail)
        with self.assertRaises(sync.PhotoResponseError):
            self.collect("<h1>서비스 점검</h1>" + self.page(self.article(1)))

    def test_partial_update_cannot_replace_a_previous_file(self):
        self.session.get.return_value.text = self.page(self.article(1) + self.article(2))
        doc = sync.collect_photos(self.row, "B03", 1, "remote")
        with self.assertRaises(sync.PhotoResponseError):
            sync.validate_photo_replacement(self.path, doc, OLD)
        self.assertEqual(self.before, self.path.read_bytes())

    def test_repeated_missing_or_changed_pages(self):
        rows = "".join(self.article(i) for i in range(12))
        first = self.page(rows, total=2)
        last = self.page(self.article(12), 2, 2)
        self.assertEqual(self.collect(first, last)["count"], 13)
        for second in ("", first, self.page(rows, 2, 2), self.page(self.article(12, "ST1"), 2, 2),
                       self.page(self.article(1, "ST12"), 2, 2), self.page(rows, 2, 3),
                       self.page(self.article(12), 3, 3), last.replace(OLD, OTHER)):
            with self.subTest(second=second[:100]), self.assertRaises(sync.PhotoResponseError):
                self.collect(first, second)

    def run_mode(self, mode):
        with patch.object(sync.sys, "argv", ["sync", "--mode", mode, "--scope", "photos", "--shard-count", "1"]):
            return sync.main()

    def assert_deferred(self):
        self.assertEqual(self.path.read_bytes(), self.before)
        self.assertEqual(set(sync.photo_failures_by_id(self.root)), {OLD, OTHER})

    def test_rotation_then_retry(self):
        self.session.get.return_value.text = "점검"
        self.assertEqual(self.run_mode("rotation"), 0)
        self.assert_deferred()
        self.session.get.return_value.text = self.page(self.article(42))
        self.assertEqual(self.run_mode("retry"), 0)
        self.assertEqual(set(sync.photo_failures_by_id(self.root)), {OTHER})
        self.assertEqual(sync.load_json(self.path, {})["photos"][0]["key"], "ST42")

    def test_incremental_preserves_queue_and_snapshot(self):
        sync.write_json(self.root / "checkpoints" / "incremental-pending.json",
                        {"schemaVersion": 1, "items": {OLD: {"candidate": self.row, "needs": ["photos"], "attempts": 0}}})
        self.session.get.return_value.text = "점검"
        self.run_mode("incremental")
        self.assert_deferred()
        self.assertEqual(sync.load_json(self.root / "checkpoints" / "incremental-pending.json", {})["items"][OLD]["needs"], ["photos"])
        self.session.get.return_value.text = self.page(self.article(9))
        self.run_mode("incremental")
        self.assertEqual(set(sync.photo_failures_by_id(self.root)), {OTHER})
        self.assertEqual(sync.load_json(self.path, {})["count"], 1)

    def test_additional_preserves_other_failures(self):
        self.session.get.return_value.text = "점검"
        self.assertEqual(self.extra.run(workers=1, refresh_capped=True), 2)
        self.assert_deferred()
        self.session.get.return_value.text = self.page(self.article(3))
        self.assertEqual(self.extra.run(workers=1, refresh_capped=True), 0)
        self.assertEqual(set(sync.photo_failures_by_id(self.root)), {OTHER})
        self.assertEqual(sync.load_json(self.path, {})["count"], 1)
# /** SOFTM-PHOTO-GUARD END */


if __name__ == "__main__":
    unittest.main(verbosity=2)
