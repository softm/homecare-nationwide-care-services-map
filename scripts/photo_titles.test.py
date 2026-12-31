# /** SOFTM-PHOTO-FULL-TITLE START 날짜:20260904 : 게시글 제목 추출과 기존 사진 메타데이터 보존을 검증 */
import unittest
from unittest.mock import Mock, patch
import collect_missing_nhis_photos as photo_collection
import sync_nhis_static as sync


class PhotoTitleTests(unittest.TestCase):
    def test_photo_list_zero_limit_keeps_every_item(self):
        items = "".join(
            f'<li><a href="/npbs/r/a/201/selectBlbdArtiDtl.web?id={index}"><img src="/npbs/attachfile/sendFileThumbnailTop.web?keyValue=ST{index:06d}"></a><a href="/npbs/r/a/201/selectBlbdArtiDtl.web?id={index}">사진 {index}</a></li>'
            for index in range(1, 4)
        )
        self.assertEqual(len(sync.parse_photos(f"<ul>{items}</ul>", 0)), 3)
        self.assertEqual(len(sync.parse_photos(f"<ul>{items}</ul>", 2)), 2)

    def test_unlimited_collection_fetches_every_source_page(self):
        # /** SOFTM-PHOTO-GUARD START 날짜:20270101 : 실 응답처럼 페이지와 기관 식별자가 있는 목록으로 검증 */
        def page(index, numbers):
            rows = "".join(
                f'<li><a href="/npbs/r/a/201/selectBlbdArtiDtl.web?ltcAdminSym=24119000037&blbdId=2203&artiId=A{i}">'
                f'<img src="/npbs/attachfile/sendFileThumbnailTop.web?keyValue=ST{i}"></a></li>' for i in numbers)
            return (f'<div class="board-img-list"><ul>{rows}</ul></div>'
                    f'<script>var pageInfo = {{currentPageNo: {index}, recordCountPerPage: 12, totalPageCount: 2}};</script>')
        first, second = page(1, range(1, 13)), page(2, [13])
        # /** SOFTM-PHOTO-GUARD END */
        session = Mock()
        session.get.return_value.text = first
        session.post.return_value.text = second
        with patch.object(sync.requests, "Session", return_value=session):
            result = sync.collect_photos({"id": "24119000037"}, "B03", 0, "fixture")
        self.assertEqual(result["count"], 13)  # SOFTM-PHOTO-GUARD 날짜:20270101 : 첫 쪽 12건과 마지막 1건
        self.assertTrue(result["collectionComplete"])
        self.assertEqual((result["sourcePageCount"], result["collectedPageCount"]), (2, 2))

    def test_capped_legacy_file_is_selected_until_full_collection(self):
        legacy = {"id": "1", "count": 10, "photos": [{}] * 10, "checkedAt": "2026-01-01"}
        complete = {**legacy, "count": 230, "photos": [{}] * 230, "collectionComplete": True}
        self.assertTrue(photo_collection.needs_collection(legacy, "1", True))
        self.assertFalse(photo_collection.needs_collection(complete, "1", True))

    def test_migration_progress_keeps_original_total_across_batches(self):
        self.assertEqual(photo_collection.migration_progress({}, 10_931), (10_931, 0))
        previous = {"candidateCount": 10_931, "remaining": 9_731}
        self.assertEqual(photo_collection.migration_progress(previous, 9_731), (10_931, 1_200))
        previous = {"migrationTotal": 10_931, "migrationCompleted": 1_200, "remaining": 9_731}
        self.assertEqual(photo_collection.migration_progress(previous, 9_736), (10_936, 1_200))

    def test_full_title_keeps_parentheses_and_entities(self):
        parser = sync.PhotoTitleParser()
        parser.feed('<span class="other">메뉴</span><span class="tbl_tit f_l">즐거운 <b>체조</b> &amp; 음악 (20220401)</span><p>작성자</p>')
        self.assertEqual(sync.clean("".join(parser.parts)), "즐거운 체조 & 음악 (20220401)")

    def test_resolution_preserves_photo_source_and_date(self):
        photo = {"title": "즐거운 체조 ...", "alt": "즐거운 체조 ...", "detailUrl": "https://example.test/detail", "url": "photo.jpg", "key": "ST123", "date": "2022-04-13"}
        session = Mock()
        session.get.return_value.text = '<span class="tbl_tit">즐거운 체조시간(20220401)</span>'
        sync.fill_photo_title(session, photo)
        self.assertEqual(photo["title"], "즐거운 체조시간(20220401)")
        self.assertEqual(photo["alt"], photo["title"])
        self.assertEqual((photo["url"], photo["key"], photo["date"]), ("photo.jpg", "ST123", "2022-04-13"))
        self.assertFalse(sync.needs_photo_title(photo))

    def test_line_break_does_not_stop_title_capture(self):
        parser = sync.PhotoTitleParser()
        parser.feed('<span class="tbl_tit">첫째 줄<br/>둘째 줄</span>')
        self.assertEqual(sync.clean("".join(parser.parts)), "첫째 줄 둘째 줄")

    def test_complete_and_original_ellipsis_titles_are_not_refetched(self):
        self.assertFalse(sync.needs_photo_title({"title": "사진 제목 전체"}))
        self.assertFalse(sync.needs_photo_title({"title": "기관이 붙인 제목...", "titleSource": "detail"}))
        self.assertTrue(sync.needs_photo_title({"title": "잘린 제목 ..."}))

    def test_missing_title_does_not_erase_existing_metadata(self):
        session = Mock()
        session.get.return_value.text = '<h1>찾을 수 없는 게시글</h1>'
        photo = {"title": "기존 제목 ...", "detailUrl": "https://example.test/detail"}
        with self.assertRaises(ValueError):
            sync.fill_photo_title(session, photo)
        self.assertEqual(photo["title"], "기존 제목 ...")
        self.assertNotIn("titleSource", photo)


if __name__ == "__main__":
    unittest.main()
# /** SOFTM-PHOTO-FULL-TITLE END */
