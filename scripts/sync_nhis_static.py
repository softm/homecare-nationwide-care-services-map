#!/usr/bin/env python3
"""국민건강보험공단 공개자료를 정적 JSON으로 정규화한다."""

# /** SOFTM-NHIS-STATIC START 날짜:20260903 : 브라우저의 공단 실시간 조회를 배포 전 정적 수집으로 대체하기 위한 공통 수집기 */
from __future__ import annotations

import argparse
import csv
import gzip
import hashlib
import html
import json
import os
import random
import re
import sys
import time
import xml.etree.ElementTree as ET
from collections import defaultdict
from datetime import datetime, timezone
from html.parser import HTMLParser
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urljoin, urlsplit  # SOFTM-PHOTO-GUARD 날짜:20270101 : 공단 식별자를 쿼리 단위로 대조

import openpyxl
import requests
from care_categories import CATEGORY_CODES, category_for  # SOFTM-CARE-CATEGORIES 날짜:20260904 : 지도와 수집 카탈로그에 동일한 기본 급여 분류를 적용
from nhis_evaluations import include_archived_round, build_evaluation_document, read_evaluation_rows, write_evaluation_history_shards  # SOFTM-EVALUATION-HISTORY 날짜:20261205 : 평가 원본 전체 행 정규화와 브라우저용 묶음을 독립 모듈에서 공유


ROOT = Path(__file__).resolve().parent.parent
DATA_ROOT = ROOT / "data" / "nhis"
SOURCE_ROOT = ROOT / "source-data"
FIXTURE_ROOT = ROOT / "tests" / "fixtures" / "nhis"
DETAIL_BASE = "https://apis.data.go.kr/B550928/getLtcInsttDetailInfoService02"
SEARCH_BASE = "https://apis.data.go.kr/B550928/searchLtcInsttService02/getLtcInsttSeachList02"
PHOTO_PAGE = "https://www.longtermcare.or.kr/npbs/r/a/201/selectLtcoSrchDetail.web"
PHOTO_URL = "https://www.longtermcare.or.kr/npbs/attachfile/sendFileThumbnailTop.web?keyValue={key}"
MAX_DAILY_CALLS = 900_000  # SOFTM-NHIS-API-LIMIT 날짜:20260903 : 운영계정 일일 한도 100만 회 확인 후 10% 여유를 남기고 전체 상세 수집이 중단되지 않도록 상향
SCHEMA_VERSION = 1

# /** SOFTM-NHIS-OFFICIAL-PAGE START 날짜:20260903 : OpenAPI에 없는 기본정보·근속·CCTV도 공단 상세 화면과 같은 항목으로 보존 */
OFFICIAL_DETAIL_TABS = (11, 14, 17, 19)
OFFICIAL_TAB_LABELS = {11: "기본정보", 14: "인력현황", 17: "프로그램운영", 19: "CCTV현황"}
DETAIL_PROFILE = "official-page-tabs-11-14-17-19-v3"
# /** SOFTM-NHIS-OFFICIAL-PAGE END */

PROVINCE_CODES = ["11", "26", "27", "28", "29", "30", "31", "36", "41", "43", "44", "46", "47", "48", "50", "51", "52"]  # SOFTM-NHIS-REGION-CODE 날짜:20260903 : 특별자치도 전환 뒤 강원·전북 기관이 목록 수집에서 누락되지 않도록 현행 시도코드 사용
DETAIL_OPERATIONS = {
    "general": "getGeneralSttusDetailInfoItem02",
    "capacity": "getAceptncNmprDetailInfoItem02",
    "staff": "getStaffSttusDetailInfoItem02",
    "facilities": "getInsttSttusDetailInfoItem02",
    "nonCovered": "getNonBenefitSttusDetailInfoList02",
    "programs": "getProgramSttusDetailInfoList02",
    "agreements": "getConvInsttDetailInfoList02",
    "equipment": "getWlfareToolDetailInfoList02",
    "other": "getInsttEtcDetailInfoItem02",
}
LIST_OPERATIONS = {"nonCovered", "programs", "agreements", "equipment"}
# /** SOFTM-CARE-CATEGORIES START 날짜:20260904 : API 보충 목록도 공단 시설별 현황의 코드 정의와 같은 이름으로 표시 */
TYPE_LABELS = {
    "A01": "노인요양시설", "A02": "노인전문요양시설", "A03": "노인요양시설(개정법)", "A04": "노인요양공동생활가정", "A05": "노인요양시설(단기보호 전환)",
    "B01": "방문요양", "B02": "방문목욕", "B03": "주·야간보호", "B04": "단기보호", "B05": "방문간호", "B06": "복지용구",
    "C01": "방문요양", "C02": "방문목욕", "C03": "주·야간보호", "C04": "단기보호", "C05": "방문간호", "C06": "복지용구",
    "S41": "치매전담형노인요양공동생활가정",
}
# /** SOFTM-CARE-CATEGORIES END */
FILE_SOURCES = {
    "facility": {"id": "15124763", "extension": "xlsx", "prefix": "nhis-longtermcare-"},
    "evaluation": {"id": "15104801", "extension": "csv", "prefix": "nhis_longtermcare_evaluations_"},
    "evaluationFollowup": {"id": "15168158", "extension": "csv", "prefix": "nhis_longtermcare_followup_evaluations_"}, # SOFTM-EVALUATION-SOURCES 날짜:20261205 : 정기평가와 별도로 공개되는 수시평가 원본도 연간 확인
}


def clean(value: Any) -> str:
    return " ".join(str(value or "").replace("\u00a0", " ").split())


def digits(value: Any) -> str:
    return re.sub(r"\D", "", str(value or ""))


def iso_date(value: Any) -> str:
    text = digits(value)
    return f"{text[:4]}-{text[4:6]}-{text[6:8]}" if len(text) >= 8 else ""


def number(value: Any) -> int | float | None:
    text = clean(value).replace(",", "")
    if not text:
        return None
    try:
        result = float(text)
        return int(result) if result.is_integer() else result
    except ValueError:
        return None


def now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def json_bytes(value: Any) -> bytes:
    return (json.dumps(value, ensure_ascii=False, separators=(",", ":"), sort_keys=True) + "\n").encode("utf-8")


def write_json(path: Path, value: Any) -> bool:
    payload = json_bytes(value)
    if path.exists() and path.read_bytes() == payload:
        return False
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_bytes(payload)
    temporary.replace(path)
    return True


def load_json(path: Path, default: Any) -> Any:
    try:
        if path.suffix == ".gz":
            with gzip.open(path, "rt", encoding="utf-8") as stream:
                return json.load(stream)
        return json.loads(path.read_text(encoding="utf-8"))
    except (FileNotFoundError, OSError, json.JSONDecodeError):
        return default


def write_gzip_json(path: Path, payload: Any) -> None:
    """상세 정적 파일을 재현 가능한 gzip으로 원자 저장한다."""
    # /** SOFTM-NHIS-GZIP START 날짜:20260903 : 전체 상세가 GitHub Pages 용량 한도를 넘지 않도록 기관별 JSON을 직접 압축 저장 */
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(path.suffix + ".tmp")
    encoded = (json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8")
    with temporary.open("wb") as raw_stream:
        with gzip.GzipFile(filename="", mode="wb", compresslevel=9, fileobj=raw_stream, mtime=0) as gzip_stream:
            gzip_stream.write(encoded)
    os.replace(temporary, path)
    # /** SOFTM-NHIS-GZIP END */


def load_local_env() -> None:
    path = ROOT / ".env.local"
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        if not line or line.lstrip().startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip())


def refresh_source_file(source: dict[str, str]) -> Path:
    """공공데이터포털이 현재 가리키는 원문 파일을 확인하고 새 버전만 원자적으로 보관한다."""
    public_id, extension = source["id"], source["extension"]
    page_url = f"https://www.data.go.kr/data/{public_id}/fileData.do"
    session = requests.Session()
    session.headers.update({"User-Agent": "NationwideCareStaticCollector/1.0 (+https://softm.github.io/)"})
    page = session.get(page_url, timeout=(8, 30))
    page.raise_for_status()
    detail_match = re.search(r'id="publicDataDetailPk"[^>]+value="([^"]+)"', page.text)
    call_match = re.search(rf"fn_fileDataDown\('{public_id}',\s*'([^']+)',\s*'[^']*',\s*'(\d+)',\s*'(\d+)'\)", page.text)
    if not detail_match or not call_match:
        raise RuntimeError(f"공공데이터 {public_id} 다운로드 메타데이터를 찾을 수 없습니다.")
    detail_id, file_detail_sn = detail_match.group(1), call_match.group(2)
    metadata_response = session.post(
        "https://www.data.go.kr/tcs/dss/selectFileDataDownload.do",
        data={"publicDataDetailPk": detail_id, "publicDataPk": public_id, "atchFileId": "", "fileDetailSn": file_detail_sn, "publicDataTyCode": "PR0051"},
        headers={"X-Requested-With": "XMLHttpRequest", "Referer": page_url}, timeout=(8, 30),
    )
    metadata_response.raise_for_status()
    metadata = metadata_response.json()
    if not metadata.get("status") or not metadata.get("atchFileId"):
        raise RuntimeError(f"공공데이터 {public_id} 다운로드 정보 확인에 실패했습니다.")
    download = session.get(
        "https://www.data.go.kr/cmm/cmm/fileDownload.do",
        params={"atchFileId": metadata["atchFileId"], "fileDetailSn": metadata.get("fileDetailSn", file_detail_sn), "insertDataPrcus": "N"},
        headers={"Referer": page_url}, timeout=(8, 90),
    )
    download.raise_for_status()
    payload = download.content
    if extension == "xlsx" and not payload.startswith(b"PK"):
        raise RuntimeError(f"공공데이터 {public_id} 응답이 XLSX가 아닙니다.")
    if extension == "csv" and (not payload or payload.lstrip().startswith((b"<", b"{"))):
        raise RuntimeError(f"공공데이터 {public_id} 응답이 CSV가 아닙니다.")
    info = metadata.get("dataSetFileDetailInfo") or {}
    date_match = re.search(r"(20\d{6})", clean(info.get("dataNm")) + page.text)
    if not date_match:
        raise RuntimeError(f"공공데이터 {public_id} 기준일을 찾을 수 없습니다.")
    path = SOURCE_ROOT / f"{source['prefix']}{date_match.group(1)}.{extension}"
    if path.exists() and path.read_bytes() == payload:
        return path
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_bytes(payload)
    temporary.replace(path)
    return path


def latest_source(pattern: str, label: str) -> Path:
    paths = sorted(SOURCE_ROOT.glob(pattern))
    if not paths:
        raise FileNotFoundError(f"{label} 원본 파일이 없습니다: source-data/{pattern}")
    return paths[-1]


