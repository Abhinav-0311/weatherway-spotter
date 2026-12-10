import json
from datetime import UTC, datetime
from unittest.mock import patch

from django.test import SimpleTestCase

from .providers import parse_route
from .scoring import METER_PER_MILE, Route, TrackPoint, checkpoints, classify, recommend, score_route


class RiskTests(SimpleTestCase):
    def test_wind_boundaries_and_strict_load_thresholds(self):
        for wind, load, expected in [
            (24.99, 0, 0), (25, 0, 1), (34.99, 0, 1), (35, 40_000, 2), (35, 40_001, 3),
            (44.99, 40_001, 3), (45, 30_000, 3), (45, 30_001, 4), (54.99, 0, 3), (55, 0, 4),
        ]:
            with self.subTest(wind=wind, load=load):
                self.assertEqual(classify((wind, 0, 0), load)[0], expected)

    def test_precipitation_boundaries(self):
        for rain, expected in [(0.099, 0), (.1, 1), (.25, 2), (.50, 3), (1.0, 3), (1.01, 4)]:
            self.assertEqual(classify((0, rain, 0), 0)[0], expected)
        for snow, expected in [(.49, 0), (.5, 1), (1, 2), (2, 3), (3, 3), (3.01, 4)]:
            self.assertEqual(classify((0, 0, snow), 0)[0], expected)
        self.assertEqual(classify((30, .35, 2.1), 0), (3, "Snow"))
        self.assertIsNone(classify((None, 0, 0), 0)[0])

    def test_checkpoint_eta_uses_local_route_progress(self):
        route = Route("Test", [
            TrackPoint((0, 0), 0, 0), TrackPoint((1, 0), 10 * METER_PER_MILE, 1800),
            TrackPoint((2, 0), 30 * METER_PER_MILE, 3600),
        ])
        samples = checkpoints(route, 25)
        self.assertEqual([point.meters / METER_PER_MILE for point in samples], [0, 25, 30])
        self.assertEqual(samples[1].seconds, 3150)
        departure = datetime(2026, 12, 10, tzinfo=UTC)
        score = score_route(route, "0", samples, departure, 0,
                            lambda _, eta: (49 if eta == departure else 5, 0, 0))
        self.assertEqual(score["checkpoints"][1]["eta"], "2026-12-10T00:52:30+00:00")
        self.assertAlmostEqual(sum(score["riskMiles"]), 30)
        self.assertAlmostEqual(score["riskMiles"][3], 12.5)
        self.assertAlmostEqual(score["averageRisk"], 1.25)

    def test_recommendation_is_lexicographic_and_excludes_blocked_or_unknown(self):
        def route(route_id, severe, high, average, time, blocked=0, unknown=0):
            return {"id": route_id, "riskMiles": [10, 0, high, severe, blocked],
                    "averageRisk": average, "unknownMiles": unknown, "seconds": time}

        safest = route("safest", 0, 12, 2, 8000)
        faster = route("faster", 1, 0, 1, 5400)
        blocked = route("blocked", 0, 0, 0, 100, blocked=1)
        incomplete = route("unknown", 0, 0, None, 100, unknown=1)
        self.assertEqual(recommend([faster, safest, blocked, incomplete])["id"], "safest")
        self.assertIsNone(recommend([blocked, incomplete])["id"])
        self.assertEqual(recommend([route("a", 2, 4, 1, 100), route("b", 2, 3, 2, 200)])["id"], "b")
        self.assertEqual(recommend([route("a", 2, 4, 1, 200), route("b", 2, 4, 2, 100)])["id"], "a")
        self.assertEqual(recommend([route("a", 2, 4, 1, 200), route("b", 2, 4, 1, 100)])["id"], "b")

    def test_sparse_tomtom_progress_is_interpolated(self):
        route = parse_route({
            "legs": [{"points": [
                {"latitude": 0, "longitude": 0}, {"latitude": 0, "longitude": 1},
                {"latitude": 0, "longitude": 2}, {"latitude": 0, "longitude": 3},
            ]}],
            "progress": [
                {"pointIndex": 0, "distanceInMeters": 0, "travelTimeInSeconds": 0},
                {"pointIndex": 2, "distanceInMeters": 200_000, "travelTimeInSeconds": 8000},
                {"pointIndex": 3, "distanceInMeters": 300_000, "travelTimeInSeconds": 10_000},
            ],
        }, "Route A")
        self.assertAlmostEqual(route.track[1].meters, 100_000)
        self.assertAlmostEqual(route.track[1].seconds, 4000)
        self.assertEqual(route.track[-1].meters, 300_000)


class ApiTests(SimpleTestCase):
    def plan(self, **changes):
        payload = {"demo": True, "departure": "2026-12-10T16:00:00Z", "load": 34000, "spacing": 25}
        return self.client.post("/api/plan/", json.dumps(payload | changes), content_type="application/json")

    def test_example_runs_from_http_entry_point(self):
        response = self.plan()
        self.assertEqual(response.status_code, 200)
        plan = response.json()
        self.assertEqual(len(plan["routes"]), 3)
        self.assertTrue(plan["demo"])
        self.assertTrue(all(len(point["risks"]) == 49 for point in plan["forecast"]))
        self.assertGreater(plan["routes"][0]["riskMiles"][4], 0)
        self.assertEqual(plan["recommendation"]["id"], "1")
        light = self.plan(load=30000).json()
        self.assertEqual(light["routes"][0]["riskMiles"][4], 0)
        self.assertGreater(light["routes"][0]["riskMiles"][3], 0)

    def test_validation_and_missing_live_key(self):
        self.assertEqual(self.plan(spacing=30).status_code, 400)
        self.assertEqual(self.plan(load="100").status_code, 400)
        self.assertEqual(self.plan(departure="2026-12-10T16:00").status_code, 400)
        with patch.dict("os.environ", {"TOMTOM_API_KEY": ""}):
            response = self.plan(demo=False, origin="Denver", destination="Boulder",
                                 departure=datetime.now(UTC).isoformat())
        self.assertEqual(response.status_code, 503)
