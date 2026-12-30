from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
import wave

import numpy as np

from audition import audition
from passage_metrics import RATE, read_pcm
from select_passages import select


def take(key, entry, scores):
    windows = [dict(startSeconds=i * 6, seconds=6, reference=s, previous=.5 if i else None)
               for i, s in enumerate(scores)]
    return dict(id=key, entry=entry, exit=[1, 0], windows=windows,
                reference=.8, internal=.5 if len(scores) > 1 else 1)


class AuditionTest(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        self.manifest = root / "manifest.json"
        self.output = root / "review.wav"
        self.metrics = {"blocks": [[take("a", [1, 0], [.9, .2])], [take("b", [0, 1], [.8])]]}
        self.selection = select(self.metrics)
        self.manifest.write_text(json.dumps({"reference": "ref.wav", "blocks": [
            [{"id": key, "file": key + ".wav"}] for key in "ab"]}))
        for key, samples in [("a", [1, 2]), ("b", [3]), ("ref", [4])]:
            with wave.open(str(root / (key + ".wav")), "wb") as wav:
                wav.setparams((1, 2, RATE, 0, "NONE", ""))
                wav.writeframes(np.repeat(np.array(samples, dtype="<i2"), RATE * 6).tobytes())

        self.metrics["referenceSha256"] = sha256((root / "ref.wav").read_bytes()).hexdigest()
        for (item,) in self.metrics["blocks"]:
            item["sha256"] = sha256((root / (item["id"] + ".wav")).read_bytes()).hexdigest()

    def test_reject_same_length_replacements(self):
        for name in ("b.wav", "ref.wav"):
            with self.subTest(name=name):
                path = self.manifest.parent / name
                original = path.read_bytes()
                path.write_bytes(original[:-2] + bytes(2))
                with self.assertRaisesRegex(ValueError, "SHA-256"):
                    audition(self.manifest, self.metrics, self.selection, self.output)
                self.assertFalse(self.output.exists())
                path.write_bytes(original)

    def test_command_ranks_and_preserves_samples(self):
        root = self.manifest.parent
        metrics, selection = root / "metrics.json", root / "selection.json"
        metrics.write_text(json.dumps(self.metrics))
        selection.write_text(json.dumps(self.selection))
        output = subprocess.check_output([sys.executable, "-B", Path(__file__).with_name("audition.py"),
                                          self.manifest, metrics, selection, self.output, "--limit", "3"])
        report = json.loads(output)
        self.assertEqual(report["seconds"], 20)
        self.assertEqual([(c["kind"], c["startSeconds"], c["endSeconds"]) for c in report["clips"]],
                         [("join", 0, 6), ("reference", 6.5, 13.5), ("internal", 14, 20)])
        self.assertEqual([s["id"] for s in report["clips"][0]["sources"]], ["a", "b"])
        expected = np.repeat([2, 3, 0, 1, 2, 0, 1, 2], np.array([6, 6, 1, 2, 12, 1, 6, 6]) * (RATE // 2))
        np.testing.assert_array_equal(read_pcm(self.output), expected)

    def test_reject_stale_inputs_before_writing(self):
        with self.assertRaises(ValueError):
            audition(self.manifest, self.metrics, dict(self.selection, selected=["b", "a"]), self.output)
        with self.assertRaises(ValueError):
            audition(self.manifest, self.metrics, self.selection, self.output, 0)
        self.metrics["blocks"][0][0]["windows"][1]["seconds"] = 5
        with self.assertRaisesRegex(ValueError, "coverage"):
            audition(self.manifest, self.metrics, self.selection, self.output)
        self.assertFalse(self.output.exists())

    def test_manifest_mismatch(self):
        self.manifest.write_text(self.manifest.read_text().replace('"a"', '"x"'))
        with self.assertRaisesRegex(ValueError, "take IDs"):
            audition(self.manifest, self.metrics, self.selection, self.output)

    def test_never_overwrite_recording(self):
        with self.assertRaises(FileExistsError):
            audition(self.manifest, self.metrics, self.selection, self.manifest.parent / "a.wav")
