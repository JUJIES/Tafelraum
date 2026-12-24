from pathlib import Path
from hashlib import sha256
import wave
import json
from tempfile import TemporaryDirectory
import unittest

from chapter import assemble_masters, split, plan


class ChapterTest(unittest.TestCase):
    def test_preserve_master_and_apply_pause_once(self):
        cues = [dict(id="a", text="Hallo"), dict(id="b", text="Welt")]
        alignment = dict(words=[["hallo", .1, .4], ["welt", .6, .9]],
                         segments=[[.1, .4], [.6, .9]], pred="hallo welt")
        pcm = [0] * 24000
        clips, words = split(pcm, cues, alignment, 550)
        first, second = clips
        self.assertEqual((first['start'], second['end']), (0, len(pcm)))
        self.assertEqual(first['end'], second['start'])
        self.assertEqual([c['pauseMs'] for c in clips], [0, 550])
        self.assertAlmostEqual(words['b'][0][1] + second['start']/24000, .6)
        with self.assertRaises(ValueError):
            split(pcm, cues, alignment, -1)
        with self.assertRaises(ValueError):
            split(pcm, cues[::-1], alignment, 0)

    def test_changed_master_rejected_before_alignment(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root/'review.json').write_text(json.dumps(dict(reviewed=True, sha256="stale")))
            (root/'master.wav').write_bytes(b"changed")
            with self.assertRaisesRegex(ValueError, 'changed master'):
                plan(root, None, None)

    def test_batch_verifies_text_hash_order_and_sample_coverage(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            folder = root / 'start'
            folder.mkdir()
            src = folder / 'master.wav'
            with wave.open(str(src), 'wb') as wav:
                wav.setparams((1, 2, 24000, 0, 'NONE', ''))
                wav.writeframes(bytes(48000))
            digest = sha256(src.read_bytes()).hexdigest()
            (root/'chapters.json').write_text(json.dumps([dict(id='start', cues=['goal'])]))
            (root/'narration.json').write_text(json.dumps(dict(goal='Hallo')))
            (folder/'review.json').write_text(json.dumps(dict(sha256=digest, reviewed=True,
                cues=[dict(id='goal', text='Hallo')], pauseMs=450)))
            clip = dict(id='goal', start=0, end=24000, pauseMs=450, source='master.wav', sha256=digest)
            chapter = dict(sampleRate=24000, clips=[clip], words=dict(goal=[['hallo', .2, .8]]))
            (folder/'plan.json').write_text(json.dumps(chapter))
            result = assemble_masters(root, root)
            self.assertEqual(result['clips'][0]['source'], 'start/master.wav')
            for field, value in [('start', 1), ('end', 23999), ('sha256', 'bad'), ('pauseMs', 999)]:
                broken = dict(chapter, clips=[{**clip, field: value}])
                (folder/'plan.json').write_text(json.dumps(broken))
                with self.assertRaises(ValueError):
                    assemble_masters(root, root)
            (folder/'plan.json').write_text(json.dumps(chapter))
            (root/'narration.json').write_text(json.dumps(dict(goal='Hallo!')))
            with self.assertRaisesRegex(ValueError, 'stale'):
                assemble_masters(root, root)
