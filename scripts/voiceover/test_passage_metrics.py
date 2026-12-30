from hashlib import sha256
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
import wave

import numpy as np

from passage_metrics import RATE, review
from test_qc import tone


class PassageTest(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.manifest = Path(tmp.name) / "manifest.json"
        self.manifest.write_text(json.dumps({
            "reference": "goal.wav",
            "blocks": [[{"id": "a1", "file": "a.wav"}], [{"id": "b1", "file": "goal.wav"}]],
        }))
        self.write("goal.wav", np.tile(tone(), 6))

    def write(self, name, samples, rate=RATE):
        with wave.open(str(self.manifest.parent / name), "wb") as wav:
            wav.setparams((1, 2, rate, 0, "NONE", ""))
            wav.writeframes(samples.tobytes())

    @patch("passage_metrics.speaker_vector")
    def test_fixed_reference_and_weakest_boundary(self, vector):
        self.write("a.wav", np.concatenate([np.tile(tone(hz), 6) for hz in (110, 150, 200)]))
        vector.side_effect = np.array([[1, 0], [1, 0], [0, 1], [0, -1], [0.6, 0.8], [1, 0]])
        report = review(self.manifest, None)
        json.dumps(report, allow_nan=False)
        [[a], [b]] = report["blocks"]
        self.assertEqual(report["referenceSha256"], sha256((self.manifest.parent / "goal.wav").read_bytes()).hexdigest())
        self.assertEqual(a["sha256"], sha256((self.manifest.parent / "a.wav").read_bytes()).hexdigest())
        self.assertEqual(b["sha256"], report["referenceSha256"])
        self.assertEqual((a["id"], a["reference"], a["internal"]), ("a1", 0.6, -1))
        self.assertEqual((a["entry"], a["exit"]), ([1, 0], [0, -1]))
        self.assertEqual([w["startSeconds"] for w in a["windows"]], [0, 6, 12])
        self.assertEqual([w["previous"] for w in a["windows"]], [None, 0, -1])
        self.assertEqual([w["reference"] for w in a["windows"]], [1, 0, 0])
        self.assertEqual([round(w["pitchHz"]) for w in a["windows"]], [110, 150, 200])
        self.assertEqual((b["reference"], b["internal"]), (1, 1))
        self.assertEqual(b["entry"], b["exit"])

    @patch("passage_metrics.speaker_vector", return_value=np.array([1., 0.]))
    def test_reject_invalid_or_silent_audio(self, vector):
        self.write("a.wav", tone(), 16000)
        with self.assertRaisesRegex(ValueError, "24 kHz"):
            review(self.manifest, None)
        self.write("a.wav", np.zeros(RATE, dtype="<i2"))
        with self.assertRaisesRegex(ValueError, "Unvoiced window"):
            review(self.manifest, None)
        vector.return_value = None
        with self.assertRaisesRegex(ValueError, "No speaker embedding"):
            review(self.manifest, None)


if __name__ == "__main__":
    unittest.main()
