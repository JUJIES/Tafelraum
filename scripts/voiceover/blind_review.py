"""Compare independent listening votes before and after disclosing measurements."""
import argparse
import json
from itertools import combinations
from pathlib import Path
from statistics import median


def summarize(rounds, controls, repeats):
    if not isinstance(rounds, dict) or set(rounds) != {"blind", "assisted"}:
        raise ValueError("Supply both listening rounds")
    first = rounds["blind"]
    if len(first) < 2 or first.keys() != rounds["assisted"].keys():
        raise ValueError("Use the same independent listeners in both rounds")
    ids = set(next(iter(first.values())))
    for listeners in rounds.values():
        for votes in listeners.values():
            if votes.keys() != ids or any(type(x) is not int or x not in range(4) for x in votes.values()):
                raise ValueError("Every listener must rate every pair from 0 to 3")
    if not controls.keys() <= ids or any(type(x) is not int or x not in (0, 3) for x in controls.values()):
        raise ValueError("Expected known controls scored 0 or 3")
    cases = ids - controls.keys() - repeats.keys()
    if not cases or not repeats.keys() <= ids - controls.keys() or not set(repeats.values()) <= cases:
        raise ValueError("Repeat IDs must refer to original comparison pairs")

    def report(listeners):
        rows = list(listeners.values())
        exact = unanimous = agreements = comparisons = 0
        flags = {}
        for k in sorted(cases):
            votes = [r[k] for r in rows]
            exact += len(set(votes)) == 1
            unanimous += len({v >= 2 for v in votes}) == 1
            for a, b in combinations(votes, 2):
                comparisons += 1
                agreements += (a >= 2) == (b >= 2)
            flags[k] = median(votes)
        return dict(cases=len(cases), exact=exact, unanimousReview=unanimous,
                    pairwiseReview=[agreements, comparisons], medians=flags,
                    controls={k: sum(r[k] == v for r in rows) for k,v in controls.items()},
                    consistentRepeats={k: sum(r[k] == r[v] for r in rows) for k,v in repeats.items()})

    changes = {r: sorted(k for k in ids if first[r][k] != rounds["assisted"][r][k]) for r in first}
    return dict(listeners=len(first), changes=changes, **{k: report(v) for k,v in rounds.items()})


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("votes", type=Path)
    args = parser.parse_args()
    print(json.dumps(summarize(**json.loads(args.votes.read_text())), indent=2))
