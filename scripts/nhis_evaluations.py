"""국민건강보험공단 평가 CSV를 기관별 연도 이력으로 정규화한다."""

# /** SOFTM-EVALUATION-HISTORY START 날짜:20261205 : 수집기 네트워크 의존성과 분리해 공식 평가 원본의 전체 행 보존을 독립 검사 */
from __future__ import annotations

import csv
import gzip
import json
import re
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any


def _clean(value: Any) -> str:
    return " ".join(str(value or "").replace("\u00a0", " ").split())


def _digits(value: Any) -> str:
    return re.sub(r"\D", "", str(value or ""))


def _number(value: Any) -> int | float | None:
    text = _clean(value).replace(",", "")
    if not text:
        return None
    try:
        result = float(text)
        return int(result) if result.is_integer() else result
    except ValueError:
        return None


def read_evaluation_rows(path: Path) -> dict[str, list[dict[str, Any]]]:
    histories: dict[str, list[dict[str, Any]]] = defaultdict(list)
    seen: set[tuple[str, str, str, str]] = set()
    with path.open(encoding="cp949", newline="") as handle:
        for row in csv.DictReader(handle):
            institution_id = _digits(row.get("장기요양기관기호"))
            service = _clean(row.get("급여종류"))
            evaluation = _clean(row.get("평가구분"))
            date = _clean(row.get("평가일자"))
            if not institution_id or not service or not date:
                continue
            identity = (institution_id, service, evaluation, date)
            if identity in seen:
                continue
            seen.add(identity)
            # SOFTM-EVALUATION-HISTORY 날짜:20261205 : 시행일 달력연도를 평가회차로 오인하지 않고 공단 평가구분에서만 연도를 읽음
            year_match = re.search(r"20\d{2}", evaluation)
            year = int(year_match.group()) if year_match else None
            evaluation_type = "followup" if "수시" in evaluation else "regular" if "정기" in evaluation else "unknown"
            histories[institution_id].append({
                "service": service, "evaluation": evaluation, "evaluationType": evaluation_type,
                "date": date, "year": year, "criteriaVersion": "2025" if year and year >= 2025 else "legacy",
                "grade": _clean(row.get("평가등급")), "score": _number(row.get("평가총점")),
                "operation": _number(row.get("기관운영")), "safety": _number(row.get("환경및안전")),
                "rights": _number(row.get("수급자권리보장")), "process": _number(row.get("급여제공과정")),
                "result": _number(row.get("급여제공결과")), "operation2025": _number(row.get("기관운영(2025)")),
                "respect2025": _number(row.get("수급자존중(2025)")), "service2025": _number(row.get("서비스제공(2025)")),
                "result2025": _number(row.get("서비스결과(2025)")), "source": "data.go.kr:15104801",
            })
    return {
        institution_id: sorted(items, key=lambda item: (item.get("date", ""), item.get("service", ""), item.get("evaluation", "")), reverse=True)
        for institution_id, items in sorted(histories.items())
    }


def build_evaluation_document(path: Path, generated_at: str) -> dict[str, Any]:
    institutions = read_evaluation_rows(path)
    years = Counter(str(row["year"]) for rows in institutions.values() for row in rows if row.get("year"))
    return {
        "schemaVersion": 1, "generatedAt": generated_at, "source": "data.go.kr:15104801",
        "count": len(institutions), "recordCount": sum(len(rows) for rows in institutions.values()),
        "years": dict(sorted(years.items())), "institutions": institutions,
    }


def write_evaluation_history_shards(institutions: dict[str, list[dict[str, Any]]], directory: Path, generated_at: str) -> list[Path]:
    shards: dict[str, dict[str, list[dict[str, Any]]]] = defaultdict(dict)
    for institution_id, rows in institutions.items():
        shards[institution_id[:2]][institution_id] = rows
    directory.mkdir(parents=True, exist_ok=True)
    paths = []
    for prefix, values in sorted(shards.items()):
        document = {
            "schemaVersion": 1, "generatedAt": generated_at, "source": "data.go.kr:15104801",
            "prefix": prefix, "recordCount": sum(len(rows) for rows in values.values()), "institutions": values,
        }
        raw = (json.dumps(document, ensure_ascii=False, separators=(",", ":"), sort_keys=True) + "\n").encode("utf-8")
        compressed = bytearray(gzip.compress(raw, compresslevel=9, mtime=0))
        compressed[9] = 3
        path = directory / f"{prefix}.json.gz"
        payload = bytes(compressed)
        if not path.exists() or path.read_bytes() != payload:
            path.write_bytes(payload)
        paths.append(path)
    return paths


def main() -> int:
    import argparse

    parser = argparse.ArgumentParser(description="공단 평가 CSV의 모든 연도 이력을 정적 JSON으로 생성")
    parser.add_argument("input", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    generated_at = datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")
    document = build_evaluation_document(args.input, generated_at)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(document, ensure_ascii=False, separators=(",", ":"), sort_keys=True) + "\n", encoding="utf-8")
    shards = write_evaluation_history_shards(document["institutions"], args.output.parent / "evaluation-history", generated_at)
    print(f"평가 이력 생성 완료: 기관 {document['count']:,}곳 · 평가 {document['recordCount']:,}건 · 연도 {document['years']} · 브라우저 묶음 {len(shards)}개")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
# /** SOFTM-EVALUATION-HISTORY END */
