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
        # 상주·미조선 종점발, last row (printed "504"): 상주 20:00 ... 터미널 20:31
        self.assertTrue(any(
            time_at(t, p, "상주") == "20:00" and time_at(t, p, "남해공용터미널") == "20:31"
            for t, p in trips_of("504-in")
        ))
        # 500 ends at 복곡 and never reaches 상주
        for pid, pattern in self.patterns.items():
            if pattern["route"] == "500":
                self.assertNotIn("상주", pattern["stops"], pid)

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
