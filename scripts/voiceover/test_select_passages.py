import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest

from select_passages import select


def take(key, **changes):
    return {"id": key, "reference": 1, "internal": 1,
            "entry": [1, 0], "exit": [1, 0], **changes}


class SelectionTest(unittest.TestCase):
    def test_future_join_changes_previous_choice(self):
        blocks = [[take("a")],
                  [take("b", exit=[-1, 0]), take("c", reference=.9, exit=[4, 3]),
                   take("d", entry=[0, 1])],
                  [take("e", entry=[2, 0])]]
        result = select({"blocks": blocks})
        self.assertEqual(result["selected"], ["a", "c", "e"])
        self.assertEqual(result["joins"], [1, .8])
        self.assertAlmostEqual(result["score"], 1 - (.05 / 8) ** .5)

    def test_weak_internal_match_outweighs_higher_mean(self):
        result = select({"blocks": [[take("a", internal=.6),
                                     take("b", reference=.78, internal=.78)]]})
        self.assertEqual(result["selected"], ["b"])
        self.assertAlmostEqual(result["score"], .78)

    def test_ties_keep_input_order(self):
        result = select({"blocks": [[take("z"), take("a")]]})
        self.assertEqual(result, {"selected": ["z"], "joins": [], "score": 1})

    def test_invalid_metrics(self):
        bad = [None, {}, take(" "), take("a"), take("b", internal=True),
               take("b", reference=1.1), take("b", internal=-1.1),
               take("b", entry=[]), take("b", exit=[0, 0]),
               take("b", entry=[1]), take("b", exit=[float("inf"), 1]),
               take("b", reference=float("nan"))]
        for block in [None, [], [take(k) for k in "bcde"], *([x] for x in bad)]:
            with self.subTest(block=block), self.assertRaises(ValueError):
                select({"blocks": [[take("a")], block]})
        for metrics in [None, {}, {"blocks": []}]:
            with self.assertRaises(ValueError):
                select(metrics)

    def test_command(self):
        with TemporaryDirectory() as directory:
            path = Path(directory) / "metrics.json"
            path.write_text(json.dumps({"blocks": [[take("a")], [take("b")]]}))
            script = Path(__file__).with_name("select_passages.py")
            output = subprocess.check_output([sys.executable, "-B", script, path])
            self.assertEqual(json.loads(output),
                             {"selected": ["a", "b"], "joins": [1], "score": 1})
