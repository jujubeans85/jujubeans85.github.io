#!/bin/bash
set -eu
cd "$(dirname "$0")"
if [ "$(uname -sm)" != "Darwin arm64" ]; then
  echo "Use your Apple silicon Mac with native Python 3.11 or newer."
  exit 1
fi
if ! command -v ffmpeg >/dev/null; then echo "Install FFmpeg for the announcer master (brew install ffmpeg), then run again."; exit 1; fi
py=""
for candidate in python3.12 python3.11 python3.13 python3; do
  if command -v "$candidate" >/dev/null && "$candidate" -c 'import sys,platform;sys.exit(not (sys.version_info >= (3,11) and platform.machine()=="arm64"))'; then
    py="$candidate"
    break
  fi
done
if [ -z "$py" ]; then echo "Install an arm64 Python 3.11 or 3.12 from python.org and run this again."; exit 1; fi
venv="$HOME/Library/Application Support/JUICE J FM/voice-venv"
if [ ! -x "$venv/bin/python" ]; then "$py" -m venv "$venv"; fi
"$venv/bin/python" -m pip install 'mlx-audio[tts]==0.6.8'
"$venv/bin/python" render.py "$@"
