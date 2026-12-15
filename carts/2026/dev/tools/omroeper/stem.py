# /// script
# requires-python = ">=3.11,<3.12"
# dependencies = [
#   "omnivoice==0.2.1", "torch==2.8.0", "torchaudio==2.8.0",
#   "transformers==5.6.2", "huggingface-hub==1.33.0",
#   "numpy==2.3.5", "scipy==1.17.1", "soundfile==0.14.0",
# ]
# ///
"""Maak lokale omroeptakes met de stemreferentie van de voetbalcart."""
import argparse
import json
import random
from pathlib import Path
from tempfile import mkdtemp

import numpy as np
import soundfile as sf
from huggingface_hub import snapshot_download

from montage import CALLS, STUDIO, audition


def record(recipe, folder):
    import torch
    from omnivoice import OmniVoice

    samples, rate = sf.read(STUDIO / "bron/omroeper.wav", dtype="float32")
    if folder is None:
        folder = Path(mkdtemp(prefix="takes-", dir=STUDIO))
    else:
        folder.mkdir(parents=True, exist_ok=False)
    print(folder, flush=True)
    (folder / "recept.json").write_text(json.dumps(recipe, ensure_ascii=False, indent=2) + "\n")

    weights = snapshot_download(
        "k2-fsa/OmniVoice", revision="3fc979d1cd72492cd679c5ac2611e0d7ac047ba1",
        allow_patterns=["*.json", "*.safetensors", "*.jinja"],
    )
    seed = recipe["seed"]
    torch.manual_seed(seed)
    random.seed(seed)
    np.random.seed(seed)
    model = OmniVoice.from_pretrained(weights, device_map="cuda", dtype=torch.bfloat16)
    prompt = model.create_voice_clone_prompt(
        ref_audio=(torch.from_numpy(samples), rate),
        ref_text=" ".join(text for _, text, _, _ in CALLS),
        preprocess_prompt=False,
    )
    # Take numbers refer to a single batch: generating just one line changes the draw.
    with torch.inference_mode():
        takes = model.generate(
            text=recipe["text"], duration=recipe["duration"], language=recipe["language"],
            voice_clone_prompt=prompt, num_step=40, postprocess_output=False,
        )

    files = []
    for i, samples in enumerate(takes):
        path = folder / f"take{i:02d}.wav"
        sf.write(path, samples, model.sampling_rate, subtype="PCM_16")
        files.append(path)
    audition(files, folder / "luisteren.wav")


def transcribe(paths):
    import torch
    from scipy.signal import resample_poly
    from transformers import WhisperForConditionalGeneration, WhisperProcessor

    weights = snapshot_download(
        "openai/whisper-large-v3-turbo", revision="41f01f3fe87f28c78e2fbf8b568835947dd65ed9",
        allow_patterns=["*.json", "*.safetensors", "merges.txt"],
    )
    processor = WhisperProcessor.from_pretrained(weights)
    model = WhisperForConditionalGeneration.from_pretrained(weights, dtype=torch.float16).to("cuda").eval()
    for path in paths:
        samples, rate = sf.read(path, always_2d=True)
        mono = resample_poly(samples.mean(axis=1), 16000, rate)
        padded = np.pad((mono / np.max(np.abs(mono))).astype("float32"), (4000, 8000))
        batch = processor(padded, sampling_rate=16000, return_tensors="pt", return_attention_mask=True)
        tokens = model.generate(
            batch.input_features.to("cuda", dtype=torch.float16),
            attention_mask=batch.attention_mask.to("cuda"), language="nl", task="transcribe",
        )
        print(path.name, processor.batch_decode(tokens, skip_special_tokens=True)[0].strip())


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    make = commands.add_parser("maak", help="Genereer nieuwe takes en een luisterbestand")
    make.add_argument("tekst", nargs="+", help="Eén of meer uitspraakvarianten")
    make.add_argument("--taal", default="ja", help="Uitspraaktaal, bijvoorbeeld ja of nl")
    make.add_argument("--duur", type=float, help="Doelduur per take in seconden")
    make.add_argument("--aantal", type=int, default=1, help="Aantal keer per variant")
    make.add_argument("--seed", type=int, default=43136)
    repeat = commands.add_parser("herhaal", help="Herhaal de volledige batch uit een recept")
    repeat.add_argument("recept", type=Path)
    for command in (make, repeat):
        command.add_argument("--uit", type=Path, help="Nieuwe map; standaard in de lokale omroepstudio")
    check = commands.add_parser("controle", help="Wat verstaat Whisper in het Nederlands?")
    check.add_argument("opnames", type=Path, nargs="+")
    args = parser.parse_args()
    if args.action == "controle":
        transcribe(args.opnames)
    elif args.action == "herhaal":
        record(json.loads(args.recept.read_text()), args.uit)
    else:
        record({
            "language": args.taal, "seed": args.seed, "text": args.tekst * args.aantal,
            "duration": args.duur,
        }, args.uit)