def evaluation_source_paths() -> list[Path]:
    # SOFTM-EVALUATION-SOURCES 날짜:20261205 : 최신 정기평가만 고르지 않고 포털에 보존한 주기성 과거 파일과 수시평가 파일을 함께 정규화
    paths = sorted(SOURCE_ROOT.glob("nhis_longtermcare_evaluations_*.csv"))
    paths.extend(sorted(SOURCE_ROOT.glob("nhis_longtermcare_followup_evaluations_*.csv")))
    if not paths:
        raise FileNotFoundError("평가 결과 원본 파일이 없습니다: source-data/nhis_longtermcare*_evaluations_*.csv")
    return paths


class ApiBudgetExceeded(RuntimeError):
    pass


class DataGoClient:
    def __init__(self, service_key: str, max_calls: int = MAX_DAILY_CALLS, fixture_dir: Path | None = None):
        self.service_key = service_key
        self.max_calls = max_calls
        self.fixture_dir = fixture_dir
        self.calls = 0
        self.session = requests.Session()
        self.session.headers.update({"User-Agent": "NationwideCareStaticCollector/1.0 (+https://softm.github.io/)"})

    def request_xml(self, url: str, params: dict[str, Any], fixture_name: str = "") -> ET.Element:
        if not self.service_key:
            fixture = self.fixture_dir / f"{fixture_name}.xml" if self.fixture_dir and fixture_name else None
            if fixture and fixture.exists():
                return ET.fromstring(fixture.read_text(encoding="utf-8"))
            raise RuntimeError("DATA_GO_KR_SERVICE_KEY가 없고 사용할 XML fixture도 없습니다.")
        query = {"serviceKey": self.service_key, **params}
        last_error: Exception | None = None
        for attempt in range(5):
            if self.calls >= self.max_calls:
                raise ApiBudgetExceeded(f"공공데이터 일일 호출 상한 {self.max_calls:,}회에 도달했습니다.")
            self.calls += 1
            try:
                response = self.session.get(url, params=query, timeout=(8, 25))
                # /** SOFTM-NHIS-API-LIMIT START 날짜:20260903 : 실제 일일 호출 제한에 도달하면 불필요한 재시도와 실패 문서 생성을 즉시 중단 */
                if response.status_code == 429:
                    raise ApiBudgetExceeded("공공데이터 API가 HTTP 429 호출 제한을 반환했습니다.")
                if response.status_code in {500, 502, 503, 504}:
                    raise requests.HTTPError(f"HTTP {response.status_code}", response=response)
                # /** SOFTM-NHIS-API-LIMIT END */
                response.raise_for_status()
                root = ET.fromstring(response.content)
                code = root.findtext(".//resultCode") or "00"
                if code not in {"00", "0", "NORMAL_SERVICE"}:
                    message = root.findtext(".//resultMsg") or "공공데이터 API 오류"
                    raise RuntimeError(f"API {code}: {message}")
                return root
            except ApiBudgetExceeded:  # SOFTM-NHIS-API-LIMIT 날짜:20260903 : HTTP 429를 일반 통신 오류로 다시 잡지 않고 전체 수집 체크포인트까지 즉시 전달
                raise
            except (requests.RequestException, ET.ParseError, RuntimeError) as error:
                last_error = error
                if attempt == 4:
                    break
                time.sleep(min(10, (2 ** attempt) + random.uniform(0.15, 0.85)))
        raise RuntimeError(f"공공데이터 API 요청 실패: {last_error}")


def xml_items(root: ET.Element) -> list[dict[str, str]]:
    output = []
    for item in root.findall(".//item"):
        output.append({child.tag: clean(child.text) for child in item if clean(child.text)})
    return output


def first_item(root: ET.Element) -> dict[str, str]:
    rows = xml_items(root)
    return rows[0] if rows else {}


def fetch_all_pages(client: DataGoClient, url: str, params: dict[str, Any], fixture_name: str = "") -> list[dict[str, str]]:
    page = 1
    rows: list[dict[str, str]] = []
    while True:
        root = client.request_xml(url, {**params, "pageNo": page, "numOfRows": 1000}, fixture_name if page == 1 else "")
        batch = xml_items(root)
        rows.extend(batch)
        total = int(root.findtext(".//totalCount") or len(rows))
        if not batch or len(rows) >= total:
            return rows
        page += 1


def build_xlsx_catalog() -> list[dict[str, Any]]:
    path = latest_source("nhis-longtermcare-*.xlsx", "시설별 현황")
    workbook = openpyxl.load_workbook(path, read_only=True, data_only=True)
    general = {digits(row[0]): row for row in workbook["일반현황"].iter_rows(min_row=2, values_only=True) if digits(row[0])}
    grouped: dict[str, dict[str, Any]] = {}
    for row in workbook["입소인원"].iter_rows(min_row=2, values_only=True):
        institution_id, service_code = digits(row[0]), clean(row[1]).upper()
        if not institution_id or institution_id not in general or not service_code:
            continue
        values = general[institution_id]
        entry = grouped.setdefault(institution_id, {
            "id": institution_id, "name": clean(values[1]), "postalCode": clean(values[2]),
            "regionCodes": {"province": clean(values[3]), "city": clean(values[4]), "district": clean(values[5])},
            "region": clean(values[6]), "address": clean(values[9]), "phone": "",
            "designationDate": iso_date(values[7]), "installationDate": iso_date(values[8]), "services": [],
        })
        if not any(service["code"] == service_code for service in entry["services"]):
            entry["services"].append({"code": service_code, "name": clean(row[2]) or TYPE_LABELS.get(service_code, service_code), "category": category_for(service_code), "capacity": number(row[3])})
    workbook.close()
    for entry in grouped.values():
        entry["services"].sort(key=lambda item: item["code"])
    return sorted(grouped.values(), key=lambda item: item["id"])


def merge_live_catalog(client: DataGoClient, catalog: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], set[str]]:
    indexed = {item["id"]: item for item in catalog}
    seen: set[str] = set()
    for province_code in PROVINCE_CODES:
        rows = fetch_all_pages(client, SEARCH_BASE, {"siDoCd": province_code})
        for row in rows:
            institution_id = digits(row.get("longTermAdminSym"))
            service_code = clean(row.get("adminPttnCd")).upper()
            if not re.fullmatch(r"\d{11}", institution_id):
                continue
            seen.add(institution_id)
            item = indexed.setdefault(institution_id, {
                "id": institution_id, "name": clean(row.get("adminNm")), "postalCode": "", "regionCodes": {},
                "region": "", "address": "", "phone": "", "designationDate": iso_date(row.get("longTermPeribRgtDt")),
                "installationDate": "", "services": [],
            })
            if clean(row.get("adminNm")):
                item["name"] = clean(row.get("adminNm"))
            # Preserve source-provided administrative codes; the province query is
            # authoritative even when the search endpoint omits location fields.
            region_codes = dict(item.get("regionCodes") or {})
            if clean(row.get("siDoCd")) or not clean(region_codes.get("province")):
                region_codes["province"] = clean(row.get("siDoCd")) or province_code
            if clean(row.get("siGunGuCd")):
                region_codes["city"] = clean(row.get("siGunGuCd"))
            item["regionCodes"] = region_codes
            item["installationDate"] = iso_date(row.get("stpRptDt")) or item.get("installationDate", "")
            if service_code and not any(service["code"] == service_code for service in item["services"]):
                item["services"].append({"code": service_code, "name": TYPE_LABELS.get(service_code, service_code), "category": category_for(service_code), "capacity": None})
    merged = sorted(indexed.values(), key=lambda item: item["id"])
    for item in merged:
        item["services"].sort(key=lambda service: service["code"])
    return merged, seen


def catalog_hash(item: dict[str, Any]) -> str:
    watched = {key: item.get(key) for key in ("name", "address", "phone", "designationDate", "installationDate", "closedDate", "services")}
    return hashlib.sha256(json_bytes(watched)).hexdigest()[:16]


def incremental_catalog_hash(item: dict[str, Any]) -> str:
    watched = {key: clean(item.get(key)) for key in ("name", "region", "address", "phone", "designationDate", "installationDate", "closedDate")}
    watched["services"] = item.get("services") or []
    return hashlib.sha256(json_bytes(watched)).hexdigest()[:16]


def catalog_changes(old_rows: list[dict[str, Any]], new_rows: list[dict[str, Any]], live_seen: set[str]) -> tuple[dict[str, Any], set[str]]:
    old = {item["id"]: item for item in old_rows}
    new = {item["id"]: item for item in new_rows}
    added = sorted(set(new) - set(old))
    removed = sorted((set(old) - live_seen) if live_seen else set())
    changed = []
    changed_ids = set(added)
    for institution_id in sorted(set(old) & set(new)):
        fields = [key for key in ("name", "region", "address", "phone", "designationDate", "installationDate", "services") if old[institution_id].get(key) != new[institution_id].get(key)]
        if fields:
            changed.append({"id": institution_id, "fields": fields})
            changed_ids.add(institution_id)
    return {"added": added, "removed": removed, "changed": changed}, changed_ids


def detail_params(institution_id: str, service_code: str, section: str) -> dict[str, Any]:
    params: dict[str, Any] = {"longTermAdminSym": institution_id, "adminPttnCd": service_code}
    if section in LIST_OPERATIONS:
        params.update({"pageNo": 1, "numOfRows": 100})
    return params


