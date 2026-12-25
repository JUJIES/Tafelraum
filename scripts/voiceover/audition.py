"""Export the weakest selected passages for offline listening review."""
import argparse
import json
from pathlib import Path
import wave

from passage_metrics import RATE, recording
from select_passages import finite, select


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def audition(manifest, metrics, selection, output, limit=8):
    if limit < 1:
        raise ValueError("Expected a positive limit")
    expected = select(metrics)
    if any(selection[k] != expected[k] for k in ("selected", "joins")):
        raise ValueError("Selection does not match these metrics")
    candidates = []
    audio = {}

    def add(kind, similarity, *parts):
        if not finite(similarity) or not -1 <= similarity <= 1:
            raise ValueError("Invalid similarity")
        candidates.append((similarity, kind, parts))

    data = read(manifest)
    if recording(manifest.parent / data["reference"])[1] != metrics.get("referenceSha256"):
        raise ValueError("Reference SHA-256 mismatch")
    blocks = zip(data["blocks"], metrics["blocks"], selection["selected"], strict=True)
    for index, (files, measures, key) in enumerate(blocks):
        if [f["id"] for f in files] != [m["id"] for m in measures]:
            raise ValueError("Manifest and metrics have different take IDs")
        for source, measured in zip(files, measures):
            pcm, digest = recording(manifest.parent / source["file"])
            if digest != measured.get("sha256"):
                raise ValueError(f"{source['id']}: WAV SHA-256 mismatch")
            if source["id"] == key:
                audio[key] = pcm
                take = measured
        size = len(audio[key])
        if index:
            prev = selection["selected"][index - 1]
            end = len(audio[prev])
            add("join", selection["joins"][index - 1],
                (prev, max(0, end - 3 * RATE), end), (key, 0, min(size, 3 * RATE)))
        offset = 0
        for window in take["windows"]:
            start = round(window["startSeconds"] * RATE)
            end = start + round(window["seconds"] * RATE)
            if start != offset or not start < end <= size:
                raise ValueError(f"{key}: Invalid window times")
            offset = end
            add("reference", window["reference"],
                (key, max(0, start - RATE), min(size, end + RATE)))
            if start:
                add("internal", window["previous"],
                    (key, max(0, start - 3 * RATE), min(size, start + 3 * RATE)))
        if offset != size:
            raise ValueError(f"{key}: Window coverage does not match recording")

    clips = []
    cursor = 0
    with output.open("xb") as file, wave.open(file, "wb") as wav:
        wav.setparams((1, 2, RATE, 0, "NONE", ""))
        for similarity, kind, parts in sorted(candidates, key=lambda x: x[0])[:limit]:
            if clips:
                wav.writeframesraw(bytes(RATE))  # Half a second of PCM16 silence.
                cursor += RATE // 2
            start = cursor
            sources = []
            for key, first, last in parts:
                sources.append(dict(id=key, startSeconds=first / RATE, endSeconds=last / RATE))
                wav.writeframesraw(audio[key][first:last].tobytes())
                cursor += last - first
            clips.append(dict(kind=kind, similarity=similarity, startSeconds=start / RATE,
                              endSeconds=cursor / RATE, sources=sources))
    return dict(seconds=cursor / RATE, clips=clips)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("manifest", "metrics", "selection", "output"):
        parser.add_argument(name, type=Path)
    parser.add_argument("--limit", type=int, default=8)
    args = parser.parse_args()
    try:
        report = audition(args.manifest, read(args.metrics), read(args.selection), args.output, args.limit)
        print(json.dumps(report, allow_nan=False))
    except (OSError, KeyError, TypeError, ValueError, OverflowError, wave.Error) as error:
        parser.error(str(error))
