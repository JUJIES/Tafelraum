"""Measure rendered clips for listening review. No automatic approval."""
import argparse
import json
import math
from pathlib import Path
import re
from statistics import median
import subprocess
import wave

import numpy as np
import parselmouth

RATE = 24000


def ffmpeg(pcm, *args):
    return subprocess.run([
        "ffmpeg", "-hide_banner", "-nostats", "-f", "s16le", "-ar", str(RATE),
        "-ac", "1", "-i", "-", *args, "-",
    ], input=pcm.tobytes(), capture_output=True, check=True)


def levels(pcm):
    result = ffmpeg(pcm, "-af", "ebur128=peak=true:framelog=verbose", "-f", "null")
    summary = result.stderr.decode().split("Summary:")[-1]
    loudness = float(re.search(r"I:\s*(\S+) LUFS", summary)[1])
    peak = float(re.search(r"Peak:\s*(\S+) dBFS", summary)[1])
    # EBU R128 returns its gate floor for silence and clips shorter than 400 ms.
    return loudness if loudness > -70 else None, peak if math.isfinite(peak) else None


def speaker_vector(pcm, model):
    raw = ffmpeg(pcm, "-ar", "16000", "-f", "f32le").stdout
    stream = model.create_stream()
    stream.accept_waveform(16000, np.frombuffer(raw, dtype="<f4"))
    stream.input_finished()
    if not model.is_ready(stream):
        return None
    vector = np.array(model.compute(stream))
    norm = np.linalg.norm(vector)
    return vector / norm if np.isfinite(norm) and norm > 0 else None


def measure(pcm):
    loudness, peak = levels(pcm)
    sound = pcm.astype(float) / 32768
    # Count 10 ms RMS windows below -50 dBFS, weighting the partial final window.
    starts = np.arange(0, len(sound), RATE // 100)
    sizes = np.diff(np.append(starts, len(sound)))
    quiet = np.add.reduceat(sound**2, starts) / sizes < 1e-5
    silence = int(sizes[quiet].sum())
    clipped = int(np.count_nonzero((pcm == -32768) | (pcm == 32767)))
    pitch = None
    if len(sound) >= RATE // 10 and silence < len(sound):
        track = parselmouth.Sound(sound, sampling_frequency=RATE).to_pitch(0.01, 65, 420)
        hz = track.selected_array["frequency"]
        if np.any(hz > 0):
            pitch = round(float(np.median(hz[hz > 0])), 2)
    warnings = []
    if silence >= len(sound) / 2:
        warnings.append("high-silence")
    # Flag strong signal in the first or last 20 ms, even with short fades.
    edge = RATE // 50
    for label, region in (("start", sound[:edge]), ("end", sound[-edge:])):
        if np.max(np.abs(region)) > 0.008:
            warnings.append("check-" + label)
    if clipped:
        warnings.append("full-scale-samples")
    if peak is not None and peak > -1:
        warnings.append("high-true-peak")
    if loudness is None:
        warnings.append("unmeasurable-loudness")
    if pitch is None:
        warnings.append("unvoiced")
    return dict(seconds=len(sound) / RATE, lufs=loudness, truePeakDbtp=peak, pitchHz=pitch,
                silenceMs=round(silence / 24, 3), clippedSamples=clipped,
                speakerSimilarity=None, warnings=warnings)


def compare(clips, vectors):
    if len(vectors) >= 2:
        center = np.median(list(vectors.values()), axis=0)
        norm = np.linalg.norm(center)
        if norm > 0:
            for index, vector in vectors.items():
                clips[index]["speakerSimilarity"] = round(float(vector @ center / norm), 4)
    medians = {}
    for key in ("lufs", "pitchHz", "speakerSimilarity"):
        values = [clip[key] for clip in clips if clip[key] is not None]
        medians[key] = median(values) if values else None
    for clip in clips:
        if clip["lufs"] is not None and abs(clip["lufs"] - medians["lufs"]) > 3:
            clip["warnings"].append("loudness-outlier")
        if clip["pitchHz"] and abs(12 * math.log2(clip["pitchHz"] / medians["pitchHz"])) > 3:
            clip["warnings"].append("pitch-outlier")
        if clip["speakerSimilarity"] is not None and clip["speakerSimilarity"] < medians["speakerSimilarity"] - 0.1:
            clip["warnings"].append("speaker-outlier")
    return {"clips": clips, "medians": medians}


def review(directory, model_path=None):
    cues = json.loads((directory / "edit.json").read_text(encoding="utf-8"))["cues"]
    if not cues:
        raise ValueError("No clips.")
    if model_path:
        import sherpa_onnx as sh
        model = sh.SpeakerEmbeddingExtractor(sh.SpeakerEmbeddingExtractorConfig(model=str(model_path), num_threads=2))
    clips, vectors = [], {}
    for index, cue in enumerate(cues):
        name = cue["id"]
        if not re.fullmatch(r"[a-zA-Z][\w-]*", name, re.ASCII):
            raise ValueError("Invalid clip ID.")
        with wave.open(str(directory / (name + ".wav")), "rb") as wav:
            if wav.getparams()[:3] != (1, 2, RATE):
                raise ValueError(f"{name}: Expected 24 kHz mono PCM16.")
            pcm = np.frombuffer(wav.readframes(wav.getnframes()), dtype="<i2")
            if not len(pcm) or len(pcm) != wav.getnframes() or len(pcm) != cue["end"] - cue["start"]:
                raise ValueError(f"{name}: Clip length mismatch.")
        clip = dict(id=name, **measure(pcm))
        clips.append(clip)
        if model_path and clip["pitchHz"]:
            vector = speaker_vector(pcm, model)
            if vector is not None:
                vectors[index] = vector
    return compare(clips, vectors)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("render_dir", type=Path)
    parser.add_argument("model", nargs="?", type=Path)
    args = parser.parse_args()
    print(json.dumps(review(args.render_dir, args.model), indent=2, allow_nan=False))
