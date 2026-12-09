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

work_dir="$(mktemp -d "${TMPDIR:-/tmp}/Phone-layout-check.XXXXXX")"
custom_id="$bundle_id.layoutcheck.$(uuidgen | tr -d '-' | tr '[:upper:]' '[:lower:]')"
cleanup() {
  # This ID is unique to this test run; existing phone profiles are untouched.
  xcrun simctl uninstall "$device" "$custom_id" >/dev/null 2>&1 || true
  rm -rf "$work_dir"
}
trap cleanup EXIT

xcrun swiftc MaPhone/PhoneLayout.swift Checks/LayoutCheck.swift -o "$work_dir/check-layout"
"$work_dir/check-layout" Checks/Family-layout-check.json | tee "$output/layout-model.txt"

cat > "$work_dir/ReadScreen.swift" <<'SWIFT'
import Foundation
import Vision
let file = URL(fileURLWithPath: CommandLine.arguments[1])
let request = VNRecognizeTextRequest()
request.recognitionLanguages = ["en-US"]
request.recognitionLevel = .accurate
request.usesLanguageCorrection = false
try VNImageRequestHandler(url: file, options: [:]).perform([request])
print((request.results ?? []).compactMap { $0.topCandidates(1).first?.string }.joined(separator: "\n"))
SWIFT
xcrun swiftc "$work_dir/ReadScreen.swift" -o "$work_dir/read-screen"

xcrun simctl bootstatus "$device" -b
launch_screen() {
  local identifier="$1" image="$2" recognition="$3" launch pid
  launch="$(xcrun simctl launch --terminate-running-process "$device" "$identifier")"
  pid="${launch##*: }"
  if ! [[ "$pid" =~ ^[0-9]+$ ]]; then
    echo "Could not read the launched simulator PID from: $launch" >&2
    return 1
  fi
  for delay in 2 4; do sleep "$delay"; kill -0 "$pid"; done
  xcrun simctl io "$device" screenshot "$image"
  kill -0 "$pid"
  "$work_dir/read-screen" "$image" > "$recognition"
}

xcrun simctl install "$device" "$app_path"
launch_screen "$bundle_id" "$output/first-screen.png" "$output/visible-text.txt"
if ! grep -iq 'emergency' "$output/visible-text.txt" || ! grep -Eiq 'contacts|radio|torch' "$output/visible-text.txt"; then
  cat "$output/visible-text.txt" >&2
  exit 1
fi

custom_app="$work_dir/LayoutCheck.app"
ditto "$app_path" "$custom_app"
/usr/libexec/PlistBuddy -c "Set :CFBundleIdentifier $custom_id" "$custom_app/Info.plist"
cp Checks/Family-layout-check.json "$custom_app/Family.json"
/usr/bin/codesign --force --sign - --timestamp=none "$custom_app"
xcrun simctl install "$device" "$custom_app"
launch_screen "$custom_id" "$output/custom-screen.png" "$output/custom-visible-text.txt"
tr '\n' ' ' < "$output/custom-visible-text.txt" > "$work_dir/custom-labels.txt"
for expected in 'Kitchen phone' 'Emergency' 'Tea time' 'Choose a contact' 'Text messages'; do
  if ! grep -Fiq "$expected" "$work_dir/custom-labels.txt"; then
    echo "Custom screen is missing $expected" >&2
    cat "$output/custom-visible-text.txt" >&2
    exit 1
  fi
done

ditto -c -k --keepParent "$app_path" "$output/MaPhone-Simulator.app.zip"
echo "Verified the default home and a separate configured home on simulator $device. Both screenshots and OCR transcripts passed." | tee "$output/launch-result.txt"
echo "Screenshots and simulator app saved in $output"
