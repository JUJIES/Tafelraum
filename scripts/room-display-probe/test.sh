#!/bin/bash
set -eu
root="$(cd "$(dirname "$0")/../.." && pwd)"
binary="$(mktemp -t room-display-test)"
trap 'rm -f "$binary"' EXIT
xcrun clang -Wall -Werror -fobjc-arc -framework AppKit -framework CoreGraphics -framework ColorSync -framework IOKit \
  -I"$root/prototypes/surface-shell-a-b/src-tauri/src" "$root/scripts/room-display-probe/display-regression.m" -o "$binary"
"$binary"

native="$root/prototypes/surface-shell-a-b/src-tauri/src"
xcrun clang -Wall -Werror -fobjc-arc -framework AppKit -framework CoreGraphics -I"$native" \
  "$root/scripts/room-display-probe/choice-regression.m" "$native/room_display_choice.m" -o "$binary"
"$binary"

xcrun clang -Wall -Werror -fobjc-arc -framework AppKit -framework CoreGraphics -framework WebKit -framework IOKit \
  -I"$native" "$root/scripts/room-display-probe/board-regression.m" -o "$binary"
"$binary"
