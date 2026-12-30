from hashlib import sha256
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
import wave

from segment import segment


class SegmentTest(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.take = dict(matches=True, cues=[dict(id="a", text="Hallo!"), dict(id="b", text="Welt.")])
        self.alignment = dict(words=[["hallo", .2, .35], ["welt", .65, .8]],
                              segments=[[.2, .35], [.65, .8]], pred="hallo welt")
        self.audio(bytes(48000))

    def audio(self, data):
        path = self.root / "original.wav"
        with wave.open(str(path), "wb") as wav:
            wav.setparams((1, 2, 24000, 0, "NONE", ""))
            wav.writeframes(data)
        self.take["sha256"] = sha256(path.read_bytes()).hexdigest()

        self.alignment["sha256"] = self.take["sha256"]

    def test_final_consonant(self):
        self.audio(bytes(800 * 48) + b"\x00\x40" * 4800)
        self.assertEqual(self.plan()[1]["end"], 24000)

    def plan(self, continuous=False):
        for name, value in [("take", self.take), ("alignment", self.alignment)]:
            (self.root / (name + ".json")).write_text(json.dumps(value))
        segment(self.root, continuous=continuous)
        return json.loads((self.root / "plan.json").read_text())["clips"]

    def test_preserve_inhale_and_intervening_samples(self):
        data = bytes(470 * 48) + b"\x00\x10" * 2160 + bytes(440 * 48)
        self.audio(data)
        a, b = self.plan(continuous=True)
        self.assertEqual(a["end"], b["start"])
        self.assertLess(b["start"], 470 * 24)
        for clip in (a, b):
            self.assertEqual((clip["pauseMs"], clip["fadeMs"]), (0, 0))

    def test_continuous_without_silence_warns_but_keeps_audio(self):
        self.audio(b"\x00\x40" * 24000)
        with self.assertWarnsRegex(UserWarning, "Keine stabile Stille"):
            a, b = self.plan(continuous=True)
        self.assertEqual(a["end"], b["start"])

    def test_padding_and_quiet_window(self):
        self.audio(bytes(440 * 48) + b"\x00\x40" * 480 + bytes(540 * 48))
        first, second = self.plan()
        self.assertEqual((first["start"], second["start"], second["end"]), (2400, 13200, 21600))
        self.assertGreaterEqual(abs(first["end"] - 10800), 360)
        self.assertEqual(first["pauseMs"], 900)
        with self.assertRaises(FileExistsError):
            self.plan()

    def test_adjacent_ctc_frames_and_digits(self):
        self.take["cues"][0]["text"] = "1"
        self.alignment.update(words=[["eins", .2, .405], ["welt", .4, .8]],
                              segments=[[.2, .405], [.4, .8]], pred="eins welt")
        with self.assertWarnsRegex(UserWarning, "wenig Spielraum"):
            first, second = self.plan()
        self.assertEqual(first["end"], second["start"])

    def test_loud_cut_warns(self):
        self.audio(b"\x00\x40" * 24000)
        with self.assertWarnsRegex(UserWarning, "Lauter Schnitt"):
            self.plan()

    def test_reject_mismatch(self):
        for obj, key, wrong in [(self.take, "matches", False), (self.take, "sha256", "bad"),
                                (self.alignment, "sha256", "bad"), (self.alignment, "words", []), (self.alignment, "segments", [[0, 1]])]:
            old = obj[key]
            obj[key] = wrong
            with self.assertRaises(ValueError):
                self.plan()
            obj[key] = old
        self.assertFalse((self.root / "plan.json").exists())


if __name__ == "__main__":
    unittest.main()
