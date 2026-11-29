"""Render a local voice take as an FM-announcer M4A, optionally over adjacent local music."""
import argparse
from array import array
from datetime import datetime
import math
import os
from pathlib import Path
import platform
import shutil
import subprocess
import sys
import tempfile
import wave

RATE = 48000
PITCH = 2 ** (-0.7 / 12)
LIMITER = "alimiter=limit=0.84:attack=4:release=60:level=0:latency=1"


def tool(name):
    location = shutil.which(name)
    if not location:
        raise ValueError(f"{name} is needed for FM mastering. Install FFmpeg with ffprobe (brew install ffmpeg).")
    return location


def ffmpeg(*args):
    subprocess.run([tool("ffmpeg"), "-nostdin", "-hide_banner", "-loglevel", "error", "-y", *map(str,args)], check=True)


def input_file(path):
    path = Path(path).expanduser().resolve(strict=True)
    if not path.is_file():
        raise ValueError(f"Choose a local audio file: {path}")
    return path


def source_args(path):
    return ["-protocol_whitelist", "file,pipe", "-i", str(path)]


def level_profile(path):
    """Percentiles of 20ms RMS levels, ignoring isolated peaks."""
    levels = []
    with wave.open(str(path), "rb") as wav:
        frames = wav.getnframes()
        while block := wav.readframes(RATE // 50):
            pcm = array("h", block)
            if sys.byteorder != "little":
                pcm.byteswap()
            energy = sum(s*s for s in pcm) / (len(pcm) * 32768**2)
            levels.append(10 * math.log10(max(energy, 1e-12)))
    if not levels:
        raise ValueError(f"Audio has no samples: {path.name}")
    levels.sort()
    return frames, levels[int((len(levels)-1)*0.15)], levels[int((len(levels)-1)*0.85)]


def bound(value, lower, upper):
    return max(lower, min(upper, value))


def speech_filters(low, active):
    noise_db = bound(low - 3, -72, -38) if active - low >= 12 else -54
    gate_db = bound(noise_db + 8, -60, -38)
    gain = bound(-18 - active, -12, 12) if active > -58 else 0
    # FFmpeg builds without librubberband get the built-in resample + time-stretch route.
    supported = subprocess.check_output([tool("ffmpeg"), "-hide_banner", "-filters"], text=True)
    pitch = (f"rubberband=pitch={PITCH:.8f}:formant=preserved:pitchq=quality" if " rubberband " in supported
             else f"asetrate={round(RATE*PITCH)},aresample={RATE},atempo={1/PITCH:.9f}")
    return ",".join([
        "highpass=f=72", f"afftdn=nr=10:nf={noise_db:.2f}:tn=1:gs=6",
        f"agate=threshold={10**(gate_db/20):.6f}:range=0.28:ratio=1.7:attack=3:release=115",
        pitch, "equalizer=f=220:t=q:w=1.1:g=-1.6", "equalizer=f=3050:t=q:w=0.9:g=2.4",
        "lowpass=f=12000", f"volume={gain:.2f}dB",
        "acompressor=threshold=0.126:ratio=3:attack=8:release=105:knee=2.4:makeup=1.15"
    ])


def make_bed(source, side, duration, work):
    # Seek near the end at demux time so a previous song costs roughly one voice-length of decoding.
    start = 0
    if side == "previous":
        result = subprocess.check_output([tool("ffprobe"), "-v","error","-protocol_whitelist","file,pipe",
                                          "-show_entries","format=duration","-of","csv=p=0",str(source)], text=True)
        try:
            start = max(0, float(result.strip()) - duration)
        except ValueError as exc:
            raise ValueError("Could not read the previous track’s duration. Try a WAV, M4A or MP3 file.") from exc
    bed = work / "bed.wav"
    ffmpeg("-ss", f"{start:.9f}", *source_args(source), "-map", "0:a:0", "-t", f"{duration:.9f}",
           "-ar", RATE, "-ac", 2, "-c:a", "pcm_s16le", bed)
    frames, _, active = level_profile(bed)
    end = frames/RATE
    # A very quiet source stays quiet. Bring loud masters down to a speech-friendly bed level.
    gain = bound(-27-active, -32, 4)
    fade_in, fade_out = min(0.22,end/3), min(0.32,end/3)
    filters = (f"volume={gain:.3f}dB,afade=t=in:d={fade_in:.7f},"
               f"afade=t=out:st={end-fade_out:.7f}:d={fade_out:.7f}")
    # With a short previous song, align its tail to the end of the spoken clip.
    if side == "previous" and end < duration:
        filters += f",adelay={max(0,round((duration-end)*RATE))}S:all=1"
    return bed, filters


def master_take(source, output, *, previous=None, following=None):
    if previous and following:
        raise ValueError("Choose one adjacent track per break.")
    source = input_file(source)
    bed_source = input_file(previous or following) if previous or following else None
    output = Path(output).expanduser().absolute()
    if output.exists():
        raise FileExistsError(f"Output already exists: {output}")
    if output.suffix.lower() != ".m4a":
        raise ValueError("Choose an .m4a output filename.")
    if source == bed_source:
        raise ValueError("Choose a separate file for the music bed.")
    tool("ffmpeg")
    output.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output.parent) as stage:
        work = Path(stage)
        dry, processed = work/"dry.wav", work/"voice.wav"
        ffmpeg(*source_args(source), "-map","0:a:0", "-ar",RATE,"-ac",1,"-c:a","pcm_s16le",dry)
        frames, low, active = level_profile(dry)
        # Small head/tail pads keep look-ahead filters from chopping an immediate first/last syllable.
        pad = RATE//4
        chain = f"adelay={pad}S,apad=pad_len={pad},"+speech_filters(low, active)
        chain += f",apad,atrim=start_sample={pad}:end_sample={pad+frames},asetpts=PTS-STARTPTS"
        ffmpeg(*source_args(dry), "-af",chain, "-ar",RATE,"-ac",1,"-c:a","pcm_s16le",processed)
        _, _, voice_active = level_profile(processed)
        makeup = bound(-16-voice_active, -10, 8) if active > -58 else 0
        voice = f"[0:a]volume={makeup:.2f}dB,{LIMITER}"
        inputs = source_args(processed)
        if bed_source:
            side = "previous" if previous else "next"
            bed, bed_fx = make_bed(bed_source, side, frames/RATE, work)
            inputs += source_args(bed)
            graph = (f"{voice},asplit=2[vox][key];[vox]pan=stereo|c0=c0|c1=c0[center];"
                     f"[1:a]{bed_fx},apad=whole_len={frames}[bed];"
                     "[bed][key]sidechaincompress=threshold=0.055:ratio=2.4:attack=18:release=220:mix=0.75[duck];"
                     f"[center][duck]amix=inputs=2:duration=first:normalize=0,{LIMITER}[out]")
        else:
            graph = voice+"[out]"
        stage_file = work / "finished.m4a"
        ffmpeg(*inputs, "-filter_complex", graph, "-map","[out]", "-map_metadata","-1",
               "-metadata","artist=JUICE J FM", "-metadata",f"title={output.stem}", "-ar",RATE,
               "-c:a","aac", "-b:a", "192k" if bed_source else "128k", "-movflags","+faststart",stage_file)
        # Publish once the encoder finalises the container. A concurrent run cannot replace another take.
        os.link(stage_file, output)
    return output


