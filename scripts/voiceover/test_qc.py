import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
import wave

import numpy as np

from qc import RATE, compare, measure, review


def tone(hz=220, amplitude=10000):
    return (amplitude * np.sin(np.arange(RATE) * 2 * np.pi * hz / RATE)).astype("<i2")


class ReviewTest(unittest.TestCase):
    def test_silence_is_valid_json(self):
        clip = measure(np.zeros(RATE + 12, dtype="<i2"))
        self.assertEqual(clip["silenceMs"], 1000.5)
        for key in ("pitchHz", "lufs", "truePeakDbtp"):
            self.assertIsNone(clip[key])
        self.assertIn("high-silence", clip["warnings"])
        json.dumps(clip, allow_nan=False)

    def test_full_scale(self):
        samples = tone()
        samples[:2] = [-32768, 32767]
        clip = measure(samples)
        self.assertEqual(clip["clippedSamples"], 2)
        self.assertIn("check-start", clip["warnings"])
        self.assertIn("check-end", clip["warnings"])
        self.assertIn("full-scale-samples", clip["warnings"])
        self.assertIn("high-true-peak", clip["warnings"])

    def test_optional_cosine_similarity(self):
        clips = [dict(lufs=None, pitchHz=None, speakerSimilarity=None, warnings=[]) for _ in range(3)]
        vectors = {i: np.array(v) for i, v in enumerate([[1, 0], [1, 0], [0, 1]])}
        report = compare(clips, vectors)
        self.assertEqual(report["medians"]["speakerSimilarity"], 1)
        self.assertEqual(clips[-1]["speakerSimilarity"], 0)
        self.assertIn("speaker-outlier", clips[-1]["warnings"])

    def test_rendered_audio_and_outliers(self):
        with TemporaryDirectory() as tmp:
            directory = Path(tmp)
            cues = []
            for i, samples in enumerate([tone(), tone(), tone(330, 1000)]):
                name = f"cue{i}"
                cues.append(dict(id=name, start=i * RATE, end=(i + 1) * RATE))
                with wave.open(str(directory / (name + ".wav")), "wb") as file:
                    file.setparams((1, 2, RATE, 0, "NONE", ""))
                    file.writeframes(samples.tobytes())
            edit = directory / "edit.json"
            edit.write_text(json.dumps(dict(cues=cues)))
            first, _, last = review(directory)["clips"]
            self.assertAlmostEqual(first["pitchHz"], 220, delta=1)
            self.assertAlmostEqual(first["truePeakDbtp"], -10.3, delta=0.2)
            self.assertAlmostEqual(first["lufs"], -14.2, delta=0.5)
            self.assertIsNone(first["speakerSimilarity"])
            self.assertIn("pitch-outlier", last["warnings"])
            self.assertIn("loudness-outlier", last["warnings"])
            cues[0]["end"] -= 1
            edit.write_text(json.dumps(dict(cues=cues)))
            with self.assertRaisesRegex(ValueError, "length mismatch"):
                review(directory)


if __name__ == "__main__":
    unittest.main()
