"""Plan cue splits for an already reviewed chapter master, preserving all samples."""
from argparse import ArgumentParser
from array import array
from hashlib import sha256
from io import BytesIO
import json
import re
from pathlib import Path
import sys
import wave

from align import align, infer, words_for
from segment import RATE, continuous_join, speech_ranges


def split(pcm, cues, alignment, pause_ms):
    if type(pause_ms) is not int or not 0 <= pause_ms <= 10000:
        raise ValueError("Invalid chapter pause.")
    ranges = speech_ranges(cues, alignment, len(pcm))
    cuts = [0]
    for cue, (_, end), (start, _) in zip(cues, ranges, ranges[1:]):
        if start < end - RATE * .005:
            raise ValueError("Overlapping speech. Review the edit.")
        cuts.append(continuous_join(pcm, end, start, cue["id"]))
    cuts.append(len(pcm))
    clips, words = [], {}
    offset = 0
    for cue, left, right in zip(cues, cuts, cuts[1:]):
        key = cue["id"]
        count = len(words_for(cue["text"]))
        group = alignment["words"][offset:offset + count]
        words[key] = [[word, a - left / RATE, b - left / RATE] for word, a, b in group]
        offset += count
        clips.append(dict(id=key, start=left, end=right, pauseMs=0))
    clips[-1]["pauseMs"] = pause_ms
    return clips, words


def plan(directory, model, vocabulary):
    review = json.loads((directory / 'review.json').read_text(encoding='utf-8'))
    data = (directory / 'master.wav').read_bytes()
    digest = sha256(data).hexdigest()
    if review.get('sha256') != digest or review.get('reviewed') is not True:
        raise ValueError('Missing review or changed master.')
    with wave.open(BytesIO(data)) as wav:
        if wav.getparams()[:3] != (1, 2, RATE):
            raise ValueError('Expected 24 kHz mono PCM16.')
        pcm = array('h', wav.readframes(wav.getnframes()))
        if sys.byteorder != 'little':
            pcm.byteswap()
        if len(pcm) != wav.getnframes():
            raise ValueError('Truncated WAV.')
    cues = review['cues']
    lines = [words_for(cue['text']) for cue in cues]
    vocab = json.loads(vocabulary.read_text(encoding='utf-8'))
    alignment = align(infer(data, model), lines, vocab)
    clips, words = split(pcm, cues, alignment, review['pauseMs'])
    for clip in clips:
        clip.update(source='master.wav', sha256=digest)
    return dict(sampleRate=RATE, clips=clips, words=words, recognition=alignment['pred'])


def assemble_masters(directory, lesson):
    """Reuse unchanged chapter alignments and verify them against this lesson."""
    def read(path):
        return json.loads(path.read_text(encoding="utf-8"))

    chapters = read(lesson / "chapters.json")
    lines = read(lesson / "narration.json")
    clips, words = [], {}
    for chapter in chapters:
        name = chapter["id"]
        if not re.fullmatch(r"[a-zA-Z][\w-]*", name, re.ASCII):
            raise ValueError("Invalid chapter ID.")
        folder = directory / name
        if folder.is_symlink():
            raise ValueError("Linked chapter folder.")
        review = read(folder / "review.json")
        source = folder / "master.wav"
        if source.is_symlink():
            raise ValueError("Linked master.")
        digest = sha256(source.read_bytes()).hexdigest()
        data = read(folder / "plan.json")
        keys = chapter["cues"]
        if (review.get("reviewed") is not True or digest != review["sha256"]
                or data["sampleRate"] != RATE or not keys
                or [c["id"] for c in review["cues"]] != keys
                or [c["id"] for c in data["clips"]] != keys):
            raise ValueError(f"{name}: review, order or master changed.")
        with wave.open(str(source)) as wav:
            length = wav.getnframes()
        pos = 0
        for cue, clip in zip(review["cues"], data["clips"]):
            key = cue["id"]
            group = data["words"][key]
            if (key in words or cue["text"] != lines[key]
                    or [w[0] for w in group] != words_for(lines[key])
                    or clip["source"] != "master.wav" or clip["sha256"] != digest
                    or clip["start"] != pos or clip["end"] <= pos
                    or clip["pauseMs"] != (review["pauseMs"] if key == keys[-1] else 0)):
                raise ValueError(f"{key}: stale or invalid chapter plan.")
            clips.append(dict(clip, source=f"{name}/master.wav"))
            words[key] = group
            pos = clip["end"]
        if pos != length:
            raise ValueError(f"{name}: incomplete master.")
    if not clips or words.keys() != lines.keys():
        raise ValueError("Lesson coverage mismatch.")
    return dict(sampleRate=RATE, clips=clips, words=words)


if __name__ == '__main__':
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('directory', type=Path)
    parser.add_argument('model', nargs='?', type=Path)
    parser.add_argument('vocabulary', nargs='?', type=Path)
    parser.add_argument('--lesson', type=Path, help='Combine prepared chapters in lesson order')
    args = parser.parse_args()
    if args.lesson and not (args.model or args.vocabulary):
        result = assemble_masters(args.directory, args.lesson)
    elif not args.lesson and args.model and args.vocabulary:
        result = plan(args.directory, args.model, args.vocabulary)
    else:
        parser.error('Supply MODEL VOCABULARY or --lesson LESSON.')
    with (args.directory / 'plan.json').open('x', encoding='utf-8') as output:
        json.dump(result, output, ensure_ascii=False, indent=2)
