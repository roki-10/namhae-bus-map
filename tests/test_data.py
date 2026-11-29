"""Data checks for data/timetables.json (transcribed bus timetables).

Run from the repository root:

    python -I -m unittest discover -s tests -p "test_data.py" -v

(`python -m unittest tests.test_data -v` also works without -I; under -I the
current directory is not on sys.path, so the dotted name cannot be imported.)
"""

import json
import math
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_PATH = ROOT / "data" / "timetables.json"

TIME_RE = re.compile(r"^(?:[01]\d|2[0-3]):[0-5]\d$")
PATTERN_ID_RE = re.compile(r"^(\d{3}(?:-\d)?)-(out|in|loop)(?:-(\d{4}))?$")
MAX_NEIGHBOR_KM = 8.0  # 지금 데이터의 최댓값 6.84 km(194번 수산→단항마을)에 여유를 둔 값
EXPECTED_ROUTES = {
    "500", "501", "502", "503", "504",
    "701", "040", "802", "803", "804", "805", "806", "194", "801",
    "060", "401", "402", "403", "404", "405", "406", "407", "408",
    "101", "102", "050", "201-1", "201-2", "202", "203", "204",
    "030", "601", "602", "603", "700",
    "301", "302", "303", "304", "305", "306",
}
LINE_PINS = {
    "설천선": [("304", "06:10", "06:35"), ("302", "20:00", "20:31"), ("304", "06:40", "07:04"),
              ("302", "20:40", "21:12"), ("306", "11:00", "11:41"), ("306", "11:41", "12:24")],
    "남면선": [("408", "06:20", "06:56"), ("402", "20:15", "21:05"), ("406", "06:50", "07:43"),
              ("408", "20:40", "21:10"), ("060", "06:45", "07:21"), ("407", "19:05", "20:01")],
    "서면선": [("101", "06:40", "07:37"), ("101", "20:00", "20:44"),
              ("102", "08:10", "08:55"), ("102", "18:25", "19:10")],
    "고현선": [("201-2", "07:10", "07:42"), ("201-1", "17:00", "17:32"), ("050", "18:30", "19:03"),
              ("203", "07:05", "07:25"), ("204", "19:05", "19:25"),
              ("203", "07:30", "07:50"), ("204", "19:30", "19:49")],
    "은점·미조선": [("602", "06:35", "07:39"), ("601", "20:10", "21:00"), ("602", "06:20", "07:34"),
                  ("601", "19:00", "19:51"), ("700", "05:10", "05:32"), ("700", "12:47", "13:11")],
}


def load():
    with open(DATA_PATH, encoding="utf-8") as f:
        return json.load(f)


def to_min(hhmm):
    h, m = hhmm.split(":")
    return int(h) * 60 + int(m)


def printed_span(trip):
    printed = [t for t in trip["times"] if t is not None]
    return printed[0], printed[-1]


def time_at(trip, pattern, stop):
    """Printed time of the first visit to `stop` on `trip`, or None."""
    for name, t in zip(pattern["stops"], trip["times"]):
        if name == stop and t is not None:
            return t
    return None


