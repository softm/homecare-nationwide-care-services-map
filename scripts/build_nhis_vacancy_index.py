#!/usr/bin/env python3
"""Build the compact NHIS expected-vacancy search index."""

from __future__ import annotations

import argparse
import gzip
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

from care_categories import CATEGORY_CODES

KST = timezone(timedelta(hours=9))
RESIDENTIAL = CATEGORY_CODES["daycare"] | CATEGORY_CODES["facility"] | CATEGORY_CODES["short-stay"]


ROOT = Path(__file__).resolve().parents[1]
DETAILS_DIR = ROOT / "data" / "nhis" / "details"
OUTPUT = ROOT / "data" / "nhis" / "vacancy-index.json.gz"


def numeric(value: object) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def occupied_on(code: str, detail: dict, current: dict) -> tuple[int, str] | None:
    """Count only directly reported people on a dated service snapshot."""
    if code not in RESIDENTIAL or detail.get("serviceCode") != code:
        return None
    figures = (current.get("male"), current.get("female"))
    if any(type(n) is not int or n < 0 for n in figures):
        return None
    try:
        stamp = datetime.fromisoformat(detail["collectedAt"].replace("Z", "+00:00"))
        if stamp.tzinfo is None:
            return None
        day = stamp.astimezone(KST).date().isoformat()
    except (AttributeError, KeyError, ValueError, OverflowError):
        return None
    return sum(figures), day


def build_index() -> dict[str, object]:
    occupancy = {}
    vacant: dict[str, int | float] = {}
    complete = 0

    for path in sorted(DETAILS_DIR.glob("*/*.json.gz")):
        with gzip.open(path, "rt", encoding="utf-8") as handle:
            document = json.load(handle)
        institution_id = str(document.get("institutionId") or document.get("id") or "")
        if not institution_id:
            continue
        for service_code, detail in sorted((document.get("serviceDetails") or {}).items()):
            capacity = ((detail.get("sections") or {}).get("capacity") or {})
            current = capacity.get("current") or {}
            entry = occupied_on(service_code, detail, current)
            if entry is not None and path.name == f"{institution_id}.json.gz":
                occupancy[f"{institution_id}:{service_code}"] = list(entry)
            values = (capacity.get("capacity"), current.get("male"), current.get("female"))
            if not all(numeric(value) for value in values):
                continue
            complete += 1
            expected = max(0, values[0] - values[1] - values[2])
            if expected > 0:
                vacant[f"{institution_id}:{service_code.upper()}"] = expected

    return {
        "schemaVersion": 1,
        "formula": "max(0, capacity - maleCurrent - femaleCurrent)",
        "completeRecordCount": complete,
        "vacantRecordCount": len(vacant),
        "vacant": vacant,
        # Optional, independent of capacity and vacancy. [headcount, collection day in Korea].
        "occupancy": occupancy,
    }


def encoded_index(data: dict[str, object]) -> bytes:
    payload = json.dumps(data, ensure_ascii=False, separators=(",", ":"), sort_keys=True).encode("utf-8")
    return gzip.compress(payload, compresslevel=9, mtime=0)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true", help="fail when the checked-in index is stale")
    args = parser.parse_args()
    data = build_index()
    expected = encoded_index(data)
    if args.check:
        # gzip headers and deflate output can differ across Python/zlib versions.
        # Compare the actual index content, not compressor-specific bytes.
        try:
            with gzip.open(OUTPUT, "rt", encoding="utf-8") as handle:
                actual = json.load(handle)
        except (OSError, EOFError, ValueError) as exc:
            print(f"unreadable vacancy index: {OUTPUT.relative_to(ROOT)}: {exc}")
            return 1
        if actual != data:
            print(f"stale vacancy index: {OUTPUT.relative_to(ROOT)}")
            print(f"expected complete={data['completeRecordCount']} vacant={data['vacantRecordCount']}")
            print(f"actual complete={actual.get('completeRecordCount')} vacant={actual.get('vacantRecordCount')}" if isinstance(actual, dict) else "actual index is not an object")
            return 1
        print(f"vacancy index is current: {OUTPUT.relative_to(ROOT)}")
        return 0
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_bytes(expected)
    print(f"wrote {OUTPUT.relative_to(ROOT)} ({data['vacantRecordCount']:,} records)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