def normalise_detail_section(section: str, rows: list[dict[str, str]]) -> Any:
    if not rows:
        return None
    if section == "general":
        row = rows[0]
        phone = "-".join(part for part in (clean(row.get("locTelNo_1")), clean(row.get("locTelNo_2")), clean(row.get("locTelNo_3"))) if part)
        road_number = "-".join(part for part in (clean(row.get("gunmulMlno")), clean(row.get("gunmulSlno"))) if part and part != "0")
        return {
            "name": clean(row.get("adminNm")), "postalCode": clean(row.get("hmPostNo")), "phone": phone,
            "regionCodes": {"province": clean(row.get("siDoCd")), "city": clean(row.get("siGunGuCd")), "district": clean(row.get("HDongCd") or row.get("BDongCd")), "village": clean(row.get("riCd"))},
            "detailAddress": clean(row.get("detailAddr")), "roadNameCode": clean(row.get("roadNmCd")), "buildingNumber": road_number,
            "floor": clean(row.get("fl")), "designationDate": iso_date(row.get("longTermPeribRgtDt")), "installationDate": iso_date(row.get("stpRptDt")),
        }
    if section == "capacity":
        row = rows[0]
        return {"capacity": number(row.get("totPer")), "current": {"male": number(row.get("maNowPer")), "female": number(row.get("fmNowPer"))}, "reserved": {"male": number(row.get("maRsvPer")), "female": number(row.get("fmRsvPer"))}}
    if section == "staff":
        row = rows[0]
        mapping = {"equipmentLong": "equipLong", "director": "hdOfce", "socialWorker": "socWel", "doctor": "chrgDoc", "contractDoctor": "chargeDoc", "nurse": "nur", "nursingAssistant": "nurArticle", "dentalHygienist": "dent", "physicalTherapist": "physicalMTret", "occupationalTherapist": "wrkMTret", "careWorker": "recuProt_1", "careWorkerSecondary": "recuProt_2", "careWorkerDeferred": "recuProtDelay", "officeWorker": "ofceEmp", "dietitian": "nut", "cook": "cook", "hygieneWorker": "hygiPrsn", "manager": "mgmtPrsn", "supportWorker": "suppPrsn", "other": "etcPer"}
        return {key: number(row.get(source)) for key, source in mapping.items()}
    if section == "facilities":
        row = rows[0]
        mapping = {"singleRooms": "prsnRoomReal1", "doubleRooms": "prsnRoomReal2", "tripleRooms": "prsnRoomReal3", "fourPlusRooms": "prsnRoomReal4", "specialBathRooms": "spcAcupRoomReal", "offices": "ofce", "medicalRooms": "medRoomReal", "trainingRooms": "funcTrnRoomReal", "programRooms": "pgmRoomReal", "cafeterias": "crmnyPrst", "bathRooms": "batRoom", "washRooms": "taxRoom", "washBasins": "taxPageLong"}
        return {key: number(row.get(source)) for key, source in mapping.items()}
    if section == "other":
        row = rows[0]
        return {"homepage": clean(row.get("hmpgAddr")), "transport": clean(row.get("tfMth")), "parking": clean(row.get("pkngEquip"))}
    if section == "nonCovered":
        return [{"kind": clean(row.get("nonpayKind")), "basis": clean(row.get("prodBase")), "amount": number(row.get("nonpayTgtAmt")), "updatedDate": iso_date(row.get("uptDt"))} for row in rows]
    if section == "programs":
        return [{"type": clean(row.get("pgmType")), "name": clean(row.get("pgmNm")), "targetCount": number(row.get("tgtNop")), "cycle": clean(row.get("cyclTm")), "place": clean(row.get("runPlc"))} for row in rows]
    if section == "agreements":
        return [{"name": clean(row.get("yoyangNm")), "from": iso_date(row.get("adptFrDt")), "to": iso_date(row.get("adptToDt"))} for row in rows]
    if section == "equipment":
        return [{"reportDescription": clean(row.get("witemRptDesc")), "name": clean(row.get("itemName")), "manufacturer": clean(row.get("mnfCo")), "model": clean(row.get("modelNm")), "usage": clean(row.get("usage")), "note": clean(row.get("rmk"))} for row in rows]
    return rows


# /** SOFTM-NHIS-OFFICIAL-PAGE START 날짜:20260903 : 공단 상세 화면에서 OpenAPI 비제공 표와 기본 항목을 구조화 */
class OfficialDetailTableParser(HTMLParser):
    """공단 상세 탭의 표를 표시 순서와 셀 병합 정보까지 보존한다."""

    def __init__(self):
        super().__init__()
        self.tables: list[dict[str, Any]] = []
        self.table: dict[str, Any] | None = None
        self.row: list[dict[str, Any]] | None = None
        self.cell: dict[str, Any] | None = None
        self.cell_parts: list[str] = []
        self.in_caption = False
        self.caption_parts: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        values = dict(attrs)
        if tag == "table" and self.table is None:
            self.table = {"caption": "", "rows": []}
        elif tag == "caption" and self.table is not None:
            self.in_caption, self.caption_parts = True, []
        elif tag == "tr" and self.table is not None:
            self.row = []
        elif tag in {"th", "td"} and self.row is not None:
            self.cell = {
                "header": tag == "th",
                "colspan": max(1, int(values.get("colspan") or 1)),
                "rowspan": max(1, int(values.get("rowspan") or 1)),
            }
            self.cell_parts = []

    def handle_data(self, data: str) -> None:
        if self.cell is not None:
            self.cell_parts.append(data)
        elif self.in_caption:
            self.caption_parts.append(data)

    def handle_endtag(self, tag: str) -> None:
        if tag in {"th", "td"} and self.cell is not None and self.row is not None:
            self.cell["text"] = clean("".join(self.cell_parts))
            self.row.append(self.cell)
            self.cell, self.cell_parts = None, []
        elif tag == "tr" and self.row is not None and self.table is not None:
            if self.row:
                self.table["rows"].append({"cells": self.row})
            self.row = None
        elif tag == "caption" and self.in_caption and self.table is not None:
            self.table["caption"] = clean("".join(self.caption_parts))
            self.in_caption, self.caption_parts = False, []
        elif tag == "table" and self.table is not None:
            if self.table["rows"]:
                self.tables.append(self.table)
            self.table = None


def is_facility_service(service_code: str) -> bool:
    return service_code in {"A01", "A02", "A03", "A04", "A05", "B03", "B04", "C03", "C04", "S41"} or bool(re.fullmatch(r"[GHIM][3-9][1-9]", service_code))


def official_programs(tables: list[dict[str, Any]]) -> list[dict[str, Any]] | None:
    """Preserve the complete schedule from the selected service's public table."""
    for table in tables:
        rows = table.get("rows", [])
        if not rows:
            continue
        headers = [clean(c.get("text", "")).replace(" ", "") for c in rows[0].get("cells", [])]
        if not all(label in headers for label in ("프로그램명", "주기(시간)", "장소")):
            continue
        result = []
        for row in rows[1:]:
            cells = row.get("cells", [])
            if len(cells) != len(headers):
                continue
            values = {key: clean(cell.get("text", "")) for key, cell in zip(headers, cells)}
            label = values.get("프로그램종류", "")
            result.append({"type": {"인지기능향상": "1", "운동보조": "2", "기타": "3"}.get(label, label),
                           "typeName": label, "name": values["프로그램명"],
                           "targetCount": number(re.sub(r"[^0-9.]", "", values.get("대상(명)", ""))),
                           "cycle": values["주기(시간)"], "place": values["장소"]})
        # SOFTM-PROGRAM-SCOPE 날짜:20261213 : 원문의 명시적 빈 목록은 API 통합 프로그램으로 대체하지 않음
        if result or any("데이터가 존재하지 않습니다" in clean(cell.get("text")) for row in rows[1:] for cell in row.get("cells", [])):
            return result
    return None


def parse_official_detail_tab(page_html: str, tab: int, service_code: str) -> dict[str, Any]:
    parser = OfficialDetailTableParser()
    parser.feed(page_html)
    tables = parser.tables
    if tab == 14 and len(tables) >= 4:
        tables = tables[:2] if is_facility_service(service_code) else tables[2:4]
    changed_match = re.search(r"최종변경일\s*:\s*(20\d{2}[.\-/]\d{2}[.\-/]\d{2})", page_html)
    result: dict[str, Any] = {
        "tab": tab, "label": OFFICIAL_TAB_LABELS[tab], "collectedAt": now_iso(),
        "lastModifiedDate": iso_date(changed_match.group(1)) if changed_match else "", "tables": tables,
    }
    if tab == 17:
        # /** SOFTM-PROGRAM-SCOPE START 날짜:20261213 : 전체 또는 다른 급여 응답이 선택 급여 자료로 저장되지 않게 확인 */
        selected = re.search(r"\$\([\"']#search_type[\"']\)\.val\([\"']([^\"']*)[\"']\)", page_html)
        if not selected or selected.group(1) != service_code:
            raise ValueError("프로그램 원문의 선택 급여종류가 요청과 다릅니다.")
        result["programs"] = official_programs(tables)
        if result["programs"] is None:
            raise ValueError("프로그램 원문에서 목록 또는 명시적 빈 결과를 확인하지 못했습니다.")
        result["serviceCode"] = service_code
        # /** SOFTM-PROGRAM-SCOPE END */
    if tab == 11:
        fields: dict[str, str] = {}
        for row in (tables[0].get("rows", []) if tables else []):
            cells = row.get("cells", [])
            if len(cells) >= 2 and clean(cells[0].get("text")):
                fields[clean(cells[0]["text"])] = clean(" ".join(cell.get("text", "") for cell in cells[1:]))
        result["fields"] = fields
    return result


def request_official_detail_tab(session: requests.Session, institution_id: str, service_code: str, tab: int) -> str:
    params = {
        "aTab": str(tab), "adminPttnCd": service_code, "ltcAdminSym": institution_id,
        "paymtVltClsfcTypeCd": "", "paymtVltClsfcTypeCdSusi": "", "paymtVltMgmtNo": "",
        "paymtVltMgmtNo2": "", "paymtVltMgmtNoOld": "", "showVlt": "Y", "vltMgmtYyyy": "",
    }
    if tab == 17:
        params["searchType"] = service_code
    last_error: Exception | None = None
    for attempt in range(4):
        try:
            response = session.get(PHOTO_PAGE, params=params, timeout=(8, 30))
            response.raise_for_status()
            if institution_id not in response.text or f'id="tab_{tab}"' not in response.text:
                raise RuntimeError(f"공단 상세 탭 {tab} 응답 형식이 올바르지 않습니다.")
            return response.text
        except (requests.RequestException, RuntimeError) as error:
            last_error = error
            if attempt < 3:
                time.sleep(min(6, (2 ** attempt) + random.uniform(0.1, 0.5)))
    raise RuntimeError(f"공단 상세 탭 {tab} 요청 실패: {last_error}")


def collect_official_detail_page(institution: dict[str, Any], service_code: str) -> tuple[dict[str, Any], list[dict[str, str]]]:
    session = requests.Session()
    session.headers.update({"User-Agent": "NationwideCareStaticCollector/1.0", "Accept-Language": "ko-KR,ko;q=0.9"})
    tabs: dict[str, Any] = {}
    failures: list[dict[str, str]] = []
    for tab in OFFICIAL_DETAIL_TABS:
        try:
            parsed = parse_official_detail_tab(request_official_detail_tab(session, institution["id"], service_code, tab), tab, service_code)
            if not parsed.get("tables") or (tab == 11 and not parsed.get("fields")):
                raise RuntimeError(f"공단 상세 탭 {tab}에서 표시 항목을 찾지 못했습니다.")
            tabs[str(tab)] = parsed
        except Exception as error:
            failures.append({"section": f"officialPage:{tab}", "message": str(error)[:300]})
        time.sleep(random.uniform(0.08, 0.18))
    return {
        "source": "longtermcare.or.kr:selectLtcoSrchDetail", "collectedAt": now_iso(),
        "institutionId": institution["id"], "serviceCode": service_code, "tabs": tabs,
    }, failures
# /** SOFTM-NHIS-OFFICIAL-PAGE END */


