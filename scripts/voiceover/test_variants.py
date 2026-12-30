from hashlib import sha256
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
import wave

from variants import prepare


class VariantsTest(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.plan = self.root / "plan.json"
        with wave.open(str(self.root / "goal.wav"), "wb") as file:
            file.setparams((1, 2, 24000, 0, "NONE", ""))
            file.writeframes(bytes(48000))
        self.audio = (self.root / "goal.wav").read_bytes()
        self.take("a")
        self.take("other/b")
        self.take("c", key="end")
        self.blocks([["a", "other/b"], ["c"]])

    def blocks(self, blocks):
        self.plan.write_text(json.dumps(dict(reference="goal.wav", blocks=blocks)))

    def take(self, folder, key="start", text="Eis.", **changes):
        path = self.root / folder
        path.mkdir(parents=True, exist_ok=True)
        (path / "original.wav").write_bytes(self.audio)
        take = dict(matches=True, sha256=sha256(self.audio).hexdigest(),
                    model="gpt-live-1.2", voice="flitz", cues=[dict(id=key, text=text)],
                    scriptSha256=sha256(text.encode()).hexdigest())
        (path / "take.json").write_text(json.dumps({**take, **changes}))

    def test_pre_alignment_manifest(self):
        self.assertEqual(prepare(self.plan), dict(reference="goal.wav", blocks=[
            [dict(id="a", file="a/original.wav"), dict(id="b", file="other/b/original.wav")],
            [dict(id="c", file="c/original.wav")],
        ]))

    def test_reject_incompatible_alternatives(self):
        for change in [dict(key="new"), dict(text="Eis?"), dict(scriptSha256="bad"),
                       dict(matches=1), dict(matches=False), dict(sha256="bad")]:
            with self.subTest(change=change), self.assertRaises(ValueError):
                self.take("a", **change)
                prepare(self.plan)

    def test_voice_and_cue_checks_span_blocks(self):
        for change in [dict(voice="marin"), dict(model="other"), dict(model=""), dict(key="start")]:
            with self.subTest(change=change), self.assertRaises(ValueError):
                self.take("c", **{"key": "end", **change})
                prepare(self.plan)

    def test_reject_duplicate_take_and_empty_block(self):
        for blocks in [[["a", "a"]], [[]], []]:
            with self.subTest(blocks=blocks), self.assertRaises(ValueError):
                self.blocks(blocks)
                prepare(self.plan)


if __name__ == "__main__":
    unittest.main()