def choose_audio(prompt):
    script = 'on run argv\nreturn POSIX path of (choose file with prompt (item 1 of argv))\nend run'
    return Path(subprocess.check_output(["osascript", "-e", script, prompt], text=True).strip())


def add_bed_args(parser):
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--previous", type=Path, help="Use the tail of this local track as the bed")
    group.add_argument("--next", dest="following", type=Path, help="Use the head of this local track as the bed")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("take", nargs="?", type=Path)
    parser.add_argument("--output", type=Path, help="New .m4a path")
    add_bed_args(parser)
    args = parser.parse_args()
    try:
        tool("ffmpeg")
        if args.take is None:
            if platform.system() != "Darwin":
                parser.error("Supply the path to a recorded take.")
            args.take = choose_audio("Choose an unprocessed voice take")
            if not args.previous and not args.following:
                choice = input("Music under voice? 1 Voice only / 2 Previous track tail / 3 Next track head [1]: ").strip()
                if choice in ("2","3"):
                    bed = choose_audio("Choose the local music file for this break")
                    if choice == "2":
                        args.previous=bed
                    else:
                        args.following=bed
                elif choice not in ("","1"):
                    parser.error("Choose 1, 2 or 3.")
        out = args.output or (Path.home()/"Music"/"JUICE J FM"/datetime.now().strftime("Master %Y-%m-%d %H.%M.%S.%f")
                              / f"{args.take.stem} - FM.m4a")
        print(master_take(args.take, out, previous=args.previous, following=args.following))
        if platform.system()=="Darwin" and not args.output:
            subprocess.run(["open","-R",str(out)], check=False)
    except (ValueError, OSError, subprocess.CalledProcessError) as problem:
        parser.exit(1, f"Could not finish the FM master. {problem}\n")


if __name__ == "__main__":
    main()
