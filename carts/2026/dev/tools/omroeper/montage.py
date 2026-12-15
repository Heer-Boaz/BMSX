# /// script
# requires-python = ">=3.11,<3.12"
# dependencies = ["numpy==2.3.5", "scipy==1.17.1", "soundfile==0.14.0"]
# ///
"""Prepare a private reference or audition raw takes."""
import argparse
import os
from pathlib import Path

import numpy as np
import soundfile as sf

STUDIO = Path(os.environ.get("XDG_DATA_HOME", Path.home() / ".local/share")) / "bmsx/2026/omroeper"
RATE = 24000
# Cue, transcript and stereo sample range in the original isolated AEM recording.
CALLS = [
    ("04", "Free kick!", 73440, 113760),
    ("05", "Yellow card!", 171160, 218680),
    ("06", "Red card!", 268880, 318800),
    ("03", "Foul!", 366600, 411240),
    ("0c", "Goal kick!", 464321, 506081),
]


def reference(pcm, folder):
    from scipy.signal import resample_poly

    samples = np.memmap(pcm, dtype="<i2", mode="r").reshape(-1, 2)
    folder.mkdir(parents=True, exist_ok=False)
    calls = []
    for cue, _, start, end in CALLS:
        mono = samples[start:end].mean(axis=1) / 32768
        clip = resample_poly(mono, 1, 2)
        clip[:150] *= np.linspace(0, 1, 150)
        clip[-700:] *= np.linspace(1, 0, 700)
        sf.write(folder / f"cue_{cue}.wav", clip, RATE)
        calls.append(clip)
    # Condition on the float waveform, not a second decode of the listening copies.
    sf.write(folder / "omroeper.wav", np.concatenate(calls), RATE, subtype="FLOAT")


def audition(takes, output):
    # Raw mono 24 kHz takes, at their own recorded level.
    silence = np.zeros(6700, dtype=np.int16)
    with sf.SoundFile(output, mode="x", samplerate=RATE, channels=1, subtype="PCM_16") as reel:
        for path in takes:
            print(f"{reel.tell() / RATE:5.2f}s  {path.name}")
            samples, rate = sf.read(path, dtype="int16")
            if rate != RATE or samples.ndim != 1:
                raise ValueError(f"{path}: gebruik mono, 24 kHz")
            reel.write(samples)
            reel.write(silence)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    ref = commands.add_parser("bron", help="Herbouw de stemreferentie uit veld.pcm")
    ref.add_argument("pcm", type=Path)
    ref.add_argument("map", type=Path)
    reel = commands.add_parser("vergelijk", help="Zet opnames na elkaar zonder bewerking")
    reel.add_argument("uit", type=Path)
    reel.add_argument("opnames", type=Path, nargs="+")
    args = parser.parse_args()
    if args.action == "bron":
        reference(args.pcm, args.map)
    else:
        audition(args.opnames, args.uit)
