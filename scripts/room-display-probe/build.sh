#!/bin/bash
set -eu
root="$(cd "$(dirname "$0")/../.." && pwd)"
native="$root/prototypes/surface-shell-a-b/src-tauri/src"
app="${1:-$root/output/room-display-probe/Room-Hub-Test.app}"
mkdir -p "$app/Contents/MacOS"
cat > "$app/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>app.jujies.tafelraum.room-hub-probe</string>
<key>CFBundleExecutable</key><string>probe</string>
<key>CFBundleName</key><string>Room-Hub-Test</string>
<key>CFBundlePackageType</key><string>APPL</string>
</dict></plist>
PLIST
xcrun clang -Wall -Werror -fobjc-arc -framework AppKit -framework CoreGraphics -framework ColorSync -framework IOKit \
  -I"$native" "$root/scripts/room-display-probe/main.m" "$native/room_displays.m" -o "$app/Contents/MacOS/probe"
codesign --force --sign - "$app"
