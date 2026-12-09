#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"

if [[ $# != 2 ]]; then
  echo "Run bash Build-Simulator.command --smoke to build and launch the app." >&2
  exit 2
fi
app_path="$1"
output="$2"
mkdir -p "$output"
bundle_id="$(/usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$app_path/Info.plist")"

device="$(xcrun simctl list devices available --json | python3 -c '
import json, re, sys
devices = []
for runtime, group in json.load(sys.stdin)["devices"].items():
    version = re.search(r"\.iOS-(\d+(?:-\d+)*)$", runtime)
    if not version:
        continue
    numbers = tuple(int(n) for n in version[1].split("-"))
    if numbers < (17,):
        continue
    for item in group:
        if item.get("isAvailable") and "iPhone" in item["name"]:
            devices.append((item["state"] == "Booted", numbers, item["name"], item["udid"]))
if not devices:
    sys.exit("Install an iPhone simulator running iOS 17 or later in Xcode.")
print(max(devices)[3])
')"

xcrun simctl bootstatus "$device" -b
xcrun simctl install "$device" "$app_path"
launch="$(xcrun simctl launch --terminate-running-process "$device" "$bundle_id")"
pid="${launch##*: }"
if ! [[ "$pid" =~ ^[0-9]+$ ]]; then
  echo "Could not read the launched simulator PID from: $launch" >&2
  exit 1
fi
# Give SwiftUI time to paint and catch a crash immediately after launch.
for delay in 2 4; do
  sleep "$delay"
  kill -0 "$pid"
done
xcrun simctl io "$device" screenshot "$output/first-screen.png"
kill -0 "$pid"

# Recognise actual visible controls from this screenshot, including on a headless Mac.
# This catches an app that launches into a blank view or still shows the home screen.
xcrun swift - "$output/first-screen.png" > "$output/visible-text.txt" <<'SWIFT'
import Foundation
import Vision

let file = URL(fileURLWithPath: CommandLine.arguments[1])
let request = VNRecognizeTextRequest()
request.recognitionLanguages = ["en-US"]
request.recognitionLevel = .accurate
request.usesLanguageCorrection = false
try VNImageRequestHandler(url: file, options: [:]).perform([request])
let labels = (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }
print(labels.joined(separator: "\n"))
SWIFT
if ! grep -iq 'emergency' "$output/visible-text.txt" || ! grep -Eiq 'contacts|radio|torch' "$output/visible-text.txt"; then
  echo "The first screenshot did not show the expected Emergency button and home controls." >&2
  cat "$output/visible-text.txt" >&2
  exit 1
fi

ditto -c -k --keepParent "$app_path" "$output/MaPhone-Simulator.app.zip"
printf 'Launched %s as PID %s on simulator %s. Process survived startup; the screenshot contains the Emergency button and another home control.\n' \
  "$bundle_id" "$pid" "$device" | tee "$output/launch-result.txt"
echo "Screenshot and simulator app saved in $output"