def km(a, b):
    """Haversine distance between two located stops in kilometers."""
    lat_a, lng_a = math.radians(a["lat"]), math.radians(a["lng"])
    lat_b, lng_b = math.radians(b["lat"]), math.radians(b["lng"])
    hav = (math.sin((lat_b - lat_a) / 2) ** 2
           + math.cos(lat_a) * math.cos(lat_b)
           * math.sin((lng_b - lng_a) / 2) ** 2)
    return 2 * 6371 * math.asin(math.sqrt(min(1.0, hav)))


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

    def test_gojan_visits_have_printed_times(self):
        for i, trip in enumerate(self.trips):
            stops = self.patterns[trip["pattern"]]["stops"]
            for visit, stop in enumerate(stops):
                if stop == "고잔":
                    with self.subTest(trip=i, visit=visit):
                        self.assertIsNotNone(trip["times"][visit], self.trip_label(i, trip))

    def test_consecutive_located_stops_are_close(self):
        stops = json.loads((ROOT / "data" / "stops.json").read_text(encoding="utf-8"))
        by_alias = {alias: stop for stop in stops for alias in stop["aliases"]}
        for pid, pattern in self.patterns.items():
            previous = None
            for name in pattern["stops"]:
                stop = by_alias[name]
                if not stop["located"]:
                    continue
                if previous is not None and previous is not stop:
                    with self.subTest(pattern=pid, a=previous["id"], b=stop["id"]):
                        self.assertLessEqual(km(previous, stop), MAX_NEIGHBOR_KM)
                previous = stop

    def test_no_shared_printed_times(self):
        # 두 운행 사이에 겹칠 수 있는 시각은 같은 정류장의 도착·출발 시각뿐이다.
        seen = {}
        for trip_index, trip in enumerate(self.trips):
            pattern = self.patterns[trip["pattern"]]
            printed = [(name, time) for name, time in zip(pattern["stops"], trip["times"])
                       if time is not None]
            last = len(printed) - 1
            for index, (name, time) in enumerate(printed):
                key = (pattern["route"], name, time)
                seen.setdefault(key, []).append((trip_index, index == 0, index == last))
        for key, visits in seen.items():
            if len({trip_index for trip_index, _, _ in visits}) == 1:
                continue
            with self.subTest(key=key):
                self.assertEqual(len(visits), 2, visits)
                (_, first_starts, first_ends), (_, second_starts, second_ends) = visits
                self.assertTrue(
                    (first_ends and second_starts) or (first_starts and second_ends),
                    visits,
                )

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
        self.assertTrue(all(
            n["text"].startswith("806번 가인: ")
            for n in notes if n["pattern"] == "806-out" and n["stop"] == "가인"
        ))

    def test_804_1050_common_stops_only(self):
        variant = self.patterns["804-in-1320"]
        other = self.patterns["802-in"]["stops"]
        common = [stop for stop in variant["stops"] if stop in other]
        self.assertEqual(common, [stop for stop in other if stop in variant["stops"]])
        pattern = self.patterns["804-in-1050"]
        self.assertEqual(pattern["stops"], common)
        self.assertNotIn("옥천", pattern["stops"])
        self.assertNotIn("수산", pattern["stops"])
        self.assertEqual((pattern["route"], pattern["color"]), ("804", variant["color"]))
        trips = [t for t in self.trips if t["pattern"] == "804-in-1050"]
        self.assertEqual(len(trips), 1)
        self.assertEqual([
            (stop, time) for stop, time in zip(pattern["stops"], trips[0]["times"])
            if time is not None
        ], [
            ("부두주차장", "10:50"), ("대방사거리", "10:53"), ("단항", "10:56"),
            ("율도", "11:02"), ("지족", "11:20"),
        ])
        self.assertIn({
            "pattern": "804-in-1050", "stop": None,
            "text": "804번 부두주차장 10:50 출발은 시간표에 옥천·수산 시각이 없고 걸리는 시간이 짧아 그 정류장을 지나지 않을 수 있어요. 두 경로에 공통인 정류장만 표시합니다.",
        }, self.data["meta"]["notes"])

    def test_804_1320_preserves_full_variant_and_printed_times(self):
        pattern = self.patterns["804-in-1320"]
        self.assertEqual(pattern["stops"], list(reversed(self.patterns["804-out-1000"]["stops"])))
        self.assertEqual((pattern["route"], pattern["color"]), ("804", self.patterns["804-in"]["color"]))
        trips = [t for t in self.trips if t["pattern"] == "804-in-1320"]
        self.assertEqual(len(trips), 1)
        self.assertEqual([
            (stop, time) for stop, time in zip(pattern["stops"], trips[0]["times"])
            if time is not None
        ], [
            ("부두주차장", "13:20"), ("대방사거리", "13:23"), ("단항", "13:26"),
            ("율도", "13:32"), ("옥천", "13:48"), ("수산", "13:51"), ("지족", "13:57"),
        ])

    def test_805_pairs_merge_at_jangpo(self):
        outbound = ["수산", "대산골", "부윤2리", "장포"]
        inbound = ["장포", "대곡(창선)", "적량", "연곡마을앞", "연곡", "오용", "부윤1리",
                   "수산", "당저1리", "당저2리", "지족"]
        expected = {
            "805-loop": (outbound + inbound[1:], [
                ("수산", "12:00"), ("부윤2리", "12:02"), ("장포", "12:10"),
                ("수산", "12:24"), ("지족", "12:30"),
            ]),
            "805-loop-1725": (["지족", "당저2리", "당저1리"] + outbound + inbound[1:], [
                ("지족", "17:25"), ("수산", "17:30"), ("부윤2리", "17:32"),
                ("장포", "17:40"), ("수산", "17:54"), ("지족", "18:00"),
            ]),
        }
        self.assertEqual({pid for pid, p in self.patterns.items() if p["route"] == "805"}, set(expected))
        for pid, (stops, printed) in expected.items():
            with self.subTest(pattern=pid):
                pattern = self.patterns[pid]
                self.assertEqual(pattern["stops"], stops)
                self.assertEqual(pattern["stops"].count("장포"), 1)
                self.assertEqual(pattern["color"], "#6fa930")
                trips = [t for t in self.trips if t["pattern"] == pid]
                self.assertEqual(len(trips), 1)
                self.assertEqual([
                    (stop, time) for stop, time in zip(stops, trips[0]["times"])
                    if time is not None
                ], printed)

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

    def test_306_out_warns_about_short_wangji_noryang_timing(self):
        self.assertTrue(any(
            note["pattern"] == "306-out" and note["stop"] is None
            and "왕지" in note["text"] and "노량" in note["text"]
            for note in self.data["meta"]["notes"]
        ))

    def test_route_set(self):
        routes = {p["route"] for p in self.patterns.values()}
        self.assertEqual(routes, EXPECTED_ROUTES)

    def test_line_pins(self):
        for line, pins in LINE_PINS.items():
            for route, first, last in pins:
                with self.subTest(line=line, route=route, first=first):
                    found = [t for t in self.trips
                             if self.patterns[t["pattern"]]["line"] == line
                             and self.patterns[t["pattern"]]["route"] == route
                             and printed_span(t) == (first, last)]
                    self.assertEqual(len(found), 1)

    def test_pattern_shape(self):
        lines = {"설천선", "남면선", "서면선", "고현선", "상주·미조선", "은점·미조선", "창선선"}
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

    def test_cross_image_trips_merged(self):
        def trips_with(route, stop, time):
            return [t for t in self.trips if self.patterns[t["pattern"]]["route"] == route
                    and time_at(t, self.patterns[t["pattern"]], stop) == time]
        self.assertEqual(len(trips_with("407", "남해공용터미널", "19:05")), 1)
        self.assertEqual(len(trips_with("406", "남해공용터미널", "07:43")), 1)
        self.assertEqual(len(trips_with("406", "남해공용터미널", "07:40")), 0)

    def test_yeonjuk_stops_for_101_1235_and_406_0650(self):
        with self.subTest(pattern="101-loop-1235"):
            pattern = self.patterns["101-loop-1235"]
            trips = [t for t in self.trips if t["pattern"] == "101-loop-1235"]
            self.assertEqual(len(trips), 1)
            self.assertEqual(time_at(trips[0], pattern, "연죽마을앞"), "12:44")
            self.assertNotIn("연죽", pattern["stops"])

        with self.subTest(pattern="406-in-0650"):
            self.assertIn("406-in-0650", self.patterns)
            pattern = self.patterns["406-in-0650"]
            self.assertEqual(pattern["stops"], self.patterns["406-in"]["stops"])
            trips = [t for t in self.trips if t["pattern"] == "406-in-0650"]
            self.assertEqual(len(trips), 1)
            self.assertEqual(time_at(trips[0], pattern, "가천다랭이"), "06:50")
            self.assertEqual(time_at(trips[0], pattern, "연죽"), "07:27")
            self.assertEqual(time_at(trips[0], pattern, "남해공용터미널"), "07:43")

    def test_meta(self):
        meta = self.data["meta"]
        self.assertEqual(meta["contact"], "남흥여객 055-863-3506")
        self.assertEqual(
            [(s["line"], s["revision"]) for s in meta["sources"]],
            [("설천선", "2025.12.22"), ("남면선", "2025.10"), ("서면선", "2025.10"), ("고현선", "2025.10"),
             ("상주·미조선", "2025.12"), ("은점·미조선", "2025.10"),
             ("창선선-1", "2026.08"), ("창선선-2", "2025.10")],
        )
        for s in meta["sources"]:
            self.assertTrue(s["url"].startswith("https://www.namhae.go.kr/tour/_res/tour/img/sub/bus_time_img0"))


if __name__ == "__main__":
    unittest.main()
