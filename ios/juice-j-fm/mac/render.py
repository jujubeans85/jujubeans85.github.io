"""Make radio links from an audio reference and a verbatim transcript on Apple silicon."""
from datetime import datetime
from pathlib import Path
import argparse
import json
import platform
import subprocess
import tempfile
import wave

from master import add_bed_args, choose_audio, master_take, tool

HERE = Path(__file__).resolve().parent
MODEL = "mlx-community/Qwen3-TTS-12Hz-0.6B-Base-8bit"


def render(reference, transcript, lines, out, *, previous=None, following=None):
    if not transcript.strip() or not reference.is_file():
        raise ValueError("Supply a readable reference clip and its exact spoken words.")
    tool("ffmpeg")
    from mlx_audio.tts.utils import load_model
    import numpy as np
    model = load_model(MODEL)
    out.mkdir(parents=True, exist_ok=False)
    dry_dir = out / "Dry Takes"
    dry_dir.mkdir()
    print("Saving FM masters and dry WAVs in", out, flush=True)
    with tempfile.TemporaryDirectory() as folder:
        work = Path(folder)
        ref = work / "reference.wav"
        subprocess.run(["afconvert", "-f", "WAVE", "-d", "LEI16@24000", "-c", "1",
                        str(reference), str(ref)], check=True)
        for n, text in enumerate(lines, 1):
            joined = dry_dir / f"Break {n:02} - Dry.wav"
            frames = 0
            with wave.open(str(joined), "wb") as dest:
                dest.setnchannels(1)
                dest.setsampwidth(2)
                rate = None
                for result in model.generate(text=text, ref_audio=str(ref), ref_text=transcript):
                    samples = np.asarray(result.audio, dtype=np.float32).squeeze()
                    if samples.ndim != 1 or not np.isfinite(samples).all():
                        raise RuntimeError("Invalid audio from the voice model.")
                    current_rate = int(result.sample_rate)
                    if rate is None:
                        rate = current_rate
                        dest.setframerate(rate)
                    if current_rate != rate:
                        raise RuntimeError("Voice segments used different sample rates.")
                    dest.writeframes((np.clip(samples, -1, 1)*32767).astype("<i2").tobytes())
                    frames += samples.size
                if not frames:
                    raise RuntimeError(f"No audio returned for break {n}.")
            name = out / f"JUICE J FM - Break {n:02}.m4a"
            master_take(joined, name, previous=previous, following=following)
            print(name.name, flush=True)
    return out


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--reference", type=Path)
    parser.add_argument("--transcript", help="Exact words spoken in the reference")
    parser.add_argument("--lines", type=Path, help="UTF-8 file with one original mic link per line")
    parser.add_argument("--tone", choices=["dry", "cheese"])
    add_bed_args(parser)
    args = parser.parse_args()
    if platform.system() != "Darwin" or platform.machine() != "arm64":
        parser.error("Run on your Apple silicon Mac using native arm64 Python.")
    ref = args.reference or choose_audio("Choose a clear recording of your own voice")
    transcript = args.transcript or input("Type exactly what you said in the clip: ").strip()
    if args.lines:
        lines = [x.strip() for x in args.lines.read_text().splitlines() if x.strip()]
    else:
        tone = args.tone or ("cheese" if input("Delivery: 1 Bone dry / 2 Full regional FM [1]: ").strip() == "2" else "dry")
        lines = json.loads((HERE / "reusable-lines.json").read_text())[tone][:3]
    if not lines:
        parser.error("Add at least one line before rendering.")
    out = Path.home() / "Music" / "JUICE J FM" / datetime.now().strftime("Voice %Y-%m-%d %H.%M.%S.%f")
    render(ref, transcript, lines, out, previous=args.previous, following=args.following)
    subprocess.run(["open", str(out)], check=False)


if __name__ == "__main__":
    main()
