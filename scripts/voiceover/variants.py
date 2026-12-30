"""Prepare comparable complete takes for passage_metrics.py beside the input plan."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import re

from passage_metrics import read_pcm


def verified_take(root, folder):
    directory = (root / folder).resolve()
    directory.relative_to(root)
    source = directory / "original.wav"
    take = json.loads((directory / "take.json").read_text(encoding="utf-8"))
    if take.get("matches") is not True or take.get("sha256") != sha256(source.read_bytes()).hexdigest():
        raise ValueError(f"{folder}: unverified recording")
    read_pcm(source)
    cues = [(c["id"], c["text"]) for c in take["cues"]]
    if not cues or any(not re.fullmatch(r"[a-zA-Z][\w-]*", key, re.ASCII)
                       or not isinstance(text, str) or not text.strip()
                       for key, text in cues):
        raise ValueError(f"{folder}: expected valid cues")
    script = "\n\n".join(text for _, text in cues)
    if "scriptSha256" in take and take["scriptSha256"] != sha256(script.encode()).hexdigest():
        raise ValueError(f"{folder}: script hash mismatch")
    voice = (take.get("model"), take.get("voice"))
    if not all(isinstance(value, str) and value.strip() for value in voice):
        raise ValueError(f"{folder}: model and voice required")
    return voice, cues, source.relative_to(root).as_posix()


def prepare(path):
    root = path.resolve().parent
    plan = json.loads(path.read_text(encoding="utf-8"))
    blocks = plan.get("blocks")
    if not isinstance(blocks, list) or not blocks:
        raise ValueError("Expected a non-empty blocks array")
    reference = plan["reference"]
    if Path(reference).is_absolute() or not (root / reference).is_file():
        raise ValueError("Expected a relative reference file")
    names, used_cues = set(), set()
    result = []
    voice = None
    for block in blocks:
        if not isinstance(block, list) or not 1 <= len(block) <= 3:
            raise ValueError("Expected one to three takes per block")
        variants, script = [], None
        for folder in block:
            if not isinstance(folder, str) or Path(folder).is_absolute():
                raise ValueError("Expected relative take folders")
            name = Path(folder).name
            if not name.strip() or name in names:
                raise ValueError(f"{folder}: expected a unique take name")
            names.add(name)
            current, cues, source = verified_take(root, folder)
            if voice is not None and current != voice:
                raise ValueError(f"{folder}: different model or voice")
            voice = current
            if script is not None and cues != script:
                raise ValueError(f"{folder}: different cue IDs, order or text within block")
            script = cues
            variants.append(dict(id=name, file=source))
        for key, _ in script:
            if key in used_cues:
                raise ValueError(f"{key}: repeated cue across blocks")
            used_cues.add(key)
        result.append(variants)
    return dict(reference=reference, blocks=result)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("plan", type=Path)
    try:
        print(json.dumps(prepare(parser.parse_args().plan), ensure_ascii=False, indent=2))
    except (OSError, KeyError, TypeError, ValueError) as error:
        parser.error(str(error))