def fetch_detail(client: DataGoClient, institution: dict[str, Any], service_code: str, include_official_page: bool = True) -> dict[str, Any]:
    institution_id = institution["id"]
    sections: dict[str, Any] = {}
    failures = []
    for section, operation in DETAIL_OPERATIONS.items():
        try:
            root = client.request_xml(f"{DETAIL_BASE}/{operation}", detail_params(institution_id, service_code, section), f"{operation}-{institution_id}-{service_code}")
            sections[section] = normalise_detail_section(section, xml_items(root))
        except ApiBudgetExceeded:
            raise
        except Exception as error:
            failures.append({"section": section, "message": str(error)[:300]})
    # /** SOFTM-NHIS-OFFICIAL-PAGE START 날짜:20260903 : OpenAPI 누락 항목은 공단 공개 상세 페이지 탭에서 보완 */
    official_page, official_failures = collect_official_detail_page(institution, service_code) if include_official_page else ({"tabs": {}}, [])
    failures.extend(official_failures)
    if official_page.get("tabs", {}).get("19"):
        sections["cctv"] = official_page["tabs"]["19"].get("tables", [])
    programs = official_page.get("tabs", {}).get("17", {}).get("programs")
    if include_official_page:
        sections["programs"] = programs  # SOFTM-PROGRAM-SCOPE 날짜:20261213 : 급여별 원문 실패를 기관 전체 API 프로그램으로 채우지 않음
    unavailable = ["photos"] + ([] if sections.get("cctv") is not None else ["cctv"]) + ([] if sections.get("programs") is not None else ["programs"])
    # /** SOFTM-NHIS-OFFICIAL-PAGE END */
    return {
        "serviceCode": service_code, "collectedAt": now_iso(), "sections": sections,
        "availableSections": [key for key, value in sections.items() if value not in (None, [], {})],
        "unavailableSections": unavailable, "failures": failures, "officialPage": official_page,
    }


def merge_detail_document(existing: dict[str, Any], institution: dict[str, Any], detail: dict[str, Any], evaluations: dict[str, Any]) -> dict[str, Any]:
    service_details = existing.get("serviceDetails", {}) if existing.get("id") == institution["id"] else {}
    # /** SOFTM-NHIS-OFFICIAL-PAGE START 날짜:20260903 : 일시적인 공단 탭 장애가 이전에 성공한 화면 스냅샷을 지우지 않도록 병합 */
    previous_detail = service_details.get(detail["serviceCode"], {})
    previous_tabs = previous_detail.get("officialPage", {}).get("tabs", {})
    official_page = detail.get("officialPage", {})
    official_page["tabs"] = {**previous_tabs, **official_page.get("tabs", {})}
    detail["officialPage"] = official_page
    programs = official_page.get("tabs", {}).get("17", {}).get("programs")
    if programs is not None:
        detail["sections"]["programs"] = programs
        detail["unavailableSections"] = [item for item in detail.get("unavailableSections", []) if item != "programs"]  # SOFTM-PROGRAM-SCOPE 날짜:20261213 : 보존한 원문이 있으면 미수집 표시 해제
    if "19" in official_page["tabs"]:
        detail["sections"]["cctv"] = official_page["tabs"]["19"].get("tables", [])
        detail["unavailableSections"] = [item for item in detail["unavailableSections"] if item != "cctv"]
    # /** SOFTM-NHIS-OFFICIAL-PAGE END */
    service_details[detail["serviceCode"]] = detail
    sections = detail["sections"]
    fetched_at = now_iso()
    return {
        "schemaVersion": SCHEMA_VERSION, "institutionId": institution["id"], "id": institution["id"],
        "institutionTypeCode": detail["serviceCode"], "name": institution.get("name", ""),
        "fetchedAt": fetched_at, "collectedAt": fetched_at,
        "sources": {"catalog": "data-go-kr:15059029", "facilityFile": "data-go-kr:15124763", "detail": "data-go-kr:15058856", "evaluation": "data-go-kr:15104801", "officialPage": "longtermcare.or.kr:selectLtcoSrchDetail"}, # SOFTM-NHIS-OFFICIAL-PAGE 날짜:20260903 : 화면 고유 항목의 출처를 OpenAPI와 구분
        "basic": {**institution, **(sections.get("general") or {})}, "services": institution.get("services", []),
        "capacity": sections.get("capacity"), "staff": sections.get("staff"), "facility": sections.get("facilities"),
        "nonCovered": sections.get("nonCovered") or [], "programs": sections.get("programs") or [],
        "agreements": sections.get("agreements") or [], "cctv": sections.get("cctv"), "evaluation": evaluations.get(institution["id"], []),
        "officialPage": detail.get("officialPage", {}), # SOFTM-NHIS-OFFICIAL-PAGE 날짜:20260903 : 대표 급여의 공단 화면 스냅샷도 기존 호환 필드와 함께 제공
        "availableSections": detail["availableSections"], "unavailableSections": detail["unavailableSections"],
        "errors": detail["failures"], "serviceDetails": service_details,
    }


def evaluation_rows(path: Path | None = None) -> dict[str, Any]:
    # /** SOFTM-EVALUATION-HISTORY START 날짜:20261205 : 기관·급여별 최신 행만 남기던 처리 대신 공식 CSV의 연도별 평가 이력을 모두 보존 */
    return read_evaluation_rows(path or evaluation_source_paths())
    # /** SOFTM-EVALUATION-HISTORY END */


# /** SOFTM-PHOTO-GUARD START 날짜:20270101 : 공단 게시글과 사진 키를 별개로 검증해 오류 화면의 정상본 교체 방지 */
class PhotoResponseError(ValueError):
    """검증할 수 없는 응답은 저장하지 않고 기관 단위로 재시도한다."""


class PhotoListParser(HTMLParser):
    def __init__(self, *, board_only=False):
        super().__init__()
        self.board_only = board_only
        self.depth = self.boards = 0
        self.current = None
        self.items = []
        self.identities = []
        self.link = False
        self.parts = []

    def handle_starttag(self, tag, attrs):
        values = {k: v or "" for k, v in attrs}
        if tag == "form":
            self.identities.append(parse_qs(urlsplit(values.get("action", "")).query))
        if tag == "input" and values.get("name") in ("ltcAdminSym", "adminPttnCd") and values.get("value"):
            self.identities.append({values["name"]: [values["value"]]})
        if tag == "div":
            if "board-img-list" in values.get("class", "").split():
                self.boards += 1
                self.depth = 1
            elif self.depth:
                self.depth += 1
        if self.board_only and not self.depth:
            return
        if tag == "li":
            if self.current is not None:
                raise PhotoResponseError("사진 게시글 경계 오류")
            self.current = {"text": [], "links": set(), "sources": []}
        if self.current is None:
            return
        if tag == "a":
            href = values.get("href", "")
            self.link = "selectBlbdArtiDtl.web" in href
            self.parts = []
            if self.link:
                self.current["links"].add(urljoin(PHOTO_PAGE, href))
        if tag == "img":
            self.current["sources"].append(values.get("src", ""))

    def handle_data(self, data):
        if self.current is not None:
            self.current["text"].append(data)
            if self.link:
                self.parts.append(data)

    def handle_endtag(self, tag):
        if tag == "div" and self.depth:
            self.depth -= 1
        if self.current is None:
            return
        if tag == "a" and self.link:
            value = clean(" ".join(self.parts))
            if re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
                self.current["date"] = value
            elif value:
                self.current.setdefault("title", value)
            self.link = False
        if tag == "li":
            self.items.append(self.current)
            self.current = None
            self.link = False


def photo_record(item, key, link, page, index):
    url = PHOTO_URL.format(key=key)
    return {"key": key, "title": item.get("title", ""), "date": item.get("date", ""),
            "category": "", "categoryContext": "전체", "thumbnailUrl": url, "url": "",  # SOFTM-PHOTO-ORIGINAL 날짜:20270101 : 목록에서는 원본 미확정
            "detailUrl": link, "page": page, "alt": item.get("title") or f"기관 등록사진 {index}"}


def parse_photos(page_html, max_photos=0, page_number=1):
    """기존 목록 조각 파싱용. 원격 수집은 아래의 페이지 단위 검증을 거친다."""
    parser = PhotoListParser()
    parser.feed(page_html)
    photos = {}
    for item in parser.items:
        for source in item["sources"]:
            match = re.search(r"sendFileThumbnailTop\.web\?keyValue=([A-Za-z0-9_-]+)", source, re.I)
            if match and match[1] not in photos:
                photos[match[1]] = photo_record(item, match[1], next(iter(item["links"]), ""), page_number, len(photos)+1)
                if max_photos > 0 and len(photos) >= max_photos:
                    return list(photos.values())
    return list(photos.values())


def check_photo_identity(fields, params):
    for name in ("ltcAdminSym", "adminPttnCd"):
        if name in params and name in fields and fields[name] != [params[name]]:
            raise PhotoResponseError(f"사진 기관 또는 급여 불일치: {name}")


def reject_photo_notice(body):
    if re.search(r"<(?:title|h1|h2)\b[^>]*>[^<]*(?:점검|서비스\s*중단|접속\s*제한|maintenance)", body, re.I):
        raise PhotoResponseError("공단 사진 점검 또는 접속 제한 안내")


