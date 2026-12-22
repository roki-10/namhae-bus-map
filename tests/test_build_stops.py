"""Coordinate builder contract tests; fixtures stay inside build/tmp/."""

import csv
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from collections import Counter

ROOT = Path(__file__).resolve().parent.parent
STATION_CSV = ROOT / "stops_download" / "station20261109.csv"
SPEC = importlib.util.spec_from_file_location(
    "build_stops", ROOT / "scripts" / "build_stops.py"
)
BUILDER = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(BUILDER)
build_stops = BUILDER.build_stops

FIELDS = [
    "정류장번호", "정류장명", "위도", "경도", "정보수집일",
    "모바일단축번호", "도시코드", "도시명", "관리도시명",
]


class BuildStopsTest(unittest.TestCase):
    def setUp(self):
        temporary_root = ROOT / "build" / "tmp"
        temporary_root.mkdir(parents=True, exist_ok=True)
        self.directory = tempfile.TemporaryDirectory(dir=temporary_root)
        self.addCleanup(self.directory.cleanup)
        self.folder = Path(self.directory.name)

    def build(self, rows, stops=None, aliases=None, patterns=None, approx=None):
        csv_path = self.folder / "stations.csv"
        with csv_path.open("w", encoding="cp949", newline="") as stream:
            writer = csv.DictWriter(stream, fieldnames=FIELDS)
            writer.writeheader()
            for index, row in enumerate(rows):
                name, lat, lng, *city = row
                writer.writerow({
                    "정류장번호": str(index), "정류장명": name,
                    "위도": lat, "경도": lng,
                    "모바일단축번호": str(1000 + index),
                    "도시명": city[0] if city else "경상남도 남해군",
                })
        names_path = self.folder / "names.json"
        names_path.write_text(json.dumps(aliases or {}, ensure_ascii=False), encoding="utf-8")
        timetables_path = self.folder / "timetables.json"
        timetables_path.write_text(json.dumps({"patterns": patterns or {
            "test": {"line": "상주·미조선", "stops": stops}
        }}, ensure_ascii=False), encoding="utf-8")
        if approx is None:
            return build_stops(csv_path, names_path, timetables_path)
        approx_path = self.folder / "approx.json"
        approx_path.write_text(json.dumps(approx, ensure_ascii=False), encoding="utf-8")
        return build_stops(csv_path, names_path, timetables_path, approx_path=approx_path)

    def test_csv_ids_pin_rows(self):
        rows = [("X", 34.71, 128.00), ("X", 34.90, 128.02), ("A", 34.70, 128.00)]

        def coordinates(mapping):
            result = self.build(rows, ["A", "X(b)"], {"X(b)": mapping})
            stop = next(s for s in result if s["id"] == "X(b)")
            return stop["lat"], stop["lng"]

        self.assertEqual(coordinates(["X"]), (34.71, 128.00))
        self.assertEqual(coordinates({"csv_ids": ["1001"]}), (34.90, 128.02))
        self.assertEqual(coordinates({"csv_ids": ["1000", "1001"]}), (34.805, 128.01))
        with self.assertRaisesRegex(ValueError, "9999"):
            coordinates({"csv_ids": ["1001", "9999"]})

    def test_approx_entry_uses_midpoint(self):
        anchors = [("A", 34.0, 128.0), ("C", 34.002, 128.002)]
        for extra in ([], [("B", 34.8, 128.1)]):
            with self.subTest(csv_has_b=bool(extra)):
                result = self.build(anchors + extra, ["A", "B", "C"],
                                    approx={"B": {"between": ["A", "C"]}})
                stops = {s["id"]: s for s in result}
                b = stops["B"]
                self.assertEqual((b["lat"], b["lng"]), (34.001, 128.001))
                self.assertIs(b["located"], True)
                self.assertIs(b["approx"], True)
                self.assertNotIn("approx", stops["A"])
                self.assertNotIn("approx", stops["C"])

    def test_merges_pair(self):
        result = self.build([
            ("상주", 34.7200, 127.9800),
            ("상주", 34.7210, 127.9820),
        ], ["상주"])
        self.assertEqual(result, [{
            "id": "상주", "name": "상주", "lat": 34.7205, "lng": 127.981,
            "located": True, "lines": ["상주·미조선"], "aliases": ["상주"],
        }])

    def test_far_candidate_names(self):
        _Candidate = BUILDER._Candidate
        far_candidate_names = BUILDER.far_candidate_names
        a = _Candidate((34.7000, 127.9000), True)
        b = _Candidate((34.7005, 127.9005), True)   # a에서 약 70 m
        c = _Candidate((34.8000, 127.9000), True)   # a에서 약 11 km
        self.assertEqual(far_candidate_names({"가": [a, b], "나": [a, c]}), ["나"])

    def test_far_same_name_not_merged(self):
        result = self.build([
            ("이전", 34.70, 128.00),
            ("CSV후보", 34.71, 128.00),
            ("CSV후보", 34.90, 128.00),
        ], ["이전", "표기"], {"표기": ["CSV후보"]})
        stop = next(s for s in result if s["id"] == "표기")
        self.assertEqual((stop["lat"], stop["lng"]), (34.71, 128.00))

    def test_alias(self):
        result = self.build([
            ("남해공용터미널(시점)", 34.8418, 127.8981),
            ("남해공용터미널(종점)", 34.8412, 127.8987),
        ], ["남해공용터미널"], {"남해공용터미널": [
            "남해공용터미널(시점)", "남해공용터미널(종점)"
        ]})
        self.assertEqual(len(result), 1)
        self.assertEqual(result[0]["aliases"], ["남해공용터미널"])
        self.assertEqual((result[0]["lat"], result[0]["lng"]), (34.8415, 127.8984))

    def test_unlocated_stops_kept(self):
        result = self.build([], ["미확인"])
        self.assertEqual(result, [{
            "id": "미확인", "name": "미확인", "lat": None, "lng": None,
            "located": False, "lines": ["상주·미조선"], "aliases": ["미확인"],
        }])

    @unittest.skipUnless(STATION_CSV.is_file(), "Official station CSV is not available")
    def test_every_pattern_stop_present(self):
        result = build_stops(STATION_CSV, ROOT / "data" / "stop-names.json",
                             ROOT / "data" / "timetables.json")
        patterns = json.loads((ROOT / "data" / "timetables.json").read_text(
            encoding="utf-8"))["patterns"]
        printed = {name for p in patterns.values() for name in p["stops"]}
        alias_counts = Counter(alias for s in result for alias in s["aliases"])
        self.assertEqual(alias_counts, Counter({name: 1 for name in printed}))
        self.assertEqual([s["id"] for s in result], sorted(s["id"] for s in result))
        for stop in result:
            with self.subTest(stop=stop["id"]):
                self.assertEqual(set(stop), {
                    "id", "name", "lat", "lng", "located", "lines", "aliases"
                })
                self.assertEqual(stop["name"], stop["id"])
                self.assertIn(stop["id"], stop["aliases"])
                self.assertEqual(stop["aliases"], sorted(set(stop["aliases"])))
                self.assertEqual(stop["lines"], sorted({
                    p["line"] for p in patterns.values()
                    if set(p["stops"]) & set(stop["aliases"])
                }))
                if stop["located"]:
                    self.assertIsInstance(stop["lat"], float)
                    self.assertIsInstance(stop["lng"], float)
                    self.assertTrue(34.6 < stop["lat"] < 35.0)
                    self.assertTrue(127.8 < stop["lng"] < 128.1)
                    self.assertEqual(stop["lat"], round(stop["lat"], 6))
                    self.assertEqual(stop["lng"], round(stop["lng"], 6))
                else:
                    self.assertIsNone(stop["lat"])
                    self.assertIsNone(stop["lng"])

    def test_same_place_names_merge(self):
        # 0.0009 degrees latitude is about 100 m; 0.0018 is about 200 m.
        result = self.build([
            ("수산", 34.8500, 128.0100),
            ("수산리앞", 34.8509, 128.0100),
            ("별도", 34.8527, 128.0100),
        ], patterns={
            "a": {"line": "상주·미조선", "stops": ["수산", "별도"]},
            "b": {"line": "창선선", "stops": ["수산리앞", "별도"]},
        })
        self.assertEqual(len(result), 2)
        merged = next(s for s in result if s["id"] == "수산")
        self.assertEqual(merged["aliases"], ["수산", "수산리앞"])
        self.assertEqual(merged["lines"], ["상주·미조선", "창선선"])
        self.assertEqual(next(s for s in result if s["id"] == "별도")["aliases"], ["별도"])

    def test_uses_both_previous_and_next_located_neighbors(self):
        # The western candidate wins on the previous neighbor alone;
        # considering the next located neighbor selects the northern one.
        result = self.build([
            ("이전", 34.70, 128.0),
            ("후보", 34.70, 127.99),
            ("후보", 34.71, 128.0),
            ("다음", 34.72, 128.0),
        ], ["이전", "중간", "누락", "다음"], {"중간": ["후보"]})
        middle = next(s for s in result if s["id"] == "중간")
        self.assertEqual((middle["lat"], middle["lng"]), (34.71, 128.0))

    def test_uses_next_neighbor_when_previous_is_unlocated(self):
        result = self.build([
            ("후보", 34.70, 128.0), ("후보", 34.90, 128.0),
            ("다음", 34.91, 128.0),
        ], ["누락", "중간", "다음"], {"중간": ["후보"]})
        self.assertEqual(next(s for s in result if s["id"] == "중간")["lat"], 34.9)

    def test_only_allowed_cities_and_valid_coordinates(self):
        result = self.build([
            ("대상", 34.8, 128.0, "경상남도 사천시"),
            ("대상", 34.801, 128.0, "경상남도 진주시"),
            ("외부", 34.82, 128.0, "경상남도 진주시"),
            ("빈좌표", "", ""), ("비정상", "nan", 128.0),
            ("범위밖", 95, 128.0),
        ], ["대상", "외부", "빈좌표", "비정상", "범위밖"])
        self.assertEqual(next(s for s in result if s["id"] == "대상")["lat"], 34.8)
        self.assertEqual({s["id"] for s in result if not s["located"]},
                         {"외부", "빈좌표", "비정상", "범위밖"})

    def test_unanchored_ambiguity_is_unlocated(self):
        result = self.build([
            ("동명", 34.7, 128.0), ("동명", 34.9, 128.0),
        ], ["동명", "누락"])
        self.assertFalse(next(s for s in result if s["id"] == "동명")["located"])

    def test_tie_prefers_namhae_cluster(self):
        # Both centers lie between the neighbors, making their route sums
        # almost equal. The Sacheon center on the straight path scores best.
        result = self.build([
            ("이전", 34.70, 128.00), ("다음", 34.72, 128.00),
            ("동명", 34.705, 128.000, "경상남도 사천시"),
            ("동명", 34.715, 128.001, "경상남도 남해군"),
        ], ["이전", "동명", "다음"])
        stop = next(s for s in result if s["id"] == "동명")
        self.assertTrue(stop["located"])
        self.assertEqual((stop["lat"], stop["lng"]), (34.715, 128.001))

    def test_wide_tie_is_unlocated(self):
        # Centers are about 1.1 km apart with near-equal route sums.
        result = self.build([
            ("이전", 34.70, 128.00), ("다음", 34.72, 128.00),
            ("동명", 34.705, 128.000), ("동명", 34.715, 128.001),
        ], ["이전", "동명", "다음"])
        stop = next(s for s in result if s["id"] == "동명")
        self.assertFalse(stop["located"])
        self.assertIsNone(stop["lat"])
        self.assertIsNone(stop["lng"])

    def test_compact_tie_picks_best(self):
        # Centers are >300 m apart (two clusters) but <500 m apart. The
        # northern one has a slightly shorter route sum and must win.
        result = self.build([
            ("이전", 34.70, 128.00), ("다음", 34.72, 128.00),
            ("동명", 34.708, 128.001), ("동명", 34.712, 128.000),
        ], ["이전", "동명", "다음"])
        stop = next(s for s in result if s["id"] == "동명")
        self.assertTrue(stop["located"])
        self.assertEqual((stop["lat"], stop["lng"]), (34.712, 128.0))

    def test_region_qualified_names_stay_separate(self):
        result = self.build([
            ("초양", 34.82, 127.93), ("초양", 34.92, 128.04),
            ("섬호", 34.83, 127.92), ("단항", 34.91, 128.03),
        ], aliases={"초양(남해)": ["초양"], "초양(사천)": ["초양"]},
            patterns={
                "a": {"line": "창선선", "stops": ["섬호", "초양(남해)"]},
                "b": {"line": "창선선", "stops": ["단항", "초양(사천)"]},
            })
        self.assertEqual(len(result), 4)
        self.assertEqual(next(s for s in result if s["id"] == "초양(남해)")["lat"], 34.82)
        self.assertEqual(next(s for s in result if s["id"] == "초양(사천)")["lat"], 34.92)

    def test_canonical_name_uses_pattern_count_then_length(self):
        result = self.build([
            ("단항", 34.9, 128.0), ("단항마을", 34.9005, 128.0),
        ], patterns={
            "a": {"line": "창선선", "stops": ["단항", "단항", "단항마을"]},
            "b": {"line": "창선선", "stops": ["단항마을"]},
        })
        self.assertEqual(len(result), 1)
        self.assertEqual(result[0]["id"], "단항마을")
        self.assertEqual(result[0]["name"], "단항마을")
        self.assertEqual(result[0]["aliases"], ["단항", "단항마을"])

    def test_nearby_names_do_not_chain_beyond_150m(self):
        result = self.build([
            ("가", 34.8500, 128.0), ("나", 34.8509, 128.0),
            ("다", 34.8518, 128.0),
        ], ["가", "나", "다"])
        self.assertEqual(len(result), 2)
        self.assertFalse(any({"가", "다"} <= set(s["aliases"]) for s in result))

    @unittest.skipUnless(STATION_CSV.is_file(), "Official station CSV is not available")
    def test_real_solli_and_bonchon_matches(self):
        result = build_stops(STATION_CSV,
                             ROOT / "data" / "stop-names.json",
                             ROOT / "data" / "timetables.json")
        by_alias = {alias: s for s in result for alias in s["aliases"]}
        # The supplied CSV has literal 설리(쏠비치) rows, distinct from 설리.
        self.assertEqual((by_alias["설리(쏠비치)"]["lat"],
                          by_alias["설리(쏠비치)"]["lng"]), (34.705545, 128.023214))
        self.assertEqual((by_alias["설리정류장"]["lat"],
                          by_alias["설리정류장"]["lng"]), (34.705769, 128.025634))
        self.assertEqual((by_alias["본촌"]["lat"], by_alias["본촌"]["lng"]),
                         (34.715165, 128.04341))


if __name__ == "__main__":
    unittest.main()
