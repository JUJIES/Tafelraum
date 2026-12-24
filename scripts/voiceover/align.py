"""Align a verified 24 kHz voiceover with a local German wav2vec2 CTC model."""
import argparse
import hashlib
import io
import itertools
import json
from pathlib import Path
import re
import subprocess
import unicodedata
import wave

import numpy as np
import onnxruntime as rt


def words_for(text):
    text = unicodedata.normalize("NFC", text.lower())
    digits = "null eins zwei drei vier fünf sechs sieben acht neun".split()
    text = re.sub(r"(?<!\d)[0-9](?!\d)", lambda m: f" {digits[int(m[0])]} ", text)
    if re.search(r"\d", text):
        raise ValueError("Spell out multi-digit numbers for alignment.")
    words = re.findall("[a-zäöüß]+", text)
    if not words:
        raise ValueError("Cue without spoken words.")
    return words


def infer(wav, model):
    with wave.open(io.BytesIO(wav)) as source:
        if source.getparams()[:3] != (1, 2, 24000):
            raise ValueError("Expected 24 kHz mono PCM16.")
        pcm = source.readframes(source.getnframes())
    raw = subprocess.check_output([
        "ffmpeg", "-loglevel", "error", "-f", "s16le", "-ar", "24000", "-ac", "1",
        "-i", "-", "-ar", "16000", "-f", "f32le", "-",
    ], input=pcm)
    samples = np.frombuffer(raw, dtype="<f4")
    if len(samples) < 400 or not samples.std():
        raise ValueError("No usable sound.")
    samples = (samples - samples.mean()) / (samples.std() + 1e-6)
    options = rt.SessionOptions()
    options.intra_op_num_threads = 3
    session = rt.InferenceSession(str(model), options, providers=["CPUExecutionProvider"])
    # Ten-second windows with one second of context on each side.
    # Retain each 320-sample stride once, including at the window boundaries.
    blocks = []
    for offset in range(0, len(samples), 160000):
        start = max(0, offset - 16000)
        batch = samples[start:offset + 176000]
        first = (offset - start) // 320
        logits = session.run(None, {"input_values": batch[None, :]})[0][0]
        blocks.append(logits[first:first + 500])
    return np.vstack(blocks)


def ctc_path(logits, tokens, blank):
    # Alternate blank and letter states. Repeated letters require a blank between them.
    labels = np.full(2 * len(tokens) + 1, blank)
    labels[1::2] = tokens
    skip = (labels[2:] != blank) & (labels[2:] != labels[:-2])
    score = np.full(len(labels), -np.inf)
    score[0] = 0
    back = np.empty((len(logits), len(labels)), dtype=np.uint8)
    moves = np.full((3, len(labels)), -np.inf)
    for frame, row in enumerate(logits):
        moves[0] = score
        moves[1, 1:] = score[:-1]
        moves[2, 2:] = np.where(skip, score[:-2], -np.inf)
        score = moves.max(axis=0) + row[labels]
        back[frame] = moves.argmax(axis=0)
    state = len(labels) - 2 + int(score[-2:].argmax())
    if not np.isfinite(score[state]):
        raise ValueError("No complete CTC path for the supplied cues.")
    path = np.empty(len(logits), dtype=int)
    for frame in reversed(range(len(logits))):
        path[frame] = state
        state -= int(back[frame, state])
    return path


def align(logits, lines, vocab):
    inverse = {value: key for key, value in vocab.items()}
    if len(inverse) != len(vocab) or not set(inverse).issubset(range(logits.shape[1])):
        raise ValueError("Model and vocabulary disagree.")
    script = "|".join(word for line in lines for word in line)
    if "[PAD]" not in vocab or set(script).difference(vocab):
        raise ValueError("Missing CTC label in vocabulary.")
    blank = vocab["[PAD]"]
    # Quantized models may pad their output dimension beyond the named labels.
    pred = "".join(inverse.get(k, "") for k, _ in itertools.groupby(logits.argmax(axis=1)) if k != blank)
    path = ctc_path(logits, [vocab[c] for c in script], blank)
    words, segments = [], []
    cursor = 0
    for line in lines:
        first = len(words)
        for word in line:
            begin, end = path.searchsorted([2 * cursor + 1, 2 * (cursor + len(word))])
            # Model frames span 25 ms and advance by 20 ms.
            words.append([word, int(begin) * 20 / 1000, (int(end) * 20 + 5) / 1000])
            cursor += len(word) + 1
        segments.append([words[first][1], words[-1][2]])
    return {"words": words, "segments": segments, "pred": pred.replace("|", " ")}


def run(directory, model, vocabulary):
    take = json.loads((directory / "take.json").read_text(encoding="utf-8"))
    wav = (directory / "original.wav").read_bytes()
    if take["matches"] is not True or hashlib.sha256(wav).hexdigest() != take["sha256"]:
        raise ValueError("Original WAV or transcript mismatch.")
    lines = [words_for(cue["text"]) for cue in take["cues"]]
    if not lines:
        raise ValueError("No cues.")
    vocab = json.loads(vocabulary.read_text(encoding="utf-8"))
    result = align(infer(wav, model), lines, vocab)
    result["sha256"] = take["sha256"]
    (directory / "alignment.json").write_text(json.dumps(result, ensure_ascii=False), encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("take_dir", type=Path)
    parser.add_argument("model", type=Path)
    parser.add_argument("vocabulary", type=Path)
    args = parser.parse_args()
    run(args.take_dir, args.model, args.vocabulary)
