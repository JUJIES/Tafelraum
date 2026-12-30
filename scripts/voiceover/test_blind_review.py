from copy import deepcopy
import unittest

from blind_review import summarize


class BlindReviewTest(unittest.TestCase):
    def setUp(self):
        rows = dict(a=dict(x=1,y=2,c=0,r=1), b=dict(x=0,y=1,c=3,r=0))
        self.rounds = dict(blind=rows, assisted=deepcopy(rows))

    def result(self):
        return summarize(self.rounds, {"c":0}, {"r":"x"})

    def test_controls_and_repeats_are_not_extra_votes(self):
        self.rounds["assisted"]["a"]["y"] = 1
        result = self.result()
        self.assertEqual(result["blind"]["cases"], 2)
        self.assertEqual(result["blind"]["controls"], {"c":1})
        self.assertEqual(result["blind"]["consistentRepeats"], {"r":2})
        self.assertEqual(result["blind"]["pairwiseReview"], [1,2])
        self.assertEqual(result["assisted"]["pairwiseReview"], [2,2])
        self.assertEqual(result["changes"]["a"], ["y"])

    def test_incomplete_round(self):
        del self.rounds["assisted"]["a"]["x"]
        with self.assertRaises(ValueError):
            self.result()

    def test_invalid_votes(self):
        for v in (False, 5, "1"):
            self.rounds["blind"]["a"]["x"] = v
            with self.assertRaises(ValueError):
                self.result()

    def test_repeated_control(self):
        with self.assertRaises(ValueError):
            summarize(self.rounds, {"c":0}, {"r":"c"})
