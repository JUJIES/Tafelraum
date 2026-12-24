"""Combine complete take directories, or recover cue-relative words after editing."""
import argparse
from hashlib import sha256
import json
from pathlib import Path

from align import words_for


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def assemble(root, folders):
    clips = []
    for folder in folders:
        path = (root / folder).resolve()
        source = (path / "original.wav").relative_to(root).as_posix()
        plan = read(path / "plan.json")
        take = read(path / "take.json")
        if (plan["sampleRate"] != 24000 or any(c["source"] != "original.wav" for c in plan["clips"])
                or [c["id"] for c in plan["clips"]] != [c["id"] for c in take["cues"]]):
            raise ValueError(f"{folder}: expected a complete take")
        clips.extend(dict(clip, source=source) for clip in plan["clips"])
    return dict(sampleRate=24000, clips=clips)


def cue_words(root, plan):
    words, cache = {}, {}
    for clip in plan["clips"]:
        source = (root / clip["source"]).resolve()
        source.relative_to(root)
        if source not in cache:
            take = read(source.parent / "take.json")
            alignment = read(source.parent / "alignment.json")
            digest = sha256(source.read_bytes()).hexdigest()
            if (take["matches"] is not True or take["sha256"] != digest or
                    alignment["sha256"] != digest or plan["sampleRate"] != 24000):
                raise ValueError(f"{source}: unverified recording")
            offset, groups = 0, {}
            for cue in take["cues"]:
                expected = words_for(cue["text"])
                group = alignment["words"][offset:offset+len(expected)]
                offset += len(expected)
                if [w[0] for w in group] != expected:
                    raise ValueError(f"{source}: script mismatch")
                groups[cue["id"]] = group
            if offset != len(alignment["words"]):
                raise ValueError(f"{source}: unexpected words")
            cache[source] = digest, groups
        digest, groups = cache[source]
        key = clip["id"]
        if key in words or clip["sha256"] != digest:
            raise ValueError(f"{source}: invalid or repeated cue {key}")
        start = clip["start"] / 24000
        words[key] = [[w, round(a-start, 5), round(b-start, 5)] for w, a, b in groups[key]]
    return words


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--words", type=Path)
    parser.add_argument("folders", nargs="*")
    args = parser.parse_args()
    if bool(args.words) == bool(args.folders):
        parser.error("Pass take folders or --words PLAN.")
    if args.words:
        result = cue_words(args.words.resolve().parent, read(args.words))
    else:
        result = assemble(Path.cwd(), args.folders)
        cue_words(Path.cwd(), result)
    print(json.dumps(result, ensure_ascii=False, indent=2))
