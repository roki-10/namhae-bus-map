"""Build map stops from printed timetable names and the official CP949 CSV.

Run from any directory with an explicit CSV path:
    python -I scripts/build_stops.py build/station20261109.csv

Only the Python standard library is used. All distances are in metres.
"""

import argparse
import csv
import json
import math
from collections import Counter, defaultdict
from itertools import combinations
from pathlib import Path
from typing import NamedTuple

ROOT = Path(__file__).resolve().parent.parent
CITIES = {"경상남도 남해군", "경상남도 사천시"}
EARTH_RADIUS_M = 6_371_000


class _Candidate(NamedTuple):
    point: tuple[float, float]
    has_namhae: bool


def distance(a, b):
    """Haversine distance between (latitude, longitude) pairs."""
    lat_a, lng_a = map(math.radians, a)
    lat_b, lng_b = map(math.radians, b)
    hav = (math.sin((lat_b - lat_a) / 2) ** 2
           + math.cos(lat_a) * math.cos(lat_b)
           * math.sin((lng_b - lng_a) / 2) ** 2)
    return 2 * EARTH_RADIUS_M * math.asin(math.sqrt(min(1.0, hav)))


def far_candidate_names(
    candidates: dict[str, list[_Candidate]], threshold_m: float = 1000
) -> list[str]:
    """List printed names with candidate centers farther apart than the threshold."""
    return sorted(
        name for name, centers in candidates.items()
        if any(distance(a.point, b.point) > threshold_m for a, b in combinations(centers, 2))
    )


def _center(points):
    """Average every selected CSV row, including coincident records."""
    return _Candidate((
        math.fsum(p.point[0] for p in points) / len(points),
        math.fsum(p.point[1] for p in points) / len(points),
    ), any(p.has_namhae for p in points))


def _clusters(points, threshold):
    """Deterministic complete-link groups; no distant endpoints via chains.

    Each member must be within the threshold of every other member. Keeping
    all CSV rows (including coincident records) gives their arithmetic mean.
    """
    groups = []
    for point in sorted(points):
        for group in groups:
            if all(distance(point.point, other.point) <= threshold for other in group):
                group.append(point)
                break
        else:
            groups.append([point])
    return sorted(_center(group) for group in groups)


def _read_candidates(csv_path, names, csv_ids):
    rows_by_name = defaultdict(list)
    rows_by_id = defaultdict(list)
    with Path(csv_path).open(encoding="cp949", newline="") as stream:
        reader = csv.DictReader(stream)
        required = {"정류장명", "위도", "경도", "도시명"}
        if csv_ids:
            required.add("모바일단축번호")
        if not required <= set(reader.fieldnames or []):
            raise ValueError("CSV requires columns: " + ", ".join(sorted(required)))
        for row in reader:
            if row["도시명"] not in CITIES:
                continue
            name, csv_id = row["정류장명"], row.get("모바일단축번호")
            if name not in names and csv_id not in csv_ids:
                continue
            try:
                point = float(row["위도"]), float(row["경도"])
            except (TypeError, ValueError):
                continue
            if (all(math.isfinite(value) for value in point)
                    and -90 <= point[0] <= 90 and -180 <= point[1] <= 180):
                candidate = _Candidate(point, row["도시명"] == "경상남도 남해군")
                if name in names:
                    rows_by_name[name].append(candidate)
                if csv_id in csv_ids:
                    rows_by_id[csv_id].append(candidate)
    missing = csv_ids - rows_by_id.keys()
    if missing:
        raise ValueError("No valid CSV row for 모바일단축번호: " + ", ".join(sorted(missing)))
    return rows_by_name, rows_by_id


def _stop_candidates(csv_path, name_map, names):
    """Group name matches by proximity, but keep each explicit ID selection together."""
    pins = {}
    for name, entry in name_map.items():
        if isinstance(entry, dict) and set(entry) == {"csv_ids"}:
            entry = entry["csv_ids"]
            pins[name] = entry
        if (not isinstance(entry, list) or not entry
                or not all(isinstance(value, str) and value for value in entry)):
            raise ValueError(f"Expected a nonempty list of CSV names or csv_ids: {name}")

    by_name = {name: name_map.get(name, [name]) for name in names if name not in pins}
    by_id = {name: pins[name] for name in names if name in pins}
    rows_by_name, rows_by_id = _read_candidates(
        csv_path,
        {value for values in by_name.values() for value in values},
        {value for values in by_id.values() for value in values},
    )
    candidates = {}
    for name, csv_names in by_name.items():
        rows = [p for key in dict.fromkeys(csv_names) for p in rows_by_name[key]]
        candidates[name] = _clusters(rows, 300)
    for name, csv_ids in by_id.items():
        rows = [p for key in dict.fromkeys(csv_ids) for p in rows_by_id[key]]
        candidates[name] = [_center(rows)]
    return candidates


def _neighbors(name, patterns, located):
    """Nearest previous/next located names at every occurrence in a pattern.

    Skip unknown coordinates and repeat visits to the same printed name.
    Occurrences, including loop return visits, retain their route context.
    """
    neighbors = []
    for pattern in patterns:
        stops = pattern["stops"]
        for index, stop in enumerate(stops):
            if stop != name:
                continue
            for step in (-1, 1):
                neighbor_index = index + step
                while 0 <= neighbor_index < len(stops):
                    neighbor = stops[neighbor_index]
                    if neighbor != name and neighbor in located:
                        neighbors.append(located[neighbor])
                        break
                    neighbor_index += step
    return neighbors


