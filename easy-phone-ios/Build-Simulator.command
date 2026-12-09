#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"

if ! xcrun --find xcodebuild >/dev/null 2>&1 || ! xcrun --sdk iphonesimulator --show-sdk-path >/dev/null 2>&1; then
  echo "Open Xcode on a Mac and install its iOS Simulator platform, then run this file again." >&2
  exit 1
fi

plutil -lint MaPhone/Info.plist
plutil -lint MaPhone/PrivacyInfo.xcprivacy
plutil -lint MaPhone.xcodeproj/project.pbxproj
plutil -lint MaPhone/en.lproj/InfoPlist.strings

build_dir="$(mktemp -d "${TMPDIR:-/tmp}/MaPhone-build.XXXXXX")"
xcodebuild build -project MaPhone.xcodeproj -scheme MaPhone -configuration Debug \
  -destination 'generic/platform=iOS Simulator' -derivedDataPath "$build_dir" CODE_SIGNING_ALLOWED=NO
app_path="$build_dir/Build/Products/Debug-iphonesimulator/MaPhone.app"
test -x "$app_path/MaPhone"
test -f "$app_path/Assets.car"
test -f "$app_path/companion.js"
test -f "$app_path/Family.json"
test -f "$app_path/PrivacyInfo.xcprivacy"
echo "Simulator app built at $app_path"

if [ "${1:-}" = "--smoke" ]; then
  bash Smoke-Simulator.command "$app_path" "${MA_PHONE_SMOKE_OUTPUT:-$build_dir/Smoke}"
elif [ "${1:-}" = "--open" ]; then
  xcrun simctl install booted "$app_path"
  bundle_id="$(/usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$app_path/Info.plist")"
  xcrun simctl launch booted "$bundle_id"
fi
