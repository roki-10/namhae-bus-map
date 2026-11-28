"""Data checks for data/timetables.json (transcribed bus timetables).

Run from the repository root:

    python -I -m unittest discover -s tests -p "test_data.py" -v

(`python -m unittest tests.test_data -v` also works without -I; under -I the
current directory is not on sys.path, so the dotted name cannot be imported.)
"""

import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_PATH = ROOT / "data" / "timetables.json"

TIME_RE = re.compile(r"^(?:[01]\d|2[0-3]):[0-5]\d$")
PATTERN_ID_RE = re.compile(r"^(\d{3})-(out|in|loop)(?:-(\d{4}))?$")
EXPECTED_ROUTES = {
    "500", "501", "502", "503", "504",
    "701", "040", "802", "803", "804", "805", "806", "194", "801",
}


def load():
    with open(DATA_PATH, encoding="utf-8") as f:
        return json.load(f)


def to_min(hhmm):
    h, m = hhmm.split(":")
    return int(h) * 60 + int(m)


def time_at(trip, pattern, stop):
    """Printed time of the first visit to `stop` on `trip`, or None."""
    for name, t in zip(pattern["stops"], trip["times"]):
        if name == stop and t is not None:
            return t
    return None


class TimetableDataTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = load()
        cls.patterns = cls.data["patterns"]
        cls.trips = cls.data["trips"]

    def trip_label(self, i, trip):
        return f"trip #{i} ({trip.get('pattern')}, first {trip['times'][0]})"

    def test_times_align(self):
        for i, trip in enumerate(self.trips):
            with self.subTest(trip=i):
                self.assertIn(trip["pattern"], self.patterns)
                stops = self.patterns[trip["pattern"]]["stops"]
                self.assertEqual(len(trip["times"]), len(stops), self.trip_label(i, trip))

    def test_time_format(self):
        for i, trip in enumerate(self.trips):
            for t in trip["times"]:
                if t is not None:
                    self.assertRegex(t, TIME_RE, self.trip_label(i, trip))

    def test_monotonic(self):
        for i, trip in enumerate(self.trips):
            with self.subTest(trip=i):
                mins = [to_min(t) for t in trip["times"] if t is not None]
                for a, b in zip(mins, mins[1:]):
                    self.assertLess(a, b, self.trip_label(i, trip))

    def test_first_last_printed(self):
        for i, trip in enumerate(self.trips):
            with self.subTest(trip=i):
                self.assertIsNotNone(trip["times"][0], self.trip_label(i, trip))
                self.assertIsNotNone(trip["times"][-1], self.trip_label(i, trip))

    def test_known_rows(self):
        def trips_of(pattern_prefix):
            return [
                (t, self.patterns[t["pattern"]])
                for t in self.trips
                if t["pattern"] == pattern_prefix
                or t["pattern"].startswith(pattern_prefix + "-")
            ]

        # 상주·미조선 기점발: 501, 터미널 15:35 ... 상주 16:04
        self.assertTrue(any(
            time_at(t, p, "남해공용터미널") == "15:35" and time_at(t, p, "상주") == "16:04"
            for t, p in trips_of("501-out")
        ))
        # 상주·미조선 종점발, last row (printed "504" in 501 green): 상주 20:00 ... 터미널 20:31.
        # Matches the 504-in family (504-in or 504-in-HHMM): ratified by the controller (U1).
        self.assertTrue(any(
            time_at(t, p, "상주") == "20:00" and time_at(t, p, "남해공용터미널") == "20:31"
            for t, p in trips_of("504-in")
        ))
        # 500 ends at 복곡 and never reaches 상주
        for pid, pattern in self.patterns.items():
            if pattern["route"] == "500":
                self.assertNotIn("상주", pattern["stops"], pid)

    def test_504_1950_common_stops_only(self):
        # U1: the 19:50 "504" from 미조 may run the 501 or the 504 path, so its
        # pattern keeps only the stops common to 501-in and 504-in.
        found = [
            t for t in self.trips
            if time_at(t, self.patterns[t["pattern"]], "미조·사항") == "19:50"
            and time_at(t, self.patterns[t["pattern"]], "남해공용터미널") == "20:31"
        ]
        self.assertEqual(len(found), 1)
        pattern = self.patterns[found[0]["pattern"]]
        self.assertEqual(pattern["route"], "504")
        both = set(self.patterns["501-in"]["stops"]) & set(self.patterns["504-in"]["stops"])
        for stop in pattern["stops"]:
            self.assertIn(stop, both)
        for stop in ("미조·사항", "상주", "이동", "남해공용터미널"):
            self.assertIn(stop, pattern["stops"])

    def test_known_source_conflicts(self):
        # U4: 806 가인 is printed "14:40" between 수산 11:30 and 11:52; stored as
        # null, with the conflict recorded in meta.notes.
        stops = self.patterns["806-out"]["stops"]
        trips = [t for t in self.trips if t["pattern"] == "806-out"]
        self.assertTrue(trips)
        for t in trips:
            self.assertIsNone(t["times"][stops.index("가인")])
        notes = self.data["meta"]["notes"]
        self.assertTrue(any(n["pattern"] == "806-out" and n["stop"] == "가인" for n in notes))

    def test_notes_shape(self):
        notes = self.data["meta"]["notes"]
        self.assertIsInstance(notes, list)
        all_stops = {s for p in self.patterns.values() for s in p["stops"]}
        for i, n in enumerate(notes):
            with self.subTest(note=i):
                self.assertEqual(set(n), {"pattern", "stop", "text"})
                self.assertIsInstance(n["text"], str)
                self.assertTrue(n["text"].strip())
                self.assertTrue(n["pattern"] is None or n["pattern"] in self.patterns, n)
                self.assertTrue(n["stop"] is None or n["stop"] in all_stops, n)

    def test_route_set(self):
        routes = {p["route"] for p in self.patterns.values()}
        self.assertEqual(routes, EXPECTED_ROUTES)

    def test_pattern_shape(self):
        lines = {"상주·미조선", "창선선"}
        for pid, pattern in self.patterns.items():
            with self.subTest(pattern=pid):
                m = PATTERN_ID_RE.match(pid)
                self.assertIsNotNone(m, pid)
                self.assertEqual(m.group(1), pattern["route"])
                self.assertIn(pattern["line"], lines)
                self.assertRegex(pattern["color"], r"^#[0-9a-f]{6}$")
                self.assertGreaterEqual(len(pattern["stops"]), 2)
                self.assertNotIn("터미널", pattern["stops"])
                self.assertTrue(all(isinstance(s, str) and s for s in pattern["stops"]))

    def test_every_pattern_has_trips(self):
        used = {t["pattern"] for t in self.trips}
        self.assertEqual(set(self.patterns) - used, set())

    def test_meta(self):
        meta = self.data["meta"]
        self.assertEqual(meta["contact"], "남흥여객 055-863-3506")
        self.assertEqual(
            [(s["line"], s["revision"]) for s in meta["sources"]],
            [("상주·미조선", "2025.12"), ("창선선-1", "2026.08"), ("창선선-2", "2025.10")],
        )
        for s in meta["sources"]:
            self.assertTrue(s["url"].startswith("https://www.namhae.go.kr/tour/_res/tour/img/sub/bus_time_img0"))


if __name__ == "__main__":
    unittest.main()