def _choose_candidate(candidates, neighbors):
    """Apply the 150 m score tie, operator preference, and 500 m span rules."""
    scores = sorted((math.fsum(distance(candidate.point, neighbor) for neighbor in neighbors),
                     candidate) for candidate in candidates)
    tied = [(score, candidate) for score, candidate in scores
            if score - scores[0][0] <= 150]
    if any(candidate.has_namhae for _, candidate in tied):
        tied = [(score, candidate) for score, candidate in tied if candidate.has_namhae]
    if any(distance(a.point, b.point) > 500
           for (_, a), (_, b) in combinations(tied, 2)):
        return None
    return tied[0][1].point


def _locate(candidates, patterns):
    located = {name: points[0].point for name, points in candidates.items() if len(points) == 1}
    ambiguous = sorted(name for name, points in candidates.items() if len(points) > 1)
    # Grow from unambiguous anchors, then refine using both final neighbors.
    # Preference can increase the raw score and a wide tie can remove an
    # anchor, so the old strictly-decreasing-score assumption no longer holds.
    # Detect a repeated state rather than looping forever on cyclic inputs.
    seen = set()
    while True:
        state = tuple(sorted(located.items()))
        if state in seen:
            raise ValueError("Candidate resolution did not converge: repeating route-neighbor state")
        seen.add(state)
        changed = False
        for name in ambiguous:
            neighbors = _neighbors(name, patterns, located)
            if not neighbors:
                continue
            chosen = _choose_candidate(candidates[name], neighbors)
            if chosen != located.get(name):
                if chosen is None:
                    del located[name]
                else:
                    located[name] = chosen
                changed = True
        if not changed:
            return located


def _build(csv_path, names_path, timetables_path, approx_path=None):
    with Path(names_path).open(encoding="utf-8") as stream:
        name_map = json.load(stream)
    with Path(timetables_path).open(encoding="utf-8") as stream:
        patterns = list(json.load(stream)["patterns"].values())
    approx = {}
    if approx_path is not None:
        with Path(approx_path).open(encoding="utf-8") as stream:
            approx = json.load(stream)
    pattern_counts = Counter()
    lines = defaultdict(set)
    for pattern in patterns:
        for name in set(pattern["stops"]):
            pattern_counts[name] += 1
            lines[name].add(pattern["line"])
    printed_names = sorted(pattern_counts)
    candidates = _stop_candidates(csv_path, name_map, [n for n in printed_names if n not in approx])
    located = _locate(candidates, patterns)

    def canonical_order(name):
        # Frequency counts patterns, never repeated occurrences in a loop.
        return -pattern_counts[name], len(name), name

    groups = []
    for name in sorted(printed_names, key=canonical_order):
        if name in located:
            for group in groups:
                if all(other in located and distance(located[name], located[other]) <= 150
                       for other in group):
                    group.append(name)
                    break
            else:
                groups.append([name])
        else:
            groups.append([name])

    stops, merges = [], []
    for group in groups:
        canonical = min(group, key=canonical_order)
        point = located.get(canonical)
        # Add estimates after resolution and merging so a midpoint cannot
        # influence CSV selection or become an alias of a nearby real stop.
        if canonical in approx:
            a, b = approx[canonical]["between"]
            if a not in located or b not in located:
                raise ValueError(f"Approximate stop {canonical} needs located anchors: {a}, {b}")
            point = tuple((x + y) / 2 for x, y in zip(located[a], located[b]))
        # Retain the canonical name's CSV cluster average as the stop location.
        # The 150 m rule is checked on original, unrounded coordinates, not a
        # moving group centroid that could admit distant names transitively.
        stops.append({
            "id": canonical, "name": canonical,
            "lat": round(point[0], 6) if point is not None else None,
            "lng": round(point[1], 6) if point is not None else None,
            "located": point is not None,
            **({"approx": True} if canonical in approx else {}),
            "lines": sorted(set().union(*(lines[name] for name in group))),
            "aliases": sorted(group),
        })
        for a, b in combinations(sorted(group), 2):
            merges.append((a, b, distance(located[a], located[b]), canonical))
    return sorted(stops, key=lambda stop: stop["id"]), sorted(merges), candidates


def build_stops(csv_path, names_path, timetables_path, approx_path=None) -> list[dict]:
    """Return sorted map stops, preserving every printed name once in aliases.

    Name-map lists override exact matching. A csv_ids mapping selects the
    specified 모바일단축번호 rows as one anchor independent of route neighbors.
    Unknown names and ambiguities without a unique route anchor stay null.
    Names in approx_path bypass CSV matching and use two located stops' midpoint.
    """
    return _build(csv_path, names_path, timetables_path, approx_path)[0]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("csv_path", type=Path, help="Official national bus-stop CSV (CP949)")
    args = parser.parse_args()
    stops, merges, candidates = _build(
        args.csv_path, ROOT / "data" / "stop-names.json", ROOT / "data" / "timetables.json",
        ROOT / "data" / "stop-approx.json",
    )
    output = ROOT / "data" / "stops.json"
    with output.open("w", encoding="utf-8", newline="\n") as stream:
        json.dump(stops, stream, ensure_ascii=False, indent=2, allow_nan=False)
        stream.write("\n")
    print(f"Wrote {len(stops)} stops to data/stops.json")
    print(f"Located: {sum(stop['located'] for stop in stops)}")
    print("Same-place merges:")
    for a, b, metres, canonical in merges:
        print(f"  {a} + {b}: {metres:.3f} m -> {canonical}")
    if not merges:
        print("  (none)")
    print("Unlocated stops:")
    for stop in stops:
        if not stop["located"]:
            print(f"  {stop['id']}")
    if all(stop["located"] for stop in stops):
        print("  (none)")
    print("같은 이름 후보가 1 km 넘게 떨어진 이름:")
    far_names = far_candidate_names(candidates)
    for name in far_names:
        print(f"  {name}")
    if not far_names:
        print("  (none)")


if __name__ == "__main__":
    main()
