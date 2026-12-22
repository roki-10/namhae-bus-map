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
    "301", "302", "303", "304", "305", "306",
    "060", "401", "402", "403", "404", "405", "406", "407", "408",
    "101", "102",
    "050", "201-1", "201-2", "202", "203", "204",
    "500", "501", "502", "503", "504",
    "030", "601", "602", "603", "700",
    "701", "040", "802", "803", "804", "805", "806", "194", "801",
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


def km(a, b):  # 하버사인, 지구 반지름 6371 km
    lat_a, lng_a = map(math.radians, (a["lat"], a["lng"]))
    lat_b, lng_b = map(math.radians, (b["lat"], b["lng"]))
    hav = (math.sin((lat_b - lat_a) / 2) ** 2
           + math.cos(lat_a) * math.cos(lat_b)
           * math.sin((lng_b - lng_a) / 2) ** 2)
    return 2 * 6371 * math.asin(math.sqrt(min(1.0, hav)))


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


class TimetableDataTest(unittest.TestCase):
    FACTUAL_NOTES = {
        ("700-out", None), ("700-in", None), ("802-in-1220", None),
        ("805-loop-1725", None), (None, "감암"),
    }

    @classmethod
    def setUpClass(cls):
        cls.data = load()
        cls.patterns = cls.data["patterns"]
        cls.trips = cls.data["trips"]
        cls.stops = {s["id"]: s for s in json.loads(
            (ROOT / "data" / "stops.json").read_text(encoding="utf-8")
        )}

    def trip_label(self, i, trip):
        return f"trip #{i} ({trip.get('pattern')}, first {trip['times'][0]})"

    def test_line_pins(self):
        for line, pins in LINE_PINS.items():
            for route, first, last in pins:
                with self.subTest(line=line, route=route, first=first):
                    found = [t for t in self.trips
                             if self.patterns[t["pattern"]]["line"] == line
                             and self.patterns[t["pattern"]]["route"] == route
                             and printed_span(t) == (first, last)]
                    self.assertEqual(len(found), 1)

    def test_cross_image_trips_merged(self):
        def trips_with(route, stop, time):
            return [t for t in self.trips if self.patterns[t["pattern"]]["route"] == route
                    and time_at(t, self.patterns[t["pattern"]], stop) == time]
        self.assertEqual(len(trips_with("407", "남해공용터미널", "19:05")), 1)
        self.assertEqual(len(trips_with("406", "남해공용터미널", "07:43")), 1)
        self.assertEqual(len(trips_with("406", "남해공용터미널", "07:40")), 0)

    def test_through_services(self):
        rules = self.data["meta"].get("through")
        self.assertCountEqual(rules or [], [
            {"stop": "지족", "from": "700-out", "to": "802-out"},
            {"stop": "지족", "from": "802-in-1220", "to": "700-in"},
            {"stop": "지족", "from": "805-loop-1725", "to": "700-in"},
        ])
        links = []
        for rule in rules:
            stop, before, after = rule["stop"], rule["from"], rule["to"]
            self.assertIn(stop, self.stops)
            self.assertIn(before, self.patterns)
            self.assertIn(after, self.patterns)
            self.assertEqual(self.patterns[before]["stops"][-1], stop)
            self.assertEqual(self.patterns[after]["stops"][0], stop)
            departures = [t["times"][0] for t in self.trips if t["pattern"] == after]
            for trip in self.trips:
                if trip["pattern"] == before:
                    arrival = trip["times"][-1]
                    links.append((before, arrival, min(t for t in departures if t >= arrival)))
        self.assertCountEqual(links, [
            ("700-out", "05:32", "05:40"), ("700-out", "06:42", "07:00"),
            ("700-out", "12:27", "12:35"), ("802-in-1220", "12:47", "12:47"),
            ("802-in-1220", "18:17", "18:17"), ("805-loop-1725", "18:00", "18:00"),
        ])

    def test_601_1750_split(self):
        for pid, pattern in self.patterns.items():
            if pattern["line"] == "은점·미조선":
                self.assertNotIn("loop", pid)
        endpoints = []
        for trip in self.trips:
            pattern = self.patterns[trip["pattern"]]
            if pattern["route"] == "601":
                endpoints.append((pattern["stops"][0], trip["times"][0],
                                  pattern["stops"][-1], trip["times"][-1]))
        self.assertIn(("미조·사항", "17:00", "남해공용터미널", "17:50"), endpoints)
        self.assertIn(("남해공용터미널", "17:50", "미조·사항", "18:43"), endpoints)

    def test_030_samdong_separate(self):
        name = "삼동면사무소(030번)"
        for pid, pattern in self.patterns.items():
            if pattern["route"] == "030":
                self.assertIn(name, pattern["stops"], pid)
                self.assertNotIn("삼동면사무소", pattern["stops"], pid)
            else:
                self.assertNotIn(name, pattern["stops"], pid)
        self.assertIs(self.stops[name]["approx"], True)
        self.assertNotIn("approx", self.stops["삼동면사무소"])

    def test_wangji_split(self):
        dongheung, school = "왕지(동흥 쪽)", "왕지(양모리학교 쪽)"
        for pid, pattern in self.patterns.items():
            stops = pattern["stops"]
            self.assertNotIn("왕지", stops, pid)
            if pattern["route"] in ("303", "306"):
                self.assertIn(dongheung, stops, pid)
                self.assertNotIn(school, stops, pid)
            if pattern["route"] == "302" and pid != "302-in-0715":
                self.assertIn(school, stops, pid)
                self.assertNotIn(dongheung, stops, pid)
        for name, lat, lng in [(dongheung, 34.94092, 127.90520), (school, 34.93550, 127.90688)]:
            self.assertAlmostEqual(self.stops[name]["lat"], lat, delta=0.001)
            self.assertAlmostEqual(self.stops[name]["lng"], lng, delta=0.001)

    def test_0715_both_paths(self):
        pattern = self.patterns["302-in-0715"]
        regular = self.patterns["302-in"]["stops"]
        self.assertEqual(pattern["stops"], [
            "감암", "노량·충렬사", "수원늘", "왕지(양모리학교 쪽)", "문의·양모리학교",
            "왕지(동흥 쪽)", "동흥", "문의마을앞",
        ] + regular[regular.index("문의마을앞") + 1:])
        trips = [t for t in self.trips if t["pattern"] == "302-in-0715"]
        self.assertEqual(len(trips), 1)
        self.assertEqual(trips[0]["times"][:8], [
            "07:15", "07:20", None, None, None, "07:24", None, None,
        ])
        self.assertEqual(time_at(trips[0], pattern, "남양"), "07:29")

    def test_306_out_serves_suwonneul(self):
        stops = self.patterns["306-out"]["stops"]
        i = stops.index("왕지(동흥 쪽)")
        self.assertEqual(stops[i:i + 3], ["왕지(동흥 쪽)", "수원늘", "노량·충렬사"])
        trips = [t for t in self.trips if t["pattern"] == "306-out" and t["times"][0] == "11:00"]
        self.assertEqual(len(trips), 1)
        self.assertIsNone(trips[0]["times"][i + 1])

    def test_gamam_note_route_neutral(self):
        notes = self.data["meta"]["notes"]
        self.assertEqual([n["pattern"] for n in notes if n["stop"] == "감암"], [None])
        self.assertFalse(any((n["pattern"] or "").startswith("306-") for n in notes))

    def test_407_1905_skips_unconfirmed_village_stop(self):
        self.assertNotIn("연죽마을앞", self.patterns["407-loop"]["stops"])

    def test_408_2040_skips_mujigae(self):
        self.assertNotIn("무지개", self.patterns["408-in-2040"]["stops"])

    def test_sangga_approx_location(self):
        a, b, s = self.stops["덕월리"], self.stops["남구마을입구"], self.stops["상가"]
        self.assertEqual((s["located"], s["approx"]), (True, True))
        self.assertAlmostEqual(s["lat"], (a["lat"] + b["lat"]) / 2, places=6)
        self.assertAlmostEqual(s["lng"], (a["lng"] + b["lng"]) / 2, places=6)
        self.assertNotIn("approx", a)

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

    def test_consecutive_located_stops_are_close(self):
        by_alias = {alias: stop for stop in self.stops.values() for alias in stop["aliases"]}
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
        # 감암처럼 한 운행의 종점에서 다른 운행이 같은 시각에 출발하는 경우만 허용한다.
        visits = {}
        for i, trip in enumerate(self.trips):
            pattern = self.patterns[trip["pattern"]]
            stops = pattern["stops"]
            for j, (name, t) in enumerate(zip(stops, trip["times"])):
                if t is None:
                    continue
                key = (pattern["route"], name, t)
                position = "first" if j == 0 else "last" if j == len(stops) - 1 else "middle"
                visits.setdefault(key, []).append((i, position))
        for key, entries in visits.items():
            if len(entries) == 1:
                continue
            with self.subTest(key=key, entries=entries):
                self.assertCountEqual([position for _, position in entries], ["last", "first"])
                self.assertNotEqual(entries[0][0], entries[1][0])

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

    def test_806_gain_typo_fixed(self):
        trip = next(t for t in self.trips if t["pattern"] == "806-out")
        self.assertEqual(time_at(trip, self.patterns["806-out"], "가인"), "11:40")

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

    def test_only_factual_notes(self):
        pairs = [(n["pattern"], n["stop"]) for n in self.data["meta"]["notes"]]
        self.assertCountEqual(pairs, self.FACTUAL_NOTES)

    def test_factual_note_text(self):
        notes = self.data["meta"]["notes"]
        self.assertEqual({(n["pattern"], n["stop"]): n["text"] for n in notes}, {
            ("700-out", None): "지족에서 802번으로 바뀌어 창선으로 가요. 갈아타지 않아도 돼요.",
            ("700-in", None): "창선에서 802번이나 805번을 탔다면 갈아타지 않아도 돼요.",
            ("802-in-1220", None): "지족에서 700번으로 바뀌어 남해공용터미널로 가요. 갈아타지 않아도 돼요.",
            ("805-loop-1725", None): "장포를 돌아 지족에서 700번으로 바뀌어 남해공용터미널로 가요. 갈아타지 않아도 돼요.",
            (None, "감암"): "감암에서 바로 돌아 나가요. 돌아가는 버스는 노량에서 기다렸다가 출발해요.",
        })

    def test_notes_shape(self):
        notes = self.data["meta"]["notes"]
        self.assertIsInstance(notes, list)
        through_patterns = {"700-out", "700-in", "802-in-1220", "805-loop-1725"}
        all_stops = {s for p in self.patterns.values() for s in p["stops"]}
        for i, n in enumerate(notes):
            with self.subTest(note=i):
                fields = {"pattern", "stop", "text"}
                if n["pattern"] in through_patterns:
                    fields.add("through")
                    self.assertIs(n.get("through"), True)
                self.assertEqual(set(n), fields)
                self.assertIsInstance(n["text"], str)
                self.assertTrue(n["text"].strip())
                self.assertTrue(n["pattern"] is None or n["pattern"] in self.patterns, n)
                self.assertTrue(n["stop"] is None or n["stop"] in all_stops, n)

    def test_route_set(self):
        routes = {p["route"] for p in self.patterns.values()}
        self.assertEqual(routes, EXPECTED_ROUTES)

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
