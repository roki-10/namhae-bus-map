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
    return sorted(_Candidate((
        math.fsum(p.point[0] for p in group) / len(group),
        math.fsum(p.point[1] for p in group) / len(group),
    ), any(p.has_namhae for p in group)) for group in groups)


def _read_candidates(csv_path, names):
    rows_by_name = defaultdict(list)
    with Path(csv_path).open(encoding="cp949", newline="") as stream:
        reader = csv.DictReader(stream)
        required = {"정류장명", "위도", "경도", "도시명"}
        if not required <= set(reader.fieldnames or []):
            raise ValueError("CSV requires columns: " + ", ".join(sorted(required)))
        for row in reader:
            if row["도시명"] not in CITIES or row["정류장명"] not in names:
                continue
            try:
                point = float(row["위도"]), float(row["경도"])
            except (TypeError, ValueError):
                continue
            if (all(math.isfinite(value) for value in point)
                    and -90 <= point[0] <= 90 and -180 <= point[1] <= 180):
                rows_by_name[row["정류장명"]].append(
                    _Candidate(point, row["도시명"] == "경상남도 남해군")
                )
    return rows_by_name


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


def _build(csv_path, names_path, timetables_path):
    with Path(names_path).open(encoding="utf-8") as stream:
        name_map = json.load(stream)
    with Path(timetables_path).open(encoding="utf-8") as stream:
        patterns = list(json.load(stream)["patterns"].values())
    pattern_counts = Counter()
    lines = defaultdict(set)
    for pattern in patterns:
        for name in set(pattern["stops"]):
            pattern_counts[name] += 1
            lines[name].add(pattern["line"])
    for name, csv_names in name_map.items():
        if (not isinstance(csv_names, list) or not csv_names
                or not all(isinstance(candidate, str) and candidate for candidate in csv_names)):
            raise ValueError(f"CSV candidates must be a nonempty string list: {name}")
    printed_names = sorted(pattern_counts)
    candidate_names = {name: name_map.get(name, [name]) for name in printed_names}
    csv_rows = _read_candidates(csv_path, {
        candidate for names in candidate_names.values() for candidate in names
    })
    candidates = {
        name: _clusters([point for candidate in dict.fromkeys(csv_names)
                         for point in csv_rows[candidate]], 300)
        for name, csv_names in candidate_names.items()
    }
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
        # Retain the canonical name's CSV cluster average as the stop location.
        # The 150 m rule is checked on original, unrounded coordinates, not a
        # moving group centroid that could admit distant names transitively.
        stops.append({
            "id": canonical, "name": canonical,
            "lat": round(point[0], 6) if point is not None else None,
            "lng": round(point[1], 6) if point is not None else None,
            "located": point is not None,
            "lines": sorted(set().union(*(lines[name] for name in group))),
            "aliases": sorted(group),
        })
        for a, b in combinations(sorted(group), 2):
            merges.append((a, b, distance(located[a], located[b]), canonical))
    return sorted(stops, key=lambda stop: stop["id"]), sorted(merges), candidates


def build_stops(csv_path, names_path, timetables_path) -> list[dict]:
    """Return sorted map stops, preserving every printed name once in aliases.

    Explicit name-map entries override exact matching. CSV names not listed
    in a mapping are never guessed or matched with fuzzy spelling rules.
    Unknown names and ambiguities without a unique route anchor stay null.
    """
    return _build(csv_path, names_path, timetables_path)[0]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("csv_path", type=Path, help="Official national bus-stop CSV (CP949)")
    args = parser.parse_args()
    stops, merges, candidates = _build(
        args.csv_path, ROOT / "data" / "stop-names.json", ROOT / "data" / "timetables.json"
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
