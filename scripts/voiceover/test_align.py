import hashlib
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import wave

import numpy as np

from align import align, infer, run, words_for


VOCAB = {"[PAD]": 0, "|": 1, "a": 2, "b": 3}


def frames(text):
    return np.eye(len(VOCAB))[[VOCAB[c] if c != "_" else 0 for c in text]]


class AlignmentTests(unittest.TestCase):
    def test_class_name_and_german_letters(self):
        self.assertEqual(words_for("Grüße, 8b!"), ["grüße", "acht", "b"])
        with self.assertRaises(ValueError):
            words_for("...")

    def test_repeated_letters_and_cue_boundaries(self):
        result = align(frames("_aa_a_|b_"), [["aa"], ["b"]], VOCAB)
        self.assertEqual(result["words"], [["aa", 0.02, 0.105], ["b", 0.14, 0.165]])
        self.assertEqual(result["segments"], [[0.02, 0.105], [0.14, 0.165]])
        self.assertEqual(result["pred"], "aa b")
        with self.assertRaisesRegex(ValueError, "complete CTC"):
            align(frames("aa"), [["aa"]], VOCAB)

    def test_extra_model_outputs_and_missing_labels(self):
        logits = np.pad(frames("a_b"), ((0, 0), (0, 2)))
        logits[1, -1] = 2
        self.assertEqual(align(logits, [["ab"]], VOCAB)["pred"], "ab")
        with self.assertRaisesRegex(ValueError, "Missing CTC"):
            align(logits, [["abc"]], VOCAB)
        with self.assertRaisesRegex(ValueError, "disagree"):
            align(logits, [["ab"]], {**VOCAB, "b": 6})

    @patch("align.rt.InferenceSession")
    def test_resampling_and_window_overlap(self, session):
        wav = io.BytesIO()
        with wave.open(wav, "wb") as file:
            file.setparams((1, 2, 24000, 0, "NONE", ""))
            file.writeframes(np.arange(24000 * 12, dtype="<i2").tobytes())
        session.return_value.run.side_effect = [
            [np.arange(549)[None, :, None]], [np.arange(450, 599)[None, :, None]],
        ]
        output = infer(wav.getvalue(), "synthetic.onnx")
        np.testing.assert_array_equal(output[:, 0], np.arange(599))

    @patch("align.infer", return_value=frames("_a_|_b_"))
    def test_take_verification_and_json(self, predict):
        with tempfile.TemporaryDirectory() as tmp:
            directory = Path(tmp)
            wav = b"synthetic"
            (directory / "original.wav").write_bytes(wav)
            vocab = directory / "vocab.json"
            vocab.write_text(json.dumps(VOCAB))
            take = {"cues": [{"id": "intro", "text": "A B"}],
                    "sha256": hashlib.sha256(wav).hexdigest(), "matches": False}
            for matches, data in [(False, wav), (True, b"changed")]:
                take["matches"] = matches
                (directory / "take.json").write_text(json.dumps(take))
                (directory / "original.wav").write_bytes(data)
                with self.assertRaisesRegex(ValueError, "mismatch"):
                    run(directory, "synthetic.onnx", vocab)
            predict.assert_not_called()
            (directory / "original.wav").write_bytes(wav)
            run(directory, "synthetic.onnx", vocab)
            result = json.loads((directory / "alignment.json").read_text())
            self.assertEqual(result["segments"], [[0.02, 0.125]])
            self.assertEqual(result["pred"], "a b")


if __name__ == "__main__":
    unittest.main()
