import unittest
from app.services.scoring import assess, band, WEIGHTS


def cand(score, peak=None, error=None):
    c = {"full_name": "o/r", "score": score, "matches": [{"metrics": {"combined": peak if peak is not None else score}}]}
    if error:
        c = {"full_name": "o/r", "error": error, "score": 0, "matches": []}
    return c


class ScoringTests(unittest.TestCase):
    def test_weights_sum_to_one(self):
        self.assertAlmostEqual(sum(WEIGHTS.values()), 1.0)

    def test_exact_copy_scores_near_zero(self):
        a = assess([cand(100)] * 3, {}, 10)
        self.assertEqual(a["authenticity_score"], 0.0)
        self.assertEqual(a["band_key"], "duplicate")

    def test_unrelated_scores_high(self):
        a = assess([cand(15), cand(12), cand(10)], {}, 10)
        self.assertGreater(a["authenticity_score"], 80)
        self.assertEqual(a["band_key"], "low")

    def test_single_copied_file_pulls_score_down(self):
        base = assess([cand(20), cand(18), cand(15)], {}, 10)["authenticity_score"]
        one_file = assess([cand(20, peak=98), cand(18), cand(15)], {}, 10)["authenticity_score"]
        self.assertLess(one_file, base - 15)

    def test_no_usable_candidates_is_insufficient_evidence_not_100(self):
        for cs in ([], [cand(0, error="clone failed")]):
            a = assess(cs, {}, 10)
            self.assertIsNone(a["authenticity_score"])
            self.assertEqual(a["band"], "Insufficient evidence")
            self.assertEqual(a["confidence"], "Low")

    def test_confidence_rises_with_evidence(self):
        few = assess([cand(20)], {"minilm": "disabled"}, 2)["confidence"]
        many = assess([cand(20)] * 7, {"minilm": "loaded", "graphcodebert": "loaded"}, 20)["confidence"]
        self.assertEqual(few, "Low")
        self.assertEqual(many, "High")

    def test_band_edges(self):
        self.assertEqual(band(70)[0], "low")
        self.assertEqual(band(69.9)[0], "moderate")
        self.assertEqual(band(45)[0], "moderate")
        self.assertEqual(band(20)[0], "high")
        self.assertEqual(band(19.9)[0], "duplicate")


class DemoReportTests(unittest.TestCase):
    def test_demo_report_matches_scoring_code(self):
        import json, os
        path = os.path.join(os.path.dirname(__file__), "..", "app", "static", "demo_report.json")
        with open(path, encoding="utf-8") as f:
            r = json.load(f)
        fresh = assess(r["candidates"], r["similarity_window"]["model_status"], r["target"]["files_analysed"])
        for k in ("authenticity_score", "overlap_index", "band", "confidence", "components"):
            self.assertEqual(r["assessment"][k], fresh[k], k)
        self.assertTrue(r["demo"])


if __name__ == "__main__":
    unittest.main()
