"""Generate a reviewable, sample-accurate edit plan from forced word alignment."""

import argparse
from array import array
from difflib import SequenceMatcher
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import re
import sys
import warnings
import wave

from align import words_for

RATE = 24000
MS = RATE // 1000


def speech_ranges(cues, alignment, length):
    tokens = alignment["words"]
    segments = alignment["segments"]
    if not cues or len(segments) != len(cues):
        raise ValueError("Segmentzahl passt nicht zum Skript.")
    ids = set()
    offset = 0
    ranges = []
    previous = (-1, -1)
    for cue, bounds in zip(cues, segments):
        name = cue["id"]
        if not re.fullmatch(r"[a-zA-Z][\w-]*", name, re.ASCII) or name in ids:
            raise ValueError("Ungültige oder doppelte Cue-ID.")
        ids.add(name)
        expected = words_for(cue["text"])
        group = tokens[offset:offset + len(expected)]
        if not expected or [word.lower() for word, _, _ in group] != expected:
            raise ValueError(f"{name}: Wortfolge weicht vom Skript ab.")
        offset += len(group)
        for _, start, end in group:
            if not (0 <= start < end <= length / RATE and start > previous[0] and end > previous[1]):
                raise ValueError(f"{name}: Ungültige Wortzeiten.")
            previous = start, end
        if bounds != [group[0][1], group[-1][2]]:
            raise ValueError(f"{name}: Segment und Wortzeiten stimmen nicht überein.")
        ranges.append(tuple(round(t * RATE) for t in bounds))
    if offset != len(tokens):
        raise ValueError("Zusätzliche Wörter im Alignment.")
    # Raw recognition is approximate, unlike the forced word sequence.
    script = " ".join(word for word, _, _ in tokens)
    if SequenceMatcher(None, script, alignment["pred"].lower(), autojunk=False).ratio() < 0.8:
        warnings.warn("Spracherkennung weicht deutlich ab. Aufnahme prüfen.")
    return ranges


def quiet_cut(pcm, lo, hi, target, label):
    # Compare 10 ms RMS windows at 1 ms intervals, preferring the desired
    # padding once the neighbourhood is below -50 dBFS.
    def score(i):
        window = pcm[max(0, i - 5 * MS):i + 5 * MS]
        power = sum(x * x for x in window) / len(window)
        return max(power, 32768**2 * 1e-5), abs(i - target)

    cut = min([hi, *range(lo, hi, MS)], key=score)
    if score(cut)[0] > 32768**2 * 1e-4 or abs(cut - target) > 70 * MS:
        warnings.warn(f"{label} bei {cut / RATE:.3f} s prüfen. Lauter Schnitt oder wenig Spielraum.")
    return cut


def continuous_join(pcm, end, start, label):
    """Keep the original gap. Prefer a sustained quiet stretch before inhalation."""
    middle = (end + start) // 2
    # Stay clear of alignment uncertainty at consonants. Require at least
    # six consecutive quiet 10 ms frames rather than a single low sample.
    window = 10 * MS
    cut = None
    left = None
    for i in range(end + 40 * MS, start - 40 * MS - window + 1, window):
        if sum(x * x for x in pcm[i:i + window]) <= window * 32768**2 * 1e-5:
            if left is None:
                left = i
            if i + window - left >= 60 * MS:
                cut = (left + i + window) // 2
        elif cut is not None:
            break
        else:
            left = None
    if cut is None:
        warnings.warn(f"{label}: Keine stabile Stille. Zusammenhängend abspielen, vor Einzelschnitt prüfen.")
        return middle
    # Use the first suitable run so an inhale stays with the following cue.
    return cut


def segment(root, continuous=False):
    take = json.loads((root / "take.json").read_text(encoding="utf-8"))
    data = (root / "original.wav").read_bytes()
    if take["matches"] is not True or take["sha256"] != sha256(data).hexdigest():
        raise ValueError("Transkript oder SHA-256 stimmt nicht überein.")
    with wave.open(BytesIO(data)) as wav:
        if (wav.getframerate(), wav.getnchannels(), wav.getsampwidth()) != (RATE, 1, 2):
            raise ValueError("PCM16 mono mit 24000 Hz erwartet.")
        pcm = array("h", wav.readframes(wav.getnframes()))
        if sys.byteorder != "little":
            pcm.byteswap()
        if len(pcm) != wav.getnframes():
            raise ValueError("Unvollständige WAV-Datei.")
    alignment = json.loads((root / "alignment.json").read_text(encoding="utf-8"))
    if alignment.get("sha256") != take["sha256"]:
        raise ValueError("Alignment belongs to another take.")
    ranges = speech_ranges(take["cues"], alignment, len(pcm))
    limits = [0]
    for (_, end), (start, _) in zip(ranges, ranges[1:]):
        if start < end - 5 * MS:  # Adjacent 25 ms CTC windows advance by 20 ms.
            raise ValueError("Überlappende Segmente.")
        if continuous:
            i = len(limits)
            label = take["cues"][i - 1]["id"] + " → " + take["cues"][i]["id"]
            limits.append(continuous_join(pcm, end, start, label))
        else:
            limits.append((end + start) // 2)
    limits.append(len(pcm))

    clips = []
    for i, (start, end) in enumerate(ranges):
        name = take["cues"][i]["id"]
        # A forced alignment marks the phoneme, sometimes before its audible
        # release. Protect adjacent speech up to the shared midpoint.
        lo = max(limits[i], start - 300 * MS)
        hi = min(limits[i + 1], end + 300 * MS)
        start = next((j for j in range(lo, start) if abs(pcm[j]) > 120), start)
        end = next((j + 1 for j in range(hi - 1, end - 1, -1) if abs(pcm[j]) > 120), end)
        # A continuous take shares one boundary on both sides of each gap.
        left, right = limits[i:i + 2]
        if not continuous or i == 0:
            left = quiet_cut(pcm, max(left, start - 170 * MS), max(left, start), start - 100 * MS, name + " Anfang")
        if not continuous or i == len(ranges) - 1:
            right = quiet_cut(pcm, min(end, right), min(right, end + 170 * MS), end + 100 * MS, name + " Ende")
        if right - left < 10 * MS:
            raise ValueError(f"{name}: Clip zu kurz für die Blenden.")
        clips.append(dict(id=name, source="original.wav", sha256=take["sha256"],
                          start=left, end=right, pauseMs=0 if continuous else 900,
                          fadeMs=0 if continuous else 5, gainDb=0))
    with (root / "plan.json").open("x", encoding="utf-8") as file:
        json.dump(dict(sampleRate=RATE, clips=clips), file, indent=2)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("take_dir", type=Path)
    parser.add_argument("--continuous", action="store_true", help="Preserve gaps and adjoining samples inside a take")
    args = parser.parse_args()
    segment(args.take_dir, continuous=args.continuous)
