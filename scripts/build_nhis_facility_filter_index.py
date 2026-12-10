#!/usr/bin/env python3
"""Build the compact, source-backed facility search filter index."""

from __future__ import annotations

import argparse
import gzip
import json
import re
from collections import Counter
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
DETAILS_DIR = ROOT / "data" / "nhis" / "details"
FACILITY_ROWS = ROOT / "data" / "care" / "facility.json.gz"
MANIFEST = ROOT / "data" / "care" / "manifest.json"
OUTPUT = ROOT / "data" / "nhis" / "facility-filter-index.json.gz"

FEATURES = (
    "facility-waitlist",
    "facility-male-majority",
    "facility-female-majority",
    "program-cognitive-function",
    "program-cognitive-stimulation",
    "program-reality-orientation",
    "program-exercise-assistance",
    "program-exercise-therapy",
    "program-music",
    "program-family",
    "facility-dining-wash",
)

PROGRAM_PATTERNS = {
    "program-cognitive-function": re.compile(r"인지\s*(?:기능|향상)"),
    "program-cognitive-stimulation": re.compile(r"인지\s*자극"),
    "program-reality-orientation": re.compile(r"현실\s*(?:인식|감각)"),
    "program-exercise-assistance": re.compile(r"운동\s*보조"),
    "program-exercise-therapy": re.compile(r"운동\s*(?:요법|치료)"),
    "program-music": re.compile(r"음악|노래|악기"),
    "program-family": re.compile(r"가족|보호자"),
}


def numeric(value: object) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def positive(value: object) -> bool:
    return numeric(value) and value > 0


def read_gzip(path: Path) -> object:
    with gzip.open(path, "rt", encoding="utf-8") as handle:
        return json.load(handle)


def facility_codes(row: dict[str, object]) -> set[str]:
    return {value.strip().upper() for value in str(row.get("t") or "").split(",") if value.strip()}


def build_index() -> dict[str, object]:
    rows = read_gzip(FACILITY_ROWS)
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    records: dict[str, int] = {}
    totals: Counter[str] = Counter()
    coverage: Counter[str] = Counter()

    for row in rows:
        institution_id = str(row.get("i") or "")
        path = DETAILS_DIR / institution_id[:2] / f"{institution_id}.json.gz"
        if not institution_id or not path.exists():
            continue
        document = read_gzip(path)
        services = document.get("serviceDetails") or {}
        sections = [
            (services[code].get("sections") or {})
            for code in sorted(facility_codes(row))
            if code in services
        ]
        if not sections:
            continue

        matched: set[str] = set()
        capacity_sections = [(section.get("capacity") or {}) for section in sections]
        current = [(item.get("current") or {}) for item in capacity_sections]
        reserved = [(item.get("reserved") or {}) for item in capacity_sections]

        if all(numeric(item.get(gender)) for item in current for gender in ("male", "female")):
            coverage["genderCurrent"] += 1
            male = sum(item["male"] for item in current)
            female = sum(item["female"] for item in current)
            if male > female:
                matched.add("facility-male-majority")
            elif female > male:
                matched.add("facility-female-majority")

        if all(numeric(item.get(gender)) for item in reserved for gender in ("male", "female")):
            coverage["waitlist"] += 1
            if sum(item[gender] for item in reserved for gender in ("male", "female")) > 0:
                matched.add("facility-waitlist")

        program_names = [
            str(program.get("name") or "")
            for section in sections
            for program in (section.get("programs") or [])
            if str(program.get("name") or "").strip()
        ]
        if program_names:
            coverage["programs"] += 1
            text = " ".join(program_names)
            matched.update(key for key, pattern in PROGRAM_PATTERNS.items() if pattern.search(text))

        facilities = [section.get("facilities") or {} for section in sections]
        if facilities:
            coverage["facilities"] += 1
            has_cafeteria = any(positive(item.get("cafeterias")) for item in facilities)
            has_wash = any(positive(item.get("washRooms")) or positive(item.get("washBasins")) for item in facilities)
            if has_cafeteria and has_wash:
                matched.add("facility-dining-wash")

        if matched:
            records[institution_id] = sum(1 << FEATURES.index(key) for key in matched)
            totals.update(matched)

    return {
        "schemaVersion": 1,
        "sourceDate": manifest.get("facility", {}).get("sourceDate", ""),
        "features": list(FEATURES),
        "totals": {key: totals[key] for key in FEATURES},
        "coverage": dict(sorted(coverage.items())),
        "recordCount": len(records),
        "records": dict(sorted(records.items())),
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
        # Validate decoded content independently of gzip encoder version.
        try:
            with gzip.open(OUTPUT, "rt", encoding="utf-8") as handle:
                actual = json.load(handle)
        except (OSError, EOFError, ValueError) as exc:
            print(f"unreadable facility filter index: {OUTPUT.relative_to(ROOT)}: {exc}")
            return 1
        if actual != data:
            print(f"stale facility filter index: {OUTPUT.relative_to(ROOT)}")
            return 1
        print(f"facility filter index is current: {OUTPUT.relative_to(ROOT)}")
        return 0
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_bytes(expected)
    print(f"wrote {OUTPUT.relative_to(ROOT)} ({data['recordCount']:,} institutions)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