def photo_page(body, params, page, expected_total, seen_articles, seen_keys):
    reject_photo_notice(body)
    parser = PhotoListParser(board_only=True)
    parser.feed(body)
    parser.close()
    if parser.boards != 1 or parser.depth or parser.current is not None or not parser.items:
        raise PhotoResponseError(f"사진 {page}쪽 목록 구조 오류 또는 점검 화면")
    for fields in parser.identities:
        check_photo_identity(fields, params)
    info = re.findall(r"\bpageInfo\s*=\s*\{([^{}]*)\}", body)
    if len(info) != 1:
        raise PhotoResponseError("사진 페이지 정보 누락")

    def number(name):
        hits = re.findall(rf"\b{name}\s*:\s*(\d+)\s*(?=,|$)", info[0])
        if len(hits) != 1 or int(hits[0]) < 1:
            raise PhotoResponseError(f"사진 페이지 정보 오류: {name}")
        return int(hits[0])

    total = number("totalPageCount")
    if number("currentPageNo") != page or total < page or expected_total not in (None, total):
        raise PhotoResponseError(f"사진 {page}쪽 누락·반복 또는 전체 쪽수 변경")
    size = number("recordCountPerPage")
    if size != 12 or len(parser.items) > size or (page < total and len(parser.items) != size):
        raise PhotoResponseError(f"사진 {page}쪽 게시글 수 불일치")
    photos, missing = [], []
    for item in parser.items:
        if not item["links"] and not item["sources"] and clean(" ".join(item["text"])).rstrip(".") == "자료가 없습니다":
            if total != 1 or len(parser.items) != 1 or not any(
                f.get("ltcAdminSym") == [params["ltcAdminSym"]] for f in parser.identities
            ):
                raise PhotoResponseError("사진 없음 안내의 기관 또는 페이지 확인 불가")
            return total, [], []
        if len(item["links"]) != 1:
            raise PhotoResponseError(f"사진 {page}쪽 게시글 링크 누락 또는 불일치")
        link, = item["links"]
        if link.split("?", 1)[0] != urljoin(PHOTO_PAGE, "selectBlbdArtiDtl.web"):
            raise PhotoResponseError("공단 사진 게시글 주소 불일치")
        fields = parse_qs(urlsplit(link).query, keep_blank_values=True)
        check_photo_identity(fields, params)
        articles = fields.get("artiId", [])
        if not fields.get("ltcAdminSym") or fields.get("blbdId") != ["2203"] or len(articles) != 1 or not articles[0]:
            raise PhotoResponseError("사진 게시글 식별 정보 누락")
        article = articles[0]
        if article in seen_articles:
            raise PhotoResponseError(f"사진 {page}쪽 게시글 반복")
        seen_articles.add(article)
        if len(item["sources"]) != 1:
            raise PhotoResponseError("사진 썸네일 구조 불명")
        src = urlsplit(item["sources"][0])
        keys = parse_qs(src.query, keep_blank_values=True).get("keyValue", [])
        if not src.path.endswith("/sendFileThumbnailTop.web") or len(keys) != 1:
            raise PhotoResponseError("사진 썸네일 키 형식 불명")
        key = keys[0]
        if not key:
            missing.append({"articleId": article, "detailUrl": link, "page": page})
            continue
        if not re.fullmatch(r"[\w-]+", key, re.ASCII) or key in seen_keys:
            raise PhotoResponseError(f"사진 {page}쪽 키 오류 또는 반복")
        seen_keys.add(key)
        photos.append(photo_record(item, key, link, page, len(photos)+1))
    return total, photos, missing


def check_article(body, item, params):
    reject_photo_notice(body)
    parser = PhotoListParser(board_only=True)
    parser.feed(body)
    for fields in parser.identities:
        check_photo_identity(fields, params)
        if "artiId" in fields and fields["artiId"] != [item["articleId"]]:
            raise PhotoResponseError("사진 상세 게시글 번호 불일치")
    if not any(f.get("artiId") == [item["articleId"]] and f.get("ltcAdminSym") == [params["ltcAdminSym"]]
               for f in parser.identities):
        raise PhotoResponseError("사진 상세 기관·게시글 확인 불가")


def confirm_no_attachment(session, item, params):
    time.sleep(random.uniform(0.15, 0.45))
    response = session.get(item["detailUrl"], timeout=(8, 25))
    response.raise_for_status()
    check_article(response.text, item, params)
    cells = re.findall(r"<th\b[^>]*>\s*첨부\s*</th>\s*<td\b[^>]*>(.*?)</td>", response.text, re.S | re.I)
    if len(cells) != 1 or html.unescape(cells[0]).strip():
        raise PhotoResponseError("썸네일 없는 게시글의 첨부 상태 확인 불가")
# /** SOFTM-PHOTO-GUARD END */


# /** SOFTM-PHOTO-FULL-TITLE START 날짜:20260904 : 공단 목록에서 이미 잘린 제목은 사진 게시글의 원래 제목으로 보완 */
class PhotoTitleParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.depth = 0
        self.parts: list[str] = []

    def handle_starttag(self, tag, attrs):
        if self.depth:
            if tag == "br":
                self.parts.append(" ")
            if tag not in {"br", "img", "hr", "input", "meta", "link"}:
                self.depth += 1
        elif tag == "span" and "tbl_tit" in (dict(attrs).get("class") or "").split():
            self.depth = 1

    def handle_endtag(self, tag):
        if self.depth and tag not in {"br", "img", "hr", "input", "meta", "link"}:
            self.depth -= 1

    def handle_data(self, value):
        if self.depth:
            self.parts.append(value)


def needs_photo_title(photo):
    return photo.get("titleSource") != "detail" and bool(re.search(r"(?:\.{3}|…)\s*$", photo.get("title") or photo.get("alt") or ""))


def fill_photo_title(session, photo):
    if not needs_photo_title(photo):
        return
    response = session.get(photo["detailUrl"], timeout=(8, 25))
    response.raise_for_status()
    # /** SOFTM-PHOTO-GUARD START 날짜:20270101 : 줄임 제목을 복구할 때도 다른 기관·게시글 응답 차단 */
    fields = parse_qs(urlsplit(photo["detailUrl"]).query)
    if fields.get("artiId") and fields.get("ltcAdminSym"):
        params = {k: fields[k][0] for k in ("ltcAdminSym", "adminPttnCd") if k in fields}
        check_article(response.text, {"articleId": fields["artiId"][0]}, params)
    # /** SOFTM-PHOTO-GUARD END */
    parser = PhotoTitleParser()
    parser.feed(response.text)
    title = clean("".join(parser.parts))
    if not title:
        raise ValueError("사진 게시글의 전체 제목을 찾지 못했습니다.")
    photo.update(title=title, alt=title, titleSource="detail")
    photo.pop("titleStatus", None)
# /** SOFTM-PHOTO-FULL-TITLE END */


def collect_photos(institution: dict[str, Any], service_code: str, max_photos: int, mode: str, *, client=None, resolve_titles=True) -> dict[str, Any]:
    params = {"ltcAdminSym": institution["id"], "adminPttnCd": service_code, "aTab": "18"}
    session = client or requests.Session()
    # /** SOFTM-PHOTO-PACE START 날짜:20270102 : 병렬 조회에서 주입받은 공용 클라이언트의 헤더를 덮어쓰지 않는다 */
    if client is None:
        session.headers.update({"User-Agent": "NationwideCareStaticCollector/1.0", "Accept-Language": "ko-KR,ko;q=0.9"})
    # /** SOFTM-PHOTO-PACE END */
    # /** SOFTM-PHOTO-GUARD START 날짜:20270101 : 모든 페이지 검증 후에만 교체 가능한 문서를 반환 */
    limit = max(0, int(max_photos or 0))
    photos, missing = [], []
    articles, keys = set(), set()
    page, total = 1, None
    while True:
        if page == 1:
            response = session.get(PHOTO_PAGE, params=params, timeout=(8, 25))
        else:
            time.sleep(random.uniform(0.15, 0.45))
            response = session.post(PHOTO_PAGE, data={
                **params, "blbdId": "2203", "rcdCnt": "12", "artiCtgryVl": "", "pgmId": "npra201t18s",
                "pageInfo.pageSize": "10", "pageInfo.recordCountPerPage": "12", "pageInfo.currentPageNo": str(page),
            }, timeout=(8, 25))
        response.raise_for_status()
        total, records, blank = photo_page(response.text, params, page, total, articles, keys)
        photos.extend(records)
        missing.extend(blank)
        if page == total or (limit and len(photos) >= limit):
            break
        page += 1
    for item in missing:
        confirm_no_attachment(session, item, params)
    if limit:
        photos = photos[:limit]
    # /** SOFTM-PHOTO-GUARD END */

    # /** SOFTM-PHOTO-FULL-TITLE START 날짜:20260904 : 이후 사진 수집에서도 줄임표가 포함된 목록 제목을 그대로 저장하지 않도록 보완 */
    for photo in photos if resolve_titles else []:
        try:
            fill_photo_title(session, photo)
        except PhotoResponseError:  # SOFTM-PHOTO-GUARD 날짜:20270101 : 오류 안내는 단순 제목 미확인과 분리
            raise
        except ValueError:
            photo["titleStatus"] = "unavailable"
    # /** SOFTM-PHOTO-FULL-TITLE END */
    checked_at = now_iso()
    # /** SOFTM-PHOTO-GUARD START 날짜:20270101 : 빈 목록과 첨부 없는 게시글을 구분하고 제한 수집은 완료로 승격하지 않음 */
    return {"schemaVersion": SCHEMA_VERSION, "institutionId": institution["id"], "id": institution["id"],
            "institutionTypeCode": service_code, "serviceCode": service_code, "checkedAt": checked_at,
            "collectedAt": checked_at, "mode": mode, "categoryContext": "전체",
            "collectionComplete": not limit and page == total, "collectionLimit": limit or None,
            "sourcePageCount": total, "collectedPageCount": page,
            "explicitEmpty": not articles, "articleCount": len(articles), "articlesWithoutAttachment": missing,
            "photos": photos, "count": len(photos), "source": "longtermcare.or.kr public photo page"}


def validate_photo_replacement(path, document, key):
    if document.get("id") != key or document.get("count") != len(document.get("photos", [])):
        raise PhotoResponseError("사진 기관기호 또는 건수 불일치")
    if not document.get("collectionComplete") and (path.exists() or not document.get("collectionLimit")):
        raise PhotoResponseError("기존 사진 보존: 제한 또는 미완료 수집")


    # SOFTM-PHOTO-ORIGINAL 날짜:20270101 : 재수집 시 같은 게시글에서 검증한 원본과 급여 확인 기록 보존
    if path.exists():
        from original_photos import retain_verified
        retain_verified(load_json(path, {}), document)


def photo_failures_by_id(root):
    previous = load_json(root / "failures" / "photos.json", {"items": []})
    return {item["id"]: item for item in previous["items"]}
# /** SOFTM-PHOTO-GUARD END */


def select_institutions(args: argparse.Namespace, catalog: list[dict[str, Any]], changed_ids: set[str]) -> list[dict[str, Any]]:
    indexed = {item["id"]: item for item in catalog}
    if args.mode in {"institution", "fixture"}:
        ids = [digits(value) for value in args.institution]
    elif args.mode == "incremental":
        ids = sorted(changed_ids)
    elif args.mode == "retry":
        detail_failures = load_json(DATA_ROOT / "failures" / "details.json", {"items": []})
        photo_failures = load_json(DATA_ROOT / "failures" / "photos.json", {"items": []})
        ids = [digits(item.get("id")) for item in detail_failures.get("items", []) + photo_failures.get("items", [])]
    else:
        ids = [item["id"] for item in catalog if int(hashlib.sha256(item["id"].encode()).hexdigest(), 16) % args.shard_count == args.shard_index]
    selected = [indexed[institution_id] for institution_id in dict.fromkeys(ids) if institution_id in indexed]
    return selected[:args.limit_institutions] if args.limit_institutions else selected


def preferred_service(institution: dict[str, Any], requested_type: str) -> str:
    codes = [service["code"] for service in institution.get("services", [])]
    return requested_type if requested_type and requested_type in codes else (codes[0] if codes else requested_type)


