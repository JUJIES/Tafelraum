"""Measure whole voiceover takes and adjacent windows against a fixed recording."""
import argparse
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import wave

import numpy as np

from qc import RATE, measure, speaker_vector


def recording(path):
    # Decode and hash the same snapshot, including the WAV header.
    raw = path.read_bytes()
    with wave.open(BytesIO(raw), "rb") as wav:
        if wav.getparams()[:3] != (1, 2, RATE):
            raise ValueError(f"{path}: Expected 24 kHz mono PCM16.")
        pcm = np.frombuffer(wav.readframes(wav.getnframes()), dtype="<i2")
        if not len(pcm) or len(pcm) != wav.getnframes():
            raise ValueError(f"{path}: Empty or truncated audio.")
        return pcm, sha256(raw).hexdigest()


def read_pcm(path):
    return recording(path)[0]


def embedding(pcm, model, label):
    vector = speaker_vector(pcm, model)
    if vector is None:
        raise ValueError(f"{label}: No speaker embedding.")
    return vector


def cosine(left, right):
    # qc.speaker_vector returns unit vectors.
    return float(np.clip(left @ right, -1, 1))


def evaluate(name, pcm, reference, model):
    # Distribute the tail across all windows to avoid a short final fragment.
    count = max(1, round(len(pcm) / (6.5 * RATE)))
    windows, vectors = [], []
    offset = 0
    for part in np.array_split(pcm, count):
        start = offset / RATE
        pitch = measure(part)["pitchHz"]
        if pitch is None:
            raise ValueError(f"{name} at {start:.2f}s: Unvoiced window.")
        vector = embedding(part, model, f"{name} at {start:.2f}s")
        windows.append(dict(startSeconds=start, seconds=len(part) / RATE, pitchHz=pitch,
                            reference=cosine(vector, reference),
                            previous=cosine(vector, vectors[-1]) if vectors else None))
        vectors.append(vector)
        offset += len(part)
    overall = embedding(pcm, model, name) if count > 1 else vectors[0]
    return dict(id=name, reference=cosine(overall, reference),
                internal=min((w["previous"] for w in windows[1:]), default=1.0),
                entry=vectors[0].tolist(), exit=vectors[-1].tolist(), windows=windows)


def review(manifest, model):
    data = json.loads(manifest.read_text(encoding="utf-8"))
    root = manifest.parent
    if not data["blocks"] or not all(data["blocks"]):
        raise ValueError("Expected at least one take per block.")
    sample, reference_hash = recording(root / data["reference"])
    if measure(sample)["pitchHz"] is None:
        raise ValueError("Unvoiced reference.")
    reference = embedding(sample, model, data["reference"])

    def analyze(take):
        pcm, digest = recording(root / take["file"])
        return dict(evaluate(take["id"], pcm, reference, model), sha256=digest)

    return {"referenceSha256": reference_hash,
            "blocks": [[analyze(take) for take in block] for block in data["blocks"]]}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("model", type=Path)
    args = parser.parse_args()
    import sherpa_onnx as sh
    config = sh.SpeakerEmbeddingExtractorConfig(model=str(args.model), num_threads=2)
    print(json.dumps(review(args.manifest, sh.SpeakerEmbeddingExtractor(config)), allow_nan=False))
