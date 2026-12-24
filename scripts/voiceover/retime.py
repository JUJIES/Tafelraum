"""Transfer cue-relative milliseconds between identical spoken scripts."""
import argparse
from bisect import bisect_right
import json
from pathlib import Path


def transfer(old, new, ms):
    if not old or [w[0] for w in old] != [w[0] for w in new]:
        raise ValueError("Script changed. Review timing manually.")
    def anchors(words):
        points = [0] + [500 * (a + b) for _, a, b in words] + [1000 * words[-1][2]]
        if any(b <= a for a, b in zip(points, points[1:])):
            raise ValueError("Unordered word times.")
        return points
    x, y = anchors(old), anchors(new)
    if ms < 0:
        raise ValueError("Negative offset.")
    i = bisect_right(x, ms)
    if i == len(x):
        return round(y[-1] + ms - x[-1])
    fraction = (ms - x[i-1]) / (x[i] - x[i-1])
    return round(y[i-1] + fraction * (y[i] - y[i-1]))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("before", "after", "timing"):
        parser.add_argument(name, type=Path)
    args = parser.parse_args()
    old, new, timing = [json.loads(p.read_text(encoding="utf-8")) for p in vars(args).values()]
    print(json.dumps({cue: {key: transfer(old[cue], new[cue], ms) for key, ms in marks.items()}
                      for cue, marks in timing.items()}, indent=2))
