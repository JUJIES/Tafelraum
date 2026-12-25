"""Rank whole takes for listening review using offline speaker measurements."""
import argparse
import json
import math
from pathlib import Path


def finite(value):
    return type(value) in (float, int) and math.isfinite(value)


def normalize(vector, dimension):
    if (not isinstance(vector, list) or not vector or not all(map(finite, vector))
            or dimension is not None and len(vector) != dimension):
        raise ValueError("Expected finite entry and exit vectors of equal length")
    scale = max(map(abs, vector))
    if not scale:
        raise ValueError("Cannot compare a zero vector")
    scaled = [x / scale for x in vector]
    norm = math.hypot(*scaled)
    return [x / norm for x in scaled]


def cosine(left, right):
    dot = math.fsum(x * y for x, y in zip(left, right, strict=True))
    return max(-1.0, min(1.0, dot))


def select(metrics):
    blocks = metrics.get("blocks") if isinstance(metrics, dict) else None
    if not isinstance(blocks, list) or not blocks:
        raise ValueError("Expected a non-empty blocks array")
    dimension = None
    costs = {}
    exits = {}
    parents = {}
    for block in blocks:
        if not isinstance(block, list) or not 1 <= len(block) <= 3:
            raise ValueError("Expected one to three takes per block")
        current = {}
        for take in block:
            key = take.get("id") if isinstance(take, dict) else None
            if not isinstance(key, str) or not key.strip() or key in parents:
                raise ValueError("Expected a unique non-empty take id")
            entry = normalize(take.get("entry"), dimension)
            dimension = len(entry)
            exits[key] = normalize(take.get("exit"), dimension)
            values = [take.get("reference"), take.get("internal")]
            if not all(finite(x) and -1 <= x <= 1 for x in values):
                raise ValueError(f"{key} needs reference and internal cosines in [-1, 1]")

            # Equal weight per measurement. Squared distance from a perfect
            # match penalizes one weak link more than several slight dips.
            loss = sum((1 - x) ** 2 for x in values)
            if costs:
                joins = {prev: cosine(exits[prev], entry) for prev in costs}
                best = min(costs, key=lambda p: costs[p] + (1 - joins[p]) ** 2)
                loss += costs[best] + (1 - joins[best]) ** 2
                parents[key] = best, joins[best]
            else:
                parents[key] = None
            current[key] = loss
        costs = current

    key = min(costs, key=costs.get)
    # Convert RMS distance back to a similarity on the original [-1, 1] scale.
    score = 1 - math.sqrt(costs[key] / (3 * len(blocks) - 1))
    selected, joins = [key], []
    while parents[key]:
        key, similarity = parents[key]
        selected.append(key)
        joins.append(similarity)
    return {"selected": selected[::-1], "joins": joins[::-1], "score": score}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("metrics", type=Path)
    args = parser.parse_args()
    try:
        print(json.dumps(select(json.loads(args.metrics.read_text(encoding="utf-8"))),
                         allow_nan=False))
    except (OSError, ValueError, OverflowError) as error:
        parser.error(str(error))
