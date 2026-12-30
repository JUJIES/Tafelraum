from hashlib import sha256
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from assemble import assemble, cue_words
from retime import transfer


class EditTest(unittest.TestCase):
    def test_alignment_follows_selected_audio_and_trim(self):
        with TemporaryDirectory() as temp:
            root = Path(temp).resolve()
            d = root / "take"
            d.mkdir()
            wav = b"fixture"
            (d / "original.wav").write_bytes(wav)
            digest = sha256(wav).hexdigest()
            for name, data in {
                "take": dict(matches=True, sha256=digest, cues=[dict(id="one", text="Eis")]),
                "alignment": dict(sha256=digest, words=[["eis", .3, .7]]),
                "plan": dict(sampleRate=24000, clips=[dict(id="one", sha256=digest,
                                                           start=2400, source="original.wav")]),
            }.items():
                (d / (name + ".json")).write_text(json.dumps(data))
            plan = assemble(root, ["take"])
            self.assertEqual(cue_words(root, plan), {"one": [["eis", .2, .6]]})
            with self.assertRaises(ValueError):
                cue_words(root, assemble(root, ["take", "take"]))
            (d / "original.wav").write_bytes(b"changed")
            with self.assertRaises(ValueError):
                cue_words(root, plan)

    def test_retime_preserves_post_roll_and_refuses_script_drift(self):
        old = [["ein", .1, .3], ["glas", .6, 1]]
        new = [["ein", .1, .3], ["glas", .8, 1.2]]
        self.assertEqual(transfer(old, new, 500), 600)
        self.assertEqual(transfer(old, new, 1300), 1500)
        with self.assertRaises(ValueError):
            transfer(old, [["zwei", .1, .3], new[1]], 500)