def resume_shard(args: argparse.Namespace, targets: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], dict[str, Any], Path | None]:
    if args.mode not in {"rotation", "full"}:
        return targets, {}, None
    path = DATA_ROOT / "checkpoints" / f"{args.mode}-{args.shard_index:02d}.json"
    state = {} if args.force else load_json(path, {})
    compatible = state.get("mode") == args.mode and state.get("shard") == {"index": args.shard_index, "count": args.shard_count} and state.get("detailProfile") == DETAIL_PROFILE # SOFTM-NHIS-OFFICIAL-PAGE 날짜:20260903 : 예전 상세 규격 완료 체크포인트가 새 화면 수집을 건너뛰지 않도록 구분
    if not compatible:
        state = {}
    elif state.get("completed"):
        if args.mode == "full":
            return [], state, path
        state = {}
    last_id = state.get("lastId", "")
    if last_id:
        target_ids = [item["id"] for item in targets]
        if last_id in target_ids:
            targets = targets[target_ids.index(last_id) + 1:]
    state.setdefault("cycleId", datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ"))
    return targets, state, path


def save_checkpoint(path: Path | None, args: argparse.Namespace, state: dict[str, Any], processed: int, last_id: str, api_calls: int, completed: bool) -> None:
    if path is None:
        return
    write_json(path, {
        "schemaVersion": SCHEMA_VERSION, "updatedAt": now_iso(), "cycleId": state.get("cycleId"), "mode": args.mode,
        "detailProfile": DETAIL_PROFILE, # SOFTM-NHIS-OFFICIAL-PAGE 날짜:20260903 : 상세 수집 규격 변경 시 샤드를 안전하게 새로 시작
        "scope": sorted(item.strip() for item in args.scope.split(",") if item.strip()),
        "shard": {"index": args.shard_index, "count": args.shard_count}, "processed": int(state.get("processed", 0)) + processed,
        "lastId": last_id, "apiCalls": int(state.get("apiCalls", 0)) + api_calls, "completed": completed,
    })


# Incremental publication keeps the last validated catalog/detail pair until a
# candidate is ready. The queue and staging files are outside the public detail
# glob, so an API cap or incomplete institution cannot invalidate good records.
def region_pair(region: str, address: str = "") -> tuple[str, str] | None:
    from build_nationwide_care_services import PROVINCE_NAMES, split_region
    province, city = split_region(clean(region), clean(address))
    if province not in set(PROVINCE_NAMES.values()) or not re.fullmatch(r"[가-힣]+(?:시|군|구)(?: [가-힣]+구)?", city):
        return None
    return province, city


def region_code_key(codes: dict[str, Any]) -> tuple[str, str] | None:
    province, city = clean(codes.get("province")), clean(codes.get("city"))
    return (province, city) if province and city else None


def known_regions(rows: list[dict[str, Any]]) -> dict[tuple[str, str], tuple[str, str]]:
    matches: dict[tuple[str, str], set[tuple[str, str]]] = defaultdict(set)
    for row in rows:
        key = region_code_key(row.get("regionCodes") or {})
        pair = region_pair(row.get("region", ""), row.get("address", ""))
        if key and pair:
            matches[key].add(pair)
    return {key: next(iter(values)) for key, values in matches.items() if len(values) == 1}


def preserve_candidate_metadata(candidate: dict[str, Any], previous: dict[str, Any]) -> dict[str, Any]:
    """Missing live-search fields are not evidence that known metadata vanished."""
    candidate = dict(candidate)
    old_codes, new_codes = previous.get("regionCodes") or {}, candidate.get("regionCodes") or {}
    conflict = any(clean(old_codes.get(key)) and clean(new_codes.get(key)) and clean(old_codes[key]) != clean(new_codes[key]) for key in ("province", "city"))
    if not conflict:
        for key in ("region", "address", "postalCode", "phone"):
            if not clean(candidate.get(key)):
                candidate[key] = previous.get(key, "")
        candidate["regionCodes"] = {**old_codes, **{k: v for k, v in new_codes.items() if clean(v)}}
    if not clean(candidate.get("name")):
        candidate["name"] = previous.get("name", "")
    return candidate


def resolve_candidate(candidate: dict[str, Any], document: dict[str, Any], regions: dict) -> dict[str, Any] | None:
    """Only official institution identity/address or an unambiguous code pair may fill a gap."""
    candidate = dict(candidate)
    basic = document.get("basic") or {}
    codes = {**(candidate.get("regionCodes") or {}), **{k: v for k, v in (basic.get("regionCodes") or {}).items() if clean(v)}}
    name = clean(basic.get("name")) or clean(candidate.get("name"))
    address = clean(candidate.get("address"))
    official_addresses, official_names = set(), set()
    for detail in document.get("serviceDetails", {}).values():
        page = detail.get("officialPage") or {}
        if page.get("institutionId") != candidate["id"]:
            continue
        fields = page.get("tabs", {}).get("11", {}).get("fields", {})
        identity = clean(fields.get("장기요양기관"))
        match = re.fullmatch(r"(.+?)\s*\(\s*" + re.escape(candidate["id"]) + r"\s*\)", identity)
        if match:
            official_names.add(clean(match.group(1)))
            value = clean(fields.get("주소"))
            if region_pair("", value):
                official_addresses.add(value)
    # Different services must not silently resolve to conflicting institutions/regions.
    pairs = {region_pair("", value) for value in official_addresses}
    if len(official_names) > 1 or len(pairs) > 1:
        return None
    if official_names:
        name = next(iter(official_names))
    if official_addresses:
        address = sorted(official_addresses)[0]
    pair = next(iter(pairs)) if pairs else (region_pair(candidate.get("region", "")) or region_pair("", address))
    code_pair = regions.get(region_code_key(codes))
    if not pair:
        pair = code_pair
    if not name or not pair:
        return None
    candidate.update(name=name, region=" ".join(pair), address=address, regionCodes=codes)
    candidate["contentHash"] = catalog_hash(candidate)
    return candidate


def service_ready(document: dict[str, Any], code: str) -> bool:
    detail = document.get("serviceDetails", {}).get(code, {})
    return bool(detail) and not detail.get("failures") and set(DETAIL_OPERATIONS).issubset(detail.get("sections", {})) and set(map(str, OFFICIAL_DETAIL_TABS)).issubset(detail.get("officialPage", {}).get("tabs", {}))


def queue_fingerprint(candidate: dict[str, Any]) -> str:
    return hashlib.sha256(json_bytes({k: v for k, v in candidate.items() if k != "contentHash"})).hexdigest()


def run_incremental(args, scopes, client, old_document, evaluations_document, generated_at):
    """Checkpoint changed/unvisited candidates; publish only validated pairs."""
    published = {row["id"]: row for row in old_document.get("institutions", [])}
    if not published:
        raise RuntimeError("증분 수집에는 검증된 기존 카탈로그가 필요합니다.")
    queue_path = DATA_ROOT / "checkpoints" / "incremental-pending.json"
    saved = load_json(queue_path, {"schemaVersion": 1, "items": {}})
    if saved.get("schemaVersion") != 1 or not isinstance(saved.get("items"), dict):
        raise RuntimeError("증분 대기열 스키마 오류")
    # load_json is lenient for legacy data; a corrupt durable checkpoint must fail closed.
    if queue_path.exists():
        saved = json.loads(queue_path.read_text(encoding="utf-8"))
        if saved.get("schemaVersion") != 1 or not isinstance(saved.get("items"), dict):
            raise RuntimeError("증분 대기열 스키마 오류")
    pending = saved["items"]
    for key, entry in pending.items():
        if not re.fullmatch(r"\d{11}", key) or not isinstance(entry, dict) or entry.get("candidate", {}).get("id") != key or not set(entry.get("needs", [])).issubset({"details", "photos"}) or not entry.get("needs"):
            raise RuntimeError("증분 대기열 기관기호 또는 범위 오류")
    failures = []
    catalog_status = "not_requested"
    budget_exhausted = False
    live_seen = set()

    def safe_message(error):
        value = str(error)
        if client.service_key:
            value = value.replace(client.service_key, "[redacted]")
        return re.sub(r"(?i)(serviceKey=)[^&\s]+", r"\1[redacted]", value)[:300]

    def save_queue():
        write_json(queue_path, {"schemaVersion": 1, "updatedAt": generated_at, "items": pending})

    def enqueue(candidate, needs):
        key = candidate["id"]
        if not re.fullmatch(r"\d{11}", key):
            raise RuntimeError("증분 후보 기관기호 오류")
        previous = pending.get(key)
        fingerprint = queue_fingerprint(candidate)
        if previous and previous.get("fingerprint") == fingerprint:
            # Do not requeue a completed detail merely because a photo remains.
            return
        pending[key] = {"candidate": candidate, "fingerprint": fingerprint,
                        "needs": sorted(set(needs)), "doneServices": [],
                        "attempts": (previous or {}).get("attempts", 0), "lastAttemptAt": (previous or {}).get("lastAttemptAt", "")}

    if "catalog" in scopes and args.mode == "incremental":
        try:
            candidates = build_xlsx_catalog()
            if client.service_key:
                candidates, live_seen = merge_live_catalog(client, candidates)
            catalog_status = "complete"
            for row in candidates:
                key = row["id"]
                prior = published.get(key) or pending.get(key, {}).get("candidate", {})
                candidate = preserve_candidate_metadata(row, prior)
                if key not in published or incremental_catalog_hash(candidate) != incremental_catalog_hash(published[key]):
                    enqueue(candidate, {"details", "photos"})
        except ApiBudgetExceeded as error:
            # No incomplete national listing is promoted, even if some pages succeeded.
            catalog_status, budget_exhausted = "budget_exhausted", True
            failures.append({"id": "", "scope": "catalog", "message": safe_message(error)})
        except (RuntimeError, requests.RequestException) as error:
            catalog_status = "failed"
            failures.append({"id": "", "scope": "catalog", "message": safe_message(error)})

    # Existing failure lists still work with explicit retry, without deleting other failures.
    legacy = {scope: load_json(DATA_ROOT / "failures" / f"{scope}.json", {"items": []}).get("items", []) for scope in ("details", "photos")}
    if args.mode == "retry":
        for scope in ("details", "photos"):
            if scope not in scopes:
                continue
            for failure in legacy[scope]:
                key = digits(failure.get("id"))
                if key in published:
                    if key not in pending:
                        enqueue(published[key], {scope})
                    elif scope not in pending[key]["needs"]:
                        pending[key]["needs"].append(scope)
    save_queue()

    targets = sorted(pending, key=lambda key: (pending[key].get("attempts", 0), pending[key].get("lastAttemptAt", ""), key))
    if args.limit_institutions:
        targets = targets[:args.limit_institutions]
    regions = known_regions(list(published.values()))
    processed = detail_success = photo_success = detail_updated = photo_updated = unchanged = 0
    resolved = {"details": set(), "photos": set()}
    for key in targets:
        if budget_exhausted:
            break
        entry = pending[key]
        needs = set(entry["needs"])
        if not (needs & scopes):
            continue
        candidate = entry["candidate"]
        codes = sorted({s["code"] for s in candidate.get("services", []) if s.get("code")})
        entry["attempts"] += 1
        entry["lastAttemptAt"] = generated_at
        processed += 1
        if "details" in needs and "details" in scopes:
            path = DATA_ROOT / "details" / key[:2] / f"{key}.json.gz"
            stage = DATA_ROOT / "checkpoints" / "incremental-details" / key[:2] / f"{key}.json.gz"
            done = set(entry.get("doneServices", []))
            document = load_json(stage, {}) if done else load_json(path, {})
            if document.get("id") != key:
                document, done = {}, set()
            done = {code for code in done if service_ready(document, code)}
            try:
                if not codes:
                    raise RuntimeError("급여종류 코드 없음")
                for code in codes:
                    if code in done:
                        continue
                    detail = fetch_detail(client, candidate, code)
                    document = merge_detail_document(document, candidate, detail, evaluations_document.get("institutions", {}))
                    if service_ready(document, code):
                        done.add(code)
                    write_gzip_json(stage, document)
                    entry["doneServices"] = sorted(done)
                    save_queue()
                if not set(codes).issubset(done):
                    raise RuntimeError("공단 상세 일부 미완료")
                ready = resolve_candidate(candidate, document, regions)
                if not ready:
                    # Retry original detail on later attempts; do not indefinitely reuse an unresolved snapshot.
                    entry["doneServices"] = []
                    raise RuntimeError("기관명 또는 행정구역 확인 필요")
                document["serviceDetails"] = {code: document["serviceDetails"][code] for code in codes}
                document["name"] = ready["name"]
                document["basic"] = {**document.get("basic", {}), **{k: ready[k] for k in ("name", "region", "address", "regionCodes")}}
                document["services"] = ready["services"]
                write_gzip_json(path, document)
                published[key] = ready
                entry["candidate"] = ready
                entry["fingerprint"] = queue_fingerprint(ready)
                entry["doneServices"] = []
                needs.remove("details")
                stage.unlink(missing_ok=True)
                detail_success += 1
                detail_updated += 1
                resolved["details"].add(key)
                entry.pop("lastError", None)
            except ApiBudgetExceeded as error:
                budget_exhausted = True
                entry["lastError"] = safe_message(error)
                failures.append({"id": key, "scope": "details", "message": entry["lastError"]})
            except Exception as error:
                entry["lastError"] = safe_message(error)
                failures.append({"id": key, "scope": "details", "message": entry["lastError"]})
        # Photos for an unpublished or unresolved candidate are deferred; successful
        # photos already removed from the queue are never repeated by a detail retry.
        if not budget_exhausted and "details" not in needs and "photos" in needs and "photos" in scopes and key in published:
            try:
                code = preferred_service(published[key], args.type.upper())
                if not code:
                    raise RuntimeError("급여종류 코드 없음")
                raw_limit = os.getenv("NHIS_MAX_PHOTOS_PER_INSTITUTION", "all").strip().lower()
                limit = 0 if raw_limit in {"", "0", "all", "unlimited"} else max(1, int(raw_limit))
                photo = collect_photos(published[key], code, limit, os.getenv("NHIS_PHOTO_MODE", "remote").strip().lower())
                if photo.get("id") != key or (not limit and not photo.get("collectionComplete")):
                    raise RuntimeError("사진 수집 미완료")
                path = DATA_ROOT / "photos" / key[:2] / f"{key}.json"
                validate_photo_replacement(path, photo, key)  # SOFTM-PHOTO-GUARD 날짜:20270101 : 증분 갱신에도 동일한 정상본 보존 기준 적용
                write_json(path, photo)
                needs.remove("photos")
                photo_success += 1
                photo_updated += 1
                resolved["photos"].add(key)
                entry.pop("lastError", None)
            except Exception as error:
                entry["lastError"] = safe_message(error)
                failures.append({"id": key, "scope": "photos", "message": entry["lastError"]})
        entry["needs"] = sorted(needs)
        if not needs:
            del pending[key]
        save_queue()

    catalog = sorted(published.values(), key=lambda row: row["id"])
    if catalog != old_document.get("institutions", []):
        write_json(DATA_ROOT / "catalog.json", {**old_document, "generatedAt": generated_at, "count": len(catalog), "institutions": catalog})
        changes, _ = catalog_changes(old_document["institutions"], catalog, live_seen)
        # A live-search absence is not confirmation of closure.
        changes["removed"] = []
        write_json(DATA_ROOT / "changes.json", {"schemaVersion": SCHEMA_VERSION, "generatedAt": generated_at, **changes})
    for scope in ("details", "photos"):
        if scope in scopes:
            remaining = [item for item in legacy[scope] if digits(item.get("id")) not in resolved[scope]]
            current = [item for item in failures if item["scope"] == scope]
            replaced = {item["id"] for item in current}
            write_json(DATA_ROOT / "failures" / f"{scope}.json", {"schemaVersion": SCHEMA_VERSION, "generatedAt": generated_at,
                       "items": [item for item in remaining if item.get("id") not in replaced] + current})
    save_queue()
    stats = {"mode": args.mode, "scope": sorted(scopes), "targets": len(targets), "processed": processed,
             "detailSuccess": detail_success, "photoSuccess": photo_success, "updated": detail_updated + photo_updated,
             "unchanged": unchanged, "failures": len(failures), "apiCalls": client.calls, "shardIndex": args.shard_index,
             "shardCount": args.shard_count, "pendingCount": len(pending), "catalogRefreshStatus": catalog_status,
             "budgetExhausted": budget_exhausted}
    if catalog_status in {"failed", "budget_exhausted"}:
        stats["catalogRefreshError"] = next((item["message"] for item in failures if item["scope"] == "catalog"), "")
    return catalog, stats, failures


def finalize_manifest(args, catalog, generated_at, checkpoint_state, stats):
    manifest = load_json(DATA_ROOT / "manifest.json", {})
    completed_shards = []
    for checkpoint_file in ((DATA_ROOT / "checkpoints").glob(f"{args.mode}-*.json") if (DATA_ROOT / "checkpoints").exists() else []):
        checkpoint = load_json(checkpoint_file, {})
        if checkpoint.get("completed") and checkpoint.get("shard", {}).get("count") == args.shard_count:
            completed_shards.append(checkpoint["shard"]["index"])
    detail_ids = sorted(path.name.removesuffix(".json.gz") for path in (DATA_ROOT / "details").glob("*/*.json.gz")) if (DATA_ROOT / "details").exists() else []  # SOFTM-NHIS-GZIP 날짜:20260903 : 매니페스트가 실제 압축 상세 파일을 기준으로 기관기호를 기록
    photo_ids = sorted(path.stem for path in (DATA_ROOT / "photos").glob("*/*.json")) if (DATA_ROOT / "photos").exists() else []
    manifest.update({
        "schemaVersion": SCHEMA_VERSION, "detailProfile": DETAIL_PROFILE, "cycleId": checkpoint_state.get("cycleId") or datetime.now(timezone.utc).strftime("%Y%m"), "mode": args.mode, "generatedAt": generated_at, "updatedAt": generated_at, "catalogCount": len(catalog), # SOFTM-NHIS-OFFICIAL-PAGE 날짜:20260903 : 배포 데이터가 공단 화면 보완 규격인지 확인 가능하게 기록
        "detailCount": len(detail_ids), "detailIds": detail_ids,
        "photoManifestCount": len(photo_ids), "photoIds": photo_ids,
        "evaluationCount": load_json(DATA_ROOT / "evaluations.json", {}).get("count", 0),
        "completedShards": sorted(set(completed_shards)),
        "lastRun": stats,
        "updatedCount": stats["updated"], "unchangedCount": stats["unchanged"], "failureCount": stats["failures"],
        "sources": {
            "catalogApi": "https://www.data.go.kr/data/15059029/openapi.do", "detailApi": "https://www.data.go.kr/data/15058856/openapi.do",
            "facilityFile": "https://www.data.go.kr/data/15124763/fileData.do", "evaluationFile": "https://www.data.go.kr/data/15104801/fileData.do",
            "evaluationFollowupFile": "https://www.data.go.kr/data/15168158/fileData.do", # SOFTM-EVALUATION-SOURCES 날짜:20261205 : 수시평가의 별도 공식 출처 기록
            "officialDetailPage": PHOTO_PAGE, # SOFTM-NHIS-OFFICIAL-PAGE 날짜:20260903 : 기본·근속·CCTV 화면 항목의 실제 수집 출처
        },
    })
    write_json(DATA_ROOT / "manifest.json", manifest)
    print(json.dumps(manifest["lastRun"], ensure_ascii=False, indent=2))


def main() -> int:
    load_local_env()
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mode", choices=("incremental", "institution", "rotation", "full", "retry", "fixture"), default="incremental")
    parser.add_argument("--scope", default="all", help="catalog,details,photos,evaluations,all 중 쉼표 구분")
    parser.add_argument("--institution", action="append", default=[])
    parser.add_argument("--type", default="")
    parser.add_argument("--shard-count", type=int, default=14)
    parser.add_argument("--shard-index", type=int, default=0)
    parser.add_argument("--max-calls", type=int, default=MAX_DAILY_CALLS)
    parser.add_argument("--limit-institutions", type=int, default=0)
    parser.add_argument("--force", action="store_true")
    parser.add_argument("--refresh-source-files", action="store_true", help="공공데이터포털의 최신 시설현황·평가 원문을 먼저 확인")
    args = parser.parse_args()
    if args.shard_count < 1 or not 0 <= args.shard_index < args.shard_count:
        parser.error("shard index/count를 확인해 주세요.")
    scopes = {item.strip() for item in args.scope.split(",") if item.strip()}
    if "all" in scopes:
        scopes = {"catalog", "details", "photos", "evaluations"}
    invalid_scopes = scopes - {"catalog", "details", "photos", "evaluations"}
    if invalid_scopes:
        parser.error(f"지원하지 않는 scope: {', '.join(sorted(invalid_scopes))}")
    if args.mode == "fixture" and not args.institution:
        parser.error("fixture 모드는 --institution으로 검증 기관을 지정해야 합니다.") # SOFTM-NHIS-FIXTURE-SCOPE 날짜:20260902 : fixture가 샤드 전체에 빈 문서를 생성하지 않도록 범위를 제한

    if args.refresh_source_files:
        for source in FILE_SOURCES.values():
            path = refresh_source_file(source)
            print(f"공식 원문 확인: {path.name}")

    service_key = "" if args.mode == "fixture" else os.getenv("DATA_GO_KR_SERVICE_KEY", "").strip() # SOFTM-NHIS-FIXTURE 날짜:20260902 : 로컬 키가 있어도 fixture 모드는 네트워크를 호출하지 않음
    fixture_dir = FIXTURE_ROOT if args.mode == "fixture" or not service_key else None
    client = DataGoClient(service_key, min(MAX_DAILY_CALLS, args.max_calls), fixture_dir)
    old_document = load_json(DATA_ROOT / "catalog.json", {"institutions": []})
    old_catalog = old_document.get("institutions", [])
    if args.mode in {"incremental", "retry"}:
        generated_at = now_iso()
        evaluations_document = load_json(DATA_ROOT / "evaluations.json", {"institutions": {}})
        if evaluations_document.get("sourceFiles") and "evaluations" not in scopes:
            include_archived_round(evaluations_document)
        if "evaluations" in scopes:
            evaluations_document = build_evaluation_document(evaluation_source_paths(), generated_at)
            write_json(DATA_ROOT / "evaluations.json", evaluations_document)
            write_evaluation_history_shards(evaluations_document["institutions"], DATA_ROOT / "evaluation-history", generated_at)
        catalog, stats, failures = run_incremental(args, scopes, client, old_document, evaluations_document, generated_at)
        finalize_manifest(args, catalog, generated_at, {}, stats)
        # Controlled incomplete records are retained in the durable queue. The
        # strict build/check still must succeed before a production commit.
        return 0
    # /** SOFTM-NHIS-DETAIL-TARGET START 날짜:20260903 : 기관목록 수집 뒤 상세 수집이 같은 최종 기관목록 전체를 대상으로 이어지도록 보장 */
    catalog = build_xlsx_catalog() if "catalog" in scopes else old_catalog
    if not catalog:
        catalog = build_xlsx_catalog()
    # /** SOFTM-NHIS-DETAIL-TARGET END */
    live_seen: set[str] = set()
    if "catalog" in scopes and service_key and args.mode in {"incremental", "full"}:
        catalog, live_seen = merge_live_catalog(client, catalog)
    changes, changed_ids = catalog_changes(old_catalog, catalog, live_seen)
    generated_at = now_iso()
    for item in catalog:
        item["contentHash"] = catalog_hash(item)
    if "catalog" in scopes:
        write_json(DATA_ROOT / "catalog.json", {"schemaVersion": SCHEMA_VERSION, "generatedAt": generated_at, "source": ["data.go.kr:15059029", "data.go.kr:15124763"], "count": len(catalog), "institutions": catalog})
        write_json(DATA_ROOT / "changes.json", {"schemaVersion": SCHEMA_VERSION, "generatedAt": generated_at, **changes})
    evaluations_document = load_json(DATA_ROOT / "evaluations.json", {"institutions": {}})
    if evaluations_document.get("sourceFiles") and "evaluations" not in scopes:
        include_archived_round(evaluations_document)
    if "evaluations" in scopes:
        # /** SOFTM-EVALUATION-HISTORY START 날짜:20261205 : 기관 수와 평가 이력 수·연도별 수를 분리해 원본 전체 반영 여부를 검증 가능하게 기록 */
        evaluations_document = build_evaluation_document(evaluation_source_paths(), generated_at)
        # /** SOFTM-EVALUATION-HISTORY END */
        write_json(DATA_ROOT / "evaluations.json", evaluations_document)
        write_evaluation_history_shards(evaluations_document["institutions"], DATA_ROOT / "evaluation-history", generated_at)  # SOFTM-EVALUATION-HISTORY 날짜:20261205 : 단일 기관 화면이 전국 평가 파일 전체를 내려받지 않도록 앞 두 자리별 압축 묶음 생성
    evaluations = evaluations_document.get("institutions", {})

    targets = select_institutions(args, catalog, changed_ids)
    targets, checkpoint_state, checkpoint_path = resume_shard(args, targets)
    failures: list[dict[str, str]] = []
    detail_success = photo_success = 0
    detail_updated = photo_updated = unchanged_count = processed_count = 0
    photo_retries = photo_failures_by_id(DATA_ROOT) if "photos" in scopes else {}  # SOFTM-PHOTO-RETRY 날짜:20270101 : 다른 샤드의 미해결 건 보존
    last_processed_id = checkpoint_state.get("lastId", "")
    budget_exhausted = False
    for index, institution in enumerate(targets, 1):
        service_code = preferred_service(institution, args.type.upper())
        if not service_code:
            failures.append({"id": institution["id"], "scope": "details", "message": "급여종류 코드 없음"})
            processed_count += 1
            last_processed_id = institution["id"]
            continue
        shard = institution["id"][:2]
        if "details" in scopes:
            path = DATA_ROOT / "details" / shard / f"{institution['id']}.json.gz"
            legacy_path = path.with_suffix("")
            existing = load_json(path, {}) if path.exists() else load_json(legacy_path, {})  # SOFTM-NHIS-GZIP 날짜:20260903 : 압축 전환 중에도 기존 JSON 체크포인트 결과를 이어받기 위한 호환 읽기
            requested_codes = [args.type.upper()] if args.type and args.type.upper() in [service["code"] for service in institution.get("services", [])] else [service["code"] for service in institution.get("services", [])]
            # /** SOFTM-NHIS-OFFICIAL-PAGE START 날짜:20260903 : 화면 탭 보완 전의 기존 상세 JSON은 완료로 오인하지 않고 순차 갱신 */
            complete = bool(requested_codes) and existing.get("id") == institution["id"] and all(
                code in existing.get("serviceDetails", {})
                and not existing["serviceDetails"][code].get("failures")
                and set(DETAIL_OPERATIONS).issubset(existing["serviceDetails"][code].get("sections", {}))
                and (args.mode == "fixture" or set(map(str, OFFICIAL_DETAIL_TABS)).issubset(existing["serviceDetails"][code].get("officialPage", {}).get("tabs", {})))
                for code in requested_codes
            )
            # /** SOFTM-NHIS-OFFICIAL-PAGE END */
            if complete and not args.force and args.mode not in {"rotation", "full"} and institution["id"] not in changed_ids:
                detail_success += 1
                unchanged_count += 1
            else:
                try:
                    document = existing
                    for code in requested_codes or [service_code]:
                        detail = fetch_detail(client, institution, code, include_official_page=args.mode != "fixture") # SOFTM-NHIS-OFFICIAL-PAGE 날짜:20260903 : fixture는 외부 화면을 호출하지 않고 실제 수집만 보완
                        document = merge_detail_document(document, institution, detail, evaluations)
                        for item in detail.get("failures", []):
                            failures.append({"id": institution["id"], "scope": "details", "serviceCode": code, "section": item.get("section", ""), "message": item.get("message", "")})
                    write_gzip_json(path, document)  # SOFTM-NHIS-GZIP 날짜:20260903 : 상세 생성 단계부터 압축해 비압축 파일이 다시 누적되지 않도록 저장
                    detail_success += 1
                    detail_updated += 1
                except ApiBudgetExceeded as error:
                    failures.append({"id": institution["id"], "scope": "details", "message": str(error)})
                    budget_exhausted = True
                    break
                except Exception as error:
                    failures.append({"id": institution["id"], "scope": "details", "message": str(error)[:300]})
        if "photos" in scopes:
            path = DATA_ROOT / "photos" / shard / f"{institution['id']}.json"
            # /** SOFTM-PHOTO-RETRY START 날짜:20270101 : 기존 파일이 있어도 미해결 건은 갱신 */
            can_skip = (path.exists() and not args.force and args.mode not in {"rotation", "full"}
                        and institution["id"] not in changed_ids and institution["id"] not in photo_retries)
            # /** SOFTM-PHOTO-RETRY END */
            if can_skip:
                photo_success += 1
                unchanged_count += 1
            else:
                try:
                    # SOFTM-NHIS-ALL-PHOTOS 날짜:20261205 : all·0은 공단 등록사진 전체 페이지 수집
                    raw_photo_limit = os.getenv("NHIS_MAX_PHOTOS_PER_INSTITUTION", "all").strip().lower()
                    max_photos = 0 if raw_photo_limit in {"", "0", "all", "unlimited"} else max(1, int(raw_photo_limit))
                    photo_mode = os.getenv("NHIS_PHOTO_MODE", "remote").strip().lower()
                    # /** SOFTM-PHOTO-RETRY START 날짜:20270101 : 실제 저장에 성공한 기관만 재시도 해제 */
                    photo = collect_photos(institution, service_code, max_photos, photo_mode)
                    validate_photo_replacement(path, photo, institution["id"])
                    write_json(path, photo)
                    photo_retries.pop(institution["id"], None)
                    # /** SOFTM-PHOTO-RETRY END */
                    photo_success += 1
                    photo_updated += 1
                    time.sleep(random.uniform(0.15, 0.45))
                except Exception as error:
                    failures.append({"id": institution["id"], "scope": "photos", "message": str(error)[:300]})
        processed_count += 1
        last_processed_id = institution["id"]
        if index % 25 == 0:
            save_checkpoint(checkpoint_path, args, checkpoint_state, processed_count, last_processed_id, client.calls, False)

    shard_completed = not budget_exhausted and processed_count == len(targets)
    save_checkpoint(checkpoint_path, args, checkpoint_state, processed_count, last_processed_id, client.calls, shard_completed)

    detail_failures = [item for item in failures if item["scope"] == "details"]
    photo_retries.update({item["id"]: item for item in failures if item["scope"] == "photos"})  # SOFTM-PHOTO-RETRY 날짜:20270101 : 이번 실패만 병합
    if "details" in scopes:
        write_json(DATA_ROOT / "failures" / "details.json", {"schemaVersion": SCHEMA_VERSION, "generatedAt": generated_at, "items": detail_failures})
    if "photos" in scopes:
        write_json(DATA_ROOT / "failures" / "photos.json", {"schemaVersion": SCHEMA_VERSION, "generatedAt": generated_at, "items": list(photo_retries.values())})  # SOFTM-PHOTO-RETRY 날짜:20270101 : 누적 실패 보존
    stats = {"mode": args.mode, "scope": sorted(scopes), "targets": len(targets), "processed": processed_count, "detailSuccess": detail_success, "photoSuccess": photo_success, "updated": detail_updated + photo_updated, "unchanged": unchanged_count, "failures": len(failures), "apiCalls": client.calls, "shardIndex": args.shard_index, "shardCount": args.shard_count}
    finalize_manifest(args, catalog, generated_at, checkpoint_state, stats)
    # /** SOFTM-PHOTO-RETRY START 날짜:20270101 : 순환 사진이 전부 보류되어도 검증과 재시도 목록 저장 단계까지 진행 */
    if args.mode == "rotation" and failures and all(item["scope"] == "photos" for item in failures):
        print(f"사진 재시도 대기 {len(failures)}건 · 기존 사진 유지", file=sys.stderr)
        return 0
    # /** SOFTM-PHOTO-RETRY END */
    return 1 if failures and not (detail_success or photo_success) else 0


if __name__ == "__main__":
    sys.exit(main())
# /** SOFTM-NHIS-STATIC END */
